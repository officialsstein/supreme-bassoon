// Builds MatchConfig objects for Play Now, dynasty games and tests.
import { hashStr, makeRng } from '../core/rng';
import { type DifficultyId, rules as getRules, school, tuning } from '../data/db';
import { type Player, makeRoster } from '../sim/players';
import type { MatchConfig, TeamSetup } from './types';

/** Options for a quick match. */
export interface QuickOpts {
  homeId: string; awayId: string; seed?: number; rulesId?: string; difficulty?: DifficultyId;
  homeControl?: 'cpu' | 'user'; awayControl?: 'cpu' | 'user'; homeRoster?: Player[]; awayRoster?: Player[];
  periodMinutes?: number; crowd?: number; rivalry?: number; shotMeter?: boolean; autoSubs?: boolean;
  sliders?: Record<string, number>; userPid?: string; neutral?: boolean; homeUniform?: TeamSetup['uniform']; awayUniform?: TeamSetup['uniform'];
}

/**
 * Creates a full match configuration; rosters are generated deterministically from the school ids.
 * @example const cfg = quickConfig({ homeId: 'glenbard-west', awayId: 'lyons-township' });
 */
export function quickConfig(o: QuickOpts): MatchConfig {
  const seed = o.seed ?? 1;
  const hs = school(o.homeId), as = school(o.awayId);
  const r = { ...getRules(o.rulesId) };
  if (o.periodMinutes) r.period_minutes = o.periodMinutes;
  const home: TeamSetup = {
    school: hs, roster: o.homeRoster ?? makeRoster(makeRng(hashStr(hs.id) ^ 2027), hs), uniform: o.homeUniform ?? 'home',
    control: o.homeControl ?? 'cpu', userPid: o.homeControl === 'user' ? o.userPid : undefined,
  };
  const away: TeamSetup = {
    school: as, roster: o.awayRoster ?? makeRoster(makeRng(hashStr(as.id) ^ 2027), as), uniform: o.awayUniform ?? 'away',
    control: o.awayControl ?? 'cpu', userPid: o.awayControl === 'user' ? o.userPid : undefined,
  };
  return {
    home, away, rules: r, difficulty: o.difficulty ?? 'varsity', seed,
    autoSubs: o.autoSubs ?? true, sliders: { ...tuning.sliders, ...(o.sliders ?? {}) },
    crowd: o.crowd ?? 0.8, rivalry: o.rivalry ?? (hs.rivals.includes(as.id) ? 1 : 0.2),
    shotMeter: o.shotMeter ?? true, timingWindowMul: 1, neutral: o.neutral ?? false,
  };
}
