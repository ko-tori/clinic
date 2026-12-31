-- ============================================================================
-- Mixed Beginner + Intermediate Group Lottery for Beginner Clinic Sessions
-- Allows Beginners and Intermediates in the same 1-4 player group while
-- enforcing separate slot caps (24 Beginner / 6 Intermediate) all-or-nothing.
-- ============================================================================

-- 1. Update submit_clinic_group_signup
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
  v_auth_pool text := 'main';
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
  v_main_count integer := 0;
  v_int_count integer := 0;
  v_member_pool text;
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

    if v_session.level = 'Intermediate' and coalesce(v_existing_player.skill_level, 'Beginner') <> 'Intermediate' then
      return jsonb_build_object(
        'ok', false,
        'error', coalesce(v_existing_player.name, v_name) || ' is a Beginner player — this clinic is for Intermediate players only.'
      );
    end if;

    if v_session.level = 'Beginner' and v_existing_player is not null and v_existing_player.skill_level = 'Intermediate' then
      v_int_count := v_int_count + 1;
    else
      v_main_count := v_main_count + 1;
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

  if v_session.level = 'Beginner' then
    if v_int_count > coalesce(v_session.intermediate_slot_cap, 6) then
      return jsonb_build_object(
        'ok', false,
        'error', 'A group cannot include more Intermediate players (' || v_int_count || ') than the Intermediate cap (' || coalesce(v_session.intermediate_slot_cap, 6) || ').'
      );
    end if;
    if v_main_count > coalesce(v_session.slot_cap, 24) then
      return jsonb_build_object(
        'ok', false,
        'error', 'A group cannot include more Beginner players (' || v_main_count || ') than the Beginner cap (' || coalesce(v_session.slot_cap, 24) || ').'
      );
    end if;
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

    v_member_pool := case
      when v_session.level = 'Beginner' and v_existing_player.skill_level = 'Intermediate' then 'intermediate'
      else 'main'
    end;

    if v_existing_player.phone = v_auth_phone then
      v_auth_pool := v_member_pool;
    end if;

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
          lottery_pool = v_member_pool,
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
        v_member_pool,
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
          when v_member_count > 1 and v_main_count > 0 and v_int_count > 0
            then 'Entered mixed clinic lottery group (' || v_member_count || ' players: ' || v_main_count || ' Beg, ' || v_int_count || ' Int) for ' || v_session.title
          when v_member_count > 1
            then 'Entered clinic lottery group (' || v_member_count || ' players) for ' || v_session.title
          else 'Entered clinic lottery for ' || v_session.title
        end,
        v_auth_phone,
        coalesce(v_auth_player.name, v_auth_phone),
        v_session.id,
        v_session.title,
        jsonb_build_object(
          'group_size', v_member_count,
          'lottery_pool', v_member_pool,
          'is_mixed_group', (v_main_count > 0 and v_int_count > 0)
        )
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
    'lottery_pool', v_auth_pool,
    'is_mixed_group', (v_main_count > 0 and v_int_count > 0)
  );
end;
$function$;

revoke execute on function public.submit_clinic_group_signup(uuid, jsonb) from public, anon;
grant execute on function public.submit_clinic_group_signup(uuid, jsonb) to authenticated;

-- 2. Update auto_draw_clinic_lottery (joint all-or-nothing draw across active pools)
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
  v_main_active boolean;
  v_int_active boolean;
  v_active_pools text[] := '{}'::text[];
  v_main_cap integer;
  v_int_cap integer;
  v_already_main integer := 0;
  v_already_int integer := 0;
  v_main_spots_left integer := 0;
  v_int_spots_left integer := 0;
  v_picked_groups text[] := '{}'::text[];
  v_total_weight numeric;
  v_roll numeric;
  v_chosen_group text;
  v_chosen_main integer;
  v_chosen_int integer;
  v_main_waitlist_pos integer := 1;
  v_int_waitlist_pos integer := 1;
  v_grp record;
  v_mem record;
  v_cron_token text;
  v_event_key text;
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

  v_main_active := coalesce(v_session.is_lottery, false);
  v_int_active := (v_session.level = 'Beginner');

  if v_main_active then
    v_active_pools := array_append(v_active_pools, 'main');
  end if;
  if v_int_active then
    v_active_pools := array_append(v_active_pools, 'intermediate');
  end if;

  if coalesce(array_length(v_active_pools, 1), 0) = 0 then
    update public.clinic_sessions
    set is_open = false
    where id = p_session_id;
    return false;
  end if;

  v_pity_gain := greatest(0, coalesce(v_session.pity_tickets_gain, 1));
  v_main_cap := coalesce(v_session.slot_cap, 24);
  v_int_cap := coalesce(v_session.intermediate_slot_cap, 6);

  if v_main_active then
    select count(*)::integer
    into v_already_main
    from public.clinic_signups
    where session_id = p_session_id
      and withdrawn_at is null
      and lottery_pool = 'main'
      and status = 'selected';
    v_main_spots_left := greatest(0, v_main_cap - v_already_main);
  end if;

  if v_int_active then
    select count(*)::integer
    into v_already_int
    from public.clinic_signups
    where session_id = p_session_id
      and withdrawn_at is null
      and lottery_pool = 'intermediate'
      and status = 'selected';
    v_int_spots_left := greatest(0, v_int_cap - v_already_int);
  end if;

  -- 1. Select all guaranteed groups first (all-or-nothing across both pools)
  for v_grp in
    select
      coalesce(s.group_id::text, 'solo-' || s.id::text) as group_key,
      count(*) filter (where s.lottery_pool = 'main')::integer as main_count,
      count(*) filter (where s.lottery_pool = 'intermediate')::integer as int_count
    from public.clinic_signups s
    where s.session_id = p_session_id
      and s.withdrawn_at is null
      and s.lottery_pool = any(v_active_pools)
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
        and s.lottery_pool = any(v_active_pools)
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

    v_main_spots_left := greatest(0, v_main_spots_left - v_grp.main_count);
    v_int_spots_left := greatest(0, v_int_spots_left - v_grp.int_count);
    v_picked_groups := array_append(v_picked_groups, v_grp.group_key);
  end loop;

  -- 2. Joint weighted sampling without replacement until no remaining group fits both caps
  loop
    with candidate_groups as (
      select
        coalesce(s.group_id::text, 'solo-' || s.id::text) as group_key,
        count(*) filter (where s.lottery_pool = 'main')::integer as main_count,
        count(*) filter (where s.lottery_pool = 'intermediate')::integer as int_count,
        round(avg(1 + greatest(0, coalesce(cp.extra_tickets, 0))), 2) as group_weight
      from public.clinic_signups s
      left join public.clinic_player_profiles cp on cp.player_phone = s.player_phone
      where s.session_id = p_session_id
        and s.withdrawn_at is null
        and s.lottery_pool = any(v_active_pools)
        and s.status = 'lottery_pending'
        and not (coalesce(s.group_id::text, 'solo-' || s.id::text) = any(v_picked_groups))
      group by coalesce(s.group_id::text, 'solo-' || s.id::text)
      having count(*) filter (where s.lottery_pool = 'main') <= v_main_spots_left
         and count(*) filter (where s.lottery_pool = 'intermediate') <= v_int_spots_left
    )
    select sum(group_weight) into v_total_weight from candidate_groups;

    exit when v_total_weight is null or v_total_weight <= 0;

    v_roll := random() * v_total_weight;
    v_chosen_group := null;
    v_chosen_main := 0;
    v_chosen_int := 0;

    for v_grp in
      select
        coalesce(s.group_id::text, 'solo-' || s.id::text) as group_key,
        count(*) filter (where s.lottery_pool = 'main')::integer as main_count,
        count(*) filter (where s.lottery_pool = 'intermediate')::integer as int_count,
        round(avg(1 + greatest(0, coalesce(cp.extra_tickets, 0))), 2) as group_weight
      from public.clinic_signups s
      left join public.clinic_player_profiles cp on cp.player_phone = s.player_phone
      where s.session_id = p_session_id
        and s.withdrawn_at is null
        and s.lottery_pool = any(v_active_pools)
        and s.status = 'lottery_pending'
        and not (coalesce(s.group_id::text, 'solo-' || s.id::text) = any(v_picked_groups))
      group by coalesce(s.group_id::text, 'solo-' || s.id::text)
      having count(*) filter (where s.lottery_pool = 'main') <= v_main_spots_left
         and count(*) filter (where s.lottery_pool = 'intermediate') <= v_int_spots_left
      order by coalesce(s.group_id::text, 'solo-' || s.id::text)
    loop
      v_chosen_group := v_grp.group_key;
      v_chosen_main := v_grp.main_count;
      v_chosen_int := v_grp.int_count;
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
        and s.lottery_pool = any(v_active_pools)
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

    v_main_spots_left := v_main_spots_left - v_chosen_main;
    v_int_spots_left := v_int_spots_left - v_chosen_int;
    v_picked_groups := array_append(v_picked_groups, v_chosen_group);
  end loop;

  -- 3. Order all remaining groups into weighted waitlist (contiguous order per pool)
  loop
    with remaining_groups as (
      select
        coalesce(s.group_id::text, 'solo-' || s.id::text) as group_key,
        round(avg(1 + greatest(0, coalesce(cp.extra_tickets, 0))), 2) as group_weight
      from public.clinic_signups s
      left join public.clinic_player_profiles cp on cp.player_phone = s.player_phone
      where s.session_id = p_session_id
        and s.withdrawn_at is null
        and s.lottery_pool = any(v_active_pools)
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
        and s.lottery_pool = any(v_active_pools)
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
        s.lottery_pool,
        greatest(0, coalesce(cp.extra_tickets, 0)) as prev_extra,
        greatest(0, coalesce(cp.consecutive_losses, 0)) as prev_losses,
        (1 + greatest(0, coalesce(cp.extra_tickets, 0)))::numeric(6,2) as member_weight
      from public.clinic_signups s
      left join public.clinic_player_profiles cp on cp.player_phone = s.player_phone
      where s.session_id = p_session_id
        and s.withdrawn_at is null
        and s.lottery_pool = any(v_active_pools)
        and s.status = 'lottery_pending'
        and coalesce(s.group_id::text, 'solo-' || s.id::text) = v_chosen_group
      order by s.lottery_pool, s.id
    loop
      if v_mem.lottery_pool = 'intermediate' then
        update public.clinic_signups
        set status = 'waitlisted',
            waitlist_order = v_int_waitlist_pos,
            lottery_weight = v_mem.member_weight,
            previous_extra_tickets = v_mem.prev_extra
        where id = v_mem.signup_id;
        v_int_waitlist_pos := v_int_waitlist_pos + 1;
      else
        update public.clinic_signups
        set status = 'waitlisted',
            waitlist_order = v_main_waitlist_pos,
            lottery_weight = v_mem.member_weight,
            previous_extra_tickets = v_mem.prev_extra
        where id = v_mem.signup_id;
        v_main_waitlist_pos := v_main_waitlist_pos + 1;
      end if;

      insert into public.clinic_player_profiles (player_phone, extra_tickets, consecutive_losses, updated_at)
      values (v_mem.player_phone, v_mem.prev_extra + v_pity_gain, v_mem.prev_losses + 1, v_now)
      on conflict (player_phone) do update
        set extra_tickets = v_mem.prev_extra + v_pity_gain,
            consecutive_losses = v_mem.prev_losses + 1,
            updated_at = v_now;
    end loop;

    v_picked_groups := array_append(v_picked_groups, v_chosen_group);
  end loop;

  update public.clinic_sessions
  set lottery_drawn_at = v_now,
      lottery_results_visible = true,
      is_open = false
  where id = p_session_id;

  -- Automatically notify players once results are published (deduplicated by event_key)
  if coalesce(v_session.is_active, false) then
    begin
      select decrypted_secret
      into v_cron_token
      from vault.decrypted_secrets
      where name = 'push_cron_token'
      limit 1;

      if v_cron_token is not null then
        v_event_key := 'beginner_clinic_lottery_results:' || p_session_id::text;
        if not exists (
          select 1 from public.notification_dispatch_log where event_key = v_event_key
        ) then
          perform net.http_post(
            url := 'https://nmmvthykgstudxudurro.supabase.co/functions/v1/send-push-notification',
            headers := jsonb_build_object(
              'Content-Type', 'application/json',
              'x-cron-token', v_cron_token
            ),
            body := jsonb_build_object(
              'type', 'beginner_clinic_lottery_results',
              'sessionId', p_session_id,
              'sessionTitle', coalesce(v_session.title, ''),
              'sessionDate', coalesce(v_session.session_date::text, ''),
              'eventKey', v_event_key
            )
          );
        end if;
      end if;
    exception when others then
      -- Never fail the lottery draw if push dispatch fails
      null;
    end;
  end if;

  return true;
end;
$function$;

-- 3. Update auto_fill_clinic_waitlist (joint all-or-nothing waitlist fill across active pools)
create or replace function public.auto_fill_clinic_waitlist(
  p_session_id uuid,
  p_force boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_session record;
  v_now timestamptz := now();
  v_main_active boolean;
  v_int_active boolean;
  v_active_pools text[] := '{}'::text[];
  v_pool text;
  v_main_selected integer := 0;
  v_int_selected integer := 0;
  v_main_spots_left integer := 0;
  v_int_spots_left integer := 0;
  v_chosen_group text;
  v_chosen_main integer;
  v_chosen_int integer;
  v_mem record;
  v_promoted jsonb := '[]'::jsonb;
begin
  if coalesce(p_force, false) then
    if not (coalesce(public.is_clinic_admin(), false) or coalesce(public.is_clinic_session_host(p_session_id), false)) then
      return jsonb_build_object('ok', false, 'error', 'Not authorized.');
    end if;
  end if;

  select *
  into v_session
  from public.clinic_sessions
  where id = p_session_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'Clinic session not found.');
  end if;

  if not coalesce(p_force, false) then
    if v_session.lottery_drawn_at is null
       or v_session.waitlist_auto_filled_at is not null
       or v_session.signup_closes_at is null
       or v_now < v_session.signup_closes_at + interval '24 hours' then
      return jsonb_build_object('ok', false, 'skipped', true);
    end if;
  end if;

  v_main_active := coalesce(v_session.is_lottery, false);
  v_int_active := (v_session.level = 'Beginner');

  if v_main_active then
    v_active_pools := array_append(v_active_pools, 'main');
    select count(*)::integer
    into v_main_selected
    from public.clinic_signups
    where session_id = p_session_id
      and withdrawn_at is null
      and lottery_pool = 'main'
      and status = 'selected';
    v_main_spots_left := greatest(0, coalesce(v_session.slot_cap, 24) - v_main_selected);
  end if;

  if v_int_active then
    v_active_pools := array_append(v_active_pools, 'intermediate');
    select count(*)::integer
    into v_int_selected
    from public.clinic_signups
    where session_id = p_session_id
      and withdrawn_at is null
      and lottery_pool = 'intermediate'
      and status = 'selected';
    v_int_spots_left := greatest(0, coalesce(v_session.intermediate_slot_cap, 6) - v_int_selected);
  end if;

  if coalesce(array_length(v_active_pools, 1), 0) > 0 then
    while v_main_spots_left > 0 or v_int_spots_left > 0 loop
      select
        coalesce(s.group_id::text, 'solo-' || s.id::text) as group_key,
        count(*) filter (where s.lottery_pool = 'main')::integer as main_count,
        count(*) filter (where s.lottery_pool = 'intermediate')::integer as int_count
      into v_chosen_group, v_chosen_main, v_chosen_int
      from public.clinic_signups s
      where s.session_id = p_session_id
        and s.withdrawn_at is null
        and s.lottery_pool = any(v_active_pools)
        and s.status = 'waitlisted'
      group by coalesce(s.group_id::text, 'solo-' || s.id::text)
      having count(*) filter (where s.lottery_pool = 'main') <= v_main_spots_left
         and count(*) filter (where s.lottery_pool = 'intermediate') <= v_int_spots_left
      order by min(s.waitlist_order) asc nulls last, max(s.waitlist_order) asc nulls last, min(s.id::text) asc
      limit 1;

      exit when v_chosen_group is null;

      for v_mem in
        select
          s.id as signup_id,
          s.player_phone,
          s.lottery_pool,
          p.name
        from public.clinic_signups s
        join public.players p on p.phone = s.player_phone
        where s.session_id = p_session_id
          and s.withdrawn_at is null
          and s.lottery_pool = any(v_active_pools)
          and s.status = 'waitlisted'
          and coalesce(s.group_id::text, 'solo-' || s.id::text) = v_chosen_group
        order by s.waitlist_order asc nulls last, s.id asc
      loop
        update public.clinic_signups
        set status = 'selected',
            waitlist_order = null
        where id = v_mem.signup_id;

        insert into public.clinic_player_profiles (player_phone, extra_tickets, consecutive_losses, updated_at)
        values (v_mem.player_phone, 0, 0, v_now)
        on conflict (player_phone) do update
          set extra_tickets = 0,
              consecutive_losses = 0,
              updated_at = v_now;

        perform public.log_activity(
          'clinic',
          'waitlist_promoted',
          v_mem.player_phone,
          v_mem.name,
          'Promoted from waitlist for ' || v_session.title,
          v_mem.player_phone,
          v_mem.name,
          v_session.id,
          v_session.title,
          jsonb_build_object('lottery_pool', v_mem.lottery_pool, 'auto', not coalesce(p_force, false))
        );

        v_promoted := v_promoted || jsonb_build_array(
          jsonb_build_object('name', v_mem.name, 'pool', v_mem.lottery_pool)
        );
      end loop;

      v_main_spots_left := v_main_spots_left - v_chosen_main;
      v_int_spots_left := v_int_spots_left - v_chosen_int;
    end loop;

    -- Re-sequence remaining waitlisted players independently per pool
    foreach v_pool in array v_active_pools
    loop
      with ranked as (
        select
          id,
          row_number() over (order by waitlist_order asc nulls last, id asc)::integer as new_order
        from public.clinic_signups
        where session_id = p_session_id
          and withdrawn_at is null
          and lottery_pool = v_pool
          and status = 'waitlisted'
      )
      update public.clinic_signups s
      set waitlist_order = ranked.new_order
      from ranked
      where s.id = ranked.id;
    end loop;
  end if;

  update public.clinic_sessions
  set waitlist_auto_filled_at = v_now
  where id = p_session_id;

  return jsonb_build_object(
    'ok', true,
    'promoted_count', jsonb_array_length(v_promoted),
    'promoted', v_promoted
  );
end;
$function$;

revoke execute on function public.auto_fill_clinic_waitlist(uuid, boolean) from public, anon;
grant execute on function public.auto_fill_clinic_waitlist(uuid, boolean) to authenticated;
