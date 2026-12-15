import { describe, expect, it } from 'vitest';
import sigs from '../../../data/gym_signatures.json';
import { allSchools, school } from '../../../src/data/db';
import { gymSpec, signatureGym } from '../../../src/render/gym';

describe('signature gyms (data/gym_signatures.json)', () => {
  const ids = Object.keys(sigs.gyms);

  it('every signature gym belongs to a school in the database', () => {
    const known = new Set(allSchools().map(s => s.id));
    for (const id of ids) expect(known.has(id), id).toBe(true);
  });

  it('sourced venue names replace the generic name and mark the venue verified', () => {
    expect(school('new-trier').venue.name).toBe('Gates Gymnasium');
    expect(school('new-trier').verified.venue).toBe(true);
    expect(school('benet').venue.name).toBe('St. Ronald Gymnasium');
    // No sourced name: the generic name stays and the venue stays unverified.
    expect(school('york').venue.name).toBe('York Gymnasium');
    expect(school('york').verified.venue).toBe(false);
  });

  it('New Trier gets its documented barrel roof, four-sided seating and one-side balcony', () => {
    const s = gymSpec(school('new-trier'));
    expect(s.roof).toBe('arch');
    expect(s.fourSided).toBe(true);
    expect(s.balcony).toBe(true);
    expect(s.balconySide).toBe('far');
    expect(s.signature?.sourced.length).toBeGreaterThan(0);
  });

  it('every signature gym says what is approximated', () => {
    for (const id of ids) expect(signatureGym(id)!.approximated.length, id).toBeGreaterThan(0);
  });

  it('a school without a signature gym gets default extras and no signature', () => {
    const plain = allSchools().find(s => !ids.includes(s.id))!;
    const s = gymSpec(plain);
    expect(s.signature).toBeNull();
    expect(s.extras.track).toBe(false);
    expect(s.balconySide).toBe('both');
  });
});
