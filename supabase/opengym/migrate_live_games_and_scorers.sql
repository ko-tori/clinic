-- ============================================================================
-- Open Gym Live Games & Scorers Migration
--
-- 1. public.opengym_scorers: admin-managed allowlist of players who can score
--    live Open Gym games (without access to ratings, teams, or matchup setup).
-- 2. public.opengym_live_games: currently active live matchup per session,
--    publicly readable with Supabase Realtime enabled for instant score updates.
-- 3. public.update_opengym_live_score(): RPC allowing admins and scorers to
--    update only score_a and score_b of an existing live game.
-- 4. Updates public.get_public_opengym_state() to return live_game & can_score.
-- ============================================================================

-- 1. Open Gym Scorers table
create table if not exists public.opengym_scorers (
  player_phone text primary key references public.players(phone) on delete cascade,
  added_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.opengym_scorers enable row level security;

drop policy if exists "admins_all_opengym_scorers" on public.opengym_scorers;
create policy "admins_all_opengym_scorers" on public.opengym_scorers
  for all to authenticated
  using (public.is_opengym_admin())
  with check (public.is_opengym_admin());

grant select, insert, delete on table public.opengym_scorers to authenticated;

create or replace function public.is_opengym_scorer()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.opengym_scorers s
    where s.player_phone = public.get_authenticated_player_phone()
  );
$$;

revoke execute on function public.is_opengym_scorer() from public, anon;
grant execute on function public.is_opengym_scorer() to authenticated;

-- 2. Open Gym Live Games table (1 active live game per session)
create table if not exists public.opengym_live_games (
  session_id uuid primary key references public.opengym_sessions(id) on delete cascade,
  team_a integer not null check (team_a >= 1 and team_a <= 8),
  team_b integer not null check (team_b >= 1 and team_b <= 8),
  score_a integer not null default 0 check (score_a >= 0),
  score_b integer not null default 0 check (score_b >= 0),
  winning_score integer not null default 21 check (winning_score >= 1 and winning_score <= 99),
  updated_at timestamptz not null default now(),
  check (team_a <> team_b)
);

alter table public.opengym_live_games enable row level security;

drop policy if exists "public_read_opengym_live_games" on public.opengym_live_games;
create policy "public_read_opengym_live_games" on public.opengym_live_games
  for select to anon, authenticated
  using (true);

drop policy if exists "admins_insert_opengym_live_games" on public.opengym_live_games;
create policy "admins_insert_opengym_live_games" on public.opengym_live_games
  for insert to authenticated
  with check (public.is_opengym_admin());

drop policy if exists "admins_update_opengym_live_games" on public.opengym_live_games;
create policy "admins_update_opengym_live_games" on public.opengym_live_games
  for update to authenticated
  using (public.is_opengym_admin())
  with check (public.is_opengym_admin());

drop policy if exists "admins_delete_opengym_live_games" on public.opengym_live_games;
create policy "admins_delete_opengym_live_games" on public.opengym_live_games
  for delete to authenticated
  using (public.is_opengym_admin());

grant select on table public.opengym_live_games to anon, authenticated;
grant insert, update, delete on table public.opengym_live_games to authenticated;

-- Enable Supabase Realtime on opengym_live_games
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'opengym_live_games'
  ) then
    alter publication supabase_realtime add table public.opengym_live_games;
  end if;
end $$;

-- 3. Scorer & Admin RPC to update ONLY the scores of an existing live game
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

  if not (public.is_opengym_admin() or public.is_opengym_scorer()) then
    return jsonb_build_object('ok', false, 'error', 'You do not have permission to score Open Gym games.');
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

-- 4. Update get_public_opengym_state() to include live_game and can_score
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

  v_can_score := (select auth.uid()) is not null and (public.is_opengym_admin() or public.is_opengym_scorer());

  if v_session is null then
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

notify pgrst, 'reload schema';
