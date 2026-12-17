-- Track whether Open Gym teams were set via Autobalance or manually
-- Existing sessions and matches default to 'manual'

alter table public.opengym_sessions
  add column if not exists team_assignment_mode text not null default 'manual'
  check (team_assignment_mode in ('manual', 'autobalanced'));

alter table public.opengym_matches
  add column if not exists team_assignment_mode text not null default 'manual'
  check (team_assignment_mode in ('manual', 'autobalanced'));

create index if not exists opengym_matches_team_assignment_mode_idx
  on public.opengym_matches (team_assignment_mode);
