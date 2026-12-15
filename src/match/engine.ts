// The live match: a fixed-step, deterministic simulation of a high-school basketball game.
// Rules (NFHS/IHSA, from data/match_rules.json), clocks, fouls, free throws, inbounds,
// substitutions, timeouts, periods and overtime live here; AI decisions live in ai.ts;
// ball physics in physics.ts; the shot model in shots.ts. Nothing here touches three.js or
// the DOM, so a whole game can run headless in a unit test.
import { type Rng, chance, makeRng, normal, range } from '../core/rng';
import { type Rules, type Tuning, tuning as defaultTuning } from '../data/db';
import { overall } from '../sim/players';
import { type BoxScore, newBox, plusMinus, recordFG, recordFT, teamPoints } from '../sim/stats';
import { coachDeadBall, coachLive, teamThink, thinkPlayer } from './ai';
import { COURT, distToHoop, inFrontcourt, inLane, isThree, outOfBounds, toAttack } from './court';
import { ballistic, flightTime, stepBall } from './physics';
import { aimOffset, entryAngle, makeProbability, type ShotEnv } from './shots';
import { Pulse } from './pulse';
import {
  type Act, type BallState, type DribbleMove, type MatchConfig, type MatchEvent, type MP, type Pending,
  type Phase, type PlayKind, type Scheme, type ShotInfo, type TeamSetup, type UserInput, noInput,
} from './types';

/** Runtime state of one team. */
export interface TeamRT {
  idx: 0 | 1; setup: TeamSetup; players: MP[]; onc: MP[];
  fouls: number; // team fouls this bonus period
  timeouts: number;
  scheme: Scheme; press: boolean; tempo: number;
  ctrl: MP | null; // user-controlled player
  thinkT: number; subQueue: [MP, MP][];
  run: number; // unanswered points
  pnr: { handler: MP; screener: MP; t: number } | null;
  /** The off-ball set play in progress: the screener plants, then the cutter comes off him. */
  play: { kind: PlayKind; screener: MP; cutter: MP; side: 1 | -1; phase: 'set' | 'cut'; t: number } | null;
  /** Front the post instead of playing behind. */
  frontPost: boolean;
  /** Box-and-one: the opponent chased man-to-man. */
  chase: MP | null;
  transition: number; // seconds left of transition push
  lastScoreAt: number;
  coachT: number;
  calledPlay: string | null;
}

/** A play-by-play line. */
export interface PbpLine { period: number; clock: number; team: 0 | 1 | -1; text: string; score: [number, number] }

/**
 * A coach's base defense from his zone tendency: man, a match-up zone in the band `matchup`
 * (inclusive low, exclusive high), a 2-3 above it, a 1-3-1 for the zone-heaviest coaches.
 */
export function initialScheme(zoneRate: number, matchup: number[]): Scheme {
  if (zoneRate > 80) return 'zone131';
  if (zoneRate > matchup[1]) return 'zone23';
  if (zoneRate >= matchup[0]) return 'matchup';
  return 'man';
}

const DEG = Math.PI / 180;
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));

/**
 * A live game.
 * @example
 *   const m = new Match(cfg);
 *   while (m.phase !== 'final') m.step(1 / 60);
 *   console.log(m.score());
 */
export class Match {
  readonly cfg: MatchConfig; readonly rules: Rules; readonly k: Tuning; readonly rng: Rng;
  readonly diff: Tuning['difficulty']['varsity'];
  players: MP[] = [];
  teams: [TeamRT, TeamRT];
  ball: BallState;
  phase: Phase = 'pregame'; phaseT = 0;
  pending: Pending = { kind: 'none' };
  period = 1; clock: number; shotClock: number; clockRunning = false; shotRunning = false;
  poss: 0 | 1 | -1 = -1; arrow: 0 | 1 = 0; frontcourt = false;
  possStart = 0; possFromSteal = false; possSecondChance = false;
  box: BoxScore;
  events: MatchEvent[] = []; pbp: PbpLine[] = [];
  time = 0;
  inputs: [UserInput, UserInput] = [noInput(), noInput()];
  private prevIn: [UserInput, UserInput] = [noInput(), noInput()];
  inbounder: MP | null = null; inboundT = 0;
  breakDur = 0; timeoutTeam: 0 | 1 = 0;
  lastPasser: MP | null = null; lastPassAt = -99;
  /** Real-time multipliers for presentation pauses (tests set these to 0.1 to run fast). */
  pauseScale = 1;
  /** Set when the period clock hit zero with a shot in the air. */
  private buzzerPending = false;
  private jumpDone = false;
  mercyRunning = false;
  /** Debug counter: offensive rebounds by the shooter of the miss. */
  selfRebounds = 0;
  /** Seconds the current period has been played (for stats/commentary). */
  elapsed = 0;
  /** Game seconds played so far (all periods). */
  gameSec(): number { return this.elapsed; }
  /** Home crowd energy (stadium pulse). */
  readonly pulse: Pulse;
  /** 0..1: how late and close the game is (fourth quarter or OT, within two possessions). */
  lateClose(): number {
    if (this.period < this.rules.periods || this.phase === 'final') return 0;
    const [h, a] = this.score(), gap = Math.abs(h - a);
    if (gap > 6) return 0;
    const t = Math.max(0, 1 - this.clock / (this.periodLength() || 1));
    return t * (1 - gap / 7);
  }

  constructor(cfg: MatchConfig, tuneOverride?: Tuning) {
    this.cfg = cfg; this.rules = cfg.rules; this.k = tuneOverride ?? defaultTuning;
    const hr = cfg.home.school.ratings;
    this.pulse = new Pulse(this.k.pulse, hr.student_section, hr.home_court, cfg.neutral ? cfg.crowd * 0.5 : cfg.crowd);
    this.rng = makeRng(cfg.seed);
    this.diff = this.k.difficulty[cfg.difficulty];
    this.clock = this.periodLength(); this.shotClock = this.rules.shot_clock;
    const mk = (i: 0 | 1, s: TeamSetup): TeamRT => ({
      idx: i, setup: s, players: [], onc: [], fouls: 0,
      timeouts: this.rules.timeouts.full + this.rules.timeouts.thirty,
      scheme: initialScheme(s.school.coach.zone_rate, this.k.defense.matchup_zone_rate),
      press: s.school.coach.pressure > 70, tempo: s.school.coach.pace, ctrl: null, thinkT: 0, subQueue: [], run: 0,
      pnr: null, transition: 0, lastScoreAt: 0, coachT: 0, calledPlay: null,
      play: null, frontPost: s.school.coach.pressure >= this.k.defense.front_pressure, chase: null,
    });
    this.teams = [mk(0, cfg.home), mk(1, cfg.away)];
    for (const t of this.teams) {
      t.setup.roster.forEach((p, i) => {
        const mp = this.makeMP(t.idx, p, i);
        t.players.push(mp); this.players.push(mp);
      });
      t.onc = t.players.slice(0, 5); t.onc.forEach((p, i) => { p.onCourt = true; p.role = i; });
    }
    this.box = newBox(
      { schoolId: cfg.home.school.id, ids: cfg.home.roster.map(p => p.id) },
      { schoolId: cfg.away.school.id, ids: cfg.away.roster.map(p => p.id) },
    );
    this.ball = { x: 0, y: 4, z: 0, vx: 0, vy: 0, vz: 0, spin: 0, mode: 'dead', holder: null, shot: null, pass: null, lastTouch: 0, lastToucher: null, airT: 0 };
    for (const t of this.teams) if (t.setup.control === 'user') t.ctrl = t.setup.userPid ? t.players.find(p => p.p.id === t.setup.userPid) ?? t.onc[0] : t.onc[0];
    this.setupJumpBall();
  }

  private makeMP(team: 0 | 1, p: TeamSetup['roster'][number], i: number): MP {
    const mv = this.k.movement, r = p.r;
    const s = (arr: number[], rating: number): number => lerp(arr[0], arr[1], clamp((rating - 30) / 69, 0, 1));
    const heightFt = p.heightIn / 12;
    const reachFt = (p.heightIn * 1.33 + (p.wingspanIn - p.heightIn) * 0.5) / 12;
    const vert = 1.35 + clamp(r.vertical, 25, 99) / 99 * 1.5 - (p.weightLb - 180) / 400;
    const sideX = team === 0 ? -1 : 1;
    const seat = i - 5;
    const benchX = sideX * (7 + (seat < 0 ? i : seat) * 1.7);
    // Bigger, heavier players are slower and accelerate less: a 6'0" guard and a 6'8" centre move differently.
    const sizePen = (p.heightIn - 74) * 0.12 + (p.weightLb - 190) * 0.008;
    return {
      idx: i, team, p, name: `${p.first[0]}. ${p.last}`,
      x: benchX, z: -COURT.halfWid - 2.6, vx: 0, vz: 0, face: Math.PI / 2, y: 0, vy: 0,
      onCourt: false, benchX, benchZ: -COURT.halfWid - 2.6,
      energy: 1, fouls: 0, secOnCourt: 0, act: 'sit', actT: 0, actDur: 0,
      tx: benchX, tz: -COURT.halfWid - 2.6, want: 0, faceTarget: null,
      runPhase: this.rng() * 6, dribbleT: 0, hand: r.handle > 50 && this.rng() < 0.15 ? -1 : 1, move: null, moveT: 0,
      thinkT: this.rng() * 0.3, laneT: 0, beatenT: 0, closelyT: 0, catchT: 99, dribbledSinceCatch: false, pickedUp: false,
      heightFt, reachFt, jumpV: Math.sqrt(2 * this.k.physics.gravity * Math.max(1.1, vert)),
      maxRun: s(mv.max_run, r.speed) - sizePen * 0.3, maxSprint: s(mv.max_sprint, r.speed) - sizePen,
      accel: s(mv.accel, r.accel) - sizePen * 0.8,
      user: false, assign: -1, role: 0, shotHot: 0, screenT: 0, jumpCd: 0, stealCd: 0, releaseWant: -1, lastSub: -999, style: 'jumper',
    };
  }

  // ---------------------------------------------------------------- helpers
  /** Regulation period length in seconds (or overtime length). */
  periodLength(): number { return (this.period > this.rules.periods ? this.rules.ot_minutes : this.rules.period_minutes) * 60; }
  /** Attack direction (+1/-1 along x) of a team this half; teams switch ends at halftime. */
  dir(team: 0 | 1): number { const second = this.period > this.rules.periods / 2; return (team === 0 ? 1 : -1) * (second ? -1 : 1); }
  /** Current score [home, away], always derived from the box score. */
  score(): [number, number] { return [teamPoints(this.box.teams[0]), teamPoints(this.box.teams[1])]; }
  /** Opponent team index. */
  opp(t: 0 | 1): 0 | 1 { return (1 - t) as 0 | 1; }
  /** Pushes an event for the presentation layers. */
  emit(e: MatchEvent): void { this.pulse.onEvent(e); if (this.events.length < 400) this.events.push(e); }
  /** Adds a play-by-play line. */
  say(team: 0 | 1 | -1, text: string): void { this.pbp.push({ period: this.period, clock: this.clock, team, text, score: this.score() }); }
  /** Distance between two players. */
  dist(a: { x: number; z: number }, b: { x: number; z: number }): number { return Math.hypot(a.x - b.x, a.z - b.z); }
  /** Nearest on-court opponent to a player and its distance. */
  nearestOpp(mp: MP): { p: MP | null; d: number } {
    let best: MP | null = null, bd = 1e9;
    for (const o of this.teams[this.opp(mp.team)].onc) { const d = this.dist(mp, o); if (d < bd) { bd = d; best = o; } }
    return { p: best, d: bd };
  }
  /** True while the game is in live play. */
  get live(): boolean { return this.phase === 'live'; }
  /** Seconds left in the game (regulation), for late-game logic. */
  get lateGame(): boolean { return this.period >= this.rules.periods && this.clock < 120; }
  /** True if the user controls this team. */
  isUser(t: 0 | 1): boolean { return this.teams[t].setup.control === 'user'; }
  private holderIs(mp: MP): boolean { return this.ball.holder === mp && this.ball.mode === 'held'; }

  // ---------------------------------------------------------------- setup states
  private setupJumpBall(): void {
    this.phase = 'jumpball'; this.phaseT = 0; this.jumpDone = false;
    this.ball.mode = 'dead'; this.ball.holder = null; this.ball.x = 0; this.ball.y = 4.5; this.ball.z = 0;
    for (const t of this.teams) {
      const d = this.dir(t.idx);
      t.onc.forEach((p, i) => {
        const spots = [[-1.6, 0], [-8, 9], [-8, -9], [-14, 0], [1.5, 7.2]];
        const c = [...t.onc].sort((a, b) => b.p.heightIn - a.p.heightIn)[0];
        const [u, v] = p === c ? [-1.2, 0] : spots[1 + ((i + (t.onc.indexOf(c) < i ? -1 : 0)) % 4)];
        p.tx = u * d; p.tz = v * d * (t.idx === 0 ? 1 : -1); p.want = 0.8; p.act = 'idle';
        p.x = p.tx * 1.8 + (p.tx === 0 ? 0 : 0); p.z = p.tz + 6 * (p.tz >= 0 ? 1 : -1) * 0.2; // walk in from just outside
      });
    }
    this.say(-1, `Tip-off: ${this.cfg.away.school.name} at ${this.cfg.home.school.name}`);
  }

  /** Puts the ball out of bounds for a throw-in. */
  private setupInbound(team: 0 | 1, x: number, z: number, baseline: boolean, reason: string): void {
    // Spot just outside the nearest line.
    let sx = clamp(x, -COURT.halfLen + 1, COURT.halfLen - 1), sz = clamp(z, -COURT.halfWid + 1, COURT.halfWid - 1);
    if (baseline) sx = Math.sign(x || 1) * (COURT.halfLen + 1.4);
    else sz = Math.sign(z || 1) * (COURT.halfWid + 1.4);
    if (!baseline && Math.abs(sx) > COURT.halfLen - 4) { sx = Math.sign(sx) * (COURT.halfLen + 1.4); sz = clamp(sz, -COURT.halfWid + 3, COURT.halfWid - 3); }
    this.pending = { kind: 'inbound', team, x: sx, z: sz, baseline, reason };
    // Pick the inbounder now so he heads for the ball during the whistle pause.
    this.inbounder = this.pickInbounder(team, sx, sz, reason);
  }

  /** The player who takes the ball out: the closest one, bigs preferred after a make, the user's own player never. */
  private pickInbounder(team: 0 | 1, x: number, z: number, reason: string): MP | null {
    const t = this.teams[team], K = this.k.inbound;
    let ib: MP | null = null, bd = 1e9;
    for (const p of t.onc) {
      if (!p.onCourt) continue;
      const d = Math.hypot(p.x - x, p.z - z) - (reason === 'made basket' && (p.p.pos === 'C' || p.p.pos === 'PF') ? K.big_bias_ft : 0) + (p.p.pos === 'PG' ? 4 : 0);
      if (d < bd) { bd = d; ib = p; }
    }
    if (t.setup.userPid && ib && ib.p.id === t.setup.userPid && t.onc.length > 1) {
      let b2 = 1e9;
      for (const p of t.onc) { if (p.p.id === t.setup.userPid) continue; const d = Math.hypot(p.x - x, p.z - z); if (d < b2) { b2 = d; ib = p; } }
    }
    return ib;
  }

  /** True once a player stands out of bounds (where a throw-in must come from). */
  private outside(p: MP): boolean { return Math.abs(p.x) > COURT.halfLen - 0.1 || Math.abs(p.z) > COURT.halfWid - 0.1; }

  /** Whistle: the ball is dead and `next` happens after a short pause. */
  private deadBall(reason: string, next: Pending, stopClock = true): void {
    if (this.phase === 'final') return;
    this.phase = 'dead'; this.phaseT = 0; this.pending = next;
    if (stopClock && !this.mercyRunning) this.clockRunning = false;
    this.shotRunning = false;
    if (reason) this.emit({ t: 'whistle', reason });
    this.ball.mode = 'dead'; this.ball.shot = this.ball.shot && this.ball.shot.counted ? this.ball.shot : this.ball.shot;
    for (const p of this.players) { p.laneT = 0; p.closelyT = 0; }
    // Dead-ball coaching: substitutions only while the clock is stopped (none after a made field goal).
    if (stopClock) for (const t of this.teams) {
      if (this.cfg.autoSubs || t.setup.control === 'cpu') coachDeadBall(this, t);
      this.applySubs(t);
    }
  }

  /** Queues a substitution (applied at the next dead ball). */
  requestSub(team: 0 | 1, out: MP, inn: MP): void {
    const t = this.teams[team];
    if (!out.onCourt || inn.onCourt || inn.fouls >= this.rules.foul_out) return;
    t.subQueue.push([out, inn]);
    if (this.phase !== 'live' && this.phase !== 'jumpball') this.applySubs(t);
  }

  private applySubs(t: TeamRT): void {
    while (t.subQueue.length) {
      const [out, inn] = t.subQueue.shift()!;
      if (!out.onCourt || inn.onCourt) continue;
      // The fouled player shoots his own free throws (unless disqualified).
      if (this.pending.kind === 'ft' && this.pending.shooter === out && out.fouls < this.rules.foul_out) continue;
      out.lastSub = this.gameSec(); inn.lastSub = this.gameSec();
      out.onCourt = false; inn.onCourt = true; inn.role = out.role; inn.assign = out.assign;
      out.tx = out.benchX; out.tz = out.benchZ; out.want = 0.6; out.act = 'idle';
      inn.act = 'idle'; inn.x = clamp(inn.x, -12, 12); // check in at the scorer's table side
      t.onc = t.onc.map(p => (p === out ? inn : p));
      if (t.ctrl === out && !t.setup.userPid) t.ctrl = inn;
      if (this.inbounder === out) this.inbounder = null;
      this.emit({ t: 'sub', team: t.idx, inId: inn.p.id, outId: out.p.id });
      this.say(t.idx, `Substitution: ${inn.name} in for ${out.name}`);
    }
  }

  /** Calls a timeout if allowed (team in control or dead ball). Returns success. */
  callTimeout(team: 0 | 1): boolean {
    const t = this.teams[team];
    if (t.timeouts <= 0 || this.phase === 'final' || this.phase === 'timeout' || this.phase === 'break' || this.phase === 'jumpball') return false;
    const inControl = this.ball.mode === 'held' && this.ball.holder?.team === team;
    if (this.phase === 'live' && !inControl) return false;
    if (this.phase === 'live') {
      const h = this.ball.holder!;
      this.setupInbound(team, h.x, h.z, false, 'timeout');
    }
    t.timeouts--;
    if (!this.mercyRunning) this.clockRunning = false;
    this.shotRunning = false;
    this.emit({ t: 'timeout', team, left: t.timeouts });
    this.emit({ t: 'whistle', reason: 'timeout' });
    this.say(team, `Timeout ${t.setup.school.name} (${t.timeouts} left)`);
    this.timeoutTeam = team;
    this.phase = 'timeout'; this.phaseT = 0;
    this.ball.mode = 'dead'; this.ball.holder = null;
    for (const tt of this.teams) { coachDeadBall(this, tt, true); this.applySubs(tt); }
    return true;
  }

  // ---------------------------------------------------------------- main step
  /**
   * Advances the game by dt seconds (use a fixed 1/60).
   * @example for (let i = 0; i < 60; i++) match.step(1 / 60);
   */
  step(dt: number): void {
    this.time += dt; this.phaseT += dt;
    this.pulse.tick(dt, this.lateClose());
    this.handleUsers(dt);
    if (this.phase === 'live') {
      for (const t of this.teams) {
        t.thinkT -= dt; if (t.thinkT <= 0) { teamThink(this, t); t.thinkT = 0.4; }
        t.coachT -= dt; if (t.coachT <= 0) { coachLive(this, t); t.coachT = 1; }
      }
    } else if (this.phase !== 'final') {
      for (const t of this.teams) { t.thinkT -= dt; if (t.thinkT <= 0) { teamThink(this, t); t.thinkT = 0.4; } }
    }
    for (const p of this.players) {
      if (!p.onCourt) { this.benchBehaviour(p); continue; }
      if (p.user && this.isUser(p.team)) continue;
      p.thinkT -= dt;
      if (p.thinkT <= 0) {
        thinkPlayer(this, p);
        const iq = p.p.r.iq / 99;
        p.thinkT = this.holderIs(p) ? 0.18 + (1 - iq) * 0.15 : this.diff.reaction * (1.25 - iq * 0.5) * range(this.rng, 0.7, 1.2);
      }
    }
    this.updateActs(dt);
    this.movePlayers(dt);
    this.updateBall(dt);
    this.updatePhase(dt);
    this.updateClocks(dt);
  }

  // ---------------------------------------------------------------- user control
  private handleUsers(dt: number): void {
    for (const t of this.teams) {
      for (const p of t.players) p.user = false;
      if (t.setup.control !== 'user') continue;
      const inp = this.inputs[t.idx], prev = this.prevIn[t.idx];
      const edge = (k: keyof UserInput): boolean => !!inp[k] && !prev[k];
      // Who the user controls.
      if (t.setup.userPid) t.ctrl = t.players.find(p => p.p.id === t.setup.userPid) ?? t.ctrl;
      else {
        const h = this.ball.holder;
        if (h && h.team === t.idx && this.ball.mode === 'held') t.ctrl = h;
        else if (t.ctrl && !t.ctrl.onCourt) t.ctrl = t.onc[0];
        if (edge('switchP')) {
          const ref = this.ball;
          let best: MP | null = null, bd = 1e9;
          for (const p of t.onc) { if (p === t.ctrl) continue; const d = Math.hypot(p.x - ref.x, p.z - ref.z); if (d < bd) { bd = d; best = p; } }
          if (best) t.ctrl = best;
        }
      }
      const c = t.ctrl;
      if (!c || !c.onCourt) { this.prevIn[t.idx] = { ...inp }; continue; }
      c.user = true;
      if (edge('timeout')) this.callTimeout(t.idx);
      const busy = c.act === 'shoot' || c.act === 'layup' || c.act === 'dunk' || c.act === 'pass' || c.y > 0.05;
      const mag = Math.min(1, Math.hypot(inp.mx, inp.mz));
      const holder = this.holderIs(c);
      // Free throws and inbounds are handled as their own little states.
      if (this.phase === 'ft' && this.pending.kind === 'ft' && this.pending.shooter === c) {
        if (edge('shoot') && c.act !== 'ft' && this.phaseT > 1.2 && this.ball.holder === c) this.startShot(c, 'ft');
        if (!inp.shoot && prev.shoot && c.act === 'ft') c.releaseWant = c.actT;
        this.prevIn[t.idx] = { ...inp }; continue;
      }
      if (this.phase === 'inbound' && this.inbounder === c && holder) {
        if (this.outside(c) && (edge('pass') || edge('bounce') || edge('lob'))) {
          const to = this.pickReceiver(c, inp.mx, inp.mz);
          if (to) this.startPass(c, to, edge('bounce') ? 'bounce' : edge('lob') ? 'lob' : 'chest');
        }
        this.prevIn[t.idx] = { ...inp }; continue;
      }
      if (!busy && this.phase !== 'timeout' && this.phase !== 'break') {
        if (mag > 0.15) {
          c.tx = c.x + inp.mx / mag * 6; c.tz = c.z + inp.mz / mag * 6;
          c.want = inp.sprint ? 1.35 : mag;
        } else { c.tx = c.x; c.tz = c.z; c.want = 0; }
        // Defenders square up to the ball; offense faces the direction of travel.
        if (this.poss !== t.idx && this.ball.holder) c.faceTarget = Math.atan2(this.ball.z - c.z, this.ball.x - c.x);
        else c.faceTarget = null;
      }
      if (this.phase === 'live') {
        if (holder) {
          if (c.act === 'shoot' && !inp.shoot && prev.shoot && c.releaseWant < 0) c.releaseWant = c.actT;
          if (edge('shoot') && !busy) {
            const d = distToHoop(c.x, c.z, this.dir(t.idx));
            const towards = (c.vx * (this.dir(t.idx) * COURT.rimX - c.x) + c.vz * -c.z) / Math.max(1, d) > 4;
            if (d < 4.8 || (d < 11 && towards && Math.hypot(c.vx, c.vz) > 9)) this.startShot(c, this.canDunk(c) && inp.sprint ? 'dunk' : 'layup');
            else if (d < 12 && inp.post) this.startShot(c, 'hook');
            else this.startShot(c, 'jumper');
          }
          if ((edge('pass') || edge('bounce') || edge('lob')) && !busy) {
            const to = this.pickReceiver(c, inp.mx, inp.mz);
            if (to) this.startPass(c, to, edge('bounce') ? 'bounce' : edge('lob') ? 'lob' : 'chest');
          }
          if (edge('moveBtn') && !busy) this.dribbleMove(c, this.moveFromStick(c, inp));
          if (edge('screen')) this.teams[t.idx].calledPlay = 'pnr';
          if (c.pickedUp && mag > 0.3 && c.act !== 'shoot') this.violation(t.idx, 'traveling');
        } else if (this.poss === t.idx) {
          if (edge('pass') && this.ball.holder && this.ball.holder.team === t.idx) {
            const h = this.ball.holder; if (!this.isUser(t.idx) || t.setup.userPid) this.startPass(h, c, 'chest');
          }
          if (edge('jump') && c.y <= 0.01 && c.jumpCd <= 0) this.jump(c, 1);
        } else {
          if (edge('steal')) this.stealAttempt(c);
          if (edge('jump') && c.y <= 0.01 && c.jumpCd <= 0) this.jump(c, 1);
        }
      }
      this.prevIn[t.idx] = { ...inp };
      void dt;
    }
  }

  /** Chooses a pass target in the stick direction (or the most open teammate). */
  pickReceiver(from: MP, mx: number, mz: number): MP | null {
    const t = this.teams[from.team];
    const mag = Math.hypot(mx, mz);
    let best: MP | null = null, bs = -1e9;
    for (const p of t.onc) {
      if (p === from) continue;
      const dx = p.x - from.x, dz = p.z - from.z, d = Math.hypot(dx, dz) || 1;
      let s = this.openness(p) * 0.3 - d * 0.04;
      if (mag > 0.3) s += ((dx * mx + dz * mz) / (d * mag)) * 3;
      if (s > bs) { bs = s; best = p; }
    }
    return best;
  }

  private moveFromStick(c: MP, inp: UserInput): DribbleMove {
    const mag = Math.hypot(inp.mx, inp.mz);
    if (mag < 0.3) return 'hesitation';
    if (inp.sprint) return 'spin';
    const fx = Math.cos(c.face), fz = Math.sin(c.face);
    const along = (inp.mx * fx + inp.mz * fz) / mag;
    if (along < -0.5) return c.p.r.handle > 55 && this.rng() < 0.5 ? 'stepback' : 'retreat';
    if (along > 0.8) return 'inout';
    return c.p.r.handle > 70 && this.rng() < 0.4 ? (this.rng() < 0.5 ? 'behind' : 'between') : 'crossover';
  }

  // ---------------------------------------------------------------- actions
  /** True when a player can dunk (reach + jump clears the rim comfortably). */
  canDunk(mp: MP): boolean { return mp.reachFt + (mp.jumpV * mp.jumpV) / (2 * this.k.physics.gravity) > 10.45 && mp.p.r.dunk > 55; }

  /** Starts a jump (rebound/block/contest). */
  jump(mp: MP, power: number): void {
    if (mp.y > 0.01 || mp.jumpCd > 0) return;
    mp.vy = mp.jumpV * power * (0.85 + 0.15 * mp.energy); mp.y = 0.01; mp.jumpCd = 0.9;
    if (mp.act !== 'shoot' && mp.act !== 'layup' && mp.act !== 'dunk') { mp.act = 'jump'; mp.actT = 0; }
  }

  /** Starts a shot of the given kind. */
  startShot(mp: MP, kind: ShotInfo['kind']): void {
    if (!this.holderIs(mp)) return;
    mp.act = kind === 'jumper' || kind === 'hook' || kind === 'floater' ? 'shoot' : kind === 'ft' ? 'ft' : (kind as Act);
    mp.actT = 0; mp.releaseWant = -1;
    mp.actDur = kind === 'ft' ? 1.6 : kind === 'layup' || kind === 'dunk' ? 0.75 : 1.0;
    (mp as MP & { shotKind?: ShotInfo['kind'] }).shotKind = kind;
    mp.want = kind === 'layup' || kind === 'dunk' ? Math.max(0.6, mp.want) : 0;
    if (kind === 'layup' || kind === 'dunk') { const d = this.dir(mp.team); mp.tx = d * (COURT.rimX - 1.2); mp.tz = mp.z * 0.4; }
    else { mp.tx = mp.x; mp.tz = mp.z; }
    mp.style = this.shotStyle(mp, kind);
    const dirS = this.dir(mp.team);
    if (mp.style === 'fade') { mp.tx = mp.x - Math.cos(mp.face) * 3; mp.tz = mp.z - Math.sin(mp.face) * 3; mp.want = 0.5; }
    if (mp.style === 'euro') { const side = mp.z * dirS > 0 ? -1 : 1; mp.tz = mp.z + side * 3.2; }
    mp.faceTarget = Math.atan2(-mp.z, this.dir(mp.team) * COURT.rimX - mp.x);
    this.emit({ t: 'shot', pid: mp.p.id, kind, three: false });
    // Nearby defenders react: closest contests.
    for (const o of this.teams[this.opp(mp.team)].onc) {
      const d = this.dist(o, mp);
      if (d < 6 && !o.user) { o.tx = mp.x; o.tz = mp.z; o.want = 1.3; o.thinkT = 0.45; }
    }
  }

  /**
   * Picks how a shot looks: fadeaways when crowded on a mid-range jumper, euro steps and reverses
   * on layups, one-hand / two-hand / tomahawk dunks by skill. Uses the match RNG (deterministic).
   */
  private shotStyle(mp: MP, kind: ShotInfo['kind']): MP['style'] {
    if (kind === 'ft') return 'ft';
    if (kind === 'hook' || kind === 'floater') return kind;
    const { d } = this.nearestOpp(mp), dir = this.dir(mp.team), u = toAttack(mp.x, mp.z, dir).u;
    if (kind === 'jumper') return d < 4 && distToHoop(mp.x, mp.z, dir) < 19 && this.rng() < 0.4 + (mp.p.r.mid - 60) / 200 ? 'fade' : 'jumper';
    if (kind === 'layup') return u < 5.6 ? 'reverse' : d < 4 && this.rng() < 0.35 + mp.p.r.handle / 400 ? 'euro' : 'layup';
    const dk = mp.p.r.dunk;
    if (d > 5 && dk > 82 && this.rng() < 0.35) return 'tomahawk';
    return mp.p.pos === 'C' || mp.p.pos === 'PF' || this.rng() < 0.25 ? 'dunk2' : 'dunk1';
  }

  /** Ideal release time of a jumper (top of the jump), seconds after the shot starts. */
  idealRelease(mp: MP, kind: ShotInfo['kind']): number {
    if (kind === 'ft') return 1.15;
    const g = this.k.physics.gravity, gather = 0.16;
    const v = mp.jumpV * (kind === 'jumper' ? 0.72 : 0.92);
    return gather + (v / g) * 0.92;
  }

  /** Starts a pass. */
  startPass(from: MP, to: MP, kind: 'chest' | 'bounce' | 'overhead' | 'lob'): void {
    if (!this.holderIs(from) || from.act === 'pass') return;
    const d = this.dist(from, to);
    from.act = 'pass'; from.actT = 0; from.actDur = 0.32; from.want = Math.min(from.want, 0.3);
    from.faceTarget = Math.atan2(to.z - from.z, to.x - from.x);
    (from as MP & { passTo?: MP; passKind?: string }).passTo = to;
    (from as MP & { passKind?: string }).passKind = kind === 'chest' && d > 26 ? 'overhead' : kind;
  }

  /** Performs a dribble move; it can freeze the on-ball defender. */
  dribbleMove(mp: MP, move: DribbleMove): void {
    if (!this.holderIs(mp) || !move || mp.moveT > 0) return;
    mp.move = move; mp.moveT = move === 'spin' ? 0.55 : move === 'hesitation' ? 0.45 : move === 'stepback' ? 0.42 : move === 'inout' ? 0.36 : 0.4;
    if (move === 'crossover' || move === 'behind' || move === 'between') mp.hand = (mp.hand * -1) as 1 | -1;
    if (move === 'stepback') {
      // A hop back off the dribble: the space is the point.
      const fx = Math.cos(mp.face), fz = Math.sin(mp.face);
      mp.vx = -fx * 11; mp.vz = -fz * 11; mp.tx = mp.x - fx * 5; mp.tz = mp.z - fz * 5; mp.want = 0.9;
    }
    this.emit({ t: 'move', pid: mp.p.id, move });
    const { p: def, d } = this.nearestOpp(mp);
    if (def && d < 5) {
      const skill = mp.p.r.handle / 99, dskill = def.p.r.perim_d / 99 * (0.7 + 0.3 * def.energy);
      const r = this.rng();
      if (r < 0.32 + (skill - dskill) * 0.7) { def.beatenT = move === 'hesitation' || move === 'inout' ? 0.55 : move === 'stepback' ? 0.6 : 0.75; }
      else if (r > 0.995 - (1 - skill) * 0.015) { this.turnover(mp, 'lost handle'); this.looseFromHolder(mp, 9); }
    }
    if (move === 'retreat') { const d2 = this.dir(mp.team); mp.tx = mp.x - d2 * 5; mp.tz = mp.z; mp.want = 0.9; }
  }

  /** A steal attempt by a defender on the ball handler. */
  stealAttempt(def: MP): void {
    if (def.stealCd > 0) return;
    def.stealCd = 1.1; def.act = 'steal'; def.actT = 0; def.actDur = 0.35;
    const h = this.ball.holder;
    if (!h || this.ball.mode !== 'held' || h.team === def.team) return;
    const d = this.dist(def, h);
    if (d > 3.6 || h.act === 'shoot' || h.act === 'inbound') return;
    const sl = this.cfg.sliders;
    const pSteal = this.k.turnovers.steal_success_base * (def.p.r.steal / Math.max(30, h.p.r.handle)) * (1 + ((sl.turnovers ?? 50) - 50) / 100) * (h.move ? 0.5 : 1);
    const pFoul = this.k.fouls.reach_foul_base * (1.15 - this.discipline(def)) * (1 + ((sl.fouls ?? 50) - 50) / 100);
    const r = this.rng();
    if (r < pSteal) {
      this.box.teams[def.team].players[def.p.id].stl++;
      this.turnover(h, 'steal');
      this.emit({ t: 'steal', team: def.team, pid: def.p.id });
      this.say(def.team, `${def.name} strips ${h.name}!`);
      this.gainPossession(def, 'steal');
    } else if (r < pSteal + pFoul) {
      this.foul(def, h, 'reach-in', false);
    } else {
      def.beatenT = 0.35 + (1 - this.discipline(def)) * 0.3; // overcommitted
    }
  }

  /** Defensive discipline 0..1 from the player and difficulty. */
  discipline(mp: MP): number { return clamp(mp.p.r.iq / 140 + (this.isUser(mp.team) ? 0.25 : this.diff.discipline * 0.5), 0, 1); }

  /** How open a player is (feet to the nearest defender, capped). */
  openness(mp: MP): number { return Math.min(12, this.nearestOpp(mp).d); }

  // ---------------------------------------------------------------- acts (animation-driven actions)
  private updateActs(dt: number): void {
    const g = this.k.physics.gravity;
    for (const p of this.players) {
      p.actT += dt; p.beatenT = Math.max(0, p.beatenT - dt); p.jumpCd = Math.max(0, p.jumpCd - dt);
      p.stealCd = Math.max(0, p.stealCd - dt); p.catchT += dt; p.screenT = Math.max(0, p.screenT - dt);
      if (p.moveT > 0) { p.moveT -= dt; if (p.moveT <= 0) p.move = null; }
      // Vertical motion (jumps).
      if (p.y > 0 || p.vy > 0) {
        p.y += p.vy * dt; p.vy -= g * dt;
        if (p.y <= 0) { p.y = 0; p.vy = 0; if (p.act === 'jump' || p.act === 'block') p.act = 'idle'; }
      }
      const kind = (p as MP & { shotKind?: ShotInfo['kind'] }).shotKind;
      if ((p.act === 'shoot' || p.act === 'layup' || p.act === 'dunk' || p.act === 'ft') && this.holderIs(p) && kind) {
        const ideal = this.idealRelease(p, kind);
        if (kind === 'ft') {
          if (p.user ? p.releaseWant >= 0 || p.actT > ideal + 0.6 : p.actT >= ideal + normal(this.rng, 0, 0.04)) this.release(p, kind, ideal);
          continue;
        }
        // Take off.
        const gather = kind === 'layup' || kind === 'dunk' ? 0.14 : 0.16;
        if (p.actT >= gather && p.y === 0 && p.vy === 0 && p.actT < gather + 0.1) {
          p.vy = p.jumpV * (kind === 'jumper' ? 0.72 : kind === 'hook' || kind === 'floater' ? 0.6 : 0.92) * (0.85 + 0.15 * p.energy); p.y = 0.01;
        }
        if (p.user && this.cfg.shotMeter && kind !== 'layup' && kind !== 'dunk') {
          if (p.releaseWant >= 0 && p.releaseWant < 0.1) { // pump fake
            p.act = 'idle'; p.pickedUp = p.dribbledSinceCatch; (p as MP & { shotKind?: string }).shotKind = undefined; p.vy = Math.min(p.vy, 0);
            continue;
          }
          if (p.releaseWant >= 0 && p.actT >= p.releaseWant) this.release(p, kind, ideal);
          else if (p.actT > ideal + 0.35) this.release(p, kind, ideal); // held too long
        } else if (p.actT >= ideal + normal(this.rng, 0, 0.05 * (1.3 - this.diff.execution) * (1.4 - p.p.r.consistency / 99))) {
          this.release(p, kind, ideal);
        }
      } else if (p.act === 'pass' && this.holderIs(p)) {
        if (p.actT >= 0.14) {
          const ext = p as MP & { passTo?: MP; passKind?: 'chest' | 'bounce' | 'overhead' | 'lob' };
          if (ext.passTo) this.releasePass(p, ext.passTo, ext.passKind ?? 'chest');
          ext.passTo = undefined;
        }
      } else if (p.actDur > 0 && p.actT > p.actDur && p.act !== 'sit' && p.act !== 'inbound' && p.act !== 'huddle') {
        p.act = 'idle'; p.actDur = 0;
      }
      if ((p.act === 'shoot' || p.act === 'layup' || p.act === 'dunk') && !this.holderIs(p) && p.y === 0 && p.actT > 0.5) p.act = 'idle';
    }
  }

  /** Releases a shot: decides contest, block, foul, aim, and launches the ball. */
  private release(p: MP, kind: ShotInfo['kind'], ideal: number): void {
    const t = p.team, dir = this.dir(t), b = this.ball;
    (p as MP & { shotKind?: string }).shotKind = undefined;
    const d = distToHoop(p.x, p.z, dir);
    const three = kind !== 'ft' && isThree(p.x, p.z, dir, this.rules.three_point_radius_ft);
    // Contest: closest defender, closer and taller = harder.
    let contest = 0, closest: MP | null = null, cd = 1e9;
    if (kind !== 'ft') for (const o of this.teams[this.opp(t)].onc) {
      const dd = this.dist(o, p);
      if (dd < cd) { cd = dd; closest = o; }
      const c = clamp((6.5 - dd) / 5, 0, 1) * (o.y > 0.2 ? 1.15 : 0.8) * (1 + (o.p.heightIn - p.p.heightIn) / 30) * (o.beatenT > 0 ? 0.4 : 1) * (p.style === 'fade' ? 0.72 : 1);
      contest = Math.max(contest, c);
    }
    const timing = p.user && this.cfg.shotMeter && kind !== 'layup' && kind !== 'dunk' ? p.actT - ideal : NaN;
    const late = this.period >= this.rules.periods && this.clock < 60 && Math.abs(this.score()[0] - this.score()[1]) <= 5;
    const homeTeam = t === 0;
    const env: ShotEnv = {
      dist: d, three, kind, contest, speed: Math.hypot(p.vx, p.vz), energy: p.energy,
      timing, timingWindow: this.k.shooting.timing_window * this.cfg.timingWindowMul,
      hot: p.shotHot,
      pressure: (kind === 'ft' ? (late ? 1 : 0.3) * (homeTeam ? 0.6 : 1) * (0.5 + this.cfg.crowd * 0.5) + (homeTeam || this.cfg.neutral ? 0 : this.pulse.ftPressure()) : late ? 0.5 : 0),
      slider: this.cfg.sliders.shooting ?? 50,
      exec: (this.isUser(t) ? 1 + this.diff.user_shot_bonus : this.diff.execution) * (p.style === 'fade' ? 0.93 : 1),
    };
    const pMake = makeProbability(p.p, env, this.k.shooting);
    const good = this.rng() < pMake;
    const off = aimOffset(this.rng, good, this.k.shooting);
    if (kind === 'dunk' && good) { off.along = 0; off.side = 0; }
    // Release point: above the head, at the top of the jump.
    const fx = Math.cos(p.face), fz = Math.sin(p.face);
    b.x = p.x + fx * 0.6; b.z = p.z + fz * 0.6;
    b.y = kind === 'dunk' ? 10.6 : kind === 'layup' ? p.reachFt + p.y - 0.4 : p.heightFt * 1.05 + p.y + 0.5;
    const hx = dir * COURT.rimX, hz = 0;
    if (kind === 'layup') {
      // Laid up off the glass or over the front rim: the hand is never under the ring or behind the
      // board, so a gather that ends too deep lays it up from a makeable spot on the court side.
      const K = this.k.shooting;
      let rx = b.x - hx, rz = b.z - hz;
      if (rx * dir > -0.2) rx = -dir * Math.max(0.6, Math.abs(rx)); // past the rim: reverse it in from the front
      const rd = Math.hypot(rx, rz) || 1;
      const want = Math.max(rd, K.layup_min_release_ft);
      b.x = hx + rx / rd * want; b.z = hz + rz / rd * want;
      b.y = Math.max(b.y, this.k.physics.rim_height + K.layup_min_above_rim_ft);
    }
    const ax = hx - b.x, az = hz - b.z, ah = Math.hypot(ax, az) || 1;
    const tx = hx + (ax / ah) * off.along - (az / ah) * off.side, tz = hz + (az / ah) * off.along + (ax / ah) * off.side;
    const target = { x: tx, y: this.k.physics.rim_height + 0.02, z: tz };
    const horiz = Math.hypot(target.x - b.x, target.z - b.z);
    const T = kind === 'dunk' ? 0.12 : flightTime(horiz, b.y - target.y > 0 ? 0 : target.y - b.y, entryAngle(kind, horiz, p.p.r.mid), this.k.physics.gravity);
    let v = kind === 'dunk' ? { x: 0, y: 0, z: 0 } : ballistic(b, target, Math.max(0.35, T), this.k.physics.gravity);
    if (kind === 'dunk') {
      // The hand takes the ball over the ring: start just above the rim on the dunker's side and
      // throw it down. A good dunk goes through the middle; a bad one is jammed off the front rim.
      const ux = -ax / ah, uz = -az / ah; // from the rim toward the dunker
      const startOff = good ? 0.35 : 0.95;
      b.x = hx + ux * startOff; b.z = hz + uz * startOff; b.y = this.k.physics.rim_height + 0.85;
      v = good ? { x: -ux * 2.5, y: -16, z: -uz * 2.5 } : { x: -ux * 4, y: -10, z: -uz * 4 };
    }
    b.vx = v.x; b.vy = v.y; b.vz = v.z; b.spin = -6;
    b.mode = 'air'; b.holder = null; b.pass = null; b.airT = 0; b.lastTouch = t; b.lastToucher = p;
    const a = toAttack(p.x, p.z, dir);
    const assist = this.lastPasser && this.lastPasser.team === t && this.time - this.lastPassAt < 4.5 && p.catchT < 4 && this.lastPasser !== p ? this.lastPasser : null;
    const shot: ShotInfo = {
      shooter: p, three, value: kind === 'ft' ? 1 : three ? 3 : 2, kind, u: a.u, v: a.v, dir,
      assistFrom: assist, secondChance: this.possSecondChance, fastBreak: this.possFromSteal && this.time - this.possStart < 7,
      fouledBy: null, counted: false, made: false, touchedRim: false, releasedAt: this.time,
      beforeBuzzer: this.clock > 0, pMake, timing: Number.isNaN(timing) ? 0 : timing, blocked: false,
    };
    if (kind === 'ft' && this.pending.kind === 'ft') shot.ftLast = this.pending.n >= this.pending.total;
    b.shot = shot;
    p.act = kind === 'ft' ? 'ft' : p.act; p.actT = Math.max(p.actT, 0); p.actDur = 0.7; p.laneT = 0; p.closelyT = 0;
    if (kind === 'ft') { p.act = 'idle'; return; }
    this.shotRunning = false; // shot clock stays at its value; resets when the ball hits the rim
    this.emit({ t: 'shot', pid: p.p.id, kind, three });
    // Block: a jumping, close, taller defender at release.
    if (closest && cd < 3.4 && closest.y > 0.35 && kind !== 'dunk') {
      const pb = 0.12 + closest.p.r.block / 280 + (closest.p.heightIn - p.p.heightIn) / 60 - (kind === 'jumper' ? 0.05 : 0);
      if (this.rng() < clamp(pb, 0.02, 0.45)) {
        shot.blocked = true;
        const ang = Math.atan2(p.z - closest.z, p.x - closest.x) + range(this.rng, -0.8, 0.8);
        b.vx = Math.cos(ang) * range(this.rng, 10, 20); b.vz = Math.sin(ang) * range(this.rng, 10, 20); b.vy = range(this.rng, -6, 4);
        b.lastTouch = closest.team; b.lastToucher = closest;
        this.box.teams[closest.team].players[closest.p.id].blk++;
        this.emit({ t: 'block', team: closest.team, pid: closest.p.id });
        this.say(closest.team, `${closest.name} with the block on ${p.name}!`);
        this.resolveShot(false);
        b.mode = 'loose';
        return;
      }
    }
    // Shooting foul: heavy contest by an undisciplined defender.
    if (closest && cd < 3.2) {
      const pf = this.k.fouls.shooting_foul_base * (1 + contest) * (kind === 'layup' || kind === 'dunk' ? 2.6 : 1) * (1.2 - this.discipline(closest)) * (1 + ((this.cfg.sliders.fouls ?? 50) - 50) / 80) * 2.2;
      if (this.rng() < pf) shot.fouledBy = closest;
    }
    if (shot.fouledBy) {
      const f = shot.fouledBy;
      this.recordFoul(f, 'shooting');
      this.emit({ t: 'whistle', reason: 'shooting foul' });
      if (!this.mercyRunning) this.clockRunning = false;
    }
  }

  private releasePass(p: MP, to: MP, kind: 'chest' | 'bounce' | 'overhead' | 'lob'): void {
    const b = this.ball;
    const speed = kind === 'bounce' ? 27 : kind === 'lob' ? 22 : kind === 'overhead' ? 33 : 32 + p.p.r.passing / 20;
    const d0 = this.dist(p, to);
    let T = clamp(d0 / speed, 0.18, 1.6);
    const px = to.x + to.vx * T * 0.9, pz = to.z + to.vz * T * 0.9;
    T = clamp(Math.hypot(px - p.x, pz - p.z) / speed, 0.18, 1.6);
    // Accuracy: worse with low passing, pressure and fatigue.
    const err = (1 - p.p.r.passing / 110) * 1.6 * (1.3 - p.energy * 0.3);
    const tx = px + normal(this.rng, 0, err * 0.5), tz = pz + normal(this.rng, 0, err * 0.5);
    const fx = Math.cos(p.face), fz = Math.sin(p.face);
    b.x = p.x + fx * 0.8; b.z = p.z + fz * 0.8; b.y = kind === 'overhead' || kind === 'lob' ? p.heightFt + 0.6 : p.heightFt * 0.62;
    let v;
    if (kind === 'bounce') {
      // Aim at the floor 62% of the way; the hardwood bounce brings it up to the receiver.
      const bx = b.x + (tx - b.x) * 0.62, bz = b.z + (tz - b.z) * 0.62;
      v = ballistic(b, { x: bx, y: this.k.physics.ball_radius, z: bz }, T * 0.55, this.k.physics.gravity);
    } else {
      v = ballistic(b, { x: tx, y: kind === 'lob' ? to.reachFt + 0.3 : to.heightFt * 0.7, z: tz }, kind === 'lob' ? T * 1.5 : T, this.k.physics.gravity);
    }
    b.vx = v.x; b.vy = v.y; b.vz = v.z; b.spin = 3;
    b.mode = 'air'; b.holder = null; b.shot = null; b.airT = 0; b.lastTouch = p.team; b.lastToucher = p;
    b.pass = { from: p, to, kind, rolled: new Set(), inbound: this.phase === 'inbound' };
    if (this.phase === 'inbound') {
      // The throw-in is released: play is live; the clock starts when it is touched in bounds.
      this.phase = 'live'; this.phaseT = 0;
      if (!(this.pending.kind === 'inbound' && this.pending.reason === 'made basket')) this.clockRunning = false;
      this.inbounder = null;
    }
    p.act = 'pass'; p.actT = 0.14; p.actDur = 0.35; p.closelyT = 0;
    this.lastPasser = p; this.lastPassAt = this.time;
    if (!to.user || this.isUser(to.team)) { to.act = 'catch'; to.actT = 0; to.actDur = T + 0.4; to.tx = tx; to.tz = tz; to.want = 0.7; to.thinkT = T + 0.1; }
    this.emit({ t: 'pass', kind });
  }

  // ---------------------------------------------------------------- movement
  private benchBehaviour(p: MP): void {
    const d = Math.hypot(p.tx - p.x, p.tz - p.z);
    if (this.phase === 'timeout' || this.phase === 'break') {
      if (p.act === 'sit') { p.act = 'huddle'; }
    }
    if (d < 0.4 && this.phase !== 'timeout') { p.act = 'sit'; p.vx = 0; p.vz = 0; p.face = Math.PI / 2; }
  }

  private movePlayers(dt: number): void {
    const mv = this.k.movement, speedSl = 1 + ((this.cfg.sliders.speed ?? 50) - 50) / 250;
    for (const p of this.players) {
      if (p.act === 'sit') { p.energy = Math.min(1, p.energy + mv.fatigue_recover_bench * dt * (1 + ((this.cfg.sliders.fatigue ?? 50) - 50) / 100)); continue; }
      if (!p.onCourt) { p.tx = p.benchX; p.tz = p.benchZ; p.want = 0.55; p.energy = Math.min(1, p.energy + mv.fatigue_recover_bench * dt * 0.5); }
      const dx = p.tx - p.x, dz = p.tz - p.z, d = Math.hypot(dx, dz);
      let top = p.want <= 1 ? p.want * p.maxRun : lerp(p.maxRun, p.maxSprint, (p.want - 1) / 0.35);
      top *= (0.78 + 0.22 * p.energy) * speedSl;
      if (this.holderIs(p)) top *= mv.dribble_mul * (p.move === 'hesitation' ? 0.3 : p.move === 'spin' ? 0.8 : p.move === 'inout' ? 0.6 : 1);
      if (p.beatenT > 0) top *= 0.25;
      if (p.act === 'ft' || p.act === 'inbound' || (this.phase === 'ft' && p.act !== 'move' && this.ball.mode !== 'air' && this.ball.mode !== 'loose')) top = Math.min(top, p.maxRun * 0.5);
      // Defensive slide / backpedal: moving away from the facing direction is slower.
      if (p.faceTarget !== null && d > 0.3) {
        const cosA = (dx * Math.cos(p.face) + dz * Math.sin(p.face)) / d;
        if (cosA < -0.3) top *= mv.backpedal_mul; else if (cosA < 0.5) top *= mv.slide_mul + 0.15;
      }
      const arrive = Math.min(top, d * 2.4);
      let wx = d > 0.05 ? dx / d * arrive : 0, wz = d > 0.05 ? dz / d * arrive : 0;
      if (p.y > 0.02) { wx = p.vx; wz = p.vz; } // airborne: no steering
      const ax = wx - p.vx, az = wz - p.vz, am = Math.hypot(ax, az);
      const curSp = Math.hypot(p.vx, p.vz);
      const decel = (wx * p.vx + wz * p.vz) < curSp * curSp * 0.5;
      const lim = p.accel * (decel ? mv.decel_mul : 1) * (0.75 + 0.25 * p.energy) * dt;
      if (am > lim) { p.vx += ax / am * lim; p.vz += az / am * lim; } else { p.vx = wx; p.vz = wz; }
      if (am > lim * 0.95 && curSp > 9 && decel && this.rng() < 0.04) this.emit({ t: 'squeak', x: p.x, z: p.z });
      p.x += p.vx * dt; p.z += p.vz * dt;
      const sp = Math.hypot(p.vx, p.vz);
      p.runPhase += sp * dt * 0.62;
      // Facing.
      let want = p.face;
      if (p.faceTarget !== null) want = p.faceTarget;
      else if (sp > 1.5) want = Math.atan2(p.vz, p.vx);
      let da = want - p.face; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
      p.face += clamp(da, -mv.turn_rate * dt, mv.turn_rate * dt);
      // Energy.
      const drain = sp > p.maxRun * 1.02 ? mv.fatigue_drain_sprint : sp > 4 ? mv.fatigue_drain_run : mv.fatigue_drain_idle;
      const stam = 1.35 - p.p.r.stamina / 99 * 0.7;
      if (this.clockRunning) p.energy = Math.max(0.2, p.energy - drain * stam * dt * (1 + ((this.cfg.sliders.fatigue ?? 50) - 50) / 60));
      if (p.act === 'idle' && sp > 1) p.act = 'move'; else if (p.act === 'move' && sp < 0.5) p.act = 'idle';
      // Stay inside the gym; CPU ball handlers stop at the lines.
      if (this.live && this.holderIs(p) && !p.user) { p.x = clamp(p.x, -COURT.halfLen + 0.5, COURT.halfLen - 0.5); p.z = clamp(p.z, -COURT.halfWid + 0.5, COURT.halfWid - 0.5); }
      p.x = clamp(p.x, -47, 47); p.z = clamp(p.z, -31.5, 30);
    }
    // Body collisions: players cannot pass through one another. Screens are heavy.
    const br = mv.body_radius;
    for (let i = 0; i < this.players.length; i++) {
      const a = this.players[i]; if (a.act === 'sit') continue;
      for (let j = i + 1; j < this.players.length; j++) {
        const c = this.players[j]; if (c.act === 'sit') continue;
        const dx = c.x - a.x, dz = c.z - a.z, dd = dx * dx + dz * dz;
        const min = br * (a.p.look.build + c.p.look.build) * (Math.abs(a.y - c.y) > 2.5 ? 0.3 : 1);
        if (dd >= min * min || dd < 1e-8) continue;
        const d = Math.sqrt(dd), push = (min - d), nx = dx / d, nz = dz / d;
        const wa = this.mass(a), wc = this.mass(c), wsum = wa + wc;
        a.x -= nx * push * (wc / wsum); a.z -= nz * push * (wc / wsum);
        c.x += nx * push * (wa / wsum); c.z += nz * push * (wa / wsum);
        // Kill closing velocity along the contact normal.
        const rv = (c.vx - a.vx) * nx + (c.vz - a.vz) * nz;
        if (rv < 0) { a.vx += nx * rv * 0.5; a.vz += nz * rv * 0.5; c.vx -= nx * rv * 0.5; c.vz -= nz * rv * 0.5; }
        if (this.live && a.team !== c.team && (this.holderIs(a) || this.holderIs(c))) this.driveContact(this.holderIs(a) ? a : c, this.holderIs(a) ? c : a, -rv);
      }
    }
  }

  private mass(p: MP): number {
    let m = p.p.weightLb / 190 * (0.8 + p.p.r.strength / 250);
    if (p.act === 'screen' || p.screenT > 0) m *= 3;
    if (p.act === 'boxout') m *= 1.6;
    return m;
  }

  /** Contact between a ball handler and a defender: charge, block, or play on. */
  private driveContact(h: MP, def: MP, closing: number): void {
    if (closing < 9 || h.act === 'shoot' || def.stealCd > 0.9) return;
    def.stealCd = 1.0; // one call per contact
    const defSet = Math.hypot(def.vx, def.vz) < 2.5;
    const r = this.rng() * (1 + (50 - (this.cfg.sliders.fouls ?? 50)) / 100);
    const base = this.k.fouls.block_charge_base * Math.min(1, (closing - 9) / 10);
    if (r < base) {
      if (defSet && def.beatenT <= 0) this.foul(h, def, 'charge', false);
      else this.foul(def, h, 'blocking', false);
    }
  }

  // ---------------------------------------------------------------- ball
  private updateBall(dt: number): void {
    const b = this.ball;
    if (b.mode === 'held' && b.holder) { this.placeHeldBall(b.holder, dt); return; }
    if (b.mode === 'dead' && !b.holder) {
      // A dead ball still bounces (after a make it drops through the net).
      const o = stepBall(b, dt, this.k.physics);
      if (o.floor > 2) this.emit({ t: 'bounce', x: b.x, z: b.z, v: o.floor });
      if (o.rim > 1) this.emit({ t: 'rim', v: o.rim });
      if (b.shot && !b.shot.counted && o.through === b.shot.dir) this.madeShot(b.shot);
      if (b.shot && !b.shot.counted && (b.y < 1 || o.rim > 0 || b.airT > 3)) {
        if (o.rim > 0) b.shot.touchedRim = true;
        if (b.y < 1 || b.airT > 3) this.resolveShot(false);
      }
      b.airT += dt;
      return;
    }
    if (b.mode === 'dead') return;
    b.airT += dt;
    const o = stepBall(b, dt, this.k.physics);
    if (o.floor > 2) this.emit({ t: 'bounce', x: b.x, z: b.z, v: o.floor });
    if (o.board > 1) this.emit({ t: 'board', v: o.board });
    if (o.rim > 1) this.emit({ t: 'rim', v: o.rim });
    const s = b.shot;
    if (s && !s.counted) {
      if (o.rim > 0 || o.board > 0) {
        if (!s.touchedRim && o.rim > 0) {
          s.touchedRim = true;
          // Shot clock resets when the try touches the ring.
          if (this.rules.shot_clock) { this.shotClock = this.rules.shot_clock_off_reb_reset; this.shotRunning = false; }
        }
        if (b.mode === 'air') b.mode = 'loose';
      }
      if (o.through === s.dir) { this.madeShot(s); return; }
      // A fouled miss: free throws once it is clearly off the rim.
      if (s.fouledBy && ((s.touchedRim && b.vy < 0 && b.y < 9.6) || b.y < 6)) { this.resolveShot(false); return; }
      if (b.vy < 0 && b.y < this.k.physics.rim_height - 0.6 && b.mode === 'air') b.mode = 'loose';
      if (o.floor > 0 && !s.counted) {
        // Air ball.
        this.resolveShot(false);
        if (!s.touchedRim && this.rules.shot_clock && this.shotClock <= 0) { this.violation(s.shooter.team, 'shot clock'); return; }
        b.mode = 'loose';
      }
    }
    if (o.out) {
      if (s && !s.counted) this.resolveShot(false);
      this.outOfBounds(); return;
    }
    // Free throws: missed final attempt that touched the rim is live; one that misses the rim is a violation.
    if (s && s.kind === 'ft' && s.counted && !s.made && this.phase === 'ft') return;
    this.tryCatch();
  }

  /** Puts the held ball in the holder's hand (dribble synchronised with the hand). */
  private placeHeldBall(h: MP, dt: number): void {
    const b = this.ball, r = this.k.physics.ball_radius;
    const fx = Math.cos(h.face), fz = Math.sin(h.face), rx = -fz, rz = fx;
    const moving = Math.hypot(h.vx, h.vz) > 1.2;
    const dribbling = (moving || h.act === 'dribble' || (this.live && h.dribbledSinceCatch && !h.pickedUp)) && h.act !== 'shoot' && h.act !== 'pass' && h.act !== 'layup' && h.act !== 'dunk' && h.act !== 'inbound' && h.act !== 'ft' && !h.pickedUp && h.y < 0.05;
    if (dribbling && this.live) {
      // Dribble styles: a low, quick protect dribble with a defender up, a high push dribble in the
      // open floor, a slow high hesitation; the ball path follows each move.
      const spd = Math.hypot(h.vx, h.vz);
      const near = this.nearestOpp(h).d;
      const protect = near < 4 && spd < 10, push = spd > 13 && near > 6;
      const freq = (1.7 + Math.min(1.1, spd / 12)) * (protect ? 1.35 : push ? 0.85 : 1) * (h.move === 'hesitation' ? 0.55 : 1);
      const prev = h.dribbleT % 1;
      h.dribbleT += dt * freq; h.dribbledSinceCatch = true;
      const ph = h.dribbleT % 1;
      if (prev < 0.5 && ph >= 0.5) this.emit({ t: 'bounce', x: b.x, z: b.z, v: 9 });
      const handY = h.heightFt * (protect ? 0.34 : push ? 0.52 : h.move === 'hesitation' ? 0.56 : 0.45);
      let yBall = r + (handY - r) * Math.abs(Math.cos(Math.PI * ph));
      let side = h.hand * (protect ? 1.05 : 0.85);
      let fwd = protect ? 0.2 : 0.55 + Math.min(0.85, spd * 0.045);
      const mt = h.move ? clamp(1 - Math.max(0, h.moveT) / 0.4, 0, 1) : 0; // move progress 0..1
      if (h.move === 'crossover') side = h.hand * 0.85 * (2 * mt - 1);
      else if (h.move === 'between') { side = h.hand * 0.85 * (2 * mt - 1); fwd = 0.15; yBall = Math.min(yBall, r + 0.9 * Math.abs(Math.cos(Math.PI * mt))); }
      else if (h.move === 'behind') { side = h.hand * 0.85 * (2 * mt - 1); fwd = -0.45; }
      else if (h.move === 'inout') { side = h.hand * (0.85 - Math.sin(Math.PI * mt) * 0.9); }
      else if (h.move === 'spin') { const a = mt * Math.PI * 2 * -h.hand; const s0 = side, f0 = fwd; side = s0 * Math.cos(a) - f0 * Math.sin(a); fwd = s0 * Math.sin(a) + f0 * Math.cos(a); }
      else if (h.move === 'stepback' || h.move === 'retreat') { fwd = 0.35; }
      const prevX = b.x, prevZ = b.z, prevY = b.y;
      b.x = h.x + fx * fwd + rx * side; b.z = h.z + fz * fwd + rz * side; b.y = yBall;
      b.vx = (b.x - prevX) / dt; b.vz = (b.z - prevZ) / dt; b.vy = (b.y - prevY) / dt;
      // Pressure turnovers (rare, rating-driven): a careless dribble near a defender.
      const { p: d, d: dd } = this.nearestOpp(h);
      if (d && dd < 3 && ph > 0.45 && ph < 0.55 && this.rng() < this.k.turnovers.travel_pressure_base * (1.3 - h.p.r.handle / 99) * (1 + d.p.r.steal / 150) * (1 + ((this.cfg.sliders.turnovers ?? 50) - 50) / 80)) {
        this.box.teams[d.team].players[d.p.id].stl++;
        this.emit({ t: 'steal', team: d.team, pid: d.p.id });
        this.say(d.team, `${d.name} pokes it loose from ${h.name}`);
        this.turnover(h, 'steal');
        this.looseFromHolder(h, 6, d);
      }
      return;
    }
    // Held: triple threat at the hip, overhead for inbounds, set point for shots.
    let y = h.heightFt * 0.55 + h.y, f = 0.6, side = h.hand * 0.5;
    if (h.act === 'shoot' || h.act === 'ft') {
      // Set point: each player's own (high, over the head, or a quicker one at the forehead).
      const sp = 0.4 + (h.p.number % 3) * 0.035;
      y = h.heightFt * (0.62 + Math.min(1, h.actT / 0.4) * sp) + h.y; f = 0.35; side = 0.15 * h.hand;
      if (h.style === 'hook') { side = h.hand * (0.9 + Math.min(1, h.actT / 0.4) * 0.6); f = 0.1; }
      if (h.style === 'floater') { f = 0.55; }
    }
    if (h.act === 'layup' || h.act === 'dunk') { y = h.heightFt * 0.7 + h.y + Math.min(1, h.actT / 0.4) * (h.reachFt - h.heightFt * 0.7); f = 0.5; side = 0.3 * h.hand; }
    if (h.act === 'dunk' && h.style === 'tomahawk' && h.y > 0.4) { y = h.reachFt + h.y - 0.2; f = -0.45; side = 0.35 * h.hand; }
    if (h.act === 'dunk' && h.style === 'dunk2') side = 0;
    if (h.act === 'inbound') { y = h.heightFt + 0.5; f = 0.3; side = 0; }
    if (h.act === 'pass') { y = h.heightFt * 0.62 + h.y; f = 0.7; side = 0; }
    b.x = h.x + fx * f + rx * side; b.z = h.z + fz * f + rz * side; b.y = y; b.vx = h.vx; b.vz = h.vz; b.vy = 0;
  }

  /** Loose ball after a strip or fumble. */
  private looseFromHolder(h: MP, speed: number, toward?: MP): void {
    const b = this.ball;
    const a = toward ? Math.atan2(toward.z - h.z, toward.x - h.x) + range(this.rng, -0.6, 0.6) : this.rng() * Math.PI * 2;
    b.mode = 'loose'; b.holder = null; b.vx = Math.cos(a) * speed + h.vx * 0.3; b.vz = Math.sin(a) * speed + h.vz * 0.3; b.vy = 4; b.y = Math.max(1, b.y);
    b.lastTouch = toward ? toward.team : h.team; b.lastToucher = toward ?? h;
    this.poss = -1;
  }

  /** Any player able to reach the ball takes it (catch, rebound, steal, recovery). */
  private tryCatch(): void {
    const b = this.ball;
    if (b.mode !== 'air' && b.mode !== 'loose') return;
    const s = b.shot;
    // A try in flight cannot be touched on the way up or above the rim on the way down (no goaltending).
    if (s && !s.counted && !s.touchedRim && b.mode === 'air') return;
    if (s && !s.counted && b.y > this.k.physics.rim_height - 0.3 && !s.touchedRim) return;
    if (this.phase === 'ft' && s && s.kind === 'ft' && !s.counted) return;
    if (s && s.fouledBy && !s.counted) return;
    let best: MP | null = null, bs = -1e9;
    const pass = b.pass;
    for (const p of this.players) {
      if (!p.onCourt || p.act === 'sit') continue;
      if (pass && p === pass.from && b.airT < 0.4) continue;
      // A shooter landing from his own try needs a moment before he can chase the rebound.
      if (s && p === s.shooter && this.time - s.releasedAt < 1.0) continue;
      const hd = Math.hypot(b.x - p.x, b.z - p.z);
      const top = p.reachFt + p.y + 0.3, low = p.y + 0.2;
      let reach = (b.y < 3 ? 2.1 : 1.5) + (p.p.wingspanIn - p.p.heightIn) / 24;
      if (pass && p === pass.to) reach += 0.5;
      if (hd > reach || b.y > top || b.y < low) continue;
      // Interceptions: defenders get one roll per pass.
      if (pass && p.team !== pass.from.team && !pass.rolled.has(this.players.indexOf(p))) {
        pass.rolled.add(this.players.indexOf(p));
        const pi = Math.max(0.03, 0.06 + p.p.r.steal / 420 - pass.from.p.r.passing / 600 + (pass.kind === 'lob' ? 0.08 : 0) + (pass.kind === 'bounce' ? -0.03 : 0)) * (1 + ((this.cfg.sliders.turnovers ?? 50) - 50) / 80);
        const r = this.rng();
        if (r < pi * 0.55) { this.interception(p); return; }
        if (r < pi) { // deflection
          b.vx = -b.vx * 0.3 + range(this.rng, -6, 6); b.vz = -b.vz * 0.3 + range(this.rng, -6, 6); b.vy = Math.abs(b.vy) * 0.3 + 3;
          b.mode = 'loose'; b.pass = null; b.lastTouch = p.team; b.lastToucher = p; this.frontcourt = false;
          return;
        }
        continue;
      }
      if (pass && p.team !== pass.from.team) continue;
      const reb = s && s.counted !== undefined ? (p.team === s.shooter.team ? p.p.r.oreb : p.p.r.dreb + 25) : 50;
      const score = (pass && p === pass.to ? 100 : 0) - hd * 3 + reb / 25 + p.y * 3 + this.rng() * 2.5;
      if (score > bs) { bs = score; best = p; }
    }
    if (best) this.gainBall(best);
  }

  private interception(p: MP): void {
    const passer = this.ball.pass!.from;
    this.box.teams[p.team].players[p.p.id].stl++;
    this.emit({ t: 'steal', team: p.team, pid: p.p.id });
    this.say(p.team, `${p.name} picks off the pass from ${passer.name}!`);
    this.turnover(passer, 'bad pass');
    this.ball.pass = null;
    this.gainPossession(p, 'steal');
  }

  /** A player secures the ball. */
  private gainBall(p: MP): void {
    const b = this.ball, s = b.shot, pass = b.pass;
    if (s && !s.counted) this.resolveShot(false);
    if (this.phase === 'break' || this.phase === 'final' || this.phase === 'dead') return;
    const wasShot = !!s && s.counted && !s.made;
    b.shot = null; b.pass = null;
    if (wasShot && s) {
      const off = p.team === s.shooter.team;
      const l = this.box.teams[p.team].players[p.p.id];
      if (off) l.oreb++; else l.dreb++;
      if (off && p === s.shooter) this.selfRebounds++;
      this.emit({ t: 'rebound', team: p.team, pid: p.p.id, off });
      if (s.kind === 'ft' && this.phase === 'ft') { this.phase = 'live'; this.phaseT = 0; this.clockRunning = this.clock > 0; }
      if (this.rules.shot_clock) this.shotClock = this.rules.shot_clock_off_reb_reset;
      if (off) { this.possSecondChance = true; this.giveTo(p, false); }
      else this.gainPossession(p, 'rebound');
      if (p.y > 0.3 && off && distToHoop(p.x, p.z, this.dir(p.team)) < 6 && p.p.r.close > 55 && !p.user) { /* putback handled by AI */ }
      return;
    }
    if (pass && pass.inbound) {
      // Inbound completed: clock starts on the touch.
      this.phase = 'live'; this.phaseT = 0; this.clockRunning = this.clock > 0;
      if (p.team !== pass.from.team) { this.gainPossession(p, 'steal'); return; }
    }
    if (this.phase === 'jumpball') { this.phase = 'live'; this.clockRunning = true; }
    if (this.poss !== p.team) this.gainPossession(p, b.lastTouch === p.team ? 'recover' : 'loose');
    else this.giveTo(p, true);
    if (pass && p === pass.to) this.emit({ t: 'catch' });
  }

  /** Possession changes to p's team (or is established). */
  private gainPossession(p: MP, how: 'steal' | 'rebound' | 'recover' | 'loose' | 'inbound'): void {
    const changed = this.poss !== p.team;
    this.poss = p.team; this.possStart = this.time;
    this.possFromSteal = how === 'steal' || how === 'rebound';
    this.possSecondChance = false;
    this.frontcourt = inFrontcourt(p.x, this.dir(p.team));
    if (changed) {
      this.box.teams[p.team].possessions++;
      if (this.rules.shot_clock) { this.shotClock = this.rules.shot_clock; }
      const t = this.teams[p.team];
      t.transition = how === 'steal' || how === 'rebound' ? 4 + t.tempo / 25 : 0;
      t.pnr = null;
      // The user's defender switches to whoever is nearest the ball.
      const ot = this.teams[this.opp(p.team)];
      if (ot.setup.control === 'user' && !ot.setup.userPid) {
        let best = ot.onc[0], bd = 1e9;
        for (const q of ot.onc) { const d = this.dist(q, p); if (d < bd) { bd = d; best = q; } }
        ot.ctrl = best;
      }
    }
    this.giveTo(p, true);
  }

  private giveTo(p: MP, resetDribble: boolean): void {
    const b = this.ball;
    b.mode = 'held'; b.holder = p; b.lastTouch = p.team; b.lastToucher = p; b.airT = 0;
    this.poss = p.team;
    if (resetDribble) { p.dribbledSinceCatch = false; p.pickedUp = false; }
    p.catchT = 0; p.closelyT = 0;
    if (p.act === 'catch' || p.act === 'jump' || p.act === 'move' || p.act === 'idle' || p.act === 'steal' || p.act === 'boxout' || p.act === 'screen') { p.act = 'idle'; p.actDur = 0; }
    if (this.live && this.rules.shot_clock) this.shotRunning = true;
    // Backcourt violation: a team with frontcourt status that brings the ball back.
    const dir = this.dir(p.team);
    if (this.live && this.frontcourt && p.x * dir < -0.5 && b.lastToucher && b.lastToucher.team === p.team && this.lastPasser && this.lastPasser.team === p.team && this.time - this.lastPassAt < 2) {
      this.violation(p.team, 'backcourt'); return;
    }
    if (inFrontcourt(p.x, dir)) this.frontcourt = true;
    p.thinkT = Math.min(p.thinkT, 0.15);
  }

  /** Records a made shot. */
  private madeShot(s: ShotInfo): void {
    if (s.counted) return;
    s.counted = true; s.made = true;
    const t = s.shooter.team, pid = s.shooter.p.id, period = this.period;
    if (s.kind === 'ft') {
      recordFT(this.box, t, pid, true, period, !this.isStarter(s.shooter));
      this.afterPoints(t, 1);
      this.emit({ t: 'ft', team: t, pid, made: true, n: this.pending.kind === 'ft' ? this.pending.n : 1, total: this.pending.kind === 'ft' ? this.pending.total : 1 });
      this.ftAfter(true);
      return;
    }
    const clutch = this.period >= this.rules.periods && this.clock < 30 && Math.abs(this.score()[0] - this.score()[1]) <= 3;
    recordFG(this.box, t, pid, true, {
      period, u: s.u, v: s.v, three: s.three, paint: s.u < 19 && Math.abs(s.v) < 6, secondChance: s.secondChance,
      fastBreak: s.fastBreak, bench: !this.isStarter(s.shooter),
    }, s.assistFrom?.p.id);
    this.afterPoints(t, s.value);
    s.shooter.shotHot = clamp(s.shooter.shotHot + 0.3, -1, 1);
    const and1 = !!s.fouledBy;
    this.emit({ t: 'score', team: t, pts: s.value, pid, kind: s.kind, three: s.three, dunk: s.kind === 'dunk', and1, clutch });
    this.emit({ t: 'swish' });
    this.say(t, `${s.shooter.name} ${s.kind === 'dunk' ? 'throws it down' : s.three ? 'drains a three' : s.kind === 'layup' ? 'scores the layup' : 'hits the jumper'}${s.assistFrom ? ` (assist ${s.assistFrom.name})` : ''}${and1 ? ' — and one!' : ''}`);
    this.ball.mode = 'dead'; this.ball.holder = null;
    if (and1) {
      this.deadBall('', { kind: 'ft', team: t, shooter: s.shooter, n: 1, total: 1, oneAndOne: false });
    } else {
      // NFHS: the clock does not stop after a made field goal.
      const dir = s.dir;
      this.deadBall('', this.inboundPending(this.opp(t), dir * COURT.halfLen, 0, true, 'made basket'), false);
    }
    if (!s.beforeBuzzer || this.buzzerPending) this.endOfPeriodCheck();
  }

  private inboundPending(team: 0 | 1, x: number, z: number, baseline: boolean, reason: string): Pending {
    this.setupInbound(team, x, z, baseline, reason);
    return this.pending;
  }

  /** Resolves a missed (or blocked) field goal attempt for the box score. */
  private resolveShot(made: boolean): void {
    const s = this.ball.shot;
    if (!s || s.counted) return;
    s.counted = true; s.made = made;
    const t = s.shooter.team, pid = s.shooter.p.id;
    if (s.kind === 'ft') {
      recordFT(this.box, t, pid, false, this.period, !this.isStarter(s.shooter));
      this.emit({ t: 'ft', team: t, pid, made: false, n: this.pending.kind === 'ft' ? this.pending.n : 1, total: this.pending.kind === 'ft' ? this.pending.total : 1 });
      this.ftAfter(false);
      return;
    }
    recordFG(this.box, t, pid, false, { period: this.period, u: s.u, v: s.v, three: s.three, paint: false, secondChance: s.secondChance, fastBreak: s.fastBreak, bench: !this.isStarter(s.shooter) });
    s.shooter.shotHot = clamp(s.shooter.shotHot - 0.2, -1, 1);
    this.emit({ t: 'miss', team: t, pid, three: s.three });
    if (s.fouledBy) {
      // Shooting foul on a miss: 2 or 3 free throws once the ball is dead.
      this.ball.mode = 'dead';
      this.deadBall('', { kind: 'ft', team: t, shooter: s.shooter, n: 1, total: s.value, oneAndOne: false });
      return;
    }
    if (this.buzzerPending) { this.ball.mode = 'dead'; this.endOfPeriodCheck(); }
  }

  /** After a free throw attempt resolves. */
  private ftAfter(made: boolean): void {
    if (this.pending.kind !== 'ft') return;
    const pd = this.pending;
    const last = pd.n >= pd.total && !(pd.oneAndOne && made && pd.n === 1);
    if (pd.oneAndOne && pd.n === 1 && made) { pd.total = 2; }
    if (!last && !(pd.oneAndOne && !made)) {
      pd.n++;
      this.ball.mode = 'dead';
      this.phase = 'dead'; this.phaseT = 0; // short pause, then the next attempt
      return;
    }
    if (made) {
      this.ball.mode = 'dead';
      this.deadBall('', this.inboundPending(this.opp(pd.team), this.dir(pd.team) * COURT.halfLen, 0, true, 'free throw'), true);
    }
    // Missed last free throw: the ball is live once it touches the ring; handled in updatePhase.
  }

  private isStarter(p: MP): boolean { return p.idx < 5; }

  /** Applies points to runs and plus-minus. */
  private afterPoints(team: 0 | 1, pts: number): void {
    const on: [string[], string[]] = [this.teams[0].onc.map(p => p.p.id), this.teams[1].onc.map(p => p.p.id)];
    plusMinus(this.box, team, pts, on);
    const t = this.teams[team], o = this.teams[this.opp(team)];
    t.run += pts; o.run = 0; t.lastScoreAt = this.time;
    if (t.run >= 8 && (t.run - pts) < 8) this.emit({ t: 'run', team, pts: t.run });
    // Mercy rule: running clock from the configured period at the configured margin.
    const [h, a] = this.score();
    if (this.rules.mercy.enabled && this.period >= this.rules.mercy.from_period && Math.abs(h - a) >= this.rules.mercy.diff && !this.mercyRunning) {
      this.mercyRunning = true; this.say(-1, 'Running clock in effect (mercy rule).');
    }
  }

  /** Records a foul on the stat sheet and team count. */
  private recordFoul(f: MP, kind: string): void {
    f.fouls++;
    this.box.teams[f.team].players[f.p.id].pf++;
    if (kind !== 'charge') this.teams[f.team].fouls++;
    this.emit({ t: 'foul', team: f.team, pid: f.p.id, kind, shooting: kind === 'shooting' });
    this.say(f.team, `Foul on ${f.name} (${kind}) — ${f.fouls} personal${f.fouls >= this.rules.foul_out ? ', fouled out' : ''}`);
    if (f.fouls >= this.rules.foul_out) {
      // Disqualified: must be replaced at the next opportunity.
      const t = this.teams[f.team];
      const sub = t.players.filter(p => !p.onCourt && p.fouls < this.rules.foul_out).sort((a, b) => overall(b.p) - overall(a.p))[0];
      if (sub) t.subQueue.push([f, sub]);
    }
  }

  /** A non-shooting foul by `f` on `on`. */
  foul(f: MP, on: MP, kind: string, intentional: boolean): void {
    if (!this.live) return;
    this.recordFoul(f, kind);
    if (kind === 'charge') {
      this.turnover(on === f ? f : f, 'offensive foul');
      this.deadBall('charge', this.inboundPending(on.team, f.x, f.z, false, 'offensive foul'));
      return;
    }
    const fouledTeam = on.team;
    const t = this.teams[f.team];
    let pend: Pending;
    const bonusMode = this.rules.bonus_mode;
    if (intentional) pend = { kind: 'ft', team: fouledTeam, shooter: on, n: 1, total: 2, oneAndOne: false, thenPossession: fouledTeam };
    else if (bonusMode === 'nfhs2023' && t.fouls >= this.rules.bonus_at) pend = { kind: 'ft', team: fouledTeam, shooter: on, n: 1, total: 2, oneAndOne: false };
    else if (bonusMode === 'oneAndOne' && t.fouls >= this.rules.double_bonus_at) pend = { kind: 'ft', team: fouledTeam, shooter: on, n: 1, total: 2, oneAndOne: false };
    else if (bonusMode === 'oneAndOne' && t.fouls >= this.rules.bonus_at) pend = { kind: 'ft', team: fouledTeam, shooter: on, n: 1, total: 1, oneAndOne: true };
    else pend = this.inboundPending(fouledTeam, on.x, on.z, false, 'foul');
    if (this.ball.mode === 'held' && this.ball.holder) this.ball.holder.act = 'idle';
    if (this.rules.shot_clock && pend.kind === 'inbound') this.shotClock = Math.max(this.shotClock, this.rules.shot_clock_foul_reset);
    this.deadBall('foul', pend);
  }

  /** Records a turnover. */
  private turnover(p: MP, kind: string): void {
    this.box.teams[p.team].players[p.p.id].tov++;
    this.emit({ t: 'turnover', team: p.team, pid: p.p.id, kind });
    if (kind !== 'steal' && kind !== 'bad pass') this.say(p.team, `Turnover: ${p.name} (${kind})`);
  }

  /** A violation by `team`: ball to the opponent. */
  violation(team: 0 | 1, kind: string): void {
    if (!this.live && this.phase !== 'inbound' && this.phase !== 'ft') return;
    const h = this.ball.holder ?? this.ball.lastToucher;
    if (h && h.team === team) this.turnover(h, kind);
    this.emit({ t: 'violation', team, kind });
    this.say(team, `Violation: ${kind}`);
    const x = h ? h.x : this.ball.x, z = h ? h.z : this.ball.z;
    if (kind === 'shot clock') this.emit({ t: 'buzzer', kind: 'shot' });
    this.ball.holder = null; this.ball.shot = null; this.ball.pass = null;
    this.deadBall(kind, this.inboundPending(this.opp(team), x, z, Math.abs(x) > COURT.halfLen - 4 && kind !== 'backcourt', kind));
  }

  private outOfBounds(): void {
    const b = this.ball;
    const team = b.lastTouch;
    // A missed shot or a loose rebound knocked out is a change of possession, not a turnover.
    const offMiss = !!b.shot || this.poss === -1;
    if (b.lastToucher && this.poss === team && !offMiss) this.turnover(b.lastToucher, 'out of bounds');
    this.emit({ t: 'violation', team, kind: 'out of bounds' });
    b.holder = null; b.shot = null; b.pass = null;
    const baseline = Math.abs(b.x) >= COURT.halfLen;
    this.deadBall('out of bounds', this.inboundPending(this.opp(team), b.x, b.z, baseline, 'out of bounds'));
  }

  // ---------------------------------------------------------------- phases
  private updatePhase(dt: number): void {
    const b = this.ball;
    switch (this.phase) {
      case 'jumpball': {
        // Players take their spots; the official tosses the ball; the centres jump.
        if (this.phaseT > 2.2 * this.pauseScale + 0.3 && !this.jumpDone) {
          this.jumpDone = true;
          b.mode = 'loose'; b.x = 0; b.z = 0; b.y = 7; b.vx = 0; b.vz = 0; b.vy = 17; b.holder = null; b.shot = null; b.pass = null;
        }
        if (this.jumpDone && b.vy < 4 && b.y > 9) {
          const c0 = this.teams[0].onc.reduce((a, c) => (Math.abs(c.x) + Math.abs(c.z) < Math.abs(a.x) + Math.abs(a.z) ? c : a));
          const c1 = this.teams[1].onc.reduce((a, c) => (Math.abs(c.x) + Math.abs(c.z) < Math.abs(a.x) + Math.abs(a.z) ? c : a));
          if (c0.y === 0 && c0.jumpCd === 0) this.jump(c0, 1);
          if (c1.y === 0 && c1.jumpCd === 0) this.jump(c1, 1);
        }
        if (this.jumpDone && b.vy < 0 && b.y < 11.5 && b.mode === 'loose' && b.y > 8) {
          const c0 = this.teams[0].onc.reduce((a, c) => (Math.abs(c.x) + Math.abs(c.z) < Math.abs(a.x) + Math.abs(a.z) ? c : a));
          const c1 = this.teams[1].onc.reduce((a, c) => (Math.abs(c.x) + Math.abs(c.z) < Math.abs(a.x) + Math.abs(a.z) ? c : a));
          const s0 = c0.reachFt + c0.y + this.rng() * 0.8 + c0.p.r.vertical / 200, s1 = c1.reachFt + c1.y + this.rng() * 0.8 + c1.p.r.vertical / 200;
          const w = s0 >= s1 ? c0 : c1, team = w.team;
          const mates = this.teams[team].onc.filter(p => p !== w);
          const tgt = mates.sort((a, c) => (a.x * -this.dir(team)) - (c.x * -this.dir(team)))[0];
          const a = Math.atan2(tgt.z - b.z, tgt.x - b.x);
          b.vx = Math.cos(a) * 14; b.vz = Math.sin(a) * 14; b.vy = 2;
          b.lastTouch = team; b.lastToucher = w;
          this.arrow = this.opp(team);
          this.emit({ t: 'tip' });
          this.say(team, `${w.name} wins the tip.`);
          this.phase = 'live'; this.phaseT = 0; this.clockRunning = true;
          this.emit({ t: 'period', period: 1, ended: false });
        }
        break;
      }
      case 'dead': {
        if (this.buzzerPending && (!b.shot || b.shot.counted)) { this.endOfPeriodCheck(); break; }
        if (this.clock <= 0 && this.pending.kind !== 'ft' && (!b.shot || b.shot.counted)) { this.endOfPeriodCheck(); if (this.phase !== 'dead') break; }
        this.positionsForPending();
        const K = this.k.inbound;
        const made = this.pending.kind === 'inbound' && this.pending.reason === 'made basket';
        if (this.phaseT > (made ? K.made_basket_pause : K.other_pause_scale * this.pauseScale + K.other_pause_base)) {
          const p = this.pending;
          if (p.kind === 'inbound') this.beginInbound();
          else if (p.kind === 'ft') this.beginFT();
          else if (p.kind === 'periodEnd') this.endOfPeriodCheck();
        }
        break;
      }
      case 'inbound': {
        this.positionsForPending();
        const ib = this.inbounder;
        const pd = this.pending;
        if (!ib || pd.kind !== 'inbound' || !ib.onCourt) { this.beginInbound(); break; }
        const K = this.k.inbound;
        if (b.holder !== ib && b.mode !== 'air') {
          // Go get the ball. After a make it lies under the net, so he picks it up there and walks it out;
          // otherwise it is waiting at the spot. Never mid-court: if he is blocked he is placed at the spot.
          const loose = pd.reason === 'made basket' && Math.hypot(b.x - pd.x, b.z - pd.z) < 14 && b.y < 6;
          const gx = loose ? b.x : pd.x, gz = loose ? b.z : pd.z;
          ib.tx = gx; ib.tz = gz; ib.want = 1; ib.faceTarget = null;
          if (Math.hypot(ib.x - gx, ib.z - gz) < K.pickup_ft || this.phaseT > K.fallback_s) {
            if (this.phaseT > K.fallback_s) { ib.x = pd.x; ib.z = pd.z; ib.vx = 0; ib.vz = 0; }
            b.mode = 'held'; b.holder = ib; b.vx = b.vy = b.vz = 0; ib.act = 'inbound'; ib.actT = 0; ib.dribbledSinceCatch = false; ib.pickedUp = false;
            this.inboundT = 0;
          }
        } else if (b.holder === ib) {
          // Walk it out; on a made basket he may run the baseline once outside.
          const out = this.outside(ib);
          if (!out || !(pd.baseline && pd.reason === 'made basket')) { ib.tx = pd.x; ib.tz = pd.z; ib.want = out ? 0.3 : 0.8; }
          else { ib.tx = ib.x; ib.tz = ib.z; ib.want = 0; }
          ib.faceTarget = Math.atan2(-ib.z, -ib.x);
          if (!out) break;
          this.inboundT += dt;
          if (this.inboundT > 5) { this.violation(ib.team, '5-second inbound'); break; }
          if (!(ib.user && this.isUser(ib.team))) {
            const wait = K.pass_wait_s + this.rng() * 0.02;
            if (this.inboundT > wait) {
              const to = this.bestInboundTarget(ib);
              if (to && (this.openness(to) > 3.5 || this.inboundT > 2.6)) this.startPass(ib, to, this.openness(to) < 4 ? 'bounce' : 'chest');
            }
          }
        }
        break;
      }
      case 'ft': {
        this.positionsForPending();
        const pd = this.pending;
        if (pd.kind !== 'ft') break;
        const sh = pd.shooter;
        if (b.mode === 'dead' && this.phaseT > 0.5) { b.mode = 'held'; b.holder = sh; sh.act = 'idle'; }
        if (b.holder === sh && sh.act !== 'ft' && !(sh.user && this.isUser(sh.team)) && this.phaseT > 1.4 * this.pauseScale + 0.2) this.startShot(sh, 'ft');
        // A missed final free throw: live ball once it hits the ring.
        const s = b.shot;
        if (s && s.kind === 'ft' && s.counted && !s.made && (pd.n >= pd.total || pd.oneAndOne)) {
          if (s.touchedRim || b.mode === 'loose') {
            this.phase = 'live'; this.phaseT = 0; this.poss = -1;
            if (this.clock > 0) this.clockRunning = true;
            b.mode = 'loose';
            const s2 = { ...s, kind: 'jumper' as const, counted: true };
            b.shot = s2;
          } else if (b.y < 2 && !s.touchedRim) {
            this.violation(sh.team, 'free throw missed the rim');
          }
        }
        if (s && s.kind === 'ft' && !s.counted && b.mode === 'air' && b.y < 9.2 && b.vy < 0) {
          const hd = Math.hypot(b.x - s.dir * COURT.rimX, b.z);
          if (hd > 1.2 || b.y < 6) this.resolveShot(false);
        }
        break;
      }
      case 'timeout': {
        for (const t of this.teams) for (const p of t.players) {
          if (!p.onCourt) continue;
          p.tx = Math.sign(p.benchX) * 10 + (p.role - 2) * 1.6; p.tz = -COURT.halfWid + 2.5 + (p.role % 2) * 1.6; p.want = 0.6;
          p.act = Math.hypot(p.tx - p.x, p.tz - p.z) < 1 ? 'huddle' : p.act;
          p.faceTarget = null;
        }
        if (this.phaseT > 6 * this.pauseScale + 0.5) { this.phase = 'dead'; this.phaseT = 0; for (const p of this.players) if (p.act === 'huddle') p.act = 'idle'; }
        break;
      }
      case 'break': {
        for (const p of this.players) { if (p.onCourt) { p.tx = p.benchX * 0.7; p.tz = -COURT.halfWid + 3; p.want = 0.5; } }
        if (this.phaseT > this.breakDur * this.pauseScale + 0.5) {
          for (const t of this.teams) for (const p of t.players) if (p.act === 'huddle' || p.act === 'sit') { /* stay */ }
          const team = this.arrow; this.arrow = this.opp(team);
          this.say(team, `Alternating possession: ${this.teams[team].setup.school.name} ball to start period ${this.period}`);
          this.emit({ t: 'period', period: this.period, ended: false });
          this.setupInbound(team, 0, COURT.halfWid, false, 'period start');
          this.phase = 'dead'; this.phaseT = 0; this.clockRunning = false;
          this.ball.mode = 'dead'; this.ball.holder = null; this.ball.x = 0; this.ball.y = 3; this.ball.z = COURT.halfWid;
        }
        break;
      }
      case 'live': {
        this.liveRules(dt);
        break;
      }
      default: break;
    }
  }

  /** Live-ball rule checks: out of bounds by the holder, 3 seconds, closely guarded, backcourt. */
  private liveRules(dt: number): void {
    const b = this.ball, h = b.holder;
    if (this.clock <= 0 && !(b.shot && !b.shot.counted)) {
      this.phase = 'dead'; this.phaseT = 0; this.pending = { kind: 'periodEnd' }; b.mode = 'dead'; b.holder = null;
      this.endOfPeriodCheck(); return;
    }
    if (b.mode === 'held' && h) {
      if (outOfBounds(h.x, h.z)) { this.ball.lastToucher = h; this.ball.lastTouch = h.team; this.ball.x = h.x; this.ball.z = h.z; this.turnover(h, 'stepped out of bounds'); this.emit({ t: 'violation', team: h.team, kind: 'out of bounds' }); b.holder = null; this.deadBall('out of bounds', this.inboundPending(this.opp(h.team), h.x, h.z, Math.abs(h.x) >= COURT.halfLen, 'out of bounds')); return; }
      const dir = this.dir(h.team);
      if (this.frontcourt && h.x * dir < -0.4 && !h.user) { h.tx = Math.max(h.tx * dir, 2) * dir; }
      if (this.frontcourt && h.x * dir < -0.6) { this.violation(h.team, 'backcourt'); return; }
      if (inFrontcourt(h.x, dir)) this.frontcourt = true;
      // NFHS closely guarded: 5 seconds holding or dribbling within 6 ft in the frontcourt.
      const nd = this.nearestOpp(h).d;
      if (inFrontcourt(h.x, dir) && nd < 6 && h.act !== 'shoot') h.closelyT += dt; else h.closelyT = 0;
      if (h.closelyT > 5) { this.violation(h.team, 'closely guarded 5 seconds'); return; }
    }
    // 3 seconds in the lane for the team in control.
    if (this.poss >= 0 && b.mode === 'held' && h && inFrontcourt(h.x, this.dir(this.poss as 0 | 1))) {
      const team = this.poss as 0 | 1, dir = this.dir(team);
      for (const p of this.teams[team].onc) {
        const driving = p === h && Math.hypot(p.vx, p.vz) > 3;
        if (inLane(p.x, p.z, dir) && !driving && p.act !== 'shoot') p.laneT += dt; else p.laneT = 0;
        if (p.laneT > 3) { this.ball.lastToucher = p; this.violation(team, '3 seconds'); return; }
      }
    }
    // Shot clock.
    if (this.rules.shot_clock && this.shotRunning && this.shotClock <= 0 && b.mode === 'held' && this.poss >= 0) {
      this.violation(this.poss as 0 | 1, 'shot clock'); return;
    }
    // Shot clock expiry with no shot in the air (e.g. a loose ball of the offense).
    if (this.rules.shot_clock && this.shotClock <= 0 && b.mode === 'loose' && !b.shot && this.poss >= 0 && this.shotRunning) {
      this.violation(this.poss as 0 | 1, 'shot clock');
    }
  }

  /** Moves everyone to the right spots for the upcoming inbound or free throw. */
  private positionsForPending(): void {
    const pd = this.pending;
    if (pd.kind === 'ft') {
      const dir = this.dir(pd.team), sh = pd.shooter;
      sh.tx = dir * (COURT.ftX - 0.6); sh.tz = 0; sh.want = 0.6; sh.faceTarget = dir > 0 ? 0 : Math.PI;
      const lane = [[7.5, 1], [7.5, -1], [11, 1], [11, -1], [14.5, 1], [14.5, -1]];
      const def = this.teams[this.opp(pd.team)].onc, off = this.teams[pd.team].onc.filter(p => p !== sh);
      const order: (MP | undefined)[] = [def[3] ?? def[0], def[4] ?? def[1], off[2], off[3], def[2], undefined];
      const used = new Set<MP>();
      order.forEach((p, i) => {
        if (!p) return; used.add(p);
        const [u, side] = lane[i];
        p.tx = dir * (COURT.halfLen - u); p.tz = side * (COURT.laneHalfW + 0.9); p.want = 0.6; p.faceTarget = side > 0 ? -Math.PI / 2 : Math.PI / 2;
      });
      let k = 0;
      for (const p of [...def, ...off]) {
        if (used.has(p) || p === sh) continue;
        p.tx = dir * (COURT.halfLen - 28 - (k % 2) * 2); p.tz = (k - 1.5) * 6; p.want = 0.6; p.faceTarget = null; k++;
      }
      return;
    }
    if (pd.kind === 'inbound') {
      const team = pd.team, dir = this.dir(team), opp = this.opp(team);
      const ib = this.inbounder;
      if (ib && this.phase === 'dead') {
        // During the pause he is already on his way to the ball (under the net after a make) or the spot.
        const b = this.ball;
        const loose = pd.reason === 'made basket' && Math.hypot(b.x - pd.x, b.z - pd.z) < 14;
        ib.tx = loose ? b.x : pd.x; ib.tz = loose ? b.z : pd.z; ib.want = 0.9; ib.faceTarget = null;
      }
      const offense = this.teams[team].onc.filter(p => p !== ib);
      const inBack = pd.x * dir < 0;
      offense.forEach((p, i) => {
        if (inBack) {
          // Guards come to the ball; others run up the floor.
          const spots = [[pd.x - dir * 6, clamp(pd.z * 0.4, -14, 14) + 8], [pd.x - dir * 4, clamp(pd.z * 0.4, -14, 14) - 8], [dir * 10, 12], [dir * 14, -10]];
          const [sx, sz] = spots[i % 4]; p.tx = clamp(sx, -40, 40); p.tz = clamp(sz, -23, 23);
        } else {
          const ax = clamp(pd.x, -COURT.halfLen + 3, COURT.halfLen - 3), az = clamp(pd.z, -COURT.halfWid + 3, COURT.halfWid - 3);
          const spots = [[ax - dir * 8, az * 0.5], [ax - dir * 3, az > 0 ? az - 9 : az + 9], [dir * 30, 4], [dir * 20, -8]];
          const [sx, sz] = spots[i % 4]; p.tx = clamp(sx, -40, 40); p.tz = clamp(sz, -23, 23);
        }
        p.want = 0.85; p.faceTarget = null;
      });
      // Defense: pick up their man (or press after a made basket).
      const press = this.teams[opp].press && pd.reason === 'made basket';
      for (const d of this.teams[opp].onc) {
        const m = this.teams[team].onc[d.assign >= 0 && d.assign < 5 ? d.assign : d.role] ?? offense[0];
        const hx = this.dir(team) * COURT.rimX;
        const gap = press ? 2 : 4.5;
        const dx = hx - m.x, dz = -m.z, dd = Math.hypot(dx, dz) || 1;
        d.tx = press || m.x * dir > -10 ? m.x + dx / dd * gap : dir * 26 + (d.role - 2) * 3; d.tz = press || m.x * dir > -10 ? m.z + dz / dd * gap : (d.role - 2) * 4;
        d.want = 0.9; d.faceTarget = Math.atan2(m.z - d.z, m.x - d.x);
      }
    }
  }

  private beginInbound(): void {
    const pd = this.pending;
    if (pd.kind !== 'inbound') return;
    const t = this.teams[pd.team];
    // Usually chosen when the ball went dead (setupInbound); re-pick if he left the floor or changed teams.
    let ib = this.inbounder;
    if (!ib || !ib.onCourt || ib.team !== pd.team || pd.reason !== 'made basket') ib = this.pickInbounder(pd.team, pd.x, pd.z, pd.reason);
    this.inbounder = ib; this.phase = 'inbound'; this.phaseT = 0; this.inboundT = 0;
    this.ball.mode = 'dead'; this.ball.holder = null; this.ball.shot = null; this.ball.pass = null;
    if (this.poss !== pd.team) {
      this.box.teams[pd.team].possessions++;
      this.possStart = this.time; this.possFromSteal = false; this.possSecondChance = false;
      t.transition = 0; t.pnr = null;
    }
    this.poss = pd.team; this.frontcourt = false;
    if (this.rules.shot_clock && pd.reason !== 'foul' && pd.reason !== 'timeout') this.shotClock = this.rules.shot_clock;
    if (this.rules.shot_clock && pd.reason === 'foul') this.shotClock = Math.max(this.shotClock, this.rules.shot_clock_foul_reset);
    if (this.isUser(pd.team) && ib && !t.setup.userPid) t.ctrl = ib;
  }

  private bestInboundTarget(ib: MP): MP | null {
    let best: MP | null = null, bs = -1e9;
    for (const p of this.teams[ib.team].onc) {
      if (p === ib) continue;
      const d = this.dist(p, ib);
      const s = this.openness(p) * 1.2 - Math.abs(d - 12) * 0.2 + (p.p.pos === 'PG' ? 2 : p.p.pos === 'SG' ? 1 : 0);
      if (s > bs && d < 40) { bs = s; best = p; }
    }
    return best;
  }

  private beginFT(): void {
    const pd = this.pending;
    if (pd.kind !== 'ft') return;
    this.phase = 'ft'; this.phaseT = 0;
    this.ball.mode = 'dead'; this.ball.holder = null; this.ball.shot = null; this.ball.pass = null;
    if (!pd.shooter.onCourt) {
      // A disqualified shooter is replaced: his substitute shoots (NFHS).
      const t = this.teams[pd.team];
      pd.shooter = t.onc.find(p => p.role === pd.shooter.role) ?? t.onc[0];
    }
    const sh = pd.shooter;
    if (this.isUser(pd.team) && !this.teams[pd.team].setup.userPid) this.teams[pd.team].ctrl = sh;
  }

  /** Called when the period clock reaches zero (or a buzzer-beater resolves). */
  private endOfPeriodCheck(): void {
    if (this.phase === 'final' || this.phase === 'break') return;
    if (this.clock > 0 && !this.buzzerPending) return;
    if (this.ball.shot && !this.ball.shot.counted && this.ball.shot.beforeBuzzer && this.ball.mode !== 'dead') { this.buzzerPending = true; return; }
    if (this.ball.shot && !this.ball.shot.counted && this.ball.shot.beforeBuzzer) { this.buzzerPending = true; return; }
    this.buzzerPending = false;
    // Free throws awarded on the final play are still shot.
    if (this.pending.kind === 'ft' && (this.phase === 'dead' || this.phase === 'ft')) return;
    const [h, a] = this.score();
    while (this.box.teams[0].byPeriod.length < this.period) this.box.teams[0].byPeriod.push(0);
    while (this.box.teams[1].byPeriod.length < this.period) this.box.teams[1].byPeriod.push(0);
    this.box.periods = Math.max(this.box.periods, this.period);
    this.emit({ t: 'period', period: this.period, ended: true });
    if (this.period >= this.rules.periods && h !== a) {
      this.phase = 'final'; this.phaseT = 0; this.clockRunning = false; this.box.final = true;
      this.ball.mode = 'dead'; this.ball.holder = null;
      this.emit({ t: 'buzzer', kind: 'game' }); this.emit({ t: 'final' });
      this.say(-1, `Final: ${this.cfg.home.school.name} ${h}, ${this.cfg.away.school.name} ${a}`);
      const winner: 0 | 1 = h > a ? 0 : 1;
      for (const p of this.players) { if (p.onCourt) { p.act = p.team === winner ? 'celebrate' : 'dejected'; p.actT = 0; p.want = 0.3; } }
      return;
    }
    this.emit({ t: 'buzzer', kind: 'period' });
    const half = this.period === this.rules.periods / 2;
    this.say(-1, `End of ${this.periodName(this.period)}: ${this.cfg.home.school.name} ${h}, ${this.cfg.away.school.name} ${a}`);
    this.period++;
    if (this.rules.bonus_mode === 'nfhs2023' || half || this.period > this.rules.periods) { this.teams[0].fouls = 0; this.teams[1].fouls = 0; }
    if (this.period > this.rules.periods) for (const t of this.teams) t.timeouts += this.rules.timeouts.per_overtime;
    this.clock = this.periodLength(); this.shotClock = this.rules.shot_clock; this.clockRunning = false; this.shotRunning = false;
    this.phase = 'break'; this.phaseT = 0; this.breakDur = half ? 8 : 3.5;
    this.ball.mode = 'dead'; this.ball.holder = null; this.ball.shot = null; this.ball.pass = null; this.poss = -1;
    this.mercyRunning = false;
    const [h2, a2] = this.score();
    if (this.rules.mercy.enabled && this.period >= this.rules.mercy.from_period && Math.abs(h2 - a2) >= this.rules.mercy.diff) this.mercyRunning = true;
    for (const t of this.teams) { t.run = 0; coachDeadBall(this, t, true); this.applySubs(t); }
  }

  /** Period label: 1st, 2nd, 3rd, 4th, OT, 2OT... */
  periodName(p: number): string {
    if (p > this.rules.periods) { const n = p - this.rules.periods; return n === 1 ? 'OT' : `${n}OT`; }
    return ['1st', '2nd', '3rd', '4th', '5th', '6th'][p - 1] ?? `${p}th`;
  }

  // ---------------------------------------------------------------- clocks
  private updateClocks(dt: number): void {
    const running = this.clockRunning && (this.phase === 'live' || (this.mercyRunning && (this.phase === 'dead' || this.phase === 'inbound' || this.phase === 'ft')) || (this.phase === 'dead' && this.clockRunning) || (this.phase === 'inbound' && this.clockRunning));
    if (running && this.clock > 0) {
      this.clock = Math.max(0, this.clock - dt); this.elapsed += dt;
      for (const t of this.teams) for (const p of t.onc) { p.secOnCourt += dt; this.box.teams[t.idx].players[p.p.id].sec += dt; }
      if (this.clock <= 0) {
        this.clock = 0; this.clockRunning = false;
        if (this.ball.shot && !this.ball.shot.counted && this.ball.mode !== 'held') { this.buzzerPending = true; this.emit({ t: 'buzzer', kind: 'period' }); }
        else if (this.phase === 'live' || this.phase === 'inbound' || this.phase === 'dead') {
          if (this.ball.holder && (this.ball.holder.act === 'shoot' || this.ball.holder.act === 'layup')) this.ball.holder.act = 'idle';
          this.phase = 'dead'; this.phaseT = 0; this.pending = { kind: 'periodEnd' }; this.ball.mode = 'dead'; this.ball.holder = null; this.endOfPeriodCheck();
        }
      }
    }
    if (this.rules.shot_clock && this.shotRunning && this.phase === 'live' && this.clockRunning) {
      this.shotClock = Math.max(0, this.shotClock - dt);
    }
    // Shot clock is turned off when less than its length remains... no: NFHS keeps it; display hides it when greater than game clock.
  }
}

/** Helper for UIs: the angle a player faces as degrees (debug). */
export const faceDeg = (mp: MP): number => Math.round(mp.face / DEG);
