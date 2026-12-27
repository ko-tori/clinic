-- ============================================================================
-- Clinic 24-Hour Grace Window, Waitlist Auto-Fill & Automated Deadline Cron
-- ============================================================================

-- 1. Schema update
alter table public.clinic_sessions
  add column if not exists waitlist_auto_filled_at timestamptz;

-- 2. Auto-fill clinic waitlist (runs automatically after 24h grace window or manually by admin/host)
create or replace function public.auto_fill_clinic_waitlist(
  p_session_id uuid,
  p_force boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_session record;
  v_now timestamptz := now();
  v_pools text[] := '{}'::text[];
  v_pool text;
  v_cap integer;
  v_selected_count integer;
  v_spots_left integer;
  v_chosen_group text;
  v_chosen_size integer;
  v_mem record;
  v_promoted jsonb := '[]'::jsonb;
begin
  if coalesce(p_force, false) then
    if not (coalesce(public.is_clinic_admin(), false) or coalesce(public.is_clinic_session_host(p_session_id), false)) then
      return jsonb_build_object('ok', false, 'error', 'Not authorized.');
    end if;
  end if;

  select *
  into v_session
  from public.clinic_sessions
  where id = p_session_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'Clinic session not found.');
  end if;

  if not coalesce(p_force, false) then
    if v_session.lottery_drawn_at is null
       or v_session.waitlist_auto_filled_at is not null
       or v_session.signup_closes_at is null
       or v_now < v_session.signup_closes_at + interval '24 hours' then
      return jsonb_build_object('ok', false, 'skipped', true);
    end if;
  end if;

  if coalesce(v_session.is_lottery, false) then
    v_pools := array_append(v_pools, 'main');
  end if;
  if v_session.level = 'Beginner' then
    v_pools := array_append(v_pools, 'intermediate');
  end if;

  foreach v_pool in array v_pools
  loop
    v_cap := case
      when v_pool = 'main' then coalesce(v_session.slot_cap, 24)
      else coalesce(v_session.intermediate_slot_cap, 6)
    end;

    select count(*)::integer
    into v_selected_count
    from public.clinic_signups
    where session_id = p_session_id
      and withdrawn_at is null
      and lottery_pool = v_pool
      and status = 'selected';

    v_spots_left := greatest(0, v_cap - v_selected_count);

    while v_spots_left > 0 loop
      select
        coalesce(s.group_id::text, 'solo-' || s.id::text) as group_key,
        count(*)::integer as member_count
      into v_chosen_group, v_chosen_size
      from public.clinic_signups s
      where s.session_id = p_session_id
        and s.withdrawn_at is null
        and s.lottery_pool = v_pool
        and s.status = 'waitlisted'
      group by coalesce(s.group_id::text, 'solo-' || s.id::text)
      having count(*) <= v_spots_left
      order by min(s.waitlist_order) asc nulls last, min(s.id::text) asc
      limit 1;

      exit when v_chosen_group is null;

      for v_mem in
        select
          s.id as signup_id,
          s.player_phone,
          p.name
        from public.clinic_signups s
        join public.players p on p.phone = s.player_phone
        where s.session_id = p_session_id
          and s.withdrawn_at is null
          and s.lottery_pool = v_pool
          and s.status = 'waitlisted'
          and coalesce(s.group_id::text, 'solo-' || s.id::text) = v_chosen_group
        order by s.waitlist_order asc nulls last, s.id asc
      loop
        update public.clinic_signups
        set status = 'selected',
            waitlist_order = null
        where id = v_mem.signup_id;

        insert into public.clinic_player_profiles (player_phone, extra_tickets, consecutive_losses, updated_at)
        values (v_mem.player_phone, 0, 0, v_now)
        on conflict (player_phone) do update
          set extra_tickets = 0,
              consecutive_losses = 0,
              updated_at = v_now;

        perform public.log_activity(
          'clinic',
          'waitlist_promoted',
          v_mem.player_phone,
          v_mem.name,
          'Promoted from waitlist for ' || v_session.title,
          v_mem.player_phone,
          v_mem.name,
          v_session.id,
          v_session.title,
          jsonb_build_object('lottery_pool', v_pool, 'auto', not coalesce(p_force, false))
        );

        v_promoted := v_promoted || jsonb_build_array(
          jsonb_build_object('name', v_mem.name, 'pool', v_pool)
        );
      end loop;

      v_spots_left := v_spots_left - v_chosen_size;
    end loop;

    -- Re-sequence remaining waitlisted players in this pool
    with ranked as (
      select
        id,
        row_number() over (order by waitlist_order asc nulls last, id asc)::integer as new_order
      from public.clinic_signups
      where session_id = p_session_id
        and withdrawn_at is null
        and lottery_pool = v_pool
        and status = 'waitlisted'
    )
    update public.clinic_signups s
    set waitlist_order = ranked.new_order
    from ranked
    where s.id = ranked.id;
  end loop;

  update public.clinic_sessions
  set waitlist_auto_filled_at = v_now
  where id = p_session_id;

  return jsonb_build_object(
    'ok', true,
    'promoted_count', jsonb_array_length(v_promoted),
    'promoted', v_promoted
  );
end;
$function$;

revoke execute on function public.auto_fill_clinic_waitlist(uuid, boolean) from public, anon;
grant execute on function public.auto_fill_clinic_waitlist(uuid, boolean) to authenticated;

-- 3. Update withdraw_clinic_group_signup (24-hour penalty-free grace window after close/draw)
create or replace function public.withdraw_clinic_group_signup(
  p_session_id uuid,
  p_withdraw_group boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_phone text;
  v_session record;
  v_existing record;
  v_withdrawn_names jsonb := '[]'::jsonb;
  v_penalties jsonb := '[]'::jsonb;
  v_member record;
  v_public_prev_status text;
  v_penalty_starts_at timestamptz;
  v_is_late boolean := false;
  v_prev_warnings integer;
  v_next_warnings integer;
  v_prev_ban timestamptz;
  v_next_ban timestamptz;
  v_triggered_ban boolean;
  v_now timestamptz := now();
begin
  v_phone := public.get_authenticated_player_phone();
  if v_phone is null then
    return jsonb_build_object('ok', false, 'error', 'Please log in to withdraw from clinic.');
  end if;

  select id, title, is_open, signup_closes_at, lottery_drawn_at, lottery_results_visible
  into v_session
  from public.clinic_sessions
  where id = p_session_id;

  if v_session.id is null then
    return jsonb_build_object('ok', false, 'error', 'Clinic session not found.');
  end if;

  v_penalty_starts_at := case
    when v_session.signup_closes_at is not null then v_session.signup_closes_at + interval '24 hours'
    when v_session.lottery_drawn_at is not null then v_session.lottery_drawn_at + interval '24 hours'
    else null
  end;

  v_is_late := case
    when v_penalty_starts_at is not null then v_now >= v_penalty_starts_at
    else not v_session.is_open
  end;

  select s.id, s.group_id, s.status, s.lottery_pool, p.name
  into v_existing
  from public.clinic_signups s
  join public.players p on p.phone = s.player_phone
  where s.session_id = p_session_id
    and s.player_phone = v_phone
    and s.withdrawn_at is null
  limit 1;

  if v_existing.id is null then
    return jsonb_build_object('ok', false, 'error', 'No active sign-up found for your account in this clinic.');
  end if;

  if coalesce(p_withdraw_group, false) and v_existing.group_id is not null then
    for v_member in
      select s.id as signup_id, s.status, p.phone, p.name
      from public.clinic_signups s
      join public.players p on p.phone = s.player_phone
      where s.session_id = p_session_id
        and s.group_id = v_existing.group_id
        and s.withdrawn_at is null
      order by p.name
    loop
      v_withdrawn_names := v_withdrawn_names || jsonb_build_array(v_member.name);

      if v_is_late and v_member.status in ('confirmed', 'selected', 'lottery_pending') then
        insert into public.clinic_player_profiles (player_phone)
        values (v_member.phone)
        on conflict (player_phone) do nothing;

        select coalesce(late_withdrawal_warnings, 0), blacklisted_until
        into v_prev_warnings, v_prev_ban
        from public.clinic_player_profiles
        where player_phone = v_member.phone;

        v_next_warnings := v_prev_warnings + 1;
        v_triggered_ban := v_prev_warnings >= 1;
        v_next_ban := case
          when v_triggered_ban then greatest(coalesce(v_prev_ban, v_now), v_now) + interval '1 month'
          else v_prev_ban
        end;

        update public.clinic_player_profiles
        set late_withdrawal_warnings = v_next_warnings,
            blacklisted_until = v_next_ban,
            updated_at = v_now
        where player_phone = v_member.phone;

        v_penalties := v_penalties || jsonb_build_array(
          jsonb_build_object(
            'name', v_member.name,
            'phone', v_member.phone,
            'warnings', v_next_warnings,
            'blacklisted', v_triggered_ban,
            'blacklisted_until', v_next_ban
          )
        );
      end if;

      perform public.log_activity(
        'clinic',
        'withdrawal',
        v_member.phone,
        v_member.name,
        case when v_is_late then 'Late withdrawal (group) from ' || v_session.title else 'Withdrew (group) from ' || v_session.title end,
        v_phone,
        v_existing.name,
        v_session.id,
        v_session.title,
        jsonb_build_object('is_group', true, 'is_late_withdrawal', v_is_late)
      );
    end loop;

    update public.clinic_signups
    set withdrawn_at = v_now,
        group_id = null
    where session_id = p_session_id
      and group_id = v_existing.group_id
      and withdrawn_at is null;

    return jsonb_build_object(
      'ok', true,
      'is_group', true,
      'name', v_existing.name,
      'withdrawn_names', v_withdrawn_names,
      'is_late_withdrawal', v_is_late,
      'penalties', v_penalties
    );
  end if;

  if v_is_late and v_existing.status in ('confirmed', 'selected', 'lottery_pending') then
    insert into public.clinic_player_profiles (player_phone)
    values (v_phone)
    on conflict (player_phone) do nothing;

    select coalesce(late_withdrawal_warnings, 0), blacklisted_until
    into v_prev_warnings, v_prev_ban
    from public.clinic_player_profiles
    where player_phone = v_phone;

    v_next_warnings := v_prev_warnings + 1;
    v_triggered_ban := v_prev_warnings >= 1;
    v_next_ban := case
      when v_triggered_ban then greatest(coalesce(v_prev_ban, v_now), v_now) + interval '1 month'
      else v_prev_ban
    end;

    update public.clinic_player_profiles
    set late_withdrawal_warnings = v_next_warnings,
        blacklisted_until = v_next_ban,
        updated_at = v_now
    where player_phone = v_phone;

    v_penalties := v_penalties || jsonb_build_array(
      jsonb_build_object(
        'name', v_existing.name,
        'phone', v_phone,
        'warnings', v_next_warnings,
        'blacklisted', v_triggered_ban,
        'blacklisted_until', v_next_ban
      )
    );
  end if;

  update public.clinic_signups
  set withdrawn_at = v_now,
      group_id = null
  where id = v_existing.id;

  perform public.log_activity(
    'clinic',
    'withdrawal',
    v_phone,
    v_existing.name,
    case when v_is_late then 'Late withdrawal from ' || v_session.title else 'Withdrew from ' || v_session.title end,
    v_phone,
    v_existing.name,
    v_session.id,
    v_session.title,
    jsonb_build_object('is_group', false, 'is_late_withdrawal', v_is_late)
  );

  if v_session.lottery_drawn_at is not null
     and not coalesce(v_session.lottery_results_visible, false)
     and v_existing.status in ('selected', 'waitlisted') then
    v_public_prev_status := 'lottery_pending';
  else
    v_public_prev_status := v_existing.status;
  end if;

  return jsonb_build_object(
    'ok', true,
    'is_group', false,
    'name', v_existing.name,
    'withdrawn_names', jsonb_build_array(v_existing.name),
    'previous_status', v_public_prev_status,
    'is_late_withdrawal', v_is_late,
    'penalties', v_penalties
  );
end;
$function$;

-- 4. Update get_public_clinic_state() to trigger waitlist auto-fill & expose grace window timestamps
create or replace function public.get_public_clinic_state()
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_session record;
  v_effective_open boolean := false;
  v_results_visible boolean := false;
  v_is_clinic_admin boolean := false;
  v_confirmed jsonb := '[]'::jsonb;
  v_selected_main jsonb := '[]'::jsonb;
  v_waitlisted_main jsonb := '[]'::jsonb;
  v_pending_main_count integer := 0;
  v_selected_intermediate jsonb := '[]'::jsonb;
  v_waitlisted_intermediate jsonb := '[]'::jsonb;
  v_spectators jsonb := '[]'::jsonb;
  v_pending_intermediate_count integer := 0;
  v_auth_phone text;
  v_my_row record;
  v_my_group_members jsonb := '[]'::jsonb;
  v_my_signup jsonb := null;
  v_my_status text;
  v_my_waitlist_order integer;
  v_my_clinic_warnings integer := 0;
  v_my_clinic_blacklisted_until timestamptz := null;
  v_drop_penalty_starts_at timestamptz := null;
begin
  v_is_clinic_admin := coalesce(public.is_clinic_admin(), false);

  select
    cs.id, cs.title, cs.level, cs.session_date, cs.event_time, cs.location,
    cs.is_open, cs.is_lottery, cs.slot_cap, cs.extras_active, cs.intermediate_slot_cap,
    cs.signup_opens_at, cs.signup_closes_at,
    cs.lottery_drawn_at, cs.lottery_results_visible, cs.waitlist_auto_filled_at,
    cs.host_phone, cs.schedule, hp.name as host_name
  into v_session
  from public.clinic_sessions cs
  left join public.players hp on hp.phone = cs.host_phone
  where cs.is_active = true
  order by cs.created_at desc
  limit 1;

  v_auth_phone := public.get_authenticated_player_phone();
  if v_auth_phone is not null then
    select coalesce(cp.late_withdrawal_warnings, 0), cp.blacklisted_until
    into v_my_clinic_warnings, v_my_clinic_blacklisted_until
    from public.clinic_player_profiles cp
    where cp.player_phone = v_auth_phone;

    v_my_clinic_warnings := coalesce(v_my_clinic_warnings, 0);
  end if;

  if v_session is null then
    return jsonb_build_object(
      'session', null,
      'confirmed_players', '[]'::jsonb,
      'selected_main_players', '[]'::jsonb,
      'waitlisted_main_players', '[]'::jsonb,
      'pending_main_count', 0,
      'selected_intermediate_players', '[]'::jsonb,
      'waitlisted_intermediate_players', '[]'::jsonb,
      'spectator_players', '[]'::jsonb,
      'pending_intermediate_count', 0,
      'my_signup', null,
      'my_clinic_warnings', v_my_clinic_warnings,
      'my_clinic_blacklisted_until', v_my_clinic_blacklisted_until,
      'is_host', false
    );
  end if;

  if v_session.is_open
     and v_session.lottery_drawn_at is null
     and v_session.signup_closes_at is not null
     and now() >= v_session.signup_closes_at then
    perform public.auto_draw_clinic_lottery(v_session.id);

    select
      cs.id, cs.title, cs.level, cs.session_date, cs.event_time, cs.location,
      cs.is_open, cs.is_lottery, cs.slot_cap, cs.extras_active, cs.intermediate_slot_cap,
      cs.signup_opens_at, cs.signup_closes_at,
      cs.lottery_drawn_at, cs.lottery_results_visible, cs.waitlist_auto_filled_at,
      cs.host_phone, cs.schedule, hp.name as host_name
    into v_session
    from public.clinic_sessions cs
    left join public.players hp on hp.phone = cs.host_phone
    where cs.id = v_session.id;
  end if;

  if v_session.lottery_drawn_at is not null
     and v_session.waitlist_auto_filled_at is null
     and v_session.signup_closes_at is not null
     and now() >= v_session.signup_closes_at + interval '24 hours' then
    perform public.auto_fill_clinic_waitlist(v_session.id, false);

    select
      cs.id, cs.title, cs.level, cs.session_date, cs.event_time, cs.location,
      cs.is_open, cs.is_lottery, cs.slot_cap, cs.extras_active, cs.intermediate_slot_cap,
      cs.signup_opens_at, cs.signup_closes_at,
      cs.lottery_drawn_at, cs.lottery_results_visible, cs.waitlist_auto_filled_at,
      cs.host_phone, cs.schedule, hp.name as host_name
    into v_session
    from public.clinic_sessions cs
    left join public.players hp on hp.phone = cs.host_phone
    where cs.id = v_session.id;
  end if;

  v_drop_penalty_starts_at := case
    when v_session.signup_closes_at is not null then v_session.signup_closes_at + interval '24 hours'
    when v_session.lottery_drawn_at is not null then v_session.lottery_drawn_at + interval '24 hours'
    else null
  end;

  v_effective_open := v_session.is_open
    and (v_session.signup_opens_at is null or now() >= v_session.signup_opens_at)
    and (v_session.signup_closes_at is null or now() < v_session.signup_closes_at);

  v_results_visible := v_session.lottery_drawn_at is not null
    and coalesce(v_session.lottery_results_visible, false);

  select coalesce(
    jsonb_agg(
      (
        jsonb_build_object('name', p.name, 'skill_level', p.skill_level)
        || case when v_is_clinic_admin then jsonb_build_object('phone', p.phone) else '{}'::jsonb end
      )
      order by s.created_at asc
    ),
    '[]'::jsonb
  )
  into v_confirmed
  from public.clinic_signups s
  join public.players p on p.phone = s.player_phone
  where s.session_id = v_session.id
    and s.withdrawn_at is null
    and s.status = 'confirmed';

  select coalesce(
    jsonb_agg(
      (
        jsonb_build_object('name', p.name, 'skill_level', p.skill_level)
        || case when v_is_clinic_admin then jsonb_build_object('phone', p.phone) else '{}'::jsonb end
      )
      order by s.created_at asc
    ),
    '[]'::jsonb
  )
  into v_spectators
  from public.clinic_signups s
  join public.players p on p.phone = s.player_phone
  where s.session_id = v_session.id
    and s.withdrawn_at is null
    and s.status = 'spectator';

  if v_results_visible then
    select count(*) into v_pending_main_count
    from public.clinic_signups
    where session_id = v_session.id
      and withdrawn_at is null
      and lottery_pool = 'main'
      and status = 'lottery_pending';

    select coalesce(
      jsonb_agg(
        (
          jsonb_build_object('name', p.name, 'skill_level', p.skill_level)
          || case when v_is_clinic_admin then jsonb_build_object('phone', p.phone) else '{}'::jsonb end
        )
        order by p.name asc
      ),
      '[]'::jsonb
    )
    into v_selected_main
    from public.clinic_signups s
    join public.players p on p.phone = s.player_phone
    where s.session_id = v_session.id
      and s.withdrawn_at is null
      and s.lottery_pool = 'main'
      and s.status = 'selected';

    select coalesce(
      jsonb_agg(
        (
          jsonb_build_object('name', p.name, 'waitlist_order', s.waitlist_order)
          || case when v_is_clinic_admin then jsonb_build_object('phone', p.phone) else '{}'::jsonb end
        )
        order by s.waitlist_order asc nulls last, p.name asc
      ),
      '[]'::jsonb
    )
    into v_waitlisted_main
    from public.clinic_signups s
    join public.players p on p.phone = s.player_phone
    where s.session_id = v_session.id
      and s.withdrawn_at is null
      and s.lottery_pool = 'main'
      and s.status = 'waitlisted';

    select count(*) into v_pending_intermediate_count
    from public.clinic_signups
    where session_id = v_session.id
      and withdrawn_at is null
      and lottery_pool = 'intermediate'
      and status = 'lottery_pending';

    select coalesce(
      jsonb_agg(
        (
          jsonb_build_object('name', p.name, 'skill_level', p.skill_level)
          || case when v_is_clinic_admin then jsonb_build_object('phone', p.phone) else '{}'::jsonb end
        )
        order by p.name asc
      ),
      '[]'::jsonb
    )
    into v_selected_intermediate
    from public.clinic_signups s
    join public.players p on p.phone = s.player_phone
    where s.session_id = v_session.id
      and s.withdrawn_at is null
      and s.lottery_pool = 'intermediate'
      and s.status = 'selected';

    select coalesce(
      jsonb_agg(
        (
          jsonb_build_object('name', p.name, 'waitlist_order', s.waitlist_order)
          || case when v_is_clinic_admin then jsonb_build_object('phone', p.phone) else '{}'::jsonb end
        )
        order by s.waitlist_order asc nulls last, p.name asc
      ),
      '[]'::jsonb
    )
    into v_waitlisted_intermediate
    from public.clinic_signups s
    join public.players p on p.phone = s.player_phone
    where s.session_id = v_session.id
      and s.withdrawn_at is null
      and s.lottery_pool = 'intermediate'
      and s.status = 'waitlisted';
  else
    select count(*) into v_pending_main_count
    from public.clinic_signups
    where session_id = v_session.id
      and withdrawn_at is null
      and lottery_pool = 'main'
      and status in ('lottery_pending', 'selected', 'waitlisted');

    select count(*) into v_pending_intermediate_count
    from public.clinic_signups
    where session_id = v_session.id
      and withdrawn_at is null
      and lottery_pool = 'intermediate'
      and status in ('lottery_pending', 'selected', 'waitlisted');
  end if;

  if v_auth_phone is not null then
    select s.id, s.group_id, s.status, s.lottery_pool, s.waitlist_order, p.name,
           coalesce(cp.late_withdrawal_warnings, 0) as late_withdrawal_warnings
    into v_my_row
    from public.clinic_signups s
    join public.players p on p.phone = s.player_phone
    left join public.clinic_player_profiles cp on cp.player_phone = p.phone
    where s.session_id = v_session.id
      and s.player_phone = v_auth_phone
      and s.withdrawn_at is null
    limit 1;

    if v_my_row.id is not null then
      if v_my_row.group_id is not null then
        select coalesce(
          jsonb_agg(
            jsonb_build_object(
              'name', p.name,
              'phone', p.phone,
              'is_me', p.phone = v_auth_phone,
              'late_withdrawal_warnings', coalesce(cp.late_withdrawal_warnings, 0)
            )
            order by (p.phone = v_auth_phone) desc, p.name asc
          ),
          '[]'::jsonb
        )
        into v_my_group_members
        from public.clinic_signups s
        join public.players p on p.phone = s.player_phone
        left join public.clinic_player_profiles cp on cp.player_phone = p.phone
        where s.session_id = v_session.id
          and s.group_id = v_my_row.group_id
          and s.withdrawn_at is null;
      end if;

      if not v_results_visible and v_my_row.status in ('selected', 'waitlisted') then
        v_my_status := 'lottery_pending';
        v_my_waitlist_order := null;
      else
        v_my_status := v_my_row.status;
        v_my_waitlist_order := v_my_row.waitlist_order;
      end if;

      v_my_signup := jsonb_build_object(
        'id', v_my_row.id,
        'group_id', v_my_row.group_id,
        'status', v_my_status,
        'lottery_pool', v_my_row.lottery_pool,
        'waitlist_order', v_my_waitlist_order,
        'name', v_my_row.name,
        'late_withdrawal_warnings', v_my_row.late_withdrawal_warnings,
        'group_members', v_my_group_members
      );
    end if;
  end if;

  return jsonb_build_object(
    'session', (
      jsonb_build_object(
        'id', v_session.id,
        'title', v_session.title,
        'level', v_session.level,
        'session_date', v_session.session_date,
        'event_time', v_session.event_time,
        'location', v_session.location,
        'is_open', v_effective_open,
        'raw_is_open', v_session.is_open,
        'is_lottery', coalesce(v_session.is_lottery, false),
        'slot_cap', coalesce(v_session.slot_cap, 24),
        'extras_active', coalesce(v_session.extras_active, false),
        'intermediate_slot_cap', v_session.intermediate_slot_cap,
        'signup_opens_at', v_session.signup_opens_at,
        'signup_closes_at', v_session.signup_closes_at,
        'drop_penalty_starts_at', v_drop_penalty_starts_at,
        'lottery_drawn_at', v_session.lottery_drawn_at,
        'lottery_results_visible', coalesce(v_session.lottery_results_visible, false),
        'waitlist_auto_filled_at', v_session.waitlist_auto_filled_at,
        'host_name', v_session.host_name,
        'schedule', v_session.schedule
      )
      || case when v_is_clinic_admin then jsonb_build_object('host_phone', v_session.host_phone) else '{}'::jsonb end
    ),
    'confirmed_players', v_confirmed,
    'selected_main_players', v_selected_main,
    'waitlisted_main_players', v_waitlisted_main,
    'pending_main_count', v_pending_main_count,
    'selected_intermediate_players', v_selected_intermediate,
    'waitlisted_intermediate_players', v_waitlisted_intermediate,
    'spectator_players', v_spectators,
    'pending_intermediate_count', v_pending_intermediate_count,
    'my_signup', v_my_signup,
    'my_clinic_warnings', v_my_clinic_warnings,
    'my_clinic_blacklisted_until', v_my_clinic_blacklisted_until,
    'is_host', (v_auth_phone is not null and v_session.host_phone is not null and v_session.host_phone = v_auth_phone)
  );
end;
$function$;

-- 5. Scheduled deadline processor (pg_cron every 5 minutes)
create or replace function public.process_clinic_deadlines()
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_rec record;
begin
  for v_rec in
    select id
    from public.clinic_sessions
    where is_active = true
      and is_open = true
      and lottery_drawn_at is null
      and signup_closes_at is not null
      and now() >= signup_closes_at
  loop
    perform public.auto_draw_clinic_lottery(v_rec.id);
  end loop;

  for v_rec in
    select id
    from public.clinic_sessions
    where is_active = true
      and lottery_drawn_at is not null
      and waitlist_auto_filled_at is null
      and signup_closes_at is not null
      and now() >= signup_closes_at + interval '24 hours'
  loop
    perform public.auto_fill_clinic_waitlist(v_rec.id, false);
  end loop;
end;
$function$;

revoke execute on function public.process_clinic_deadlines() from public, anon, authenticated;

do $$
begin
  perform cron.unschedule(jobid)
  from cron.job
  where jobname = 'process-clinic-deadlines';
end $$;

select cron.schedule(
  'process-clinic-deadlines',
  '*/5 * * * *',
  'select public.process_clinic_deadlines();'
);
