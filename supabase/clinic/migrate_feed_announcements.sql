-- 1. Announcements table (Clinic & Open Gym separated by category)
CREATE TABLE IF NOT EXISTS public.feed_announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category text NOT NULL CHECK (category IN ('clinic', 'opengym')),
  title text NOT NULL,
  body text NOT NULL,
  audience text NOT NULL DEFAULT 'all' CHECK (
    audience IN ('all', 'beginner', 'intermediate', 'current_session', 'current_session_confirmed')
  ),
  session_id uuid NULL,
  session_label text NULL,
  is_pinned boolean NOT NULL DEFAULT false,
  author_name text NULL,
  author_email text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_feed_announcements_cat_created
  ON public.feed_announcements (category, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_feed_announcements_session
  ON public.feed_announcements (session_id)
  WHERE session_id IS NOT NULL;

ALTER TABLE public.feed_announcements ENABLE ROW LEVEL SECURITY;

-- Clinic admins can manage ONLY clinic announcements
DROP POLICY IF EXISTS clinic_admins_manage_clinic_announcements ON public.feed_announcements;
CREATE POLICY clinic_admins_manage_clinic_announcements
  ON public.feed_announcements
  FOR ALL
  TO authenticated
  USING (category = 'clinic' AND public.is_clinic_admin())
  WITH CHECK (category = 'clinic' AND public.is_clinic_admin());

-- Open Gym admins can manage ONLY opengym announcements
DROP POLICY IF EXISTS opengym_admins_manage_opengym_announcements ON public.feed_announcements;
CREATE POLICY opengym_admins_manage_opengym_announcements
  ON public.feed_announcements
  FOR ALL
  TO authenticated
  USING (category = 'opengym' AND public.is_opengym_admin())
  WITH CHECK (category = 'opengym' AND public.is_opengym_admin());

-- 2. Per-player feed read state
CREATE TABLE IF NOT EXISTS public.player_feed_reads (
  player_phone text PRIMARY KEY REFERENCES public.players(phone) ON DELETE CASCADE,
  last_read_at timestamptz NOT NULL DEFAULT '-infinity'::timestamptz,
  read_item_keys text[] NOT NULL DEFAULT '{}'::text[],
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.player_feed_reads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS players_read_own_feed_state ON public.player_feed_reads;
CREATE POLICY players_read_own_feed_state
  ON public.player_feed_reads
  FOR SELECT
  TO authenticated
  USING (player_phone = public.get_authenticated_player_phone());

-- 3. Unified Feed RPC (evaluates all applicable previous announcements dynamically, including for new users)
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
    -- A. Broadcast announcements applicable to this user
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

    -- B. Personal coach profile notes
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

    -- C. Organizer replies to player's clinic feedback submissions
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

    -- D. Promotion / feedback request outcomes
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

    -- E. Personal / targeted push notifications from notification_dispatch_log
    SELECT
      ('notif:' || nl.id::text) AS item_key,
      'notification'::text AS item_type,
      CASE
        WHEN nl.event_type LIKE 'opengym%' THEN 'opengym'
        ELSE 'clinic'
      END AS category,
      nl.title AS title,
      coalesce(nl.body, '') AS body,
      'personal'::text AS audience,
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

-- 4. Lightweight unread count RPC for nav badge
CREATE OR REPLACE FUNCTION public.get_my_feed_unread_count()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_phone text;
  v_res jsonb;
BEGIN
  v_phone := public.get_authenticated_player_phone();
  IF v_phone IS NULL THEN
    RETURN 0;
  END IF;
  v_res := public.get_my_feed();
  RETURN coalesce((v_res->>'unread_count')::integer, 0);
END;
$function$;

-- 5. Mark feed read RPC (either all items up to now, or specific item_keys)
CREATE OR REPLACE FUNCTION public.mark_feed_read(p_item_keys text[] DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_phone text;
BEGIN
  v_phone := public.get_authenticated_player_phone();
  IF v_phone IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Not signed in.');
  END IF;

  IF p_item_keys IS NULL THEN
    INSERT INTO public.player_feed_reads (player_phone, last_read_at, read_item_keys, updated_at)
    VALUES (v_phone, now(), '{}'::text[], now())
    ON CONFLICT (player_phone)
    DO UPDATE SET
      last_read_at = now(),
      read_item_keys = '{}'::text[],
      updated_at = now();
  ELSE
    INSERT INTO public.player_feed_reads (player_phone, last_read_at, read_item_keys, updated_at)
    VALUES (v_phone, '-infinity'::timestamptz, p_item_keys, now())
    ON CONFLICT (player_phone)
    DO UPDATE SET
      read_item_keys = (
        SELECT array_agg(DISTINCT k)
        FROM unnest(coalesce(public.player_feed_reads.read_item_keys, '{}'::text[]) || p_item_keys) AS k
      ),
      updated_at = now();
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$function$;
