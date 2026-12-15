// Builds the game's human bodies from MakeHuman (CC0) data, rigged to the same 65-bone skeleton
// (names, hierarchy and rest orientations) the game's animation clips were made for.
//
//   git clone --filter=blob:none https://github.com/makehumancommunity/makehuman <dir>
//   node tools/humans/build-mh.mjs --mh <dir>/makehuman/data [--out assets/models]
//
// The rig reference (bone names, hierarchy, rest orientations) is tools/humans/reference_rig.glb, the
// Quaternius Universal Base Character the clips in anims_a/anims_b.glb target (CC0).
// Outputs: mh_<body>.glb (six bodies), mh_hair.glb (each style cut from each body), mh_crowd.glb.
//
// For each body type: macro targets -> MakeHuman joints -> pose the limbs into the game rig's
// rest pose (linear blend skinning with the MakeHuman weights merged onto the game bones) ->
// new bone lengths -> glb with a generated skin texture, eyes and ethnic face morph targets.
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { reorder, quantize, meshopt } from '@gltf-transform/functions';
import { loadObj, loadSkel, joint, macroTargets, morph } from './mh.mjs';

await MeshoptDecoder.ready; await MeshoptEncoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const outI = process.argv.indexOf('--out');
const OUT = outI > 0 ? process.argv[outI + 1] : 'assets/models';
fs.mkdirSync(OUT, { recursive: true });

// ------------------------------------------------------------------ math
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scl = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => scl(a, 1 / (len(a) || 1));
const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const qconj = (q) => [-q[0], -q[1], -q[2], q[3]];
const qrot = (q, v) => { const p = qmul(qmul(q, [v[0], v[1], v[2], 0]), qconj(q)); return [p[0], p[1], p[2]]; };
/** Shortest rotation taking unit a onto unit b. */
function qalign(a, b) {
  const d = dot(a, b);
  if (d > 0.999999) return [0, 0, 0, 1];
  if (d < -0.999999) { let ax = cross([1, 0, 0], a); if (len(ax) < 1e-6) ax = cross([0, 1, 0], a); ax = norm(ax); return [ax[0], ax[1], ax[2], 0]; }
  const c = cross(a, b), w = 1 + d, n = Math.hypot(c[0], c[1], c[2], w);
  return [c[0] / n, c[1] / n, c[2] / n, w / n];
}
/** Rigid transform {q, t}: x -> q x + t. */
const tApply = (T, x) => add(qrot(T.q, x), T.t);
const tCompose = (A, B) => ({ q: qmul(A.q, B.q), t: add(qrot(A.q, B.t), A.t) }); // A after B
const rotAbout = (q, p) => ({ q, t: sub(p, qrot(q, p)) });

// ------------------------------------------------------------------ the game rig
const GAME = new URL('./reference_rig.glb', import.meta.url).pathname;
const gameDoc = await io.read(GAME);
const gameSkin = gameDoc.getRoot().listSkins()[0];
const RIG = gameSkin.listJoints().map((n) => ({ name: n.getName(), node: n }));
const byNode = new Map(RIG.map((b, i) => [b.node, i]));
for (const b of RIG) {
  const p = b.node.listParents().find((x) => x.propertyType === 'Node');
  b.parent = p && byNode.has(p) ? byNode.get(p) : -1;
  b.R = b.node.getRotation(); b.T = b.node.getTranslation();
}
// World rest (game rig): rotations and heads.
for (const b of RIG) {
  if (b.parent < 0) { b.wq = b.R; b.wp = b.T; continue; }
  const P = RIG[b.parent];
  b.wq = qmul(P.wq, b.R); b.wp = add(P.wp, qrot(P.wq, b.T));
}
const idx = Object.fromEntries(RIG.map((b, i) => [b.name, i]));
const kids = RIG.map(() => []); RIG.forEach((b, i) => { if (b.parent >= 0) kids[b.parent].push(i); });

// ------------------------------------------------------------------ MakeHuman -> game mapping
const sideMap = (s) => (s === 'L' ? 'l' : 'r');
/** Game bone that receives a MakeHuman bone's skin weights. */
function weightTarget(mh) {
  let m;
  if (['root', 'spine05', 'spine04', 'pelvis.L', 'pelvis.R'].includes(mh)) return 'pelvis';
  if (mh === 'spine03') return 'spine_01';
  if (mh === 'spine02') return 'spine_02';
  if (mh === 'spine01' || mh.startsWith('breast')) return 'spine_03';
  if (mh.startsWith('neck')) return 'neck_01';
  if ((m = mh.match(/^clavicle\.(L|R)$/))) return 'clavicle_' + sideMap(m[1]);
  if ((m = mh.match(/^(shoulder01|upperarm0[12])\.(L|R)$/))) return 'upperarm_' + sideMap(m[2]);
  if ((m = mh.match(/^lowerarm0[12]\.(L|R)$/))) return 'lowerarm_' + sideMap(m[1]);
  if ((m = mh.match(/^(wrist|metacarpal\d)\.(L|R)$/))) return 'hand_' + sideMap(m[2]);
  if ((m = mh.match(/^finger(\d)-(\d)\.(L|R)$/))) return `${['thumb', 'index', 'middle', 'ring', 'pinky'][+m[1] - 1]}_0${m[2]}_${sideMap(m[3])}`;
  if ((m = mh.match(/^upperleg0[12]\.(L|R)$/))) return 'thigh_' + sideMap(m[1]);
  if ((m = mh.match(/^lowerleg0[12]\.(L|R)$/))) return 'calf_' + sideMap(m[1]);
  if ((m = mh.match(/^foot\.(L|R)$/))) return 'foot_' + sideMap(m[1]);
  if ((m = mh.match(/^toe.*\.(L|R)$/))) return 'ball_' + sideMap(m[1]);
  return 'Head'; // head, jaw, eyes, face muscles, tongue
}
/** Where each game bone's head sits, from MakeHuman joints (dm, morphed mesh). */
function gameHeads(sk, V) {
  const H = (b, end = 'head') => joint(sk, V, sk.bones[b][end]);
  const mid = (a, b) => scl(add(a, b), 0.5);
  const out = {};
  const hip = mid(H('upperleg01.L'), H('upperleg01.R'));
  out.root = [0, 0, 0];
  out.pelvis = [0, hip[1] - 0.2, hip[2]];
  out.spine_01 = H('spine03'); out.spine_02 = H('spine02'); out.spine_03 = H('spine01');
  out.neck_01 = H('neck01'); out.Head = H('head');
  for (const S of ['L', 'R']) {
    const s = sideMap(S);
    out['clavicle_' + s] = H('clavicle.' + S); out['upperarm_' + s] = H('upperarm01.' + S);
    out['lowerarm_' + s] = H('lowerarm01.' + S); out['hand_' + s] = H('wrist.' + S);
    ['thumb', 'index', 'middle', 'ring', 'pinky'].forEach((f, k) => {
      for (let j = 1; j <= 3; j++) out[`${f}_0${j}_${s}`] = H(`finger${k + 1}-${j}.${S}`);
      out[`${f}_04_leaf_${s}`] = H(`finger${k + 1}-3.${S}`, 'tail');
    });
    out['thigh_' + s] = H('upperleg01.' + S); out['calf_' + s] = H('lowerleg01.' + S); out['foot_' + s] = H('foot.' + S);
    let b = [0, 0, 0]; for (let t = 1; t <= 5; t++) b = add(b, H(`toe${t}-1.${S}`)); out['ball_' + s] = scl(b, 1 / 5);
    out['ball_leaf_' + s] = H(`toe3-3.${S}`, 'tail');
  }
  return out;
}
/** Bones rotated into the game rig's rest direction (limbs); the trunk keeps MakeHuman's shape. */
const ALIGN = { clavicle: 'upperarm', upperarm: 'lowerarm', lowerarm: 'hand', hand: 'middle_01', thigh: 'calf', calf: 'foot', foot: 'ball', ball: 'ball_leaf' };
const alignChild = (name) => { const m = name.match(/^(clavicle|upperarm|lowerarm|hand|thigh|calf|foot|ball)_(l|r)$/); return m ? `${ALIGN[m[1]]}_${m[2]}` : null; };

// ------------------------------------------------------------------ geometry
const OBJ = loadObj();
const { sk, weights } = loadSkel();
const bodyFaces = OBJ.groups['body'];
const eyeFaces = [...OBJ.groups['helper-l-eye'], ...OBJ.groups['helper-r-eye']];
// Landmarks on the base mesh (dm) for painting brows and lips.
const EYE = { x: 0.308, y: 7.284, z: 1.245 };

/** Per-MakeHuman-vertex merged game-bone weights (top 4, normalised). */
function mergedWeights(nv) {
  const acc = Array.from({ length: nv }, () => new Map());
  for (const [bone, list] of Object.entries(weights)) {
    const g = idx[weightTarget(bone)];
    for (const [v, w] of list) acc[v].set(g, (acc[v].get(g) ?? 0) + w);
  }
  return acc.map((m) => {
    const top = [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const s = top.reduce((a, [, w]) => a + w, 0) || 1;
    return top.length ? top.map(([j, w]) => [j, w / s]) : [[idx.Head, 1]];
  });
}
const WEIGHTS = mergedWeights(OBJ.V.length / 3);
// Eyes: rigid on the head.
for (const f of eyeFaces) for (const [v] of f) WEIGHTS[v] = [[idx.Head, 1]];

/** Albedo luminance per base vertex (0.30 = plain skin, matching the game's tinted shader). */
function skinLum(V) {
  const L = new Float32Array(V.length / 3).fill(0.3);
  for (let i = 0; i < L.length; i++) {
    const x = V[i * 3], y = V[i * 3 + 1], z = V[i * 3 + 2];
    if (z < 0.9 || y < 6.3 || y > 7.9) continue;
    const ax = Math.abs(x);
    // Brows: an arch over each eye.
    const u = (ax - 0.1) / 0.48; // 0 inner .. 1 outer
    if (u > 0 && u < 1) {
      const by = EYE.y + 0.235 + Math.sin(u * Math.PI) * 0.045 - u * 0.02;
      const th = 0.05 * (1 - u * 0.55);
      const d = Math.abs(y - by);
      if (d < th && z > 1.2) L[i] = Math.min(L[i], 0.1 + 0.2 * (d / th) ** 2);
    }
    // Lips.
    const ly = 6.705, lx = 0.2;
    if (ax < lx && Math.abs(y - ly) < 0.1 * (1 - (ax / lx) ** 2) + 0.012 && z > 1.42) L[i] = 0.235;
  }
  return L;
}
const LUM = skinLum(OBJ.V);

/** Eye vertex colours: white, iris, pupil, by angle from the eye's forward axis. */
function eyeColor(V, i) {
  const x = V[i * 3], y = V[i * 3 + 1], z = V[i * 3 + 2];
  const c = [Math.sign(x) * EYE.x, EYE.y, EYE.z];
  const d = norm(sub([x, y, z], c));
  const a = Math.acos(Math.min(1, d[2]));
  if (a < 0.3) return [0.02, 0.02, 0.02];
  if (a < 0.72) return [0.24, 0.15, 0.08];
  return [0.86, 0.84, 0.8];
}

/** Splits MakeHuman faces into a glTF vertex list (one vertex per position/uv pair). */
function unweld(faces) {
  const key = new Map(), vs = [], uv = [], tri = [];
  const vid = (v, t) => { const k = v * 65536 + t; let i = key.get(k); if (i === undefined) { i = vs.length; key.set(k, i); vs.push(v); uv.push(t); } return i; };
  for (const f of faces) {
    const ids = f.map(([v, t]) => vid(v, t));
    for (let k = 1; k + 1 < ids.length; k++) tri.push(ids[0], ids[k], ids[k + 1]);
  }
  return { vs, uv, tri };
}

// ------------------------------------------------------------------ one body
function buildBody(spec) {
  const pairs = macroTargets(spec);
  const Vdm = morph(OBJ.V, pairs);
  const heads = gameHeads(sk, Vdm);
  // dm -> m, feet on the floor.
  let minY = 1e9; for (const f of bodyFaces) for (const [v] of f) minY = Math.min(minY, Vdm[v * 3 + 1]);
  const toM = (p) => [p[0] * 0.1, (p[1] - minY) * 0.1, p[2] * 0.1];
  const nv = Vdm.length / 3;
  const P = new Array(nv); for (let i = 0; i < nv; i++) P[i] = toM([Vdm[i * 3], Vdm[i * 3 + 1], Vdm[i * 3 + 2]]);
  const Hm = Object.fromEntries(Object.entries(heads).map(([k, v]) => [k, k === 'root' ? [0, 0, 0] : toM(v)]));
  // FK pose into the game rig's rest directions.
  const T = new Array(RIG.length), posed = new Array(RIG.length);
  for (let i = 0; i < RIG.length; i++) {
    const b = RIG[i];
    const Tp = b.parent < 0 ? { q: [0, 0, 0, 1], t: [0, 0, 0] } : T[b.parent];
    const h = tApply(Tp, Hm[b.name]);
    posed[i] = h; T[i] = Tp;
    const c = alignChild(b.name);
    if (c) {
      const cur = norm(sub(tApply(Tp, Hm[c]), h));
      const want = norm(sub(RIG[idx[c]].wp, b.wp));
      T[i] = tCompose(rotAbout(qalign(cur, want), h), Tp);
    }
  }
  const skinPos = (i) => { let o = [0, 0, 0]; for (const [j, w] of WEIGHTS[i]) o = add(o, scl(tApply(T[j], P[i]), w)); return o; };
  const PP = P.map((_, i) => skinPos(i));
  // Normalise to the rig: hips at the game rig's hip height, centred over the pelvis.
  const pel = posed[idx.pelvis], k = RIG[idx.pelvis].wp[1] / pel[1];
  const off = [-pel[0] * k, 0, RIG[idx.pelvis].wp[2] - pel[2] * k];
  const fit = (p) => add(scl(p, k), off);
  const BP = PP.map(fit), BH = posed.map(fit);
  // Local translations under the game rig's rest rotations.
  const localT = RIG.map((b, i) => (b.parent < 0 ? b.T : qrot(qconj(RIG[b.parent].wq), sub(BH[i], BH[b.parent]))));
  // Ethnic face morphs (head and neck only), relative to this body.
  const morphs = [];
  for (const race of ['african', 'asian', 'caucasian']) {
    const eth = { african: 0, asian: 0, caucasian: 0, [race]: 1 };
    const Vr = morph(OBJ.V, macroTargets({ ...spec, ethnic: eth }));
    const d = new Float32Array(nv * 3);
    for (let i = 0; i < nv; i++) {
      const headW = WEIGHTS[i].reduce((a, [j, w]) => a + (j === idx.Head || j === idx.neck_01 ? w : 0), 0);
      if (headW < 0.02) continue;
      // Pose-free: the head is not re-aimed, so dm deltas map straight to metres (times k).
      for (let c = 0; c < 3; c++) d[i * 3 + c] = (Vr[i * 3 + c] - Vdm[i * 3 + c]) * 0.1 * k * headW;
    }
    morphs.push({ name: race, d });
  }
  return { BP, BH, localT, morphs, height: Math.max(...BP.map((p) => p[1])) };
}

// ------------------------------------------------------------------ textures
function skinTexture(size = 1024) {
  // Rasterise per-vertex luminance over the body UV layout.
  const png = new PNG({ width: size, height: size });
  const lum = new Float32Array(size * size).fill(-1);
  const { vs, uv, tri } = unweld(bodyFaces);
  const UV = (t) => [OBJ.VT[t * 2] * size, (1 - OBJ.VT[t * 2 + 1]) * size];
  for (let k = 0; k < tri.length; k += 3) {
    const a = UV(uv[tri[k]]), b = UV(uv[tri[k + 1]]), c = UV(uv[tri[k + 2]]);
    const la = LUM[vs[tri[k]]], lb = LUM[vs[tri[k + 1]]], lc = LUM[vs[tri[k + 2]]];
    const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])) - 1), x1 = Math.min(size - 1, Math.ceil(Math.max(a[0], b[0], c[0])) + 1);
    const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])) - 1), y1 = Math.min(size - 1, Math.ceil(Math.max(a[1], b[1], c[1])) + 1);
    const den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]); if (Math.abs(den) < 1e-9) continue;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x + 0.5, py = y + 0.5;
      const w0 = ((b[1] - c[1]) * (px - c[0]) + (c[0] - b[0]) * (py - c[1])) / den;
      const w1 = ((c[1] - a[1]) * (px - c[0]) + (a[0] - c[0]) * (py - c[1])) / den, w2 = 1 - w0 - w1;
      if (w0 < -0.02 || w1 < -0.02 || w2 < -0.02) continue;
      lum[y * size + x] = w0 * la + w1 * lb + w2 * lc;
    }
  }
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < size * size; i++) {
    const l = lum[i] < 0 ? 0.3 : lum[i];
    const n = 0;
    const v = Math.round(Math.max(0, Math.min(1, l + n)) * 255);
    png.data[i * 4] = v; png.data[i * 4 + 1] = v; png.data[i * 4 + 2] = v; png.data[i * 4 + 3] = 255;
  }
  return PNG.sync.write(png, { colorType: 0, inputColorType: 6 });
}
function hairTexture(size = 256) {
  const png = new PNG({ width: size, height: size });
  let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const col = new Float32Array(size).map(() => rnd());
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const strand = 0.6 * col[x] + 0.4 * col[(x + Math.floor(y / 9)) % size];
    const v = Math.round((0.2 + strand * 0.16 + (rnd() - 0.5) * 0.05) * 255);
    const i = (y * size + x) * 4; png.data[i] = v; png.data[i + 1] = v; png.data[i + 2] = v; png.data[i + 3] = 255;
  }
  return PNG.sync.write(png);
}
const SKIN_PNG = skinTexture(1024);
const SKIN_PNG_SMALL = skinTexture(256);
const HAIR_PNG = hairTexture();

// ------------------------------------------------------------------ glTF assembly
function normalsOf(pos, tri) {
  const n = new Float32Array(pos.length);
  for (let k = 0; k < tri.length; k += 3) {
    const a = tri[k] * 3, b = tri[k + 1] * 3, c = tri[k + 2] * 3;
    const e1 = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]], e2 = [pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]];
    const f = cross(e1, e2);
    for (const v of [a, b, c]) { n[v] += f[0]; n[v + 1] += f[1]; n[v + 2] += f[2]; }
  }
  return n;
}
/** Averages normals across UV seams (same MakeHuman vertex) so seams do not show. */
function smoothSeams(n, vs) {
  const acc = new Map();
  vs.forEach((v, i) => { const a = acc.get(v) ?? [0, 0, 0]; a[0] += n[i * 3]; a[1] += n[i * 3 + 1]; a[2] += n[i * 3 + 2]; acc.set(v, a); });
  vs.forEach((v, i) => { const a = norm(acc.get(v)); n[i * 3] = a[0]; n[i * 3 + 1] = a[1]; n[i * 3 + 2] = a[2]; });
  return n;
}

function addSkinned(doc, buf, name, mat, part, skin, parent) {
  const n = part.pos.length / 3;
  const prim = doc.createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(part.pos).setBuffer(buf))
    .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(part.nrm).setBuffer(buf))
    .setAttribute('JOINTS_0', doc.createAccessor().setType('VEC4').setArray(part.joints).setBuffer(buf))
    .setAttribute('WEIGHTS_0', doc.createAccessor().setType('VEC4').setArray(part.wts).setBuffer(buf))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(n > 65535 ? Uint32Array.from(part.tri) : Uint16Array.from(part.tri)).setBuffer(buf))
    .setMaterial(mat);
  if (part.uv) prim.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(part.uv).setBuffer(buf));
  if (part.col) prim.setAttribute('COLOR_0', doc.createAccessor().setType('VEC3').setArray(part.col).setBuffer(buf));
  for (const m of part.morphs ?? []) prim.addTarget(doc.createPrimitiveTarget(m.name).setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(m.d).setBuffer(buf)));
  const mesh = doc.createMesh(name).addPrimitive(prim);
  if (part.morphs?.length) mesh.setWeights(part.morphs.map(() => 0)).setExtras({ targetNames: part.morphs.map((m) => m.name) });
  const node = doc.createNode(name).setMesh(mesh).setSkin(skin);
  parent.addChild(node);
  return node;
}

/** Emits geometry arrays for faces using a body result (bind-pose positions). */
function partFromFaces(R, faces, { withUV = true, colorFn = null, morphs = false, simplify = 0 } = {}) {
  let { vs, uv, tri } = unweld(faces);
  if (simplify > 0) {
    // Simplify on welded positions so UV seams do not stop it.
    const posAll = new Float32Array(vs.length * 3); vs.forEach((v, i) => { posAll.set(R.BP[v], i * 3); });
    const [ni] = MeshoptSimplifier.simplify(Uint32Array.from(tri), posAll, 3, simplify, 0.02, []);
    tri = Array.from(ni);
    const used = [...new Set(tri)].sort((a, b) => a - b), remap = new Map(used.map((o, i) => [o, i]));
    vs = used.map((o) => vs[o]); uv = used.map((o) => uv[o]); tri = tri.map((o) => remap.get(o));
  }
  const n = vs.length;
  const pos = new Float32Array(n * 3), joints = new Uint16Array(n * 4), wts = new Float32Array(n * 4);
  vs.forEach((v, i) => {
    pos.set(R.BP[v], i * 3);
    WEIGHTS[v].forEach(([j, w], k) => { joints[i * 4 + k] = j; wts[i * 4 + k] = w; });
  });
  const part = { pos, tri, joints, wts, nrm: null };
  part.nrm = smoothSeams(normalsOf(pos, tri), vs);
  if (withUV) { part.uv = new Float32Array(n * 2); uv.forEach((t, i) => { part.uv[i * 2] = OBJ.VT[t * 2]; part.uv[i * 2 + 1] = 1 - OBJ.VT[t * 2 + 1]; }); }
  if (colorFn) { part.col = new Float32Array(n * 3); vs.forEach((v, i) => part.col.set(colorFn(OBJ.V, v), i * 3)); }
  if (morphs) part.morphs = R.morphs.map((m) => { const d = new Float32Array(n * 3); vs.forEach((v, i) => { d[i * 3] = m.d[v * 3]; d[i * 3 + 1] = m.d[v * 3 + 1]; d[i * 3 + 2] = m.d[v * 3 + 2]; }); return { name: m.name, d }; });
  part.vs = vs;
  return part;
}

function newDoc() {
  const doc = new Document(); const buf = doc.createBuffer();
  return { doc, buf };
}
/** Skeleton nodes (same names/rotations as the game rig) with this body's bone lengths. */
function addRig(doc, buf, R, sceneName) {
  const scene = doc.createScene(sceneName);
  const arm = doc.createNode('Armature'); scene.addChild(arm);
  const nodes = RIG.map((b, i) => doc.createNode(b.name).setRotation(b.R).setTranslation(R.localT[i]));
  RIG.forEach((b, i) => (b.parent < 0 ? arm : nodes[b.parent]).addChild(nodes[i]));
  // Inverse bind matrices from the rest world transforms.
  const ibm = new Float32Array(RIG.length * 16);
  RIG.forEach((b, i) => {
    const q = b.wq, p = R.BH[i];
    const x = q[0], y = q[1], z = q[2], w = q[3];
    const m = [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0, 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0, 2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, p[0], p[1], p[2], 1];
    // inverse of rigid [R|p] = [R^T | -R^T p], column-major
    const inv = [m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0, 0, 0, 0, 1];
    inv[12] = -(inv[0] * p[0] + inv[4] * p[1] + inv[8] * p[2]);
    inv[13] = -(inv[1] * p[0] + inv[5] * p[1] + inv[9] * p[2]);
    inv[14] = -(inv[2] * p[0] + inv[6] * p[1] + inv[10] * p[2]);
    ibm.set(inv, i * 16);
  });
  const skin = doc.createSkin('Armature').setSkeleton(nodes[0]).setInverseBindMatrices(doc.createAccessor().setType('MAT4').setArray(ibm).setBuffer(buf));
  nodes.forEach((n) => skin.addJoint(n));
  return { scene, arm, skin };
}

async function write(doc, file) {
  await doc.transform(reorder({ encoder: MeshoptEncoder }), quantize({ quantizeNormal: 10, quantizeWeight: 8 }), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  await io.write(path.join(OUT, file), doc);
  console.log('wrote', file, (fs.statSync(path.join(OUT, file)).size / 1024).toFixed(0), 'KB');
}

function skinMat(doc, name, small = false) {
  const tex = doc.createTexture(name + '_tex').setImage(small ? SKIN_PNG_SMALL : SKIN_PNG).setMimeType('image/png');
  return doc.createMaterial(name).setBaseColorTexture(tex).setRoughnessFactor(0.6).setMetallicFactor(0);
}

// ------------------------------------------------------------------ bodies
const ETH = { african: 1 / 3, asian: 1 / 3, caucasian: 1 / 3 };
export const BODIES = {
  male_lean: { gender: 1, age: 0.34, muscle: 0.62, weight: 0.32, height: 0.8, proportions: 0.8, ethnic: ETH },
  male_athletic: { gender: 1, age: 0.36, muscle: 0.74, weight: 0.46, height: 0.85, proportions: 0.8, ethnic: ETH },
  male_average: { gender: 1, age: 0.62, muscle: 0.5, weight: 0.56, height: 0.55, proportions: 0.55, ethnic: ETH },
  male_heavy: { gender: 1, age: 0.66, muscle: 0.45, weight: 0.82, height: 0.5, proportions: 0.45, ethnic: ETH },
  female_lean: { gender: 0, age: 0.34, muscle: 0.5, weight: 0.4, height: 0.55, proportions: 0.7, ethnic: ETH },
  female_average: { gender: 0, age: 0.6, muscle: 0.45, weight: 0.56, height: 0.45, proportions: 0.55, ethnic: ETH },
};

const results = {};
for (const [name, spec] of Object.entries(BODIES)) {
  const R = buildBody(spec); results[name] = R;
  const { doc, buf } = newDoc();
  const { arm, skin } = addRig(doc, buf, R, name);
  addSkinned(doc, buf, 'Body_' + name, skinMat(doc, 'MI_Skin'), partFromFaces(R, bodyFaces, { morphs: true }), skin, arm);
  const eyeMat = doc.createMaterial('MI_Eyes').setRoughnessFactor(0.15).setMetallicFactor(0);
  addSkinned(doc, buf, 'Eyes', eyeMat, partFromFaces(R, eyeFaces, { withUV: false, morphs: true, colorFn: (V, v) => eyeColor(V, v) }), skin, arm);
  doc.getRoot().listScenes()[0].setExtras({ height: R.height });
  await write(doc, `mh_${name}.glb`);
}

// Crowd: one low-poly male and female (same skeleton, simplified), in one file.
{
  const { doc, buf } = newDoc();
  for (const [scene, key] of [['Male', 'male_average'], ['Female', 'female_lean']]) {
    const R = results[key];
    const { arm, skin } = addRig(doc, buf, R, scene);
    addSkinned(doc, buf, 'Crowd_' + scene, skinMat(doc, 'MI_Skin_' + scene, true), partFromFaces(R, bodyFaces, { simplify: 3600 }), skin, arm);
  }
  await write(doc, 'mh_crowd.glb');
}

// Hair: shells grown from the scalp of each body (skinned to the head), one scene per style.
{
  const { doc, buf } = newDoc();
  const hairTex = doc.createTexture('T_Hair').setImage(HAIR_PNG).setMimeType('image/png');
  const hairMat = doc.createMaterial('MI_Hair_1').setBaseColorTexture(hairTex).setRoughnessFactor(0.85).setMetallicFactor(0);
  // Each style is a field over base-mesh coordinates (dm): positive inside the hair, 0 on the hairline.
  const { min, max, abs } = Math;
  const cap = (top, back, brow, browTop, low) => (x, y, z) => min(y - top + max(0, -z) * back, max(brow - z, y - browTop), y - low);
  const STYLES = {
    // name: [body it is cut from for the crowd, field, thickness m]
    Hair_Buzzed: ['male_lean', cap(7.62, 0.55, 1.0, 8.0, 6.9), 0.004],
    Hair_SimpleParted: ['male_lean', cap(7.6, 0.55, 1.05, 8.05, 6.9), 0.011],
    Hair_BuzzedFemale: ['female_lean', cap(7.62, 0.55, 1.0, 8.0, 6.9), 0.006],
    Hair_Long: ['female_lean', (x, y, z) => max(cap(7.55, 0.9, 1.0, 8.0, 6.4)(x, y, z), min(-0.2 - z, y - 6.1, 7.6 - y, 0.8 - abs(x))), 0.014],
    Hair_Buns: ['female_average', cap(7.6, 0.6, 1.0, 8.0, 6.8), 0.01],
    Hair_Beard: ['male_average', (x, y, z) => min(z - 1.0, y - 6.1, 6.85 - y, 0.7 - abs(x), max(abs(x) - 0.3, 6.55 - y, y - 6.8), max(6.62 - y, abs(x) - 0.42, 1.4 - z)), 0.0015],
  };
  // Every style is cut from every body ("Style@body"), so it fits that head and takes its face morphs;
  // the bare style name is the copy the crowd uses.
  const jobs = [];
  for (const [style, [key, test, thick]] of Object.entries(STYLES)) {
    jobs.push([style, key, test, thick]);
    for (const b of Object.keys(BODIES)) jobs.push([style + '@' + b, b, test, thick]);
  }
  for (const [name, key, test, thick] of jobs) {
    const style = name.split('@')[0];
    const R = results[key];
    const F = (v) => test(OBJ.V[v * 3], OBJ.V[v * 3 + 1], OBJ.V[v * 3 + 2]);
    const faces = bodyFaces.filter((f) => f.some(([v]) => F(v) > 0));
    const part = partFromFaces(R, faces, { morphs: true });
    // Vertices outside the field slide along their edges to the hairline (field = 0), so the edge
    // follows the style's outline rather than the mesh's polygons; they lie flat on the skin.
    const edge = new Set();
    {
      const nb = part.vs.map(() => []);
      for (let k = 0; k < part.tri.length; k += 3) for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) if (a !== b) nb[part.tri[k + a]].push(part.tri[k + b]);
      const f0 = part.vs.map(F);
      const P0 = Float32Array.from(part.pos), M0 = part.morphs.map((m) => Float32Array.from(m.d));
      part.vs.forEach((v, i) => {
        if (f0[i] > 0) return;
        const ins = [...new Set(nb[i])].filter((j) => f0[j] > 0);
        if (!ins.length) return;
        edge.add(v);
        const acc = [0, 0, 0], macc = M0.map(() => [0, 0, 0]);
        for (const j of ins) {
          const t = f0[i] / (f0[i] - f0[j]); // 0 at i, 1 at j: where the field crosses 0
          for (let c = 0; c < 3; c++) {
            acc[c] += P0[i * 3 + c] + (P0[j * 3 + c] - P0[i * 3 + c]) * t;
            M0.forEach((m, q) => { macc[q][c] += m[i * 3 + c] + (m[j * 3 + c] - m[i * 3 + c]) * t; });
          }
        }
        for (let c = 0; c < 3; c++) {
          part.pos[i * 3 + c] = acc[c] / ins.length;
          part.morphs.forEach((m, q) => { m.d[i * 3 + c] = macc[q][c] / ins.length; });
        }
      });
    }
    // Push the shell out along the normal; a long style also falls behind the neck.
    for (let i = 0; i < part.vs.length; i++) {
      const v = part.vs[i];
      const by = OBJ.V[v * 3 + 1];
      let t = thick;
      if (style === 'Hair_Long' && by < 7.6) t = thick + (7.6 - by) * 0.012;
      if (style === 'Hair_Buns' && by > 8.25 && OBJ.V[v * 3 + 2] < -0.2) t = thick + 0.03;
      if (edge.has(v)) t = Math.min(t, 0.0012);
      for (let c = 0; c < 3; c++) part.pos[i * 3 + c] += part.nrm[i * 3 + c] / (len([part.nrm[i * 3], part.nrm[i * 3 + 1], part.nrm[i * 3 + 2]]) || 1) * t;
      // Hair follows the head rigidly.
      part.joints.set([idx.Head, 0, 0, 0], i * 4); part.wts.set([1, 0, 0, 0], i * 4);
    }
    const { arm, skin } = addRig(doc, buf, R, name);
    addSkinned(doc, buf, name, hairMat, part, skin, arm);
  }
  await write(doc, 'mh_hair.glb');
}
