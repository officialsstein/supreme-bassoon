// Input: keyboard and gamepads (Xbox and PlayStation controllers both report the W3C
// "standard" mapping in Chromium/Firefox), remappable, saved to localStorage. Stick input is
// rotated by the camera's yaw so "up" on the stick is always "away from the camera".
import { type UserInput, noInput } from '../match/types';
import type { TouchControls } from './touch';

/** Logical actions a binding can trigger. */
export type Action = 'up' | 'down' | 'left' | 'right' | 'sprint' | 'shoot' | 'pass' | 'bounce' | 'lob' | 'move' | 'switch' | 'steal' | 'jump' | 'timeout' | 'screen' | 'post' | 'pause' | 'camera' | 'replay';
export const ACTIONS: { id: Action; label: string }[] = [
  { id: 'up', label: 'Move up' }, { id: 'down', label: 'Move down' }, { id: 'left', label: 'Move left' }, { id: 'right', label: 'Move right' },
  { id: 'sprint', label: 'Sprint (Turbo)' }, { id: 'shoot', label: 'Shoot (hold, release at the top) / Jump-Block on D' },
  { id: 'pass', label: 'Chest pass / Switch player on D' }, { id: 'bounce', label: 'Bounce pass / Steal on D' }, { id: 'lob', label: 'Lob pass' },
  { id: 'move', label: 'Dribble move (direction picks the move)' }, { id: 'switch', label: 'Switch player' }, { id: 'steal', label: 'Steal' },
  { id: 'jump', label: 'Jump / Block' }, { id: 'timeout', label: 'Call timeout' }, { id: 'screen', label: 'Call pick-and-roll' }, { id: 'post', label: 'Post / Hook modifier' },
  { id: 'pause', label: 'Pause' }, { id: 'camera', label: 'Cycle camera' }, { id: 'replay', label: 'Instant replay' },
];

/** Bindings: keyboard codes and standard-gamepad button indices per action. */
export interface Bindings { keys: Record<Action, string[]>; pad: Record<Action, number[]> }

/** Default bindings (documented in docs/game/controls.md). */
export function defaultBindings(): Bindings {
  return {
    keys: {
      up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
      sprint: ['ShiftLeft', 'ShiftRight'], shoot: ['Space'], pass: ['KeyJ'], bounce: ['KeyK'], lob: ['KeyU'], move: ['KeyL'],
      switch: ['KeyQ'], steal: ['KeyE'], jump: ['KeyF'], timeout: ['KeyT'], screen: ['KeyR'], post: ['KeyG'],
      pause: ['Escape', 'KeyP'], camera: ['KeyC'], replay: ['KeyV'],
    },
    // Standard mapping: 0 A/Cross, 1 B/Circle, 2 X/Square, 3 Y/Triangle, 4 LB/L1, 5 RB/R1, 6 LT/L2, 7 RT/R2, 8 View/Share, 9 Menu/Options, 12-15 d-pad.
    pad: {
      up: [12], down: [13], left: [14], right: [15], sprint: [7], shoot: [2], pass: [0], bounce: [1], lob: [3], move: [6],
      switch: [4], steal: [], jump: [], timeout: [8], screen: [5], post: [], pause: [9], camera: [], replay: [],
    },
  };
}

const STORE = 'ih27.bindings';

/** Live input state. */
export class Input {
  bindings: Bindings;
  private down = new Set<string>();
  private pressed = new Set<string>(); // one-step presses from the test hook
  private prevActions = new Set<Action>();
  private now = new Set<Action>();
  padName = '';
  /** On-screen touch controls while a match is on a touch device (null otherwise). */
  touch: TouchControls | null = null;
  stickDead = 0.18;
  /** Set when a remap is listening: next key or button press is captured. */
  capture: ((code: string | number) => void) | null = null;

  constructor(target: Window = window) {
    this.bindings = Input.load();
    target.addEventListener('keydown', e => {
      if (this.capture) { e.preventDefault(); const c = this.capture; this.capture = null; c(e.code); return; }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      this.down.add(e.code);
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    });
    target.addEventListener('keyup', e => this.down.delete(e.code));
    target.addEventListener('blur', () => this.down.clear());
  }

  /** Loads saved bindings (falls back to defaults, filling missing actions). */
  static load(): Bindings {
    const d = defaultBindings();
    try {
      const raw = localStorage.getItem(STORE);
      if (!raw) return d;
      const b = JSON.parse(raw) as Bindings;
      for (const a of Object.keys(d.keys) as Action[]) { b.keys[a] ??= d.keys[a]; b.pad[a] ??= d.pad[a]; }
      return b;
    } catch { return d; }
  }
  /** Saves bindings. */
  save(): void { try { localStorage.setItem(STORE, JSON.stringify(this.bindings)); } catch { /* storage may be blocked */ } }
  /** Restores defaults. */
  reset(): void { this.bindings = defaultBindings(); this.save(); }

  /** Test hook: hold or release a key. */
  hold(code: string, on: boolean): void { if (on) this.down.add(code); else this.down.delete(code); }
  /** Test hook: key down for one poll. */
  press(code: string): void { this.pressed.add(code); }

  private pad(): Gamepad | null {
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) if (p && p.connected) { this.padName = p.id; return p; }
    this.padName = ''; return null;
  }

  /** Polls once per frame; returns actions now held. */
  poll(): { held: Set<Action>; edge: (a: Action) => boolean; stick: [number, number]; stick2: [number, number] } {
    this.prevActions = this.now; this.now = new Set();
    const pad = this.pad();
    if (this.capture && pad) { const i = pad.buttons.findIndex(b => b.pressed); if (i >= 0) { const c = this.capture; this.capture = null; c(i); } }
    for (const a of Object.keys(this.bindings.keys) as Action[]) {
      if (this.bindings.keys[a].some(k => this.down.has(k) || this.pressed.has(k))) this.now.add(a);
      if (pad && this.bindings.pad[a].some(i => pad.buttons[i]?.pressed)) this.now.add(a);
    }
    this.pressed.clear();
    const tc = this.touch;
    if (tc) { for (const a of tc.held) this.now.add(a); for (const a of tc.taps()) this.now.add(a); }
    let sx = (this.now.has('right') ? 1 : 0) - (this.now.has('left') ? 1 : 0);
    let sy = (this.now.has('up') ? 1 : 0) - (this.now.has('down') ? 1 : 0);
    let rx = 0, ry = 0;
    if (pad) {
      const ax = pad.axes[0] ?? 0, ay = pad.axes[1] ?? 0;
      if (Math.hypot(ax, ay) > this.stickDead) { sx = ax; sy = -ay; }
      const bx = pad.axes[2] ?? 0, by = pad.axes[3] ?? 0;
      if (Math.hypot(bx, by) > 0.4) { rx = bx; ry = -by; }
    }
    if (tc && (tc.stick[0] || tc.stick[1])) { sx = tc.stick[0]; sy = tc.stick[1]; }
    const m = Math.hypot(sx, sy); if (m > 1) { sx /= m; sy /= m; }
    const prev = this.prevActions, now = this.now;
    return { held: now, edge: (a: Action) => now.has(a) && !prev.has(a), stick: [sx, sy], stick2: [rx, ry] };
  }

  /**
   * Builds the engine's UserInput, rotating the stick into court space by camera yaw. On
   * defence the offence buttons double as switch / steal / jump, like most basketball games.
   */
  toUser(p: ReturnType<Input['poll']>, camYaw: number, offense: boolean): UserInput {
    const u = noInput();
    const [sx, sy] = p.stick;
    // Camera forward on the floor = (cos yaw, sin yaw); screen-right = (-sin yaw, cos yaw).
    const fx = Math.cos(camYaw), fz = Math.sin(camYaw);
    const rx = -fz, rz = fx;
    u.mx = fx * sy + rx * sx; u.mz = fz * sy + rz * sx;
    const h = p.held;
    u.sprint = h.has('sprint'); u.post = h.has('post');
    if (offense) {
      u.shoot = h.has('shoot'); u.pass = h.has('pass'); u.bounce = h.has('bounce'); u.lob = h.has('lob'); u.moveBtn = h.has('move');
      u.screen = h.has('screen'); u.switchP = h.has('switch'); u.jump = h.has('jump');
    } else {
      u.switchP = h.has('switch') || h.has('pass'); u.steal = h.has('steal') || h.has('bounce'); u.jump = h.has('jump') || h.has('shoot');
    }
    u.timeout = h.has('timeout');
    return u;
  }
}
