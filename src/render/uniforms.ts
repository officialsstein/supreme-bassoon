// Uniform designs: every school gets its own jersey and shorts, derived deterministically from
// its id, colours and template (data/school_database.json). The textures wrap round the skinned
// garments in humans.ts: u = 0.25 is the chest, u = 0.75 the back, the seams sit under the arms.
// Designs are original; no manufacturer marks, no real school logos (those come only from the
// player's own local logo pack, see src/render/logos.ts).
import * as THREE from 'three';
import type { School, UniformColors } from '../data/db';
import { luma, shade } from './textures';

/** The design choices one school's uniform makes. */
export interface UniformDesign {
  /** Front wordmark: the mascot, the town, the school's first word or its initials. */
  wordmark: 'mascot' | 'city' | 'name' | 'initials';
  /** Lettering arcs over the number or runs straight. */
  arched: boolean;
  /** Number face. */
  font: 'block' | 'serif' | 'rounded' | 'condensed';
  /** Side treatment down the jersey and shorts. */
  side: 'none' | 'panel' | 'stripe' | 'double' | 'piping' | 'gradient';
  /** Neck and armhole binding width in px of a 512 px canvas. */
  binding: number;
  /** Small number above the hem on the shorts' left leg. */
  shortsNumber: boolean;
  /** Hem band on the shorts. */
  hem: boolean;
}

/** Stable 32-bit hash of a string (FNV-1a). */
export function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

/** Picks a school's uniform design from its id and template. Same school, same design, every run. */
export function designFor(s: School): UniformDesign {
  const h = hash(s.id);
  const pick = <T,>(a: readonly T[], shift: number): T => a[(h >>> shift) % a.length];
  const tpl = s.uniforms.template;
  const side: UniformDesign['side'] = tpl === 'side-panel' ? 'panel' : tpl === 'double-stripe' ? 'double' : tpl === 'gradient-hem' ? 'gradient' : tpl === 'throwback-block' ? 'stripe' : pick(['none', 'panel', 'stripe', 'piping', 'double'] as const, 3);
  return {
    wordmark: s.mascot.length <= 10 ? pick(['mascot', 'mascot', 'city', 'name', 'initials'] as const, 7) : pick(['name', 'city', 'initials'] as const, 7),
    arched: ((h >>> 11) & 3) !== 0,
    font: tpl === 'throwback-block' ? 'serif' : pick(['block', 'block', 'serif', 'rounded', 'condensed'] as const, 13),
    side,
    binding: 6 + ((h >>> 17) % 3) * 3,
    shortsNumber: ((h >>> 20) & 1) === 1,
    hem: ((h >>> 21) & 3) !== 0,
  };
}

const FONTS: Record<UniformDesign['font'], string> = {
  block: '900 {s}px "Arial Black", Impact, sans-serif',
  serif: 'bold {s}px Georgia, "Times New Roman", serif',
  rounded: 'bold {s}px "Trebuchet MS", Verdana, sans-serif',
  condensed: 'bold {s}px Impact, "Arial Narrow", sans-serif',
};
const font = (f: UniformDesign['font'], px: number): string => FONTS[f].replace('{s}', String(Math.round(px)));

function wordFor(s: School, d: UniformDesign): string {
  const w = d.wordmark === 'mascot' ? s.mascot : d.wordmark === 'city' ? s.city : d.wordmark === 'name' ? s.name.split(' ')[0] : s.name.split(/\s+/).map((x) => x[0]).join('');
  return w.toUpperCase().slice(0, 12);
}

/** Text along an arc centred on (cx, cy) with radius r (positive arcs upward). */
function arcText(g: CanvasRenderingContext2D, text: string, cx: number, cy: number, r: number, spread: number): void {
  const n = text.length; if (!n) return;
  for (let i = 0; i < n; i++) {
    const a = (i - (n - 1) / 2) / Math.max(1, n - 1) * spread;
    g.save(); g.translate(cx + Math.sin(a) * r, cy + r - Math.cos(a) * r); g.rotate(a);
    g.strokeText(text[i], 0, 0); g.fillText(text[i], 0, 0); g.restore();
  }
}

function fabric(g: CanvasRenderingContext2D, w: number, h: number, body: string): void {
  g.globalAlpha = 0.06; g.fillStyle = luma(body) > 0.5 ? '#000' : '#fff';
  for (let y = 0; y < h; y += 3) for (let x = (y / 3) % 2 ? 0 : 1.5; x < w; x += 3) g.fillRect(x, y, 1, 1);
  g.globalAlpha = 1;
}

function sides(g: CanvasRenderingContext2D, d: UniformDesign, c: UniformColors, w: number, h: number): void {
  // Seams under the arms are at u = 0 (and 1) and u = 0.5.
  for (const sx of [0, w / 2, w]) {
    g.fillStyle = c.trim;
    if (d.side === 'panel') g.fillRect(sx - 22, 0, 44, h);
    if (d.side === 'stripe') g.fillRect(sx - 9, 0, 18, h);
    if (d.side === 'double') { g.fillRect(sx - 16, 0, 9, h); g.fillRect(sx + 7, 0, 9, h); }
    if (d.side === 'piping') { g.fillRect(sx - 3, 0, 6, h); g.fillStyle = c.accent; g.fillRect(sx - 12, 0, 4, h); g.fillRect(sx + 8, 0, 4, h); }
  }
  if (d.side === 'gradient') { const gr = g.createLinearGradient(0, h * 0.7, 0, h); gr.addColorStop(0, c.body); gr.addColorStop(1, c.trim); g.fillStyle = gr; g.fillRect(0, h * 0.7, w, h * 0.3); }
}

/**
 * Jersey texture for one player. 512x256; top of the canvas is the shoulders.
 * @example const t = jerseyWrap(school, school.uniforms.home, 23, 'Kowalski');
 */
export function jerseyWrap(s: School, c: UniformColors, num: number, last: string, d = designFor(s)): THREE.CanvasTexture {
  const W = 512, H = 256;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d')!;
  g.fillStyle = c.body; g.fillRect(0, 0, W, H);
  fabric(g, W, H, c.body);
  sides(g, d, c, W, H);
  // Neck binding (front scoop at u=0.25, back at u=0.75) and the armhole edges near the top seams.
  g.fillStyle = c.trim;
  g.fillRect(W * 0.25 - 40, 0, 80, d.binding); g.fillRect(W * 0.75 - 34, 0, 68, d.binding * 0.8);
  for (const sx of [0, W / 2, W]) g.fillRect(sx - 30, 0, 60, d.binding);
  const outline = c.accent === c.body ? c.trim : c.accent;
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  // Front: wordmark and chest number.
  const word = wordFor(s, d);
  g.fillStyle = c.number; g.strokeStyle = outline; g.lineWidth = 4;
  const wsize = Math.min(30, 300 / Math.max(4, word.length));
  g.font = font(d.font, wsize);
  if (d.arched) arcText(g, word, W * 0.25, 62, 220, Math.min(1.0, word.length * 0.085));
  else { g.strokeText(word, W * 0.25, 62); g.fillText(word, W * 0.25, 62); }
  g.font = font(d.font, 76); g.lineWidth = 7;
  g.strokeText(String(num), W * 0.25, 136); g.fillText(String(num), W * 0.25, 136);
  // Back: name bar and big number.
  g.font = font(d.font === 'serif' ? 'serif' : 'block', 20); g.lineWidth = 3;
  g.strokeText(last.toUpperCase().slice(0, 13), W * 0.75, 42); g.fillText(last.toUpperCase().slice(0, 13), W * 0.75, 42);
  g.font = font(d.font, 104); g.lineWidth = 8;
  g.strokeText(String(num), W * 0.75, 128); g.fillText(String(num), W * 0.75, 128);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}

/** Shorts texture: side treatment, hem band, optional leg number. Same wrap as the jersey. */
export function shortsWrap(s: School, c: UniformColors, num: number, d = designFor(s)): THREE.CanvasTexture {
  const W = 256, H = 128;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d')!;
  g.fillStyle = c.body; g.fillRect(0, 0, W, H);
  fabric(g, W, H, c.body);
  // Waistband.
  g.fillStyle = shade(c.body, -0.25); g.fillRect(0, 0, W, 9);
  const dd: UniformDesign = { ...d, side: d.side === 'gradient' ? 'panel' : d.side };
  g.save(); g.scale(0.5, 1); sides(g, dd, c, W * 2, H); g.restore();
  if (d.hem) { g.fillStyle = c.trim; g.fillRect(0, H - 12, W, 7); }
  if (d.shortsNumber) {
    g.font = font(d.font, 20); g.textAlign = 'center'; g.fillStyle = c.number; g.strokeStyle = c.accent === c.body ? c.trim : c.accent; g.lineWidth = 3;
    g.strokeText(String(num), W * 0.33, H - 28); g.fillText(String(num), W * 0.33, H - 28);
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping;
  return t;
}

/** Plain team shirt (managers, student section "jersey" theme), with a chest wordmark. */
export function teeWrap(s: School, body: string, ink: string, text = wordFor(s, designFor(s))): THREE.CanvasTexture {
  const W = 256, H = 128;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d')!;
  g.fillStyle = body; g.fillRect(0, 0, W, H);
  g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = font('block', Math.min(22, 150 / Math.max(4, text.length))); g.fillText(text, W * 0.25, 44);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping;
  return t;
}

/** Official's black-and-white stripes. */
let refStripes: THREE.CanvasTexture | null = null;
export function refWrap(): THREE.CanvasTexture {
  if (refStripes) return refStripes;
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 32; const g = cv.getContext('2d')!;
  for (let x = 0; x < 256; x += 16) { g.fillStyle = '#f4f4f4'; g.fillRect(x, 0, 9, 32); g.fillStyle = '#111'; g.fillRect(x + 9, 0, 7, 32); }
  refStripes = new THREE.CanvasTexture(cv); refStripes.colorSpace = THREE.SRGBColorSpace; refStripes.wrapS = THREE.RepeatWrapping;
  return refStripes;
}
