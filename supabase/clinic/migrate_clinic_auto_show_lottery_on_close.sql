-- ============================================================================
-- Auto-Draw & Auto-Show Clinic Lottery Results on Sign-Up Close
--
-- Updates public.auto_draw_clinic_lottery(uuid) so that when a clinic
-- session reaches signup_closes_at, the lottery is automatically drawn,
-- lottery_results_visible is set to true immediately, and the deduplicated
-- beginner_clinic_lottery_results push/feed notification is dispatched.
-- ============================================================================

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

notify pgrst, 'reload schema';
