// In-game HUD: broadcast scorebug, shot meter over the shooter, play-by-play ticker,
// commentary captions, lower-third graphics, controls hint and the debug/performance overlay.
// Display only: reads the Match and never changes it.
import * as THREE from 'three';
import type { Match } from '../match/engine';
import { ordinal } from '../audio/commentary';
import type { PregameCtx } from '../audio/commentary';
import type { School } from '../data/db';
import { logoUrl } from '../render/logos';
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
  private pulse = h('div', { class: 'pulse' }, h('span', null, 'STADIUM PULSE'), h('div', { class: 'bar' }, h('i')), h('b'));
  private card = h('div', { class: 'matchup hidden' });
  private live = h('div', { class: 'live' }, h('span', { class: 'dot' }), 'LIVE', h('small', null, 'HARDWOOD LIVE · local stream'));
  /** Match time (s) at which the pregame card hides. */
  private cardT = 0; private pulseShown = -1;
  private pre: PregameCtx = {};
  private capT = 0; private lowT = 0; private fbT = 0; private lastPbp = -1; private bugKey = '';
  private v = new THREE.Vector3();

  /**
   * @param style 'tv' = broadcast scorebug at the bottom; 'stream' = a local high-school
   *   livestream look (compact bug top-left, LIVE tag, records on the bug)
   */
  constructor(private m: Match, showHint: boolean, style: 'tv' | 'stream' = 'tv') {
    this.root.classList.toggle('stream', style === 'stream');
    this.root.append(this.bug, this.pulse, this.card, this.live, this.ticker, this.caption, this.lower, this.meter, this.feedback, this.hint, this.debug, this.replayTag);
    this.hint.innerHTML = '<kbd>WASD</kbd> move · <kbd>Shift</kbd> sprint · <kbd>Space</kbd> shoot (hold/release) · <kbd>J</kbd> pass · <kbd>K</kbd> bounce · <kbd>U</kbd> lob · <kbd>L</kbd> dribble move · <kbd>R</kbd> call PnR<br>Defense: <kbd>J/Q</kbd> switch · <kbd>K/E</kbd> steal · <kbd>Space/F</kbd> jump · <kbd>T</kbd> timeout · <kbd>C</kbd> camera · <kbd>V</kbd> replay · <kbd>Esc</kbd> pause';
    if (!showHint) this.hint.classList.add('hidden');
  }

  /** Record shown for a school: dynasty record if given, else the documented 2026-27 record. */
  private recordOf(s: School): string {
    return this.pre.records?.[s.id] ?? (this.pre.documented === false ? '' : s.record?.['2026-27']?.overall.replace(/-0$/, '') ?? '');
  }

  /** Pregame matchup card: logos (local pack) or colour marks, records, ranks, title counts. */
  matchup(ctx: PregameCtx = {}): void {
    this.pre = ctx; this.bugKey = '';
    const side = (s: School): HTMLElement => {
      const url = logoUrl(s.id), r = this.recordOf(s), rk = this.pre.records ? null : s.record?.['2026-27'];
      const t = s.ihsa?.state_titles.length ?? 0;
      return h('div', { class: 'side', style: `--c:${s.colors.primary}` },
        url ? h('img', { src: url, alt: '' }) : h('div', { class: 'mark', style: `background:${s.colors.primary};color:${onColor(s.colors.primary, s.colors.secondary)}` }, abbrev(s)),
        h('div', { class: 'nm' }, s.name), h('div', { class: 'ms' }, s.mascot),
        h('div', { class: 'st' }, [r ? `${r}` : '', rk ? `IL #${rk.state_rank}` : '', t ? `${t} state title${t > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ')));
    };
    const { home, away } = this.m.cfg;
    mount(this.card, side(away.school), h('div', { class: 'vs' }, 'at'), side(home.school),
      !this.pre.records ? h('div', { class: 'src' }, 'Records and ranks as listed by MaxPreps (2026-27, in progress); titles from IHSA records.') : null);
    this.card.classList.remove('hidden'); this.cardT = this.m.time + 6;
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
  private clkKey = ''; private clkEl: HTMLElement | null = null; private scEl: HTMLElement | null = null;
  private logos: (HTMLImageElement | null | undefined)[] = [undefined, undefined];
  /** One decoded logo image per side, reused across scorebug rebuilds (no re-decode on every basket). */
  private logoImg(t: 0 | 1, id: string): HTMLImageElement | null {
    if (this.logos[t] === undefined) { const u = logoUrl(id); this.logos[t] = u ? h('img', { class: 'lg', src: u, alt: '' }) as HTMLImageElement : null; }
    return this.logos[t]!;
  }

  update(dt: number, cam: THREE.Camera, ctrlId: string | null, w: number, hgt: number): void {
    const m = this.m;
    // Scorebug (rebuild only when something visible changes).
    const [hs, as] = [teamPoints(m.box.teams[0]), teamPoints(m.box.teams[1])];
    const per = m.period > m.rules.periods ? (m.period - m.rules.periods > 1 ? `${m.period - m.rules.periods}OT` : 'OT') : ordinal(m.period);
    const clk = m.phase === 'final' ? 'FINAL' : m.clock >= 60 ? `${Math.floor(m.clock / 60)}:${String(Math.floor(m.clock % 60)).padStart(2, '0')}` : m.clock.toFixed(1);
    const sc = m.rules.shot_clock > 0 && m.phase !== 'final' ? String(Math.ceil(m.shotClock)) : '';
    const bonus = (t: 0 | 1): string => { const f = m.teams[1 - t].fouls; return f >= m.rules.double_bonus_at ? (m.rules.bonus_mode === 'oneAndOne' ? 'DBL BONUS' : 'BONUS') : f >= m.rules.bonus_at ? 'BONUS' : ''; };
    // The clock ticks in place; the rest is rebuilt only when it changes (logo images are reused).
    const clkKey = `${clk}|${sc}`;
    if (clkKey !== this.clkKey && this.clkEl) {
      this.clkKey = clkKey; this.clkEl.textContent = clk;
      if (this.scEl) this.scEl.textContent = sc;
    }
    const key = `${hs}|${as}|${per}|${clk === 'FINAL' ? 'F' : ''}|${sc ? 1 : 0}|${m.teams[0].timeouts}|${m.teams[1].timeouts}|${bonus(0)}|${bonus(1)}|${m.poss}|${m.teams[0].fouls}|${m.teams[1].fouls}`;
    if (key !== this.bugKey) {
      this.bugKey = key;
      const team = (t: 0 | 1, pts: number): HTMLElement => {
        const s = m.teams[t].setup.school;
        const col = s.colors.primary, fg = onColor(col, s.colors.secondary);
        return h('div', { class: 'tm', style: `background:${col};color:${fg}` },
          this.logoImg(t, s.id),
          h('div', null, h('span', { class: 'ab' }, `${m.poss === t ? '◂ ' : ''}${abbrev(s)}`), this.recordOf(s) ? h('small', { class: 'rec' }, this.recordOf(s)) : null),
          h('div', { class: 'meta' }, h('span', { class: 'to' }, '●'.repeat(Math.max(0, m.teams[t].timeouts))), h('span', null, `FOULS ${m.teams[t].fouls}`), h('span', { class: 'bonus' }, bonus(t))),
          h('span', { class: 'pts' }, pts));
      };
      this.clkEl = h('b', null, clk); this.scEl = sc ? h('div', { class: 'sc' }, sc) : null; this.clkKey = clkKey;
      mount(this.bug, team(1, as), team(0, hs), h('div', { class: 'clk' }, this.clkEl, h('small', null, m.phase === 'final' ? '' : per)), this.scEl);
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
    // Stadium pulse meter (home crowd energy), redrawn in 2% steps.
    const pv = Math.round(m.pulse.level * 50);
    if (pv !== this.pulseShown) {
      this.pulseShown = pv;
      const hs = m.cfg.home.school, bar = this.pulse.querySelector('i') as HTMLElement;
      bar.style.width = `${pv * 2}%`; bar.style.background = hs.colors.primary === '#FFFFFF' ? hs.colors.secondary : hs.colors.primary;
      this.pulse.classList.toggle('roar', m.pulse.roaring());
      (this.pulse.lastChild as HTMLElement).textContent = m.pulse.roaring() ? 'ROCKING' : m.pulse.chanting() ? 'LOUD' : '';
      this.pulse.classList.toggle('hidden', !!m.cfg.neutral);
    }
    // Timers.
    if (this.cardT > 0 && m.time > this.cardT) { this.cardT = 0; this.card.classList.add('hidden'); }
    if ((this.capT -= dt) <= 0) this.caption.classList.add('hidden');
    if ((this.lowT -= dt) <= 0) this.lower.classList.add('hidden');
    if ((this.fbT -= dt) <= 0) this.feedback.classList.add('hidden');
  }
}
