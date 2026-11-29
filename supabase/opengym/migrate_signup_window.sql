-- ============================================================================
-- Migration: Add sign-up window (signup_opens_at, signup_closes_at) to
-- public.opengym_sessions and enforce it in public RPCs.
-- ============================================================================

alter table public.opengym_sessions
  add column if not exists signup_opens_at timestamptz,
  add column if not exists signup_closes_at timestamptz,
  add column if not exists event_time text not null default '7:00-10:15pm',
  add column if not exists location text not null default 'CCUC Chinatown';

create or replace function public.get_public_opengym_state()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session record;
  v_signup_count integer := 0;
  v_selected jsonb := '[]'::jsonb;
  v_effective_open boolean := false;
begin
  select id, title, session_date, event_time, location, is_open, capacity, signup_opens_at, signup_closes_at, lottery_drawn_at
  into v_session
  from public.opengym_sessions
  where is_active = true
  order by created_at desc
  limit 1;

  if v_session is null then
    return jsonb_build_object('session', null, 'signup_count', 0, 'selected_players', '[]'::jsonb);
  end if;

  v_effective_open := v_session.is_open
    and (v_session.signup_opens_at is null or now() >= v_session.signup_opens_at)
    and (v_session.signup_closes_at is null or now() < v_session.signup_closes_at);

  select count(*) into v_signup_count
  from public.opengym_signups
  where session_id = v_session.id
    and status <> 'blacklisted';

  if v_session.lottery_drawn_at is not null then
    select coalesce(jsonb_agg(jsonb_build_object('name', p.name, 'team_number', s.team_number) order by p.name), '[]'::jsonb)
    into v_selected
    from public.opengym_signups s
    join public.players p on p.phone = s.player_phone
    where s.session_id = v_session.id
      and s.status = 'selected';
  end if;

  return jsonb_build_object(
    'session', jsonb_build_object(
      'id', v_session.id,
      'title', v_session.title,
      'session_date', v_session.session_date,
      'event_time', v_session.event_time,
      'location', v_session.location,
      'is_open', v_effective_open,
      'raw_is_open', v_session.is_open,
      'capacity', v_session.capacity,
      'signup_opens_at', v_session.signup_opens_at,
      'signup_closes_at', v_session.signup_closes_at,
      'lottery_drawn_at', v_session.lottery_drawn_at
    ),
    'signup_count', v_signup_count,
    'selected_players', v_selected
  );
end;
$$;

create or replace function public.submit_opengym_signup(
  p_session_id uuid,
  p_members jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session record;
  v_member jsonb;
  v_name text;
  v_phone text;
  v_player record;
  v_profile record;
  v_group_id uuid;
  v_seen_phones text[] := '{}';
  v_registered jsonb := '[]'::jsonb;
  v_deleted_duplicates jsonb := '[]'::jsonb;
  v_blacklisted jsonb := '[]'::jsonb;
  v_existing_signup record;
begin
  select * into v_session
  from public.opengym_sessions
  where id = p_session_id;

  if v_session is null then
    return jsonb_build_object('ok', false, 'error', 'Open gym session not found.');
  end if;

  if not v_session.is_open then
    return jsonb_build_object('ok', false, 'error', 'Sign-ups are currently closed for this session.');
  end if;

  if v_session.signup_opens_at is not null and now() < v_session.signup_opens_at then
    return jsonb_build_object('ok', false, 'error', 'Sign-ups have not opened yet for this session.');
  end if;

  if v_session.signup_closes_at is not null and now() >= v_session.signup_closes_at then
    return jsonb_build_object('ok', false, 'error', 'The sign-up window for this session has closed.');
  end if;

  if jsonb_typeof(p_members) <> 'array' or jsonb_array_length(p_members) < 1 or jsonb_array_length(p_members) > 4 then
    return jsonb_build_object('ok', false, 'error', 'Please submit between 1 and 4 players.');
  end if;

  insert into public.opengym_signup_groups (session_id)
  values (p_session_id)
  returning id into v_group_id;

  for v_member in select * from jsonb_array_elements(p_members)
  loop
    v_name := trim(coalesce(v_member->>'name', ''));
    v_phone := public.normalize_phone(v_member->>'phone');

    if length(v_name) < 2 or length(v_phone) < 10 then
      delete from public.opengym_signup_groups where id = v_group_id;
      return jsonb_build_object('ok', false, 'error', 'Each player must have a valid name and 10-digit phone number.');
    end if;

    if v_phone = any(v_seen_phones) then
      insert into public.opengym_duplicate_logs (session_id, submitted_name, submitted_phone, reason)
      values (p_session_id, v_name, v_phone, 'Duplicate phone inside same group submission (deleted)');
      v_deleted_duplicates := v_deleted_duplicates || jsonb_build_array(v_name);
      continue;
    end if;
    v_seen_phones := array_append(v_seen_phones, v_phone);

    insert into public.players (phone, name)
    values (v_phone, v_name)
    on conflict (phone) do update
      set name = excluded.name,
          updated_at = now()
    returning * into v_player;

    insert into public.opengym_player_profiles (player_phone)
    values (v_player.phone)
    on conflict (player_phone) do nothing;

    select * into v_profile
    from public.opengym_player_profiles
    where player_phone = v_player.phone;

    if v_profile.blacklisted_until is not null and v_profile.blacklisted_until > now() then
      v_blacklisted := v_blacklisted || jsonb_build_array(jsonb_build_object(
        'name', v_player.name,
        'until', v_profile.blacklisted_until
      ));
      continue;
    end if;

    select id, group_id into v_existing_signup
    from public.opengym_signups
    where session_id = p_session_id
      and player_phone = v_player.phone;

    if v_existing_signup.id is not null then
      delete from public.opengym_signups where id = v_existing_signup.id;
      delete from public.opengym_signup_groups g
      where g.id = v_existing_signup.group_id
        and not exists (select 1 from public.opengym_signups s where s.group_id = g.id);

      insert into public.opengym_duplicate_logs (session_id, submitted_name, submitted_phone, reason)
      values (p_session_id, v_name, v_phone, 'Duplicate submission for this session (previous entry deleted; latest submission kept)');
      v_deleted_duplicates := v_deleted_duplicates || jsonb_build_array(v_player.name);
    end if;

    insert into public.opengym_signups (session_id, group_id, player_phone, status)
    values (p_session_id, v_group_id, v_player.phone, 'pending');

    v_registered := v_registered || jsonb_build_array(v_player.name);
  end loop;

  if jsonb_array_length(v_registered) = 0 then
    delete from public.opengym_signup_groups where id = v_group_id;
  end if;

  return jsonb_build_object(
    'ok', true,
    'registered', v_registered,
    'deleted_duplicates', v_deleted_duplicates,
    'blacklisted', v_blacklisted
  );
end;
$$;

notify pgrst, 'reload schema';
