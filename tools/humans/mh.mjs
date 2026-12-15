// Shared MakeHuman helpers: base mesh, macro targets, skeleton joints, weights.
// Source data: makehumancommunity/makehuman (assets CC0, see LICENSE.ASSETS.md there).
import fs from 'node:fs';
import path from 'node:path';

/**
 * The `makehuman/data` folder of a makehumancommunity/makehuman checkout (base mesh, targets, rig).
 * Set with MH_DATA or `--mh <dir>`.
 */
const argi = process.argv.indexOf('--mh');
export const MH = argi > 0 ? process.argv[argi + 1] : process.env.MH_DATA;
if (!MH || !fs.existsSync(path.join(MH, '3dobjs/base.obj'))) {
  console.error('MakeHuman data not found: pass --mh <makehuman checkout>/makehuman/data (or set MH_DATA)');
  process.exit(1);
}

/** Parses base.obj: all vertices, plus faces per group (with uv indices). */
export function loadObj() {
  const V = [], VT = [], groups = {};
  let g = 'none';
  for (const line of fs.readFileSync(path.join(MH, '3dobjs/base.obj'), 'utf8').split('\n')) {
    if (line.startsWith('v ')) { const p = line.split(/\s+/); V.push(+p[1], +p[2], +p[3]); }
    else if (line.startsWith('vt ')) { const p = line.split(/\s+/); VT.push(+p[1], +p[2]); }
    else if (line.startsWith('g ')) g = line.slice(2).trim();
    else if (line.startsWith('f ')) {
      const f = line.slice(2).trim().split(/\s+/).map(t => { const [v, vt] = t.split('/'); return [+v - 1, vt ? +vt - 1 : -1]; });
      (groups[g] ??= []).push(f);
    }
  }
  return { V: Float64Array.from(V), VT: Float64Array.from(VT), groups };
}

const tcache = new Map();
/** Reads a target file: Int32 indices + Float64 offsets. */
export function target(rel) {
  if (tcache.has(rel)) return tcache.get(rel);
  const idx = [], off = [];
  for (const line of fs.readFileSync(path.join(MH, 'targets', rel), 'utf8').split('\n')) {
    if (!line || line[0] === '#') continue;
    const p = line.trim().split(/\s+/); if (p.length < 4) continue;
    idx.push(+p[0]); off.push(+p[1], +p[2], +p[3]);
  }
  const t = { idx, off }; tcache.set(rel, t); return t;
}

/** Piecewise-linear weights over three named levels for a 0..1 value (0.5 = middle). */
function tri(v, names) {
  if (v <= 0.5) return [[names[0], 1 - v * 2], [names[1], v * 2]];
  return [[names[1], 1 - (v - 0.5) * 2], [names[2], (v - 0.5) * 2]];
}

/**
 * MakeHuman macro modifiers (macrodetails): gender 0 female..1 male, age 0..1 (0.1875 = 11 y,
 * 0.5 = 25 y), muscle, weight, height, proportions 0..1, and ethnic fractions summing to 1.
 * Returns [targetPath, weight] pairs, following the scheme in apps/humanmodifier.py.
 */
export function macroTargets(m) {
  const G = [['female', 1 - m.gender], ['male', m.gender]];
  const ageW = [];
  if (m.age < 0.1875) ageW.push(['baby', 1 - m.age / 0.1875], ['child', m.age / 0.1875]);
  else if (m.age < 0.5) ageW.push(['child', 1 - (m.age - 0.1875) / 0.3125], ['young', (m.age - 0.1875) / 0.3125]);
  else ageW.push(['young', 1 - (m.age - 0.5) / 0.5], ['old', (m.age - 0.5) / 0.5]);
  const M = tri(m.muscle, ['minmuscle', 'averagemuscle', 'maxmuscle']);
  const W = tri(m.weight, ['minweight', 'averageweight', 'maxweight']);
  const out = [];
  for (const [g, gw] of G) for (const [a, aw] of ageW) {
    if (gw * aw <= 0) continue;
    for (const [race, rw] of Object.entries(m.ethnic)) if (rw > 0) out.push([`macrodetails/${race}-${g}-${a}.target`, gw * aw * rw]);
    for (const [mu, mw] of M) for (const [we, ww] of W) {
      const w = gw * aw * mw * ww; if (w <= 0) continue;
      out.push([`macrodetails/universal-${g}-${a}-${mu}-${we}.target`, w]);
      if (m.height !== 0.5) out.push([`macrodetails/height/${g}-${a}-${mu}-${we}-${m.height > 0.5 ? 'max' : 'min'}height.target`, w * Math.abs(m.height - 0.5) * 2]);
      if (m.proportions !== 0.5) out.push([`macrodetails/proportions/${g}-${a}-${mu}-${we}-${m.proportions > 0.5 ? 'ideal' : 'uncommon'}proportions.target`, w * Math.abs(m.proportions - 0.5) * 2]);
    }
  }
  return out.filter(([p, w]) => w > 1e-4 && fs.existsSync(path.join(MH, 'targets', p)));
}

/** Base vertices with weighted targets applied. */
export function morph(V, pairs) {
  const out = Float64Array.from(V);
  for (const [rel, w] of pairs) {
    const t = target(rel);
    for (let k = 0; k < t.idx.length; k++) { const i = t.idx[k] * 3; out[i] += t.off[k * 3] * w; out[i + 1] += t.off[k * 3 + 1] * w; out[i + 2] += t.off[k * 3 + 2] * w; }
  }
  return out;
}

export function loadSkel() {
  const sk = JSON.parse(fs.readFileSync(path.join(MH, 'rigs/default.mhskel'), 'utf8'));
  const wt = JSON.parse(fs.readFileSync(path.join(MH, 'rigs/default_weights.mhw'), 'utf8'));
  return { sk, weights: wt.weights };
}

/** Joint position = mean of its reference vertices. */
export function joint(sk, V, name) {
  const idx = sk.joints[name]; let x = 0, y = 0, z = 0;
  for (const i of idx) { x += V[i * 3]; y += V[i * 3 + 1]; z += V[i * 3 + 2]; }
  return [x / idx.length, y / idx.length, z / idx.length];
}
