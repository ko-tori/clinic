-- Add optional host-editable schedule text to clinic_sessions
ALTER TABLE public.clinic_sessions
  ADD COLUMN IF NOT EXISTS schedule text;

-- Update get_public_clinic_state() to:
--   1. Return session.schedule so hosts' schedules appear on /clinic when set
--   2. Include player phone numbers in roster arrays ONLY when caller is a clinic admin
CREATE OR REPLACE FUNCTION public.get_public_clinic_state()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
declare
  v_session record;
  v_effective_open boolean := false;
  v_results_visible boolean := false;
  v_is_clinic_admin boolean := false;
  v_confirmed jsonb := '[]'::jsonb;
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
begin
  v_is_clinic_admin := coalesce(public.is_clinic_admin(), false);

  select
    cs.id, cs.title, cs.level, cs.session_date, cs.event_time, cs.location,
    cs.is_open, cs.extras_active, cs.intermediate_slot_cap, cs.signup_opens_at, cs.signup_closes_at,
    cs.lottery_drawn_at, cs.lottery_results_visible, cs.host_phone, cs.schedule, hp.name as host_name
  into v_session
  from public.clinic_sessions cs
  left join public.players hp on hp.phone = cs.host_phone
  where cs.is_active = true
  order by cs.created_at desc
  limit 1;

  if v_session is null then
    return jsonb_build_object(
      'session', null,
      'confirmed_players', '[]'::jsonb,
      'selected_intermediate_players', '[]'::jsonb,
      'waitlisted_intermediate_players', '[]'::jsonb,
      'spectator_players', '[]'::jsonb,
      'pending_intermediate_count', 0,
      'my_signup', null,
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
      cs.is_open, cs.extras_active, cs.intermediate_slot_cap, cs.signup_opens_at, cs.signup_closes_at,
      cs.lottery_drawn_at, cs.lottery_results_visible, cs.host_phone, cs.schedule, hp.name as host_name
    into v_session
    from public.clinic_sessions cs
    left join public.players hp on hp.phone = cs.host_phone
    where cs.id = v_session.id;
  end if;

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
    select count(*)
    into v_pending_intermediate_count
    from public.clinic_signups
    where session_id = v_session.id
      and withdrawn_at is null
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
      and s.status = 'waitlisted';
  else
    select count(*)
    into v_pending_intermediate_count
    from public.clinic_signups
    where session_id = v_session.id
      and withdrawn_at is null
      and status in ('lottery_pending', 'selected', 'waitlisted');
  end if;

  v_auth_phone := public.get_authenticated_player_phone();
  if v_auth_phone is not null then
    select s.id, s.group_id, s.status, s.waitlist_order, p.name, coalesce(p.late_withdrawal_warnings, 0) as late_withdrawal_warnings
    into v_my_row
    from public.clinic_signups s
    join public.players p on p.phone = s.player_phone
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
              'late_withdrawal_warnings', coalesce(p.late_withdrawal_warnings, 0)
            )
            order by (p.phone = v_auth_phone) desc, p.name asc
          ),
          '[]'::jsonb
        )
        into v_my_group_members
        from public.clinic_signups s
        join public.players p on p.phone = s.player_phone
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
        'extras_active', coalesce(v_session.extras_active, false),
        'intermediate_slot_cap', v_session.intermediate_slot_cap,
        'signup_opens_at', v_session.signup_opens_at,
        'signup_closes_at', v_session.signup_closes_at,
        'lottery_drawn_at', v_session.lottery_drawn_at,
        'lottery_results_visible', coalesce(v_session.lottery_results_visible, false),
        'host_name', v_session.host_name,
        'schedule', v_session.schedule
      )
      || case when v_is_clinic_admin then jsonb_build_object('host_phone', v_session.host_phone) else '{}'::jsonb end
    ),
    'confirmed_players', v_confirmed,
    'selected_intermediate_players', v_selected_intermediate,
    'waitlisted_intermediate_players', v_waitlisted_intermediate,
    'spectator_players', v_spectators,
    'pending_intermediate_count', v_pending_intermediate_count,
    'my_signup', v_my_signup,
    'is_host', (v_auth_phone is not null and v_session.host_phone is not null and v_session.host_phone = v_auth_phone)
  );
end;
$function$;
