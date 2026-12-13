-- ============================================================================
-- Allow Clinic Admins and Clinic Hosts to Access Bingo Coach Dashboard
--
-- Updates public.is_bingo_admin() so clinic admins and clinic hosts can view
-- and manage public.bingo_players and public.actions via RLS.
-- ============================================================================

create or replace function public.is_bingo_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    exists (
      select 1 from public.bingo_admins
      where user_id = (select auth.uid())
         or (
           player_phone is not null
           and length(public.normalize_phone(coalesce((select auth.jwt()) ->> 'phone', ''))) >= 10
           and player_phone = public.normalize_phone(coalesce((select auth.jwt()) ->> 'phone', ''))
         )
    )
    or public.is_clinic_admin()
    or public.is_any_clinic_host();
$$;

notify pgrst, 'reload schema';
