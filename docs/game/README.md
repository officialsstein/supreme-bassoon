# Illinois Hardwood 27

A 3D Illinois high-school basketball game that runs in the browser: 5-on-5 games under
NFHS/IHSA rules, plus Dynasty, Road to State and an early MyCareer. Every player is fictional.
Nothing here is affiliated with or endorsed by the IHSA, the NFHS or any school.

| Doc | What it covers |
|---|---|
| [install.md](install.md) | How to run it: the prebuilt single HTML file, or from source |
| [controls.md](controls.md) | Keyboard and Xbox/PlayStation controls, and remapping |
| [features.md](features.md) | What is built, what is partial, and what is not built |
| [known-bugs.md](known-bugs.md) | Bugs and limits found in testing |
| [roadmap.md](roadmap.md) | What comes next |
| [adding-schools-and-gyms.md](adding-schools-and-gyms.md) | Modding: schools, ratings, gyms, rules, tuning |
| [data-verification.md](data-verification.md) | Which facts were checked against a source, and which are estimates |
| [formulas.md](formulas.md) | Rules presets, shot model, quick sim, Elo, progression |
| [program-ratings.md](program-ratings.md) | The 24 program ratings and what each one changes in the game |

## Technology

- **Engine:** three.js r186 (WebGL), TypeScript (strict), Vite. The match engine (`src/match`)
  is plain TypeScript with no DOM or three.js dependency. It uses a fixed 1/60 s step and a
  seeded RNG, so a game replays exactly from its seed and runs headless in unit tests.
- **Why a browser and not Unreal or Unity:** this session ran in a Linux cloud container with
  no GPU and no game-engine editor. A WebGL build is something I could actually build, run and
  screenshot here. No Windows `.exe` or launcher was built, and none is claimed.
- **Assets:** all models, textures, animation and audio are generated in code at load time.
  No third-party art, audio or fonts were downloaded. The only runtime dependency is three.js
  (MIT licence).
