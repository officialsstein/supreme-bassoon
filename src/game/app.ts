// The application: renderer, scenes (menus, match, postgame, season hubs), the fixed-step
// match loop and the window.game test hook. Menus are DOM; the match is three.js.
import * as THREE from 'three';
import { GameAudio } from '../audio/audio';
import { Announcer } from '../audio/announcer';
import { Commentary, type PregameCtx } from '../audio/commentary';
import { Input } from '../input/input';
import { TouchControls, isTouchDevice } from '../input/touch';
import { Match } from '../match/engine';
import { quickConfig } from '../match/setup';
import type { MatchConfig } from '../match/types';
import { CAM_MODES } from '../render/camera';
import type { CrowdTheme } from '../render/crowd';
import { MatchView } from '../render/view';
import { type Settings, loadSettings, saveSettings, writeSave } from '../save/saves';
import type { World } from '../sim/season';
import { h } from '../ui/dom';
import { Hud } from '../ui/hud';
import { audioContext, manual } from '../hook';

/** Scene ids (window.game.scene reports these). */
export type SceneId = 'title' | 'playnow' | 'match' | 'postgame' | 'dynasty' | 'roadtostate' | 'career' | 'settings' | 'teams' | 'saves' | 'about';

/** A screen renderer: builds its DOM into the UI layer. */
export type Screen = (app: App, arg?: unknown) => HTMLElement;

/** Options for a match started from any mode. */
export interface MatchOpts { theme: CrowdTheme; onDone?: (m: Match) => void; label?: string; attract?: boolean; pregame?: PregameCtx }

export const STEP = 1 / 60;

/** The running game. */
export class App {
  readonly canvas: HTMLCanvasElement; readonly renderer: THREE.WebGLRenderer;
  readonly ui = h('div', { id: 'ui' });
  settings: Settings = loadSettings();
  readonly input = new Input();
  readonly audio = new GameAudio();
  scene: SceneId = 'title';
  match: Match | null = null; view: MatchView | null = null; hud: Hud | null = null; com: Commentary | null = null;
  matchOpts: MatchOpts | null = null;
  paused = false; pauseEl: HTMLElement | null = null;
  world: World | null = null; worldMode: 'dynasty' | 'roadtostate' | 'career' = 'dynasty'; worldSlot = '1';
  screens: Partial<Record<SceneId, Screen>> = {};
  pauseScreen: ((app: App) => HTMLElement) | null = null;
  private acc = 0; private lastT = 0; private fpsT = 0; private frames = 0; fps = 0; frameMs = 0;
  private lastShot: unknown = null;
  /** PA + commentary speech queue (best system voices, pacing, crowd ducking). */
  readonly announcer = new Announcer(() => { const a = this.settings.audio; return { enabled: a.speech, master: a.master, pa: a.pa, commentary: a.commentary, paVoice: a.paVoice || undefined, commentaryVoice: a.commentaryVoice || undefined, analystVoice: a.analystVoice || undefined }; }, on => this.audio.duck(on));
  speed = 1;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.05;
    document.body.append(this.ui);
    // Portrait prompt (CSS shows it only on touch screens, in a match, held upright).
    const rot = h('div', { class: 'rotate', 'aria-live': 'polite' }, h('div', { class: 'phone' }), h('b', null, 'Turn your phone sideways'), h('span', null, 'Illinois Hardwood 27 plays in landscape.'));
    document.body.append(rot);
    addEventListener('resize', () => this.fit());
    addEventListener('pointerdown', () => this.startAudio(), { once: false });
    addEventListener('keydown', () => this.startAudio());
    this.applySettings();
  }

  /** True when on-screen touch controls should be used. */
  touchOn(): boolean { const t = this.settings.touchControls; return t === 'on' || (t === 'auto' && isTouchDevice()); }

  /** On phones: fullscreen + landscape lock when a game starts (needs the tap that started it). */
  private enterMobileMode(): void {
    if (!this.touchOn() || !this.settings.autoFullscreen || manual) return;
    const de = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
    try {
      const p = document.fullscreenElement ? Promise.resolve() : de.requestFullscreen ? de.requestFullscreen({ navigationUI: 'hide' }) : (de.webkitRequestFullscreen?.(), Promise.resolve());
      void p.then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape')).catch(() => { /* iOS Safari: no lock; the rotate prompt covers it */ });
    } catch { /* optional */ }
  }

  /** Starts WebAudio on the first gesture (browser rule). */
  startAudio(): void {
    const ua = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
    if (ua && !ua.hasBeenActive && !window.GAME_AUDIO) return; // browsers refuse audio before a gesture
    this.audio.start(audioContext, this.view?.gym.spec.reverb ?? 0.7);
  }

  /** Applies graphics/audio settings. */
  applySettings(): void {
    const s = this.settings;
    // Phones report DPR 3+; past ~1.6 the cost outruns what the eye sees on a small screen.
    this.renderer.setPixelRatio(Math.min(isTouchDevice() ? 1.6 : 2, (devicePixelRatio || 1) * s.resolutionScale));
    document.body.classList.toggle('touch', this.touchOn());
    this.renderer.shadowMap.enabled = s.shadows;
    this.audio.settings = s.audio; this.audio.apply();
    document.documentElement.style.fontSize = `${Math.round(16 * (s.textScale ?? 1))}px`;
    this.fit();
    if (this.view) { this.view.cam.mode = s.camera; this.view.cam.zoom = s.camZoom; this.view.cam.height = s.camHeight; }
    saveSettings(s);
  }

  /** Resizes the renderer to the window. */
  fit(): void {
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.view?.resize(innerWidth, innerHeight);
  }

  /** Switches the menu scene. */
  go(scene: SceneId, arg?: unknown): void {
    if (scene !== 'match' && this.match && !this.matchOpts?.attract) this.endMatch();
    this.scene = scene;
    this.ui.replaceChildren();
    const s = this.screens[scene];
    if (s) this.ui.append(s(this, arg));
    if (scene === 'title' && !this.match) this.startAttract();
    const first = this.ui.querySelector<HTMLElement>('button, select, input');
    first?.focus({ preventScroll: true });
  }

  /** Shows a short notice. */
  toast(text: string, sec = 2.6): void {
    const t = h('div', { class: 'toast' }, text); document.body.append(t); setTimeout(() => t.remove(), sec * 1000);
  }

  /** Background CPU-vs-CPU game behind the title menu (Glenbard West vs Lyons Township). */
  startAttract(): void {
    const cfg = quickConfig({ homeId: 'glenbard-west', awayId: 'lyons-township', seed: 3, periodMinutes: 8, crowd: 0.9 });
    this.beginMatch(cfg, { theme: 'white-out', attract: true });
  }

  /** Starts a playable match. */
  startMatch(cfg: MatchConfig, opts: MatchOpts): void {
    this.endMatch();
    this.scene = 'match';
    this.ui.replaceChildren();
    this.beginMatch(cfg, opts);
    this.startAudio();
    this.enterMobileMode();
    if (this.hud && this.com) {
      const venue = cfg.neutral ? 'State Finals · Champaign, IL' : `${cfg.home.school.venue.name} · ${cfg.home.school.city}, IL`;
      this.hud.lowerThird(`${cfg.away.school.name} at ${cfg.home.school.name}`, `${venue}${cfg.neutral ? '' : ` · Class ${cfg.home.school.classification}`}${opts.label ? ` · ${opts.label}` : ''}`, 6);
      this.hud.matchup(opts.pregame);
      if (this.settings.audio.pregame) this.announcer.push(this.com.intro({ label: opts.label, ...opts.pregame }), 999);
    }
  }

  private beginMatch(cfg: MatchConfig, opts: MatchOpts): void {
    this.endMatch();
    const m = new Match(cfg);
    this.match = m; this.matchOpts = opts;
    const s = this.settings;
    this.view = new MatchView(this.renderer, m, { quality: s.quality, shadows: s.shadows, crowdDensity: s.crowdDensity, pixelRatio: 1, showNames: s.showNames }, opts.theme);
    this.view.cam.mode = opts.attract ? 'broadcast' : s.camera; this.view.cam.zoom = s.camZoom; this.view.cam.height = s.camHeight;
    this.view.resize(innerWidth, innerHeight);
    if (!opts.attract) {
      this.hud = new Hud(m, s.showHint, s.hudStyle); document.body.append(this.hud.root);
      this.hud.debug.classList.toggle('hidden', !s.showDebug);
      this.com = new Commentary(m);
      document.body.classList.add('in-match');
      if (this.touchOn()) {
        const tc = new TouchControls(this.settings.touch, a => {
          if (a === 'pause') this.setPaused(!this.paused);
          else this.input.press(a === 'camera' ? this.input.bindings.keys.camera[0] : a === 'replay' ? this.input.bindings.keys.replay[0] : this.input.bindings.keys.timeout[0]);
        });
        if (cfg.home.control !== 'user' && cfg.away.control !== 'user') tc.root.classList.add('watch'); // spectating: system buttons only
        document.body.append(tc.root);
        this.input.touch = tc;
      }
    }
    this.paused = false; this.acc = 0;
    m.step(STEP);
  }

  /** Tears down the current match. */
  endMatch(): void {
    this.view?.dispose(); this.view = null;
    this.hud?.root.remove(); this.hud = null; this.com = null;
    this.input.touch?.dispose(); this.input.touch = null;
    document.body.classList.remove('in-match');
    this.pauseEl?.remove(); this.pauseEl = null;
    this.match = null; this.matchOpts = null; this.paused = false;
    this.announcer.cancel();
  }

  /** Pauses or resumes the match (with the pause menu). */
  setPaused(p: boolean): void {
    if (!this.match || this.matchOpts?.attract || this.match.phase === 'final') return;
    this.paused = p; this.audio.setPaused(p);
    this.input.touch?.show(!p);
    this.pauseEl?.remove(); this.pauseEl = null;
    this.hud?.root.classList.toggle('hidden', p);
    if (p && this.pauseScreen) { this.pauseEl = this.pauseScreen(this); this.ui.append(this.pauseEl); }
    if (!p) this.ui.replaceChildren();
  }

  /** The controlled player id (for HUD/camera), if any. */
  ctrlId(): string | null {
    const m = this.match; if (!m) return null;
    for (const t of m.teams) if (t.setup.control === 'user' && t.ctrl) return t.ctrl.p.id;
    return null;
  }

  /** One fixed step of everything that is not drawing. */
  tick(): void {
    const m = this.match;
    const poll = this.input.poll();
    // Menu gamepad navigation.
    if (this.scene !== 'match' || this.paused) this.menuNav(poll);
    if (!m || !this.view) return;
    if (this.scene === 'match' && poll.edge('pause')) this.setPaused(!this.paused);
    // Phone turned upright mid-game: pause behind the rotate prompt instead of playing blind.
    if (this.scene === 'match' && !this.paused && this.input.touch && innerHeight > innerWidth * 1.1 && m.cfg.home.control + m.cfg.away.control !== 'cpucpu') this.setPaused(true);
    if (this.scene === 'match' && !this.paused && poll.edge('camera')) {
      const i = CAM_MODES.findIndex(c => c.id === this.view!.cam.mode);
      this.view.cam.mode = CAM_MODES[(i + 1) % (CAM_MODES.length - 1)].id; // free cam only via settings
      this.toast(`Camera: ${CAM_MODES.find(c => c.id === this.view!.cam.mode)!.label}`, 1.2);
    }
    if (this.scene === 'match' && !this.paused && poll.edge('replay')) {
      if (this.view.replay.active) this.view.stopReplay(); else if (this.view.startReplay(6)) this.hud?.setReplay(true);
    }
    this.input.touch?.show(!this.paused && !this.view.replay.active && m.phase !== 'final');
    if (this.paused || this.view.replay.active) return;
    // User input to the engine.
    for (const t of m.teams) {
      if (t.setup.control !== 'user' || this.scene !== 'match') continue;
      const offense = m.poss === t.idx || (m.pending.kind === 'ft' && m.pending.team === t.idx);
      this.input.touch?.setOffense(offense);
      m.inputs[t.idx] = this.input.toUser(poll, this.view.cam.yaw(), offense);
    }
    const steps = this.matchOpts?.attract ? 1 : Math.max(1, Math.round(this.speed));
    for (let i = 0; i < steps; i++) { m.step(STEP); if (m.phase === 'final') break; }
    this.handleEvents();
  }

  private handleEvents(): void {
    const m = this.match!, v = this.view!;
    const evs = m.events.splice(0, m.events.length);
    v.onEvents(evs);
    if (this.matchOpts?.attract) return;
    for (const e of evs) this.audio.event(e);
    if (this.com && this.hud) {
      for (const l of this.com.lines(evs)) {
        if (l.voice !== 'pa') this.hud.say(l.text);
        // The analyst waits a beat after the call, the way a booth trades off.
        if (l.priority >= 2 || l.voice === 'pa') this.announcer.push([{ text: l.text, voice: l.voice, droppable: l.priority < 3, gap: l.voice === 'commentary' ? 350 : 200 }]);
      }
      if (evs.some(e => e.t === 'timeout' || e.t === 'run')) this.audio.bandStab();
    }
    // Shot timing feedback for the user's shooter.
    const shot = m.ball.shot;
    if (shot && shot !== this.lastShot && shot.shooter.user && this.hud && m.cfg.shotMeter && (shot.kind === 'jumper' || shot.kind === 'ft' || shot.kind === 'hook')) {
      const win = m.k.shooting.timing_window * m.cfg.timingWindowMul, t = shot.timing;
      this.hud.timing(Math.abs(t) <= win * 0.35 ? 'Excellent' : Math.abs(t) <= win ? 'Good' : t < 0 ? 'Early' : 'Late', Math.abs(t) <= win);
    }
    this.lastShot = shot;
    if (evs.some(e => e.t === 'final')) {
      const done = this.matchOpts?.onDone;
      setTimeout(() => { if (this.match === m) { if (done) done(m); else this.go('postgame', m); } }, manual ? 0 : 3500);
    }
  }

  private navT = 0;
  private menuNav(p: ReturnType<Input['poll']>): void {
    const [sx, sy] = p.stick;
    this.navT -= STEP;
    const focusables = [...this.ui.querySelectorAll<HTMLElement>('button:not([disabled]), select, input, [tabindex="0"]')].filter(e => e.offsetParent !== null);
    if (!focusables.length) return;
    const cur = focusables.indexOf(document.activeElement as HTMLElement);
    if (this.navT <= 0 && Math.abs(sy) > 0.5) { const n = focusables[(Math.max(0, cur) + (sy < 0 ? 1 : -1) + focusables.length) % focusables.length]; n.focus(); n.scrollIntoView({ block: 'nearest' }); this.navT = 0.18; }
    if (this.navT <= 0 && Math.abs(sx) > 0.5 && document.activeElement instanceof HTMLInputElement && document.activeElement.type === 'range') {
      const r = document.activeElement; if (sx > 0) r.stepUp(); else r.stepDown(); r.dispatchEvent(new Event('input')); this.navT = 0.1;
    }
    if (this.navT <= 0 && Math.abs(sx) > 0.5 && document.activeElement instanceof HTMLSelectElement) {
      const s = document.activeElement; s.selectedIndex = Math.max(0, Math.min(s.options.length - 1, s.selectedIndex + (sx > 0 ? 1 : -1))); s.dispatchEvent(new Event('change')); this.navT = 0.2;
    }
    // A / Cross activates (the pad's "pass" button), B / Circle goes back.
    if (p.edge('pass') && this.input.padName && document.activeElement instanceof HTMLElement && document.activeElement !== document.body) document.activeElement.click();
    if (p.edge('bounce') && this.input.padName) this.ui.querySelector<HTMLElement>('[data-back]')?.click();
  }

  /** Draws one frame. */
  draw(dt: number): void {
    if (this.view && this.match) {
      if (!this.paused) this.view.frame(dt, this.ctrlId());
      else this.renderer.render(this.view.scene, this.view.cam.cam);
      if (this.view.replay.active === false) this.hud?.setReplay(false);
      this.hud?.update(dt, this.view.cam.cam, this.ctrlId(), innerWidth, innerHeight);
      if (!this.paused) this.audio.update(dt, Math.max(this.match.lateClose(), this.match.pulse.level));
      if (!this.paused) this.announcer.update(performance.now());
      if (this.hud && this.settings.showDebug) this.updateDebug();
    } else { this.renderer.clear(); }
  }

  private updateDebug(): void {
    const m = this.match!, info = this.renderer.info;
    this.hud!.debug.classList.remove('hidden');
    this.hud!.debug.textContent = [
      `FPS ${this.fps.toFixed(0)}  frame ${this.frameMs.toFixed(1)} ms`,
      `draw calls ${info.render.calls}  tris ${(info.render.triangles / 1000).toFixed(0)}k`,
      `geo ${info.memory.geometries}  tex ${info.memory.textures}  crowd ${this.view!.crowd.count}`,
      `phase ${m.phase}  poss ${m.poss}  pend ${m.pending.kind}`,
      `clock ${m.clock.toFixed(1)}  shot ${m.shotClock.toFixed(1)}  P${m.period}`,
      `ball ${m.ball.mode} (${m.ball.x.toFixed(1)}, ${m.ball.y.toFixed(1)}, ${m.ball.z.toFixed(1)})`,
      `pad ${this.input.padName ? this.input.padName.slice(0, 30) : 'none'}`,
    ].join('\n');
  }

  /** The browser loop: fixed-step ticks, one draw per animation frame. */
  run(): void {
    const loop = (tMs: number): void => {
      const t = tMs / 1000;
      const dt = this.lastT ? Math.min(0.1, t - this.lastT) : STEP;
      const cap = this.settings.fpsCap;
      if (cap === 30 && dt < 1 / 32) { requestAnimationFrame(loop); return; }
      this.lastT = t;
      this.acc += dt;
      const t0 = performance.now();
      let n = 0;
      while (this.acc >= STEP && n < 6) { this.tick(); this.acc -= STEP; n++; }
      if (n === 6) this.acc = 0;
      this.draw(dt);
      this.frameMs = performance.now() - t0;
      this.frames++; this.fpsT += dt; if (this.fpsT >= 0.5) { this.fps = this.frames / this.fpsT; this.frames = 0; this.fpsT = 0; }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  /** Autosaves the current world (if enabled). */
  autosave(): void {
    if (!this.world || !this.settings.autosave) return;
    const err = writeSave('auto', { mode: this.worldMode, label: this.saveLabel(), world: this.world });
    if (err) this.toast(err);
  }
  /** Label for a save of the current world. */
  saveLabel(): string {
    const w = this.world!; const r = w.userSchool ? w.records[w.userSchool] : null;
    return `${this.worldMode === 'roadtostate' ? 'Road to State' : this.worldMode === 'career' ? 'MyCareer' : 'Dynasty'} · ${w.userSchool ?? 'statewide'} · ${w.year - 1}-${String(w.year).slice(2)} wk ${w.week}${r ? ` · ${r.w}-${r.l}` : ''}`;
  }
}
