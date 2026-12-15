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

## Estimated (not verified)
- **Colors** of every other school (141 of 145). Each school carries `verified.colors: false`.
- **Conference and classification** for every school. These were assigned from general knowledge
  and are flagged `verified.conference/classification: false`. IHSA classes change every two
  years, so check the 2026-27 enrollment classification before relying on them.
- **Gym names and capacities**, except Biester Gym. The game shows "~" and "(estimate)".
- **Coach philosophy** values (pace, three-point rate, pressure, zone, patience): game design
  values, not scouting data.
- **All 24 program ratings.** These are game-balance estimates (see program-ratings.md). They come
  from a hand-assigned 1-5 program tier, the venue type and capacity, and stable per-school
  variation. **No demographic, neighborhood or income data is used anywhere.** Academic ratings sit
  in a neutral band around 72 for every school and do not depend on tier.

## Not used, by policy
- No real student-athletes: names, likenesses, numbers or stats. All players are generated.
- No school logos or trademarks. Center-court marks and banners are original text designs.
- No quotes from real reporters, broadcasters or outlets. The news outlet and social handles are
  fictional and labeled "(fictional)" in game.

## How to verify a school
1. Open the school's IHSA page (`https://www.ihsa.org/data/school/schools/NNNN.htm`) and the
   school's own athletics site.
2. Fix the row in `tools/data/schools-seed.txt`, and add `colors`, `venue_name` (and, once
   supported, `conference` and `class`) to the last column.
3. Run `node tools/build-schools.mjs`, then record the source in the table above.
