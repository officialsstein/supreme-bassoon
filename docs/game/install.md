# Install and run

## Option A: the prebuilt single file (no install)

`release/illinois-hardwood-27.html` is the whole game in one file, produced by
`npm run build:single`. To play, open it in a current Chrome, Edge or Firefox. You can
double-click it; no server is needed.

- Saves and settings live in the browser's localStorage for that file. Use **Saves → Export**
  to back up a dynasty as a `.json` file.
- Use a desktop GPU. The game targets 60 FPS. If it runs slowly, open **Settings → Graphics** and
  lower Quality, Crowd density, Shadows or Render resolution. The **Performance overlay** shows
  FPS, frame time and draw calls.

## Option B: from source

Requirements: Node.js 22.12 or newer.

```bash
npm ci
```

```bash
npm run dev
```

Then open the URL Vite prints (usually http://localhost:5173).

Other builds and checks:

```bash
npm run build:single   # dist-single/index.html (the release file)
```

```bash
npm run build          # dist/ folder build for web hosting (itch.io, any static host)
```

```bash
npm run test:unit      # Vitest: match engine, rules, stats, season, bracket
```

```bash
npm run test:e2e       # builds, then Playwright drives the real page in headless Chromium
```

## Optional: a personal build with school logos

The repository and the released file contain no school logos. To see them in your own copy:

```bash
node tools/research-schools.mjs
```

```bash
node tools/fetch-logos.mjs
```

```bash
npm run build:single
```

The first command refreshes `tools/data/research_snapshot.json` (it is already committed, so you
can skip it). The second downloads the mascot image MaxPreps shows for each school into
`assets/logos-local/` (git ignores that folder). The build then puts them on centre court, the
scorebug, the pregame card and the Team Database. Logos are the schools' trademarks: keep that
build to yourself. To build without them, run `LOGO_PACK=off npm run build:single` (this is how
`release/illinois-hardwood-27.html` is built).

## Windows executable

None is built. A desktop wrapper (Electron or Tauri) around the same build is on the
[roadmap](roadmap.md). Until one is built and tested on Windows, the browser build is the
supported way to play.
