// Commentary and PA lines built from match events. All text is original and generic: the
// commentator and PA announcer are fictional, no real broadcaster or reporter is quoted.
import type { Match } from '../match/engine';
import type { MatchEvent, MP } from '../match/types';
import type { SpokenLine } from './announcer';

/** Optional pregame context: a game label, and dynasty records that replace the documented ones. */
export interface PregameCtx { label?: string; records?: Record<string, string>; documented?: boolean }

const GRADE: Record<number, string> = { 9: 'freshman', 10: 'sophomore', 11: 'junior', 12: 'senior' };
/** "12-18" -> "12 and 18", the way a caller reads a record (TTS would say "12 minus 18"). */
function recWords(r: string): string { const [w, l] = r.split('-'); return `${w} and ${l}`; }
/** "2021-22 4A" -> "2022". */
function titleYear(t: string): string { const season = t.split(' ')[0]; return season.includes('-') ? String(Number(season.slice(0, 4)) + 1) : season; }

/** A line for the HUD caption and (optionally) speech. */
export interface Line { text: string; voice: 'pa' | 'commentary'; priority: number }

const pick = <T>(a: readonly T[], seed: number): T => a[Math.abs(seed) % a.length];

/** Turns events into commentary/PA lines. */
export class Commentary {
  private n = 0;
  private roared = false;
  constructor(private m: Match) {}

  private who(pid: string): MP | undefined { return this.m.players.find(p => p.p.id === pid); }
  private school(team: 0 | 1): string { return this.m.teams[team].setup.school.name; }

  /**
   * The pregame show, paced for speech: the caller's overview (records, rankings, history from
   * documented sources or the dynasty), the PA welcome, then both starting lineups called one
   * player at a time, visitors first.
   */
  intro(ctx: PregameCtx = {}): SpokenLine[] {
    const out: SpokenLine[] = [];
    const h = this.m.cfg.home.school, a = this.m.cfg.away.school;
    const where = this.m.cfg.neutral ? 'the state finals in Champaign' : h.venue.name;
    out.push(...this.overview(ctx));
    out.push({ text: this.m.cfg.neutral ? `Good evening, and welcome to ${where}.` : `Good evening, and welcome to ${where}, home of the ${h.mascot}!`, voice: 'pa', gap: 500 });
    out.push({ text: `Tonight's varsity matchup: the ${a.name} ${a.mascot}... and the ${h.name} ${h.mascot}!`, voice: 'pa', gap: 900 });
    out.push({ text: 'Please rise and remove your caps for the national anthem.', voice: 'pa', gap: 1200 });
    for (const t of [1, 0] as const) {
      const team = this.m.teams[t], sc = team.setup.school;
      const home = t === 0 && !this.m.cfg.neutral;
      out.push({ text: home ? `And now... the starting lineup for YOUR ${sc.name} ${sc.mascot}!` : `And now, the starting lineup for the ${t === 1 && !this.m.cfg.neutral ? 'visiting ' : ''}${sc.name} ${sc.mascot}.`, voice: 'pa', gap: home ? 1100 : 600, rate: home ? 0.95 : 1 });
      team.onc.forEach((p, i) => {
        const pos = p.p.pos === 'PG' || p.p.pos === 'SG' ? 'guard' : p.p.pos === 'C' ? 'center' : 'forward';
        const ht = `${Math.floor(p.p.heightIn / 12)}-${p.p.heightIn % 12}`;
        const yr = GRADE[p.p.grade] ?? 'senior';
        out.push({ text: `At ${pos}, a ${ht} ${yr}... number ${p.p.number}...`, voice: 'pa', gap: 150, rate: home ? 0.95 : 1 });
        out.push({ text: home ? `${p.p.first}... ${p.p.last.toUpperCase()}!` : `${p.p.first} ${p.p.last}.`, voice: 'pa', gap: home ? (i === 4 ? 1300 : 800) : 450, rate: home ? 0.85 : 1, pitch: home ? 1.08 : 1 });
      });
    }
    out.push({ text: 'Officials, coaches, captains... let\'s play some basketball!', voice: 'pa', gap: 300 });
    return out;
  }

  /** The caller's scene-setter: records, rankings and program history. Facts only, with their source named. */
  overview(ctx: PregameCtx = {}): SpokenLine[] {
    const out: SpokenLine[] = [];
    const h = this.m.cfg.home.school, a = this.m.cfg.away.school;
    out.push({ text: ctx.label ? `${ctx.label}. ${a.name} at ${h.name}.` : `${a.name} at ${h.name}, Class ${h.classification}${h.conference === a.conference ? `, ${h.conference} play` : ''}.`, voice: 'commentary', gap: 400 });
    for (const s of [a, h]) {
      const dyn = ctx.records?.[s.id];
      const doc = s.record?.['2026-27'];
      if (dyn) out.push({ text: `${s.name} comes in at ${recWords(dyn)}.`, voice: 'commentary', gap: 300 });
      else if (doc && ctx.documented !== false) out.push({ text: `MaxPreps lists ${s.name} at ${recWords(doc.overall.replace(/-0$/, ''))} so far in 2026-27, number ${doc.state_rank} in their Illinois rankings.`, voice: 'commentary', gap: 300 });
      const last = s.record?.['2025-26'];
      if (!dyn && last && ctx.documented !== false) out.push({ text: `Last season they went ${recWords(last.overall.replace(/-0$/, ''))}.`, voice: 'commentary', gap: 250 });
      const titles = s.ihsa?.state_titles ?? [];
      if (titles.length) out.push({ text: `${s.name} owns ${titles.length === 1 ? 'an IHSA state title' : `${titles.length} IHSA state titles`}, most recently in ${titleYear(titles[titles.length - 1])}.`, voice: 'commentary', gap: 300 });
      else if ((s.ihsa?.state_trophies ?? 0) > 0) out.push({ text: `${s.name} has brought home ${s.ihsa!.state_trophies} state ${s.ihsa!.state_trophies === 1 ? 'trophy' : 'trophies'}.`, voice: 'commentary', gap: 300 });
    }
    if (this.m.cfg.rivalry > 0.5) out.push({ text: 'And these two do not like each other. Rivalry night.', voice: 'commentary', gap: 500 });
    return out;
  }

  /** Lines for this frame's events (usually zero or one). */
  lines(evs: MatchEvent[]): Line[] {
    const out: Line[] = [];
    const s = (this.n++) * 7919;
    // Stadium pulse: call it when the building comes alive (once per surge).
    const roar = this.m.pulse.roaring() && !this.m.cfg.neutral;
    if (roar && !this.roared) out.push({ text: pick([`Listen to this place! ${this.m.cfg.home.school.mascot} fans are on their feet.`, `The student section is going crazy.`, `You can feel the floor shaking in here.`, `That's as loud as it's been all night.`], s), voice: 'commentary', priority: 2 });
    if (this.m.pulse.level < this.m.pulse.currentFloor() + 0.1) this.roared = false; else if (roar) this.roared = true;
    for (const e of evs) {
      switch (e.t) {
        case 'score': {
          const p = this.who(e.pid); if (!p) break;
          const nm = `${p.p.first} ${p.p.last}`;
          if (e.dunk) out.push({ text: pick([`${nm} throws it DOWN!`, `Oh! ${nm} with the slam!`, `${nm} rises and finishes with authority!`], s), voice: 'commentary', priority: 3 });
          else if (e.three) out.push({ text: pick([`${nm} from downtown... got it!`, `${nm} buries the three!`, `Splash! ${nm} from deep.`, `${nm} drills it from beyond the arc.`], s), voice: 'commentary', priority: e.clutch ? 3 : 2 });
          else if (e.and1) out.push({ text: `And one! ${nm} scores through the contact.`, voice: 'commentary', priority: 3 });
          else if (e.kind === 'ft') break;
          else out.push({ text: pick([`${nm} scores.`, `${nm} finishes at the rim.`, `Bucket for ${nm}.`, `${nm} knocks it down.`], s), voice: 'commentary', priority: 1 });
          if (e.clutch) out.push({ text: `What a moment here in ${this.m.cfg.home.school.venue.name}!`, voice: 'commentary', priority: 3 });
          // PA scoring call (home team only, the way most high-school PAs do it).
          if (e.team === 0 && e.kind !== 'ft') out.push({ text: `${e.three ? 'Three points' : 'Bucket'} for number ${p.p.number}, ${p.p.last}!`, voice: 'pa', priority: 1 });
          break;
        }
        case 'block': { const p = this.who(e.pid); if (p) out.push({ text: pick([`Rejected by ${p.p.last}!`, `${p.p.last} with the block!`, `Get that out of here! ${p.p.last}!`], s), voice: 'commentary', priority: 2 }); break; }
        case 'steal': { const p = this.who(e.pid); if (p) out.push({ text: pick([`Picked off by ${p.p.last}.`, `${p.p.last} jumps the passing lane.`, `Steal, ${p.p.last}.`], s), voice: 'commentary', priority: 2 }); break; }
        case 'foul': { const p = this.who(e.pid); if (p) out.push({ text: `Foul on number ${p.p.number}, ${p.p.last}${p.fouls >= 4 ? `, that's ${p.fouls}` : ''}.`, voice: 'pa', priority: p.fouls >= 4 ? 2 : 1 }); break; }
        case 'timeout': out.push({ text: `Timeout, ${this.school(e.team)}.`, voice: 'pa', priority: 2 }); break;
        case 'sub': { const p = this.who(e.inId); if (p) out.push({ text: `Now entering the game for ${this.school(e.team)}, number ${p.p.number}, ${p.p.last}.`, voice: 'pa', priority: 0 }); break; }
        case 'run': if (e.pts >= 8) out.push({ text: `That's a ${e.pts}-0 run for ${this.school(e.team)}.`, voice: 'commentary', priority: 2 }); break;
        case 'period': if (e.ended) out.push({ text: e.period === this.m.rules.periods / 2 ? `That will do it for the first half.` : `End of the ${ordinal(e.period)}.`, voice: 'commentary', priority: 2 }); break;
        case 'final': {
          const [h, a] = this.m.score(); const w = h > a ? 0 : 1;
          out.push({ text: `Final here tonight: ${this.school(w)} ${Math.max(h, a)}, ${this.school((1 - w) as 0 | 1)} ${Math.min(h, a)}.`, voice: 'commentary', priority: 3 });
          break;
        }
        case 'violation': out.push({ text: e.kind === 'shot clock' ? 'Shot clock violation.' : `Whistle: ${e.kind}.`, voice: 'commentary', priority: 1 }); break;
        default: break;
      }
    }
    return out;
  }
}

/** 1st, 2nd, 3rd... */
export function ordinal(n: number): string { const s = ['th', 'st', 'nd', 'rd']; const v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
