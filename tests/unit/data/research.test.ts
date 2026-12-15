// The research-built database: documented facts are present and well-formed, ratings stay in
// range, and documented strength actually orders programs (a top-ranked program rates above a
// bottom-ranked one).
import { describe, expect, it } from 'vitest';
import { allSchools } from '../../../src/data/db';

describe('research-built school database', () => {
  const schools = allSchools();

  it('has every program with a class and ratings in 0..99', () => {
    expect(schools.length).toBeGreaterThanOrEqual(170);
    for (const s of schools) {
      expect(['1A', '2A', '3A', '4A']).toContain(s.classification);
      for (const v of Object.values(s.ratings)) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(99); }
    }
  });

  it('stores records as W-L(-T) with a rank inside the ranked field', () => {
    for (const s of schools) for (const r of Object.values(s.record ?? {})) {
      if (!r) continue;
      expect(r.overall).toMatch(/^\d+-\d+(-\d+)?$/);
      expect(r.state_rank).toBeGreaterThanOrEqual(1);
      expect(r.state_rank).toBeLessThanOrEqual(r.of);
    }
  });

  it('cites a source for every documented record', () => {
    for (const s of schools) if (s.record) expect(s.sources?.maxpreps ?? '').toMatch(/^https:\/\/www\.maxpreps\.com\//);
  });

  it('rates the best-ranked documented program above the worst-ranked one', () => {
    const ranked = schools.filter(s => s.record?.['2025-26']).sort((a, b) => a.record!['2025-26']!.state_rank - b.record!['2025-26']!.state_rank);
    expect(ranked[0].ratings.overall).toBeGreaterThan(ranked[ranked.length - 1].ratings.overall);
  });

  it('keeps known IHSA facts: Glenbard West 2021-22 4A champion', () => {
    const gw = schools.find(s => s.id === 'glenbard-west')!;
    expect(gw.ihsa?.state_titles).toContain('2021-22 4A');
    expect(gw.classification).toBe('4A');
  });
});
