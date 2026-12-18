-- ============================================================================
-- Push Notifications, Player Notification Preferences & Promotion Notices
-- ============================================================================

-- 1. Track player promotion timestamps on public.players
alter table public.players
  add column if not exists promoted_at timestamptz,
  add column if not exists promotion_seen_at timestamptz;

create or replace function public.track_player_promotion()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.skill_level is distinct from 'Intermediate'
     and new.skill_level = 'Intermediate' then
    new.promoted_at := now();
    new.promotion_seen_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_players_track_promotion on public.players;
create trigger trg_players_track_promotion
  before update of skill_level on public.players
  for each row
  execute function public.track_player_promotion();

-- 2. Player Notification Preferences (NULL = use dynamic default)
create table if not exists public.player_notification_preferences (
  player_phone text primary key references public.players(phone) on delete cascade,
  beginner_clinic_signup boolean,
  beginner_clinic_lottery_results boolean,
  intermediate_clinic_signup boolean,
  opengym_signup boolean,
  opengym_lottery_results boolean,
  feedback_results boolean,
  updated_at timestamptz not null default now()
);

alter table public.player_notification_preferences enable row level security;

drop policy if exists "admins_all_notification_prefs" on public.player_notification_preferences;
create policy "admins_all_notification_prefs" on public.player_notification_preferences
  for all to authenticated
  using (public.is_clinic_admin() or public.is_opengym_admin())
  with check (public.is_clinic_admin() or public.is_opengym_admin());

-- 3. Web Push Subscriptions (per device/browser endpoint)
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  player_phone text not null references public.players(phone) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_push_subscriptions_phone
  on public.push_subscriptions(player_phone);

alter table public.push_subscriptions enable row level security;

drop policy if exists "admins_read_push_subscriptions" on public.push_subscriptions;
create policy "admins_read_push_subscriptions" on public.push_subscriptions
  for select to authenticated
  using (public.is_clinic_admin() or public.is_opengym_admin());

-- 4. Notification Dispatch Log (deduplication + audit)
create table if not exists public.notification_dispatch_log (
  id uuid primary key default gen_random_uuid(),
  event_key text not null unique,
  event_type text not null,
  recipient_count integer not null default 0,
  sent_count integer not null default 0,
  created_at timestamptz not null default now()
);

alter table public.notification_dispatch_log enable row level security;

drop policy if exists "admins_read_notification_dispatch_log" on public.notification_dispatch_log;
create policy "admins_read_notification_dispatch_log" on public.notification_dispatch_log
  for select to authenticated
  using (public.is_clinic_admin() or public.is_opengym_admin());

-- 5. Internal helper to resolve effective notification preferences for a player
create or replace function public.resolve_player_notification_preferences(p_phone text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_skill_level text := 'Beginner';
  v_is_intermediate boolean := false;
  v_has_attended_clinic boolean := false;
  v_has_attended_opengym boolean := false;
  v_pref record;
  v_sub_count integer := 0;
  v_endpoints jsonb := '[]'::jsonb;
begin
  select coalesce(skill_level, 'Beginner')
  into v_skill_level
  from public.players
  where phone = p_phone;

  v_is_intermediate := (coalesce(v_skill_level, 'Beginner') = 'Intermediate');

  select (
    exists (
      select 1
      from public.clinic_signups cs_s
      join public.clinic_sessions cs on cs.id = cs_s.session_id
      where cs_s.player_phone = p_phone
        and cs_s.withdrawn_at is null
        and cs_s.status in ('confirmed', 'selected', 'helper', 'spectator', 'host')
        and cs.session_date <= current_date
    )
    or exists (
      select 1
      from public.clinic_sessions cs
      where cs.host_phone = p_phone
        and cs.session_date <= current_date
    )
  ) into v_has_attended_clinic;

  select exists (
    select 1
    from public.opengym_signups os_s
    join public.opengym_sessions os on os.id = os_s.session_id
    where os_s.player_phone = p_phone
      and os_s.withdrawn_at is null
      and os_s.status = 'selected'
      and os.session_date <= current_date
  ) into v_has_attended_opengym;

  select *
  into v_pref
  from public.player_notification_preferences
  where player_phone = p_phone;

  select
    count(*)::integer,
    coalesce(jsonb_agg(endpoint), '[]'::jsonb)
  into v_sub_count, v_endpoints
  from public.push_subscriptions
  where player_phone = p_phone;

  return jsonb_build_object(
    'beginner_clinic_signup', coalesce(v_pref.beginner_clinic_signup, v_has_attended_clinic),
    'beginner_clinic_lottery_results', case
      when v_is_intermediate then coalesce(v_pref.beginner_clinic_lottery_results, true)
      else true
    end,
    'intermediate_clinic_signup', coalesce(v_pref.intermediate_clinic_signup, v_is_intermediate),
    'opengym_signup', coalesce(v_pref.opengym_signup, v_has_attended_opengym),
    'opengym_lottery_results', coalesce(v_pref.opengym_lottery_results, true),
    'feedback_results', coalesce(v_pref.feedback_results, true),
    'can_edit_beginner_clinic_lottery_results', v_is_intermediate,
    'has_attended_clinic', v_has_attended_clinic,
    'has_attended_opengym', v_has_attended_opengym,
    'push_subscription_count', v_sub_count,
    'push_endpoints', v_endpoints,
    'defaults', jsonb_build_object(
      'beginner_clinic_signup', v_has_attended_clinic,
      'beginner_clinic_lottery_results', true,
      'intermediate_clinic_signup', v_is_intermediate,
      'opengym_signup', v_has_attended_opengym,
      'opengym_lottery_results', true,
      'feedback_results', true
    )
  );
end;
$$;

revoke all on function public.resolve_player_notification_preferences(text) from public, anon, authenticated;
grant execute on function public.resolve_player_notification_preferences(text) to service_role;

-- 6. Player RPC: Update my notification preferences
create or replace function public.update_my_notification_preferences(p_prefs jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_phone text;
  v_is_intermediate boolean := false;
  v_existing record;
  v_next_beginner_signup boolean;
  v_next_beginner_lottery boolean;
  v_next_intermediate_clinic boolean;
  v_next_opengym_signup boolean;
  v_next_opengym_lottery boolean;
  v_next_feedback boolean;
begin
  v_phone := public.get_authenticated_player_phone();
  if v_phone is null then
    return jsonb_build_object('ok', false, 'error', 'Not authenticated.');
  end if;

  if not exists (select 1 from public.players where phone = v_phone) then
    return jsonb_build_object('ok', false, 'error', 'Player profile not found.');
  end if;

  select coalesce(skill_level, 'Beginner') = 'Intermediate'
  into v_is_intermediate
  from public.players
  where phone = v_phone;

  select *
  into v_existing
  from public.player_notification_preferences
  where player_phone = v_phone;

  v_next_beginner_signup := case
    when p_prefs ? 'beginner_clinic_signup' then (p_prefs ->> 'beginner_clinic_signup')::boolean
    else v_existing.beginner_clinic_signup
  end;

  -- Non-intermediates cannot edit beginner_clinic_lottery_results
  if v_is_intermediate and (p_prefs ? 'beginner_clinic_lottery_results') then
    v_next_beginner_lottery := (p_prefs ->> 'beginner_clinic_lottery_results')::boolean;
  else
    v_next_beginner_lottery := v_existing.beginner_clinic_lottery_results;
  end if;

  v_next_intermediate_clinic := case
    when p_prefs ? 'intermediate_clinic_signup' then (p_prefs ->> 'intermediate_clinic_signup')::boolean
    else v_existing.intermediate_clinic_signup
  end;

  v_next_opengym_signup := case
    when p_prefs ? 'opengym_signup' then (p_prefs ->> 'opengym_signup')::boolean
    else v_existing.opengym_signup
  end;

  v_next_opengym_lottery := case
    when p_prefs ? 'opengym_lottery_results' then (p_prefs ->> 'opengym_lottery_results')::boolean
    else v_existing.opengym_lottery_results
  end;

  v_next_feedback := case
    when p_prefs ? 'feedback_results' then (p_prefs ->> 'feedback_results')::boolean
    else v_existing.feedback_results
  end;

  insert into public.player_notification_preferences (
    player_phone,
    beginner_clinic_signup,
    beginner_clinic_lottery_results,
    intermediate_clinic_signup,
    opengym_signup,
    opengym_lottery_results,
    feedback_results,
    updated_at
  )
  values (
    v_phone,
    v_next_beginner_signup,
    v_next_beginner_lottery,
    v_next_intermediate_clinic,
    v_next_opengym_signup,
    v_next_opengym_lottery,
    v_next_feedback,
    now()
  )
  on conflict (player_phone) do update
    set beginner_clinic_signup = excluded.beginner_clinic_signup,
        beginner_clinic_lottery_results = excluded.beginner_clinic_lottery_results,
        intermediate_clinic_signup = excluded.intermediate_clinic_signup,
        opengym_signup = excluded.opengym_signup,
        opengym_lottery_results = excluded.opengym_lottery_results,
        feedback_results = excluded.feedback_results,
        updated_at = now();

  return jsonb_build_object(
    'ok', true,
    'notification_preferences', public.resolve_player_notification_preferences(v_phone)
  );
end;
$$;

revoke all on function public.update_my_notification_preferences(jsonb) from public, anon;
grant execute on function public.update_my_notification_preferences(jsonb) to authenticated;

-- 7. Player RPC: Acknowledge promotion notification on profile visit
create or replace function public.acknowledge_my_promotion()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_phone text;
begin
  v_phone := public.get_authenticated_player_phone();
  if v_phone is null then
    return jsonb_build_object('ok', false, 'error', 'Not authenticated.');
  end if;

  update public.players
  set promotion_seen_at = now()
  where phone = v_phone
    and promoted_at is not null;

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.acknowledge_my_promotion() from public, anon;
grant execute on function public.acknowledge_my_promotion() to authenticated;

-- 8. Player RPCs: Manage browser Web Push subscriptions
create or replace function public.save_my_push_subscription(
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_user_agent text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_phone text;
  v_endpoint text := trim(coalesce(p_endpoint, ''));
  v_p256dh text := trim(coalesce(p_p256dh, ''));
  v_auth text := trim(coalesce(p_auth, ''));
begin
  v_phone := public.get_authenticated_player_phone();
  if v_phone is null then
    return jsonb_build_object('ok', false, 'error', 'Not authenticated.');
  end if;

  if length(v_endpoint) < 10 or length(v_p256dh) < 10 or length(v_auth) < 10 then
    return jsonb_build_object('ok', false, 'error', 'Invalid push subscription payload.');
  end if;

  if not exists (select 1 from public.players where phone = v_phone) then
    return jsonb_build_object('ok', false, 'error', 'Player profile not found.');
  end if;

  insert into public.push_subscriptions (
    player_phone, endpoint, p256dh, auth, user_agent, updated_at
  )
  values (
    v_phone, v_endpoint, v_p256dh, v_auth, left(coalesce(p_user_agent, ''), 500), now()
  )
  on conflict (endpoint) do update
    set player_phone = excluded.player_phone,
        p256dh = excluded.p256dh,
        auth = excluded.auth,
        user_agent = excluded.user_agent,
        updated_at = now();

  return jsonb_build_object(
    'ok', true,
    'notification_preferences', public.resolve_player_notification_preferences(v_phone)
  );
end;
$$;

revoke all on function public.save_my_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.save_my_push_subscription(text, text, text, text) to authenticated;

create or replace function public.delete_my_push_subscription(p_endpoint text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_phone text;
  v_endpoint text := trim(coalesce(p_endpoint, ''));
begin
  v_phone := public.get_authenticated_player_phone();
  if v_phone is null then
    return jsonb_build_object('ok', false, 'error', 'Not authenticated.');
  end if;

  delete from public.push_subscriptions
  where player_phone = v_phone
    and endpoint = v_endpoint;

  return jsonb_build_object(
    'ok', true,
    'notification_preferences', public.resolve_player_notification_preferences(v_phone)
  );
end;
$$;

revoke all on function public.delete_my_push_subscription(text) from public, anon;
grant execute on function public.delete_my_push_subscription(text) to authenticated;

-- 9. Update get_my_player_profile() to include promotion notice state + notification preferences
create or replace function public.get_my_player_profile()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_phone text;
  v_player record;
  v_profile record;
  v_og_profile record;
  v_hidden_clinic_signup record;
  v_display_extra_tickets integer := 0;
  v_display_consecutive_losses integer := 0;
  v_clinic_history jsonb := '[]'::jsonb;
  v_opengym_history jsonb := '[]'::jsonb;
  v_notes jsonb := '[]'::jsonb;
  v_promo jsonb := null;
  v_notif_prefs jsonb := null;
  v_has_unseen_promotion boolean := false;
begin
  v_phone := public.get_authenticated_player_phone();
  if v_phone is null then
    return jsonb_build_object('ok', false, 'error', 'Not authenticated.');
  end if;

  select phone, name, skill_level, preferred_position, updated_at, promoted_at, promotion_seen_at
  into v_player
  from public.players
  where phone = v_phone;

  v_has_unseen_promotion := (
    coalesce(v_player.skill_level, 'Beginner') = 'Intermediate'
    and v_player.promoted_at is not null
    and (v_player.promotion_seen_at is null or v_player.promotion_seen_at < v_player.promoted_at)
  );

  select extra_tickets, consecutive_losses
  into v_profile
  from public.clinic_player_profiles
  where player_phone = v_phone;

  select late_withdrawal_warnings, blacklisted_until
  into v_og_profile
  from public.opengym_player_profiles
  where player_phone = v_phone;

  v_display_extra_tickets := coalesce(v_profile.extra_tickets, 0);
  v_display_consecutive_losses := coalesce(v_profile.consecutive_losses, 0);

  select s.status, s.previous_extra_tickets
  into v_hidden_clinic_signup
  from public.clinic_signups s
  join public.clinic_sessions cs on cs.id = s.session_id
  where s.player_phone = v_phone
    and s.withdrawn_at is null
    and s.status in ('selected', 'waitlisted')
    and cs.lottery_drawn_at is not null
    and not coalesce(cs.lottery_results_visible, false)
  order by cs.session_date desc, s.created_at desc
  limit 1;

  if found then
    if v_hidden_clinic_signup.previous_extra_tickets is not null then
      v_display_extra_tickets := v_hidden_clinic_signup.previous_extra_tickets;
    end if;
    if v_hidden_clinic_signup.status = 'waitlisted' then
      v_display_consecutive_losses := greatest(0, v_display_consecutive_losses - 1);
    end if;
  end if;

  with combined_clinic as (
    select
      s.id::text as id,
      'clinic'::text as type,
      cs.title,
      cs.level,
      cs.session_date,
      cs.event_time,
      cs.location,
      case
        when cs.lottery_drawn_at is not null
             and not coalesce(cs.lottery_results_visible, false)
             and s.status in ('selected', 'waitlisted')
          then 'lottery_pending'
        else s.status
      end as status,
      case
        when cs.lottery_drawn_at is not null
             and not coalesce(cs.lottery_results_visible, false)
             and s.status in ('selected', 'waitlisted')
          then null::integer
        else s.waitlist_order
      end as waitlist_order,
      (cs.host_phone = v_phone) as is_host,
      s.created_at
    from public.clinic_signups s
    join public.clinic_sessions cs on cs.id = s.session_id
    where s.player_phone = v_phone
      and s.withdrawn_at is null
      and s.status <> 'withdrawn'

    union all

    select
      ('host-' || cs.id::text) as id,
      'clinic'::text as type,
      cs.title,
      cs.level,
      cs.session_date,
      cs.event_time,
      cs.location,
      'host'::text as status,
      null::integer as waitlist_order,
      true as is_host,
      cs.created_at
    from public.clinic_sessions cs
    where cs.host_phone = v_phone
      and not exists (
        select 1
        from public.clinic_signups s
        where s.session_id = cs.id
          and s.player_phone = v_phone
          and s.withdrawn_at is null
          and s.status <> 'withdrawn'
      )
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', id,
        'type', type,
        'title', title,
        'level', level,
        'session_date', session_date,
        'event_time', event_time,
        'location', location,
        'status', status,
        'waitlist_order', waitlist_order,
        'is_host', is_host,
        'created_at', created_at
      )
      order by session_date desc, created_at desc
    ),
    '[]'::jsonb
  )
  into v_clinic_history
  from combined_clinic;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', s.id,
        'type', 'opengym',
        'title', os.title,
        'level', null,
        'session_date', os.session_date,
        'event_time', os.event_time,
        'location', os.location,
        'status', case
          when os.lottery_drawn_at is not null
               and coalesce(os.public_visibility, 'hidden') = 'hidden'
               and s.status in ('selected', 'waitlisted')
            then 'pending'
          else s.status
        end,
        'waitlist_order', case
          when os.lottery_drawn_at is not null
               and coalesce(os.public_visibility, 'hidden') = 'hidden'
               and s.status in ('selected', 'waitlisted')
            then null::integer
          else s.waitlist_order
        end,
        'created_at', s.created_at
      )
      order by os.session_date desc, s.created_at desc
    ),
    '[]'::jsonb
  )
  into v_opengym_history
  from public.opengym_signups s
  join public.opengym_sessions os on os.id = s.session_id
  where s.player_phone = v_phone
    and s.withdrawn_at is null
    and s.status <> 'withdrawn';

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', n.id,
        'note', n.note,
        'author_name', coalesce(n.author_name, ca.name, 'Coach'),
        'created_at', n.created_at,
        'updated_at', n.updated_at
      )
      order by n.created_at desc
    ),
    '[]'::jsonb
  )
  into v_notes
  from public.player_profile_notes n
  left join public.clinic_admins ca on lower(ca.email) = lower(n.author_email)
  where n.player_phone = v_phone;

  select jsonb_build_object(
    'id', r.id,
    'status', r.status,
    'player_note', r.player_note,
    'admin_response', r.admin_response,
    'reviewed_by_name', r.reviewed_by_name,
    'reviewed_at', r.reviewed_at,
    'created_at', r.created_at
  )
  into v_promo
  from public.clinic_promotion_requests r
  where r.player_phone = v_phone
  order by r.created_at desc
  limit 1;

  v_notif_prefs := public.resolve_player_notification_preferences(v_phone);

  return jsonb_build_object(
    'ok', true,
    'player', jsonb_build_object(
      'phone', v_phone,
      'name', coalesce(v_player.name, ''),
      'skill_level', coalesce(v_player.skill_level, 'Beginner'),
      'preferred_position', v_player.preferred_position,
      'late_withdrawal_warnings', coalesce(v_og_profile.late_withdrawal_warnings, 0),
      'blacklisted_until', v_og_profile.blacklisted_until,
      'extra_tickets', v_display_extra_tickets,
      'consecutive_losses', v_display_consecutive_losses,
      'updated_at', v_player.updated_at,
      'promoted_at', v_player.promoted_at,
      'promotion_seen_at', v_player.promotion_seen_at,
      'has_unseen_promotion', v_has_unseen_promotion,
      'is_registered', v_player.phone is not null
    ),
    'promotion_request', v_promo,
    'notification_preferences', v_notif_prefs,
    'clinic_history', v_clinic_history,
    'opengym_history', v_opengym_history,
    'profile_notes', v_notes
  );
end;
$$;

grant execute on function public.get_my_player_profile() to authenticated;

grant select, insert, update, delete on table public.player_notification_preferences to authenticated;
grant select on table public.push_subscriptions to authenticated;
grant select on table public.notification_dispatch_log to authenticated;

-- 10. Service-role-only helper: Resolve push subscription targets for an event
create or replace function public.get_push_targets_for_event(
  p_event_type text,
  p_session_id uuid default null,
  p_player_phone text default null
)
returns table(
  subscription_id uuid,
  player_phone text,
  player_name text,
  endpoint text,
  p256dh text,
  auth text,
  signup_status text,
  waitlist_order integer
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if p_event_type = 'beginner_clinic_signup' then
    return query
    select
      ps.id,
      ps.player_phone,
      p.name,
      ps.endpoint,
      ps.p256dh,
      ps.auth,
      null::text,
      null::integer
    from public.push_subscriptions ps
    join public.players p on p.phone = ps.player_phone
    left join public.player_notification_preferences pref on pref.player_phone = p.phone
    where coalesce(
      pref.beginner_clinic_signup,
      (
        exists (
          select 1 from public.clinic_signups cs_s
          join public.clinic_sessions cs on cs.id = cs_s.session_id
          where cs_s.player_phone = p.phone and cs_s.withdrawn_at is null
            and cs_s.status in ('confirmed', 'selected', 'helper', 'spectator', 'host')
            and cs.session_date <= current_date
        ) or exists (
          select 1 from public.clinic_sessions cs
          where cs.host_phone = p.phone and cs.session_date <= current_date
        )
      )
    ) = true;

  elsif p_event_type = 'beginner_clinic_lottery_results' then
    return query
    select
      ps.id,
      ps.player_phone,
      p.name,
      ps.endpoint,
      ps.p256dh,
      ps.auth,
      s.status,
      s.waitlist_order
    from public.clinic_signups s
    join public.players p on p.phone = s.player_phone
    join public.push_subscriptions ps on ps.player_phone = p.phone
    left join public.player_notification_preferences pref on pref.player_phone = p.phone
    where s.session_id = p_session_id
      and s.withdrawn_at is null
      and s.status in ('selected', 'waitlisted')
      and (
        case
          when coalesce(p.skill_level, 'Beginner') = 'Intermediate'
            then coalesce(pref.beginner_clinic_lottery_results, true)
          else true
        end
      ) = true;

  elsif p_event_type = 'intermediate_clinic_signup' then
    return query
    select
      ps.id,
      ps.player_phone,
      p.name,
      ps.endpoint,
      ps.p256dh,
      ps.auth,
      null::text,
      null::integer
    from public.push_subscriptions ps
    join public.players p on p.phone = ps.player_phone
    left join public.player_notification_preferences pref on pref.player_phone = p.phone
    where coalesce(
      pref.intermediate_clinic_signup,
      coalesce(p.skill_level, 'Beginner') = 'Intermediate'
    ) = true;

  elsif p_event_type = 'opengym_signup' then
    return query
    select
      ps.id,
      ps.player_phone,
      p.name,
      ps.endpoint,
      ps.p256dh,
      ps.auth,
      null::text,
      null::integer
    from public.push_subscriptions ps
    join public.players p on p.phone = ps.player_phone
    left join public.player_notification_preferences pref on pref.player_phone = p.phone
    where coalesce(
      pref.opengym_signup,
      exists (
        select 1 from public.opengym_signups os_s
        join public.opengym_sessions os on os.id = os_s.session_id
        where os_s.player_phone = p.phone and os_s.withdrawn_at is null
          and os_s.status = 'selected' and os.session_date <= current_date
      )
    ) = true;

  elsif p_event_type = 'opengym_lottery_results' then
    return query
    select
      ps.id,
      ps.player_phone,
      p.name,
      ps.endpoint,
      ps.p256dh,
      ps.auth,
      s.status,
      s.waitlist_order
    from public.opengym_signups s
    join public.players p on p.phone = s.player_phone
    join public.push_subscriptions ps on ps.player_phone = p.phone
    left join public.player_notification_preferences pref on pref.player_phone = p.phone
    where s.session_id = p_session_id
      and s.withdrawn_at is null
      and s.status in ('selected', 'waitlisted')
      and coalesce(pref.opengym_lottery_results, true) = true;

  elsif p_event_type = 'feedback_results' then
    return query
    select
      ps.id,
      ps.player_phone,
      p.name,
      ps.endpoint,
      ps.p256dh,
      ps.auth,
      null::text,
      null::integer
    from public.push_subscriptions ps
    join public.players p on p.phone = ps.player_phone
    left join public.player_notification_preferences pref on pref.player_phone = p.phone
    where p.phone = p_player_phone
      and coalesce(pref.feedback_results, true) = true;
  end if;
end;
$$;

revoke all on function public.get_push_targets_for_event(text, uuid, text) from public, anon, authenticated;
grant execute on function public.get_push_targets_for_event(text, uuid, text) to service_role;

-- 11. Scheduled sign-up notifications via pg_cron + pg_net + Vault
create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'push_cron_token') then
    perform vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'),
      'push_cron_token',
      'Internal shared secret for pg_cron -> send-push-notification'
    );
  end if;
end;
$$;

create or replace function public.verify_push_cron_token(p_token text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_expected text;
begin
  if p_token is null or length(p_token) < 16 then
    return false;
  end if;

  select decrypted_secret
  into v_expected
  from vault.decrypted_secrets
  where name = 'push_cron_token'
  limit 1;

  return v_expected is not null and p_token = v_expected;
end;
$$;

revoke all on function public.verify_push_cron_token(text) from public, anon, authenticated;
grant execute on function public.verify_push_cron_token(text) to service_role;

create or replace function public.dispatch_scheduled_signup_notifications()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_token text;
  v_url text := 'https://nmmvthykgstudxudurro.supabase.co/functions/v1/send-push-notification';
  v_headers jsonb;
  v_rec record;
  v_notif_type text;
  v_event_key text;
begin
  select decrypted_secret
  into v_token
  from vault.decrypted_secrets
  where name = 'push_cron_token'
  limit 1;

  if v_token is null then
    return;
  end if;

  v_headers := jsonb_build_object(
    'Content-Type', 'application/json',
    'x-cron-token', v_token
  );

  for v_rec in
    select cs.id, cs.title, cs.session_date, cs.level
    from public.clinic_sessions cs
    where cs.is_active = true
      and cs.is_open = true
      and cs.signup_opens_at is not null
      and cs.signup_opens_at <= now()
      and cs.signup_opens_at >= now() - interval '30 minutes'
      and (cs.signup_closes_at is null or cs.signup_closes_at > now())
  loop
    v_notif_type := case
      when v_rec.level = 'Intermediate' then 'intermediate_clinic_signup'
      else 'beginner_clinic_signup'
    end;
    v_event_key := v_notif_type || ':' || v_rec.id::text;

    if not exists (
      select 1 from public.notification_dispatch_log where event_key = v_event_key
    ) then
      perform net.http_post(
        url := v_url,
        headers := v_headers,
        body := jsonb_build_object(
          'type', v_notif_type,
          'sessionId', v_rec.id,
          'sessionTitle', coalesce(v_rec.title, ''),
          'sessionDate', coalesce(v_rec.session_date::text, ''),
          'eventKey', v_event_key
        )
      );
    end if;
  end loop;

  for v_rec in
    select os.id, os.title, os.session_date
    from public.opengym_sessions os
    where os.is_active = true
      and os.is_open = true
      and os.signup_opens_at is not null
      and os.signup_opens_at <= now()
      and os.signup_opens_at >= now() - interval '30 minutes'
      and (os.signup_closes_at is null or os.signup_closes_at > now())
  loop
    v_event_key := 'opengym_signup:' || v_rec.id::text;

    if not exists (
      select 1 from public.notification_dispatch_log where event_key = v_event_key
    ) then
      perform net.http_post(
        url := v_url,
        headers := v_headers,
        body := jsonb_build_object(
          'type', 'opengym_signup',
          'sessionId', v_rec.id,
          'sessionTitle', coalesce(v_rec.title, ''),
          'sessionDate', coalesce(v_rec.session_date::text, ''),
          'eventKey', v_event_key
        )
      );
    end if;
  end loop;
end;
$$;

revoke all on function public.dispatch_scheduled_signup_notifications() from public, anon, authenticated;

do $$
declare
  v_job_id bigint;
begin
  select jobid into v_job_id from cron.job where jobname = 'dispatch-scheduled-signup-notifications';
  if v_job_id is not null then
    perform cron.unschedule(v_job_id);
  end if;
  perform cron.schedule(
    'dispatch-scheduled-signup-notifications',
    '*/2 * * * *',
    'select public.dispatch_scheduled_signup_notifications();'
  );
end;
$$;

notify pgrst, 'reload schema';
