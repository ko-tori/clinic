-- 1. Back-populate title/body/session metadata on historical notification_dispatch_log rows
UPDATE public.notification_dispatch_log nl
SET
  session_id = cs.id,
  session_title = cs.title,
  session_date = cs.session_date::text,
  title = CASE nl.event_type
    WHEN 'beginner_clinic_signup' THEN cs.title || ' Sign-Ups Open'
    WHEN 'intermediate_clinic_signup' THEN cs.title || ' Sign-Ups Open'
    WHEN 'beginner_clinic_lottery_results' THEN cs.title || ' Lottery Results Posted'
    ELSE coalesce(nl.title, cs.title)
  END,
  body = CASE nl.event_type
    WHEN 'beginner_clinic_signup' THEN 'Sign-ups are open for ' || cs.title || ' (' || to_char(cs.session_date, 'Mon FMDD') || ').'
    WHEN 'intermediate_clinic_signup' THEN 'Sign-ups are open for ' || cs.title || ' (' || to_char(cs.session_date, 'Mon FMDD') || ').'
    WHEN 'beginner_clinic_lottery_results' THEN 'Lottery results are posted for ' || cs.title || ' (' || to_char(cs.session_date, 'Mon FMDD') || ').'
    ELSE nl.body
  END
FROM public.clinic_sessions cs
WHERE nl.title IS NULL
  AND nl.event_type IN ('beginner_clinic_signup', 'intermediate_clinic_signup', 'beginner_clinic_lottery_results')
  AND split_part(nl.event_key, ':', 2) = cs.id::text;

-- Fix any previously backfilled clinic lottery rows that used "Intermediate lottery results..."
UPDATE public.notification_dispatch_log
SET body = regexp_replace(body, '^Intermediate lottery results are posted for ', 'Lottery results are posted for ')
WHERE event_type = 'beginner_clinic_lottery_results'
  AND body LIKE 'Intermediate lottery results are posted for %';

UPDATE public.notification_dispatch_log nl
SET
  session_id = os.id,
  session_title = os.title,
  session_date = os.session_date::text,
  title = CASE nl.event_type
    WHEN 'opengym_signup' THEN os.title || ' Sign-Ups Open'
    WHEN 'opengym_lottery_results' THEN os.title || ' Lottery Results Posted'
    ELSE coalesce(nl.title, os.title)
  END,
  body = CASE nl.event_type
    WHEN 'opengym_signup' THEN 'Sign-ups are open for ' || os.title || ' (' || to_char(os.session_date, 'Mon FMDD') || ').'
    WHEN 'opengym_lottery_results' THEN 'Lottery results are posted for ' || os.title || ' (' || to_char(os.session_date, 'Mon FMDD') || ').'
    ELSE nl.body
  END
FROM public.opengym_sessions os
WHERE nl.title IS NULL
  AND nl.event_type IN ('opengym_signup', 'opengym_lottery_results')
  AND split_part(nl.event_key, ':', 2) = os.id::text;

-- 2. Update get_my_feed() so session-open & lottery-results notifications appear for all eligible users
--    (not only those with browser Web Push subscriptions) and show personalized lottery outcomes when applicable.
CREATE OR REPLACE FUNCTION public.get_my_feed()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_phone text;
  v_skill text := 'Beginner';
  v_last_read_at timestamptz := '-infinity'::timestamptz;
  v_read_keys text[] := '{}'::text[];
  v_items jsonb := '[]'::jsonb;
  v_unread integer := 0;
BEGIN
  v_phone := public.get_authenticated_player_phone();

  IF v_phone IS NOT NULL THEN
    SELECT coalesce(p.skill_level, 'Beginner')
    INTO v_skill
    FROM public.players p
    WHERE p.phone = v_phone;

    SELECT r.last_read_at, coalesce(r.read_item_keys, '{}'::text[])
    INTO v_last_read_at, v_read_keys
    FROM public.player_feed_reads r
    WHERE r.player_phone = v_phone;

    IF v_last_read_at IS NULL THEN
      v_last_read_at := '-infinity'::timestamptz;
    END IF;
    IF v_read_keys IS NULL THEN
      v_read_keys := '{}'::text[];
    END IF;
  END IF;

  WITH feed_rows AS (
    SELECT
      ('ann:' || a.id::text) AS item_key,
      'announcement'::text AS item_type,
      a.category AS category,
      a.title AS title,
      a.body AS body,
      a.audience AS audience,
      a.session_id AS session_id,
      a.session_label AS session_label,
      a.is_pinned AS is_pinned,
      a.author_name AS author_name,
      a.created_at AS created_at,
      jsonb_build_object(
        'announcement_id', a.id,
        'audience', a.audience,
        'session_label', a.session_label
      ) AS meta
    FROM public.feed_announcements a
    WHERE
      a.audience = 'all'
      OR (v_phone IS NOT NULL AND a.audience = 'beginner' AND v_skill = 'Beginner')
      OR (v_phone IS NOT NULL AND a.audience = 'intermediate' AND v_skill = 'Intermediate')
      OR (
        v_phone IS NOT NULL
        AND a.category = 'clinic'
        AND a.session_id IS NOT NULL
        AND a.audience = 'current_session'
        AND (
          EXISTS (
            SELECT 1 FROM public.clinic_signups cs
            WHERE cs.session_id = a.session_id
              AND cs.player_phone = v_phone
              AND cs.withdrawn_at IS NULL
          )
          OR EXISTS (
            SELECT 1 FROM public.clinic_sessions sess
            WHERE sess.id = a.session_id
              AND sess.host_phone = v_phone
          )
        )
      )
      OR (
        v_phone IS NOT NULL
        AND a.category = 'clinic'
        AND a.session_id IS NOT NULL
        AND a.audience = 'current_session_confirmed'
        AND (
          EXISTS (
            SELECT 1 FROM public.clinic_signups cs
            WHERE cs.session_id = a.session_id
              AND cs.player_phone = v_phone
              AND cs.withdrawn_at IS NULL
              AND cs.status IN ('confirmed', 'selected', 'helper')
          )
          OR EXISTS (
            SELECT 1 FROM public.clinic_sessions sess
            WHERE sess.id = a.session_id
              AND sess.host_phone = v_phone
          )
        )
      )
      OR (
        v_phone IS NOT NULL
        AND a.category = 'opengym'
        AND a.session_id IS NOT NULL
        AND a.audience = 'current_session'
        AND EXISTS (
          SELECT 1 FROM public.opengym_signups os
          WHERE os.session_id = a.session_id
            AND os.player_phone = v_phone
            AND os.withdrawn_at IS NULL
        )
      )
      OR (
        v_phone IS NOT NULL
        AND a.category = 'opengym'
        AND a.session_id IS NOT NULL
        AND a.audience = 'current_session_confirmed'
        AND EXISTS (
          SELECT 1 FROM public.opengym_signups os
          WHERE os.session_id = a.session_id
            AND os.player_phone = v_phone
            AND os.withdrawn_at IS NULL
            AND os.status IN ('confirmed', 'selected')
        )
      )

    UNION ALL

    SELECT
      ('note:' || n.id::text) AS item_key,
      'coach_note'::text AS item_type,
      'clinic'::text AS category,
      'Coach Feedback Note'::text AS title,
      n.note AS body,
      'personal'::text AS audience,
      NULL::uuid AS session_id,
      NULL::text AS session_label,
      false AS is_pinned,
      coalesce(n.author_name, 'Coach') AS author_name,
      n.created_at AS created_at,
      jsonb_build_object('note_id', n.id) AS meta
    FROM public.player_profile_notes n
    WHERE v_phone IS NOT NULL AND n.player_phone = v_phone

    UNION ALL

    SELECT
      ('reply:' || f.id::text) AS item_key,
      'feedback_reply'::text AS item_type,
      'clinic'::text AS category,
      'Organizer Replied to Your Feedback'::text AS title,
      f.admin_reply AS body,
      'personal'::text AS audience,
      NULL::uuid AS session_id,
      NULL::text AS session_label,
      false AS is_pinned,
      coalesce(f.replied_by_name, 'Organizer') AS author_name,
      coalesce(f.replied_at, f.created_at) AS created_at,
      jsonb_build_object(
        'feedback_id', f.id,
        'original_message', f.message,
        'feedback_category', f.category
      ) AS meta
    FROM public.clinic_feedback f
    WHERE v_phone IS NOT NULL
      AND f.player_phone = v_phone
      AND f.is_anonymous = false
      AND f.admin_reply IS NOT NULL
      AND length(trim(f.admin_reply)) > 0

    UNION ALL

    SELECT
      ('promo:' || pr.id::text) AS item_key,
      'promotion_update'::text AS item_type,
      'clinic'::text AS category,
      CASE
        WHEN pr.status = 'approved' THEN 'Promoted to Intermediate!'
        ELSE 'Feedback Request Reviewed'
      END AS title,
      coalesce(
        nullif(trim(pr.admin_response), ''),
        CASE
          WHEN pr.status = 'approved' THEN 'Congratulations! You have been promoted to Intermediate for CCUC Clinic.'
          ELSE 'A coach reviewed your feedback request.'
        END
      ) AS body,
      'personal'::text AS audience,
      NULL::uuid AS session_id,
      NULL::text AS session_label,
      false AS is_pinned,
      coalesce(pr.reviewed_by_name, 'Coach') AS author_name,
      coalesce(pr.reviewed_at, pr.created_at) AS created_at,
      jsonb_build_object(
        'request_id', pr.id,
        'status', pr.status
      ) AS meta
    FROM public.clinic_promotion_requests pr
    WHERE v_phone IS NOT NULL
      AND pr.player_phone = v_phone
      AND pr.status <> 'pending'

    UNION ALL

    SELECT
      ('notif:' || nl.id::text) AS item_key,
      'notification'::text AS item_type,
      CASE
        WHEN nl.event_type LIKE 'opengym%' THEN 'opengym'
        ELSE 'clinic'
      END AS category,
      nl.title AS title,
      CASE
        WHEN nl.event_type = 'beginner_clinic_lottery_results' AND cs_me.id IS NOT NULL THEN
          CASE cs_me.status
            WHEN 'selected' THEN
              CASE
                WHEN cs_me.lottery_pool = 'intermediate' THEN 'You were selected in the Intermediate lottery for ' || coalesce(nl.session_title, 'Beginner Clinic') || '!'
                ELSE 'You were selected in the lottery for ' || coalesce(nl.session_title, 'Beginner Clinic') || '!'
              END
            WHEN 'waitlisted' THEN
              CASE
                WHEN cs_me.lottery_pool = 'intermediate' THEN 'You were placed on the Intermediate waitlist' || CASE WHEN cs_me.waitlist_order IS NOT NULL THEN ' (#' || cs_me.waitlist_order::text || ')' ELSE '' END || ' for ' || coalesce(nl.session_title, 'Beginner Clinic') || '.'
                ELSE 'You were placed on the waitlist' || CASE WHEN cs_me.waitlist_order IS NOT NULL THEN ' (#' || cs_me.waitlist_order::text || ')' ELSE '' END || ' for ' || coalesce(nl.session_title, 'Beginner Clinic') || '.'
              END
            WHEN 'helper' THEN 'You are listed as a helper for ' || coalesce(nl.session_title, 'Beginner Clinic') || '.'
            ELSE coalesce(nl.body, '')
          END
        WHEN nl.event_type = 'opengym_lottery_results' AND os_me.id IS NOT NULL THEN
          CASE os_me.status
            WHEN 'selected' THEN 'You were selected for ' || coalesce(nl.session_title, 'Open Gym') || '!'
            WHEN 'confirmed' THEN 'You are confirmed for ' || coalesce(nl.session_title, 'Open Gym') || '!'
            WHEN 'waitlisted' THEN 'You were placed on the waitlist' || CASE WHEN os_me.waitlist_order IS NOT NULL THEN ' (#' || os_me.waitlist_order::text || ')' ELSE '' END || ' for ' || coalesce(nl.session_title, 'Open Gym') || '.'
            ELSE coalesce(nl.body, '')
          END
        ELSE coalesce(nl.body, '')
      END AS body,
      CASE
        WHEN nl.event_type IN ('beginner_clinic_signup', 'opengym_signup') THEN 'all'
        WHEN nl.event_type = 'intermediate_clinic_signup' THEN 'intermediate'
        ELSE 'personal'
      END AS audience,
      nl.session_id AS session_id,
      nl.session_title AS session_label,
      false AS is_pinned,
      NULL::text AS author_name,
      nl.created_at AS created_at,
      jsonb_build_object(
        'event_type', nl.event_type,
        'session_date', nl.session_date
      ) AS meta
    FROM public.notification_dispatch_log nl
    LEFT JOIN LATERAL (
      SELECT s.id, s.status, s.waitlist_order, s.lottery_pool
      FROM public.clinic_signups s
      WHERE v_phone IS NOT NULL
        AND nl.session_id IS NOT NULL
        AND s.session_id = nl.session_id
        AND s.player_phone = v_phone
        AND s.withdrawn_at IS NULL
      LIMIT 1
    ) cs_me ON nl.event_type = 'beginner_clinic_lottery_results'
    LEFT JOIN LATERAL (
      SELECT s.id, s.status, s.waitlist_order
      FROM public.opengym_signups s
      WHERE v_phone IS NOT NULL
        AND nl.session_id IS NOT NULL
        AND s.session_id = nl.session_id
        AND s.player_phone = v_phone
        AND s.withdrawn_at IS NULL
      LIMIT 1
    ) os_me ON nl.event_type = 'opengym_lottery_results'
    WHERE v_phone IS NOT NULL
      AND nl.title IS NOT NULL
      AND length(trim(nl.title)) > 0
      AND nl.event_type <> 'feedback_results'
      AND (
        nl.player_phone = v_phone
        OR EXISTS (
          SELECT 1
          FROM jsonb_array_elements(coalesce(nl.recipients, '[]'::jsonb)) elem
          WHERE elem->>'player_phone' = v_phone
        )
        OR nl.event_type IN ('beginner_clinic_signup', 'opengym_signup')
        OR (nl.event_type = 'intermediate_clinic_signup' AND v_skill = 'Intermediate')
        OR (nl.event_type = 'beginner_clinic_lottery_results' AND cs_me.id IS NOT NULL AND cs_me.status IN ('selected', 'waitlisted', 'helper'))
        OR (nl.event_type = 'opengym_lottery_results' AND os_me.id IS NOT NULL)
      )
  ),
  annotated AS (
    SELECT
      fr.*,
      CASE
        WHEN v_phone IS NULL THEN false
        ELSE (fr.created_at > v_last_read_at AND NOT (fr.item_key = ANY(v_read_keys)))
      END AS is_unread
    FROM feed_rows fr
  )
  SELECT
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'item_key', a.item_key,
          'item_type', a.item_type,
          'category', a.category,
          'title', a.title,
          'body', a.body,
          'audience', a.audience,
          'session_id', a.session_id,
          'session_label', a.session_label,
          'is_pinned', a.is_pinned,
          'author_name', a.author_name,
          'created_at', a.created_at,
          'is_unread', a.is_unread,
          'meta', a.meta
        )
        ORDER BY a.is_pinned DESC, a.created_at DESC
      ),
      '[]'::jsonb
    ),
    coalesce(count(*) FILTER (WHERE a.is_unread), 0)::integer
  INTO v_items, v_unread
  FROM annotated a;

  RETURN jsonb_build_object(
    'ok', true,
    'signed_in', (v_phone IS NOT NULL),
    'items', v_items,
    'unread_count', v_unread,
    'last_read_at', CASE WHEN v_last_read_at = '-infinity'::timestamptz THEN NULL ELSE v_last_read_at END
  );
END;
$function$;
