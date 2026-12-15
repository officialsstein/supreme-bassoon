# Features: built, partial, not built

Status words: **Built** means it works in the game and has a test or a retained screenshot.
**Partial** means it works with stated limits. **Not built** means the menu shows it disabled
with the reason, or it is absent.

## Phase 1: Glenbard West vs Lyons Township (Built)
- Playable 5-on-5 in a generated Biester Gym (Glenbard West's gym, built 1958; layout and
  capacity approximated). Start it from Play Now, or use the `?scene=match` URL parameter.
- Evidence: `production/qa/evidence/match-*.png`.

## Gameplay (Built unless noted)
| Feature | Status | Notes |
|---|---|---|
| Movement: acceleration, sprint, defensive slide, backpedal, fatigue, body collisions | Built | Ratings, height and weight drive speed and acceleration |
| Dribbling, with the ball synced to the hand; crossover, behind-the-back, between-the-legs, spin, hesitation, retreat | Built | Moves can freeze a defender (beaten timer) |
| Shooting: jumper, layup, dunk, hook, free throws, timing meter | Built | Probability picks the aim; ball physics on rim, backboard and net decides the result |
| Passing: chest, bounce, lob, overhead, interceptions | Built | One interception roll per defender per pass |
| Rebounding with box-outs | Built | |
| Blocks, steals, charges and blocking fouls, reach-ins, loose-ball fouls | Built | |
| Man, 2-3, 3-2 and 1-3-1 zones, full-court press | Built | Set them from the pause menu's Strategy screen |
| Offensive AI: spacing, pick-and-roll, cuts, transition, shot selection, shot-clock awareness | Built | |
| Coaching AI: timeouts to stop runs, scheme changes, press, subs for fatigue, fouls and blowouts | Built | |
| NFHS/IHSA rules: 8-minute quarters, 35 s shot clock, bonus at 5 team fouls per quarter (2 FTs), foul-out at 5, closely guarded 5 s, 3 s, 10 s backcourt, backcourt violation, alternating possession, 4-minute OT, 4th-quarter running clock at 30+ points | Built | Presets in `data/match_rules.json` (2026-27, 2023-24 no shot clock, historic one-and-one, quick exhibition) |
| Difficulty levels: Rookie, JV, Varsity, All-Conference, All-State, Simulation, plus sliders | Built | `data/match_tuning.json` |
| Manual substitutions, timeouts, strategy (pause menu) | Built | |
| Instant replay (last 10 s buffer, 0.5x) | Built | |

## Presentation
| Feature | Status | Notes |
|---|---|---|
| Distinct gyms by venue type: historic, fieldhouse, modern, city, Catholic, rural | Built | Walls, roof, basket mounts, stage, windows, balcony, scoreboard type, lighting and capacity-driven bleachers all differ |
| Glenbard West showcase gym (balcony, brick, wood roof beams, 2022 state title banner) | Built | Approximation, not a scan |
| Procedural player models: height, build, skin, hair, headbands, sleeves, socks, shoes | Built | Primitive-based. No real likenesses |
| Uniforms: home, away, alternate; five templates; NFHS-legal numbers | Built | Original designs, no manufacturer marks |
| Procedural animation: run, slide, dribble, shoot, layup, dunk, block, pass, catch, box-out, screen, bench, huddle | Built | Not motion capture; limbs can clip |
| Officials (three-person crew), head and assistant coaches, student managers, scorer's table, benches | Built | Officials are presentation only; they do not make the calls |
| Crowd: instanced fans by section, student-section themes, reactions to scores, blocks and runs | Built | Low-poly |
| Scorebug, shot clocks, live in-gym scoreboard, PBP ticker, lower thirds, captions | Built | |
| Cameras: Broadcast, 2K sideline, Baseline, Livestream, Courtside, Player lock, Free | Built | |
| Audio: synthesized ball, rim, net, squeaks, whistle, buzzer, crowd bed and cheers, pep-band stabs; gym-sized reverb; buses for master, SFX, crowd, band, PA and commentary | Built | No samples |
| PA announcer and commentary (lineups, scoring calls, fouls, subs, runs, finals) | Built | Uses the browser's speech synthesis. Lines are original |

## Modes
| Mode | Status | Notes |
|---|---|---|
| Play Now | Built | Any two of 145 schools; control home, away or neither; rules, difficulty, quarter length, attendance, theme, uniforms, sliders, seed |
| Spectator | Built | CPU vs CPU with every camera |
| Dynasty | Built | Schedule (conference round robin, holiday tournaments, non-conference), statewide sim, Elo rankings, standings, news and social feed, state series, offseason (graduation, progression, freshmen, coaching carousel, college interest, program ratings drifting with results), history |
| Road to State | Built | Class bracket of every school in the class; auto or manual seeding; regional semifinal through the state final, plus a third-place game |
| MyCareer | Partial | Create one fictional player and enroll as a freshman; you control only him; season stats and the season loop work. Story beats, practice and skill points are not built |
| Historical | Partial | Historical-rules exhibitions (no shot clock; one-and-one era). Historical rosters and seasons are not included, by design: they would mean using real minors' names |
| Student Manager | Not built | Disabled in the menu, with the reason |

## Systems
| Feature | Status | Notes |
|---|---|---|
| Statistics: full box score, plus/minus, by-period scoring, paint, second-chance, fast-break and bench points, shot chart | Built | The score is always the sum of the box score (tested) |
| Advanced: possessions, offensive and defensive rating, eFG%, TS%, AST/TO | Built | |
| CSV export of box scores | Built | |
| Saves: 3 slots plus autosave, JSON export and import | Built | localStorage |
| Settings: graphics quality, shadows, crowd density, render resolution, frame cap, fullscreen, camera, gameplay, audio, controls, accessibility | Built | |
| Gamepad navigation of menus | Built | |
| Debug and performance overlay | Built | Settings → Graphics |
| Modding through JSON and the seed file | Built | See adding-schools-and-gyms.md |
| Localization | Not built | English only |
| Screen-reader support for the 3D view | Not built | |
| Online play, Windows .exe or launcher | Not built | |
