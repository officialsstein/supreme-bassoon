// Runs several CPU-vs-CPU games across different matchups and checks that the
// statistical distributions stay inside believable high-school ranges. Ranges are
// deliberately wide: they catch regressions (125-118 scores, 60 turnovers), not noise.
import { describe, expect, it } from 'vitest';
import { possessions, totals } from '../../../src/sim/stats';
import { runGame } from '../helpers/run_game';

const MATCHUPS: [string, string][] = [['glenbard-west', 'lyons-township'], ['simeon', 'whitney-young'], ['new-trier', 'evanston'], ['peoria', 'normal-community']];

describe('statistical distribution of simulated 3D games', () => {
  it('produces high-school-like scores, pace and turnovers over several games', () => {
    const scores: number[] = [], poss: number[] = [], tov: number[] = [], fgPct: number[] = [], fta: number[] = [];
    MATCHUPS.forEach(([h, a], i) => {
      const m = runGame(100 + i, { homeId: h, awayId: a });
      expect(m.phase).toBe('final');
      for (const t of m.box.teams) {
        const s = totals(t);
        scores.push(s.pts); poss.push(possessions(s)); tov.push(s.tov); fgPct.push(s.fgm / Math.max(1, s.fga)); fta.push(s.fta);
      }
    });
    const avg = (a: number[]): number => a.reduce((s, x) => s + x, 0) / a.length;
    expect(avg(scores)).toBeGreaterThan(38);
    expect(avg(scores)).toBeLessThan(85);
    expect(Math.max(...scores)).toBeLessThan(120);
    expect(avg(poss)).toBeGreaterThan(50);
    expect(avg(poss)).toBeLessThan(95);
    expect(avg(tov)).toBeLessThan(26);
    expect(avg(fgPct)).toBeGreaterThan(0.3);
    expect(avg(fgPct)).toBeLessThan(0.55);
    expect(avg(fta)).toBeGreaterThan(3);
  }, 120000);
});
