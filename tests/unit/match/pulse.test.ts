// Stadium pulse: home crowd energy rises on home plays, falls on visitor scores, decays to a
// venue floor, and only ever adds pressure to visiting free throws.
import { describe, expect, it } from 'vitest';
import { tuning } from '../../../src/data/db';
import { Pulse } from '../../../src/match/pulse';
import { quickConfig } from '../../../src/match/setup';
import { Match } from '../../../src/match/engine';

const K = tuning.pulse;
const makePulse = (student = 80, court = 80, fill = 1): Pulse => new Pulse(K, student, court, fill);

describe('stadium pulse', () => {
  it('starts at a floor that grows with student section, home court and attendance', () => {
    expect(makePulse(90, 90, 1).floor).toBeGreaterThan(makePulse(50, 50, 1).floor);
    expect(makePulse(80, 80, 1).floor).toBeGreaterThan(makePulse(80, 80, 0.3).floor);
  });

  it('rises on a home dunk and falls on a visiting three', () => {
    const p = makePulse(); const start = p.level;
    p.onEvent({ t: 'score', team: 0, pts: 2, pid: 'x', kind: 'dunk', three: false, dunk: true, and1: false, clutch: false });
    const afterDunk = p.level;
    p.onEvent({ t: 'score', team: 1, pts: 3, pid: 'y', kind: 'jumper', three: true, dunk: false, and1: false, clutch: false });
    expect(afterDunk).toBeGreaterThan(start);
    expect(p.level).toBeLessThan(afterDunk);
  });

  it('decays back toward its floor and stays within 0..1', () => {
    const p = makePulse();
    for (let i = 0; i < 40; i++) p.onEvent({ t: 'run', team: 0, pts: 12 });
    expect(p.level).toBeLessThanOrEqual(1);
    for (let i = 0; i < 6000; i++) p.tick(1 / 60, 0);
    expect(p.level).toBeCloseTo(p.floor, 2);
  });

  it('lifts the floor late in a close game', () => {
    const p = makePulse();
    p.tick(1 / 60, 1);
    expect(p.currentFloor()).toBeGreaterThan(p.floor);
  });

  it('caps free-throw pressure at the tuned maximum', () => {
    const p = makePulse(); p.level = 1;
    expect(p.ftPressure()).toBeCloseTo(K.ft_pressure_max, 5);
  });

  it('is wired into the match: neutral sites start quieter than a full home gym', () => {
    const home = new Match(quickConfig({ homeId: 'simeon', awayId: 'benet', crowd: 1 }));
    const neutral = new Match(quickConfig({ homeId: 'simeon', awayId: 'benet', crowd: 1, neutral: true }));
    expect(neutral.pulse.floor).toBeLessThan(home.pulse.floor);
  });
});
