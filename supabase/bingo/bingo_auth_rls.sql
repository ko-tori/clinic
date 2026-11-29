-- ============================================================================
-- Clinic Bingo — Supabase Auth Admin Allowlist & Row Level Security
-- Mirrors opengym_admins / is_opengym_admin() for public.bingo_players.
-- ============================================================================

-- 1. Bingo admin allowlist (links to Supabase Auth users)
create table if not exists public.bingo_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text,
  created_at timestamptz not null default now()
);

create or replace function public.is_bingo_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.bingo_admins where user_id = auth.uid()
  );
$$;

-- 2. Row Level Security on bingo_admins and bingo_players
alter table public.bingo_admins enable row level security;
alter table public.bingo_players enable row level security;

drop policy if exists "bingo_admins_read_self" on public.bingo_admins;
create policy "bingo_admins_read_self" on public.bingo_admins
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "bingo_admins_all_players" on public.bingo_players;
create policy "bingo_admins_all_players" on public.bingo_players
  for all to authenticated
  using (public.is_bingo_admin())
  with check (public.is_bingo_admin());

-- 3. Safe Player RPCs (SECURITY DEFINER) so players can log in by phone and
--    update only their own card while bingo_players stays locked down by RLS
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
    bp.skill_level,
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

create or replace function public.bingo_player_update_card(
  p_phone text,
  p_active_card jsonb,
  p_bingos integer default null,
  p_coveralls integer default null,
  p_total_points integer default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_digits text;
begin
  v_digits := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  if length(v_digits) = 11 and left(v_digits, 1) = '1' then
    v_digits := substring(v_digits from 2);
  end if;

  update public.bingo_players
  set
    active_card = p_active_card,
    bingos = coalesce(p_bingos, bingos),
    coveralls = coalesce(p_coveralls, coveralls),
    total_points = coalesce(p_total_points, total_points),
    updated_at = now()
  where player_phone = v_digits;

  return found;
end;
$$;

-- 4. Grants & schema cache reload
grant select on table public.bingo_admins to authenticated;
grant select, insert, update, delete on table public.bingo_players to authenticated;
grant execute on function public.bingo_player_login(text) to anon, authenticated;
grant execute on function public.bingo_player_update_card(text, jsonb, integer, integer, integer) to anon, authenticated;

notify pgrst, 'reload schema';
