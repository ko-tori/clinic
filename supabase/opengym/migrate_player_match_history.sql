-- ============================================================================
-- Migration: Player-Visible Open Gym Match History (No Ratings Exposed)
-- Run in Supabase SQL Editor.
--
-- Adds public.get_my_opengym_matches() so logged-in players can view their
-- own recorded Open Gym matches (scores + team rosters by name only) on their
-- Profile page while keeping Elo ratings, rating deltas, and phone numbers
-- completely hidden.
-- ============================================================================

create index if not exists idx_opengym_matches_team_a_phones
  on public.opengym_matches using gin (team_a_player_phones);

create index if not exists idx_opengym_matches_team_b_phones
  on public.opengym_matches using gin (team_b_player_phones);

create or replace function public.get_my_opengym_matches()
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_uid uuid := auth.uid();
  v_phone text;
  v_matches jsonb := '[]'::jsonb;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'Not logged in.');
  end if;

  select public.normalize_phone(u.phone) into v_phone
  from auth.users u
  where u.id = v_uid;

  if v_phone is null or length(v_phone) < 10 then
    select public.normalize_phone(player_phone) into v_phone
    from public.clinic_admins
    where user_id = v_uid and player_phone is not null
    limit 1;
  end if;

  if v_phone is null or length(v_phone) < 10 then
    select public.normalize_phone(player_phone) into v_phone
    from public.opengym_admins
    where user_id = v_uid and player_phone is not null
    limit 1;
  end if;

  if v_phone is null or length(v_phone) < 10 then
    return jsonb_build_object('ok', true, 'matches', '[]'::jsonb);
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', m.id,
        'session_id', m.session_id,
        'session_date', s.session_date,
        'session_title', s.title,
        'team_a', m.team_a,
        'team_b', m.team_b,
        'score_a', m.score_a,
        'score_b', m.score_b,
        'my_team', case when v_phone = any(m.team_a_player_phones) then 'a' else 'b' end,
        'my_team_number', case when v_phone = any(m.team_a_player_phones) then m.team_a else m.team_b end,
        'team_a_players', (
          select coalesce(
            jsonb_agg(
              jsonb_build_object(
                'name', coalesce(p.name, 'Player'),
                'is_me', (ph = v_phone)
              )
              order by coalesce(p.name, 'Player')
            ),
            '[]'::jsonb
          )
          from unnest(m.team_a_player_phones) as ph
          left join public.players p on p.phone = ph
        ),
        'team_b_players', (
          select coalesce(
            jsonb_agg(
              jsonb_build_object(
                'name', coalesce(p.name, 'Player'),
                'is_me', (ph = v_phone)
              )
              order by coalesce(p.name, 'Player')
            ),
            '[]'::jsonb
          )
          from unnest(m.team_b_player_phones) as ph
          left join public.players p on p.phone = ph
        ),
        'played_at', m.played_at
      )
      order by m.played_at asc
    ),
    '[]'::jsonb
  )
  into v_matches
  from public.opengym_matches m
  join public.opengym_sessions s on s.id = m.session_id
  where v_phone = any(m.team_a_player_phones)
     or v_phone = any(m.team_b_player_phones);

  return jsonb_build_object(
    'ok', true,
    'matches', v_matches
  );
end;
$$;

revoke all on function public.get_my_opengym_matches() from public;
grant execute on function public.get_my_opengym_matches() to authenticated;

notify pgrst, 'reload schema';
