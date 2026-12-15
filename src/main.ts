// Entry point: builds the App, registers the screens, installs the window.game test hook and
// starts the loop. The match engine lives in src/match, the 3D view in src/render, menus in src/ui.
import './ui/style.css';
import config from '../data/config.json';
import { App, STEP } from './game/app';
import { install, manual, params, seedFrom } from './hook';
import { quickConfig } from './match/setup';
import { aboutScreen, pauseScreen, playNowScreen, postgameScreen, savesScreen, settingsScreen, teamsScreen, titleScreen } from './ui/screens';
import { careerScreen, dynastyScreen, roadToStateScreen } from './ui/season_ui';

const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const app = new App(canvas);
app.speed = (config.speed.value / 100) * app.settings.gameSpeed;
app.screens = {
  title: titleScreen, playnow: playNowScreen, settings: settingsScreen, teams: teamsScreen, saves: savesScreen, about: aboutScreen,
  postgame: postgameScreen, dynasty: dynastyScreen, roadtostate: roadToStateScreen, career: careerScreen,
};
app.pauseScreen = pauseScreen;
document.body.classList.toggle('cb', app.settings.colorblind);
document.body.classList.toggle('rm', app.settings.reduceMotion);

// ?scene=match starts Glenbard West vs Lyons Township with the home team on the controls.
const start = params.get('scene');
if (start === 'match' || start === 'spectate') {
  const cfg = quickConfig({ homeId: params.get('home') ?? 'glenbard-west', awayId: params.get('away') ?? 'lyons-township', seed: seedFrom(config.seed), periodMinutes: Number(params.get('minutes')) || app.settings.periodMinutes, homeControl: start === 'match' ? 'user' : 'cpu', crowd: 0.9 });
  app.startMatch(cfg, { theme: 'white-out', label: 'Phase 1 showcase' });
  const cam = params.get('cam'); if (cam && app.view) app.view.cam.mode = cam as never;
} else app.go((start as never) ?? 'title');

install({
  get scene() { return app.scene; },
  get state() {
    const m = app.match;
    if (!m) return { scene: app.scene };
    const [home, away] = m.score();
    return {
      scene: app.scene, attract: !!app.matchOpts?.attract, phase: m.phase, period: m.period, clock: m.clock, shotClock: m.shotClock, home, away, poss: m.poss,
      ball: { x: m.ball.x, y: m.ball.y, z: m.ball.z, mode: m.ball.mode }, ctrl: app.ctrlId(),
      ctrlPos: (() => { const c = m.players.find(p => p.p.id === app.ctrlId()); return c ? { x: c.x, z: c.z } : null; })(),
      paused: app.paused, fps: app.fps,
    };
  },
  press: code => app.input.press(code),
  hold: (code, on) => app.input.hold(code, on),
  step(n = 1, draw = true) { for (let i = 0; i < n; i++) app.tick(); if (draw) app.draw(STEP * n); },
});

if (!manual) app.run();
