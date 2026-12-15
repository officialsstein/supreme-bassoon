# Program ratings (0-99)

Every school has 24 ratings. All of them are **game-balance estimates** (see
data-verification.md). They are never derived from demographics. Each rating changes something
in play:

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
