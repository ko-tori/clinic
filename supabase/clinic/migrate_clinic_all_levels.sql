-- ============================================================================
-- Allow 'All Levels' as a clinic session level
-- ============================================================================

alter table public.clinic_sessions
  drop constraint if exists clinic_sessions_level_check;

alter table public.clinic_sessions
  add constraint clinic_sessions_level_check
  check (level in ('Beginner', 'Intermediate', 'All Levels'));
