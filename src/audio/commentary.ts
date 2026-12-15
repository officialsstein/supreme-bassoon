// Commentary and PA lines built from match events. All text is original and generic: the
// commentator and PA announcer are fictional, no real broadcaster or reporter is quoted.
import type { Match } from '../match/engine';
import type { MatchEvent, MP } from '../match/types';
import type { SpokenLine } from './announcer';
import type { VoiceRole } from './voices';

/** Optional pregame context: a game label, and dynasty records that replace the documented ones. */
export interface PregameCtx { label?: string; records?: Record<string, string>; documented?: boolean }

const GRADE: Record<number, string> = { 9: 'freshman', 10: 'sophomore', 11: 'junior', 12: 'senior' };
/** "12-18" -> "12 and 18", the way a caller reads a record (TTS would say "12 minus 18"). */
function recWords(r: string): string { const [w, l] = r.split('-'); return `${w} and ${l}`; }
/** "2021-22 4A" -> "2022". */
function titleYear(t: string): string { const season = t.split(' ')[0]; return season.includes('-') ? String(Number(season.slice(0, 4)) + 1) : season; }

/** A line for the HUD caption and (optionally) speech. */
export interface Line { text: string; voice: VoiceRole; priority: number }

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
    out.push({ text: this.m.cfg.rivalry > 0.5 ? 'You can throw the records out tonight. Whoever handles the noise in this building wins it.' : 'For me, it comes down to who controls the glass and takes care of the basketball.', voice: 'analyst', gap: 600 });
    return out;
  }

  // Booth state: what the analyst remembers so a reaction fits the game, not just the play.
  private madeRun = new Map<string, number>();   // consecutive made field goals per player
  private ptsBy = new Map<string, number>();     // points per player
  private coldT: [number, number] = [0, 0];       // consecutive misses per team
  private lastLeader: 0 | 1 | -1 = -1;
  private bigLead = 0;
  private analystAt = -99;                        // game time of the analyst's last line
  private recent: string[] = [];

  /** Picks a line from a set, skipping any said in the last dozen lines. */
  private fresh(opts: string[], seed: number): string {
    const ok = opts.filter(o => !this.recent.includes(o));
    const t = pick(ok.length ? ok : opts, seed);
    this.recent.push(t); if (this.recent.length > 12) this.recent.shift();
    return t;
  }

  /** The analyst speaks at most once every `booth.analyst_gap_s` game seconds (data/match_tuning.json) unless it is a big moment. */
  private analyst(out: Line[], text: string, big = false): void {
    if (!big && this.m.time - this.analystAt < this.m.k.booth.analyst_gap_s) return;
    if (out.some(l => l.voice === 'analyst')) return;
    this.analystAt = this.m.time;
    out.push({ text, voice: 'analyst', priority: 2 });
  }

  /** "34-30 Glenbard West", the caller's score read. */
  private scoreRead(): string {
    const [h, a] = this.m.score();
    if (h === a) return `All tied at ${h}`;
    const w = h > a ? 0 : 1;
    return `${Math.max(h, a)}-${Math.min(h, a)} ${this.school(w)}`;
  }

  /** Lines for this frame's events (usually zero or one). */
  lines(evs: MatchEvent[]): Line[] {
    const out: Line[] = [];
    const s = (this.n++) * 7919;
    const home = this.m.cfg.home.school, neutral = this.m.cfg.neutral;
    // Stadium pulse: call it when the building comes alive (once per surge), and the PA works the crowd.
    const roar = this.m.pulse.roaring() && !neutral;
    if (roar && !this.roared) {
      out.push({ text: this.fresh([`Listen to this place! ${home.mascot} fans are on their feet.`, `The student section is going crazy.`, `You can feel the floor shaking in here.`, `That's as loud as it's been all night.`], s), voice: 'commentary', priority: 2 });
      out.push({ text: this.fresh([`Let's hear it, ${home.mascot} fans!`, `Make some noise!`, `On your feet, ${home.name}!`], s + 3), voice: 'pa', priority: 1 });
    }
    if (this.m.pulse.level < this.m.pulse.currentFloor() + 0.1) this.roared = false; else if (roar) this.roared = true;
    for (const e of evs) {
      switch (e.t) {
        case 'score': {
          const p = this.who(e.pid); if (!p) break;
          const nm = `${p.p.first} ${p.p.last}`, last = p.p.last;
          if (e.kind === 'ft') { this.ptsBy.set(e.pid, (this.ptsBy.get(e.pid) ?? 0) + e.pts); break; }
          const run = (this.madeRun.get(e.pid) ?? 0) + 1; this.madeRun.set(e.pid, run);
          const pts = (this.ptsBy.get(e.pid) ?? 0) + e.pts; this.ptsBy.set(e.pid, pts);
          const wasCold = this.coldT[e.team]; this.coldT[e.team] = 0;
          // Play-by-play: the call fits the finish.
          let call: string;
          if (e.dunk) call = this.fresh([`${nm} throws it DOWN!`, `Oh! ${nm} with the slam!`, `${last} rises... and hammers it home!`, `${nm} finishes with authority!`], s);
          else if (e.three) call = this.fresh([`${nm} from downtown... got it!`, `${last} for three... BANG!`, `Splash! ${nm} from deep.`, `${nm} drills it from beyond the arc.`, `${last} lets it fly... yes!`], s);
          else if (e.and1) call = this.fresh([`And one! ${nm} scores through the contact.`, `${last} hangs in there... AND he's fouled!`], s);
          else if (e.kind === 'layup') call = this.fresh([`${nm} gets to the rim.`, `${last} lays it in.`, `${last} slices through and finishes.`, `Easy two for ${last}.`], s);
          else if (e.kind === 'hook') call = this.fresh([`${last} with the little hook... good.`, `Jump hook, ${last}, it drops.`], s);
          else if (e.kind === 'floater') call = this.fresh([`${last} floats one in.`, `Teardrop from ${last}... got it.`], s);
          else call = this.fresh([`${nm} knocks it down.`, `${last} pulls up... good.`, `${last} from the elbow, nothing but net.`, `Bucket, ${last}.`], s);
          out.push({ text: (e.clutch || this.n % 4 === 0) && !e.and1 ? `${call} ${this.scoreRead()}.` : call, voice: 'commentary', priority: e.three || e.dunk || e.clutch ? 2 : 1 });
          if (e.clutch) out.push({ text: `What a moment here in ${neutral ? 'Champaign' : home.venue.name}!`, voice: 'commentary', priority: 3 });
          // Lead changes and ties.
          const [h, a] = this.m.score(); const leader: 0 | 1 | -1 = h === a ? -1 : h > a ? 0 : 1;
          if (leader !== -1 && this.lastLeader !== -1 && leader !== this.lastLeader) this.analyst(out, this.fresh([`And just like that, ${this.school(leader)} has the lead back.`, `That's a lead change. This one's going to go the distance.`, `Back and forth we go. ${this.school(leader)} in front.`], s), this.m.lateClose() > 0.5);
          else if (leader === -1 && h > 10) this.analyst(out, this.fresh([`Dead even. Neither team wants to give an inch.`, `Tie ballgame. Every possession matters now.`], s));
          if (leader !== -1) this.lastLeader = leader;
          this.bigLead = Math.max(this.bigLead, Math.abs(h - a));
          // Analyst reads: a hot hand, a scoring night, a drought ended.
          if (run === 3) this.analyst(out, this.fresh([`${last} has hit three in a row. You have to find him in transition.`, `${last} is feeling it. Somebody has to get a body on him.`, `When a kid gets going like ${last} is, you run stuff for him.`], s), true);
          else if (pts >= 20 && pts - e.pts < 20) this.analyst(out, `That's 20 for ${nm} tonight. What a performance.`, true);
          else if (wasCold >= 4) this.analyst(out, this.fresh([`That's big for ${this.school(e.team)}. They'd gone ${wasCold} trips without a field goal.`, `Finally! ${this.school(e.team)} breaks the drought.`], s));
          else if (e.dunk) this.analyst(out, this.fresh([`You don't see that every night in a high school gym.`, `Look at the bench! They're all standing.`, `Nobody wanted to be in the way of that one.`], s));
          else if (e.three && e.clutch) this.analyst(out, `Ice in the veins. That's a big-time shot.`, true);
          // PA scoring call: the home PA sells home buckets, reads visitors flat (high-school style).
          if (!neutral && e.team === 0) out.push({ text: e.three ? `${p.p.first}... ${last.toUpperCase()}... for THREEEE!` : e.dunk ? `Slam by number ${p.p.number}, ${p.p.first} ${last.toUpperCase()}!` : this.fresh([`${home.name} bucket by number ${p.p.number}, ${p.p.first} ${last}!`, `Two points, ${p.p.first}... ${last}!`, `${home.mascot} score! Number ${p.p.number}, ${last}.`], s), voice: 'pa', priority: 1 });
          else if (this.n % 3 === 0) out.push({ text: `${this.school(e.team)} basket, number ${p.p.number}.`, voice: 'pa', priority: 0 });
          break;
        }
        case 'miss': {
          this.madeRun.set(e.pid, 0);
          const n = ++this.coldT[e.team];
          if (n === 5) this.analyst(out, this.fresh([`${this.school(e.team)} has gone cold. They need a stop and a layup, something to get going.`, `Five straight misses for ${this.school(e.team)}. They're settling for jumpers.`], s));
          break;
        }
        case 'block': { const p = this.who(e.pid); if (p) { out.push({ text: this.fresh([`Rejected by ${p.p.last}!`, `${p.p.last} with the block!`, `Get that out of here! ${p.p.last}!`, `${p.p.last} swats it away!`], s), voice: 'commentary', priority: 2 }); this.analyst(out, this.fresh([`Great timing by ${p.p.last}. He stayed straight up and let him come to him.`, `That's a statement block.`], s)); } break; }
        case 'steal': { const p = this.who(e.pid); if (p) out.push({ text: this.fresh([`Picked off by ${p.p.last}.`, `${p.p.last} jumps the passing lane.`, `Steal, ${p.p.last}, and they're off.`, `${p.p.last} pokes it loose!`], s), voice: 'commentary', priority: 2 }); break; }
        case 'turnover': if (e.kind === 'travel' || e.kind === 'out of bounds') out.push({ text: this.fresh(['Turnover.', `${this.school(e.team)} gives it away.`, 'Loose with the ball there.'], s), voice: 'commentary', priority: 1 }); break;
        case 'rebound': if (e.off) { const p = this.who(e.pid); if (p && this.n % 2 === 0) out.push({ text: this.fresh([`Offensive board, ${p.p.last}.`, `${p.p.last} keeps it alive.`, `Second chance for ${this.school(e.team)}.`], s), voice: 'commentary', priority: 1 }); } break;
        case 'foul': {
          const p = this.who(e.pid); if (!p) break;
          const tf = this.m.teams[e.team].fouls, r = this.m.rules;
          let t = `Foul on number ${p.p.number}, ${p.p.last}`;
          if (p.fouls >= 4) t += p.fouls >= r.foul_out ? `. That's five, and he has fouled out` : `. That's his ${ordinal(p.fouls)}`;
          if (e.shooting) t += '... two shots';
          else if (tf === r.bonus_at) t += `. That's team foul number ${tf}; ${this.school((1 - e.team) as 0 | 1)} is in the bonus`;
          out.push({ text: `${t}.`, voice: 'pa', priority: p.fouls >= 4 ? 2 : 1 });
          if (p.fouls === 4 || p.fouls === 3 && this.m.period <= this.m.rules.periods / 2) this.analyst(out, `${p.p.last} has ${p.fouls} fouls. Coach has a decision to make there.`);
          break;
        }
        case 'timeout': {
          out.push({ text: `Timeout, ${this.school(e.team)}.`, voice: 'pa', priority: 2 });
          const [h, a] = this.m.score(); const diff = e.team === 0 ? h - a : a - h;
          this.analyst(out, diff < -5 ? this.fresh([`Smart timeout. You have to stop the bleeding.`, `They need to settle down and get a good look.`], s) : this.fresh([`Good time to draw something up.`, `Let's see what they come out of this timeout with.`], s), true);
          break;
        }
        case 'sub': { const p = this.who(e.inId); if (p) out.push({ text: `Now entering the game for ${this.school(e.team)}, number ${p.p.number}, ${p.p.last}.`, voice: 'pa', priority: 0 }); break; }
        case 'run': if (e.pts >= 8) { out.push({ text: `That's a ${e.pts}-0 run for ${this.school(e.team)}.`, voice: 'commentary', priority: 2 }); this.analyst(out, this.fresh([`Momentum has completely swung here.`, `${this.school((1 - e.team) as 0 | 1)} has to find an answer.`], s)); } break;
        case 'period': {
          const half = this.m.rules.periods / 2;
          if (e.ended) {
            out.push({ text: e.period === half ? `That will do it for the first half. ${this.scoreRead()}.` : `End of the ${ordinal(e.period)}. ${this.scoreRead()}.`, voice: 'commentary', priority: 2 });
            if (e.period === half) this.analyst(out, this.bigLead >= 12 ? `It's been a lopsided half. They'll need a big response after the break.` : `A competitive half. Adjustments in the locker room will decide this one.`, true);
          } else if (e.period > 1) out.push({ text: e.period === half + 1 ? 'And we are underway in the second half.' : e.period > this.m.rules.periods ? 'Overtime! Four more minutes.' : `Here we go in the ${ordinal(e.period)}.`, voice: 'commentary', priority: 2 });
          break;
        }
        case 'final': {
          const [h, a] = this.m.score(); const w = h > a ? 0 : 1;
          out.push({ text: `Final here tonight: ${this.school(w)} ${Math.max(h, a)}, ${this.school((1 - w) as 0 | 1)} ${Math.min(h, a)}.`, voice: 'commentary', priority: 3 });
          const top = [...this.ptsBy.entries()].sort((x, y) => y[1] - x[1])[0];
          const tp = top && this.who(top[0]);
          if (tp) this.analyst(out, `${tp.p.first} ${tp.p.last} led everybody with ${top[1]}. Great effort from both sides.`, true);
          if (!neutral) out.push({ text: `Thank you for coming out tonight. Please drive home safely. Go ${home.mascot}!`, voice: 'pa', priority: 1 });
          break;
        }
        case 'violation': {
          const other = this.school((1 - e.team) as 0 | 1);
          const t = e.kind === 'shot clock' ? this.fresh(['Shot clock violation.', `The shot clock runs out on ${this.school(e.team)}.`, `Good defense forces a shot clock violation.`], s)
            : e.kind === 'out of bounds' ? this.fresh([`Out of bounds. ${other} ball.`, `That one's off ${this.school(e.team)}. ${other} will inbound.`, `Last touch on ${this.school(e.team)}, possession ${other}.`, 'Ball goes the other way.'], s)
            : this.fresh([`Whistle: ${e.kind}.`, `${e.kind[0].toUpperCase()}${e.kind.slice(1)} called on ${this.school(e.team)}.`, `They'll call ${e.kind} there. ${other} ball.`], s);
          out.push({ text: t, voice: 'commentary', priority: 1 }); break;
        }
        default: break;
      }
    }
    return out;
  }
}

/** 1st, 2nd, 3rd... */
export function ordinal(n: number): string { const s = ['th', 'st', 'nd', 'rd']; const v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
