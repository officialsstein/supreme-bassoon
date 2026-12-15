// Commentary and PA lines built from match events. All text is original and generic: the
// commentator and PA announcer are fictional, no real broadcaster or reporter is quoted.
import type { Match } from '../match/engine';
import type { MatchEvent, MP } from '../match/types';

/** A line for the HUD caption and (optionally) speech. */
export interface Line { text: string; voice: 'pa' | 'commentary'; priority: number }

const pick = <T>(a: readonly T[], seed: number): T => a[Math.abs(seed) % a.length];

/** Turns events into commentary/PA lines. */
export class Commentary {
  private n = 0;
  constructor(private m: Match) {}

  private who(pid: string): MP | undefined { return this.m.players.find(p => p.p.id === pid); }
  private school(team: 0 | 1): string { return this.m.teams[team].setup.school.name; }

  /** Pregame PA introductions (starting lineups). */
  intro(): Line[] {
    const out: Line[] = [];
    const h = this.m.cfg.home.school, a = this.m.cfg.away.school;
    out.push({ text: `Good evening and welcome to ${h.venue.name} for tonight's varsity matchup between the ${a.name} ${a.mascot} and your ${h.name} ${h.mascot}!`, voice: 'pa', priority: 3 });
    out.push({ text: `Please rise for the national anthem.`, voice: 'pa', priority: 1 });
    for (const t of [1, 0] as const) {
      const team = this.m.teams[t];
      out.push({ text: `${t === 1 ? 'And now, the starting lineup for the visiting' : 'And now... your starting lineup for the'} ${team.setup.school.mascot}!`, voice: 'pa', priority: 2 });
      for (const p of team.onc) out.push({ text: `At ${p.p.pos === 'PG' || p.p.pos === 'SG' ? 'guard' : p.p.pos === 'C' ? 'center' : 'forward'}, a ${({ 9: 'freshman', 10: 'sophomore', 11: 'junior', 12: 'senior' } as Record<number, string>)[p.p.grade]}, number ${p.p.number}, ${p.p.first} ${p.p.last}!`, voice: 'pa', priority: 1 });
    }
    return out;
  }

  /** Lines for this frame's events (usually zero or one). */
  lines(evs: MatchEvent[]): Line[] {
    const out: Line[] = [];
    const s = (this.n++) * 7919;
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
