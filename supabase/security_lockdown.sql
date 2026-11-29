-- ============================================================================
-- Security & Performance RLS Lockdown (run once in Supabase SQL Editor)
--
-- 1. Replaces legacy public read/write policies on public.players and
--    public.actions with strict admin-only write policies.
-- 2. Consolidates duplicate permissive SELECT policies on *_admins tables
--    and fixes auth.uid() initPlan caching.
-- ============================================================================

-- 1. Lock down public.players (all player flows use authenticated SECURITY DEFINER RPCs)
drop policy if exists "Allow public read/write on players" on public.players;
drop policy if exists "admins_all_players" on public.players;
create policy "admins_all_players" on public.players
  for all to authenticated
  using (public.is_clinic_admin() or public.is_opengym_admin() or public.is_bingo_admin())
  with check (public.is_clinic_admin() or public.is_opengym_admin() or public.is_bingo_admin());

-- 2. Lock down public.actions (read-only for players, admin-only writes)
drop policy if exists "Allow public read/write on actions" on public.actions;
drop policy if exists "actions_read_all" on public.actions;
drop policy if exists "actions_admin_write" on public.actions;
create policy "actions_read_all" on public.actions
  for select to anon, authenticated
  using (true);
create policy "actions_admin_write" on public.actions
  for all to authenticated
  using (public.is_bingo_admin())
  with check (public.is_bingo_admin());

-- 3. Consolidate admin SELECT policies (initPlan-cached + single policy per table)
drop policy if exists "clinic_admins_read_self" on public.clinic_admins;
drop policy if exists "clinic_admins_read_self_by_phone" on public.clinic_admins;
create policy "clinic_admins_read_self" on public.clinic_admins
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (
      player_phone is not null
      and length(public.normalize_phone(coalesce((select auth.jwt()) ->> 'phone', ''))) >= 10
      and player_phone = public.normalize_phone(coalesce((select auth.jwt()) ->> 'phone', ''))
    )
  );

drop policy if exists "admins_read_self" on public.opengym_admins;
drop policy if exists "opengym_admins_read_self_by_phone" on public.opengym_admins;
create policy "admins_read_self" on public.opengym_admins
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (
      player_phone is not null
      and length(public.normalize_phone(coalesce((select auth.jwt()) ->> 'phone', ''))) >= 10
      and player_phone = public.normalize_phone(coalesce((select auth.jwt()) ->> 'phone', ''))
    )
  );

drop policy if exists "bingo_admins_read_self" on public.bingo_admins;
drop policy if exists "bingo_admins_read_self_by_phone" on public.bingo_admins;
create policy "bingo_admins_read_self" on public.bingo_admins
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (
      player_phone is not null
      and length(public.normalize_phone(coalesce((select auth.jwt()) ->> 'phone', ''))) >= 10
      and player_phone = public.normalize_phone(coalesce((select auth.jwt()) ->> 'phone', ''))
    )
  );

notify pgrst, 'reload schema';
