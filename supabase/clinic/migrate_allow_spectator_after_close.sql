-- Allow spectators to sign up for an active clinic session even after sign-ups close
-- (while keeping the signup_opens_at gate for everyone, and keeping closed checks for players).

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
  v_existing record;
  v_status text;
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
  elsif v_session.level = 'Beginner' and v_player.skill_level = 'Intermediate' then
    v_status := 'lottery_pending';
  else
    v_status := 'confirmed';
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
      'status', v_existing.status
    );
  end if;

  if v_existing.id is not null then
    update public.clinic_signups
    set withdrawn_at = null,
        status = v_status,
        waitlist_order = null,
        lottery_weight = null,
        group_id = null,
        is_guaranteed = false,
        created_at = now()
    where id = v_existing.id;
  else
    insert into public.clinic_signups (session_id, player_phone, status)
    values (p_session_id, v_player.phone, v_status);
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
    jsonb_build_object('status', v_status, 'skill_level', v_player.skill_level)
  );

  return jsonb_build_object(
    'ok', true,
    'already_signed_up', false,
    'name', v_player.name,
    'skill_level', v_player.skill_level,
    'status', v_status
  );
end;
$function$;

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
  v_existing record;
  v_status text;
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
  elsif v_session.level = 'Beginner' and v_player.skill_level = 'Intermediate' then
    v_status := 'lottery_pending';
  else
    v_status := 'confirmed';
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
      'status', v_existing.status
    );
  end if;

  if v_existing.id is not null then
    update public.clinic_signups
    set withdrawn_at = null,
        status = v_status,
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
      heard_about_clinic,
      self_reported_skill
    )
    values (
      p_session_id,
      v_player.phone,
      v_status,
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
    'status', v_status
  );
end;
$function$;

revoke execute on function public.submit_clinic_signup(uuid, text, text, boolean) from public, anon;
grant execute on function public.submit_clinic_signup(uuid, text, text, boolean) to authenticated;

grant execute on function public.submit_clinic_signup(uuid, text, text, boolean, text, text) to anon, authenticated;
