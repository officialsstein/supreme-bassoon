// The pregame show: overview facts come from the school record (or the dynasty), both starting
// fives are called, and nothing is invented for schools without documented data.
import { describe, expect, it } from 'vitest';
import { Commentary } from '../../../src/audio/commentary';
import { Match } from '../../../src/match/engine';
import { quickConfig } from '../../../src/match/setup';

const show = (home: string, away: string, ctx = {}) => new Commentary(new Match(quickConfig({ homeId: home, awayId: away }))).intro(ctx);

describe('pregame show', () => {
  it('calls ten starters, visitors first', () => {
    const lines = show('glenbard-west', 'lyons-township');
    const numbers = lines.filter(l => /^At (guard|forward|center)/.test(l.text));
    expect(numbers).toHaveLength(10);
    const visitorsHeader = lines.findIndex(l => l.text.includes('visiting Lyons Township'));
    const homeHeader = lines.findIndex(l => l.text.includes('YOUR Glenbard West'));
    expect(visitorsHeader).toBeGreaterThan(-1);
    expect(homeHeader).toBeGreaterThan(visitorsHeader);
  });

  it('reads documented history with its source named', () => {
    const text = show('glenbard-west', 'lyons-township').map(l => l.text).join(' ');
    expect(text).toContain('MaxPreps lists');
    expect(text).toMatch(/Glenbard West owns an IHSA state title, most recently in 2022/);
  });

  it('uses dynasty records instead of documented ones when given', () => {
    const text = show('glenbard-west', 'lyons-township', { records: { 'glenbard-west': '9-1', 'lyons-township': '3-7' }, documented: false }).map(l => l.text).join(' ');
    expect(text).toContain('Glenbard West comes in at 9 and 1');
    expect(text).not.toContain('MaxPreps');
  });
});
