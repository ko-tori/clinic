-- ============================================================================
-- Support multiple live (is_active = true) Open Gym sessions simultaneously.
-- Updates public.get_public_opengym_state(p_session_id uuid default null) to:
--   1. Auto-draw any active session whose signup_closes_at has passed.
--   2. Return `active_sessions` (all is_active = true sessions ordered by date).
--   3. Return full state for `p_session_id` (if active) or the first active session.
-- ============================================================================

drop function if exists public.get_public_opengym_state();

create or replace function public.get_public_opengym_state(p_session_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_due record;
  v_session record;
  v_active_sessions jsonb := '[]'::jsonb;
  v_signup_count integer := 0;
  v_selected jsonb := '[]'::jsonb;
  v_waitlisted jsonb := '[]'::jsonb;
  v_effective_open boolean := false;
  v_visibility text := 'hidden';
  v_results_visible boolean := false;
  v_teams_visible boolean := false;
  v_auth_phone text;
  v_my_row record;
  v_my_group_members jsonb := '[]'::jsonb;
  v_my_signup jsonb := null;
  v_my_status text;
  v_my_waitlist_order integer;
  v_my_team_number integer;
  v_live_game jsonb := null;
  v_can_score boolean := false;
begin
  -- 1. Auto-draw any live session whose sign-up window has closed
  for v_due in
    select id
    from public.opengym_sessions
    where is_active = true
      and is_open = true
      and lottery_drawn_at is null
      and signup_closes_at is not null
      and now() >= signup_closes_at
  loop
    perform public.auto_draw_opengym_lottery(v_due.id);
  end loop;

  -- 2. Collect all live sessions ordered by session_date asc, created_at asc
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', s.id,
        'title', s.title,
        'session_date', s.session_date,
        'event_time', s.event_time,
        'location', s.location,
        'is_open', (
          s.is_open
          and (s.signup_opens_at is null or now() >= s.signup_opens_at)
          and (s.signup_closes_at is null or now() < s.signup_closes_at)
        ),
        'raw_is_open', s.is_open,
        'capacity', s.capacity,
        'signup_opens_at', s.signup_opens_at,
        'signup_closes_at', s.signup_closes_at,
        'lottery_drawn_at', s.lottery_drawn_at,
        'public_visibility', coalesce(s.public_visibility, 'hidden')
      )
      order by s.session_date asc, s.created_at asc
    ),
    '[]'::jsonb
  )
  into v_active_sessions
  from public.opengym_sessions s
  where s.is_active = true;

  -- 3. Select requested active session, or fall back to the first active session
  if p_session_id is not null then
    select id, title, session_date, event_time, location, is_open, capacity,
           signup_opens_at, signup_closes_at, lottery_drawn_at, public_visibility
    into v_session
    from public.opengym_sessions
    where id = p_session_id
      and is_active = true
    limit 1;
  end if;

  if v_session is null then
    select id, title, session_date, event_time, location, is_open, capacity,
           signup_opens_at, signup_closes_at, lottery_drawn_at, public_visibility
    into v_session
    from public.opengym_sessions
    where is_active = true
    order by session_date asc, created_at asc
    limit 1;
  end if;

  if v_session is null then
    v_can_score := (select auth.uid()) is not null and public.is_opengym_admin();
    return jsonb_build_object(
      'session', null,
      'active_sessions', v_active_sessions,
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

  v_effective_open := v_session.is_open
    and (v_session.signup_opens_at is null or now() >= v_session.signup_opens_at)
    and (v_session.signup_closes_at is null or now() < v_session.signup_closes_at);

  v_visibility := coalesce(v_session.public_visibility, 'hidden');
  v_results_visible := v_session.lottery_drawn_at is not null
    and v_visibility in ('roster', 'teams');
  v_teams_visible := v_session.lottery_drawn_at is not null
    and v_visibility = 'teams';

  select count(*) into v_signup_count
  from public.opengym_signups
  where session_id = v_session.id
    and withdrawn_at is null
    and status <> 'blacklisted';

  if v_results_visible then
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'name', p.name,
          'team_number', case when v_teams_visible then s.team_number else null end
        )
        order by p.name
      ),
      '[]'::jsonb
    )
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

      if not v_results_visible and v_my_row.status in ('selected', 'waitlisted') then
        v_my_status := 'pending';
        v_my_waitlist_order := null;
        v_my_team_number := null;
      else
        v_my_status := v_my_row.status;
        v_my_waitlist_order := v_my_row.waitlist_order;
        v_my_team_number := case when v_teams_visible then v_my_row.team_number else null end;
      end if;

      v_my_signup := jsonb_build_object(
        'id', v_my_row.id,
        'group_id', v_my_row.group_id,
        'status', v_my_status,
        'waitlist_order', v_my_waitlist_order,
        'team_number', v_my_team_number,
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
      'lottery_drawn_at', v_session.lottery_drawn_at,
      'public_visibility', v_visibility,
      'lottery_results_visible', v_results_visible,
      'teams_visible', v_teams_visible
    ),
    'active_sessions', v_active_sessions,
    'signup_count', v_signup_count,
    'selected_players', v_selected,
    'waitlisted_players', v_waitlisted,
    'my_signup', v_my_signup,
    'live_game', v_live_game,
    'can_score', v_can_score
  );
end;
$$;

grant execute on function public.get_public_opengym_state(uuid) to anon, authenticated;
