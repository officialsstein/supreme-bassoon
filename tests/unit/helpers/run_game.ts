// Shared fixture: runs a headless game to completion (or a step cap).
import { Match } from '../../../src/match/engine';
import { quickConfig, type QuickOpts } from '../../../src/match/setup';

/** Runs a CPU-vs-CPU game; returns the match. */
export function runGame(seed: number, opts: Partial<QuickOpts> = {}, maxSteps = 60 * 60 * 120): Match {
  const m = new Match(quickConfig({ homeId: 'glenbard-west', awayId: 'lyons-township', seed, ...opts }));
  m.pauseScale = 0.1;
  let steps = 0;
  while (m.phase !== 'final' && steps < maxSteps) { m.step(1 / 60); steps++; m.events.length = 0; }
  return m;
}
