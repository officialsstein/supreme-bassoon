# Formulas

All constants come from `data/match_tuning.json`, `data/match_rules.json` and
`data/season_tuning.json`.

## Live match
- **Fixed step:** 1/60 s. Ball physics runs `physics.substeps` sub-steps per frame against the
  floor, backboard slab, rim torus and net. Court frame: feet; origin at center court; x runs
  along the length, z across, y up.
- **Make probability** (`src/match/shots.ts`):
  `p = base(kind, distance) * (1 + rating_weight * (rating - 62) / 37)`, then multiplied by
  `(1 - contest * contest_max)`, the moving and fatigue penalties, timing (x1.12 inside the
  window when the meter is used), hot streak, late-game pressure, slider and difficulty execution.
- **Result:** `p` chooses only the aim. A make aims at `make_offset` from rim center and a miss
  at `miss_offset`. Physics then decides, so good shots can rattle out and bad ones roll in.
- **Movement:** max run and sprint speed and acceleration are interpolated from speed and
  acceleration ratings, minus a size penalty of `(height - 74 in) * 0.12 + (weight - 190 lb) * 0.008`.
- **Fatigue:** energy drains at `drain_sprint`, `drain_run` or `drain_idle` per second and
  recovers at `recover_bench` on the bench.

## Quick sim (statewide games)
Per possession, `diff = teamRating(off) - teamRating(def)`, with home court
`home_court_rating_bonus + home_court * home_court_per_rating`.
- Turnover chance: `turnover_base - diff * turnover_per_rating_diff`.
- Three-point rate: `three_rate_base + (coach.three_point_rate - 50) * three_rate_per_coach_point + (three - 60) * 0.004`.
- Make chance: `(two|three)_make_base + diff * make_per_rating_diff + (skill - 62) * 0.0035 + (offense - opp.defense) * 0.0015`.
- Offensive rebound chance: `oreb_base + diff * oreb_per_rating_diff`.
- Possessions per game: `possessions_base + (avg pace - 50) * possessions_per_pace_point`.
- `teamRating` is the minutes-weighted overall of the top 8 players, plus `(coaching - 60) * 0.06`.

## Rankings (Elo)
`expected = 1 / (1 + 10^((elo_away - elo_home - elo_home_adv) / 400))`.
`delta = elo_k * ln(|margin| + 1) * 0.9 * (result - expected)`.
Start of season: `elo_start_base + (overall - 60) * elo_start_per_overall + (tradition - 60) * 1.5` (first season), later blended 60/40 with the
previous year's rating.

## Progression (offseason)
`growth = base_growth + (development - 60) * development_weight + max(0, potential - overall) * potential_gap_weight`.
- Physical ratings also gain `(weight_room + training - 120) * 0.02`.
- Skill ratings also gain `(facilities - 60) * 0.01`.
- IQ and consistency gain `(culture - 60) * 0.015`.
- Every rating adds noise with standard deviation `random_sd`.
- GPA drifts by `(academic_support - 65) * 0.004 + (academic_environment - 65) * 0.002`.
- Freshman quality is `youth * 0.8 + roster * 0.2 + freshman_quality_offset + (tradition - 60) * 0.05 + (history - 60) * 0.03`.

## College interest (graduating seniors)
`visibility = overall + (recruiting_exposure - 60) * exposure_weight + (media - 60) * exposure_weight / 2`.
This is compared with the D1, D2 and D3 thresholds. All interest is fictional: no real colleges.
