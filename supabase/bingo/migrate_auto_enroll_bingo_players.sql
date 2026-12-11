-- ============================================================================
-- Clinic Bingo — Auto-Enroll All Players into public.bingo_players
--
-- 1. Backfills public.bingo_players for all existing public.players rows.
-- 2. Adds an AFTER INSERT trigger on public.players (mirroring
--    trg_players_ensure_clinic_profile) so new players are enrolled
--    automatically.
-- 3. Updates public.bingo_player_login to auto-provision a bingo_players row
--    for any authenticated player (using get_authenticated_player_phone()).
-- ============================================================================

-- 1. Backfill existing players
insert into public.bingo_players (player_phone)
select phone from public.players
on conflict (player_phone) do nothing;

-- 2. Auto-enroll trigger for future players
create or replace function public.ensure_bingo_player()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.bingo_players (player_phone)
  values (new.phone)
  on conflict (player_phone) do nothing;
  return new;
end;
$$;

do $$
begin
  if not exists (
    select 1 from pg_trigger
    where tgname = 'trg_players_ensure_bingo_player'
      and tgrelid = 'public.players'::regclass
  ) then
    create trigger trg_players_ensure_bingo_player
      after insert on public.players
      for each row
      execute function public.ensure_bingo_player();
  end if;
end $$;

-- 3. Update bingo_player_login to auto-provision for any authenticated player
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
  v_digits := public.get_authenticated_player_phone();
  if v_digits is null then
    return null;
  end if;

  -- Ensure the authenticated phone exists in players and bingo_players
  insert into public.players (phone, name)
  values (v_digits, '')
  on conflict (phone) do nothing;

  insert into public.bingo_players (player_phone)
  values (v_digits)
  on conflict (player_phone) do nothing;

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

grant execute on function public.bingo_player_login(text) to authenticated;

notify pgrst, 'reload schema';
