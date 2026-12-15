// The broadcast booth over a full CPU game: a play-by-play caller, a separate colour analyst
// who reacts to the game and is paced, and a home PA that calls home buckets.
import { describe, expect, it } from 'vitest';
import { Commentary, type Line } from '../../../src/audio/commentary';
import { Match } from '../../../src/match/engine';
import { quickConfig } from '../../../src/match/setup';

function playGame(seed: number): { lines: (Line & { at: number })[]; m: Match } {
  const m = new Match(quickConfig({ homeId: 'glenbard-west', awayId: 'lyons-township', seed, periodMinutes: 8 }));
  const c = new Commentary(m);
  const lines: (Line & { at: number })[] = [];
  for (let i = 0; i < 60 * 60 * 60 && m.phase !== 'final'; i++) {
    m.step(1 / 60);
    for (const l of c.lines(m.events.splice(0))) lines.push({ ...l, at: m.time });
  }
  return { lines, m };
}

describe('broadcast booth', () => {
  const { lines, m } = playGame(7);
  const analyst = lines.filter(l => l.voice === 'analyst');

  it('has two booth voices plus the PA', () => {
    expect(lines.some(l => l.voice === 'commentary')).toBe(true);
    expect(analyst.length).toBeGreaterThanOrEqual(6);
    expect(lines.some(l => l.voice === 'pa')).toBe(true);
  });

  it('paces the analyst instead of reacting to every play', () => {
    const scores = lines.filter(l => l.voice === 'commentary').length;
    expect(analyst.length).toBeLessThan(scores / 2);
    // Never two analyst lines in the same game second.
    for (let i = 1; i < analyst.length; i++) expect(analyst[i].at - analyst[i - 1].at).toBeGreaterThan(0.5);
  });

  it('does not repeat the same call back to back', () => {
    const calls = lines.filter(l => l.voice === 'commentary').map(l => l.text);
    for (let i = 1; i < calls.length; i++) expect(calls[i], `line ${i}`).not.toBe(calls[i - 1]);
    expect(new Set(calls).size).toBeGreaterThan(calls.length * 0.6);
  });

  it('the home PA calls home buckets and signs off at the final', () => {
    const pa = lines.filter(l => l.voice === 'pa').map(l => l.text);
    expect(pa.some(t => /THREEEE|bucket by number|Two points|score! Number|Slam by number/.test(t))).toBe(true);
    expect(pa[pa.length - 1]).toMatch(/drive home safely/);
    expect(m.phase).toBe('final');
  });
});
