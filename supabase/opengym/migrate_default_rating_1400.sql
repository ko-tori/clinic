-- Change default starting Open Gym Elo rating for new players to 1400.00
-- Does not alter existing player ratings.

alter table public.opengym_player_profiles
  alter column rating set default 1400.00;
