import { describe, expect, it } from 'vitest';
import { BODY_FILES, BODY_TYPES, GARMENTS, bodyFile, faceWeights } from '../../../src/render/humans';

// Round 5: players, coaches and crowd are MakeHuman bodies, one file per gender and body type.
describe('MakeHuman bodies (src/render/humans.ts)', () => {
  it('every gender and body type maps to a shipped body file of that gender', () => {
    for (const g of ['male', 'female'] as const) {
      for (const t of BODY_TYPES) {
        const f = bodyFile(g, t);
        expect(BODY_FILES).toContain(f);
        expect(f.startsWith(g + '_')).toBe(true);
      }
    }
  });

  it('face weights are deterministic, centred on the average face and bounded', () => {
    const specs = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => ({ skin: k, hair: (k * 3) % 8, hairColor: k % 6, heightFt: 5.5 + k * 0.17 }));
    for (const s of specs) {
      const w = faceWeights(s);
      expect(w).toEqual(faceWeights({ ...s }));
      expect(w).toHaveLength(3);
      expect(Math.abs(w[0] + w[1] + w[2])).toBeLessThan(1e-9);
      for (const x of w) { expect(x).toBeGreaterThanOrEqual(-0.5); expect(x).toBeLessThanOrEqual(1); }
    }
  });

  it('face shape does not follow skin tone: the same skin gets different faces', () => {
    const a = faceWeights({ skin: 3, hair: 1, hairColor: 0, heightFt: 6.1 });
    const b = faceWeights({ skin: 3, hair: 5, hairColor: 2, heightFt: 6.4 });
    expect(a).not.toEqual(b);
  });

  it('basketball shorts hang loose: wider at the hem than at the hips, and fill the gap between the legs', () => {
    const h = 1.9, inf = GARMENTS.shorts.inflate;
    const hip = inf(0.15, 0.56 * h, 0, h), hem = inf(0.15, 0.28 * h, 0, h);
    expect(hem).toBeGreaterThan(hip + 0.03);
    // The inner thigh just below the crotch swells toward the midline more than the outer thigh does.
    expect(inf(0.03, 0.42 * h, 0, h)).toBeGreaterThan(inf(0.2, 0.42 * h, 0, h) + 0.03);
    // Still clothes, not a tent.
    for (let y = 0.27; y < 0.6; y += 0.02) expect(inf(0, y * h, 0, h)).toBeLessThan(0.12);
  });
});
