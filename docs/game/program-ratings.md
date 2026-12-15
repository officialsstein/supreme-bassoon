# Program ratings (0-99)

Every school has 24 ratings. All of them are **game-balance estimates** (see
data-verification.md), built by `tools/build-schools.mjs` from documented results. They are never
derived from demographics, neighbourhoods or individual students.

## How they are built (formulas)
- **Strength** `S` (0-1) = weighted mean of the school's MaxPreps Illinois rating percentile
  `p = 1 - (rank - 1)/(teams - 1)`: 2025-26 weight 0.5, 2024-25 weight 0.35, 2026-27 (in progress)
  weight 0.15. A season with no MaxPreps listing counts as `p = 0.05`; 2026-27 is skipped if
  missing. A school with no listing in any season keeps its hand-set seed tier.
- **Base** `B = 50 + 36 S` (the same 50-86 band the old hand tiers used, so match tuning holds).
  Every rating starts at `B` plus stable jitter of +/-4.
- **Tier** (for display): S > 0.95 is 5, > 0.82 is 4, > 0.55 is 3, > 0.30 is 2, else 1.
- **Tradition** `= 46 + min(22, 1.1 x sectional titles) + min(14, 2.4 x state trophies) + 2.5 x
  state titles + 40 x (all-time state-series win% - 0.5)` (+/-2).
- **History** `= 44 + min(30, 6 x state titles) + 2.5 x trophies + 1.2 x super-sectional titles +
  0.5 x sectional titles` (+/-2).
- **Momentum** `T = p(2025-26) - p(2024-25)`: coaching +10T, development +8T, culture +6T,
  roster `B + 6T`. Stability `= 82 - 55 |T|`.
- **Schedule difficulty** `= 55 + 1.6 x` MaxPreps strength of schedule (mean of the two full
  seasons).
- Facilities, weight room, academics, community, student section and so on keep their previous
  rules (venue type, capacity, neutral academic band). Constants live at the top of
  `tools/build-schools.mjs` (`STRENGTH`, `TRADITION`, `HISTORY`).

Each school also carries its documented records, ranks, IHSA history and source URLs
(`record`, `ihsa`, `sources` in `data/school_database.json`), shown in the Team Database and read
by the pregame show.

## What each rating does

Each rating changes something in play:

| Rating | Effect in game |
|---|---|
| overall | Preseason Elo; drifts with results |
| roster | Talent of generated rosters |
| offense / defense | Quick-sim shot quality for and against |
| coaching | Team strength in simulated games |
| development | Offseason growth of players |
| tradition / history | Preseason rating (tradition), freshman quality (both); grow with winning and titles |
| facilities | Offseason skill growth; can rise from booster support |
| weight_room / training | Strength and athletic growth, weight gain |
| academic_support / academic_environment | GPA drift, and so eligibility risk |
| community / student_section | Home attendance and crowd energy |
| home_court | Home-court advantage in the sim |
| boosters | Chance of facility and weight-room upgrades |
| stability | Coaching carousel: the chance a coach leaves |
| media / recruiting_exposure | News coverage; college interest in your seniors |
| youth | Quality of incoming freshmen |
| schedule_difficulty | Strength of non-conference opponents |
| culture | Growth in IQ and consistency |
| rivalry_intensity | Crowd fill and theme in rivalry games |

The table is also shown in game, in the Dynasty **Program** tab (`RATING_EFFECT` in
`src/ui/season_ui.ts`).
