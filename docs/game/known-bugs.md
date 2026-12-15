# Known bugs and limits

Found by running the unit and integration tests and by playing builds headless at 1280x720
(screenshots are in `production/qa/evidence/`). Severity: S2 noticeable, S3 minor, S4 cosmetic.

| # | Sev | Area | What happens | Notes / workaround |
|---|---|---|---|---|
| 1 | S2 | Match pace | CPU-vs-CPU games run about 75-85 possessions per team in 32 minutes. Real Illinois varsity games are closer to 55-65. Scores run about 15-20% high | Tune `movement`, the AI patience values and `data/match_tuning.json`. Quick-sim results are calibrated to realistic scores |
| 2 | S2 | Turnovers | A much weaker team (tier 3 vs tier 5) commits 20-30 turnovers, mostly under pressure | Sliders → turnovers |
| 3 | S2 | Rebounding | Some rebounds bounce out of bounds more often than in real games | Physics restitution in `match_tuning.json` |
| 4 | S3 | Officials | The three officials are positioned by simple rules and can bunch on one side or stand in the near-side camera's view. They do not make the calls; the rules engine does | Presentation only |
| 5 | S3 | Animation | Procedural limbs can clip through bodies during screens, box-outs and crowded rebounds. Hands do not grip the ball exactly | No IK yet |
| 6 | S3 | Camera | In small gyms the broadcast and 2K cameras are clamped inside the walls, so they look alike there | Try Courtside or Baseline |
| 7 | S3 | State bracket | Seeding is statewide by rating, with byes to a power of two. The real IHSA sends schools to geographic regional and sectional sites | Documented simplification |
| 8 | S3 | Data | Most colors, conferences, classes and capacities are estimates (see data-verification.md). Conference and class assignments may not match 2026-27 | Edit `tools/data/schools-seed.txt` |
| 9 | S3 | Audio | Spoken PA and commentary depend on the operating system's speech voices, and some browsers have none. Lines are skipped when speech is busy | Settings → Audio |
| 10 | S4 | Your player | When you control a team and do not move, your selected defender stands still. There is no auto-defense assist | Switch players (Q) |
| 11 | S4 | Timeouts | NFHS timeout counts follow older NFHS text (3 x 60 s + 2 x 30 s). They have not been confirmed against the current rule book | `data/match_rules.json` |
| 12 | S4 | Audio | Browsers block audio until the first click or key press, so the title screen is silent until then | Browser policy |
| 13 | S4 | Performance | Not measured on target Windows hardware. Headless software-GPU runs only confirm that the game runs without errors | Use the debug overlay to check FPS |
