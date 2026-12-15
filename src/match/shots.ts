// The shot model: how likely a shot is to be good, and where the ball is aimed as a result.
// The probability only picks the aim point; ball physics against the rim decides the result,
// so a "good" release can still rattle out and a bad one can roll in.
import type { Rng } from '../core/rng';
import { range } from '../core/rng';
import type { Player } from '../sim/players';

/** Shot tuning (data/match_tuning.json `shooting`). */
export interface ShotTune {
  layup: number; dunk: number; close: number; mid: number; long2: number; three: number; ft: number;
  rating_weight: number; contest_max: number; moving_penalty: number; fatigue_penalty: number;
  timing_window: number; meter_rise_time: number; layup_min_release_ft: number; layup_min_above_rim_ft: number; make_offset: number[]; miss_offset: number[];
}

/** Everything about the moment of release that affects the make chance. */
export interface ShotEnv {
  dist: number; three: boolean; kind: 'jumper' | 'layup' | 'dunk' | 'ft' | 'hook' | 'floater';
  contest: number; speed: number; energy: number;
  /** Release timing error in seconds (user meter); NaN for CPU auto-timing. */
  timing: number; timingWindow: number;
  hot: number; pressure: number; slider: number; exec: number;
}

/** Which rating and base rate a shot uses. */
export function shotBase(p: Player, e: ShotEnv, k: ShotTune): { base: number; rating: number } {
  const r = p.r;
  if (e.kind === 'ft') return { base: k.ft, rating: r.ft };
  if (e.kind === 'dunk') return { base: k.dunk, rating: r.dunk };
  if (e.kind === 'layup') return { base: k.layup, rating: r.layup };
  if (e.kind === 'floater' || e.kind === 'hook') return { base: k.close - 0.03, rating: (r.close + r.layup) / 2 };
  if (e.three) return { base: k.three - Math.max(0, e.dist - 22) * 0.025, rating: r.three };
  if (e.dist < 9) return { base: k.close, rating: r.close };
  if (e.dist < 15) return { base: k.mid, rating: r.mid };
  return { base: k.long2, rating: (r.mid * 2 + r.three) / 3 };
}

/**
 * Probability the release is good, 0.02-0.97.
 * @example const p = makeProbability(player, { dist: 20, three: true, kind: 'jumper', ... }, tune.shooting);
 */
export function makeProbability(p: Player, e: ShotEnv, k: ShotTune): number {
  const { base, rating } = shotBase(p, e, k);
  let pr = base * (1 + k.rating_weight * (rating - 62) / 37);
  pr *= 1 - k.contest_max * Math.max(0, Math.min(1, e.contest)) * (e.kind === 'dunk' ? 0.35 : 1);
  if (e.kind === 'jumper') pr *= 1 - k.moving_penalty * Math.min(1, e.speed / 14);
  pr *= 1 - k.fatigue_penalty * (1 - e.energy);
  if (!Number.isNaN(e.timing)) {
    const err = Math.abs(e.timing), w = e.timingWindow;
    pr *= err <= w ? 1.12 : Math.max(0.35, 1 - (err - w) * 2.6);
  }
  pr *= 1 + 0.05 * e.hot;
  pr *= 1 - 0.06 * e.pressure * (1 - p.r.consistency / 110);
  pr *= 1 + (e.slider - 50) / 250;
  pr *= e.exec;
  return Math.max(0.02, Math.min(0.97, pr));
}

/**
 * Aim offset from the rim centre in feet: `along` is along the shot direction (+ long, - short),
 * `side` is lateral. Good releases land near the centre (biased slightly long: short shots
 * catch the front rim); bad ones land on the rim edge.
 */
export function aimOffset(rng: Rng, good: boolean, k: ShotTune): { along: number; side: number } {
  if (good) {
    const rr = range(rng, k.make_offset[0], k.make_offset[1]);
    const a = range(rng, -Math.PI * 0.45, Math.PI * 0.45);
    return { along: 0.05 + Math.cos(a) * rr * 0.8, side: Math.sin(a) * rr * 0.6 };
  }
  const rr = range(rng, k.miss_offset[0], k.miss_offset[1]);
  const a = range(rng, 0, Math.PI * 2);
  return { along: Math.cos(a) * rr, side: Math.sin(a) * rr * 0.8 };
}

/** Entry angle (degrees) by shot type and distance: flatter for long shots, soft on layups. */
export function entryAngle(kind: ShotEnv['kind'], dist: number, arcRating: number): number {
  if (kind === 'layup') return 58;
  if (kind === 'floater') return 60;
  if (kind === 'dunk') return 80;
  if (kind === 'ft') return 46;
  return 47 - Math.min(6, dist * 0.12) + (arcRating - 60) * 0.04;
}
