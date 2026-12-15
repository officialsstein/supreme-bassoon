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
| Distinct gyms by venue type: historic, fieldhouse, modern, city, Catholic, rural, **pit** (sunken bowl, seats on four sides, concourse rail), **barn** (arched wooden roof, stage, walls tight to the lines) | Built | Walls, roof, basket mounts, stage, windows, balcony, scoreboard type, lighting and capacity-driven bleachers all differ; wall tone and finish also vary per school |
| Neutral **state-finals arena** (Champaign) for the state semifinals and finals | Built | Lower bowl, concourse, upper deck, LED ribbon boards, portable stanchions, centre-hung board, neutral floor, each end a school's student section. Original design, not a model of the real arena |
| Documented IHSA state-title banners for every school | Built | From IHSA records |
| School logos (centre court, scorebug, pregame card, Team Database) | Partial | Only in a personal build with the local logo pack (`tools/fetch-logos.mjs`); the release uses original marks |
| Glenbard West showcase gym (balcony, brick, wood roof beams, 2022 state title banner) | Built | Approximation, not a scan |
| Skinned human players, officials, coaches, managers and fans | Built | CC0 Quaternius base bodies (male and female), scaled per height and build; six hairstyles, beards, eight skin tones. Generated people, no real likenesses |
| Garments cut from the body mesh: tank, tee, long sleeve, shorts, slacks, jeans, socks, shoes, arm and leg sleeves, knee pads, headbands | Built | Tinted per team and person |
| Uniforms: home, away, alternate; a per-school design (wordmark style, font, side panels, piping, number placement) printed on the jersey with front and back numbers and names | Built | Original designs, no manufacturer marks |
| Animation: 83 CC0 clips (8-direction jog, walk and defensive slide, sprint, idles, jump, sits, celebrations, hit reactions) blended by a state machine, plus two-bone arm IK and head look-at driven by the live ball, rim and pass target | Built | "Thousands of animations" is not literal: the variety comes from blending and IK on top of 83 clips |
| Officials (three-person crew), head and assistant coaches, student managers, scorer's table, benches | Built | Officials are presentation only; they do not make the calls |
| Crowd: real human figures (4 body types x 12 baked poses), per-fan clothing, hair and skin; student sections stand, chant on the beat, lean on the rail, wave at visiting free throws and hold original signs | Built | Baked poses, not full per-fan animation |
| **Stadium pulse**: home-crowd energy meter (HUD), driven by home plays, runs and late close games; feeds chants, the crowd bed and a small, tunable pressure on visiting free throws | Built | `pulse` in `data/match_tuning.json`; no effect at neutral sites |
| Scorebug, shot clocks, live in-gym scoreboard, PBP ticker, lower thirds, captions | Built | |
| Cameras: Broadcast, 2K sideline, Baseline, Livestream, Courtside, Player lock, Free | Built | |
| Audio: synthesized ball, rim, net, squeaks, whistle, buzzer, crowd bed and cheers, pep-band stabs; gym-sized reverb; buses for master, SFX, crowd, band, PA and commentary | Built | No samples |
| Pregame show every game: caller's overview (records, MaxPreps rank, last season, IHSA titles, rivalry; dynasty records in season modes), PA welcome, anthem call, both starting lineups called player by player with height and class | Built | Facts only, with sources named. Spoken through the system's speech voices |
| PA announcer and commentary (lineups, scoring calls, fouls, subs, runs, crowd surges, finals) | Built | Best available system voices picked automatically (neural voices first), separate PA and caller voices, chosen voices in Settings, paced queue, crowd ducking. No voice is downloaded or recorded |
| Pregame matchup card and **local-livestream graphics** option (compact bug with records, LIVE tag) | Built | Settings → Graphics |

## Mobile
| Feature | Status | Notes |
|---|---|---|
| Touch controls: floating joystick with sprint at the rim, context buttons (offence/defence), pause/camera/replay/timeout | Built | Size, opacity, vibration and left-handed layout in Settings |
| Phone layouts: menus, Play Now, Team Database, settings and pause menu fit a landscape phone; 44 px tap targets; notch-safe insets | Built | Checked in phone emulation (844x390), not on physical phones |
| HUD for touch: scorebug and pulse at the top, ticker and key hints hidden | Built | |
| Portrait: rotate prompt, game pauses; Android: fullscreen + landscape lock at tip-off | Built | iOS Safari can't lock orientation; the prompt covers it |
| Mobile graphics defaults and pixel-ratio cap | Built | |
| Installable app / offline play | Not built | Add to Home Screen works; no service worker |

## Round 4 additions
| Feature | Status | Notes |
|---|---|---|
| Made-basket flow: the inbounder walks to the ball under the net and throws in from behind the baseline; no mid-court hand-offs | Built | `tests/unit/match/inbound.test.ts` |
| Leaner, athletic player bodies (lean and athletic builds), knees that bend forward with two-bone leg IK, defensive stance, jump and landing poses | Built | Bodies are reshaped CC0 Quaternius meshes, not new scans |
| Shot styles: jumper, fadeaway, hook, floater, layup, reverse, euro step, one- and two-hand dunks, tomahawk | Built | `tests/unit/match/shot_finish.test.ts` |
| Dribble moves: crossover, between the legs, behind the back, spin, hesitation, in-and-out, step-back, protect and push dribbles | Built | |
| Jerseys: scoop neck and armhole trim, fabric mesh normal map, wordmark, number, back name, side panels, waistband | Built | Original designs in school colours; no manufacturer marks |
| CPU AI: dunk choice by skill and traffic, contested-shot penalty, drive-and-kick passing, closeouts, weak-side tag on the roller | Built | `tests/unit/match/team_defense.test.ts` |
| Crowd: six body types, more poses (pointing, hands on head, phones up, waving, tense), student letter boards that spell the mascot, double-sided signs, main stand facing the cameras | Built | |
| Signature gyms for 13 schools (Glenbard West, York, OPRF, New Trier, St. Ignatius, Lyons Township, Benet, St. Laurence, Mount Carmel, Evanston, Simeon, Whitney Young, Bolingbrook) | Built | Sourced facts and approximations are listed per gym in `data/gym_signatures.json` |
| Gym dressing for every gym: suspended running track, rafter pennants, US flag, exit doors and signs, two-tone wall stripe, glazed block walls | Built | |
| Broadcast booth: play-by-play caller plus a separate colour analyst, paced and context-aware; PA that sells home buckets, calls the bonus and signs off | Built | `tests/unit/audio/booth.test.ts` |
| School logos on the court and the scorebug | Built (personal build only) | Needs the local logo pack; the public release is built with `LOGO_PACK=off` and shows original text marks |

## Round 5 additions
| Feature | Status | Notes |
|---|---|---|
| Louder, clearer PA and commentary: speech plays at the full role volume (no longer master x role), unlocked on the first tap (iOS), crowd and effects duck harder under a voice, and more play-by-play is spoken instead of caption-only. Older saved settings are migrated | Built | `tests/unit/audio/announcer_volume.test.ts`. Not heard on real devices here: headless tests cannot play speech |
| New human models for players, coaches, officials and spectators: six MakeHuman bodies (lean, athletic, average, heavy men; lean and average women), realistic proportions, faces with three blended face-shape morphs per person, eyes, generated skin texture, hair and beard shells fitted to each body, baggy basketball shorts | Built | Built by `tools/humans/build-mh.mjs` from MakeHuman CC0 data on the existing CC0 animation rig. `tests/unit/render/humans_bodies.test.ts` |
| Rendering upgrade (still three.js): image-based lighting from a CC0 Poly Haven school-hall HDRI (Medium and High), sharper floor and 16x anisotropic textures, and on High an MSAA post chain with ground-truth ambient occlusion and tone mapping | Built | `src/render/post.ts`. Settings → Graphics → Quality. Performance on real GPUs not measured |
| Offense: off-ball set plays (pin-down, flare screen, back screen) with a screener who plants in a screen stance and a cutter who comes off his shoulder; the passer looks for the cutter; callable from Pause → Strategy | Built | `offense.plays` in `match_tuning.json`; `tests/unit/match/plays_and_fronts.test.ts` |
| Defense: match-up zone and box-and-one (on the top scorer) added to man, 2-3, 3-2, 1-3-1 and the presses; fronting the post; CPU coaches pick them from their tendencies and the game (a post who scores gets fronted, a hot scorer gets a box-and-one) | Built | `defense` in `match_tuning.json`; Pause → Strategy for your team |
| 25 more teams: 10 Chicago Public League (Farragut, King, Lindblom, Jones, Von Steuben, North Lawndale, Clemente, Brooks, Corliss, Mather) and 15 Chicagoland (Sandburg, Andrew, Richards, Riverside-Brookfield, Nazareth, Conant, Schaumburg, Huntley, Lake Zurich, Zion-Benton, Oswego East, Minooka, Plainfield East, Elgin, Bartlett) | Built | Class, conference, colours, records and rankings from IHSA and MaxPreps via `tools/research-schools.mjs`; ratings are game-balance estimates |
| Denser arenas: fans packed about 18 inches apart and fuller Medium-quality crowds | Built | |
| Recorded crowd reactions for dunks, threes, and-ones and blocks, layered over the synthesised crowd | Built | Gregor Quendel (CC-BY 4.0) and eXpl0it3r (CC0) via OpenGameArt; credits in `assets/audio/CREDITS.md`. `tests/unit/audio/reactions.test.ts` |
| Bench side: folding chairs (home chairs in the school colour), towels, floor mats, water cooler and bottle carrier, ball racks, scorer's table laptops, possession arrow and bonus lights | Built | |

## Modes
| Mode | Status | Notes |
|---|---|---|
| Play Now | Built | Any two of 199 schools; control home, away or neither; rules, difficulty, quarter length, attendance, theme, uniforms, sliders, seed |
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
