-- ============================================================================
-- Include group_id on all lottery player entries in get_public_clinic_state
-- so the public sign-up page can display sign-up group badges (including mixed groups).
-- ============================================================================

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
  v_pending_main_players jsonb := '[]'::jsonb;
  v_pending_main_count integer := 0;
  v_selected_intermediate jsonb := '[]'::jsonb;
  v_waitlisted_intermediate jsonb := '[]'::jsonb;
  v_pending_intermediate_players jsonb := '[]'::jsonb;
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
      'pending_main_players', '[]'::jsonb,
      'pending_main_count', 0,
      'selected_intermediate_players', '[]'::jsonb,
      'waitlisted_intermediate_players', '[]'::jsonb,
      'pending_intermediate_players', '[]'::jsonb,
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
    select coalesce(
      jsonb_agg(
        (
          jsonb_build_object('name', p.name, 'skill_level', p.skill_level, 'group_id', s.group_id)
          || case when v_is_clinic_admin then jsonb_build_object('phone', p.phone) else '{}'::jsonb end
        )
        order by s.created_at asc
      ),
      '[]'::jsonb
    )
    into v_pending_main_players
    from public.clinic_signups s
    join public.players p on p.phone = s.player_phone
    where s.session_id = v_session.id
      and s.withdrawn_at is null
      and s.lottery_pool = 'main'
      and s.status = 'lottery_pending';

    v_pending_main_count := jsonb_array_length(v_pending_main_players);

    select coalesce(
      jsonb_agg(
        (
          jsonb_build_object('name', p.name, 'skill_level', p.skill_level, 'group_id', s.group_id)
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
          jsonb_build_object('name', p.name, 'waitlist_order', s.waitlist_order, 'group_id', s.group_id)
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

    select coalesce(
      jsonb_agg(
        (
          jsonb_build_object('name', p.name, 'skill_level', p.skill_level, 'group_id', s.group_id)
          || case when v_is_clinic_admin then jsonb_build_object('phone', p.phone) else '{}'::jsonb end
        )
        order by s.created_at asc
      ),
      '[]'::jsonb
    )
    into v_pending_intermediate_players
    from public.clinic_signups s
    join public.players p on p.phone = s.player_phone
    where s.session_id = v_session.id
      and s.withdrawn_at is null
      and s.lottery_pool = 'intermediate'
      and s.status = 'lottery_pending';

    v_pending_intermediate_count := jsonb_array_length(v_pending_intermediate_players);

    select coalesce(
      jsonb_agg(
        (
          jsonb_build_object('name', p.name, 'skill_level', p.skill_level, 'group_id', s.group_id)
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
          jsonb_build_object('name', p.name, 'waitlist_order', s.waitlist_order, 'group_id', s.group_id)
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
    select coalesce(
      jsonb_agg(
        (
          jsonb_build_object('name', p.name, 'skill_level', p.skill_level, 'group_id', s.group_id)
          || case when v_is_clinic_admin then jsonb_build_object('phone', p.phone) else '{}'::jsonb end
        )
        order by s.created_at asc
      ),
      '[]'::jsonb
    )
    into v_pending_main_players
    from public.clinic_signups s
    join public.players p on p.phone = s.player_phone
    where s.session_id = v_session.id
      and s.withdrawn_at is null
      and s.lottery_pool = 'main'
      and s.status in ('lottery_pending', 'selected', 'waitlisted');

    v_pending_main_count := jsonb_array_length(v_pending_main_players);

    select coalesce(
      jsonb_agg(
        (
          jsonb_build_object('name', p.name, 'skill_level', p.skill_level, 'group_id', s.group_id)
          || case when v_is_clinic_admin then jsonb_build_object('phone', p.phone) else '{}'::jsonb end
        )
        order by s.created_at asc
      ),
      '[]'::jsonb
    )
    into v_pending_intermediate_players
    from public.clinic_signups s
    join public.players p on p.phone = s.player_phone
    where s.session_id = v_session.id
      and s.withdrawn_at is null
      and s.lottery_pool = 'intermediate'
      and s.status in ('lottery_pending', 'selected', 'waitlisted');

    v_pending_intermediate_count := jsonb_array_length(v_pending_intermediate_players);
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
    'pending_main_players', v_pending_main_players,
    'pending_main_count', v_pending_main_count,
    'selected_intermediate_players', v_selected_intermediate,
    'waitlisted_intermediate_players', v_waitlisted_intermediate,
    'pending_intermediate_players', v_pending_intermediate_players,
    'spectator_players', v_spectators,
    'pending_intermediate_count', v_pending_intermediate_count,
    'my_signup', v_my_signup,
    'my_clinic_warnings', v_my_clinic_warnings,
    'my_clinic_blacklisted_until', v_my_clinic_blacklisted_until,
    'is_host', (v_auth_phone is not null and v_session.host_phone is not null and v_session.host_phone = v_auth_phone)
  );
end;
$function$;
