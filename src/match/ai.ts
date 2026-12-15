// Basketball AI. Every player re-evaluates on its own reaction timer: ball and teammate
// positions, defenders, spacing, shot and game clocks, score, tendencies, coach scheme,
// fatigue, fouls. Defenders guard assignments and help; they do not all chase the ball.
import { normal, range } from '../core/rng';
import { overall } from '../sim/players';
import { tuning } from '../data/db';
import { COURT, distToHoop, fromAttack, inFrontcourt, inLane, isThree, toAttack } from './court';
import type { Match, TeamRT } from './engine';
import { makeProbability, type ShotEnv } from './shots';
import type { MP, PlayKind, Scheme } from './types';

/** Per-player AI memory. */
interface Mem { cutT: number; cutX: number; cutZ: number; lastAct: number; helpT: number }
const mem = new WeakMap<MP, Mem>();
const M = (p: MP): Mem => { let x = mem.get(p); if (!x) { x = { cutT: 0, cutX: 0, cutZ: 0, lastAct: 0, helpT: 0 }; mem.set(p, x); } return x; };
const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));

// Offensive spots in attack space (u = ft from end line, v = lateral).
const FIVE_OUT: [number, number][] = [[28, 0], [20, 16], [20, -16], [3, 21], [3, -21]];
const FOUR_OUT: [number, number][] = [[27, 0], [19, 17], [4, -21], [19, -15], [8, 8]];
const ZONES: Record<string, [number, number][]> = {
  zone23: [[21, -8], [21, 8], [7, -12], [5, 0], [7, 12]],
  zone32: [[25, 0], [18, -14], [18, 14], [6, -7], [6, 7]],
  zone131: [[29, 0], [17, -15], [15, 0], [17, 15], [5, 0]],
};

/** Clamps a target to stay inside the court. */
function inCourt(p: MP): void { p.tx = clamp(p.tx, -COURT.halfLen + 0.8, COURT.halfLen - 0.8); p.tz = clamp(p.tz, -COURT.halfWid + 0.8, COURT.halfWid - 0.8); }

/** Team-level thinking: spots, plays, transition, assignments. */
export function teamThink(m: Match, t: TeamRT): void {
  t.transition = Math.max(0, t.transition - 0.4);
  if (t.pnr) { t.pnr.t += 0.4; if (t.pnr.t > 4.5 || !t.pnr.handler.onCourt || m.ball.holder !== t.pnr.handler) t.pnr = null; }
  // Defensive assignments: match by role, then fix mismatches of size on the bigs.
  const o = m.teams[m.opp(t.idx)];
  t.onc.forEach((p, i) => { if (p.assign < 0 || p.assign > 4) p.assign = i; });
  if (m.poss === t.idx && m.live && m.ball.holder && !t.pnr && m.time - m.possStart > 3) {
    const h = m.ball.holder;
    const wantPnr = t.calledPlay === 'pnr' || (!t.calledPlay && !t.play && (h.p.pos === 'PG' || h.p.pos === 'SG') && m.rng() < 0.18 + (100 - t.setup.school.coach.patience) / 400);
    if (wantPnr && inFrontcourt(h.x, m.dir(t.idx))) {
      const bigs = t.onc.filter(p => p !== h && (p.p.pos === 'C' || p.p.pos === 'PF'));
      const s = bigs.sort((a, b) => m.dist(a, h) - m.dist(b, h))[0];
      if (s) { t.pnr = { handler: h, screener: s, t: 0 }; t.calledPlay = null; m.say(t.idx, `${h.name} calls for the screen`); }
    }
  }
  maybeCallPlay(m, t);
  // Box-and-one: the chased man is the opponents' leading scorer on the floor.
  if (t.scheme === 'boxone' && (!t.chase || !t.chase.onCourt)) t.chase = topScorer(m, o);
}

/** Leading scorer on the floor for a team (ties: best overall). */
export function topScorer(m: Match, t: TeamRT): MP | null {
  const box = m.box.teams[t.idx].players;
  let best: MP | null = null, bv = -1;
  for (const q of t.onc) { const v = (box[q.p.id]?.pts ?? 0) * 10 + overall(q.p) / 10; if (v > bv) { bv = v; best = q; } }
  return best;
}

/**
 * Starts an off-ball set play: a screener (a big when there is one) and a cutter (a shooter),
 * neither holding the ball. A called play (Strategy menu) starts on the next half-court trip.
 */
function maybeCallPlay(m: Match, t: TeamRT): void {
  const P = tuning.offense.plays;
  if (t.play) {
    t.play.t += 0.4;
    const h = m.ball.holder;
    const over = t.play.phase === 'cut' ? t.play.t > P.cut_s : t.play.t > P.max_set_s + P.set_s;
    if (over || !h || h.team !== t.idx || !t.play.cutter.onCourt || !t.play.screener.onCourt || h === t.play.screener) t.play = null;
    return;
  }
  const h = m.ball.holder;
  if (m.poss !== t.idx || !m.live || !h || h.team !== t.idx || t.pnr || t.transition > 0) return;
  if (m.time - m.possStart < P.min_possession_s || !inFrontcourt(h.x, m.dir(t.idx))) return;
  const called = t.calledPlay && t.calledPlay in P.kinds ? t.calledPlay as PlayKind : null;
  if (!called && m.rng() > P.call_rate + (100 - t.setup.school.coach.patience) / P.patience_div) return;
  const others = t.onc.filter(q => q !== h && !q.user);
  if (others.length < 2) return;
  const bigs = others.filter(q => q.p.pos === 'C' || q.p.pos === 'PF');
  const screener = (bigs.length ? bigs : others).sort((a, b) => b.p.weightLb - a.p.weightLb)[0];
  const cutter = others.filter(q => q !== screener).sort((a, b) => b.p.r.three + b.p.r.speed - a.p.r.three - a.p.r.speed)[0];
  let kind: PlayKind = called ?? 'pindown';
  if (!called) {
    const ks = Object.entries(P.kinds) as [PlayKind, number][];
    let r = m.rng() * ks.reduce((a, [, w]) => a + w, 0);
    for (const [k, w] of ks) { r -= w; if (r <= 0) { kind = k; break; } }
  }
  const ha = toAttack(h.x, h.z, m.dir(t.idx));
  // Pin-downs and flares run on the weak side; a back screen comes on the ball side.
  const side: 1 | -1 = (kind === 'backscreen' ? ha.v >= 0 : ha.v < 0) ? 1 : -1;
  t.play = { kind, screener, cutter, side, phase: 'set', t: 0 };
  if (called) t.calledPlay = null;
  const name: Record<PlayKind, string> = { pindown: 'a pin-down', flare: 'a flare screen', backscreen: 'a back screen' };
  m.say(t.idx, `${screener.name} sets ${name[kind]} for ${cutter.name}`);
}

/** Moves the screener and cutter of a set play. True when it handled the player. */
function runPlay(m: Match, p: MP): boolean {
  const t = m.teams[p.team], pl = t.play;
  if (!pl || (p !== pl.screener && p !== pl.cutter)) return false;
  const P = tuning.offense.plays, sp = P.spots[pl.kind], dir = m.dir(p.team);
  const at = (q: number[]): { x: number; z: number } => fromAttack(q[0], q[1] * pl.side, dir);
  const scr = at(sp.screen);
  if (p === pl.screener) {
    // Get there, then plant in a wide, still stance (the engine makes a screener heavy to run into).
    const d = m.dist(p, scr);
    if (pl.phase === 'set' && d > 1.3 && pl.t < P.max_set_s) { p.tx = scr.x; p.tz = scr.z; p.want = 1.05; p.act = 'move'; return true; }
    if (pl.phase === 'set') { pl.phase = 'cut'; pl.t = 0; }
    if (pl.t < P.set_s) { p.tx = p.x; p.tz = p.z; p.want = 0; p.act = 'screen'; p.screenT = Math.max(p.screenT, 0.5); p.faceTarget = Math.atan2(pl.cutter.z - p.z, pl.cutter.x - p.x) + Math.PI; return true; }
    // Screen done: the screener slips or rolls to the rim.
    const r = fromAttack(5, 3 * pl.side, dir); p.tx = r.x; p.tz = r.z; p.want = 1.0; p.act = 'move';
    return true;
  }
  // Cutter: wait at the start spot (setting up his man), then run off the screener's shoulder.
  if (pl.phase === 'set') { const s0 = at(sp.cutter_start); p.tx = s0.x; p.tz = s0.z; p.want = 0.8; return true; }
  const end = at(sp.cutter_end);
  const viaScreen = m.dist(p, scr) > 2.5 && m.dist(p, end) > m.dist(scr, end);
  const tgt = viaScreen ? { x: scr.x + (end.x - scr.x) * 0.15, z: scr.z + (end.z - scr.z) * 0.15 + 1.2 * Math.sign(end.z - scr.z || 1) } : end;
  p.tx = tgt.x; p.tz = tgt.z; p.want = 1.3; p.act = 'move';
  p.faceTarget = Math.atan2(m.ball.z - p.z, m.ball.x - p.x);
  return true;
}

/** One player's decision. */
export function thinkPlayer(m: Match, p: MP): void {
  if (m.phase === 'final') { p.want = 0.2; p.tx = p.x; p.tz = p.z; return; }
  if (m.phase !== 'live') { p.faceTarget = null; return; }
  const b = m.ball;
  if (b.mode === 'held' && b.holder === p) { holderThink(m, p); return; }
  if (b.mode === 'held' && b.holder) {
    if (b.holder.team === p.team) offBall(m, p); else defend(m, p);
    inCourt(p);
    return;
  }
  looseBall(m, p);
}

// ---------------------------------------------------------------------------- offense
function estShot(m: Match, p: MP, x: number, z: number, defDist: number): { pts: number; three: boolean; dist: number; kind: ShotEnv['kind'] } {
  const dir = m.dir(p.team);
  const dist = distToHoop(x, z, dir);
  const three = isThree(x, z, dir, m.rules.three_point_radius_ft);
  const kind: ShotEnv['kind'] = dist < 4.5 ? (m.canDunk(p) ? 'dunk' : 'layup') : dist < 11 && p.p.pos === 'C' ? 'hook' : 'jumper';
  const env: ShotEnv = {
    dist, three, kind, contest: clamp((6.5 - defDist) / 5, 0, 1) * 0.9, speed: 0, energy: p.energy, timing: NaN,
    timingWindow: 0, hot: p.shotHot, pressure: 0, slider: 50, exec: 1,
  };
  const pr = makeProbability(p.p, env, m.k.shooting);
  return { pts: pr * (three ? 3 : 2), three, dist, kind };
}

function holderThink(m: Match, p: MP): void {
  const t = m.teams[p.team], dir = m.dir(p.team), coach = t.setup.school.coach;
  if (p.act === 'shoot' || p.act === 'layup' || p.act === 'dunk' || p.act === 'pass' || p.act === 'inbound' || p.act === 'ft') return;
  const hx = dir * COURT.rimX;
  const { p: def, d: defD } = m.nearestOpp(p);
  const fc = inFrontcourt(p.x, dir);
  const noise = (v: number): number => v * (1 + normal(m.rng, 0, (1 - m.diff.decision) * 0.3));
  const [hs, as] = m.score(); const lead = p.team === 0 ? hs - as : as - hs;
  const last = m.period >= m.rules.periods;
  const sc = m.rules.shot_clock ? m.shotClock : 35;
  const protect = last && m.clock < 75 && lead > 0 && lead <= 10;
  const trailingLate = last && m.clock < 90 && lead < 0;
  const endOfPeriod = m.clock < 6 && m.clock < sc;
  // Three-point emphasis from the coach; a team down 3 late needs a three.
  const threeBias = 0.85 + coach.three_point_rate / 220 + (trailingLate && lead >= -3 && m.clock < 25 ? 0.6 : 0);
  p.faceTarget = null;

  // Backcourt: bring it up, pass ahead if pressed or in transition.
  if (!fc) {
    const tgt = fromAttack(27, clamp(toAttack(p.x, p.z, dir).v * 0.5, -12, 12), dir);
    p.tx = tgt.x; p.tz = tgt.z; p.want = t.transition > 0 ? 1.3 : 0.9 + coach.pace / 500;
    if (t.transition > 0 && defD > 6) { p.tx = hx; p.tz = 0; }
    if ((defD < 3.5 && m.rng() < 0.35) || (t.transition > 0 && m.rng() < 0.3)) {
      const ahead = bestPass(m, p, true);
      if (ahead && ahead.value > 0.5) { m.startPass(p, ahead.to, 'chest'); return; }
    }
    return;
  }

  const dist = distToHoop(p.x, p.z, dir);
  // At the rim: finish.
  if (dist < 4.6 && (defD > 2 || p.p.r.close > 50)) { m.startShot(p, wantsDunk(m, p, defD) ? 'dunk' : 'layup'); return; }
  // Never shoot from behind the backboard: step out first.
  const at = toAttack(p.x, p.z, dir);
  if (at.u < 5.5 && Math.abs(at.v) < 9 && dist >= 4.6) { const o2 = fromAttack(10, at.v >= 0 ? 10 : -10, dir); p.tx = o2.x; p.tz = o2.z; p.want = 0.9; return; }
  const shot = estShot(m, p, p.x, p.z, defD);
  let shotV = noise(shot.pts * (shot.three ? threeBias : 1));
  if (shot.dist > 25) shotV *= 0.5; // no heat checks from the logo in high school
  const pass = bestPass(m, p, false);
  const passV = pass ? noise(pass.value) : 0;
  // Drive lane: defenders near the line to the rim.
  let blockers = 0;
  for (const o of m.teams[m.opp(p.team)].onc) {
    const ux = hx - p.x, uz = -p.z, L = Math.hypot(ux, uz) || 1;
    const proj = ((o.x - p.x) * ux + (o.z - p.z) * uz) / L;
    if (proj < 0 || proj > L) continue;
    const off = Math.abs(((o.x - p.x) * uz - (o.z - p.z) * ux) / L);
    if (off < 3.2 && o.beatenT <= 0) blockers++;
  }
  const driveV = noise((blockers === 0 ? 1.25 : blockers === 1 ? 0.75 : 0.4) * (p.p.r.layup + p.p.r.speed) / 150 * (dist < 22 ? 1 : 0.8));
  const timeInPoss = m.time - m.possStart;
  // High-school half-court offense: work the ball (swing, screen, cut) before settling.
  const OT = tuning.offense;
  const patience = OT.patience_base + coach.patience / OT.patience_per - coach.pace / OT.pace_per;
  let threshold = 1.02 - (sc < 6 ? 0.55 : sc < 10 ? 0.2 : 0) - (trailingLate ? 0.12 : 0) + (timeInPoss < patience && t.transition <= 0 ? OT.early_look_penalty : 0);
  // Transition: run to the rim or take a wide-open look; otherwise flow into the half-court set.
  if (t.transition > 0 && dist > 6 && defD < OT.transition_open_ft) threshold += OT.early_look_penalty;
  // A hand in the face: high-school coaches want that ball moved, not forced (late clock excepted).
  if (defD < OT.tight_ft && sc > 6 && !(endOfPeriod && m.clock < 3.5)) threshold += OT.tight_penalty * (shot.three ? 1.3 : 1);
  if (endOfPeriod && m.clock < 3.5) threshold = 0;
  if (protect && sc > 9) threshold = 1.6; // run clock, only great looks
  // Lane violation guard.
  if (p.laneT > 1.2) { const out = fromAttack(21, toAttack(p.x, p.z, dir).v > 0 ? 9 : -9, dir); p.tx = out.x; p.tz = out.z; p.want = 0.9; return; }
  if (p.closelyT > 2.8) {
    if (pass && pass.lane > 1.2) { m.startPass(p, pass.to, 'bounce'); return; }
    // No pass: create space away from the defender to break the count.
    const away = fromAttack(clamp(toAttack(p.x, p.z, dir).u + 6, 14, 30), toAttack(p.x, p.z, dir).v * 0.6, dir); p.tx = away.x; p.tz = away.z; p.want = 1.1;
    if (p.closelyT > 4.2 && shot.pts > 0.55) { m.startShot(p, 'jumper'); }
    return;
  }

  if (shotV >= threshold && shotV >= passV * 0.95) {
    m.startShot(p, shot.kind === 'hook' ? 'hook' : dist > 6 && dist < 12 && defD < 4 && p.p.pos !== 'C' && m.rng() < 0.5 ? 'floater' : shot.kind === 'dunk' || shot.kind === 'layup' ? shot.kind : 'jumper');
    return;
  }
  const early = timeInPoss < patience && t.transition <= 0 && sc > 12;
  // Drive and kick: once the help commits on a drive, find the open man.
  if (dist < 13 && defD < 3.2 && pass && pass.lane > 2 && m.openness(pass.to) > OT.kick_open_ft && p.catchT > 0.3) {
    m.startPass(p, pass.to, pass.lane < 3.5 ? 'bounce' : 'chest'); return;
  }
  if (driveV >= Math.max(threshold * 0.85, passV) && !protect && (!early || blockers === 0 && m.rng() < 0.3)) {
    p.tx = hx - dir * 1.5; p.tz = p.z * 0.3; p.want = 1.25;
    if (def && defD < 4 && m.rng() < 0.3 + p.p.r.handle / 300) m.dribbleMove(p, pickMove(m, p));
    return;
  }
  if (pass && passV > shotV + 0.06 && p.catchT > 0.35 && !(protect && sc > 12 && m.rng() < 0.4)) {
    const kind = pass.lane < 3.5 ? 'bounce' : pass.dist > 28 ? 'overhead' : 'chest';
    m.startPass(p, pass.to, kind); return;
  }
  // Early in the possession: swing the ball to an open perimeter teammate.
  if (early && pass && pass.lane > 2.5 && p.catchT > 1.1 && m.rng() < 0.4) {
    m.startPass(p, pass.to, pass.dist > 28 ? 'overhead' : 'chest'); return;
  }
  // Pick-and-roll: use the screen.
  if (t.pnr && t.pnr.handler === p) {
    const s = t.pnr.screener;
    if (s.screenT > 0 || s.act === 'screen') {
      const side = Math.sign(s.z - p.z) || 1;
      const around = { x: s.x + dir * 3, z: s.z - side * 3.5 };
      p.tx = around.x; p.tz = around.z; p.want = 1.15;
      return;
    }
    p.tx = p.x; p.tz = p.z; p.want = 0.3; // wait for the screen
    return;
  }
  // Probe: create with a move or reset towards the top.
  if (def && defD < 3.8 && m.rng() < 0.22 + p.p.r.handle / 400) { m.dribbleMove(p, pickMove(m, p)); return; }
  const a = toAttack(p.x, p.z, dir);
  const spot = protect ? fromAttack(30, a.v * 0.6, dir) : fromAttack(clamp(a.u + range(m.rng, -5, 4), 14, 28), clamp(a.v + range(m.rng, -8, 8), -19, 19), dir);
  p.tx = spot.x; p.tz = spot.z; p.want = protect ? 0.5 : 0.75;
}

/** Dunks are rare in high school: only real dunkers, mostly when nobody is near. */
function wantsDunk(m: Match, p: MP, defD: number): boolean {
  if (!m.canDunk(p)) return false;
  const OT = tuning.offense;
  const skill = clamp((p.p.r.dunk - 55) / 40, 0, 1);
  return m.rng() < skill * (defD > 4 ? OT.dunk_rate_open : OT.dunk_rate_traffic);
}

function pickMove(m: Match, p: MP): 'crossover' | 'behind' | 'between' | 'spin' | 'hesitation' | 'retreat' | 'stepback' | 'inout' {
  const r = m.rng(), h = p.p.r.handle;
  // Shooters near the arc create space with a step-back.
  const d = distToHoop(p.x, p.z, m.dir(p.team));
  if (d > 18 && d < 24 && p.p.r.three > 60 && h > 55 && r < 0.22) return 'stepback';
  if (r > 0.94) return 'inout';
  if (r < 0.32) return 'crossover';
  if (r < 0.5) return 'hesitation';
  if (r < 0.64 && h > 60) return 'between';
  if (r < 0.76 && h > 65) return 'behind';
  if (r < 0.88 && p.p.r.speed > 55) return 'spin';
  return 'retreat';
}

/** The best pass: receiver's shot value, minus risk from defenders in the lane. */
function bestPass(m: Match, from: MP, ahead: boolean): { to: MP; value: number; lane: number; dist: number } | null {
  const t = m.teams[from.team], dir = m.dir(from.team);
  let best: { to: MP; value: number; lane: number; dist: number } | null = null;
  for (const r of t.onc) {
    if (r === from) continue;
    if (Math.abs(r.x) > COURT.halfLen - 0.5 || Math.abs(r.z) > COURT.halfWid - 0.5) continue; // out of bounds
    if (m.frontcourt && r.x * dir < 0.5) continue; // backcourt violation risk
    const d = m.dist(from, r);
    if (d < 6 || d > 48) continue;
    // Lane risk: closest defender to the pass segment.
    let lane = 99;
    for (const o of m.teams[m.opp(from.team)].onc) {
      const ux = r.x - from.x, uz = r.z - from.z, L = d;
      const proj = clamp(((o.x - from.x) * ux + (o.z - from.z) * uz) / (L * L), 0.1, 0.95);
      const px = from.x + ux * proj, pz = from.z + uz * proj;
      lane = Math.min(lane, Math.hypot(o.x - px, o.z - pz) - o.p.r.steal / 60);
    }
    const open = m.openness(r);
    const shot = estShot(m, r, r.x, r.z, open);
    let value = shot.pts * (shot.three ? 0.92 + t.setup.school.coach.three_point_rate / 300 : 1) * 0.94;
    if (ahead) value = (r.x * dir - from.x * dir) / 20 + open / 10;
    if (lane < 1.2) value -= 1.0; else if (lane < 2.5) value -= 0.35;
    value += open > 8 ? 0.06 : 0;
    // Hit the cutter coming off a set play's screen.
    if (!ahead && t.play?.phase === 'cut' && t.play.cutter === r && t.play.t > 0.3) value += tuning.offense.plays.cutter_pass_bonus;
    if (!best || value > best.value) best = { to: r, value, lane, dist: d };
  }
  return best;
}

function offBall(m: Match, p: MP): void {
  const t = m.teams[p.team], dir = m.dir(p.team), b = m.ball, h = b.holder!;
  const mm = M(p);
  p.faceTarget = Math.atan2(b.z - p.z, b.x - p.x);
  // Three seconds: get out of the lane before anything else.
  if (p.laneT > 1.0) {
    const a0 = toAttack(p.x, p.z, dir);
    const out = fromAttack(Math.max(a0.u, 8), a0.v >= 0 ? 8.5 : -8.5, dir);
    p.tx = out.x; p.tz = out.z; p.want = 1.1; mm.cutT = 0; return;
  }
  // Set play: screener and cutter.
  if (runPlay(m, p)) return;
  // Pick-and-roll screener.
  if (t.pnr && t.pnr.screener === p) {
    const hdef = m.teams[m.opp(p.team)].onc.find(o => o.assign === t.onc.indexOf(h)) ?? m.nearestOpp(h).p;
    if (t.pnr.t < 2.2 && hdef) {
      const side = h.z > 0 ? -1 : 1;
      p.tx = hdef.x + dir * 0.4; p.tz = hdef.z + side * 1.6; p.want = 0.95;
      if (m.dist(p, { x: p.tx, z: p.tz }) < 1.2) { p.act = 'screen'; p.screenT = 1.0; p.want = 0; p.tx = p.x; p.tz = p.z; }
      return;
    }
    if (t.pnr.t > 3.4) { t.pnr = null; return; }
    // Roll to the rim (or pop if a shooter).
    const pop = p.p.r.three > 62;
    const tgt = pop ? fromAttack(20, h.z * dir > 0 ? -12 : 12, dir) : fromAttack(5, 0, dir);
    p.tx = tgt.x; p.tz = tgt.z; p.want = 1.1; p.act = 'move';
    return;
  }
  // Transition: fill the lanes.
  if (t.transition > 0 && !inFrontcourt(h.x, dir)) {
    const lanes = [[10, 17], [10, -17], [8, 7.5], [24, 8], [24, -8]];
    const [u, v] = lanes[p.role % 5];
    const tgt = fromAttack(u, v, dir); p.tx = tgt.x; p.tz = tgt.z; p.want = 1.3;
    return;
  }
  // Backdoor / basket cut when the defender overplays or ball-watches.
  if (mm.cutT > 0) {
    mm.cutT -= 0.3;
    p.tx = mm.cutX; p.tz = mm.cutZ; p.want = 1.2;
    if (mm.cutT <= 0) { /* return to spot next think */ }
    return;
  }
  const myDef = m.teams[m.opp(p.team)].onc.find(o => o.assign === t.onc.indexOf(p));
  const a = toAttack(p.x, p.z, dir);
  if (myDef && a.u > 10 && m.rng() < 0.05 + p.p.r.iq / 1400) {
    const defBallSide = m.dist(myDef, h) < m.dist(p, h) - 1;
    if (defBallSide || m.dist(myDef, p) > 6.5) {
      mm.cutT = 1.4; const c = fromAttack(4, a.v > 0 ? 2.5 : -2.5, dir); mm.cutX = c.x; mm.cutZ = c.z;
      p.tx = c.x; p.tz = c.z; p.want = 1.25; return;
    }
  }
  // Spacing: go to my spot, shifted with the ball; drift on drives; get out of the lane.
  const fiveOut = t.setup.school.coach.three_point_rate > 52 && !t.onc.some(q => q.p.pos === 'C' && q.p.r.three < 45);
  const spots = fiveOut ? FIVE_OUT : FOUR_OUT;
  const [u0, v0] = spots[p.role % 5];
  const ha = toAttack(h.x, h.z, dir);
  let u = u0, v = v0;
  // Don't stand on top of the ball handler: if he is near my spot, rotate away.
  if (Math.hypot(ha.u - u, ha.v - v) < 9) { v = -v * 0.8 || (ha.v > 0 ? -14 : 14); u = Math.max(3, u - 3); }
  // Drift with dribble penetration.
  if (ha.u < 15 && u < 8) u = 2.5;
  if (ha.u < 15 && u >= 15) u = Math.min(u + 2, 24);
  v = clamp(v, -21.5, 21.5);
  if (p.laneT > 1.4) { u = Math.max(u, 20); }
  const tgt = fromAttack(u, v, dir);
  p.tx = tgt.x + range(m.rng, -0.6, 0.6); p.tz = tgt.z + range(m.rng, -0.6, 0.6);
  p.want = Math.hypot(p.tx - p.x, p.tz - p.z) > 6 ? 0.95 : 0.55;
  // Sprint back on defense isn't needed here; protect the safety when a shot goes up is in looseBall.
  void inLane;
}

// ---------------------------------------------------------------------------- defense
function defend(m: Match, p: MP): void {
  const t = m.teams[p.team], o = m.teams[m.opp(p.team)], b = m.ball, h = b.holder!;
  const odir = m.dir(o.idx), hx = odir * COURT.rimX; // the basket I protect
  const scheme: Scheme = pressing(m, t) ? (t.setup.school.coach.zone_rate > 60 ? 'zonepress' : 'press') : t.scheme;
  const man = o.onc[clamp(p.assign, 0, 4)];
  p.faceTarget = Math.atan2(h.z - p.z, h.x - p.x);
  if (p.beatenT > 0) return;
  // Strategic fouling: trailing late, foul the ball handler.
  const [hs, as] = m.score(); const lead = p.team === 0 ? hs - as : as - hs;
  if (m.period >= m.rules.periods && m.clock < 50 && m.clock > 1 && lead < 0 && lead >= -9 && (man === h || m.nearestOpp(h).p === p)) {
    p.tx = h.x; p.tz = h.z; p.want = 1.35;
    if (m.dist(p, h) < 2.6 && h.act !== 'shoot') m.foul(p, h, 'common (intentional strategy)', false);
    return;
  }
  // Contest a shot that is starting.
  if ((h.act === 'shoot' || h.act === 'layup' || h.act === 'dunk') && m.dist(p, h) < 6) {
    p.tx = h.x - Math.cos(Math.atan2(h.z - p.z, h.x - p.x)) * 1.8; p.tz = h.z - Math.sin(Math.atan2(h.z - p.z, h.x - p.x)) * 1.8; p.want = 1.2;
    const jumpNow = h.actT > 0.12 && h.actT < 0.45 && m.dist(p, h) < 4.5 && (p.p.r.block > 45 || m.rng() < 0.4);
    if (jumpNow) m.jump(p, h.act === 'shoot' ? 0.85 : 1);
    return;
  }
  // Transition defense: sprint back to protect the rim before picking up.
  if (!inFrontcourt(h.x, odir) && !pressing(m, t)) {
    const home = { x: hx - odir * (12 + p.role * 2.5), z: (p.role - 2) * 4 };
    if ((p.x - h.x) * odir < 0 && m.dist(p, h) > 10) { p.tx = home.x; p.tz = home.z; p.want = 1.3; return; }
  }
  if (scheme === 'zone23' || scheme === 'zone32' || scheme === 'zone131' || scheme === 'matchup') { zone(m, p, scheme, h, hx, odir); return; }
  if (scheme === 'boxone') {
    // The chaser plays his man; the other four hold a box.
    const chaser = t.onc.find(q => o.onc[q.assign] === t.chase) ?? null;
    if (t.chase && chaser !== p) { zone(m, p, 'boxone', h, hx, odir, chaser); return; }
  }
  let target: { x: number; z: number };
  const toHoop = (q: MP): { x: number; z: number } => { const dx = hx - q.x, dz = -q.z, d = Math.hypot(dx, dz) || 1; return { x: dx / d, z: dz / d }; };
  if (man === h) {
    // On the ball: stay between ball and basket; respect shooters, give quick players space.
    const th = toHoop(h);
    let gap = 3.1 + (h.p.r.speed - p.p.r.speed) / 50 + (h.p.r.three < 45 && distToHoop(h.x, h.z, odir) > 19 ? 1.8 : 0) - (scheme === 'press' ? 0.8 : 0);
    gap -= ((m.cfg.sliders.pressure ?? 50) - 50) / 60;
    gap = clamp(gap, 2.2, 6);
    target = { x: h.x + th.x * gap, z: h.z + th.z * gap };
    p.want = 1.15;
    // Closeout: recovering to a shooter who just caught it. Sprint, but stop short so a pump fake
    // or a straight-line drive does not blow by.
    const DT = tuning.defense;
    if (m.dist(p, h) > gap + DT.closeout_extra_ft && distToHoop(h.x, h.z, odir) < 26) {
      p.want = DT.closeout_want;
      target = { x: h.x + th.x * (gap + DT.closeout_short_ft), z: h.z + th.z * (gap + DT.closeout_short_ft) };
    }
    // Steal attempt (not too often; disciplined defenders reach less).
    if (m.dist(p, h) < 3.3 && m.rng() < 0.07 * (p.p.r.steal / 65) * (1.4 - m.discipline(p)) * (scheme === 'press' ? 1.6 : 1) && !m.isUser(p.team)) m.stealAttempt(p);
  } else {
    const th = toHoop(man);
    const ballD = m.dist(man, h);
    const help = clamp((ballD - 8) / 22, 0, 1) * (0.55 + m.diff.discipline * 0.3);
    const deny = { x: man.x + th.x * 2.5 + (h.x - man.x) * 0.12, z: man.z + th.z * 2.5 + (h.z - man.z) * 0.12 };
    const helpSpot = { x: hx - odir * 9 + (h.x - hx) * 0.25, z: h.z * 0.35 };
    target = { x: deny.x + (helpSpot.x - deny.x) * help, z: deny.z + (helpSpot.z - deny.z) * help };
    p.want = 1.0;
    // Fronting the post: stand between a posted-up man and the ball instead of behind him.
    const DT = tuning.defense, ma = toAttack(man.x, man.z, odir);
    if (t.frontPost && ma.u < DT.post_u_ft && Math.abs(ma.v) < DT.post_v_ft && ballD < 28) {
      const bx = h.x - man.x, bz = h.z - man.z, bl = Math.hypot(bx, bz) || 1;
      target = { x: man.x + bx / bl * DT.front_ft, z: man.z + bz / bl * DT.front_ft }; p.want = 1.1;
    }
    // Help on a drive: the nearest helper steps into the lane.
    const hd = distToHoop(h.x, h.z, odir);
    if (hd < 14 && Math.hypot(h.vx, h.vz) > 7) {
      let helper: MP | null = null, bd = 1e9;
      for (const q of t.onc) { if (o.onc[q.assign] === h) continue; const d = Math.hypot(q.x - (h.x + hx) / 2, q.z - h.z / 2); if (d < bd) { bd = d; helper = q; } }
      if (helper === p) { target = { x: (h.x + hx * 2) / 3, z: h.z / 3 }; p.want = 1.3; }
    }
    // Tag the roller: in a pick-and-roll the nearest weak-side defender (not on the ball or the
    // screener) drops into the lane between the rolling big and the rim.
    if (o.pnr && o.pnr.t > 1 && man !== o.pnr.screener && man !== h) {
      const r = o.pnr.screener;
      if (distToHoop(r.x, r.z, odir) < tuning.defense.tag_roll_ft) {
        let tagger: MP | null = null, bd = 1e9;
        for (const q of t.onc) { const qm = o.onc[q.assign]; if (qm === h || qm === r) continue; const d = Math.hypot(q.x - r.x, q.z - r.z); if (d < bd) { bd = d; tagger = q; } }
        if (tagger === p) { target = { x: (r.x + hx) / 2, z: r.z / 2 }; p.want = 1.25; }
      }
    }
    // Screens: switch or fight through.
    if (o.pnr && o.pnr.screener === man && o.pnr.t > 1) {
      const sw = Math.abs(man.p.heightIn - o.pnr.handler.p.heightIn) < 4 || t.setup.school.coach.pressure > 60;
      if (sw) { const tgtMan = o.pnr.handler; target = { x: tgtMan.x + toHoop(tgtMan).x * 3, z: tgtMan.z + toHoop(tgtMan).z * 3 }; }
    }
  }
  // Pressing: deny everyone tight in the backcourt.
  if (scheme === 'press' || scheme === 'zonepress') {
    if (man !== h) { target = { x: man.x + (h.x - man.x) * 0.25, z: man.z + (h.z - man.z) * 0.25 }; p.want = 1.2; }
  }
  p.tx = target.x; p.tz = target.z;
}

function pressing(m: Match, t: TeamRT): boolean {
  const h = m.ball.holder; if (!h) return false;
  const odir = m.dir(m.opp(t.idx));
  return t.press && !inFrontcourt(h.x, odir) && m.time - m.possStart < 9;
}

/**
 * Zone defense. Each defender holds a spot that shifts with the ball; the nearest one pressures the
 * ball and the others guard the nearest attacker in their area. A match-up zone uses the 2-3 spots
 * but picks attackers up from farther and plays them nearly man-to-man; a box-and-one is a four-man
 * box (`chaser` is the fifth defender, playing man elsewhere).
 */
function zone(m: Match, p: MP, scheme: string, h: MP, hx: number, odir: number, chaser: MP | null = null): void {
  const DT = tuning.defense;
  const t = m.teams[p.team];
  const team = chaser ? t.onc.filter(q => q !== chaser) : t.onc;
  const spots = scheme === 'boxone' ? DT.box_spots as [number, number][] : ZONES[scheme === 'matchup' ? 'zone23' : scheme];
  const slot = clamp(scheme === 'boxone' ? team.indexOf(p) : p.role, 0, spots.length - 1);
  const ha = toAttack(h.x, h.z, odir);
  const [su, sv] = spots[slot];
  const u = su + (ha.u - su) * 0.18, v = sv + (ha.v - sv) * 0.3;
  const home = fromAttack(clamp(u, 3, 28), v, odir);
  // Nearest defender to the ball pressures it; others guard the nearest attacker in their area.
  let ballD: MP | null = null, bd = 1e9;
  for (const q of team) { const d = m.dist(q, h); if (d < bd) { bd = d; ballD = q; } }
  if (ballD === p) {
    const dx = hx - h.x, dz = -h.z, d = Math.hypot(dx, dz) || 1;
    p.tx = h.x + dx / d * 3.2; p.tz = h.z + dz / d * 3.2; p.want = 1.1;
    return;
  }
  const matchup = scheme === 'matchup';
  const range0 = matchup ? DT.matchup_range_ft : DT.zone_range_ft, tight = matchup ? DT.matchup_tight : DT.zone_tight;
  let near: MP | null = null, nd = range0;
  for (const a of m.teams[m.opp(p.team)].onc) {
    if (a === h || (chaser && a === t.chase)) continue;
    const d = Math.hypot(a.x - home.x, a.z - home.z); if (d < nd) { nd = d; near = a; }
  }
  if (near) { p.tx = near.x * tight + home.x * (1 - tight); p.tz = near.z * tight + home.z * (1 - tight); }
  else { p.tx = home.x; p.tz = home.z; }
  p.want = matchup && near ? 1.05 : 0.95;
}

// ---------------------------------------------------------------------------- loose ball / rebounds
function looseBall(m: Match, p: MP): void {
  const b = m.ball, s = b.shot;
  const t = m.teams[p.team];
  // Shot in the air: box out, crash, or get back.
  if (s && !s.counted) {
    const dir = s.dir, hx = dir * COURT.rimX;
    const offense = p.team === s.shooter.team;
    const far = s.three ? 9 : 5.5;
    const zone = { x: hx - dir * far * 0.6, z: Math.sign(s.v * dir || 1) * -2.5 };
    if (offense) {
      const crash = p.p.pos === 'C' || p.p.pos === 'PF' || (p.p.r.oreb > 65 && p.role !== 0) || distToHoop(p.x, p.z, dir) < 9;
      if (crash) { p.tx = zone.x + range(m.rng, -2, 2); p.tz = zone.z + range(m.rng, -3, 3); p.want = 1.1; }
      else { const back = fromAttack(48 + p.role * 2, (p.role - 2) * 5, dir); p.tx = back.x; p.tz = back.z; p.want = 1.0; }
    } else {
      // Find my man and box him out.
      const o = m.teams[m.opp(p.team)];
      const man = o.onc[clamp(p.assign, 0, 4)];
      // Box out: stand between the man and the rebound zone, on the inside.
      const manFar = distToHoop(man.x, man.z, dir) > 17;
      const k = manFar ? 0.15 : 0.4;
      p.tx = zone.x + (man.x - zone.x) * k; p.tz = zone.z + (man.z - zone.z) * k; p.want = 1.15;
      if (m.dist(p, man) < 3 && distToHoop(p.x, p.z, dir) < 16) p.act = 'boxout';
    }
    p.faceTarget = Math.atan2(b.z - p.z, b.x - p.x);
    inCourt(p);
    return;
  }
  // Loose ball: the two nearest per team chase where it is going; others get spaced.
  const px = b.x + b.vx * 0.35, pz = b.z + b.vz * 0.35;
  const ranked = [...t.onc].sort((a, c) => Math.hypot(a.x - px, a.z - pz) / a.maxSprint - Math.hypot(c.x - px, c.z - pz) / c.maxSprint);
  const rank = ranked.indexOf(p);
  p.faceTarget = null;
  const lowAndRolling = b.y < 2 && Math.hypot(b.vx, b.vz) < 12;
  if (rank < 2 || (rank < 3 && lowAndRolling)) {
    p.tx = px; p.tz = pz; p.want = 1.35;
    const hd = Math.hypot(b.x - p.x, b.z - p.z);
    if (hd < 3 && b.vy < 2 && b.y > p.reachFt - 0.4 && b.y < p.reachFt + 2.8 && p.y === 0) m.jump(p, 0.95);
  } else {
    // Stay ready: drift toward my end depending on who is likely to get it.
    const dir = m.dir(p.team);
    const tgt = fromAttack(26 + (p.role % 3) * 4, (p.role - 2) * 6, dir);
    p.tx = (p.x + tgt.x) / 2; p.tz = (p.z + tgt.z) / 2; p.want = 0.7;
  }
  inCourt(p);
}

// ---------------------------------------------------------------------------- coaching
/** Live-ball coaching (every second): timeouts to stop runs, scheme changes, press. */
export function coachLive(m: Match, t: TeamRT): void {
  if (m.isUser(t.idx)) return;
  const o = m.teams[m.opp(t.idx)];
  const [hs, as] = m.score(); const lead = t.idx === 0 ? hs - as : as - hs;
  const last = m.period >= m.rules.periods;
  // Stop an opponent run: call timeout when we have the ball.
  const inControl = m.ball.mode === 'held' && m.ball.holder?.team === t.idx;
  if (inControl && o.run >= 8 && t.timeouts > 1 && m.time - o.lastScoreAt < 12) { if (m.callTimeout(t.idx)) { o.run = 0; return; } }
  if (inControl && last && m.clock < 20 && lead <= 0 && lead >= -3 && t.timeouts > 0 && m.time - m.possStart < 2 && m.rng() < 0.5) { m.callTimeout(t.idx); return; }
  // Scheme: zone vs. a poor shooting team, man vs. hot shooters.
  const ot = m.box.teams[o.idx];
  let tpa = 0, tpm = 0; for (const l of Object.values(ot.players)) { tpa += l.tpa; tpm += l.tpm; }
  if (t.scheme !== 'man' && t.scheme !== 'boxone' && tpa >= 8 && tpm / tpa > 0.42) { t.scheme = 'man'; m.say(t.idx, `${t.setup.school.name} switches to man-to-man`); }
  else if (t.scheme === 'man' && t.setup.school.coach.zone_rate > 45 && tpa >= 8 && tpm / tpa < 0.22 && m.rng() < 0.2) { t.scheme = 'zone23'; m.say(t.idx, `${t.setup.school.name} goes to a 2-3 zone`); }
  // Front the post once a post player hurts us; box-and-one on a hot scorer.
  const DT = tuning.defense, opl = m.box.teams[o.idx].players;
  let postPts = 0; for (const q of o.onc) if (q.p.pos === 'C' || q.p.pos === 'PF') postPts = Math.max(postPts, opl[q.p.id]?.pts ?? 0);
  if (!t.frontPost && postPts >= DT.post_pts_trigger) { t.frontPost = true; m.say(t.idx, `${t.setup.school.name} starts fronting the post`); }
  const star = topScorer(m, o), oPts = Object.values(opl).reduce((a, l) => a + l.pts, 0);
  const starPts = star ? opl[star.p.id]?.pts ?? 0 : 0;
  if (t.scheme !== 'boxone' && star && starPts >= DT.boxone_min_pts && starPts >= oPts * DT.boxone_share && t.setup.school.coach.zone_rate >= DT.boxone_zone_rate) {
    t.scheme = 'boxone'; t.chase = star; m.say(t.idx, `${t.setup.school.name} goes box-and-one on ${star.name}`);
  }
  // Press when trailing late; back off when leading big.
  t.press = (t.setup.school.coach.pressure > 70 && Math.abs(lead) < 15) || (last && lead < -5 && m.clock < 240);
  if (lead > 18) t.press = false;
}

/**
 * Dead-ball coaching: substitutions for fatigue, foul trouble, blowouts.
 * @param long true at timeouts/period breaks (more changes allowed).
 */
export function coachDeadBall(m: Match, t: TeamRT, long = false): void {
  if (m.isUser(t.idx) && !m.cfg.autoSubs) return;
  const [hs, as] = m.score(); const lead = t.idx === 0 ? hs - as : as - hs;
  const last = m.period >= m.rules.periods;
  const blowout = last && Math.abs(lead) >= 20 && m.clock < 300;
  const lockId = t.setup.userPid;
  const bench = t.players.filter(p => !p.onCourt && p.fouls < m.rules.foul_out && !t.subQueue.some(([, i]) => i === p));
  let changes = 0;
  const maxChanges = long ? 5 : 2;
  for (const p of [...t.onc]) {
    if (changes >= maxChanges) break;
    if (p.p.id === lockId) continue;
    if (m.pending.kind === 'ft' && m.pending.shooter === p) continue;
    const firstHalf = m.period <= m.rules.periods / 2;
    const foulTrouble = (m.period === 1 && p.fouls >= 2) || (firstHalf && p.fouls >= 3) || (!last && p.fouls >= 4) || (last && m.clock > 240 && p.fouls >= 4);
    const tired = p.energy < (long ? 0.62 : 0.52) && m.gameSec() - p.lastSub > 75;
    const garbage = blowout && p.idx < 5;
    if (!(tired || foulTrouble || garbage)) continue;
    const cands = bench.filter(c => c.energy > 0.8 && m.gameSec() - c.lastSub > 60 && !(garbage && c.idx < 5));
    if (!cands.length) continue;
    cands.sort((a, b) => score(b, p) - score(a, p));
    const sub = cands[0];
    bench.splice(bench.indexOf(sub), 1);
    t.subQueue.push([p, sub]); changes++;
  }
  // Starters back in when rested and the game is close.
  if (!blowout && changes < maxChanges) {
    for (const s of t.players.filter(p => p.idx < 5 && !p.onCourt && p.energy > 0.88 && m.gameSec() - p.lastSub > 100 && p.fouls < m.rules.foul_out - (last ? 0 : 1))) {
      if (changes >= maxChanges) break;
      const out = t.onc.filter(p => p.idx >= 5 && p.p.id !== lockId && m.gameSec() - p.lastSub > 60 && !t.subQueue.some(([o]) => o === p)).sort((a, b) => a.energy - b.energy)[0];
      if (!out || t.subQueue.some(([, i]) => i === s)) continue;
      t.subQueue.push([out, s]); changes++;
    }
  }
}

/** Fit of a bench player for a position. */
function score(c: MP, forP: MP): number {
  return overall(c.p) + (c.p.pos === forP.p.pos ? 8 : 0) + c.energy * 10;
}
