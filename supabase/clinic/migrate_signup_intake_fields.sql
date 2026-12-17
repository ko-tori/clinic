-- Optional intake fields on clinic sign-up:
--   1. heard_about_clinic ("How did you hear about clinic?")
--   2. self_reported_skill ("What is your volleyball skill level?")

alter table public.players
  add column if not exists heard_about_clinic text,
  add column if not exists self_reported_skill text;

alter table public.clinic_signups
  add column if not exists heard_about_clinic text,
  add column if not exists self_reported_skill text;
