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

/** Athletic mesh: a staggered grid of tiny holes, lighter or darker than the cloth. */
function fabric(g: CanvasRenderingContext2D, w: number, h: number, body: string, k = 1): void {
  const dark = luma(body) > 0.5;
  g.globalAlpha = 0.07; g.fillStyle = dark ? '#000' : '#fff';
  const st = 4 * k;
  for (let y = 0; y < h; y += st) for (let x = (y / st) % 2 ? 0 : st / 2; x < w; x += st) { g.beginPath(); g.arc(x, y, 0.9 * k, 0, Math.PI * 2); g.fill(); }
  g.globalAlpha = 1;
}

/** Soft shading toward the side seams (u = 0, 0.5, 1) and the hem: reads as cloth wrapping a body. */
function drape(g: CanvasRenderingContext2D, w: number, h: number): void {
  for (const sx of [0, w / 2, w]) {
    const gr = g.createLinearGradient(sx - w * 0.12, 0, sx + w * 0.12, 0);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.5, 'rgba(0,0,0,0.16)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(sx - w * 0.12, 0, w * 0.24, h);
  }
  const hem = g.createLinearGradient(0, h * 0.85, 0, h); hem.addColorStop(0, 'rgba(0,0,0,0)'); hem.addColorStop(1, 'rgba(0,0,0,0.12)');
  g.fillStyle = hem; g.fillRect(0, h * 0.85, w, h * 0.15);
}

function sides(g: CanvasRenderingContext2D, d: UniformDesign, c: UniformColors, w: number, h: number, k = 1): void {
  // Seams under the arms are at u = 0 (and 1) and u = 0.5.
  for (const sx of [0, w / 2, w]) {
    g.fillStyle = c.trim;
    if (d.side === 'panel') { g.fillRect(sx - 24 * k, 0, 48 * k, h); g.fillStyle = c.accent; g.fillRect(sx - 27 * k, 0, 3 * k, h); g.fillRect(sx + 24 * k, 0, 3 * k, h); }
    if (d.side === 'stripe') g.fillRect(sx - 9 * k, 0, 18 * k, h);
    if (d.side === 'double') { g.fillRect(sx - 16 * k, 0, 9 * k, h); g.fillRect(sx + 7 * k, 0, 9 * k, h); }
    if (d.side === 'piping') { g.fillRect(sx - 3 * k, 0, 6 * k, h); g.fillStyle = c.accent; g.fillRect(sx - 12 * k, 0, 4 * k, h); g.fillRect(sx + 8 * k, 0, 4 * k, h); }
  }
  if (d.side === 'gradient') { const gr = g.createLinearGradient(0, h * 0.68, 0, h); gr.addColorStop(0, c.body); gr.addColorStop(1, c.trim); g.fillStyle = gr; g.fillRect(0, h * 0.68, w, h * 0.32); }
}

/** Tackle-twill text: an outer outline, an inner outline and the face, with a faint stitched shadow. */
function twill(g: CanvasRenderingContext2D, text: string, x: number, y: number, face: string, inner: string, outer: string, lw: number): void {
  g.lineJoin = 'round';
  g.save(); g.shadowColor = 'rgba(0,0,0,0.35)'; g.shadowBlur = lw * 0.8; g.shadowOffsetY = lw * 0.25;
  g.strokeStyle = outer; g.lineWidth = lw * 2.1; g.strokeText(text, x, y); g.restore();
  g.strokeStyle = inner; g.lineWidth = lw; g.strokeText(text, x, y);
  g.fillStyle = face; g.fillText(text, x, y);
}

/** Script wordmark with an underline tail (some schools' look; original lettering, system fonts). */
function scriptWord(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, face: string, line: string, k: number): void {
  const word = text.charAt(0) + text.slice(1).toLowerCase();
  g.font = `italic bold ${Math.round(size * 1.25)}px Georgia, "Times New Roman", serif`;
  const tw = g.measureText(word).width;
  g.lineWidth = 5 * k; g.strokeStyle = line; g.strokeText(word, x, y); g.fillStyle = face; g.fillText(word, x, y);
  // Tail swoosh under the word.
  g.beginPath(); g.moveTo(x - tw * 0.45, y + size * 0.62); g.quadraticCurveTo(x, y + size * 0.95, x + tw * 0.55, y + size * 0.48);
  g.lineWidth = 6 * k; g.strokeStyle = line; g.stroke(); g.lineWidth = 3 * k; g.strokeStyle = face; g.stroke();
}

/** Shared fabric normal map (mesh weave), so jerseys catch the gym lights like cloth. */
let meshNormal: THREE.CanvasTexture | null = null;
export function fabricNormal(): THREE.CanvasTexture {
  if (meshNormal) return meshNormal;
  const N = 64, cv = document.createElement('canvas'); cv.width = cv.height = N; const g = cv.getContext('2d')!;
  const im = g.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    // Holes every 8 px in a staggered grid: normals tilt into each hole.
    const cx = (Math.floor(x / 8) * 8 + 4 + ((Math.floor(y / 8) % 2) * 4)) % N, cy = Math.floor(y / 8) * 8 + 4;
    let dx = x - cx; if (dx > N / 2) dx -= N; if (dx < -N / 2) dx += N;
    const dy = y - cy, r = Math.hypot(dx, dy), f = r < 2.6 ? (2.6 - r) / 2.6 : 0;
    const o = (y * N + x) * 4;
    im.data[o] = 128 - dx * f * 30; im.data[o + 1] = 128 + dy * f * 30; im.data[o + 2] = 255 - f * 40; im.data[o + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  meshNormal = new THREE.CanvasTexture(cv); meshNormal.wrapS = meshNormal.wrapT = THREE.RepeatWrapping; meshNormal.repeat.set(24, 12);
  return meshNormal;
}

/**
 * Jersey texture for one player. 1024x512 (k = 2); top of the canvas is the shoulders.
 * @example const t = jerseyWrap(school, school.uniforms.home, 23, 'Kowalski');
 */
export function jerseyWrap(s: School, c: UniformColors, num: number, last: string, d = designFor(s), k = 2): THREE.CanvasTexture {
  const W = 512 * k, H = 256 * k;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d')!;
  g.fillStyle = c.body; g.fillRect(0, 0, W, H);
  fabric(g, W, H, c.body, k);
  sides(g, d, c, W, H, k);
  drape(g, W, H);
  // Neck: a scoop on the front (u = 0.25), shallower on the back (0.75), double-ring binding.
  // Curves match the cut in humans.ts GARMENTS.tank (front scoop ~46 px deep, back ~23 px at k = 1).
  for (const [cx, depth, half] of [[W * 0.25, 46 * k, 50 * k], [W * 0.75, 23 * k, 45 * k]] as const) {
    g.beginPath(); g.moveTo(cx - half, 0); g.quadraticCurveTo(cx, depth * 2, cx + half, 0);
    g.lineWidth = d.binding * k * 1.3; g.strokeStyle = c.trim; g.stroke();
    g.lineWidth = Math.max(2, d.binding * k * 0.35); g.strokeStyle = c.accent === c.body ? shade(c.trim, -0.3) : c.accent; g.stroke();
  }
  // Armholes: binding along the top of each side seam, curving down.
  for (const sx of [0, W / 2, W]) {
    g.beginPath(); g.moveTo(sx - 57 * k, 0); g.bezierCurveTo(sx - 50 * k, 100 * k, sx + 50 * k, 100 * k, sx + 57 * k, 0);
    g.lineWidth = d.binding * k * 1.2; g.strokeStyle = c.trim; g.stroke();
  }
  const outline = c.accent === c.body ? c.trim : c.accent;
  const inner = c.trim === c.number ? outline : c.trim;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  // Front: wordmark and chest number.
  const word = wordFor(s, d);
  const script = d.font === 'serif' && d.wordmark !== 'initials' && word.length <= 9;
  const wsize = Math.min(30, 300 / Math.max(4, word.length)) * k;
  if (script) scriptWord(g, word, W * 0.25, 76 * k, wsize, c.number, outline, k);
  else {
    g.font = font(d.font, wsize);
    if (d.arched) { g.fillStyle = c.number; g.strokeStyle = outline; g.lineWidth = 4 * k; arcText(g, word, W * 0.25, 80 * k, 220 * k, Math.min(1.0, word.length * 0.085)); }
    else twill(g, word, W * 0.25, 78 * k, c.number, outline, inner, 3 * k);
  }
  g.font = font(d.font, 78 * k);
  twill(g, String(num), W * 0.25, 150 * k, c.number, outline, inner, 4 * k);
  // Jock tag: a small plain size tag at the front-left hem (no maker's mark).
  g.fillStyle = shade(c.body, luma(c.body) > 0.5 ? -0.12 : 0.18); g.fillRect(W * 0.25 - 70 * k, H - 30 * k, 26 * k, 16 * k);
  g.fillStyle = luma(c.body) > 0.5 ? '#333' : '#eee'; g.font = `bold ${9 * k}px Arial, sans-serif`; g.fillText(['M', 'L', 'XL', 'L'][num % 4], W * 0.25 - 57 * k, H - 22 * k);
  // Back: name bar (arched for some schools) and big number.
  g.font = font(d.font === 'serif' ? 'serif' : 'block', 21 * k);
  const nm = last.toUpperCase().slice(0, 13);
  if (d.arched && nm.length > 4) { g.fillStyle = c.number; g.strokeStyle = outline; g.lineWidth = 3 * k; arcText(g, nm, W * 0.75, 44 * k, 260 * k, Math.min(0.8, nm.length * 0.06)); }
  else twill(g, nm, W * 0.75, 42 * k, c.number, outline, inner, 2 * k);
  g.font = font(d.font, 106 * k);
  twill(g, String(num), W * 0.75, 132 * k, c.number, outline, inner, 5 * k);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}

/** Shorts texture: waistband with drawcord, side panel with the wordmark, hem band, leg number. */
export function shortsWrap(s: School, c: UniformColors, num: number, d = designFor(s), k = 2): THREE.CanvasTexture {
  const W = 256 * k, H = 128 * k;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d')!;
  g.fillStyle = c.body; g.fillRect(0, 0, W, H);
  fabric(g, W, H, c.body, k);
  const dd: UniformDesign = { ...d, side: d.side === 'gradient' || d.side === 'none' ? 'panel' : d.side };
  g.save(); g.scale(0.5, 1); sides(g, dd, c, W * 2, H, k); g.restore();
  drape(g, W, H);
  // Waistband and a drawcord at the front.
  g.fillStyle = shade(c.body, -0.28); g.fillRect(0, 0, W, 10 * k);
  g.fillStyle = c.trim; g.fillRect(0, 10 * k, W, 2 * k);
  g.strokeStyle = c.trim; g.lineWidth = 2 * k; g.beginPath(); g.moveTo(W * 0.25 - 4 * k, 8 * k); g.lineTo(W * 0.25 - 7 * k, 26 * k); g.moveTo(W * 0.25 + 4 * k, 8 * k); g.lineTo(W * 0.25 + 6 * k, 24 * k); g.stroke();
  // The wordmark runs down the side panel.
  const word = wordFor(s, d).slice(0, 8);
  g.save(); g.translate(W * 0.5, H * 0.5); g.rotate(-Math.PI / 2);
  g.font = font('block', 11 * k); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = c.body === c.trim ? c.number : c.body;
  g.fillText(word, 0, 0); g.restore();
  if (d.hem) { g.fillStyle = c.trim; g.fillRect(0, H - 13 * k, W, 7 * k); g.fillStyle = c.accent; g.fillRect(0, H - 6 * k, W, 2 * k); }
  if (d.shortsNumber) {
    g.font = font(d.font, 20 * k); g.textAlign = 'center'; g.textBaseline = 'middle';
    twill(g, String(num), W * 0.33, H - 30 * k, c.number, c.accent === c.body ? c.trim : c.accent, c.trim, 1.5 * k);
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 8;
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
