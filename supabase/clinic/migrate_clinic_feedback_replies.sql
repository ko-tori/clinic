-- ============================================================================
-- Clinic Feedback Replies Migration
--
-- Adds admin reply columns to public.clinic_feedback and exposes a signed-in
-- player's own non-anonymous feedback submissions (and replies) inside
-- public.get_my_player_profile().
-- ============================================================================

alter table public.clinic_feedback
  add column if not exists admin_reply text
    check (admin_reply is null or length(admin_reply) <= 4000),
  add column if not exists replied_at timestamptz,
  add column if not exists replied_by_name text;

create or replace function public.get_my_player_profile()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_phone text;
  v_player record;
  v_profile record;
  v_og_profile record;
  v_hidden_clinic_signup record;
  v_display_extra_tickets integer := 0;
  v_display_consecutive_losses integer := 0;
  v_clinic_history jsonb := '[]'::jsonb;
  v_opengym_history jsonb := '[]'::jsonb;
  v_notes jsonb := '[]'::jsonb;
  v_feedback_submissions jsonb := '[]'::jsonb;
  v_promo jsonb := null;
  v_notif_prefs jsonb := null;
  v_has_unseen_promotion boolean := false;
  v_positions text[] := '{}'::text[];
begin
  v_phone := public.get_authenticated_player_phone();
  if v_phone is null then
    return jsonb_build_object('ok', false, 'error', 'Not authenticated.');
  end if;

  select phone, name, skill_level, preferred_position, preferred_positions,
         heard_about_clinic, self_reported_skill, onboarding_completed_at,
         updated_at, promoted_at, promotion_seen_at
  into v_player
  from public.players
  where phone = v_phone;

  if coalesce(cardinality(v_player.preferred_positions), 0) > 0 then
    v_positions := v_player.preferred_positions;
  elsif v_player.preferred_position is not null then
    v_positions := array[v_player.preferred_position];
  end if;

  v_has_unseen_promotion := (
    coalesce(v_player.skill_level, 'Beginner') = 'Intermediate'
    and v_player.promoted_at is not null
    and (v_player.promotion_seen_at is null or v_player.promotion_seen_at < v_player.promoted_at)
  );

  select extra_tickets, consecutive_losses
  into v_profile
  from public.clinic_player_profiles
  where player_phone = v_phone;

  select late_withdrawal_warnings, blacklisted_until
  into v_og_profile
  from public.opengym_player_profiles
  where player_phone = v_phone;

  v_display_extra_tickets := coalesce(v_profile.extra_tickets, 0);
  v_display_consecutive_losses := coalesce(v_profile.consecutive_losses, 0);

  select s.status, s.previous_extra_tickets
  into v_hidden_clinic_signup
  from public.clinic_signups s
  join public.clinic_sessions cs on cs.id = s.session_id
  where s.player_phone = v_phone
    and s.withdrawn_at is null
    and s.status in ('selected', 'waitlisted')
    and cs.lottery_drawn_at is not null
    and not coalesce(cs.lottery_results_visible, false)
  order by cs.session_date desc, s.created_at desc
  limit 1;

  if found then
    if v_hidden_clinic_signup.previous_extra_tickets is not null then
      v_display_extra_tickets := v_hidden_clinic_signup.previous_extra_tickets;
    end if;
    if v_hidden_clinic_signup.status = 'waitlisted' then
      v_display_consecutive_losses := greatest(0, v_display_consecutive_losses - 1);
    end if;
  end if;

  with combined_clinic as (
    select
      s.id::text as id,
      'clinic'::text as type,
      cs.title,
      cs.level,
      cs.session_date,
      cs.event_time,
      cs.location,
      case
        when cs.lottery_drawn_at is not null
             and not coalesce(cs.lottery_results_visible, false)
             and s.status in ('selected', 'waitlisted')
          then 'lottery_pending'
        else s.status
      end as status,
      case
        when cs.lottery_drawn_at is not null
             and not coalesce(cs.lottery_results_visible, false)
             and s.status in ('selected', 'waitlisted')
          then null::integer
        else s.waitlist_order
      end as waitlist_order,
      (cs.host_phone = v_phone) as is_host,
      s.created_at
    from public.clinic_signups s
    join public.clinic_sessions cs on cs.id = s.session_id
    where s.player_phone = v_phone
      and s.withdrawn_at is null
      and s.status <> 'withdrawn'

    union all

    select
      ('host-' || cs.id::text) as id,
      'clinic'::text as type,
      cs.title,
      cs.level,
      cs.session_date,
      cs.event_time,
      cs.location,
      'host'::text as status,
      null::integer as waitlist_order,
      true as is_host,
      cs.created_at
    from public.clinic_sessions cs
    where cs.host_phone = v_phone
      and not exists (
        select 1
        from public.clinic_signups s
        where s.session_id = cs.id
          and s.player_phone = v_phone
          and s.withdrawn_at is null
          and s.status <> 'withdrawn'
      )
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', id,
        'type', type,
        'title', title,
        'level', level,
        'session_date', session_date,
        'event_time', event_time,
        'location', location,
        'status', status,
        'waitlist_order', waitlist_order,
        'is_host', is_host,
        'created_at', created_at
      )
      order by session_date desc, created_at desc
    ),
    '[]'::jsonb
  )
  into v_clinic_history
  from combined_clinic;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', s.id,
        'type', 'opengym',
        'title', os.title,
        'level', null,
        'session_date', os.session_date,
        'event_time', os.event_time,
        'location', os.location,
        'status', case
          when os.lottery_drawn_at is not null
               and coalesce(os.public_visibility, 'hidden') = 'hidden'
               and s.status in ('selected', 'waitlisted')
            then 'pending'
          else s.status
        end,
        'waitlist_order', case
          when os.lottery_drawn_at is not null
               and coalesce(os.public_visibility, 'hidden') = 'hidden'
               and s.status in ('selected', 'waitlisted')
            then null::integer
          else s.waitlist_order
        end,
        'created_at', s.created_at
      )
      order by os.session_date desc, s.created_at desc
    ),
    '[]'::jsonb
  )
  into v_opengym_history
  from public.opengym_signups s
  join public.opengym_sessions os on os.id = s.session_id
  where s.player_phone = v_phone
    and s.withdrawn_at is null
    and s.status <> 'withdrawn';

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', n.id,
        'note', n.note,
        'author_name', coalesce(n.author_name, ca.name, 'Coach'),
        'created_at', n.created_at,
        'updated_at', n.updated_at
      )
      order by n.created_at desc
    ),
    '[]'::jsonb
  )
  into v_notes
  from public.player_profile_notes n
  left join public.clinic_admins ca on lower(ca.email) = lower(n.author_email)
  where n.player_phone = v_phone;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', f.id,
        'category', f.category,
        'rating', f.rating,
        'message', f.message,
        'admin_reply', f.admin_reply,
        'replied_at', f.replied_at,
        'replied_by_name', f.replied_by_name,
        'created_at', f.created_at
      )
      order by f.created_at desc
    ),
    '[]'::jsonb
  )
  into v_feedback_submissions
  from public.clinic_feedback f
  where f.player_phone = v_phone
    and not coalesce(f.is_anonymous, false);

  select jsonb_build_object(
    'id', r.id,
    'status', r.status,
    'player_note', r.player_note,
    'admin_response', r.admin_response,
    'reviewed_by_name', r.reviewed_by_name,
    'reviewed_at', r.reviewed_at,
    'created_at', r.created_at
  )
  into v_promo
  from public.clinic_promotion_requests r
  where r.player_phone = v_phone
  order by r.created_at desc
  limit 1;

  v_notif_prefs := public.resolve_player_notification_preferences(v_phone);

  return jsonb_build_object(
    'ok', true,
    'player', jsonb_build_object(
      'phone', v_phone,
      'name', coalesce(v_player.name, ''),
      'skill_level', coalesce(v_player.skill_level, 'Beginner'),
      'preferred_position', v_player.preferred_position,
      'preferred_positions', to_jsonb(v_positions),
      'heard_about_clinic', v_player.heard_about_clinic,
      'self_reported_skill', v_player.self_reported_skill,
      'onboarding_completed_at', v_player.onboarding_completed_at,
      'late_withdrawal_warnings', coalesce(v_og_profile.late_withdrawal_warnings, 0),
      'blacklisted_until', v_og_profile.blacklisted_until,
      'extra_tickets', v_display_extra_tickets,
      'consecutive_losses', v_display_consecutive_losses,
      'updated_at', v_player.updated_at,
      'promoted_at', v_player.promoted_at,
      'promotion_seen_at', v_player.promotion_seen_at,
      'has_unseen_promotion', v_has_unseen_promotion,
      'is_registered', v_player.phone is not null
    ),
    'promotion_request', v_promo,
    'notification_preferences', v_notif_prefs,
    'clinic_history', v_clinic_history,
    'opengym_history', v_opengym_history,
    'profile_notes', v_notes,
    'feedback_submissions', v_feedback_submissions
  );
end;
$$;

notify pgrst, 'reload schema';
