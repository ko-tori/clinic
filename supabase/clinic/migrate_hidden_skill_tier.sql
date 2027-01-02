-- Add hidden, admin-only skill tier column (C, C+, B, B+, BB, BB+) to public.players
-- Kept completely separate from skill_level (Beginner/Intermediate) and never exposed in player-facing RPCs.
ALTER TABLE public.players
  ADD COLUMN IF NOT EXISTS skill_tier text NULL;

ALTER TABLE public.players
  DROP CONSTRAINT IF EXISTS players_skill_tier_check;

ALTER TABLE public.players
  ADD CONSTRAINT players_skill_tier_check
  CHECK (skill_tier IS NULL OR skill_tier IN ('C', 'C+', 'B', 'B+', 'BB', 'BB+'));
