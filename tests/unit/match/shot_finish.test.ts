// Regression: dunks used to be launched from up to 4.6 ft away and clank off the rim (about 10% made);
// layups released under the ring could not go in. Also checks the shot styles the renderer poses.
import { describe, expect, it } from 'vitest';
import { Match } from '../../../src/match/engine';
import { quickConfig } from '../../../src/match/setup';

/** Plays games and tallies attempts and makes by shot kind, plus the styles seen. */
function tally(seeds: number[]): { kinds: Record<string, [number, number]>; styles: Set<string> } {
  const kinds: Record<string, [number, number]> = {}; const styles = new Set<string>();
  for (const seed of seeds) {
    const m = new Match(quickConfig({ homeId: 'simeon', awayId: 'whitney-young', seed })); m.pauseScale = 0.1;
    let open: string | null = null;
    for (let i = 0; i < 60 * 60 * 120 && m.phase !== 'final'; i++) {
      m.step(1 / 60);
      for (const e of m.events) {
        if (e.t === 'shot' && e.kind !== 'ft') {
          open = e.kind;
          const p = m.players.find(q => q.p.id === e.pid); if (p) styles.add(p.style);
        }
        if (open && (e.t === 'score' || e.t === 'miss')) { const k = kinds[open] ??= [0, 0]; k[1]++; if (e.t === 'score') k[0]++; open = null; }
        if (e.t === 'block') open = null;
      }
      m.events.length = 0;
    }
  }
  return { kinds, styles };
}

describe('finishing at the rim', () => {
  const { kinds, styles } = tally([201, 202]);
  it('makes most dunks', () => {
    const [made, att] = kinds.dunk ?? [0, 0];
    expect(att).toBeGreaterThan(0);
    expect(made / att).toBeGreaterThan(0.8);
  });
  it('makes layups at a believable rate', () => {
    const [made, att] = kinds.layup ?? [0, 0];
    expect(att).toBeGreaterThan(10);
    expect(made / att).toBeGreaterThan(0.4);
    expect(made / att).toBeLessThan(0.8);
  });
  it('shows several shot styles over two games', () => {
    expect(styles.size).toBeGreaterThanOrEqual(4);
  });
}, 120000);
