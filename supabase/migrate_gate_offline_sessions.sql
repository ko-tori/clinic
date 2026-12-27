-- ============================================================================
-- Gate Public Sign-Up & Withdrawal RPCs on is_active = true
-- Prevents direct RPC calls against offline / non-live sessions
-- ============================================================================

-- 1. submit_clinic_signup (4-arg overload)
create or replace function public.submit_clinic_signup(
  p_session_id uuid,
  p_name text,
  p_phone text,
  p_as_spectator boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_session record;
  v_name text;
  v_phone text;
  v_existing_player record;
  v_player record;
  v_profile record;
  v_existing record;
  v_status text;
  v_pool text := 'main';
  v_is_spectator boolean := coalesce(p_as_spectator, false);
begin
  v_phone := public.get_authenticated_player_phone();
  if v_phone is null then
    return jsonb_build_object('ok', false, 'error', 'Please log in to sign up for clinic.');
  end if;

  select * into v_session from public.clinic_sessions where id = p_session_id;
  if v_session is null then
    return jsonb_build_object('ok', false, 'error', 'Clinic session not found.');
  end if;
  if not v_session.is_active then
    return jsonb_build_object('ok', false, 'error', 'This clinic session is not currently active.');
  end if;
  if v_session.host_phone is not null and v_session.host_phone = v_phone then
    return jsonb_build_object('ok', false, 'error', 'You are the host for this clinic and do not need to sign up.');
  end if;
  if v_session.signup_opens_at is not null and now() < v_session.signup_opens_at then
    return jsonb_build_object('ok', false, 'error', 'Sign-ups have not opened yet for this clinic.');
  end if;
  if not v_is_spectator then
    if not v_session.is_open then
      return jsonb_build_object('ok', false, 'error', 'Sign-ups are currently closed for this clinic.');
    end if;
    if v_session.signup_closes_at is not null and now() >= v_session.signup_closes_at then
      return jsonb_build_object('ok', false, 'error', 'The sign-up window for this clinic has closed.');
    end if;
  end if;

  select * into v_existing_player from public.players where phone = v_phone;

  if not v_is_spectator
     and v_session.level = 'Intermediate'
     and coalesce(v_existing_player.skill_level, 'Beginner') <> 'Intermediate' then
    return jsonb_build_object(
      'ok', false,
      'error', 'This clinic is for Intermediate players only. Your current level is Beginner (you can still sign up as a spectator).'
    );
  end if;

  if not v_is_spectator then
    select * into v_profile
    from public.clinic_player_profiles
    where player_phone = v_phone;

    if v_profile.blacklisted_until is not null and v_profile.blacklisted_until > now() then
      return jsonb_build_object(
        'ok', false,
        'error', 'You are currently banned from clinic sign-ups until ' || to_char(v_profile.blacklisted_until at time zone 'America/Chicago', 'Mon DD, YYYY') || ' due to late withdrawals.'
      );
    end if;
  end if;

  v_name := trim(coalesce(nullif(trim(coalesce(v_existing_player.name, '')), ''), trim(coalesce(p_name, '')), ''));
  if length(v_name) < 2 then
    return jsonb_build_object('ok', false, 'error', 'Please set your name in your profile before signing up.');
  end if;

  insert into public.players (phone, name, skill_level)
  values (v_phone, v_name, 'Beginner')
  on conflict (phone) do nothing;

  select * into v_player from public.players where phone = v_phone;

  insert into public.clinic_player_profiles (player_phone)
  values (v_player.phone)
  on conflict (player_phone) do nothing;

  if v_is_spectator then
    v_status := 'spectator';
    v_pool := 'main';
  elsif v_session.level = 'Beginner' and v_player.skill_level = 'Intermediate' then
    v_status := 'lottery_pending';
    v_pool := 'intermediate';
  elsif coalesce(v_session.is_lottery, false) then
    v_status := 'lottery_pending';
    v_pool := 'main';
  else
    v_status := 'confirmed';
    v_pool := 'main';
  end if;

  select * into v_existing
  from public.clinic_signups
  where session_id = p_session_id
    and player_phone = v_player.phone;

  if v_existing.id is not null and v_existing.withdrawn_at is null then
    perform public.log_activity(
      'clinic',
      'duplicate_submission',
      v_player.phone,
      v_player.name,
      'Duplicate sign-up attempt for ' || v_session.title,
      v_player.phone,
      v_player.name,
      v_session.id,
      v_session.title
    );
    return jsonb_build_object(
      'ok', true,
      'already_signed_up', true,
      'name', v_player.name,
      'skill_level', v_player.skill_level,
      'status', v_existing.status,
      'lottery_pool', v_existing.lottery_pool
    );
  end if;

  if v_existing.id is not null then
    update public.clinic_signups
    set withdrawn_at = null,
        status = v_status,
        lottery_pool = v_pool,
        waitlist_order = null,
        lottery_weight = null,
        group_id = null,
        is_guaranteed = false,
        created_at = now()
    where id = v_existing.id;
  else
    insert into public.clinic_signups (session_id, player_phone, status, lottery_pool)
    values (p_session_id, v_player.phone, v_status, v_pool);
  end if;

  perform public.log_activity(
    'clinic',
    'signup',
    v_player.phone,
    v_player.name,
    case
      when v_is_spectator then 'Signed up as spectator for ' || v_session.title
      else 'Signed up for ' || v_session.title || ' (' || v_status || ')'
    end,
    v_player.phone,
    v_player.name,
    v_session.id,
    v_session.title,
    jsonb_build_object('status', v_status, 'lottery_pool', v_pool, 'skill_level', v_player.skill_level)
  );

  return jsonb_build_object(
    'ok', true,
    'already_signed_up', false,
    'name', v_player.name,
    'skill_level', v_player.skill_level,
    'status', v_status,
    'lottery_pool', v_pool
  );
end;
$function$;

-- 2. submit_clinic_signup (6-arg overload)
create or replace function public.submit_clinic_signup(
  p_session_id uuid,
  p_name text,
  p_phone text,
  p_as_spectator boolean,
  p_heard_about text,
  p_self_skill text
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_session record;
  v_name text;
  v_phone text;
  v_existing_player record;
  v_player record;
  v_profile record;
  v_existing record;
  v_status text;
  v_pool text := 'main';
  v_is_spectator boolean := coalesce(p_as_spectator, false);
  v_heard_about text := nullif(trim(coalesce(p_heard_about, '')), '');
  v_self_skill text := nullif(trim(coalesce(p_self_skill, '')), '');
begin
  v_phone := public.get_authenticated_player_phone();
  if v_phone is null then
    return jsonb_build_object('ok', false, 'error', 'Please log in to sign up for clinic.');
  end if;

  select * into v_session from public.clinic_sessions where id = p_session_id;
  if v_session is null then
    return jsonb_build_object('ok', false, 'error', 'Clinic session not found.');
  end if;
  if not v_session.is_active then
    return jsonb_build_object('ok', false, 'error', 'This clinic session is not currently active.');
  end if;
  if v_session.host_phone is not null and v_session.host_phone = v_phone then
    return jsonb_build_object('ok', false, 'error', 'You are the host for this clinic and do not need to sign up.');
  end if;
  if v_session.signup_opens_at is not null and now() < v_session.signup_opens_at then
    return jsonb_build_object('ok', false, 'error', 'Sign-ups have not opened yet for this clinic.');
  end if;
  if not v_is_spectator then
    if not v_session.is_open then
      return jsonb_build_object('ok', false, 'error', 'Sign-ups are currently closed for this clinic.');
    end if;
    if v_session.signup_closes_at is not null and now() >= v_session.signup_closes_at then
      return jsonb_build_object('ok', false, 'error', 'The sign-up window for this clinic has closed.');
    end if;
  end if;

  select * into v_existing_player from public.players where phone = v_phone;

  if not v_is_spectator
     and v_session.level = 'Intermediate'
     and coalesce(v_existing_player.skill_level, 'Beginner') <> 'Intermediate' then
    return jsonb_build_object(
      'ok', false,
      'error', 'This clinic is for Intermediate players only. Your current level is Beginner (you can still sign up as a spectator).'
    );
  end if;

  if not v_is_spectator then
    select * into v_profile
    from public.clinic_player_profiles
    where player_phone = v_phone;

    if v_profile.blacklisted_until is not null and v_profile.blacklisted_until > now() then
      return jsonb_build_object(
        'ok', false,
        'error', 'You are currently banned from clinic sign-ups until ' || to_char(v_profile.blacklisted_until at time zone 'America/Chicago', 'Mon DD, YYYY') || ' due to late withdrawals.'
      );
    end if;
  end if;

  v_name := trim(coalesce(nullif(trim(coalesce(v_existing_player.name, '')), ''), trim(coalesce(p_name, '')), ''));
  if length(v_name) < 2 then
    return jsonb_build_object('ok', false, 'error', 'Please set your name in your profile before signing up.');
  end if;

  insert into public.players (phone, name, skill_level, heard_about_clinic, self_reported_skill)
  values (v_phone, v_name, 'Beginner', v_heard_about, v_self_skill)
  on conflict (phone) do update
    set heard_about_clinic = coalesce(excluded.heard_about_clinic, public.players.heard_about_clinic),
        self_reported_skill = coalesce(excluded.self_reported_skill, public.players.self_reported_skill),
        updated_at = now();

  select * into v_player from public.players where phone = v_phone;

  insert into public.clinic_player_profiles (player_phone)
  values (v_player.phone)
  on conflict (player_phone) do nothing;

  if v_is_spectator then
    v_status := 'spectator';
    v_pool := 'main';
  elsif v_session.level = 'Beginner' and v_player.skill_level = 'Intermediate' then
    v_status := 'lottery_pending';
    v_pool := 'intermediate';
  elsif coalesce(v_session.is_lottery, false) then
    v_status := 'lottery_pending';
    v_pool := 'main';
  else
    v_status := 'confirmed';
    v_pool := 'main';
  end if;

  select * into v_existing
  from public.clinic_signups
  where session_id = p_session_id
    and player_phone = v_player.phone;

  if v_existing.id is not null and v_existing.withdrawn_at is null then
    perform public.log_activity(
      'clinic',
      'duplicate_submission',
      v_player.phone,
      v_player.name,
      'Duplicate sign-up attempt for ' || v_session.title,
      v_player.phone,
      v_player.name,
      v_session.id,
      v_session.title
    );
    return jsonb_build_object(
      'ok', true,
      'already_signed_up', true,
      'name', v_player.name,
      'skill_level', v_player.skill_level,
      'status', v_existing.status,
      'lottery_pool', v_existing.lottery_pool
    );
  end if;

  if v_existing.id is not null then
    update public.clinic_signups
    set withdrawn_at = null,
        status = v_status,
        lottery_pool = v_pool,
        waitlist_order = null,
        lottery_weight = null,
        group_id = null,
        is_guaranteed = false,
        heard_about_clinic = coalesce(v_heard_about, v_player.heard_about_clinic),
        self_reported_skill = coalesce(v_self_skill, v_player.self_reported_skill),
        created_at = now()
    where id = v_existing.id;
  else
    insert into public.clinic_signups (
      session_id,
      player_phone,
      status,
      lottery_pool,
      heard_about_clinic,
      self_reported_skill
    )
    values (
      p_session_id,
      v_player.phone,
      v_status,
      v_pool,
      coalesce(v_heard_about, v_player.heard_about_clinic),
      coalesce(v_self_skill, v_player.self_reported_skill)
    );
  end if;

  perform public.log_activity(
    'clinic',
    'signup',
    v_player.phone,
    v_player.name,
    case
      when v_is_spectator then 'Signed up as spectator for ' || v_session.title
      else 'Signed up for ' || v_session.title || ' (' || v_status || ')'
    end,
    v_player.phone,
    v_player.name,
    v_session.id,
    v_session.title,
    jsonb_build_object(
      'status', v_status,
      'lottery_pool', v_pool,
      'skill_level', v_player.skill_level,
      'heard_about_clinic', coalesce(v_heard_about, v_player.heard_about_clinic),
      'self_reported_skill', coalesce(v_self_skill, v_player.self_reported_skill)
    )
  );

  return jsonb_build_object(
    'ok', true,
    'already_signed_up', false,
    'name', v_player.name,
    'skill_level', v_player.skill_level,
    'status', v_status,
    'lottery_pool', v_pool
  );
end;
$function$;

revoke execute on function public.submit_clinic_signup(uuid, text, text, boolean) from public, anon;
grant execute on function public.submit_clinic_signup(uuid, text, text, boolean) to authenticated;
grant execute on function public.submit_clinic_signup(uuid, text, text, boolean, text, text) to anon, authenticated;

-- 3. submit_clinic_group_signup
create or replace function public.submit_clinic_group_signup(
  p_session_id uuid,
  p_members jsonb
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_auth_phone text;
  v_auth_player record;
  v_session record;
  v_group_id uuid := gen_random_uuid();
  v_member jsonb;
  v_name text;
  v_phone text;
  v_existing_player record;
  v_profile record;
  v_existing_signup record;
  v_seen_phones text[] := '{}';
  v_registered jsonb := '[]'::jsonb;
  v_blacklisted jsonb := '[]'::jsonb;
  v_member_count integer;
begin
  v_auth_phone := public.get_authenticated_player_phone();
  if v_auth_phone is null then
    return jsonb_build_object('ok', false, 'error', 'Please log in to sign up for clinic.');
  end if;

  select * into v_session from public.clinic_sessions where id = p_session_id;
  if v_session is null then
    return jsonb_build_object('ok', false, 'error', 'Clinic session not found.');
  end if;
  if not v_session.is_active then
    return jsonb_build_object('ok', false, 'error', 'This clinic session is not currently active.');
  end if;
  if v_session.host_phone is not null and v_session.host_phone = v_auth_phone then
    return jsonb_build_object('ok', false, 'error', 'You are the host for this clinic and do not need to sign up.');
  end if;
  if not coalesce(v_session.is_lottery, false) then
    return jsonb_build_object('ok', false, 'error', 'Group lottery sign-ups are not enabled for this clinic session.');
  end if;
  if not v_session.is_open then
    return jsonb_build_object('ok', false, 'error', 'Sign-ups are currently closed for this clinic.');
  end if;
  if v_session.signup_opens_at is not null and now() < v_session.signup_opens_at then
    return jsonb_build_object('ok', false, 'error', 'Sign-ups have not opened yet for this clinic.');
  end if;
  if v_session.signup_closes_at is not null and now() >= v_session.signup_closes_at then
    return jsonb_build_object('ok', false, 'error', 'The sign-up window for this clinic has closed.');
  end if;

  if jsonb_typeof(p_members) <> 'array' then
    return jsonb_build_object('ok', false, 'error', 'Invalid group members payload.');
  end if;

  v_member_count := jsonb_array_length(p_members);
  if v_member_count < 1 or v_member_count > 4 then
    return jsonb_build_object('ok', false, 'error', 'Please submit between 1 and 4 players.');
  end if;

  -- Validation pass
  for v_member in select * from jsonb_array_elements(p_members)
  loop
    v_phone := public.resolve_member_phone(v_member);
    if length(coalesce(v_phone, '')) < 10 then
      v_phone := public.normalize_phone(v_member->>'phone');
    end if;
    v_name := trim(coalesce(v_member->>'name', ''));

    if length(coalesce(v_phone, '')) < 10 then
      return jsonb_build_object('ok', false, 'error', 'Each player must have a valid 10-digit phone number.');
    end if;

    if v_session.host_phone is not null and v_phone = v_session.host_phone then
      return jsonb_build_object('ok', false, 'error', 'The clinic host cannot be added to a sign-up group.');
    end if;

    if v_phone = any(v_seen_phones) then
      return jsonb_build_object('ok', false, 'error', 'Duplicate player in your group. Please remove duplicates.');
    end if;
    v_seen_phones := array_append(v_seen_phones, v_phone);

    select * into v_existing_player from public.players where phone = v_phone;

    if v_existing_player is null and length(v_name) < 2 then
      return jsonb_build_object('ok', false, 'error', 'Please enter a full name for each new guest.');
    end if;

    if v_session.level = 'Beginner' and v_existing_player is not null and v_existing_player.skill_level = 'Intermediate' then
      return jsonb_build_object(
        'ok', false,
        'error', v_existing_player.name || ' is an Intermediate player — Intermediate players must enter the Intermediate lottery instead.'
      );
    end if;

    if v_session.level = 'Intermediate' and coalesce(v_existing_player.skill_level, 'Beginner') <> 'Intermediate' then
      return jsonb_build_object(
        'ok', false,
        'error', coalesce(v_existing_player.name, v_name) || ' is a Beginner player — this clinic is for Intermediate players only.'
      );
    end if;

    select * into v_profile from public.clinic_player_profiles where player_phone = v_phone;
    if v_profile.blacklisted_until is not null and v_profile.blacklisted_until > now() then
      v_blacklisted := v_blacklisted || jsonb_build_array(
        jsonb_build_object(
          'name', coalesce(v_existing_player.name, v_name),
          'blacklisted_until', v_profile.blacklisted_until
        )
      );
    end if;
  end loop;

  if not (v_auth_phone = any(v_seen_phones)) then
    return jsonb_build_object('ok', false, 'error', 'Your own account must be included in the group.');
  end if;

  if jsonb_array_length(v_blacklisted) > 0 then
    return jsonb_build_object(
      'ok', false,
      'error', (v_blacklisted->0->>'name') || ' is currently banned from clinic sign-ups until ' || to_char((v_blacklisted->0->>'blacklisted_until')::timestamptz at time zone 'America/Chicago', 'Mon DD, YYYY') || ' due to late withdrawals.',
      'blacklisted', v_blacklisted
    );
  end if;

  select * into v_auth_player from public.players where phone = v_auth_phone;

  -- Upsert pass
  for v_member in select * from jsonb_array_elements(p_members)
  loop
    v_phone := public.resolve_member_phone(v_member);
    if length(coalesce(v_phone, '')) < 10 then
      v_phone := public.normalize_phone(v_member->>'phone');
    end if;
    v_name := trim(coalesce(v_member->>'name', ''));

    insert into public.players (phone, name, skill_level)
    values (v_phone, v_name, 'Beginner')
    on conflict (phone) do nothing;

    select * into v_existing_player from public.players where phone = v_phone;

    insert into public.clinic_player_profiles (player_phone)
    values (v_existing_player.phone)
    on conflict (player_phone) do nothing;

    select * into v_existing_signup
    from public.clinic_signups
    where session_id = p_session_id and player_phone = v_existing_player.phone;

    if v_existing_signup.id is not null then
      update public.clinic_signups
      set withdrawn_at = null,
          status = 'lottery_pending',
          lottery_pool = 'main',
          group_id = case when v_member_count > 1 then v_group_id else null end,
          waitlist_order = null,
          lottery_weight = null,
          created_at = now()
      where id = v_existing_signup.id;

      if v_existing_signup.withdrawn_at is null then
        perform public.log_activity(
          'clinic',
          'duplicate_submission',
          v_existing_player.phone,
          v_existing_player.name,
          'Updated existing clinic lottery entry for ' || v_session.title,
          v_auth_phone,
          coalesce(v_auth_player.name, v_auth_phone),
          v_session.id,
          v_session.title
        );
      end if;
    else
      insert into public.clinic_signups (session_id, player_phone, status, lottery_pool, group_id)
      values (
        p_session_id,
        v_existing_player.phone,
        'lottery_pending',
        'main',
        case when v_member_count > 1 then v_group_id else null end
      );
    end if;

    if v_existing_signup.id is null or v_existing_signup.withdrawn_at is not null then
      perform public.log_activity(
        'clinic',
        'signup',
        v_existing_player.phone,
        v_existing_player.name,
        case
          when v_member_count > 1
            then 'Entered clinic lottery group (' || v_member_count || ' players) for ' || v_session.title
          else 'Entered clinic lottery for ' || v_session.title
        end,
        v_auth_phone,
        coalesce(v_auth_player.name, v_auth_phone),
        v_session.id,
        v_session.title,
        jsonb_build_object('group_size', v_member_count, 'lottery_pool', 'main')
      );
    end if;

    v_registered := v_registered || jsonb_build_array(v_existing_player.name);
  end loop;

  return jsonb_build_object(
    'ok', true,
    'already_signed_up', false,
    'group_id', case when v_member_count > 1 then v_group_id else null end,
    'registered', v_registered,
    'name', coalesce(v_auth_player.name, ''),
    'skill_level', coalesce(v_auth_player.skill_level, 'Beginner'),
    'status', 'lottery_pending',
    'lottery_pool', 'main'
  );
end;
$function$;

revoke execute on function public.submit_clinic_group_signup(uuid, jsonb) from public, anon;
grant execute on function public.submit_clinic_group_signup(uuid, jsonb) to authenticated;

-- 4. submit_clinic_intermediate_group_signup
create or replace function public.submit_clinic_intermediate_group_signup(
  p_session_id uuid,
  p_members jsonb
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_auth_phone text;
  v_auth_player record;
  v_session record;
  v_group_id uuid := gen_random_uuid();
  v_member jsonb;
  v_phone text;
  v_existing_player record;
  v_profile record;
  v_existing_signup record;
  v_seen_phones text[] := '{}';
  v_registered jsonb := '[]'::jsonb;
  v_blacklisted jsonb := '[]'::jsonb;
  v_max_group integer;
begin
  v_auth_phone := public.get_authenticated_player_phone();
  if v_auth_phone is null then
    return jsonb_build_object('ok', false, 'error', 'Please log in to enter the Intermediate lottery.');
  end if;

  select * into v_session from public.clinic_sessions where id = p_session_id;
  if v_session is null then
    return jsonb_build_object('ok', false, 'error', 'Clinic session not found.');
  end if;
  if not v_session.is_active then
    return jsonb_build_object('ok', false, 'error', 'This clinic session is not currently active.');
  end if;
  if v_session.host_phone is not null and v_session.host_phone = v_auth_phone then
    return jsonb_build_object('ok', false, 'error', 'You are the host for this clinic and do not need to sign up.');
  end if;
  if v_session.level <> 'Beginner' then
    return jsonb_build_object('ok', false, 'error', 'Group lottery sign-ups are only for Beginner clinic sessions.');
  end if;
  if not v_session.is_open then
    return jsonb_build_object('ok', false, 'error', 'Sign-ups are currently closed for this clinic.');
  end if;
  if v_session.signup_opens_at is not null and now() < v_session.signup_opens_at then
    return jsonb_build_object('ok', false, 'error', 'Sign-ups have not opened yet for this clinic.');
  end if;
  if v_session.signup_closes_at is not null and now() >= v_session.signup_closes_at then
    return jsonb_build_object('ok', false, 'error', 'The sign-up window for this clinic has closed.');
  end if;

  select * into v_auth_player from public.players where phone = v_auth_phone;
  if v_auth_player is null or v_auth_player.skill_level <> 'Intermediate' then
    return jsonb_build_object('ok', false, 'error', 'Only Intermediate players can enter the Intermediate lottery.');
  end if;

  v_max_group := least(4, greatest(1, coalesce(v_session.intermediate_slot_cap, 6)));
  if jsonb_typeof(p_members) <> 'array' or jsonb_array_length(p_members) < 1 or jsonb_array_length(p_members) > v_max_group then
    return jsonb_build_object('ok', false, 'error', 'Please submit between 1 and ' || v_max_group || ' Intermediate players.');
  end if;

  for v_member in select * from jsonb_array_elements(p_members)
  loop
    v_phone := public.resolve_member_phone(v_member);
    if length(coalesce(v_phone, '')) < 10 then
      return jsonb_build_object('ok', false, 'error', 'Each selected player must be a registered Intermediate player.');
    end if;
    if v_session.host_phone is not null and v_phone = v_session.host_phone then
      return jsonb_build_object('ok', false, 'error', 'The clinic host cannot be added to a lottery group.');
    end if;
    if v_phone = any(v_seen_phones) then
      return jsonb_build_object('ok', false, 'error', 'Duplicate player in your group. Please remove duplicates.');
    end if;
    v_seen_phones := array_append(v_seen_phones, v_phone);

    select * into v_existing_player from public.players where phone = v_phone;
    if v_existing_player is null then
      return jsonb_build_object('ok', false, 'error', 'Only registered Intermediate players can join the Intermediate lottery group.');
    end if;
    if v_existing_player.skill_level <> 'Intermediate' then
      return jsonb_build_object('ok', false, 'error', v_existing_player.name || ' is a ' || v_existing_player.skill_level || ' player — only Intermediate players can join the lottery group.');
    end if;

    select * into v_profile from public.clinic_player_profiles where player_phone = v_phone;
    if v_profile.blacklisted_until is not null and v_profile.blacklisted_until > now() then
      v_blacklisted := v_blacklisted || jsonb_build_array(
        jsonb_build_object(
          'name', v_existing_player.name,
          'blacklisted_until', v_profile.blacklisted_until
        )
      );
    end if;
  end loop;

  if not (v_auth_phone = any(v_seen_phones)) then
    return jsonb_build_object('ok', false, 'error', 'Your own account must be included in the group.');
  end if;

  if jsonb_array_length(v_blacklisted) > 0 then
    return jsonb_build_object(
      'ok', false,
      'error', (v_blacklisted->0->>'name') || ' is currently banned from clinic sign-ups until ' || to_char((v_blacklisted->0->>'blacklisted_until')::timestamptz at time zone 'America/Chicago', 'Mon DD, YYYY') || ' due to late withdrawals.',
      'blacklisted', v_blacklisted
    );
  end if;

  for v_member in select * from jsonb_array_elements(p_members)
  loop
    v_phone := public.resolve_member_phone(v_member);
    select * into v_existing_player from public.players where phone = v_phone;

    insert into public.clinic_player_profiles (player_phone)
    values (v_existing_player.phone)
    on conflict (player_phone) do nothing;

    select * into v_existing_signup
    from public.clinic_signups
    where session_id = p_session_id and player_phone = v_existing_player.phone;

    if v_existing_signup.id is not null then
      update public.clinic_signups
      set withdrawn_at = null,
          status = 'lottery_pending',
          lottery_pool = 'intermediate',
          group_id = case when jsonb_array_length(p_members) > 1 then v_group_id else null end,
          waitlist_order = null,
          lottery_weight = null,
          created_at = now()
      where id = v_existing_signup.id;

      if v_existing_signup.withdrawn_at is null then
        perform public.log_activity(
          'clinic',
          'duplicate_submission',
          v_existing_player.phone,
          v_existing_player.name,
          'Updated existing Intermediate lottery entry for ' || v_session.title,
          v_auth_phone,
          v_auth_player.name,
          v_session.id,
          v_session.title
        );
      end if;
    else
      insert into public.clinic_signups (session_id, player_phone, status, lottery_pool, group_id)
      values (
        p_session_id,
        v_existing_player.phone,
        'lottery_pending',
        'intermediate',
        case when jsonb_array_length(p_members) > 1 then v_group_id else null end
      );
    end if;

    if v_existing_signup.id is null or v_existing_signup.withdrawn_at is not null then
      perform public.log_activity(
        'clinic',
        'signup',
        v_existing_player.phone,
        v_existing_player.name,
        case
          when jsonb_array_length(p_members) > 1
            then 'Entered Intermediate lottery group (' || jsonb_array_length(p_members) || ' players) for ' || v_session.title
          else 'Entered Intermediate lottery for ' || v_session.title
        end,
        v_auth_phone,
        v_auth_player.name,
        v_session.id,
        v_session.title,
        jsonb_build_object('group_size', jsonb_array_length(p_members), 'lottery_pool', 'intermediate')
      );
    end if;

    v_registered := v_registered || jsonb_build_array(v_existing_player.name);
  end loop;

  return jsonb_build_object(
    'ok', true,
    'already_signed_up', false,
    'group_id', case when jsonb_array_length(p_members) > 1 then v_group_id else null end,
    'registered', v_registered,
    'name', v_auth_player.name,
    'skill_level', 'Intermediate',
    'status', 'lottery_pending',
    'lottery_pool', 'intermediate'
  );
end;
$function$;

revoke execute on function public.submit_clinic_intermediate_group_signup(uuid, jsonb) from public, anon;
grant execute on function public.submit_clinic_intermediate_group_signup(uuid, jsonb) to authenticated;

-- 5. withdraw_clinic_group_signup
create or replace function public.withdraw_clinic_group_signup(
  p_session_id uuid,
  p_withdraw_group boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_phone text;
  v_session record;
  v_existing record;
  v_withdrawn_names jsonb := '[]'::jsonb;
  v_penalties jsonb := '[]'::jsonb;
  v_member record;
  v_public_prev_status text;
  v_penalty_starts_at timestamptz;
  v_is_late boolean := false;
  v_prev_warnings integer;
  v_next_warnings integer;
  v_prev_ban timestamptz;
  v_next_ban timestamptz;
  v_triggered_ban boolean;
  v_now timestamptz := now();
begin
  v_phone := public.get_authenticated_player_phone();
  if v_phone is null then
    return jsonb_build_object('ok', false, 'error', 'Please log in to withdraw from clinic.');
  end if;

  select id, title, is_active, is_open, signup_closes_at, lottery_drawn_at, lottery_results_visible
  into v_session
  from public.clinic_sessions
  where id = p_session_id;

  if v_session.id is null then
    return jsonb_build_object('ok', false, 'error', 'Clinic session not found.');
  end if;

  if not v_session.is_active then
    return jsonb_build_object('ok', false, 'error', 'This clinic session is not currently active.');
  end if;

  v_penalty_starts_at := case
    when v_session.signup_closes_at is not null then v_session.signup_closes_at + interval '24 hours'
    when v_session.lottery_drawn_at is not null then v_session.lottery_drawn_at + interval '24 hours'
    else null
  end;

  v_is_late := case
    when v_penalty_starts_at is not null then v_now >= v_penalty_starts_at
    else not v_session.is_open
  end;

  select s.id, s.group_id, s.status, s.lottery_pool, p.name
  into v_existing
  from public.clinic_signups s
  join public.players p on p.phone = s.player_phone
  where s.session_id = p_session_id
    and s.player_phone = v_phone
    and s.withdrawn_at is null
  limit 1;

  if v_existing.id is null then
    return jsonb_build_object('ok', false, 'error', 'No active sign-up found for your account in this clinic.');
  end if;

  if coalesce(p_withdraw_group, false) and v_existing.group_id is not null then
    for v_member in
      select s.id as signup_id, s.status, p.phone, p.name
      from public.clinic_signups s
      join public.players p on p.phone = s.player_phone
      where s.session_id = p_session_id
        and s.group_id = v_existing.group_id
        and s.withdrawn_at is null
      order by p.name
    loop
      v_withdrawn_names := v_withdrawn_names || jsonb_build_array(v_member.name);

      if v_is_late and v_member.status in ('confirmed', 'selected', 'lottery_pending') then
        insert into public.clinic_player_profiles (player_phone)
        values (v_member.phone)
        on conflict (player_phone) do nothing;

        select coalesce(late_withdrawal_warnings, 0), blacklisted_until
        into v_prev_warnings, v_prev_ban
        from public.clinic_player_profiles
        where player_phone = v_member.phone;

        v_next_warnings := v_prev_warnings + 1;
        v_triggered_ban := v_prev_warnings >= 1;
        v_next_ban := case
          when v_triggered_ban then greatest(coalesce(v_prev_ban, v_now), v_now) + interval '1 month'
          else v_prev_ban
        end;

        update public.clinic_player_profiles
        set late_withdrawal_warnings = v_next_warnings,
            blacklisted_until = v_next_ban,
            updated_at = v_now
        where player_phone = v_member.phone;

        v_penalties := v_penalties || jsonb_build_array(
          jsonb_build_object(
            'name', v_member.name,
            'phone', v_member.phone,
            'warnings', v_next_warnings,
            'blacklisted', v_triggered_ban,
            'blacklisted_until', v_next_ban
          )
        );
      end if;

      perform public.log_activity(
        'clinic',
        'withdrawal',
        v_member.phone,
        v_member.name,
        case when v_is_late then 'Late withdrawal (group) from ' || v_session.title else 'Withdrew (group) from ' || v_session.title end,
        v_phone,
        v_existing.name,
        v_session.id,
        v_session.title,
        jsonb_build_object('is_group', true, 'is_late_withdrawal', v_is_late)
      );
    end loop;

    update public.clinic_signups
    set withdrawn_at = v_now,
        group_id = null
    where session_id = p_session_id
      and group_id = v_existing.group_id
      and withdrawn_at is null;

    return jsonb_build_object(
      'ok', true,
      'is_group', true,
      'name', v_existing.name,
      'withdrawn_names', v_withdrawn_names,
      'is_late_withdrawal', v_is_late,
      'penalties', v_penalties
    );
  end if;

  if v_is_late and v_existing.status in ('confirmed', 'selected', 'lottery_pending') then
    insert into public.clinic_player_profiles (player_phone)
    values (v_phone)
    on conflict (player_phone) do nothing;

    select coalesce(late_withdrawal_warnings, 0), blacklisted_until
    into v_prev_warnings, v_prev_ban
    from public.clinic_player_profiles
    where player_phone = v_phone;

    v_next_warnings := v_prev_warnings + 1;
    v_triggered_ban := v_prev_warnings >= 1;
    v_next_ban := case
      when v_triggered_ban then greatest(coalesce(v_prev_ban, v_now), v_now) + interval '1 month'
      else v_prev_ban
    end;

    update public.clinic_player_profiles
    set late_withdrawal_warnings = v_next_warnings,
        blacklisted_until = v_next_ban,
        updated_at = v_now
    where player_phone = v_phone;

    v_penalties := v_penalties || jsonb_build_array(
      jsonb_build_object(
        'name', v_existing.name,
        'phone', v_phone,
        'warnings', v_next_warnings,
        'blacklisted', v_triggered_ban,
        'blacklisted_until', v_next_ban
      )
    );
  end if;

  update public.clinic_signups
  set withdrawn_at = v_now,
      group_id = null
  where id = v_existing.id;

  perform public.log_activity(
    'clinic',
    'withdrawal',
    v_phone,
    v_existing.name,
    case when v_is_late then 'Late withdrawal from ' || v_session.title else 'Withdrew from ' || v_session.title end,
    v_phone,
    v_existing.name,
    v_session.id,
    v_session.title,
    jsonb_build_object('is_group', false, 'is_late_withdrawal', v_is_late)
  );

  if v_session.lottery_drawn_at is not null
     and not coalesce(v_session.lottery_results_visible, false)
     and v_existing.status in ('selected', 'waitlisted') then
    v_public_prev_status := 'lottery_pending';
  else
    v_public_prev_status := v_existing.status;
  end if;

  return jsonb_build_object(
    'ok', true,
    'is_group', false,
    'name', v_existing.name,
    'withdrawn_names', jsonb_build_array(v_existing.name),
    'previous_status', v_public_prev_status,
    'is_late_withdrawal', v_is_late,
    'penalties', v_penalties
  );
end;
$function$;

revoke execute on function public.withdraw_clinic_group_signup(uuid, boolean) from public, anon;
grant execute on function public.withdraw_clinic_group_signup(uuid, boolean) to authenticated;

-- 6. submit_opengym_signup
create or replace function public.submit_opengym_signup(
  p_session_id uuid,
  p_members jsonb
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_auth_phone text;
  v_auth_name text;
  v_session record;
  v_member jsonb;
  v_name text;
  v_phone text;
  v_existing_player record;
  v_player record;
  v_profile record;
  v_group_id uuid;
  v_seen_phones text[] := '{}';
  v_registered jsonb := '[]'::jsonb;
  v_deleted_duplicates jsonb := '[]'::jsonb;
  v_blacklisted jsonb := '[]'::jsonb;
  v_existing_signup record;
begin
  v_auth_phone := public.get_authenticated_player_phone();
  if v_auth_phone is null then
    return jsonb_build_object('ok', false, 'error', 'Please log in to sign up for Open Gym.');
  end if;

  select name into v_auth_name from public.players where phone = v_auth_phone;

  select * into v_session from public.opengym_sessions where id = p_session_id;
  if v_session is null then
    return jsonb_build_object('ok', false, 'error', 'Open gym session not found.');
  end if;
  if not v_session.is_active then
    return jsonb_build_object('ok', false, 'error', 'This Open Gym session is not currently active.');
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

  for v_member in select * from jsonb_array_elements(p_members)
  loop
    v_name := trim(coalesce(v_member->>'name', ''));
    v_phone := public.resolve_member_phone(v_member);
    select * into v_existing_player from public.players where phone = v_phone;
    v_name := coalesce(nullif(trim(coalesce(v_existing_player.name, '')), ''), v_name);

    if length(v_name) < 2 or length(coalesce(v_phone, '')) < 10 then
      return jsonb_build_object('ok', false, 'error', 'Each player must have a valid name and 10-digit phone number.');
    end if;
  end loop;

  insert into public.opengym_signup_groups (session_id)
  values (p_session_id)
  returning id into v_group_id;

  for v_member in select * from jsonb_array_elements(p_members)
  loop
    v_name := trim(coalesce(v_member->>'name', ''));
    v_phone := public.resolve_member_phone(v_member);

    if v_phone = any(v_seen_phones) then
      insert into public.opengym_duplicate_logs (session_id, submitted_name, submitted_phone, reason)
      values (p_session_id, v_name, v_phone, 'Duplicate phone inside same group submission (ignored)');
      perform public.log_activity(
        'opengym',
        'duplicate_submission',
        v_phone,
        v_name,
        'Duplicate phone inside same group submission for ' || v_session.title,
        v_auth_phone,
        coalesce(v_auth_name, v_name),
        v_session.id,
        v_session.title
      );
      v_deleted_duplicates := v_deleted_duplicates || jsonb_build_array(v_name);
      continue;
    end if;
    v_seen_phones := array_append(v_seen_phones, v_phone);

    insert into public.players (phone, name)
    values (v_phone, v_name)
    on conflict (phone) do nothing;

    select * into v_player from public.players where phone = v_phone;
    if v_auth_name is null and v_phone = v_auth_phone then
      v_auth_name := v_player.name;
    end if;

    insert into public.opengym_player_profiles (player_phone)
    values (v_player.phone)
    on conflict (player_phone) do nothing;

    select * into v_profile from public.opengym_player_profiles where player_phone = v_player.phone;

    if v_profile.blacklisted_until is not null and v_profile.blacklisted_until > now() then
      v_blacklisted := v_blacklisted || jsonb_build_array(jsonb_build_object(
        'name', v_player.name,
        'until', v_profile.blacklisted_until
      ));
      continue;
    end if;

    select id, group_id, withdrawn_at into v_existing_signup
    from public.opengym_signups
    where session_id = p_session_id and player_phone = v_player.phone;

    if v_existing_signup.id is not null then
      update public.opengym_signups
      set group_id = v_group_id,
          status = 'pending',
          withdrawn_at = null,
          waitlist_order = null,
          lottery_weight = null,
          created_at = now()
      where id = v_existing_signup.id;

      if v_existing_signup.withdrawn_at is null then
        insert into public.opengym_duplicate_logs (session_id, submitted_name, submitted_phone, reason)
        values (p_session_id, v_player.name, v_phone, 'Duplicate submission for this session (moved to latest group)');
        perform public.log_activity(
          'opengym',
          'duplicate_submission',
          v_player.phone,
          v_player.name,
          'Duplicate submission for ' || v_session.title || ' (moved to latest group)',
          v_auth_phone,
          coalesce(v_auth_name, v_player.name),
          v_session.id,
          v_session.title
        );
        v_deleted_duplicates := v_deleted_duplicates || jsonb_build_array(v_player.name);
      else
        perform public.log_activity(
          'opengym',
          'signup',
          v_player.phone,
          v_player.name,
          'Signed up for ' || v_session.title || case when jsonb_array_length(p_members) > 1 then ' (group of ' || jsonb_array_length(p_members) || ')' else '' end,
          v_auth_phone,
          coalesce(v_auth_name, v_player.name),
          v_session.id,
          v_session.title,
          jsonb_build_object('group_size', jsonb_array_length(p_members))
        );
      end if;
    else
      insert into public.opengym_signups (session_id, group_id, player_phone, status)
      values (p_session_id, v_group_id, v_player.phone, 'pending');

      perform public.log_activity(
        'opengym',
        'signup',
        v_player.phone,
        v_player.name,
        'Signed up for ' || v_session.title || case when jsonb_array_length(p_members) > 1 then ' (group of ' || jsonb_array_length(p_members) || ')' else '' end,
        v_auth_phone,
        coalesce(v_auth_name, v_player.name),
        v_session.id,
        v_session.title,
        jsonb_build_object('group_size', jsonb_array_length(p_members))
      );
    end if;

    v_registered := v_registered || jsonb_build_array(v_player.name);
  end loop;

  return jsonb_build_object(
    'ok', true,
    'registered', v_registered,
    'deleted_duplicates', v_deleted_duplicates,
    'blacklisted', v_blacklisted
  );
end;
$function$;

revoke execute on function public.submit_opengym_signup(uuid, jsonb) from public, anon;
grant execute on function public.submit_opengym_signup(uuid, jsonb) to authenticated;

-- 7. withdraw_opengym_signup
create or replace function public.withdraw_opengym_signup(
  p_session_id uuid,
  p_withdraw_group boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_auth_phone text;
  v_session record;
  v_existing record;
  v_is_closed boolean := false;
  v_withdrawn_names jsonb := '[]'::jsonb;
  v_penalties jsonb := '[]'::jsonb;
  v_member record;
  v_pen jsonb;
begin
  v_auth_phone := public.get_authenticated_player_phone();
  if v_auth_phone is null then
    return jsonb_build_object('ok', false, 'error', 'Please log in to withdraw from Open Gym.');
  end if;

  select id, title, is_active, is_open, signup_opens_at, signup_closes_at
  into v_session
  from public.opengym_sessions
  where id = p_session_id;

  if v_session.id is null then
    return jsonb_build_object('ok', false, 'error', 'Open gym session not found.');
  end if;

  if not v_session.is_active then
    return jsonb_build_object('ok', false, 'error', 'This Open Gym session is not currently active.');
  end if;

  v_is_closed := not (
    v_session.is_open
    and (v_session.signup_opens_at is null or now() >= v_session.signup_opens_at)
    and (v_session.signup_closes_at is null or now() < v_session.signup_closes_at)
  );

  select s.id, s.group_id, s.status, p.name
  into v_existing
  from public.opengym_signups s
  join public.players p on p.phone = s.player_phone
  where s.session_id = p_session_id
    and s.player_phone = v_auth_phone
    and s.withdrawn_at is null
  limit 1;

  if v_existing.id is null then
    return jsonb_build_object('ok', false, 'error', 'No active sign-up found for your account in this session.');
  end if;

  if coalesce(p_withdraw_group, false) and v_existing.group_id is not null then
    for v_member in
      select s.id as signup_id, p.phone, p.name
      from public.opengym_signups s
      join public.players p on p.phone = s.player_phone
      where s.session_id = p_session_id
        and s.group_id = v_existing.group_id
        and s.withdrawn_at is null
      order by p.name
    loop
      v_withdrawn_names := v_withdrawn_names || jsonb_build_array(v_member.name);

      perform public.log_activity(
        'opengym',
        'withdrawal',
        v_member.phone,
        v_member.name,
        'Withdrew (group) from ' || v_session.title || case when v_is_closed then ' after sign-ups closed' else '' end,
        v_auth_phone,
        v_existing.name,
        v_session.id,
        v_session.title,
        jsonb_build_object('is_group', true, 'after_close', v_is_closed)
      );

      if v_is_closed then
        v_pen := public.apply_late_withdrawal_penalty(
          v_member.phone, 'opengym', v_session.id, v_session.title, v_auth_phone, v_existing.name
        );
        if v_pen is not null then
          v_penalties := v_penalties || jsonb_build_array(v_pen);
        end if;
      end if;
    end loop;

    update public.opengym_signups
    set withdrawn_at = now()
    where session_id = p_session_id
      and group_id = v_existing.group_id
      and withdrawn_at is null;

    return jsonb_build_object(
      'ok', true,
      'is_group', true,
      'withdrawn_names', v_withdrawn_names,
      'is_late_withdrawal', v_is_closed,
      'penalties', v_penalties
    );
  end if;

  update public.opengym_signups
  set withdrawn_at = now()
  where id = v_existing.id;

  perform public.log_activity(
    'opengym',
    'withdrawal',
    v_auth_phone,
    v_existing.name,
    'Withdrew from ' || v_session.title || case when v_is_closed then ' after sign-ups closed' else '' end,
    v_auth_phone,
    v_existing.name,
    v_session.id,
    v_session.title,
    jsonb_build_object('is_group', false, 'after_close', v_is_closed)
  );

  if v_is_closed then
    v_pen := public.apply_late_withdrawal_penalty(
      v_auth_phone, 'opengym', v_session.id, v_session.title, v_auth_phone, v_existing.name
    );
    if v_pen is not null then
      v_penalties := v_penalties || jsonb_build_array(v_pen);
    end if;
  end if;

  return jsonb_build_object(
    'ok', true,
    'is_group', false,
    'withdrawn_names', jsonb_build_array(v_existing.name),
    'is_late_withdrawal', v_is_closed,
    'penalties', v_penalties
  );
end;
$function$;

revoke execute on function public.withdraw_opengym_signup(uuid, boolean) from public, anon;
grant execute on function public.withdraw_opengym_signup(uuid, boolean) to authenticated;
