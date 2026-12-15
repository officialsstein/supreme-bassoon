// Procedural canvas textures: hardwood court with NFHS markings, original centre-court
// marks (no real school logos are used; see docs/data-verification.md), jerseys, banners,
// scoreboard faces. All drawn at load, so the game needs no external image assets.
import * as THREE from 'three';
import { mobileDevice } from '../save/saves';
import type { School } from '../data/db';
import { COURT } from '../match/court';
import { logoImage } from './logos';

/** Darkens/lightens a hex colour by f (-1..1). */
export function shade(hex: string, f: number): string {
  const c = new THREE.Color(hex);
  if (f < 0) c.multiplyScalar(1 + f); else c.lerp(new THREE.Color('#ffffff'), f);
  return `#${c.getHexString()}`;
}
/** Perceived luminance 0..1. */
export function luma(hex: string): number { const c = new THREE.Color(hex); return 0.299 * c.r + 0.587 * c.g + 0.114 * c.b; }
/** A colour that reads on top of `bg`. */
export const onColor = (bg: string, a: string, b = '#111111'): string => (Math.abs(luma(bg) - luma(a)) > 0.35 ? a : luma(bg) > 0.5 ? b : '#ffffff');

/** Short display abbreviation for scorebugs ("GW", "LT", "HF"). */
export function abbrev(s: School): string {
  const words = s.name.replace(/[.']/g, '').split(/[\s-]+/).filter(w => !['of', 'the', 'and', 'High', 'School', 'College'].includes(w));
  if (words.length === 1) return words[0].slice(0, 4).toUpperCase();
  return words.map(w => w[0]).join('').slice(0, 4).toUpperCase();
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  return [c, c.getContext('2d')!];
}
function tex(c: HTMLCanvasElement, aniso = 16): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso;
  return t;
}

/** Floor style per venue: wood tone and whether the lane is painted. */
export interface FloorStyle { wood: string; grain: number; lanePaint: boolean; borderPaint: boolean; logoText: string; baseline: string; sideline: string }

/**
 * Draws the hardwood: maple boards with grain, painted lane, NFHS lines, an original
 * centre-court mark built from the school's name and colours, baseline lettering.
 * Court + 6 ft apron on each side is mapped onto one texture.
 */
export function floorTexture(s: School, st: FloorStyle, quality: number): THREE.CanvasTexture {
  // Pixels per foot. 38 keeps the 106 ft floor under a 4096 px texture (the common GPU limit).
  const ppf = quality >= 2 ? 38 : quality === 1 ? (mobileDevice() ? 28 : 34) : 18;
  const L = (COURT.halfLen * 2 + 12), W = (COURT.halfWid * 2 + 12);
  const [c, g] = canvas(Math.round(L * ppf), Math.round(W * ppf));
  const X = (x: number): number => (x + L / 2) * ppf, Z = (z: number): number => (z + W / 2) * ppf;
  // Boards: 2.25" strips with staggered joints and per-board tone.
  const strip = 2.25 / 12 * ppf;
  let seed = 7;
  const rnd = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const base = new THREE.Color(st.wood);
  for (let y = 0; y < c.height; y += strip) {
    let x = -rnd() * 300;
    while (x < c.width) {
      const len = (6 + rnd() * 8) * ppf;
      const col = base.clone().offsetHSL(0, (rnd() - 0.5) * 0.06, (rnd() - 0.5) * 0.08 * st.grain);
      g.fillStyle = `#${col.getHexString()}`; g.fillRect(x, y, len, strip + 0.5);
      g.fillStyle = 'rgba(60,30,10,0.18)'; g.fillRect(x, y, 1, strip);
      x += len;
    }
    g.fillStyle = 'rgba(70,40,15,0.10)'; g.fillRect(0, y, c.width, 1);
  }
  // Grain streaks.
  g.globalAlpha = 0.05 * st.grain;
  for (let i = 0; i < c.width * c.height / 9000; i++) {
    g.strokeStyle = rnd() > 0.5 ? '#3b2410' : '#fff3d8';
    const x = rnd() * c.width, y = rnd() * c.height;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + rnd() * 60 + 20, y + (rnd() - 0.5) * 2); g.stroke();
  }
  g.globalAlpha = 1;
  const primary = s.colors.primary, secondary = s.colors.secondary;
  const line = onColor(st.wood, '#111111');
  // Out-of-bounds border paint.
  if (st.borderPaint) {
    g.fillStyle = primary;
    g.fillRect(0, 0, c.width, Z(-COURT.halfWid)); g.fillRect(0, Z(COURT.halfWid), c.width, c.height);
    g.fillRect(0, 0, X(-COURT.halfLen), c.height); g.fillRect(X(COURT.halfLen), 0, c.width, c.height);
  }
  const lw = 2 / 12 * ppf; // 2-inch lines
  g.lineWidth = lw; g.strokeStyle = line;
  // Lanes and arcs at both ends.
  for (const dir of [-1, 1]) {
    const end = dir * COURT.halfLen, ft = dir * (COURT.halfLen - 19);
    const x0 = Math.min(X(end), X(ft)), x1 = Math.max(X(end), X(ft));
    if (st.lanePaint) { g.fillStyle = primary; g.fillRect(x0, Z(-COURT.laneHalfW), x1 - x0, Z(COURT.laneHalfW) - Z(-COURT.laneHalfW)); }
    g.strokeRect(x0, Z(-COURT.laneHalfW), x1 - x0, Z(COURT.laneHalfW) - Z(-COURT.laneHalfW));
    // Free-throw circle.
    g.beginPath(); g.arc(X(ft), Z(0), 6 * ppf, dir > 0 ? Math.PI / 2 : -Math.PI / 2, dir > 0 ? Math.PI * 1.5 : Math.PI / 2); g.stroke();
    g.setLineDash([1.3 * ppf, 1.3 * ppf]);
    g.beginPath(); g.arc(X(ft), Z(0), 6 * ppf, dir > 0 ? -Math.PI / 2 : Math.PI / 2, dir > 0 ? Math.PI / 2 : Math.PI * 1.5); g.stroke();
    g.setLineDash([]);
    // Lane space marks.
    for (const u of [7, 8, 11, 14]) for (const side of [-1, 1]) {
      const xx = X(dir * (COURT.halfLen - u)); const zz = Z(side * COURT.laneHalfW);
      g.fillStyle = line; g.fillRect(xx - (u === 7 ? ppf * 0.5 : lw / 2), side > 0 ? zz : zz - 0.5 * ppf, u === 7 ? ppf : lw, 0.5 * ppf);
    }
    // Three-point line: 63" straight sections from the end line, then the 19'9" arc.
    const rimX = dir * COURT.rimX, R = 19.75;
    const zc = Math.min(R, COURT.halfWid - 0.25);
    const xCorner = dir * (COURT.halfLen - COURT.cornerLen);
    g.beginPath();
    g.moveTo(X(end), Z(-zc)); g.lineTo(X(xCorner), Z(-zc));
    const a0 = Math.asin(zc / R);
    const xa = rimX - dir * Math.sqrt(R * R - zc * zc);
    g.lineTo(X(xa), Z(-zc));
    if (dir > 0) g.arc(X(rimX), Z(0), R * ppf, Math.PI + a0, Math.PI - a0, true);
    else g.arc(X(rimX), Z(0), R * ppf, -a0, a0, false);
    g.lineTo(X(end), Z(zc));
    g.stroke();
    // Restricted / coaching box marks are not part of NFHS courts; none drawn.
    // Baseline lettering inside the apron.
    g.save();
    g.translate(X(end + dir * 3), Z(0)); g.rotate(dir > 0 ? -Math.PI / 2 : Math.PI / 2);
    g.font = `bold ${2.4 * ppf}px "Arial Black", Impact, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = st.borderPaint ? onColor(primary, secondary) : primary;
    g.fillText(st.baseline.toUpperCase(), 0, 0);
    g.restore();
  }
  // Boundary and division lines.
  g.strokeRect(X(-COURT.halfLen), Z(-COURT.halfWid), COURT.halfLen * 2 * ppf, COURT.halfWid * 2 * ppf);
  g.beginPath(); g.moveTo(X(0), Z(-COURT.halfWid)); g.lineTo(X(0), Z(COURT.halfWid)); g.stroke();
  // Centre circle: the school's logo from the local logo pack on bare wood, else the original mark.
  const logo = logoImage(s.id);
  if (logo) {
    g.save(); g.translate(X(0), Z(0)); g.rotate(-Math.PI / 2);
    const sz = (COURT.centerR * 2 + 3) * ppf;
    g.globalAlpha = 0.94; g.drawImage(logo, -sz / 2, -sz / 2, sz, sz); g.globalAlpha = 1;
    g.restore();
    g.lineWidth = lw; g.strokeStyle = line; g.beginPath(); g.arc(X(0), Z(0), COURT.centerR * ppf, 0, Math.PI * 2); g.stroke();
  } else {
  g.fillStyle = shade(primary, 0); g.beginPath(); g.arc(X(0), Z(0), COURT.centerR * ppf, 0, Math.PI * 2); g.fill();
  g.strokeStyle = secondary === '#FFFFFF' ? '#ffffff' : secondary; g.lineWidth = 0.35 * ppf;
  g.beginPath(); g.arc(X(0), Z(0), (COURT.centerR - 0.4) * ppf, 0, Math.PI * 2); g.stroke();
  g.lineWidth = lw; g.strokeStyle = line; g.beginPath(); g.arc(X(0), Z(0), COURT.centerR * ppf, 0, Math.PI * 2); g.stroke();
  g.save(); g.translate(X(0), Z(0)); g.rotate(-Math.PI / 2);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = onColor(primary, secondary === '#FFFFFF' ? '#ffffff' : secondary);
  const initials = abbrev(s);
  g.font = `900 ${(initials.length > 2 ? 3.6 : 5) * ppf}px "Arial Black", Impact, sans-serif`;
  g.fillText(initials, 0, -0.2 * ppf);
  g.font = `bold ${0.9 * ppf}px Arial, sans-serif`;
  g.fillText(st.logoText.toUpperCase(), 0, 3.1 * ppf);
  g.restore();
  }
  // Sideline lettering (city).
  g.save(); g.font = `bold ${1.6 * ppf}px Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = st.borderPaint ? onColor(primary, '#ffffff') : primary;
  g.fillText(st.sideline.toUpperCase(), X(-20), Z(COURT.halfWid + 3)); g.fillText(st.sideline.toUpperCase(), X(20), Z(COURT.halfWid + 3));
  g.restore();
  // Finish: gloss variation.
  const grad = g.createRadialGradient(c.width / 2, c.height / 2, 0, c.width / 2, c.height / 2, c.width / 1.6);
  grad.addColorStop(0, 'rgba(255,255,255,0.05)'); grad.addColorStop(1, 'rgba(0,0,0,0.12)');
  g.fillStyle = grad; g.fillRect(0, 0, c.width, c.height);
  return tex(c, 16);
}

/** Jersey front/back texture with number and school word. */
export function jerseyTexture(s: School, colors: { body: string; trim: string; number: string; accent: string }, num: number, name: string, template: string): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256);
  g.fillStyle = colors.body; g.fillRect(0, 0, 256, 256);
  // Mesh fabric texture.
  g.globalAlpha = 0.07; g.fillStyle = luma(colors.body) > 0.5 ? '#000' : '#fff';
  for (let y = 0; y < 256; y += 3) for (let x = (y / 3) % 2 ? 0 : 1.5; x < 256; x += 3) g.fillRect(x, y, 1, 1);
  g.globalAlpha = 1;
  g.fillStyle = colors.trim;
  if (template === 'side-panel') { g.fillRect(0, 0, 18, 256); g.fillRect(238, 0, 18, 256); }
  if (template === 'double-stripe') { g.fillRect(0, 236, 256, 6); g.fillRect(0, 246, 256, 4); }
  if (template === 'gradient-hem') { const gr = g.createLinearGradient(0, 180, 0, 256); gr.addColorStop(0, colors.body); gr.addColorStop(1, colors.trim); g.fillStyle = gr; g.fillRect(0, 180, 256, 76); }
  if (template === 'throwback-block') { g.fillRect(0, 0, 256, 10); }
  // Neck and arm trim.
  g.fillStyle = colors.trim; g.fillRect(96, 0, 64, 7);
  // Front (left half of texture u 0..0.5) and back (0.5..1).
  for (const [ox, back] of [[0, false], [128, true]] as const) {
    g.save(); g.translate(ox + 64, 0);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    if (!back) {
      g.font = 'bold 20px "Arial Black", Impact, sans-serif'; g.fillStyle = colors.number;
      const word = s.mascot.length <= 9 ? s.mascot.toUpperCase() : s.name.split(' ')[0].toUpperCase();
      g.fillText(word.slice(0, 11), 0, 58);
    } else {
      g.font = 'bold 15px Arial, sans-serif'; g.fillStyle = colors.number;
      g.fillText(name.toUpperCase().slice(0, 12), 0, 40);
    }
    g.font = `900 ${back ? 92 : 68}px "Arial Black", Impact, sans-serif`;
    g.lineWidth = 6; g.strokeStyle = colors.accent === colors.body ? colors.trim : colors.accent;
    g.strokeText(String(num), 0, back ? 120 : 125);
    g.fillStyle = colors.number; g.fillText(String(num), 0, back ? 120 : 125);
    g.restore();
  }
  return tex(c, 4);
}

/** A hanging championship or conference banner. */
export function bannerTexture(lines: string[], bg: string, fg: string): THREE.CanvasTexture {
  const [c, g] = canvas(128, 192);
  g.fillStyle = bg; g.fillRect(0, 0, 128, 192);
  g.fillStyle = fg; g.fillRect(0, 0, 128, 6); g.fillRect(0, 186, 128, 6);
  g.beginPath(); g.moveTo(0, 192); g.lineTo(64, 172); g.lineTo(128, 192); g.fill();
  g.textAlign = 'center'; g.fillStyle = fg;
  lines.forEach((l, i) => { g.font = `bold ${i === 0 ? 22 : 13}px Arial, sans-serif`; g.fillText(l.slice(0, 16), 64, 40 + i * 26); });
  return tex(c, 2);
}

/** Simple text sign texture (wall lettering, scoreboard sponsor panel). */
export function signTexture(text: string, bg: string, fg: string, w = 512, h = 96): THREE.CanvasTexture {
  const [c, g] = canvas(w, h);
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `900 ${h * 0.55}px "Arial Black", Impact, sans-serif`;
  g.fillText(text.toUpperCase(), w / 2, h / 2 + 2, w * 0.94);
  return tex(c, 4);
}

/** A live-updating scoreboard face. */
export class ScoreboardFace {
  readonly texture: THREE.CanvasTexture;
  private g: CanvasRenderingContext2D;
  private last = '';
  constructor(private home: School, private away: School) {
    const [c, g] = canvas(512, 256); this.g = g; this.texture = tex(c, 4);
  }
  /** Redraws when something changed. */
  update(hs: number, as: number, clock: number, period: number, shot: number | null, hf: number, af: number): void {
    const key = `${hs}|${as}|${Math.ceil(clock * 10)}|${period}|${shot}|${hf}|${af}`;
    if (key === this.last) return; this.last = key;
    const g = this.g;
    g.fillStyle = '#0b0b0d'; g.fillRect(0, 0, 512, 256);
    g.strokeStyle = '#333'; g.lineWidth = 4; g.strokeRect(4, 4, 504, 248);
    const led = (t: string, x: number, y: number, size: number, col: string): void => {
      g.font = `bold ${size}px "Courier New", monospace`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = col; g.shadowColor = col; g.shadowBlur = 8; g.fillText(t, x, y); g.shadowBlur = 0;
    };
    g.font = 'bold 22px Arial'; g.fillStyle = '#eee'; g.textAlign = 'center';
    g.fillText('HOME', 90, 30); g.fillText('GUEST', 422, 30);
    led(String(hs).padStart(2, ' '), 90, 92, 78, '#ff3b2f'); led(String(as).padStart(2, ' '), 422, 92, 78, '#ff3b2f');
    const m = Math.floor(clock / 60), sec = clock - m * 60;
    led(clock >= 60 ? `${m}:${String(Math.floor(sec)).padStart(2, '0')}` : sec.toFixed(1), 256, 70, 70, '#ffcc33');
    g.font = 'bold 16px Arial'; g.fillStyle = '#eee'; g.fillText('PERIOD', 256, 140);
    led(String(period), 256, 175, 46, '#ff3b2f');
    g.font = 'bold 15px Arial'; g.fillStyle = '#eee'; g.fillText('FOULS', 90, 170); g.fillText('FOULS', 422, 170);
    led(String(hf), 90, 205, 40, '#ffcc33'); led(String(af), 422, 205, 40, '#ffcc33');
    if (shot !== null) { g.font = 'bold 13px Arial'; g.fillStyle = '#eee'; g.fillText('SHOT', 256, 215); led(String(Math.ceil(shot)), 256, 238, 26, '#ffcc33'); }
    g.font = 'bold 14px Arial'; g.fillStyle = '#bbb';
    g.fillText(this.home.name.toUpperCase().slice(0, 18), 90, 245); g.fillText(this.away.name.toUpperCase().slice(0, 18), 422, 245);
    this.texture.needsUpdate = true;
  }
}

/** Shot clock face (two digits). */
export class ShotClockFace {
  readonly texture: THREE.CanvasTexture;
  private g: CanvasRenderingContext2D; private last = -1;
  constructor() { const [c, g] = canvas(128, 64); this.g = g; this.texture = tex(c, 2); }
  /** Redraws the digits (null = dark). */
  update(v: number | null): void {
    const k = v === null ? -2 : Math.ceil(v);
    if (k === this.last) return; this.last = k;
    const g = this.g; g.fillStyle = '#080808'; g.fillRect(0, 0, 128, 64);
    if (v !== null) { g.font = 'bold 54px "Courier New", monospace'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#ff3b2f'; g.fillText(String(k), 64, 34); }
    this.texture.needsUpdate = true;
  }
}
