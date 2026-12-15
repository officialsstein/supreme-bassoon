import { describe, expect, it } from 'vitest';
import { reactionFor } from '../../../src/audio/audio';
import type { MatchEvent } from '../../../src/match/types';

const score = (o: Partial<Extract<MatchEvent, { t: 'score' }>>): MatchEvent => ({ t: 'score', team: 0, pts: 2, pid: 'p', kind: 'jumper', three: false, dunk: false, and1: false, clutch: false, ...o });

describe('recorded crowd reactions', () => {
  it('a dunk gets the big roar and a three gets the rising cheer', () => {
    expect(reactionFor(score({ dunk: true }))?.clip).toBe('dunk');
    expect(reactionFor(score({ three: true, pts: 3 }))?.clip).toBe('three');
  });
  it('an and-one or a block gets applause; an ordinary two gets nothing recorded', () => {
    expect(reactionFor(score({ and1: true }))?.clip).toBe('applause');
    expect(reactionFor({ t: 'block', team: 1, pid: 'x' })?.clip).toBe('applause');
    expect(reactionFor(score({}))).toBeNull();
    expect(reactionFor({ t: 'whistle' } as MatchEvent)).toBeNull();
  });
  it('the home crowd is louder for its own team, and clutch plays are loudest', () => {
    const home = reactionFor(score({ three: true }))!.gain, road = reactionFor(score({ three: true, team: 1 }))!.gain;
    expect(road).toBeLessThan(home);
    expect(reactionFor(score({ dunk: true, clutch: true }))!.gain).toBeGreaterThan(reactionFor(score({ dunk: true }))!.gain);
    for (const g of [home, road]) { expect(g).toBeGreaterThan(0); expect(g).toBeLessThanOrEqual(1); }
  });
});
