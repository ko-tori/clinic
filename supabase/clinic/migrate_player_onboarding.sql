-- Track first-time player onboarding completion & allow saving optional intake info
-- Backfills existing registered players so only new first-time sign-ins see the onboarding screen

alter table public.players
  add column if not exists onboarding_completed_at timestamp with time zone;

update public.players
set onboarding_completed_at = now()
where onboarding_completed_at is null
  and length(trim(coalesce(name, ''))) >= 2;
