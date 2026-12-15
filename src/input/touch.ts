// On-screen touch controls for phones and tablets: a floating joystick on the left half of the
// screen (it appears where the thumb lands; pushing it to the rim sprints) and a thumb cluster of
// buttons on the right whose labels follow the situation (Shoot / Pass / Bounce / Lob / Move on
// offence, Block / Switch / Steal on defence). They feed the same Action set as keys and
// gamepads (input.ts), so the match code does not know a touch screen exists.
import type { Action } from './input';

/** Layout and feel options (Settings → Controls). */
export interface TouchOptions { size: number; opacity: number; haptics: boolean; leftHanded: boolean }

interface Btn { el: HTMLElement; off: Action; def: Action; offLabel: string; defLabel: string; id: number | null }

/** True on devices whose main pointer is a finger. */
export function isTouchDevice(): boolean {
  return typeof matchMedia !== 'undefined' && (matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints ?? 0) > 1 && matchMedia('(hover: none)').matches);
}

/** Touch joystick + buttons. Read `held`, `stick` and `taps()` once per poll. */
export class TouchControls {
  readonly root: HTMLElement;
  /** Actions currently held by a finger. */
  readonly held = new Set<Action>();
  /** Stick in -1..1 (x right, y up). */
  stick: [number, number] = [0, 0];
  private tapped = new Set<Action>();
  private btns: Btn[] = [];
  private stickId: number | null = null; private ox = 0; private oy = 0;
  private base: HTMLElement; private knob: HTMLElement;
  private offense = true;
  /** Fraction of the stick radius past which the player sprints. */
  static readonly SPRINT_AT = 0.9;

  constructor(private opt: TouchOptions, onSystem: (a: 'pause' | 'camera' | 'replay' | 'timeout') => void) {
    const el = (tag: string, cls: string, text = ''): HTMLElement => { const e = document.createElement(tag); e.className = cls; e.textContent = text; return e; };
    this.root = el('div', `tctl${opt.leftHanded ? ' lefty' : ''}`);
    this.root.style.setProperty('--ts', String(opt.size)); this.root.style.setProperty('--to', String(opt.opacity));
    const zone = el('div', 'tzone');
    this.base = el('div', 'tstick'); this.knob = el('div', 'tknob'); this.base.append(this.knob);
    zone.append(this.base);
    const cluster = el('div', 'tcluster');
    const mk = (cls: string, off: Action, def: Action, offLabel: string, defLabel: string): void => {
      const b: Btn = { el: el('div', `tbtn ${cls}`, offLabel), off, def, offLabel, defLabel, id: null };
      b.el.setAttribute('role', 'button'); b.el.setAttribute('aria-label', offLabel);
      this.btns.push(b); cluster.append(b.el);
    };
    mk('b-shoot', 'shoot', 'jump', 'Shoot', 'Block');
    mk('b-pass', 'pass', 'switch', 'Pass', 'Switch');
    mk('b-bounce', 'bounce', 'steal', 'Bounce', 'Steal');
    mk('b-lob', 'lob', 'sprint', 'Lob', 'Sprint');
    mk('b-move', 'move', 'sprint', 'Move', 'Sprint');
    mk('b-pnr', 'screen', 'switch', 'PnR', 'Switch');
    const sys = el('div', 'tsys');
    for (const [a, label] of [['pause', '❚❚'], ['camera', 'CAM'], ['replay', 'REP'], ['timeout', 'T/O']] as const) {
      const b = el('div', 'tsbtn', label); b.setAttribute('role', 'button'); b.setAttribute('aria-label', a);
      b.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); this.buzz(); onSystem(a); });
      sys.append(b);
    }
    this.root.append(zone, cluster, sys);

    // Joystick: the first finger in the zone sets the origin.
    zone.addEventListener('pointerdown', e => {
      if (this.stickId !== null) return;
      e.preventDefault(); zone.setPointerCapture?.(e.pointerId);
      this.stickId = e.pointerId; this.ox = e.clientX; this.oy = e.clientY;
      this.base.style.left = `${e.clientX}px`; this.base.style.top = `${e.clientY}px`; this.base.classList.add('on');
      this.moveStick(e.clientX, e.clientY);
    });
    zone.addEventListener('pointermove', e => { if (e.pointerId === this.stickId) { e.preventDefault(); this.moveStick(e.clientX, e.clientY); } });
    const endStick = (e: PointerEvent): void => {
      if (e.pointerId !== this.stickId) return;
      this.stickId = null; this.stick = [0, 0]; this.held.delete('sprint');
      this.knob.style.transform = ''; this.base.classList.remove('on'); this.base.style.left = ''; this.base.style.top = '';
    };
    zone.addEventListener('pointerup', endStick); zone.addEventListener('pointercancel', endStick);

    for (const b of this.btns) {
      b.el.addEventListener('pointerdown', e => {
        e.preventDefault(); e.stopPropagation(); b.el.setPointerCapture?.(e.pointerId);
        b.id = e.pointerId; const a = this.act(b); this.held.add(a); this.tapped.add(a); b.el.classList.add('on'); this.buzz();
      });
      const up = (e: PointerEvent): void => { if (e.pointerId !== b.id) return; b.id = null; this.held.delete(b.off); this.held.delete(b.def); b.el.classList.remove('on'); };
      b.el.addEventListener('pointerup', up); b.el.addEventListener('pointercancel', up);
    }
    // No long-press menus, text selection or browser gestures over the controls.
    this.root.addEventListener('contextmenu', e => e.preventDefault());
  }

  private act(b: Btn): Action { return this.offense ? b.off : b.def; }

  private moveStick(x: number, y: number): void {
    const R = 56 * this.opt.size;
    let dx = (x - this.ox) / R, dy = (y - this.oy) / R;
    const m = Math.hypot(dx, dy);
    if (m > 1) { dx /= m; dy /= m; }
    // Drag the origin along when the thumb runs well past the rim (no "dead" outer area).
    if (m > 1.6) { this.ox = x - dx * R * 1.6; this.oy = y - dy * R * 1.6; this.base.style.left = `${this.ox}px`; this.base.style.top = `${this.oy}px`; }
    const dead = 0.12;
    this.stick = Math.min(1, m) < dead ? [0, 0] : [dx, -dy];
    this.knob.style.transform = `translate(${dx * R}px, ${dy * R}px)`;
    if (m >= TouchControls.SPRINT_AT) this.held.add('sprint'); else if (!this.btns.some(b => b.id !== null && this.act(b) === 'sprint')) this.held.delete('sprint');
    this.base.classList.toggle('sprint', m >= TouchControls.SPRINT_AT);
  }

  private buzz(): void { if (this.opt.haptics && typeof navigator !== 'undefined' && navigator.vibrate) try { navigator.vibrate(8); } catch { /* optional */ } }

  /** Switches labels between offence and defence (call every poll). */
  setOffense(on: boolean): void {
    if (on === this.offense) return;
    this.offense = on;
    for (const b of this.btns) {
      b.el.textContent = on ? b.offLabel : b.defLabel; b.el.setAttribute('aria-label', b.el.textContent);
      if (b.id !== null) { this.held.delete(on ? b.def : b.off); this.held.add(this.act(b)); }
    }
    this.root.classList.toggle('def', !on);
  }

  /** Actions tapped since the last call (catches taps shorter than one frame). */
  taps(): Set<Action> { const t = this.tapped; this.tapped = new Set(); return t; }

  /** Shows or hides the controls (hidden in menus and replays). */
  show(on: boolean): void { this.root.classList.toggle('hidden', !on); if (!on) this.releaseAll(); }

  /** Lets go of everything (pause, blur). */
  releaseAll(): void {
    this.held.clear(); this.tapped.clear(); this.stick = [0, 0]; this.stickId = null;
    for (const b of this.btns) { b.id = null; b.el.classList.remove('on'); }
    this.knob.style.transform = ''; this.base.classList.remove('on', 'sprint');
  }

  /** Removes the controls from the page. */
  dispose(): void { this.root.remove(); }
}
