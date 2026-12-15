// In-game HUD: broadcast scorebug, shot meter over the shooter, play-by-play ticker,
// commentary captions, lower-third graphics, controls hint and the debug/performance overlay.
// Display only: reads the Match and never changes it.
import * as THREE from 'three';
import type { Match } from '../match/engine';
import { ordinal } from '../audio/commentary';
import { abbrev, onColor } from '../render/textures';
import { teamPoints } from '../sim/stats';
import { h, mount } from './dom';

/** HUD layer for one match. */
export class Hud {
  readonly root = h('div', { id: 'hud' });
  private bug = h('div', { class: 'scorebug' });
  private ticker = h('div', { class: 'ticker' });
  private caption = h('div', { class: 'caption hidden' });
  private lower = h('div', { class: 'lower3 hidden' });
  private meter = h('div', { class: 'meter hidden' }, h('b'), h('i'));
  private feedback = h('div', { class: 'feedback hidden' });
  private hint = h('div', { class: 'hint' });
  readonly debug = h('div', { class: 'debug hidden' });
  private replayTag = h('div', { class: 'replay-tag hidden' }, 'REPLAY');
  private capT = 0; private lowT = 0; private fbT = 0; private lastPbp = -1; private bugKey = '';
  private v = new THREE.Vector3();

  constructor(private m: Match, showHint: boolean) {
    this.root.append(this.bug, this.ticker, this.caption, this.lower, this.meter, this.feedback, this.hint, this.debug, this.replayTag);
    this.hint.innerHTML = '<kbd>WASD</kbd> move · <kbd>Shift</kbd> sprint · <kbd>Space</kbd> shoot (hold/release) · <kbd>J</kbd> pass · <kbd>K</kbd> bounce · <kbd>U</kbd> lob · <kbd>L</kbd> dribble move · <kbd>R</kbd> call PnR<br>Defense: <kbd>J/Q</kbd> switch · <kbd>K/E</kbd> steal · <kbd>Space/F</kbd> jump · <kbd>T</kbd> timeout · <kbd>C</kbd> camera · <kbd>V</kbd> replay · <kbd>Esc</kbd> pause';
    if (!showHint) this.hint.classList.add('hidden');
  }

  /** Shows a commentary caption. */
  say(text: string): void { this.caption.textContent = text; this.caption.classList.remove('hidden'); this.capT = 3.5; }
  /** Shows a lower-third graphic. */
  lowerThird(title: string, sub: string, sec = 4): void { mount(this.lower, h('div', { class: 't' }, title), h('div', { class: 's' }, sub)); this.lower.classList.remove('hidden'); this.lowT = sec; }
  /** Shows shot-timing feedback above the shooter. */
  timing(text: string, good: boolean): void { this.feedback.textContent = text; this.feedback.style.color = good ? '#3ddc84' : '#ff8a5d'; this.feedback.classList.remove('hidden'); this.fbT = 1.2; }
  /** Replay banner on/off. */
  setReplay(on: boolean): void { this.replayTag.classList.toggle('hidden', !on); }
  /** Toggles the controls hint. */
  toggleHint(): void { this.hint.classList.toggle('hidden'); }

  /** Per-frame refresh. */
  update(dt: number, cam: THREE.Camera, ctrlId: string | null, w: number, hgt: number): void {
    const m = this.m;
    // Scorebug (rebuild only when something visible changes).
    const [hs, as] = [teamPoints(m.box.teams[0]), teamPoints(m.box.teams[1])];
    const per = m.period > m.rules.periods ? (m.period - m.rules.periods > 1 ? `${m.period - m.rules.periods}OT` : 'OT') : ordinal(m.period);
    const clk = m.phase === 'final' ? 'FINAL' : m.clock >= 60 ? `${Math.floor(m.clock / 60)}:${String(Math.floor(m.clock % 60)).padStart(2, '0')}` : m.clock.toFixed(1);
    const sc = m.rules.shot_clock > 0 && m.phase !== 'final' ? String(Math.ceil(m.shotClock)) : '';
    const bonus = (t: 0 | 1): string => { const f = m.teams[1 - t].fouls; return f >= m.rules.double_bonus_at ? (m.rules.bonus_mode === 'oneAndOne' ? 'DBL BONUS' : 'BONUS') : f >= m.rules.bonus_at ? 'BONUS' : ''; };
    const key = `${hs}|${as}|${per}|${clk}|${sc}|${m.teams[0].timeouts}|${m.teams[1].timeouts}|${bonus(0)}|${bonus(1)}|${m.poss}|${m.teams[0].fouls}|${m.teams[1].fouls}`;
    if (key !== this.bugKey) {
      this.bugKey = key;
      const team = (t: 0 | 1, pts: number): HTMLElement => {
        const s = m.teams[t].setup.school;
        const col = s.colors.primary, fg = onColor(col, s.colors.secondary);
        return h('div', { class: 'tm', style: `background:${col};color:${fg}` },
          h('div', null, h('span', { class: 'ab' }, `${m.poss === t ? '◂ ' : ''}${abbrev(s)}`)),
          h('div', { class: 'meta' }, h('span', { class: 'to' }, '●'.repeat(Math.max(0, m.teams[t].timeouts))), h('span', null, `FOULS ${m.teams[t].fouls}`), h('span', { class: 'bonus' }, bonus(t))),
          h('span', { class: 'pts' }, pts));
      };
      mount(this.bug, team(1, as), team(0, hs), h('div', { class: 'clk' }, h('b', null, clk), h('small', null, m.phase === 'final' ? '' : per)), sc ? h('div', { class: 'sc' }, sc) : null);
    }
    // Ticker: last 4 PBP lines.
    if (m.pbp.length !== this.lastPbp) {
      this.lastPbp = m.pbp.length;
      mount(this.ticker, m.pbp.slice(-4).map(l => {
        const col = l.team === 0 ? m.cfg.home.school.colors.primary : l.team === 1 ? m.cfg.away.school.colors.primary : '#666';
        return h('div', { style: `border-left-color:${col}` }, `${ordinal(l.period)} ${l.clock >= 60 ? `${Math.floor(l.clock / 60)}:${String(Math.floor(l.clock % 60)).padStart(2, '0')}` : l.clock.toFixed(1)} — ${l.text}`);
      }));
    }
    // Shot meter over the controlled shooter.
    const c = ctrlId ? m.players.find(p => p.p.id === ctrlId) : undefined;
    if (c && m.cfg.shotMeter && (c.act === 'shoot' || c.act === 'ft') && c.user) {
      const kind = c.act === 'ft' ? 'ft' : 'jumper';
      const ideal = m.idealRelease(c, kind), win = m.k.shooting.timing_window * m.cfg.timingWindowMul;
      const full = ideal * 1.45;
      const fill = Math.min(1, c.actT / full);
      this.v.set(c.x, c.y + c.heightFt + 1.2, c.z).project(cam);
      const sx = (this.v.x * 0.5 + 0.5) * w, sy = (-this.v.y * 0.5 + 0.5) * hgt;
      this.meter.style.left = `${sx + 26}px`; this.meter.style.top = `${sy - 60}px`;
      const lo = (ideal - win) / full, hi = (ideal + win) / full;
      const b = this.meter.firstChild as HTMLElement, i = this.meter.lastChild as HTMLElement;
      b.style.bottom = `${lo * 100}%`; b.style.height = `${(hi - lo) * 100}%`;
      i.style.height = `${fill * 100}%`;
      this.meter.classList.remove('hidden');
      this.feedback.style.left = `${sx - 30}px`; this.feedback.style.top = `${sy - 90}px`;
    } else this.meter.classList.add('hidden');
    // Timers.
    if ((this.capT -= dt) <= 0) this.caption.classList.add('hidden');
    if ((this.lowT -= dt) <= 0) this.lower.classList.add('hidden');
    if ((this.fbT -= dt) <= 0) this.feedback.classList.add('hidden');
  }
}
