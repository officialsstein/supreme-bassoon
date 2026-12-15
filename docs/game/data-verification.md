# Data verification

The request was clear: don't present unverified facts as verified. This file lists what was
checked against a public source during development, and what was not.

## Verified (with source)
| Fact | Source |
|---|---|
| IHSA requires a 35-second shot clock for varsity boys and girls basketball starting in 2026-27 | IHSA 2023-24 adopted shot clock rule (ihsa.org PDF); Shaw Local, "IHSA finalizes shot clock for 2026-27" (2026-06-18) |
| Shot clock resets to 20 only for a kicked or fisted ball with under 20 left (IHSA adoption). The reset after a foul is modeled as a full 35, but this was not confirmed and is configurable (`shot_clock_foul_reset`) | ihsa.org shot clock rule document |
| NFHS 2023-24: two free throws from the 5th team foul each quarter, team fouls reset each quarter, one-and-one removed | nfhs.org, "Basketball rules changes 2023-24" |
| IHSA running clock in the 4th quarter at a 30+ point margin | ihsa.org, Rule Adoptions 2024-25 |
| NFHS overtime is 4 minutes | NFHS rules (as above) |
| Glenbard West colors are green and white; the gym is Biester Gym (built 1958) | glenbardwesths.org |
| Glenbard West won the 2022 IHSA Class 4A boys basketball title (the only real banner the game shows) | IHSA records and news coverage of the 2022 final |
| Lyons Township colors are royal blue and gold | MaxPreps, Public School Review, IHSA school archive |
| York colors are kelly green and white | school and IHSA listings |
| Downers Grove North colors are purple and white | ihsa.org/data/school/schools/0422.htm |
| **2025-26 IHSA class (1A-4A) of 198 of 199 schools** (Cissna Park is not in the 2025-26 assignment pages) | IHSA site assignments, https://www.ihsa.org/archive/bkb/2025-26/1assign.htm (also 2assign, 3assign, 4assign); found via the current page https://www.ihsa.org/data/bkb/1assign.htm |
| **State-series history** of 173 schools: regional, sectional and super-sectional titles, state trophies, state titles, all-time state-series record, season-by-season results since 2010-11 | IHSA boys basketball records, "Season summaries by school", https://www.ihsa.org/data/bkb/records/sum-a.htm ... sum-w.htm (cited per school in the database and the Team Database screen) |
| **Records and Illinois MaxPreps ranks** for 2024-25 and 2025-26 (full seasons) and 2026-27 (in progress, as of 2026-12-15), for every school MaxPreps ranks (198 of 199; Rich Township has no listing under that name) | MaxPreps Illinois rankings, https://www.maxpreps.com/il/basketball/rankings/1/ and the /25-26/ and /24-25/ archives (each school's MaxPreps page is cited per school) |
| **Conference** of 197 of 199 schools | The league MaxPreps lists on the school's team page |
| **Colours** of schools not checked by hand | The school colours MaxPreps lists (MaxPreps maps them to its own palette, so shades are approximate). Labelled "MaxPreps school listing" per school |

All of the above were fetched by `node tools/research-schools.mjs` on 2026-12-15 into
`tools/data/research_snapshot.json` (committed, with every source URL), and merged by
`node tools/build-schools.mjs`. Nothing was copied from articles; only numbers, names and colours.
I did not watch any video (YouTube is not reachable from the build environment, and I cannot watch
video in any case); the presentation was designed from general knowledge of how Illinois
high-school games are run and streamed.

## Estimated (not verified)
- **Colour shades.** MaxPreps colours are palette approximations; only Glenbard West, Lyons
  Township, York and Downers Grove North were checked against the schools themselves.
- **2026-27 classes.** The game uses the IHSA 2025-26 assignments; IHSA re-classifies every year
  from enrolment, so a school near a class line may have moved.
- **Venue type** (fieldhouse, pit, barn and so on). The archetype is a guess at the room's style,
  not a survey of the real gym.
- **Gym names and capacities**, except Biester Gym. The game shows "~" and "(estimate)".
- **Coach philosophy** values (pace, three-point rate, pressure, zone, patience): game design
  values, not scouting data.
- **All 24 program ratings.** These are game-balance estimates (see program-ratings.md), now built
  from the documented results above: MaxPreps rating percentiles over three seasons for strength,
  IHSA history for tradition and history, the venue type and capacity, and small stable
  per-school variation. **No demographic, neighborhood or income data is used anywhere.** Academic ratings sit
  in a neutral band around 72 for every school and do not depend on tier.

## Not used, by policy
- No real student-athletes: names, likenesses, numbers or stats. All players are generated.
- No school logos in the repository or the released file. Centre-court marks and banners are
  original text designs there. A player can build a private copy with a local logo pack
  (`node tools/fetch-logos.mjs` saves the mascot image MaxPreps shows for each school into
  `assets/logos-local/`, which git ignores; see install.md). Logos are the schools' trademarks;
  MaxPreps' terms do not grant reuse, so the pack is kept out of the repo and the release, and is
  for personal use only.
- No quotes from real reporters, broadcasters or outlets. The news outlet and social handles are
  fictional and labeled "(fictional)" in game.

## How to verify a school
1. Open the school's IHSA page (`https://www.ihsa.org/data/school/schools/NNNN.htm`) and the
   school's own athletics site.
2. Fix the row in `tools/data/schools-seed.txt`, and add `colors`, `venue_name` (and, once
   supported, `conference` and `class`) to the last column.
3. Run `node tools/build-schools.mjs`, then record the source in the table above.
