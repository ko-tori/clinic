-- ============================================================================
-- Migration: Separate Bingo-specific columns out of public.players into
-- public.bingo_players (1:1 with public.players via player_phone).
--
-- After running this migration:
--   * public.players holds shared player identity: (phone, name, updated_at)
--   * public.bingo_players holds Bingo state: (player_phone, skill_level,
--     active_card, bingos, coveralls, total_points, updated_at)
--   * public.opengym_player_profiles holds Open Gym admin state (ratings,
--     notes, 4-week blacklist, lottery loss streak)
-- ============================================================================

-- 1. Create the dedicated bingo_players table
create table if not exists public.bingo_players (
  player_phone text primary key references public.players(phone) on delete cascade,
  skill_level text not null default 'Beginner',
  active_card jsonb,
  bingos integer not null default 0,
  coveralls integer not null default 0,
  total_points integer not null default 0,
  updated_at timestamptz not null default now()
);

-- 2. Safely migrate any existing Bingo data from public.players (idempotent)
do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'players'
      and column_name = 'active_card'
  ) then
    insert into public.bingo_players (
      player_phone,
      skill_level,
      active_card,
      bingos,
      coveralls,
      total_points,
      updated_at
    )
    select
      phone,
      coalesce(skill_level, 'Beginner'),
      active_card,
      coalesce(bingos, 0),
      coalesce(coveralls, 0),
      coalesce(total_points, 0),
      coalesce(updated_at, now())
    from public.players
    on conflict (player_phone) do update
      set skill_level = excluded.skill_level,
          active_card = excluded.active_card,
          bingos = excluded.bingos,
          coveralls = excluded.coveralls,
          total_points = excluded.total_points,
          updated_at = excluded.updated_at;
  end if;
end $$;

-- 3. Drop Bingo-specific columns from public.players
alter table public.players
  drop column if exists skill_level,
  drop column if exists active_card,
  drop column if exists bingos,
  drop column if exists coveralls,
  drop column if exists total_points;

-- 4. Enable Realtime for bingo_players (ignore if already added)
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'bingo_players'
  ) then
    alter publication supabase_realtime add table public.bingo_players;
  end if;
end $$;

-- 5. Match Bingo's existing client access permissions on bingo_players
grant select, insert, update, delete on table public.bingo_players to anon, authenticated;
