# Known bugs and limits

Found by running the unit and integration tests and by playing builds headless at 1280x720
(screenshots are in `production/qa/evidence/`). Severity: S2 noticeable, S3 minor, S4 cosmetic.

| # | Sev | Area | What happens | Notes / workaround |
|---|---|---|---|---|
| 1 | S3 | Match pace / shooting | Fixed in round 4: dunks were launched from up to 4.6 ft and clanked, and layups were released under the rim where they could not drop. Four sample CPU games with 8-minute quarters now average about 68 points a team on about 42% field-goal shooting. Free-throw and three-point rates are still tuned by eye | `shooting` and `offense` in `match_tuning.json`; `tests/unit/match/shot_finish.test.ts` |
| 2 | S2 | Turnovers | A much weaker team (tier 3 vs tier 5) commits 20-30 turnovers, mostly under pressure | Sliders → turnovers |
| 3 | S2 | Rebounding | Some rebounds bounce out of bounds more often than in real games | Physics restitution in `match_tuning.json` |
| 4 | S3 | Officials | The three officials are positioned by simple rules and can bunch on one side or stand in the near-side camera's view. They do not make the calls; the rules engine does | Presentation only |
| 5 | S3 | Animation | Skinned bodies can clip during screens, box-outs and crowded rebounds. Arm IK aims the hands at the ball but fingers do not grip it. Garments are cut from the body mesh, so tight bends can show skin through cloth | |
| 6 | S3 | Camera | In small gyms the broadcast and 2K cameras are clamped inside the walls, so they look alike there | Try Courtside or Baseline |
| 7 | S3 | State bracket | Seeding is statewide by rating, with byes to a power of two. The real IHSA sends schools to geographic regional and sectional sites | Documented simplification |
| 8 | S3 | Data | Classes are IHSA 2025-26 and may have changed for 2026-27. Colours not checked by hand are MaxPreps palette approximations. Gym names and capacities are estimates | Re-run `tools/research-schools.mjs --refresh` and `tools/build-schools.mjs` |
| 14 | S3 | Logos | Some MaxPreps logos keep a thin light edge or frame after the white background is removed | Local logo pack only |
| 16 | S2 | Mobile | Not run on physical phones: touch, layout and rotation were checked in Chromium phone emulation with a software GPU only. Frame rate on real phones is unmeasured; older phones may need Settings → Graphics → Quality Low | Lower Quality, Crowd density, Render resolution |
| 17 | S3 | Mobile | iOS Safari has no fullscreen or orientation lock for web pages: the browser bars stay unless the game is added to the Home Screen | Share → Add to Home Screen |
| 18 | S4 | Mobile | Rebinding in Settings → Controls covers keyboard and gamepad only; touch buttons have fixed positions (size, opacity and a mirrored layout are adjustable) | |
| 15 | S4 | Pregame | The match clock starts while the pregame show is still speaking; the lineup call finishes during the first possessions | Turn off Settings → Audio → Pregame show |
| 9 | S3 | Audio | Spoken PA and commentary depend on the operating system's voices; some browsers have none and quality varies (neural voices in Edge sound far better than older system voices). Routine lines are dropped when the queue backs up | Settings → Audio (pick voices, test them) |
| 10 | S4 | Your player | When you control a team and do not move, your selected defender stands still. There is no auto-defense assist | Switch players (Q) |
| 11 | S4 | Timeouts | NFHS timeout counts follow older NFHS text (3 x 60 s + 2 x 30 s). They have not been confirmed against the current rule book | `data/match_rules.json` |
| 12 | S4 | Audio | Browsers block audio until the first click or key press, so the title screen is silent until then | Browser policy |
| 13 | S4 | Performance | Not measured on target Windows hardware. Headless software-GPU runs only confirm that the game runs without errors | Use the debug overlay to check FPS |
| 19 | S2 | Performance | The short hitch after a made basket was addressed by reasoning, not by a measured profile: the dead-ball pause is shorter, the inbounder walks to the ball under the net, crowd pose meshes are drawn once at load so a cheer does not compile shaders mid-game, and the scorebug no longer rebuilds its logo every clock tick. The headless software GPU used here cannot reproduce or rule out a hitch on real hardware | Settings → Graphics → Crowd density lower |
| 20 | S3 | Gyms | Signature gyms are partly sourced (see `data/gym_signatures.json`): only the listed facts come from a source; layouts, wall colours, seat counts and features in `approximated` are game-design guesses. York, OPRF, Lyons Township, St. Laurence and Mount Carmel have no sourced gym name, so they keep a generic one | The team screen shows what is sourced and what is approximated |
| 21 | S3 | Commentary | The booth is built from templates. It reacts to streaks, droughts, lead changes, runs, foul trouble and timeouts, but it cannot describe a specific play's movement. With fewer than three English system voices, the analyst shares the caller's voice at a lower pitch | Settings → Audio voice pickers |
| 22 | S3 | Humans | Faces are MakeHuman morph blends, not sculpted heads: up close the hairline still follows a low-poly mesh and the beard reads as stubble shading. Hair is a shell over the scalp, not strands. A faint crotch line can show on baggy shorts | Presentation only |
| 23 | S3 | Rendering | Ambient occlusion (High) costs an extra scene pass; on weak GPUs use Medium. Image-based lighting uses one school-hall HDRI for every gym | Settings → Graphics → Quality |
| 24 | S3 | AI | Set plays use fixed spots mirrored to the weak or ball side; defenders do not yet call out or switch off-ball screens (they run into the screener, who is heavy to get through) | `offense.plays` and `defense` in `match_tuning.json` |
| 25 | S4 | Audio | The recorded cheers are general crowd recordings, not a high-school gym, and the same three clips repeat (pitch varies slightly) | |
