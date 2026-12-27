-- Safe RPC returning only Open Gym rating & matches_played for Clinic Admin / Host Scrim Planner.
-- Never exposes Open Gym notes, blacklisted_until, or extra_tickets.

create or replace function public.get_clinic_scrim_ratings()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if (select auth.uid()) is null then
    return '[]'::jsonb;
  end if;

  if not (
    public.is_clinic_admin()
    or public.is_any_clinic_host()
    or public.is_opengym_admin()
  ) then
    return '[]'::jsonb;
  end if;

  return coalesce(
    (
      select jsonb_agg(
        jsonb_build_object(
          'player_phone', p.player_phone,
          'rating', p.rating,
          'matches_played', p.matches_played
        )
      )
      from public.opengym_player_profiles p
    ),
    '[]'::jsonb
  );
end;
$$;

revoke execute on function public.get_clinic_scrim_ratings() from public, anon;
grant execute on function public.get_clinic_scrim_ratings() to authenticated;
