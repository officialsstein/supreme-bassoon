// Regression: after a made basket the other team must take the ball out from behind
// the baseline under that basket, not pick it up somewhere on the floor.
import { describe, expect, it } from 'vitest';
import { Match } from '../../../src/match/engine';
import { quickConfig } from '../../../src/match/setup';
import { COURT } from '../../../src/match/court';

interface Inbound { scoredAt: number; dir: number; firstHoldX: number | null; firstHoldZ: number; passAfter: number | null }

/** Plays seconds of a CPU game at normal pace and records each made-basket inbound. */
function watchInbounds(seed: number, seconds: number): Inbound[] {
  const m = new Match(quickConfig({ homeId: 'glenbard-west', awayId: 'lyons-township', seed }));
  const seen: Inbound[] = [];
  let cur: (Inbound & { team: 0 | 1 }) | null = null;
  for (let i = 0; i < seconds * 60 && m.phase !== 'final'; i++) {
    m.step(1 / 60);
    for (const e of m.events) {
      if (e.t === 'score' && !e.and1) {
        cur = { scoredAt: m.time, dir: m.dir(e.team), firstHoldX: null, firstHoldZ: 0, passAfter: null, team: e.team === 0 ? 1 : 0 };
        seen.push(cur);
      }
      // A period ending or a timeout before the throw-in is a different restart: not counted.
      if ((e.t === 'period' && e.ended) || e.t === 'timeout') { if (cur) seen.pop(); cur = null; }
    }
    m.events.length = 0;
    if (!cur) continue;
    const b = m.ball;
    if (cur.firstHoldX === null && b.mode === 'held' && b.holder && b.holder.team === cur.team && m.phase === 'inbound') {
      // Record where he is once he has walked it out (the first moment he could legally throw it).
      if (Math.abs(b.holder.x) > COURT.halfLen - 0.1) { cur.firstHoldX = b.holder.x; cur.firstHoldZ = b.holder.z; }
    }
    if (cur.passAfter === null && m.phase === 'live') {
      cur.passAfter = m.time - cur.scoredAt;
      if (cur.firstHoldX === null) cur.firstHoldX = NaN; // went live without a throw-in from out of bounds
      cur = null;
    }
  }
  return seen.filter(s => s.passAfter !== null);
}

describe('inbound after a made basket', () => {
  it('is thrown in from behind the baseline under the basket that was scored on', () => {
    const ins = watchInbounds(11, 600);
    expect(ins.length).toBeGreaterThan(5);
    for (const s of ins) {
      expect(s.firstHoldX).not.toBeNaN();
      // Behind the end line at the basket that was just scored on.
      expect(Math.sign(s.firstHoldX!)).toBe(s.dir);
      expect(Math.abs(s.firstHoldX!)).toBeGreaterThan(COURT.halfLen - 0.1);
      expect(Math.abs(s.firstHoldZ)).toBeLessThan(COURT.halfWid);
    }
  }, 60000);

  it('gets the ball back in play within a few seconds', () => {
    const ins = watchInbounds(12, 600);
    const avg = ins.reduce((a, s) => a + (s.passAfter ?? 0), 0) / ins.length;
    expect(avg).toBeLessThan(4.5);
    for (const s of ins) expect(s.passAfter!).toBeLessThan(6.5);
  }, 60000);
});
