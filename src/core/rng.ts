/** Seeded random number generator (mulberry32). Every gameplay random call goes through one. */
export type Rng = () => number;

/** Creates a deterministic RNG from an integer seed. */
export function makeRng(seed: number): Rng {
  let a = (seed >>> 0) || 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Uniform float in [a, b). */
export const range = (r: Rng, a: number, b: number): number => a + (b - a) * r();
/** Uniform integer in [a, b]. */
export const irange = (r: Rng, a: number, b: number): number => Math.floor(a + (b - a + 1) * r());
/** Picks one element. */
export function pick<T>(r: Rng, arr: readonly T[]): T { return arr[Math.floor(r() * arr.length)]; }
/** True with probability p. */
export const chance = (r: Rng, p: number): boolean => r() < p;
/** Normally distributed sample (Box-Muller). */
export function normal(r: Rng, mean = 0, sd = 1): number {
  const u = Math.max(1e-9, r()), v = r();
  return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
/** Picks an index by weights. */
export function weighted(r: Rng, weights: readonly number[]): number {
  let total = 0;
  for (const w of weights) total += Math.max(0, w);
  let x = r() * total;
  for (let i = 0; i < weights.length; i++) { x -= Math.max(0, weights[i]); if (x <= 0) return i; }
  return weights.length - 1;
}
/** Stable string hash (FNV-1a), for deriving seeds from ids. */
export function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
/** In-place shuffle. */
export function shuffle<T>(r: Rng, arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
  return arr;
}
