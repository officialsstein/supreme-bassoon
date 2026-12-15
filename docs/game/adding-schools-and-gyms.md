# Adding schools, gyms and other mods

All game data is JSON or plain text in `data/` and `tools/data/`. Rebuild after editing:
`npm run build:single` (or `npm run dev` while working).

## Schools
1. Add a row to `tools/data/schools-seed.txt` (pipe separated):
   `id|name|mascot|city|region|conference|class|primary|secondary|tier|venue|capacity|verified`
   - `id`: lowercase-with-dashes, unique, e.g. `glenbard-west`
   - `class`: `1A`-`4A`. `tier`: 1-5 (game-balance strength estimate)
   - `venue`: `historic | fieldhouse | modern | city | catholic | rural`
   - `verified`: `colors`, `venue_name`, or `none`
2. Run `node tools/build-schools.mjs`. It writes `data/school_database.json` with the 24 program
   ratings, coach philosophy, uniforms, venue and rivalries.
3. To hand-tune a school after generation, edit its entry in `data/school_database.json`. The
   build script overwrites hand edits, so keep a copy or add an override step to the script.

At runtime, `registerCustomSchool(school)` in `src/data/db.ts` adds a school without a rebuild
(for future in-game editors).

## Gyms
Gyms are generated from `venue.archetype` and `venue.capacity`. To change one:
- **Change a school's gym type or size:** edit the `venue` column and `capacity` in the seed file.
- **Make a new archetype:** add an entry to `SPECS` in `src/render/gym.ts` (margins, ceiling,
  balcony, stage, windows, wall type and colour, seat type, basket mount, scoreboard type,
  lighting, floor wood, lane paint and reverb), then add its name to `VenueArchetype` in
  `src/data/db.ts`.
- **Archetypes now:** historic, fieldhouse, modern, city, catholic, rural, pit, barn, plus `arena`
  (the neutral state-finals site, `buildGym(..., 'state-finals')`). Flags `roof` (flat or arch),
  `fourSided`, `upperDeck` and `dark` drive the bowl, concourse, upper deck and arena lighting.
- **Signature gyms:** `data/gym_signatures.json` overrides the archetype gym for one school.
  `venue_name` replaces the generic gym name and marks the venue verified, so set it only when a
  source names the gym. List those sources in `sourced`, and list every guess in
  `approximated`; the team screen shows both. `spec` overrides gym fields in snake_case
  (`archetype`, `roof`, `four_sided`, `end_bleachers`,
  `wall_kind`, `border_paint`, `balcony`, `balcony_side`: both, far or near, `stage`,
  `windows`, `wall`, `seat`, `lights`, `scoreboard`, `ceiling`). `extras` switches the set
  dressing: `mural` (wall word), `pennants`, `track` (suspended running track), `glazed`
  (glossy block walls), `flag`, `banner` (one extra banner, sourced only) and `drumline`.
  `tests/unit/render/signature_gyms.test.ts` checks that every entry belongs to a real school and
  says what is approximated.
- **Real banners:** `documentedBanners()` in `gym.ts` turns the IHSA state titles stored on each
  school into banners. Dynasty titles are added automatically.
- **Research data:** `node tools/research-schools.mjs` fetches IHSA classes and histories and
  MaxPreps rankings into `tools/data/research_snapshot.json`; `--add N` lists ranked schools not in
  the seed as candidates. New seed rows only need id, name, mascot, city, region, venue and
  capacity; class, conference and colours come from the snapshot.

## Rules presets
`data/match_rules.json`, under `rulesets`. Copy a preset and change the period length, shot
clock, bonus mode (`nfhs2023` or `oneAndOne`), foul-out, timeouts, mercy rule or three-point
radius. It appears in Play Now's Rules list.

## Gameplay tuning
`data/match_tuning.json`: physics, movement, fatigue, shooting rates, foul and turnover rates,
difficulty levels and default sliders. `data/season_tuning.json`: quick sim, season length, Elo,
progression and recruiting thresholds. Every value is described in [formulas.md](formulas.md).

## Saves
Exported saves are plain JSON (`app: "illinois-hardwood-27", version: 1`). Editing one (for
example `world.userRoster`) and importing it is supported, but the file is not validated beyond
the version check.
