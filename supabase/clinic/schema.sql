-- ============================================================================
-- CCUC Clinic Sign-Up — Supabase PostgreSQL Schema, Migration & RLS
--
-- 1. Migrates skill_level ('Beginner' | 'Intermediate') into public.players
--    and backfills values from public.bingo_players.
-- 2. Updates public.bingo_player_login to read skill_level from public.players.
-- 3. Creates clinic_admins, clinic_sessions, clinic_player_profiles, and
--    clinic_signups with Admin-only RLS + safe public RPCs.
-- 4. Seeds the first Saturday session: 2026-12-05 Beginner Clinic.
-- ============================================================================

-- 1. Migrate skill_level into public.players
alter table public.players
  add column if not exists skill_level text not null default 'Beginner';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'players_skill_level_check'
      and conrelid = 'public.players'::regclass
  ) then
    alter table public.players
      add constraint players_skill_level_check
      check (skill_level in ('Beginner', 'Intermediate'));
  end if;
end $$;

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'bingo_players'
      and column_name = 'skill_level'
  ) then
    update public.players p
    set skill_level = case
      when bp.skill_level in ('Beginner', 'Intermediate') then bp.skill_level
      else 'Beginner'
    end
    from public.bingo_players bp
    where p.phone = bp.player_phone;
  end if;
end $$;

alter table public.bingo_players drop column if exists skill_level;

-- Update bingo_player_login RPC to read skill_level from public.players
create or replace function public.bingo_player_login(p_phone text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_digits text;
  v_row record;
begin
  v_digits := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  if length(v_digits) = 11 and left(v_digits, 1) = '1' then
    v_digits := substring(v_digits from 2);
  end if;

  select
    bp.player_phone as phone,
    p.name,
    p.skill_level,
    bp.active_card,
    bp.bingos,
    bp.coveralls,
    bp.total_points,
    bp.updated_at
  into v_row
  from public.bingo_players bp
  join public.players p on p.phone = bp.player_phone
  where bp.player_phone = v_digits;

  if v_row is null then
    return null;
  end if;

  return to_jsonb(v_row);
end;
$$;

-- 2. Clinic Admin Allowlist
create table if not exists public.clinic_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text,
  name text,
  created_at timestamptz not null default now()
);

insert into public.clinic_admins (user_id, email)
select user_id, email from public.opengym_admins
union
select user_id, email from public.bingo_admins
on conflict (user_id) do nothing;

create or replace function public.is_clinic_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.clinic_admins where user_id = (select auth.uid())
  );
$$;

-- 3. Clinic Sessions
create table if not exists public.clinic_sessions (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  level text not null check (level in ('Beginner', 'Intermediate')),
  session_date date not null,
  event_time text not null default '9am-1pm',
  location text not null default 'CCUC South',
  is_open boolean not null default true,
  is_active boolean not null default true,
  intermediate_slot_cap integer not null default 8 check (intermediate_slot_cap >= 0),
  pity_tickets_gain integer not null default 1 check (pity_tickets_gain >= 0),
  signup_opens_at timestamptz,
  signup_closes_at timestamptz,
  lottery_drawn_at timestamptz,
  created_at timestamptz not null default now()
);

-- 4. Private Clinic Player Profiles (pity tickets + admin notes)
create table if not exists public.clinic_player_profiles (
  player_phone text primary key references public.players(phone) on delete cascade,
  extra_tickets integer not null default 0 check (extra_tickets >= 0),
  consecutive_losses integer not null default 0 check (consecutive_losses >= 0),
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.clinic_player_profiles (player_phone)
select phone from public.players
on conflict (player_phone) do nothing;

create or replace function public.ensure_clinic_player_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.clinic_player_profiles (player_phone)
  values (new.phone)
  on conflict (player_phone) do nothing;
  return new;
end;
$$;

do $$
begin
  if not exists (
    select 1 from pg_trigger
    where tgname = 'trg_players_ensure_clinic_profile'
      and tgrelid = 'public.players'::regclass
  ) then
    create trigger trg_players_ensure_clinic_profile
      after insert on public.players
      for each row
      execute function public.ensure_clinic_player_profile();
  end if;
end $$;

-- 5. Clinic Signups
create table if not exists public.clinic_signups (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.clinic_sessions(id) on delete cascade,
  player_phone text not null references public.players(phone) on delete cascade,
  status text not null default 'confirmed' check (status in ('confirmed', 'lottery_pending', 'selected', 'waitlisted')),
  waitlist_order integer,
  lottery_weight numeric(6,2),
  previous_extra_tickets integer,
  withdrawn_at timestamptz,
  created_at timestamptz not null default now(),
  unique (session_id, player_phone)
);

create index if not exists idx_clinic_signups_session on public.clinic_signups(session_id);
create index if not exists idx_clinic_signups_phone on public.clinic_signups(player_phone);

-- 6. Row Level Security
alter table public.clinic_admins enable row level security;
alter table public.clinic_sessions enable row level security;
alter table public.clinic_player_profiles enable row level security;
alter table public.clinic_signups enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'clinic_admins' and policyname = 'clinic_admins_read_self'
  ) then
    create policy "clinic_admins_read_self" on public.clinic_admins
      for select to authenticated
      using (user_id = (select auth.uid()));
  end if;

  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'clinic_sessions' and policyname = 'clinic_admins_all_sessions'
  ) then
    create policy "clinic_admins_all_sessions" on public.clinic_sessions
      for all to authenticated
      using (public.is_clinic_admin())
      with check (public.is_clinic_admin());
  end if;

  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'clinic_player_profiles' and policyname = 'clinic_admins_all_profiles'
  ) then
    create policy "clinic_admins_all_profiles" on public.clinic_player_profiles
      for all to authenticated
      using (public.is_clinic_admin())
      with check (public.is_clinic_admin());
  end if;

  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'clinic_signups' and policyname = 'clinic_admins_all_signups'
  ) then
    create policy "clinic_admins_all_signups" on public.clinic_signups
      for all to authenticated
      using (public.is_clinic_admin())
      with check (public.is_clinic_admin());
  end if;
end $$;

-- 7. Public RPCs
create or replace function public.get_public_clinic_state()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session record;
  v_effective_open boolean := false;
  v_confirmed jsonb := '[]'::jsonb;
  v_selected_intermediate jsonb := '[]'::jsonb;
  v_waitlisted_intermediate jsonb := '[]'::jsonb;
  v_pending_intermediate_count integer := 0;
begin
  select
    id, title, level, session_date, event_time, location,
    is_open, intermediate_slot_cap, signup_opens_at, signup_closes_at, lottery_drawn_at
  into v_session
  from public.clinic_sessions
  where is_active = true
  order by created_at desc
  limit 1;

  if v_session is null then
    return jsonb_build_object(
      'session', null,
      'confirmed_players', '[]'::jsonb,
      'selected_intermediate_players', '[]'::jsonb,
      'waitlisted_intermediate_players', '[]'::jsonb,
      'pending_intermediate_count', 0
    );
  end if;

  v_effective_open := v_session.is_open
    and (v_session.signup_opens_at is null or now() >= v_session.signup_opens_at)
    and (v_session.signup_closes_at is null or now() < v_session.signup_closes_at);

  select coalesce(
    jsonb_agg(jsonb_build_object('name', p.name, 'skill_level', p.skill_level) order by s.created_at asc),
    '[]'::jsonb
  )
  into v_confirmed
  from public.clinic_signups s
  join public.players p on p.phone = s.player_phone
  where s.session_id = v_session.id
    and s.status = 'confirmed';

  select count(*)
  into v_pending_intermediate_count
  from public.clinic_signups
  where session_id = v_session.id
    and status = 'lottery_pending';

  if v_session.lottery_drawn_at is not null then
    select coalesce(
      jsonb_agg(jsonb_build_object('name', p.name, 'skill_level', p.skill_level) order by p.name asc),
      '[]'::jsonb
    )
    into v_selected_intermediate
    from public.clinic_signups s
    join public.players p on p.phone = s.player_phone
    where s.session_id = v_session.id
      and s.status = 'selected';

    select coalesce(
      jsonb_agg(
        jsonb_build_object('name', p.name, 'waitlist_order', s.waitlist_order)
        order by s.waitlist_order asc nulls last, p.name asc
      ),
      '[]'::jsonb
    )
    into v_waitlisted_intermediate
    from public.clinic_signups s
    join public.players p on p.phone = s.player_phone
    where s.session_id = v_session.id
      and s.status = 'waitlisted';
  end if;

  return jsonb_build_object(
    'session', jsonb_build_object(
      'id', v_session.id,
      'title', v_session.title,
      'level', v_session.level,
      'session_date', v_session.session_date,
      'event_time', v_session.event_time,
      'location', v_session.location,
      'is_open', v_effective_open,
      'raw_is_open', v_session.is_open,
      'intermediate_slot_cap', v_session.intermediate_slot_cap,
      'signup_opens_at', v_session.signup_opens_at,
      'signup_closes_at', v_session.signup_closes_at,
      'lottery_drawn_at', v_session.lottery_drawn_at
    ),
    'confirmed_players', v_confirmed,
    'selected_intermediate_players', v_selected_intermediate,
    'waitlisted_intermediate_players', v_waitlisted_intermediate,
    'pending_intermediate_count', v_pending_intermediate_count
  );
end;
$$;

create or replace function public.submit_clinic_signup(
  p_session_id uuid,
  p_name text,
  p_phone text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session record;
  v_name text;
  v_phone text;
  v_player record;
  v_existing record;
  v_status text;
begin
  select * into v_session
  from public.clinic_sessions
  where id = p_session_id;

  if v_session is null then
    return jsonb_build_object('ok', false, 'error', 'Clinic session not found.');
  end if;

  if not v_session.is_open then
    return jsonb_build_object('ok', false, 'error', 'Sign-ups are currently closed for this clinic.');
  end if;

  if v_session.signup_opens_at is not null and now() < v_session.signup_opens_at then
    return jsonb_build_object('ok', false, 'error', 'Sign-ups have not opened yet for this clinic.');
  end if;

  if v_session.signup_closes_at is not null and now() >= v_session.signup_closes_at then
    return jsonb_build_object('ok', false, 'error', 'The sign-up window for this clinic has closed.');
  end if;

  v_name := trim(coalesce(p_name, ''));
  v_phone := public.normalize_phone(p_phone);

  if length(v_name) < 2 then
    return jsonb_build_object('ok', false, 'error', 'Please enter your full name.');
  end if;

  if length(v_phone) < 10 then
    return jsonb_build_object('ok', false, 'error', 'Please enter a valid 10-digit phone number.');
  end if;

  insert into public.players (phone, name, skill_level)
  values (v_phone, v_name, 'Beginner')
  on conflict (phone) do update
    set name = excluded.name,
        updated_at = now()
  returning * into v_player;

  insert into public.clinic_player_profiles (player_phone)
  values (v_player.phone)
  on conflict (player_phone) do nothing;

  select * into v_existing
  from public.clinic_signups
  where session_id = p_session_id
    and player_phone = v_player.phone;

  if v_existing.id is not null then
    return jsonb_build_object(
      'ok', true,
      'already_signed_up', true,
      'name', v_player.name,
      'skill_level', v_player.skill_level,
      'status', v_existing.status
    );
  end if;

  if v_session.level = 'Beginner' and v_player.skill_level = 'Intermediate' then
    v_status := 'lottery_pending';
  else
    v_status := 'confirmed';
  end if;

  insert into public.clinic_signups (session_id, player_phone, status)
  values (p_session_id, v_player.phone, v_status);

  return jsonb_build_object(
    'ok', true,
    'already_signed_up', false,
    'name', v_player.name,
    'skill_level', v_player.skill_level,
    'status', v_status
  );
end;
$$;

-- 8. Grants
create or replace function public.withdraw_clinic_signup(
  p_session_id uuid,
  p_phone text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_phone text;
  v_existing record;
  v_player_name text;
begin
  v_phone := public.normalize_phone(p_phone);

  if length(v_phone) < 10 then
    return jsonb_build_object('ok', false, 'error', 'Please enter a valid 10-digit phone number.');
  end if;

  select s.id, s.status, p.name
  into v_existing
  from public.clinic_signups s
  join public.players p on p.phone = s.player_phone
  where s.session_id = p_session_id
    and s.player_phone = v_phone
    and s.withdrawn_at is null;

  if v_existing.id is null then
    return jsonb_build_object('ok', false, 'error', 'No active sign-up found for that phone number in this clinic.');
  end if;

  update public.clinic_signups
  set withdrawn_at = now()
  where id = v_existing.id;

  return jsonb_build_object(
    'ok', true,
    'name', v_existing.name,
    'previous_status', v_existing.status
  );
end;
$$;

grant execute on function public.get_public_clinic_state() to anon, authenticated;
grant execute on function public.submit_clinic_signup(uuid, text, text) to anon, authenticated;
grant execute on function public.withdraw_clinic_signup(uuid, text) to anon, authenticated;

grant select on table public.clinic_admins to authenticated;
grant select, insert, update, delete on table
  public.clinic_sessions,
  public.clinic_player_profiles,
  public.clinic_signups
to authenticated;

-- 9. Seed first Saturday session: 2026-12-05 Beginner Clinic
insert into public.clinic_sessions (
  title, level, session_date, event_time, location, is_open, is_active, intermediate_slot_cap, pity_tickets_gain
)
select
  'Beginner Clinic',
  'Beginner',
  date '2026-12-05',
  '9am-1pm',
  'CCUC South',
  true,
  true,
  8,
  1
where not exists (select 1 from public.clinic_sessions);

notify pgrst, 'reload schema';

-- 10. Separate table for player-visible admin profile notes
create table if not exists public.player_profile_notes (
  id uuid primary key default gen_random_uuid(),
  player_phone text not null references public.players(phone) on delete cascade,
  author_name text,
  author_email text,
  note text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_player_profile_notes_phone
  on public.player_profile_notes(player_phone);

alter table public.player_profile_notes enable row level security;

grant select, insert, update, delete on table public.player_profile_notes to authenticated;
grant execute on function public.get_my_player_profile() to authenticated;
