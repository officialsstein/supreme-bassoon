// Team defense: recovering defenders close out at a sprint and stop short of the shooter, and
// in a pick-and-roll a weak-side defender drops to tag the rolling screener.
import { describe, expect, it } from 'vitest';
import { tuning } from '../../../src/data/db';
import { thinkPlayer } from '../../../src/match/ai';
import { COURT } from '../../../src/match/court';
import { Match } from '../../../src/match/engine';
import { quickConfig } from '../../../src/match/setup';

/** A live half-court possession for team 0 in man defense, ball held by the point guard. */
function halfCourt(): { m: Match; h: Match['players'][number] } {
  const m = new Match(quickConfig({ homeId: 'glenbard-west', awayId: 'lyons-township', seed: 3 }));
  for (let i = 0; i < 60 * 30 && !(m.phase === 'live' && m.ball.mode === 'held'); i++) m.step(1 / 60);
  expect(m.phase).toBe('live');
  m.period = 1; m.clock = 300; m.poss = 0;
  const off = m.teams[0], def = m.teams[1];
  def.scheme = 'man'; def.press = false;
  const dir = m.dir(0), rim = dir * COURT.rimX;
  const h = off.onc[0];
  m.ball.holder = h; m.ball.mode = 'held';
  off.onc.forEach((q, i) => { q.x = rim - dir * (16 + i); q.z = (i - 2) * 8; q.vx = q.vz = 0; q.act = 'idle' as never; });
  h.x = rim - dir * 22; h.z = 0; h.vx = h.vz = 0;
  def.onc.forEach((q, i) => { q.assign = i; q.beatenT = 0; q.x = rim - dir * 10; q.z = (i - 2) * 5; });
  return { m, h };
}

describe('team defense', () => {
  it('a defender far from his man closes out at a sprint and stops short', () => {
    const { m, h } = halfCourt();
    const d = m.teams[1].onc[0];
    d.x = h.x + m.dir(0) * 15; d.z = 6; // sagged way off, under the rim
    thinkPlayer(m, d);
    expect(d.want).toBeCloseTo(tuning.defense.closeout_want);
    const gapToShooter = Math.hypot(d.tx - h.x, d.tz - h.z);
    expect(gapToShooter).toBeGreaterThan(2.2);
    expect(gapToShooter).toBeLessThan(8);
  });

  it('a weak-side defender tags the rolling screener', () => {
    const { m, h } = halfCourt();
    const off = m.teams[0], def = m.teams[1], dir = m.dir(0), rim = dir * COURT.rimX;
    const roller = off.onc[4];
    roller.x = rim - dir * 6; roller.z = 1;
    off.pnr = { handler: h, screener: roller, t: 2 };
    // Defender 3 is the nearest to the roller who is not guarding the ball or the roller.
    def.onc[3].x = rim - dir * 9; def.onc[3].z = 4;
    for (const i of [1, 2]) { def.onc[i].x = rim - dir * 24; def.onc[i].z = (i - 1.5) * 20; }
    thinkPlayer(m, def.onc[3]);
    const mid = { x: (roller.x + rim) / 2, z: roller.z / 2 };
    expect(Math.hypot(def.onc[3].tx - mid.x, def.onc[3].tz - mid.z)).toBeLessThan(1.5);
    expect(def.onc[3].want).toBeGreaterThan(1.2);
  });
});
