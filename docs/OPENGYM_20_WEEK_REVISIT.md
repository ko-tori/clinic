# Open Gym — 20-Week Data Revisit Checklist

This document tracks rating, balancing, and audit parameters to re-evaluate once ~20 weeks of Open Gym match history have been recorded under manually selected teams.

---

## 1. Elo Rating Model Calibration
- **Favorite Win Rate vs. Expected Probability**: Compare actual favorite win rate across rating spread buckets (`< 15`, `15–40`, `40+` pts) in **Admin → Logs → Match History → Balance & Insights** against the theoretical Elo curve (`1 / (1 + 10^(-spread/400))`).
- **K-Factor (`K = 24`) & Margin Multiplier**: Check whether ratings are converging smoothly or oscillating too much week-to-week. Consider a higher provisional K-factor (e.g., `K = 36`) for players with `< 10` matches and lower (`K = 20`) for established players (`20+` matches).
- **Initial Tier Spacing (`1400` / `1500` / `1600`)**: Check whether the average ratings of Beginner (`1400`), Exempt Beginner (`1500`), and Intermediate (`1600`) players have drifted toward each other or spread further apart, and set the default starting rating for *new* players accordingly (currently `DEFAULT_RATING = 1400` in `src/lib/opengymAlgorithms.js`).
- **Rating Inflation / Drift**: Verify whether the pool average stays near its starting mean or drifts if high/low rated players churn.
- **Inactivity / Rating Uncertainty**: Decide whether players returning after a long break (e.g., 8+ weeks absent) should temporarily get a slightly higher K-factor to re-calibrate faster.

## 2. Transitioning from Manual Teams to Autobalance
- **Manual Baseline Comparison**: Use the **Manual vs. Autobalanced Teams** card in Match History to benchmark 20 weeks of manual teams (avg point margin, close-game % ≤ 3 pts, avg spread, favorite win %).
- **A/B Pilot**: Run 2–4 weeks of **Autobalance by Rating** (tagged `team_assignment_mode = 'autobalanced'`) and compare directly against the 20-week manual baseline.
- **Position-Aware Autobalance**: Evaluate whether `autoBalanceTeams()` should incorporate players' ranked `preferred_positions` (e.g., ensuring ≥ 1 Setter per team and avoiding 3+ of the same primary position) in addition to rating spread.

## 3. Sign-Up Group Preservation & Synergy Inflation
- **Measure Empirical Group Advantage**: Check whether teams containing intact sign-up groups (duos/trios) outperform their raw Elo expectation compared to solo-filled teams.
- **Tune Synergy Bonus (`GROUP_SYNERGY_BASE_BONUS`)**: Currently set in `src/lib/opengymAlgorithms.js` to:
  - Duo (2): `+20` pts/player base (skill-scaled above 1400)
  - Trio (3): `+30` pts/player base (skill-scaled above 1400)
  - Adjust these values (or switch to a flat bonus) based on actual win-rate lift observed in the data.
- **Group Preservation Default**: Decide whether **Keep Groups** should remain off by default or become an optional per-session setting saved in `opengym_sessions`.

## 4. Manual Team Audit Mode Tuning
- **Rating Imbalance Threshold**: Currently `RATING_IMBALANCE_NOTICE_THRESHOLD = 35` pts (`Notice`). Adjust based on what spread actually produces lopsided games (e.g., margin ≥ 7 pts).
- **Uncalibrated Player Cutoff**: Currently `<= 2` matches (`Notice` when ≥ 3 clustered on one team and ≥ 2 more than the lowest team). Consider raising the cutoff to `<= 5` matches once most regular players have 15+ matches.
- **Repeat Teammate Windows**: Review whether `2× in a row` (Notice), `3× in a row` (Warning), `>= 4 of last 6 shared sessions` (Notice), and `Repeat Trio from prior session` (Warning) feel too noisy or too lenient.
- **Anchor Stacking & Variance**: Check whether teams with a huge internal rating gap (e.g., 1650 + 1300) play noticeably differently from evenly distributed teams of the same average, and decide whether to add a **Rating Variance** notice.
- **Missing Setter / Position Coverage**: Once enough players have filled out their ranked positions in their profile, consider adding a **Missing Setter (`Warning`)** check (0 players with Setter as 1st or 2nd choice).

## 5. Ranked Position Preferences & Mobile UX
- **Profile Completion Rate**: Check what percentage of active Open Gym players have set 1st and 2nd choice positions in `public.players.preferred_positions`.
- **Prompting / Onboarding**: If adoption is low, add a gentle one-time reminder banner on the Open Gym sign-up page prompting players to set their ranked positions in their Profile.
- **Mobile Team Builder Controls Card**: Currently the **Team Arrangement & Autobalance** card auto-collapses on mobile (`< 768px`) to keep the roster front-and-center during manual team setup. Revisit whether to keep it collapsed by default or expand it once Autobalance / Keep Groups is used regularly.
