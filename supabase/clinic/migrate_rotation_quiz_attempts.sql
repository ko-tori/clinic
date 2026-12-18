CREATE TABLE IF NOT EXISTS public.rotation_quiz_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  player_phone text NULL REFERENCES public.players(phone) ON DELETE CASCADE,
  anon_session_id text NULL,
  quiz_style text NOT NULL CHECK (quiz_style IN ('standard', 'hidden', 'arrange')),
  rotation_num smallint NOT NULL CHECK (rotation_num BETWEEN 1 AND 6),
  phase_id text NOT NULL,
  target_role_id text NULL,
  target_zone smallint NULL,
  is_correct boolean NOT NULL,
  distance integer NULL,
  correct_count smallint NULL,
  total_count smallint NULL,
  overlap_fault_count smallint NOT NULL DEFAULT 0,
  used_hint boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_rotation_quiz_attempts_player_created
  ON public.rotation_quiz_attempts (player_phone, created_at DESC)
  WHERE player_phone IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_rotation_quiz_attempts_anon_created
  ON public.rotation_quiz_attempts (anon_session_id, created_at DESC)
  WHERE anon_session_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_rotation_quiz_attempts_created
  ON public.rotation_quiz_attempts (created_at DESC);

ALTER TABLE public.rotation_quiz_attempts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS clinic_admins_read_quiz_attempts ON public.rotation_quiz_attempts;
CREATE POLICY clinic_admins_read_quiz_attempts
  ON public.rotation_quiz_attempts
  FOR SELECT
  TO authenticated
  USING (public.is_clinic_admin());

DROP POLICY IF EXISTS players_read_own_quiz_attempts ON public.rotation_quiz_attempts;
CREATE POLICY players_read_own_quiz_attempts
  ON public.rotation_quiz_attempts
  FOR SELECT
  TO authenticated
  USING (player_phone = public.get_authenticated_player_phone());

-- Helper to compute persisted score & streaks from attempt history
CREATE OR REPLACE FUNCTION public.get_my_rotation_quiz_stats(p_anon_session_id text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_phone text;
  v_anon text;
  v_correct integer := 0;
  v_total integer := 0;
  v_streak integer := 0;
  v_best integer := 0;
  v_cur integer := 0;
  v_rec record;
BEGIN
  v_phone := public.get_authenticated_player_phone();
  v_anon := nullif(trim(coalesce(p_anon_session_id, '')), '');

  IF v_phone IS NULL AND v_anon IS NULL THEN
    RETURN jsonb_build_object('ok', true, 'correct', 0, 'total', 0, 'streak', 0, 'best_streak', 0);
  END IF;

  FOR v_rec IN
    SELECT is_correct
    FROM public.rotation_quiz_attempts
    WHERE (v_phone IS NOT NULL AND player_phone = v_phone)
       OR (v_phone IS NULL AND player_phone IS NULL AND anon_session_id = v_anon)
    ORDER BY created_at ASC, id ASC
  LOOP
    v_total := v_total + 1;
    IF v_rec.is_correct THEN
      v_correct := v_correct + 1;
      v_cur := v_cur + 1;
      IF v_cur > v_best THEN
        v_best := v_cur;
      END IF;
    ELSE
      v_cur := 0;
    END IF;
  END LOOP;

  v_streak := v_cur;

  RETURN jsonb_build_object(
    'ok', true,
    'correct', v_correct,
    'total', v_total,
    'streak', v_streak,
    'best_streak', v_best
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_rotation_quiz_attempt(
  p_quiz_style text,
  p_rotation_num integer,
  p_phase_id text,
  p_is_correct boolean,
  p_target_role_id text DEFAULT NULL,
  p_target_zone integer DEFAULT NULL,
  p_distance integer DEFAULT NULL,
  p_correct_count integer DEFAULT NULL,
  p_total_count integer DEFAULT NULL,
  p_overlap_fault_count integer DEFAULT 0,
  p_used_hint boolean DEFAULT false,
  p_anon_session_id text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_phone text;
  v_anon text;
  v_style text;
BEGIN
  v_phone := public.get_authenticated_player_phone();
  v_anon := nullif(left(trim(coalesce(p_anon_session_id, '')), 80), '');
  v_style := lower(trim(coalesce(p_quiz_style, 'standard')));
  IF v_style NOT IN ('standard', 'hidden', 'arrange') THEN
    v_style := 'standard';
  END IF;

  INSERT INTO public.rotation_quiz_attempts (
    player_phone,
    anon_session_id,
    quiz_style,
    rotation_num,
    phase_id,
    target_role_id,
    target_zone,
    is_correct,
    distance,
    correct_count,
    total_count,
    overlap_fault_count,
    used_hint
  ) VALUES (
    v_phone,
    CASE WHEN v_phone IS NULL THEN v_anon ELSE NULL END,
    v_style,
    greatest(1, least(6, coalesce(p_rotation_num, 1))),
    coalesce(nullif(trim(p_phase_id), ''), 'serveReceive'),
    nullif(trim(coalesce(p_target_role_id, '')), ''),
    p_target_zone,
    coalesce(p_is_correct, false),
    p_distance,
    p_correct_count,
    p_total_count,
    greatest(0, coalesce(p_overlap_fault_count, 0)),
    coalesce(p_used_hint, false)
  );

  RETURN public.get_my_rotation_quiz_stats(v_anon);
END;
$function$;
