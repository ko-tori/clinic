-- ============================================================================
-- Open Gym Per-Session Scorers & Admin Audit Log Migration
--
-- 1. Scope public.opengym_scorers per session_id (composite PK: session_id, player_phone)
--    so scorers can only edit the live score of the specific Open Gym session
--    they were assigned to.
-- 2. Update is_opengym_scorer(p_session_id), update_opengym_live_score(), and
--    get_public_opengym_state() to enforce per-session scorer authorization.
-- 3. Add immutable public.opengym_audit_logs table + log_opengym_audit_event() RPC.
-- ============================================================================

-- 1. Create per-session scorers table (composite PK: session_id, player_phone)
create table if not exists public.opengym_session_scorers (
  session_id uuid not null references public.opengym_sessions(id) on delete cascade,
  player_phone text not null references public.players(phone) on delete cascade,
  added_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (session_id, player_phone)
);

create index if not exists idx_opengym_session_scorers_phone
  on public.opengym_session_scorers (player_phone);

alter table public.opengym_session_scorers enable row level security;

drop policy if exists "admins_all_opengym_session_scorers" on public.opengym_session_scorers;
create policy "admins_all_opengym_session_scorers" on public.opengym_session_scorers
  for all to authenticated
  using (public.is_opengym_admin())
  with check (public.is_opengym_admin());

grant select, insert, delete on table public.opengym_session_scorers to authenticated;

-- 2. Per-session scorer check function
create or replace function public.is_opengym_scorer(p_session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_session_id is not null and exists (
    select 1
    from public.opengym_session_scorers s
    where s.session_id = p_session_id
      and s.player_phone = public.get_authenticated_player_phone()
  );
$$;

revoke execute on function public.is_opengym_scorer(uuid) from public, anon;
grant execute on function public.is_opengym_scorer(uuid) to authenticated;

-- Update live score RPC to enforce per-session scorer permission
create or replace function public.update_opengym_live_score(
  p_session_id uuid,
  p_score_a integer,
  p_score_b integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.opengym_live_games%rowtype;
begin
  if (select auth.uid()) is null then
    return jsonb_build_object('ok', false, 'error', 'Authentication required.');
  end if;

  if not (public.is_opengym_admin() or public.is_opengym_scorer(p_session_id)) then
    return jsonb_build_object('ok', false, 'error', 'You do not have permission to score this Open Gym session.');
  end if;

  if p_score_a is null or p_score_b is null or p_score_a < 0 or p_score_b < 0 or p_score_a > 999 or p_score_b > 999 then
    return jsonb_build_object('ok', false, 'error', 'Invalid score values.');
  end if;

  update public.opengym_live_games
  set score_a = p_score_a,
      score_b = p_score_b,
      updated_at = now()
  where session_id = p_session_id
  returning * into v_row;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'No active live game found for this session.');
  end if;

  return jsonb_build_object(
    'ok', true,
    'live_game', jsonb_build_object(
      'session_id', v_row.session_id,
      'team_a', v_row.team_a,
      'team_b', v_row.team_b,
      'score_a', v_row.score_a,
      'score_b', v_row.score_b,
      'winning_score', v_row.winning_score,
      'updated_at', v_row.updated_at
    )
  );
end;
$$;

revoke execute on function public.update_opengym_live_score(uuid, integer, integer) from public, anon;
grant execute on function public.update_opengym_live_score(uuid, integer, integer) to authenticated;

-- Update get_public_opengym_state() to check per-session scorer permission
create or replace function public.get_public_opengym_state()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session record;
  v_signup_count integer := 0;
  v_selected jsonb := '[]'::jsonb;
  v_waitlisted jsonb := '[]'::jsonb;
  v_effective_open boolean := false;
  v_auth_phone text;
  v_my_row record;
  v_my_group_members jsonb := '[]'::jsonb;
  v_my_signup jsonb := null;
  v_live_game jsonb := null;
  v_can_score boolean := false;
begin
  select id, title, session_date, event_time, location, is_open, capacity, signup_opens_at, signup_closes_at, lottery_drawn_at
  into v_session
  from public.opengym_sessions
  where is_active = true
  order by created_at desc
  limit 1;

  if v_session is null then
    v_can_score := (select auth.uid()) is not null and public.is_opengym_admin();
    return jsonb_build_object(
      'session', null,
      'signup_count', 0,
      'selected_players', '[]'::jsonb,
      'waitlisted_players', '[]'::jsonb,
      'my_signup', null,
      'live_game', null,
      'can_score', v_can_score
    );
  end if;

  v_can_score := (select auth.uid()) is not null
    and (public.is_opengym_admin() or public.is_opengym_scorer(v_session.id));

  if v_session.is_open
     and v_session.lottery_drawn_at is null
     and v_session.signup_closes_at is not null
     and now() >= v_session.signup_closes_at then
    perform public.auto_draw_opengym_lottery(v_session.id);

    select id, title, session_date, event_time, location, is_open, capacity, signup_opens_at, signup_closes_at, lottery_drawn_at
    into v_session
    from public.opengym_sessions
    where id = v_session.id;
  end if;

  v_effective_open := v_session.is_open
    and (v_session.signup_opens_at is null or now() >= v_session.signup_opens_at)
    and (v_session.signup_closes_at is null or now() < v_session.signup_closes_at);

  select count(*) into v_signup_count
  from public.opengym_signups
  where session_id = v_session.id
    and withdrawn_at is null
    and status <> 'blacklisted';

  if v_session.lottery_drawn_at is not null then
    select coalesce(jsonb_agg(jsonb_build_object('name', p.name, 'team_number', s.team_number) order by p.name), '[]'::jsonb)
    into v_selected
    from public.opengym_signups s
    join public.players p on p.phone = s.player_phone
    where s.session_id = v_session.id
      and s.withdrawn_at is null
      and s.status = 'selected';

    select coalesce(
      jsonb_agg(
        jsonb_build_object('name', p.name, 'waitlist_order', s.waitlist_order)
        order by s.waitlist_order asc nulls last, p.name asc
      ),
      '[]'::jsonb
    )
    into v_waitlisted
    from public.opengym_signups s
    join public.players p on p.phone = s.player_phone
    where s.session_id = v_session.id
      and s.withdrawn_at is null
      and s.status = 'waitlisted';
  end if;

  select jsonb_build_object(
    'session_id', lg.session_id,
    'team_a', lg.team_a,
    'team_b', lg.team_b,
    'score_a', lg.score_a,
    'score_b', lg.score_b,
    'winning_score', lg.winning_score,
    'updated_at', lg.updated_at
  )
  into v_live_game
  from public.opengym_live_games lg
  where lg.session_id = v_session.id
  limit 1;

  v_auth_phone := public.get_authenticated_player_phone();
  if v_auth_phone is not null then
    select s.id, s.group_id, s.status, s.waitlist_order, s.team_number, p.name,
           coalesce(op.late_withdrawal_warnings, 0) as late_withdrawal_warnings
    into v_my_row
    from public.opengym_signups s
    join public.players p on p.phone = s.player_phone
    left join public.opengym_player_profiles op on op.player_phone = p.phone
    where s.session_id = v_session.id
      and s.player_phone = v_auth_phone
      and s.withdrawn_at is null
    limit 1;

    if v_my_row.id is not null then
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'name', p.name,
            'phone', p.phone,
            'is_me', p.phone = v_auth_phone,
            'late_withdrawal_warnings', coalesce(op.late_withdrawal_warnings, 0)
          )
          order by (p.phone = v_auth_phone) desc, p.name asc
        ),
        '[]'::jsonb
      )
      into v_my_group_members
      from public.opengym_signups s
      join public.players p on p.phone = s.player_phone
      left join public.opengym_player_profiles op on op.player_phone = p.phone
      where s.session_id = v_session.id
        and s.group_id = v_my_row.group_id
        and s.withdrawn_at is null;

      v_my_signup := jsonb_build_object(
        'id', v_my_row.id,
        'group_id', v_my_row.group_id,
        'status', v_my_row.status,
        'waitlist_order', v_my_row.waitlist_order,
        'team_number', v_my_row.team_number,
        'name', v_my_row.name,
        'late_withdrawal_warnings', v_my_row.late_withdrawal_warnings,
        'group_members', v_my_group_members
      );
    end if;
  end if;

  return jsonb_build_object(
    'session', jsonb_build_object(
      'id', v_session.id,
      'title', v_session.title,
      'session_date', v_session.session_date,
      'event_time', v_session.event_time,
      'location', v_session.location,
      'is_open', v_effective_open,
      'raw_is_open', v_session.is_open,
      'capacity', v_session.capacity,
      'signup_opens_at', v_session.signup_opens_at,
      'signup_closes_at', v_session.signup_closes_at,
      'lottery_drawn_at', v_session.lottery_drawn_at
    ),
    'signup_count', v_signup_count,
    'selected_players', v_selected,
    'waitlisted_players', v_waitlisted,
    'my_signup', v_my_signup,
    'live_game', v_live_game,
    'can_score', v_can_score
  );
end;
$$;

-- Drop old global 0-arg helper now that all callers pass p_session_id
drop function if exists public.is_opengym_scorer();

-- 3. Open Gym Admin Audit Log table & server-side logging RPC
create table if not exists public.opengym_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_name text,
  actor_email text,
  actor_phone text,
  actor_role text not null default 'admin' check (actor_role in ('admin')),
  category text not null check (category in ('session', 'signup', 'lottery', 'team', 'match', 'live_game', 'scorer', 'player', 'admin')),
  action text not null,
  target_type text,
  target_id text,
  target_label text,
  summary text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_opengym_audit_logs_created_at
  on public.opengym_audit_logs (created_at desc);

create index if not exists idx_opengym_audit_logs_category_created
  on public.opengym_audit_logs (category, created_at desc);

create index if not exists idx_opengym_audit_logs_actor_user_id
  on public.opengym_audit_logs (actor_user_id);

alter table public.opengym_audit_logs enable row level security;

drop policy if exists "opengym_admins_read_audit_logs" on public.opengym_audit_logs;
create policy "opengym_admins_read_audit_logs" on public.opengym_audit_logs
  for select to authenticated
  using (public.is_opengym_admin());

grant select on table public.opengym_audit_logs to authenticated;

create or replace function public.log_opengym_audit_event(
  p_category text,
  p_action text,
  p_summary text,
  p_target_type text default null,
  p_target_id text default null,
  p_target_label text default null,
  p_metadata jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_uid uuid := (select auth.uid());
  v_auth_phone text;
  v_actor_name text;
  v_actor_email text;
  v_actor_phone text;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'Authentication required.');
  end if;

  if not public.is_opengym_admin() then
    return jsonb_build_object('ok', false, 'error', 'Not authorized.');
  end if;

  v_auth_phone := public.get_authenticated_player_phone();

  select a.name, a.email, a.player_phone
  into v_actor_name, v_actor_email, v_actor_phone
  from public.opengym_admins a
  where a.user_id = v_uid
     or (v_auth_phone is not null and a.player_phone = v_auth_phone)
  order by (a.user_id = v_uid) desc
  limit 1;

  if v_actor_phone is null then
    v_actor_phone := v_auth_phone;
  end if;

  if v_actor_email is null then
    select u.email into v_actor_email
    from auth.users u
    where u.id = v_uid;
  end if;

  if (v_actor_name is null or trim(v_actor_name) = '') and v_actor_phone is not null then
    select p.name into v_actor_name
    from public.players p
    where p.phone = v_actor_phone;
  end if;

  insert into public.opengym_audit_logs (
    actor_user_id,
    actor_name,
    actor_email,
    actor_phone,
    actor_role,
    category,
    action,
    target_type,
    target_id,
    target_label,
    summary,
    metadata
  ) values (
    v_uid,
    nullif(trim(coalesce(v_actor_name, '')), ''),
    nullif(trim(coalesce(v_actor_email, '')), ''),
    nullif(trim(coalesce(v_actor_phone, '')), ''),
    'admin',
    p_category,
    p_action,
    p_target_type,
    p_target_id,
    p_target_label,
    coalesce(nullif(trim(p_summary), ''), p_action),
    coalesce(p_metadata, '{}'::jsonb)
  );

  return jsonb_build_object('ok', true);
end;
$$;

revoke execute on function public.log_opengym_audit_event(text, text, text, text, text, text, jsonb) from public, anon;
grant execute on function public.log_opengym_audit_event(text, text, text, text, text, text, jsonb) to authenticated;

notify pgrst, 'reload schema';
