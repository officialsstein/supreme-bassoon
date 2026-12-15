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

## Phones and tablets

The game runs in mobile Safari (iOS/iPadOS 16+) and Chrome for Android with touch controls, in
landscape. Phones can't easily open a local HTML file, so put the game on a web address:

- upload `release/illinois-hardwood-27.html` (or the `dist/` folder from `npm run build`) to any
  static host (GitHub Pages, itch.io as an HTML game, Netlify), then open that link on the phone;
- or, on the same Wi-Fi, run `npx vite --host` from the source and open the address it prints.

On iPhone, Share → **Add to Home Screen** opens it full-screen without browser bars. On Android,
the game goes full-screen and locks landscape when a match starts. Phones start with lighter
graphics (no shadows, a thinner crowd, 80% render resolution, pixel ratio capped at 1.6); raise
them in Settings → Graphics if your phone keeps up. There is no offline/installable app (no
service worker) and nothing is sent anywhere: saves stay in that browser.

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
