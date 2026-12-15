# QA evidence: Illinois Hardwood 27 (first playable build)

These screenshots come from the release build (`dist-single/index.html`) at 1280x720. The browser
was headless Chromium with software WebGL (SwiftShader), driven through the `window.game` hook
with `?manual=1`, so each frame is deterministic.

| File | What it shows |
|---|---|
| match-broadcast-glenbard-west-vs-lyons-township.png | Phase 1: user-controlled Glenbard West vs Lyons Township in Biester Gym, broadcast camera, HUD |
| match-2k-sideline.png | 2K-style sideline camera, same game |
| match-courtside-biester-gym.png | Courtside camera: historic gym, balcony, wall scoreboard, benches, officials |
| match-city-gym-simeon.png | City gym archetype (Simeon vs Whitney Young) |
| match-rural-gym-teutopolis.png | Rural gym archetype with stage and unpainted lane (Teutopolis vs Pinckneyville) |
| ui-title-menu.png | Main menu over the live attract game; unfinished mode shown disabled with the reason |
| ui-play-now.png, ui-team-database.png, ui-settings-controls.png | Setup, database, remapping |
| ui-dynasty-*.png | Dynasty hub after a simulated regular season: roster, rankings, program ratings, state series |
| ui-road-to-state-bracket.png | Road to State bracket |
| ui-pause-substitutions.png | Pause menu, substitutions |
| ui-postgame-box-score.png | Postgame box score, analytics, shot chart |

Test runs on 2026-12-15:
- `npx vitest run`: 3 files, 10 tests passed. Covers a full regulation game (score equals
  box score, minutes, plus/minus), stat distributions over 4 matchups, the quick sim, season,
  bracket and offseason.
- `npx playwright test`: 5 passed. Covers boot with no console errors, user movement, seeded
  determinism, a full short game reaching a final, and the Dynasty menu flow.

Not done: testing on a real GPU or on Windows, frame-rate measurement on target hardware, and
playtests with people.
