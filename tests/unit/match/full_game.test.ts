// Runs complete CPU-vs-CPU games headless and checks the game is coherent:
// it ends, the score equals the box score, stats add up, the clock behaves.
import { describe, expect, it } from 'vitest';
import { runGame } from '../helpers/run_game';
import { teamPoints, totals } from '../../../src/sim/stats';

describe('full CPU-vs-CPU game', () => {
  it('completes a regulation game and the score matches the box score', () => {
    const m = runGame(7);
    expect(m.phase).toBe('final');
    const [h, a] = m.score();
    expect(h).not.toBe(a);
    for (const t of m.box.teams) {
      const tot = totals(t);
      expect(tot.pts).toBe(teamPoints(t));
      expect(tot.pts).toBe(tot.fgm * 2 + tot.tpm + tot.ftm);
      expect(t.byPeriod.reduce((s, x) => s + x, 0)).toBe(tot.pts);
      expect(tot.fgm).toBeLessThanOrEqual(tot.fga);
      expect(tot.tpm).toBeLessThanOrEqual(tot.tpa);
      expect(tot.ftm).toBeLessThanOrEqual(tot.fta);
      // Minutes: five players on the floor for the whole game.
      const minutes = Object.values(t.players).reduce((s, l) => s + l.sec, 0) / 60;
      expect(minutes).toBeGreaterThan(5 * 32 - 1);
      expect(minutes).toBeLessThan(5 * (32 + 4 * (m.box.periods - 4)) + 1);
    }
    // Plus/minus of each team sums to 5 x the margin.
    const pm0 = Object.values(m.box.teams[0].players).reduce((s, l) => s + l.pm, 0);
    expect(pm0).toBe(5 * (h - a));
  });
});
