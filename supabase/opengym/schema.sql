-- ============================================================================
-- Open Gym Web App — Supabase PostgreSQL Schema & Row Level Security
-- Integrated with the existing public.players table (used by clinic/bingo).
--
-- Privacy design:
--   * public.players (keyed by phone) is shared with clinic/bingo for player
--     identity (name, phone, skill_level, bingo stats).
--   * Admin-only Open Gym fields (hidden rating, notes, 4-week blacklist,
--     lottery loss streak) live in public.opengym_player_profiles, locked down
--     by Row Level Security so clinic/bingo's anon `select('*')` on players
--     NEVER exposes hidden ratings or private admin notes.
-- ============================================================================

create extension if not exists pgcrypto;

-- 0. Ensure public.players exists (shared player identity across clinic apps)
create table if not exists public.players (
  phone text primary key,
  name text not null,
  updated_at timestamptz default now()
);

-- 1. Admin allowlist (links to Supabase Auth users)
create table if not exists public.opengym_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text,
  created_at timestamptz not null default now()
);

create or replace function public.is_opengym_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.opengym_admins where user_id = auth.uid()
  );
$$;

-- 2. Weekly open gym sessions
create table if not exists public.opengym_sessions (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  session_date date not null default current_date,
  event_time text not null default '7:00-10:15pm',
  location text not null default 'CCUC Chinatown',
  is_open boolean not null default false,
  is_active boolean not null default true,
  capacity integer not null default 32 check (capacity > 0),
  pity_tickets_gain integer not null default 5 check (pity_tickets_gain >= 0),
  signup_opens_at timestamptz,
  signup_closes_at timestamptz,
  lottery_drawn_at timestamptz,
  created_at timestamptz not null default now()
);

-- 3. Private Open Gym player profile (1:1 extension of public.players via phone)
--    Strictly admin-only via RLS: hidden ratings, notes, blacklist, extra pity tickets
create table if not exists public.opengym_player_profiles (
  player_phone text primary key references public.players(phone) on delete cascade,
  rating numeric(7,2) not null default 1500.00,
  matches_played integer not null default 0,
  consecutive_losses integer not null default 0 check (consecutive_losses >= 0),
  extra_tickets integer not null default 0 check (extra_tickets >= 0),
  blacklisted_until timestamptz,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Backfill profiles for any existing players from clinic/bingo
insert into public.opengym_player_profiles (player_phone)
select phone from public.players
on conflict (player_phone) do nothing;

-- Auto-create an Open Gym profile whenever a new player is added to public.players (e.g. from Bingo)
create or replace function public.ensure_opengym_player_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.opengym_player_profiles (player_phone)
  values (new.phone)
  on conflict (player_phone) do nothing;
  return new;
end;
$$;

drop trigger if exists trg_players_ensure_opengym_profile on public.players;
create trigger trg_players_ensure_opengym_profile
  after insert on public.players
  for each row
  execute function public.ensure_opengym_player_profile();

-- 4. Sign-up groups (up to 4 players per group, drawn together in lottery)
create table if not exists public.opengym_signup_groups (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.opengym_sessions(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- 5. Individual player signups referencing public.players(phone)
create table if not exists public.opengym_signups (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.opengym_sessions(id) on delete cascade,
  group_id uuid not null references public.opengym_signup_groups(id) on delete cascade,
  player_phone text not null references public.players(phone) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'selected', 'waitlisted', 'blacklisted')),
  waitlist_order integer,
  lottery_weight numeric(6,2),
  team_number integer check (team_number is null or (team_number >= 1 and team_number <= 8)),
  created_at timestamptz not null default now(),
  unique (session_id, player_phone)
);

-- 6. Duplicate submission audit log (deleted duplicates recorded for admins)
create table if not exists public.opengym_duplicate_logs (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.opengym_sessions(id) on delete cascade,
  submitted_name text not null,
  submitted_phone text not null,
  reason text not null default 'Duplicate submission deleted',
  created_at timestamptz not null default now()
);

-- 7. Recorded matches between teams
create table if not exists public.opengym_matches (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.opengym_sessions(id) on delete cascade,
  team_a integer not null,
  team_b integer not null,
  score_a integer not null check (score_a >= 0),
  score_b integer not null check (score_b >= 0),
  team_a_avg_rating numeric(7,2) not null,
  team_b_avg_rating numeric(7,2) not null,
  rating_delta_a numeric(7,2) not null,
  rating_delta_b numeric(7,2) not null,
  team_a_player_phones text[] not null default '{}',
  team_b_player_phones text[] not null default '{}',
  played_at timestamptz not null default now()
);

-- 8. Per-player rating history referencing public.players(phone)
create table if not exists public.opengym_rating_history (
  id uuid primary key default gen_random_uuid(),
  player_phone text not null references public.players(phone) on delete cascade,
  match_id uuid not null references public.opengym_matches(id) on delete cascade,
  rating_before numeric(7,2) not null,
  rating_after numeric(7,2) not null,
  delta numeric(7,2) not null,
  created_at timestamptz not null default now()
);

-- Helpful indexes
create index if not exists idx_opengym_signups_session on public.opengym_signups(session_id);
create index if not exists idx_opengym_signups_group on public.opengym_signups(group_id);
create index if not exists idx_opengym_signups_phone on public.opengym_signups(player_phone);
create index if not exists idx_opengym_matches_session on public.opengym_matches(session_id);
create index if not exists idx_opengym_rating_history_phone on public.opengym_rating_history(player_phone);

-- ============================================================================
-- Row Level Security (RLS)
-- Note: We intentionally do NOT alter RLS on public.players so clinic/bingo
-- continues working untouched. All sensitive Open Gym data lives in
-- opengym_* tables protected by is_opengym_admin().
-- ============================================================================

alter table public.opengym_admins enable row level security;
alter table public.opengym_sessions enable row level security;
alter table public.opengym_player_profiles enable row level security;
alter table public.opengym_signup_groups enable row level security;
alter table public.opengym_signups enable row level security;
alter table public.opengym_duplicate_logs enable row level security;
alter table public.opengym_matches enable row level security;
alter table public.opengym_rating_history enable row level security;

drop policy if exists "admins_read_self" on public.opengym_admins;
create policy "admins_read_self" on public.opengym_admins
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "admins_all_sessions" on public.opengym_sessions;
create policy "admins_all_sessions" on public.opengym_sessions
  for all to authenticated
  using (public.is_opengym_admin())
  with check (public.is_opengym_admin());

drop policy if exists "admins_all_player_profiles" on public.opengym_player_profiles;
create policy "admins_all_player_profiles" on public.opengym_player_profiles
  for all to authenticated
  using (public.is_opengym_admin())
  with check (public.is_opengym_admin());

drop policy if exists "admins_all_groups" on public.opengym_signup_groups;
create policy "admins_all_groups" on public.opengym_signup_groups
  for all to authenticated
  using (public.is_opengym_admin())
  with check (public.is_opengym_admin());

drop policy if exists "admins_all_signups" on public.opengym_signups;
create policy "admins_all_signups" on public.opengym_signups
  for all to authenticated
  using (public.is_opengym_admin())
  with check (public.is_opengym_admin());

drop policy if exists "admins_all_duplicate_logs" on public.opengym_duplicate_logs;
create policy "admins_all_duplicate_logs" on public.opengym_duplicate_logs
  for all to authenticated
  using (public.is_opengym_admin())
  with check (public.is_opengym_admin());

drop policy if exists "admins_all_matches" on public.opengym_matches;
create policy "admins_all_matches" on public.opengym_matches
  for all to authenticated
  using (public.is_opengym_admin())
  with check (public.is_opengym_admin());

drop policy if exists "admins_all_rating_history" on public.opengym_rating_history;
create policy "admins_all_rating_history" on public.opengym_rating_history
  for all to authenticated
  using (public.is_opengym_admin())
  with check (public.is_opengym_admin());

-- ============================================================================
-- Public RPCs (SECURITY DEFINER) — expose ONLY safe public data
-- ============================================================================

create or replace function public.normalize_phone(raw_phone text)
returns text
language plpgsql
immutable
as $$
declare
  digits text;
begin
  digits := regexp_replace(coalesce(raw_phone, ''), '\D', '', 'g');
  if length(digits) = 11 and left(digits, 1) = '1' then
    digits := substring(digits from 2);
  end if;
  return digits;
end;
$$;

-- Safe public state: active session status + selected player names (no phones, no ratings, no notes)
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
  v_effective_open boolean := false;
begin
  select id, title, session_date, event_time, location, is_open, capacity, signup_opens_at, signup_closes_at, lottery_drawn_at
  into v_session
  from public.opengym_sessions
  where is_active = true
  order by created_at desc
  limit 1;

  if v_session is null then
    return jsonb_build_object('session', null, 'signup_count', 0, 'selected_players', '[]'::jsonb);
  end if;

  v_effective_open := v_session.is_open
    and (v_session.signup_opens_at is null or now() >= v_session.signup_opens_at)
    and (v_session.signup_closes_at is null or now() < v_session.signup_closes_at);

  select count(*) into v_signup_count
  from public.opengym_signups
  where session_id = v_session.id
    and status <> 'blacklisted';

  if v_session.lottery_drawn_at is not null then
    select coalesce(jsonb_agg(jsonb_build_object('name', p.name, 'team_number', s.team_number) order by p.name), '[]'::jsonb)
    into v_selected
    from public.opengym_signups s
    join public.players p on p.phone = s.player_phone
    where s.session_id = v_session.id
      and s.status = 'selected';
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
    'selected_players', v_selected
  );
end;
$$;

-- Public group sign-up RPC (1 to 4 players), integrated with public.players(phone)
create or replace function public.submit_opengym_signup(
  p_session_id uuid,
  p_members jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session record;
  v_member jsonb;
  v_name text;
  v_phone text;
  v_player record;
  v_profile record;
  v_group_id uuid;
  v_seen_phones text[] := '{}';
  v_registered jsonb := '[]'::jsonb;
  v_deleted_duplicates jsonb := '[]'::jsonb;
  v_blacklisted jsonb := '[]'::jsonb;
  v_existing_signup record;
begin
  select * into v_session
  from public.opengym_sessions
  where id = p_session_id;

  if v_session is null then
    return jsonb_build_object('ok', false, 'error', 'Open gym session not found.');
  end if;

  if not v_session.is_open then
    return jsonb_build_object('ok', false, 'error', 'Sign-ups are currently closed for this session.');
  end if;

  if v_session.signup_opens_at is not null and now() < v_session.signup_opens_at then
    return jsonb_build_object('ok', false, 'error', 'Sign-ups have not opened yet for this session.');
  end if;

  if v_session.signup_closes_at is not null and now() >= v_session.signup_closes_at then
    return jsonb_build_object('ok', false, 'error', 'The sign-up window for this session has closed.');
  end if;

  if jsonb_typeof(p_members) <> 'array' or jsonb_array_length(p_members) < 1 or jsonb_array_length(p_members) > 4 then
    return jsonb_build_object('ok', false, 'error', 'Please submit between 1 and 4 players.');
  end if;

  insert into public.opengym_signup_groups (session_id)
  values (p_session_id)
  returning id into v_group_id;

  for v_member in select * from jsonb_array_elements(p_members)
  loop
    v_name := trim(coalesce(v_member->>'name', ''));
    v_phone := public.normalize_phone(v_member->>'phone');

    if length(v_name) < 2 or length(v_phone) < 10 then
      delete from public.opengym_signup_groups where id = v_group_id;
      return jsonb_build_object('ok', false, 'error', 'Each player must have a valid name and 10-digit phone number.');
    end if;

    -- Duplicate within the same form submission
    if v_phone = any(v_seen_phones) then
      insert into public.opengym_duplicate_logs (session_id, submitted_name, submitted_phone, reason)
      values (p_session_id, v_name, v_phone, 'Duplicate phone inside same group submission (deleted)');
      v_deleted_duplicates := v_deleted_duplicates || jsonb_build_array(v_name);
      continue;
    end if;
    v_seen_phones := array_append(v_seen_phones, v_phone);

    -- Insert new player without overwriting existing players' saved names
    insert into public.players (phone, name)
    values (v_phone, v_name)
    on conflict (phone) do nothing;

    select * into v_player
    from public.players
    where phone = v_phone;

    -- Ensure private Open Gym profile row exists
    insert into public.opengym_player_profiles (player_phone)
    values (v_player.phone)
    on conflict (player_phone) do nothing;

    select * into v_profile
    from public.opengym_player_profiles
    where player_phone = v_player.phone;

    -- Check 4-week blacklist
    if v_profile.blacklisted_until is not null and v_profile.blacklisted_until > now() then
      v_blacklisted := v_blacklisted || jsonb_build_array(jsonb_build_object(
        'name', v_player.name,
        'until', v_profile.blacklisted_until
      ));
      continue;
    end if;

    -- Check duplicate submission for this session: delete previous entry and keep latest
    select id, group_id into v_existing_signup
    from public.opengym_signups
    where session_id = p_session_id
      and player_phone = v_player.phone;

    if v_existing_signup.id is not null then
      delete from public.opengym_signups where id = v_existing_signup.id;
      delete from public.opengym_signup_groups g
      where g.id = v_existing_signup.group_id
        and not exists (select 1 from public.opengym_signups s where s.group_id = g.id);

      insert into public.opengym_duplicate_logs (session_id, submitted_name, submitted_phone, reason)
      values (p_session_id, v_name, v_phone, 'Duplicate submission for this session (previous entry deleted; latest submission kept)');
      v_deleted_duplicates := v_deleted_duplicates || jsonb_build_array(v_player.name);
    end if;

    insert into public.opengym_signups (session_id, group_id, player_phone, status)
    values (p_session_id, v_group_id, v_player.phone, 'pending');

    v_registered := v_registered || jsonb_build_array(v_player.name);
  end loop;

  if jsonb_array_length(v_registered) = 0 then
    delete from public.opengym_signup_groups where id = v_group_id;
  end if;

  return jsonb_build_object(
    'ok', true,
    'registered', v_registered,
    'deleted_duplicates', v_deleted_duplicates,
    'blacklisted', v_blacklisted
  );
end;
$$;

grant execute on function public.get_public_opengym_state() to anon, authenticated;
grant execute on function public.submit_opengym_signup(uuid, jsonb) to anon, authenticated;

-- Grant table privileges to authenticated role (RLS policies enforce admin-only access)
grant select on table public.opengym_admins to authenticated;
grant select, insert, update, delete on table
  public.opengym_sessions,
  public.opengym_player_profiles,
  public.opengym_signup_groups,
  public.opengym_signups,
  public.opengym_duplicate_logs,
  public.opengym_matches,
  public.opengym_rating_history
to authenticated;

-- Seed an initial active Thursday session if none exists
insert into public.opengym_sessions (title, session_date, is_open, is_active, capacity)
select
  'Thursday Open Gym',
  current_date + ((4 - extract(dow from current_date)::int + 7) % 7),
  true,
  true,
  32
where not exists (select 1 from public.opengym_sessions);

-- Refresh Supabase PostgREST schema cache
notify pgrst, 'reload schema';
