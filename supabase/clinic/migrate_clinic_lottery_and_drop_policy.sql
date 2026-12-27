-- ============================================================================
-- Clinic Lottery System with Group Sign-Ups + Drop Warning & 1-Month Ban Policy
-- ============================================================================

-- 1. Schema updates
alter table public.clinic_sessions
  add column if not exists is_lottery boolean not null default false,
  add column if not exists slot_cap integer not null default 24 check (slot_cap > 0);

alter table public.clinic_signups
  add column if not exists lottery_pool text not null default 'main'
  check (lottery_pool in ('main', 'intermediate'));

-- Backfill existing Beginner-week Intermediate lottery entries
update public.clinic_signups s
set lottery_pool = 'intermediate'
from public.clinic_sessions cs, public.players p
where s.session_id = cs.id
  and s.player_phone = p.phone
  and cs.level = 'Beginner'
  and p.skill_level = 'Intermediate'
  and s.status in ('lottery_pending', 'selected', 'waitlisted');

alter table public.clinic_player_profiles
  add column if not exists late_withdrawal_warnings integer not null default 0 check (late_withdrawal_warnings >= 0),
  add column if not exists blacklisted_until timestamptz;

-- 2. Update submit_clinic_signup (4-arg overload)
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
  if v_session.host_phone is not null and v_session.host_phone = v_phone then
    return jsonb_build_object('ok', false, 'error', 'You are the host for this clinic and do not need to sign up.');
  end if;
  if v_session.signup_opens_at is not null and now() < v_session.signup_opens_at then
    return jsonb_build_object('ok', false, 'error', 'Sign-ups have not opened yet for this clinic.');
  end if;
  if v_is_spectator then
    if not v_session.is_active then
      return jsonb_build_object('ok', false, 'error', 'This clinic session is no longer active.');
    end if;
  else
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

-- 3. Update submit_clinic_signup (6-arg overload)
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
  if v_session.host_phone is not null and v_session.host_phone = v_phone then
    return jsonb_build_object('ok', false, 'error', 'You are the host for this clinic and do not need to sign up.');
  end if;
  if v_session.signup_opens_at is not null and now() < v_session.signup_opens_at then
    return jsonb_build_object('ok', false, 'error', 'Sign-ups have not opened yet for this clinic.');
  end if;
  if v_is_spectator then
    if not v_session.is_active then
      return jsonb_build_object('ok', false, 'error', 'This clinic session is no longer active.');
    end if;
  else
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

-- 4. Create submit_clinic_group_signup (main lottery pool, 1-4 players, supports guests)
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

-- 5. Update submit_clinic_intermediate_group_signup (ban check + lottery_pool='intermediate')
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

-- 6. Update auto_draw_clinic_lottery (handles both 'main' and 'intermediate' pools)
create or replace function public.auto_draw_clinic_lottery(p_session_id uuid)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_session record;
  v_now timestamptz := now();
  v_pity_gain integer;
  v_pool text;
  v_cap integer;
  v_already_selected integer;
  v_spots_left integer;
  v_picked_groups text[];
  v_total_weight numeric;
  v_roll numeric;
  v_chosen_group text;
  v_chosen_size integer;
  v_waitlist_pos integer;
  v_grp record;
  v_mem record;
  v_pools text[] := '{}'::text[];
begin
  select *
  into v_session
  from public.clinic_sessions
  where id = p_session_id
  for update;

  if not found then
    return false;
  end if;

  if not v_session.is_open
     or v_session.lottery_drawn_at is not null
     or v_session.signup_closes_at is null
     or v_now < v_session.signup_closes_at then
    return false;
  end if;

  if coalesce(v_session.is_lottery, false) then
    v_pools := array_append(v_pools, 'main');
  end if;
  if v_session.level = 'Beginner' then
    v_pools := array_append(v_pools, 'intermediate');
  end if;

  if coalesce(array_length(v_pools, 1), 0) = 0 then
    update public.clinic_sessions
    set is_open = false
    where id = p_session_id;
    return false;
  end if;

  v_pity_gain := greatest(0, coalesce(v_session.pity_tickets_gain, 1));

  foreach v_pool in array v_pools
  loop
    v_cap := case
      when v_pool = 'main' then coalesce(v_session.slot_cap, 24)
      else coalesce(v_session.intermediate_slot_cap, 6)
    end;

    select count(*)::integer
    into v_already_selected
    from public.clinic_signups
    where session_id = p_session_id
      and withdrawn_at is null
      and lottery_pool = v_pool
      and status = 'selected';

    v_spots_left := greatest(0, v_cap - v_already_selected);
    v_picked_groups := '{}'::text[];
    v_waitlist_pos := 1;

    -- 1. Select all guaranteed groups first
    for v_grp in
      select
        coalesce(s.group_id::text, 'solo-' || s.id::text) as group_key,
        count(*)::integer as member_count
      from public.clinic_signups s
      where s.session_id = p_session_id
        and s.withdrawn_at is null
        and s.lottery_pool = v_pool
        and s.status = 'lottery_pending'
      group by coalesce(s.group_id::text, 'solo-' || s.id::text)
      having bool_or(coalesce(s.is_guaranteed, false)) = true
      order by coalesce(s.group_id::text, 'solo-' || s.id::text)
    loop
      for v_mem in
        select
          s.id as signup_id,
          s.player_phone,
          greatest(0, coalesce(cp.extra_tickets, 0)) as prev_extra,
          (1 + greatest(0, coalesce(cp.extra_tickets, 0)))::numeric(6,2) as member_weight
        from public.clinic_signups s
        left join public.clinic_player_profiles cp on cp.player_phone = s.player_phone
        where s.session_id = p_session_id
          and s.withdrawn_at is null
          and s.lottery_pool = v_pool
          and s.status = 'lottery_pending'
          and coalesce(s.group_id::text, 'solo-' || s.id::text) = v_grp.group_key
      loop
        update public.clinic_signups
        set status = 'selected',
            waitlist_order = null,
            lottery_weight = v_mem.member_weight,
            previous_extra_tickets = v_mem.prev_extra
        where id = v_mem.signup_id;

        insert into public.clinic_player_profiles (player_phone, extra_tickets, consecutive_losses, updated_at)
        values (v_mem.player_phone, 0, 0, v_now)
        on conflict (player_phone) do update
          set extra_tickets = 0,
              consecutive_losses = 0,
              updated_at = v_now;
      end loop;

      v_spots_left := greatest(0, v_spots_left - v_grp.member_count);
      v_picked_groups := array_append(v_picked_groups, v_grp.group_key);
    end loop;

    -- 2. Weighted sampling without replacement until no remaining group fits
    while v_spots_left > 0 loop
      with candidate_groups as (
        select
          coalesce(s.group_id::text, 'solo-' || s.id::text) as group_key,
          count(*)::integer as member_count,
          round(avg(1 + greatest(0, coalesce(cp.extra_tickets, 0))), 2) as group_weight
        from public.clinic_signups s
        left join public.clinic_player_profiles cp on cp.player_phone = s.player_phone
        where s.session_id = p_session_id
          and s.withdrawn_at is null
          and s.lottery_pool = v_pool
          and s.status = 'lottery_pending'
          and not (coalesce(s.group_id::text, 'solo-' || s.id::text) = any(v_picked_groups))
        group by coalesce(s.group_id::text, 'solo-' || s.id::text)
        having count(*) <= v_spots_left
      )
      select sum(group_weight) into v_total_weight from candidate_groups;

      exit when v_total_weight is null or v_total_weight <= 0;

      v_roll := random() * v_total_weight;
      v_chosen_group := null;
      v_chosen_size := 0;

      for v_grp in
        select
          coalesce(s.group_id::text, 'solo-' || s.id::text) as group_key,
          count(*)::integer as member_count,
          round(avg(1 + greatest(0, coalesce(cp.extra_tickets, 0))), 2) as group_weight
        from public.clinic_signups s
        left join public.clinic_player_profiles cp on cp.player_phone = s.player_phone
        where s.session_id = p_session_id
          and s.withdrawn_at is null
          and s.lottery_pool = v_pool
          and s.status = 'lottery_pending'
          and not (coalesce(s.group_id::text, 'solo-' || s.id::text) = any(v_picked_groups))
        group by coalesce(s.group_id::text, 'solo-' || s.id::text)
        having count(*) <= v_spots_left
        order by coalesce(s.group_id::text, 'solo-' || s.id::text)
      loop
        v_chosen_group := v_grp.group_key;
        v_chosen_size := v_grp.member_count;
        v_roll := v_roll - v_grp.group_weight;
        exit when v_roll <= 0;
      end loop;

      exit when v_chosen_group is null;

      for v_mem in
        select
          s.id as signup_id,
          s.player_phone,
          greatest(0, coalesce(cp.extra_tickets, 0)) as prev_extra,
          (1 + greatest(0, coalesce(cp.extra_tickets, 0)))::numeric(6,2) as member_weight
        from public.clinic_signups s
        left join public.clinic_player_profiles cp on cp.player_phone = s.player_phone
        where s.session_id = p_session_id
          and s.withdrawn_at is null
          and s.lottery_pool = v_pool
          and s.status = 'lottery_pending'
          and coalesce(s.group_id::text, 'solo-' || s.id::text) = v_chosen_group
      loop
        update public.clinic_signups
        set status = 'selected',
            waitlist_order = null,
            lottery_weight = v_mem.member_weight,
            previous_extra_tickets = v_mem.prev_extra
        where id = v_mem.signup_id;

        insert into public.clinic_player_profiles (player_phone, extra_tickets, consecutive_losses, updated_at)
        values (v_mem.player_phone, 0, 0, v_now)
        on conflict (player_phone) do update
          set extra_tickets = 0,
              consecutive_losses = 0,
              updated_at = v_now;
      end loop;

      v_spots_left := v_spots_left - v_chosen_size;
      v_picked_groups := array_append(v_picked_groups, v_chosen_group);
    end loop;

    -- 3. Order remaining groups into weighted waitlist
    loop
      with remaining_groups as (
        select
          coalesce(s.group_id::text, 'solo-' || s.id::text) as group_key,
          round(avg(1 + greatest(0, coalesce(cp.extra_tickets, 0))), 2) as group_weight
        from public.clinic_signups s
        left join public.clinic_player_profiles cp on cp.player_phone = s.player_phone
        where s.session_id = p_session_id
          and s.withdrawn_at is null
          and s.lottery_pool = v_pool
          and s.status = 'lottery_pending'
          and not (coalesce(s.group_id::text, 'solo-' || s.id::text) = any(v_picked_groups))
        group by coalesce(s.group_id::text, 'solo-' || s.id::text)
      )
      select sum(group_weight) into v_total_weight from remaining_groups;

      exit when v_total_weight is null or v_total_weight <= 0;

      v_roll := random() * v_total_weight;
      v_chosen_group := null;

      for v_grp in
        select
          coalesce(s.group_id::text, 'solo-' || s.id::text) as group_key,
          round(avg(1 + greatest(0, coalesce(cp.extra_tickets, 0))), 2) as group_weight
        from public.clinic_signups s
        left join public.clinic_player_profiles cp on cp.player_phone = s.player_phone
        where s.session_id = p_session_id
          and s.withdrawn_at is null
          and s.lottery_pool = v_pool
          and s.status = 'lottery_pending'
          and not (coalesce(s.group_id::text, 'solo-' || s.id::text) = any(v_picked_groups))
        group by coalesce(s.group_id::text, 'solo-' || s.id::text)
        order by coalesce(s.group_id::text, 'solo-' || s.id::text)
      loop
        v_chosen_group := v_grp.group_key;
        v_roll := v_roll - v_grp.group_weight;
        exit when v_roll <= 0;
      end loop;

      exit when v_chosen_group is null;

      for v_mem in
        select
          s.id as signup_id,
          s.player_phone,
          greatest(0, coalesce(cp.extra_tickets, 0)) as prev_extra,
          greatest(0, coalesce(cp.consecutive_losses, 0)) as prev_losses,
          (1 + greatest(0, coalesce(cp.extra_tickets, 0)))::numeric(6,2) as member_weight
        from public.clinic_signups s
        left join public.clinic_player_profiles cp on cp.player_phone = s.player_phone
        where s.session_id = p_session_id
          and s.withdrawn_at is null
          and s.lottery_pool = v_pool
          and s.status = 'lottery_pending'
          and coalesce(s.group_id::text, 'solo-' || s.id::text) = v_chosen_group
        order by s.id
      loop
        update public.clinic_signups
        set status = 'waitlisted',
            waitlist_order = v_waitlist_pos,
            lottery_weight = v_mem.member_weight,
            previous_extra_tickets = v_mem.prev_extra
        where id = v_mem.signup_id;

        insert into public.clinic_player_profiles (player_phone, extra_tickets, consecutive_losses, updated_at)
        values (v_mem.player_phone, v_mem.prev_extra + v_pity_gain, v_mem.prev_losses + 1, v_now)
        on conflict (player_phone) do update
          set extra_tickets = v_mem.prev_extra + v_pity_gain,
              consecutive_losses = v_mem.prev_losses + 1,
              updated_at = v_now;

        v_waitlist_pos := v_waitlist_pos + 1;
      end loop;

      v_picked_groups := array_append(v_picked_groups, v_chosen_group);
    end loop;
  end loop;

  update public.clinic_sessions
  set lottery_drawn_at = v_now,
      lottery_results_visible = false,
      is_open = false
  where id = p_session_id;

  return true;
end;
$function$;

-- 7. Update withdraw_clinic_group_signup (1 warning before 1-month clinic ban for late playing drops)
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

  select id, title, is_open, signup_closes_at, lottery_drawn_at, lottery_results_visible
  into v_session
  from public.clinic_sessions
  where id = p_session_id;

  if v_session.id is null then
    return jsonb_build_object('ok', false, 'error', 'Clinic session not found.');
  end if;

  v_is_late := (not v_session.is_open)
    or (v_session.signup_closes_at is not null and v_now >= v_session.signup_closes_at);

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

-- 8. Update get_public_clinic_state()
create or replace function public.get_public_clinic_state()
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_session record;
  v_effective_open boolean := false;
  v_results_visible boolean := false;
  v_is_clinic_admin boolean := false;
  v_confirmed jsonb := '[]'::jsonb;
  v_selected_main jsonb := '[]'::jsonb;
  v_waitlisted_main jsonb := '[]'::jsonb;
  v_pending_main_count integer := 0;
  v_selected_intermediate jsonb := '[]'::jsonb;
  v_waitlisted_intermediate jsonb := '[]'::jsonb;
  v_spectators jsonb := '[]'::jsonb;
  v_pending_intermediate_count integer := 0;
  v_auth_phone text;
  v_my_row record;
  v_my_group_members jsonb := '[]'::jsonb;
  v_my_signup jsonb := null;
  v_my_status text;
  v_my_waitlist_order integer;
  v_my_clinic_warnings integer := 0;
  v_my_clinic_blacklisted_until timestamptz := null;
begin
  v_is_clinic_admin := coalesce(public.is_clinic_admin(), false);

  select
    cs.id, cs.title, cs.level, cs.session_date, cs.event_time, cs.location,
    cs.is_open, cs.is_lottery, cs.slot_cap, cs.extras_active, cs.intermediate_slot_cap,
    cs.signup_opens_at, cs.signup_closes_at,
    cs.lottery_drawn_at, cs.lottery_results_visible, cs.host_phone, cs.schedule, hp.name as host_name
  into v_session
  from public.clinic_sessions cs
  left join public.players hp on hp.phone = cs.host_phone
  where cs.is_active = true
  order by cs.created_at desc
  limit 1;

  v_auth_phone := public.get_authenticated_player_phone();
  if v_auth_phone is not null then
    select coalesce(cp.late_withdrawal_warnings, 0), cp.blacklisted_until
    into v_my_clinic_warnings, v_my_clinic_blacklisted_until
    from public.clinic_player_profiles cp
    where cp.player_phone = v_auth_phone;

    v_my_clinic_warnings := coalesce(v_my_clinic_warnings, 0);
  end if;

  if v_session is null then
    return jsonb_build_object(
      'session', null,
      'confirmed_players', '[]'::jsonb,
      'selected_main_players', '[]'::jsonb,
      'waitlisted_main_players', '[]'::jsonb,
      'pending_main_count', 0,
      'selected_intermediate_players', '[]'::jsonb,
      'waitlisted_intermediate_players', '[]'::jsonb,
      'spectator_players', '[]'::jsonb,
      'pending_intermediate_count', 0,
      'my_signup', null,
      'my_clinic_warnings', v_my_clinic_warnings,
      'my_clinic_blacklisted_until', v_my_clinic_blacklisted_until,
      'is_host', false
    );
  end if;

  if v_session.is_open
     and v_session.lottery_drawn_at is null
     and v_session.signup_closes_at is not null
     and now() >= v_session.signup_closes_at then
    perform public.auto_draw_clinic_lottery(v_session.id);

    select
      cs.id, cs.title, cs.level, cs.session_date, cs.event_time, cs.location,
      cs.is_open, cs.is_lottery, cs.slot_cap, cs.extras_active, cs.intermediate_slot_cap,
      cs.signup_opens_at, cs.signup_closes_at,
      cs.lottery_drawn_at, cs.lottery_results_visible, cs.host_phone, cs.schedule, hp.name as host_name
    into v_session
    from public.clinic_sessions cs
    left join public.players hp on hp.phone = cs.host_phone
    where cs.id = v_session.id;
  end if;

  v_effective_open := v_session.is_open
    and (v_session.signup_opens_at is null or now() >= v_session.signup_opens_at)
    and (v_session.signup_closes_at is null or now() < v_session.signup_closes_at);

  v_results_visible := v_session.lottery_drawn_at is not null
    and coalesce(v_session.lottery_results_visible, false);

  select coalesce(
    jsonb_agg(
      (
        jsonb_build_object('name', p.name, 'skill_level', p.skill_level)
        || case when v_is_clinic_admin then jsonb_build_object('phone', p.phone) else '{}'::jsonb end
      )
      order by s.created_at asc
    ),
    '[]'::jsonb
  )
  into v_confirmed
  from public.clinic_signups s
  join public.players p on p.phone = s.player_phone
  where s.session_id = v_session.id
    and s.withdrawn_at is null
    and s.status = 'confirmed';

  select coalesce(
    jsonb_agg(
      (
        jsonb_build_object('name', p.name, 'skill_level', p.skill_level)
        || case when v_is_clinic_admin then jsonb_build_object('phone', p.phone) else '{}'::jsonb end
      )
      order by s.created_at asc
    ),
    '[]'::jsonb
  )
  into v_spectators
  from public.clinic_signups s
  join public.players p on p.phone = s.player_phone
  where s.session_id = v_session.id
    and s.withdrawn_at is null
    and s.status = 'spectator';

  if v_results_visible then
    select count(*) into v_pending_main_count
    from public.clinic_signups
    where session_id = v_session.id
      and withdrawn_at is null
      and lottery_pool = 'main'
      and status = 'lottery_pending';

    select coalesce(
      jsonb_agg(
        (
          jsonb_build_object('name', p.name, 'skill_level', p.skill_level)
          || case when v_is_clinic_admin then jsonb_build_object('phone', p.phone) else '{}'::jsonb end
        )
        order by p.name asc
      ),
      '[]'::jsonb
    )
    into v_selected_main
    from public.clinic_signups s
    join public.players p on p.phone = s.player_phone
    where s.session_id = v_session.id
      and s.withdrawn_at is null
      and s.lottery_pool = 'main'
      and s.status = 'selected';

    select coalesce(
      jsonb_agg(
        (
          jsonb_build_object('name', p.name, 'waitlist_order', s.waitlist_order)
          || case when v_is_clinic_admin then jsonb_build_object('phone', p.phone) else '{}'::jsonb end
        )
        order by s.waitlist_order asc nulls last, p.name asc
      ),
      '[]'::jsonb
    )
    into v_waitlisted_main
    from public.clinic_signups s
    join public.players p on p.phone = s.player_phone
    where s.session_id = v_session.id
      and s.withdrawn_at is null
      and s.lottery_pool = 'main'
      and s.status = 'waitlisted';

    select count(*) into v_pending_intermediate_count
    from public.clinic_signups
    where session_id = v_session.id
      and withdrawn_at is null
      and lottery_pool = 'intermediate'
      and status = 'lottery_pending';

    select coalesce(
      jsonb_agg(
        (
          jsonb_build_object('name', p.name, 'skill_level', p.skill_level)
          || case when v_is_clinic_admin then jsonb_build_object('phone', p.phone) else '{}'::jsonb end
        )
        order by p.name asc
      ),
      '[]'::jsonb
    )
    into v_selected_intermediate
    from public.clinic_signups s
    join public.players p on p.phone = s.player_phone
    where s.session_id = v_session.id
      and s.withdrawn_at is null
      and s.lottery_pool = 'intermediate'
      and s.status = 'selected';

    select coalesce(
      jsonb_agg(
        (
          jsonb_build_object('name', p.name, 'waitlist_order', s.waitlist_order)
          || case when v_is_clinic_admin then jsonb_build_object('phone', p.phone) else '{}'::jsonb end
        )
        order by s.waitlist_order asc nulls last, p.name asc
      ),
      '[]'::jsonb
    )
    into v_waitlisted_intermediate
    from public.clinic_signups s
    join public.players p on p.phone = s.player_phone
    where s.session_id = v_session.id
      and s.withdrawn_at is null
      and s.lottery_pool = 'intermediate'
      and s.status = 'waitlisted';
  else
    select count(*) into v_pending_main_count
    from public.clinic_signups
    where session_id = v_session.id
      and withdrawn_at is null
      and lottery_pool = 'main'
      and status in ('lottery_pending', 'selected', 'waitlisted');

    select count(*) into v_pending_intermediate_count
    from public.clinic_signups
    where session_id = v_session.id
      and withdrawn_at is null
      and lottery_pool = 'intermediate'
      and status in ('lottery_pending', 'selected', 'waitlisted');
  end if;

  if v_auth_phone is not null then
    select s.id, s.group_id, s.status, s.lottery_pool, s.waitlist_order, p.name,
           coalesce(cp.late_withdrawal_warnings, 0) as late_withdrawal_warnings
    into v_my_row
    from public.clinic_signups s
    join public.players p on p.phone = s.player_phone
    left join public.clinic_player_profiles cp on cp.player_phone = p.phone
    where s.session_id = v_session.id
      and s.player_phone = v_auth_phone
      and s.withdrawn_at is null
    limit 1;

    if v_my_row.id is not null then
      if v_my_row.group_id is not null then
        select coalesce(
          jsonb_agg(
            jsonb_build_object(
              'name', p.name,
              'phone', p.phone,
              'is_me', p.phone = v_auth_phone,
              'late_withdrawal_warnings', coalesce(cp.late_withdrawal_warnings, 0)
            )
            order by (p.phone = v_auth_phone) desc, p.name asc
          ),
          '[]'::jsonb
        )
        into v_my_group_members
        from public.clinic_signups s
        join public.players p on p.phone = s.player_phone
        left join public.clinic_player_profiles cp on cp.player_phone = p.phone
        where s.session_id = v_session.id
          and s.group_id = v_my_row.group_id
          and s.withdrawn_at is null;
      end if;

      if not v_results_visible and v_my_row.status in ('selected', 'waitlisted') then
        v_my_status := 'lottery_pending';
        v_my_waitlist_order := null;
      else
        v_my_status := v_my_row.status;
        v_my_waitlist_order := v_my_row.waitlist_order;
      end if;

      v_my_signup := jsonb_build_object(
        'id', v_my_row.id,
        'group_id', v_my_row.group_id,
        'status', v_my_status,
        'lottery_pool', v_my_row.lottery_pool,
        'waitlist_order', v_my_waitlist_order,
        'name', v_my_row.name,
        'late_withdrawal_warnings', v_my_row.late_withdrawal_warnings,
        'group_members', v_my_group_members
      );
    end if;
  end if;

  return jsonb_build_object(
    'session', (
      jsonb_build_object(
        'id', v_session.id,
        'title', v_session.title,
        'level', v_session.level,
        'session_date', v_session.session_date,
        'event_time', v_session.event_time,
        'location', v_session.location,
        'is_open', v_effective_open,
        'raw_is_open', v_session.is_open,
        'is_lottery', coalesce(v_session.is_lottery, false),
        'slot_cap', coalesce(v_session.slot_cap, 24),
        'extras_active', coalesce(v_session.extras_active, false),
        'intermediate_slot_cap', v_session.intermediate_slot_cap,
        'signup_opens_at', v_session.signup_opens_at,
        'signup_closes_at', v_session.signup_closes_at,
        'lottery_drawn_at', v_session.lottery_drawn_at,
        'lottery_results_visible', coalesce(v_session.lottery_results_visible, false),
        'host_name', v_session.host_name,
        'schedule', v_session.schedule
      )
      || case when v_is_clinic_admin then jsonb_build_object('host_phone', v_session.host_phone) else '{}'::jsonb end
    ),
    'confirmed_players', v_confirmed,
    'selected_main_players', v_selected_main,
    'waitlisted_main_players', v_waitlisted_main,
    'pending_main_count', v_pending_main_count,
    'selected_intermediate_players', v_selected_intermediate,
    'waitlisted_intermediate_players', v_waitlisted_intermediate,
    'spectator_players', v_spectators,
    'pending_intermediate_count', v_pending_intermediate_count,
    'my_signup', v_my_signup,
    'my_clinic_warnings', v_my_clinic_warnings,
    'my_clinic_blacklisted_until', v_my_clinic_blacklisted_until,
    'is_host', (v_auth_phone is not null and v_session.host_phone is not null and v_session.host_phone = v_auth_phone)
  );
end;
$function$;
