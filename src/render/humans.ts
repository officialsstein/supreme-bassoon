// Skinned human characters from CC0 assets (Quaternius Universal Base Characters and Universal
// Animation Library; see assets/provenance.yaml). Players, officials, coaches and managers all use
// these. On top of the library's clips (locomotion in eight directions, defensive crouch slides,
// jumps, contact, sitting, celebrations) an arm IK layer reaches for the real ball, rim and pass
// target every frame, so dribbles, shots, blocks, steals and passes follow the simulation instead
// of a canned animation.
//
// Clothing is cut from the body mesh itself (triangles in a region, pushed out along the normal),
// so it is skinned to the same skeleton and moves with the body without a separate rig.
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import type { MP } from '../match/types';

/** Metres to feet: the models are in metres, the court in feet. */
export const M2FT = 3.28084;
export type Gender = 'male' | 'female';

const URLS = {
  male: new URL('../../assets/models/human_male.glb', import.meta.url).href,
  female: new URL('../../assets/models/human_female.glb', import.meta.url).href,
  hair: new URL('../../assets/models/human_hair.glb', import.meta.url).href,
  crowd: new URL('../../assets/models/human_crowd.glb', import.meta.url).href,
  animsA: new URL('../../assets/models/anims_a.glb', import.meta.url).href,
  animsB: new URL('../../assets/models/anims_b.glb', import.meta.url).href,
};

/** Rest-pose data for one body: where each vertex sits in metres, used to cut garments. */
interface BodyRest { mesh: THREE.SkinnedMesh; geo: THREE.BufferGeometry; pos: Float32Array; ratio: number; height: number }

/**
 * Body types baked from the base mesh. The source character is a comic-book superhero; real
 * high-school players are long and lean, so each type pulls every vertex toward its bone's axis
 * (limbs) or the body's centre line (torso) by these factors, blended by the skin weights.
 * 1 = unchanged. Hands, feet and heads are never changed.
 */
export const BODY_TYPES = {
  /** Guards and wings: long, narrow, little upper-body bulk. */
  lean: { shoulder: 0.82, upperarm: 0.7, lowerarm: 0.78, clavicle: 0.82, thigh: 0.8, calf: 0.84, neck: 0.8, torsoX: 0.82, torsoZ: 0.8, pelvis: 0.88 },
  /** Forwards and centres: still a teenager's frame, a little more filled out. */
  athletic: { shoulder: 0.88, upperarm: 0.8, lowerarm: 0.85, clavicle: 0.88, thigh: 0.86, calf: 0.9, neck: 0.86, torsoX: 0.88, torsoZ: 0.9, pelvis: 0.92 },
  /** Adults in street clothes: officials, coaches, staff. */
  average: { shoulder: 0.94, upperarm: 0.82, lowerarm: 0.88, clavicle: 0.9, thigh: 0.92, calf: 0.94, neck: 0.88, torsoX: 0.93, torsoZ: 1.0, pelvis: 0.98 },
} as const;
export type BodyType = keyof typeof BODY_TYPES;

/** Everything loaded once and shared by every character. */
export interface HumanLib {
  body: Record<Gender, GLTF>;
  rest: Record<Gender, BodyRest>;
  hair: Map<string, THREE.SkinnedMesh>;
  crowd: GLTF;
  clips: Map<string, THREE.AnimationClip>;
  garments: Map<string, THREE.BufferGeometry>;
  variants: Map<string, BodyRest>;
}

let lib: HumanLib | null = null;
let loading: Promise<HumanLib | null> | null = null;

/** The loaded library, or null while loading or when loading failed (callers fall back to primitive rigs). */
export function humans(): HumanLib | null { return lib; }

/** Loads models and clips once. Resolves null (and logs) on failure instead of throwing. */
export function loadHumans(): Promise<HumanLib | null> {
  if (loading) return loading;
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
  const get = (u: string): Promise<GLTF> => loader.loadAsync(u);
  loading = Promise.all([get(URLS.male), get(URLS.female), get(URLS.hair), get(URLS.crowd), get(URLS.animsA), get(URLS.animsB)])
    .then(([male, female, hair, crowd, a, b]) => {
      const clips = new Map<string, THREE.AnimationClip>();
      for (const c of [...a.animations, ...b.animations]) clips.set(c.name, c);
      const hairs = new Map<string, THREE.SkinnedMesh>();
      hair.scenes.forEach((sc) => sc.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) hairs.set(sc.name, o as THREE.SkinnedMesh); }));
      lib = { body: { male, female }, rest: { male: restOf(male), female: restOf(female) }, hair: hairs, crowd, clips, garments: new Map(), variants: new Map() };
      return lib;
    })
    .catch((e: unknown) => { console.warn('human models unavailable, using primitive figures', e); return null; });
  return loading;
}

/** The body's main skinned mesh (the one with the most vertices). */
export function mainMesh(root: THREE.Object3D): THREE.SkinnedMesh {
  let best: THREE.SkinnedMesh | null = null;
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (m.isSkinnedMesh && (!best || m.geometry.attributes.position.count > best.geometry.attributes.position.count)) best = m;
  });
  if (!best) throw new Error('no skinned mesh');
  return best;
}

function restOf(g: GLTF): BodyRest {
  const mesh = mainMesh(g.scene);
  // The file's T-pose node transforms, not skeleton.pose(): meshopt quantisation folds the vertex
  // dequantisation into the inverse bind matrices, so only the real bones give metres.
  g.scene.updateMatrixWorld(true);
  const n = mesh.geometry.attributes.position.count, pos = new Float32Array(n * 3), v = new THREE.Vector3();
  let top = -1e9, ti = 0, bot = 1e9, bi = 0;
  for (let i = 0; i < n; i++) {
    mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
    pos[i * 3] = v.x; pos[i * 3 + 1] = v.y; pos[i * 3 + 2] = v.z;
    if (v.y > top) { top = v.y; ti = i; } if (v.y < bot) { bot = v.y; bi = i; }
  }
  const raw = mesh.geometry.attributes.position as THREE.BufferAttribute;
  const ra = new THREE.Vector3().fromBufferAttribute(raw, ti), rb = new THREE.Vector3().fromBufferAttribute(raw, bi);
  const ratio = (top - bot) / Math.max(1e-6, ra.distanceTo(rb));
  return { mesh, geo: mesh.geometry, pos, ratio, height: top - bot };
}

const LIMB_CHILD: Record<string, string> = {
  thigh_l: 'calf_l', calf_l: 'foot_l', thigh_r: 'calf_r', calf_r: 'foot_r',
  upperarm_l: 'lowerarm_l', lowerarm_l: 'hand_l', upperarm_r: 'lowerarm_r', lowerarm_r: 'hand_r',
  clavicle_l: 'upperarm_l', clavicle_r: 'upperarm_r', neck_01: 'Head',
};

/**
 * One body type's geometry and rest positions (cached on the library). Returns the original body
 * unchanged if the mesh's raw-to-world mapping cannot be recovered exactly.
 */
export function bodyVariant(L: HumanLib, gender: Gender, type: BodyType): BodyRest {
  const key = gender + ':' + type;
  const hit = L.variants.get(key); if (hit) return hit;
  const R = L.rest[gender], mesh = R.mesh, src = mesh.geometry, P = R.pos;
  const raw = src.attributes.position as THREE.BufferAttribute, n = raw.count;
  // Raw (quantised) -> world is one affine map in the rest pose: recover it from four spread vertices.
  const pick = [0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    if (P[i * 3 + 1] > P[pick[0] * 3 + 1]) pick[0] = i;
    if (P[i * 3 + 1] < P[pick[1] * 3 + 1]) pick[1] = i;
    if (P[i * 3] > P[pick[2] * 3]) pick[2] = i;
    if (P[i * 3 + 2] > P[pick[3] * 3 + 2]) pick[3] = i;
  }
  const mr = new THREE.Matrix4(), mw = new THREE.Matrix4(), v = new THREE.Vector3();
  const cr: number[] = [], cw: number[] = [];
  for (const i of pick) { v.fromBufferAttribute(raw, i); cr.push(v.x, v.y, v.z, 1); cw.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2], 1); }
  mr.fromArray(cr); mw.fromArray(cw);
  if (Math.abs(mr.determinant()) < 1e-12) { L.variants.set(key, R); return R; }
  const A = mw.clone().multiply(mr.clone().invert()), Ainv = A.clone().invert();
  let err = 0;
  for (let i = 0; i < n; i += 37) { v.fromBufferAttribute(raw, i).applyMatrix4(A); err = Math.max(err, Math.abs(v.x - P[i * 3]) + Math.abs(v.y - P[i * 3 + 1]) + Math.abs(v.z - P[i * 3 + 2])); }
  if (err > 0.004) { console.warn('body variant: rest mapping not affine, keeping base body', err); L.variants.set(key, R); return R; }
  // Bone axes in the rest pose (world metres).
  const bones = mesh.skeleton.bones, F = BODY_TYPES[type] as Record<string, number>;
  const bpos = bones.map((b) => b.getWorldPosition(new THREE.Vector3()));
  const byName = new Map(bones.map((b, i) => [b.name, i]));
  const factor = (name: string): number => {
    const base = name.replace(/_[lr]$/, '').replace(/_\d+$/, '');
    if (base === 'neck') return F.neck;
    return F[base] ?? 1;
  };
  const si = src.attributes.skinIndex as THREE.BufferAttribute, sw = src.attributes.skinWeight as THREE.BufferAttribute;
  const out = new Float32Array(n * 3), wpos = new Float32Array(n * 3);
  const a = new THREE.Vector3(), d = new THREE.Vector3(), q = new THREE.Vector3(), disp = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    disp.set(0, 0, 0);
    for (let c = 0; c < 4; c++) {
      const w = sw.getComponent(i, c); if (w <= 0) continue;
      const bi = si.getComponent(i, c), name = bones[bi]?.name ?? '';
      if (/^(pelvis|spine_0\d)$/.test(name)) {
        const fx = name === 'pelvis' ? F.pelvis : F.torsoX, fz = name === 'pelvis' ? F.pelvis : F.torsoZ;
        disp.x += w * x * (fx - 1); disp.z += w * (z - bpos[bi].z) * (fz - 1);
        continue;
      }
      const ch = LIMB_CHILD[name]; if (!ch) continue;
      const f = factor(name); if (f === 1) continue;
      const ci = byName.get(ch); if (ci === undefined) continue;
      a.copy(bpos[bi]); d.subVectors(bpos[ci], a); const len2 = d.lengthSq(); if (len2 < 1e-8) continue;
      const t = THREE.MathUtils.clamp(((x - a.x) * d.x + (y - a.y) * d.y + (z - a.z) * d.z) / len2, -0.25, 1.25);
      q.copy(a).addScaledVector(d, t);
      disp.x += w * (x - q.x) * (f - 1); disp.y += w * (y - q.y) * (f - 1); disp.z += w * (z - q.z) * (f - 1);
    }
    const X = x + disp.x, Y = y + disp.y, Z = z + disp.z;
    wpos[i * 3] = X; wpos[i * 3 + 1] = Y; wpos[i * 3 + 2] = Z;
    v.set(X, Y, Z).applyMatrix4(Ainv); out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z;
  }
  const geo = src.clone();
  geo.setAttribute('position', new THREE.BufferAttribute(out, 3));
  geo.computeBoundingSphere();
  const res: BodyRest = { mesh, geo, pos: wpos, ratio: R.ratio, height: R.height };
  L.variants.set(key, res);
  return res;
}

// ---------------------------------------------------------------------------------------- garments

/** A region of the body (metres, rest pose, y up, figure facing +z) and how far cloth stands off it. */
export interface GarmentSpec {
  key: string;
  /**
   * Signed field, roughly metres: > 0 inside the garment. Triangles are clipped exactly along the
   * zero line, so necklines, armholes and hems are clean curves rather than a torn triangle edge.
   * `h` is the body height.
   */
  field(x: number, y: number, z: number, h: number): number;
  /** Stand-off from the skin in metres at this point. */
  inflate(x: number, y: number, z: number, h: number): number;
  /** Wrap UVs (u round the body from the right side seam, v up the garment between these heights). */
  vRange?: [number, number];
}

const ax = Math.abs, mn = Math.min, mx = Math.max;
const band = (y: number, lo: number, hi: number): number => mn(y - lo, hi - y);
/** Elliptical hole (neck opening): positive outside it. */
const hole = (x: number, y: number, cy: number, rx: number, ry: number): number => (Math.hypot(x / rx, (y - cy) / ry) - 1) * mn(rx, ry);
/** The garments the game dresses people in. Heights are fractions of body height. */
export const GARMENTS = {
  tank: {
    key: 'tank',
    field: (x, y, z, h) => mn(band(y, 0.555 * h, 0.835 * h), 0.26 - ax(x), 0.118 + (0.835 * h - y) * 0.6 - ax(x),
      z > 0 ? hole(x, y, 0.84 * h, 0.085, 0.055 * h) : hole(x, y, 0.84 * h, 0.08, 0.03 * h)),
    inflate: (_x, y, z, h) => 0.013 + (y < 0.65 * h ? 0.01 : 0) + mx(0, z) * 0.05, vRange: [0.555, 0.835],
  },
  tee: { key: 'tee', field: (x, y, _z, h) => mn(band(y, 0.545 * h, 0.845 * h), mx(0.26 - ax(x), mn(0.36 - ax(x), y - 0.7 * h)), hole(x, y, 0.85 * h, 0.08, 0.03 * h)), inflate: () => 0.014, vRange: [0.545, 0.845] },
  longsleeve: { key: 'longsleeve', field: (x, y, _z, h) => mn(band(y, 0.54 * h, 0.848 * h), mx(0.26 - ax(x), mn(0.69 - ax(x), y - 0.68 * h)), hole(x, y, 0.852 * h, 0.075, 0.025 * h)), inflate: () => 0.016, vRange: [0.54, 0.848] },
  shorts: { key: 'shorts', field: (x, y, _z, h) => mn(band(y, 0.262 * h, 0.6 * h), 0.3 - ax(x)), inflate: (_x, y, _z, h) => 0.016 + mn(0.026, mx(0, 0.5 * h - y) * 0.16), vRange: [0.262, 0.6] },
  pants: { key: 'pants', field: (x, y, _z, h) => mn(band(y, 0.045 * h, 0.6 * h), 0.3 - ax(x)), inflate: () => 0.012, vRange: [0.045, 0.6] },
  jeans: { key: 'jeans', field: (x, y, _z, h) => mn(band(y, 0.05 * h, 0.58 * h), 0.3 - ax(x)), inflate: () => 0.008, vRange: [0.05, 0.58] },
  socksLow: { key: 'socksLow', field: (_x, y, _z, h) => band(y, 0.03 * h, 0.085 * h), inflate: () => 0.006 },
  socksHigh: { key: 'socksHigh', field: (_x, y, _z, h) => band(y, 0.03 * h, 0.2 * h), inflate: () => 0.006 },
  shoes: { key: 'shoes', field: (_x, y, _z, h) => 0.052 * h - y, inflate: (_x, y) => 0.012 + (y < 0.02 ? 0.006 : 0) },
  sleeveL: { key: 'sleeveL', field: (x, y, _z, h) => mn(x - 0.24, 0.71 - x, y - 0.7 * h), inflate: () => 0.005 },
  sleeveR: { key: 'sleeveR', field: (x, y, _z, h) => mn(-x - 0.24, 0.71 + x, y - 0.7 * h), inflate: () => 0.005 },
  legSleeve: { key: 'legSleeve', field: (_x, y, _z, h) => band(y, 0.075 * h, 0.27 * h), inflate: () => 0.005 },
  kneePad: { key: 'kneePad', field: (_x, y, _z, h) => band(y, 0.255 * h, 0.31 * h), inflate: () => 0.01 },
  headband: { key: 'headband', field: (_x, y, _z, h) => band(y, 0.952 * h, 0.972 * h), inflate: () => 0.006 },
} satisfies Record<string, GarmentSpec>;
export type GarmentKey = keyof typeof GARMENTS;

/** One vertex while clipping: raw position, normal, rest position (metres), skin influences. */
interface CV { p: [number, number, number]; n: [number, number, number]; r: [number, number, number]; si: number[]; sw: number[] }

function lerpCV(a: CV, b: CV, t: number): CV {
  const L = (u: number, v: number): number => u + (v - u) * t;
  const w = new Map<number, number>();
  a.si.forEach((s, k) => w.set(s, (w.get(s) ?? 0) + a.sw[k] * (1 - t)));
  b.si.forEach((s, k) => w.set(s, (w.get(s) ?? 0) + b.sw[k] * t));
  const top = [...w.entries()].sort((p, q) => q[1] - p[1]).slice(0, 4);
  const sum = top.reduce((s, e) => s + e[1], 0) || 1;
  while (top.length < 4) top.push([0, 0]);
  return {
    p: [L(a.p[0], b.p[0]), L(a.p[1], b.p[1]), L(a.p[2], b.p[2])],
    n: [L(a.n[0], b.n[0]), L(a.n[1], b.n[1]), L(a.n[2], b.n[2])],
    r: [L(a.r[0], b.r[0]), L(a.r[1], b.r[1]), L(a.r[2], b.r[2])],
    si: top.map((e) => e[0]), sw: top.map((e) => e[1] / sum),
  };
}

/** Cuts (and caches) one garment's geometry from a body: triangles clipped to the garment's field. */
export function garmentGeometry(L: HumanLib, gender: Gender, spec: GarmentSpec, type: BodyType = 'average'): THREE.BufferGeometry {
  const key = gender + ':' + type + ':' + spec.key;
  const hit = L.garments.get(key); if (hit) return hit;
  const R = bodyVariant(L, gender, type), src = R.geo;
  const idx = src.index ? src.index.array : null;
  const nTri = (idx ? idx.length : src.attributes.position.count) / 3;
  const P = R.pos, h = R.height;
  const pos = src.attributes.position as THREE.BufferAttribute, nor = src.attributes.normal as THREE.BufferAttribute;
  const skI = src.attributes.skinIndex as THREE.BufferAttribute, skW = src.attributes.skinWeight as THREE.BufferAttribute;
  const fieldOf = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) fieldOf[i] = spec.field(P[i * 3], P[i * 3 + 1], P[i * 3 + 2], h);
  const mk = (i: number): CV => ({
    p: [pos.getX(i), pos.getY(i), pos.getZ(i)], n: [nor.getX(i), nor.getY(i), nor.getZ(i)], r: [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]],
    si: [0, 1, 2, 3].map((c) => skI.getComponent(i, c)), sw: [0, 1, 2, 3].map((c) => skW.getComponent(i, c)),
  });
  const tris: CV[][] = [];
  for (let t = 0; t < nTri; t++) {
    const vi = [0, 1, 2].map((k) => (idx ? idx[t * 3 + k] : t * 3 + k));
    const f = vi.map((i) => fieldOf[i]);
    if (f[0] <= 0 && f[1] <= 0 && f[2] <= 0) continue;
    const v = vi.map(mk);
    if (f[0] > 0 && f[1] > 0 && f[2] > 0) { tris.push(v); continue; }
    // Sutherland-Hodgman against field >= 0.
    const poly: CV[] = [];
    for (let k = 0; k < 3; k++) {
      const a = v[k], b = v[(k + 1) % 3], fa = f[k], fb = f[(k + 1) % 3];
      if (fa > 0) poly.push(a);
      if ((fa > 0) !== (fb > 0)) poly.push(lerpCV(a, b, fa / (fa - fb)));
    }
    for (let k = 1; k + 1 < poly.length; k++) tris.push([poly[0], poly[k], poly[k + 1]]);
  }
  const outPos = new Float32Array(tris.length * 9), outNor = new Float32Array(tris.length * 9), outUv = new Float32Array(tris.length * 6);
  const outSi = new Uint16Array(tris.length * 12), outSw = new Float32Array(tris.length * 12);
  const nv = new THREE.Vector3();
  const [v0, v1] = spec.vRange ?? [0, 1];
  tris.forEach((tri, ti) => {
    const us: number[] = [];
    tri.forEach((c, k) => {
      const o = ti * 3 + k, [x, y, z] = c.r;
      nv.set(c.n[0], c.n[1], c.n[2]).normalize();
      const off = spec.inflate(x, y, z, h) / R.ratio;
      outPos.set([c.p[0] + nv.x * off, c.p[1] + nv.y * off, c.p[2] + nv.z * off], o * 3); outNor.set([nv.x, nv.y, nv.z], o * 3);
      const a = Math.atan2(x, z) / (Math.PI * 2) + 0.25;
      us.push(a - Math.floor(a));
      outUv[o * 2 + 1] = (y / h - v0) / Math.max(1e-3, v1 - v0);
      for (let q = 0; q < 4; q++) { outSi[o * 4 + q] = c.si[q]; outSw[o * 4 + q] = c.sw[q]; }
    });
    // Triangles straddling the seam: lift the small u values over 1 (the texture repeats).
    const wrap = Math.max(...us) - Math.min(...us) > 0.5;
    for (let k = 0; k < 3; k++) outUv[(ti * 3 + k) * 2] = wrap && us[k] < 0.5 ? us[k] + 1 : us[k];
  });
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(outNor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(outUv, 2));
  out.setAttribute('skinIndex', new THREE.BufferAttribute(outSi, 4));
  out.setAttribute('skinWeight', new THREE.BufferAttribute(outSw, 4));
  L.garments.set(key, out);
  return out;
}

// ---------------------------------------------------------------------------------------- materials

/** Skin palette (sRGB), lightest to darkest. Chosen per generated person; never from any real person. */
export const SKIN_TONES = ['#e9c3a6', '#ddb08e', '#d39e78', '#b98058', '#986142', '#7a4a30', '#5a3522', '#3f2418'];
/** Hair colours. */
export const HAIR_TONES = ['#16110e', '#3a2616', '#6b4a2b', '#a47a48', '#d6b77c', '#8a8a8a'];

const matCache = new Map<string, THREE.Material>();

/**
 * A material that keeps the texture's shading and detail but takes its colour from `tint`:
 * the texture's luminance scales the tint. Used for skin, hair and brows.
 */
export function tintedMaterial(map: THREE.Texture | null, tint: string, rough = 0.7, avg = 0.3): THREE.Material {
  const key = `${map?.uuid ?? 'none'}|${tint}|${rough}`;
  const hit = matCache.get(key); if (hit) return hit;
  const m = new THREE.MeshStandardMaterial({ map, color: tint, roughness: rough, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `
#ifdef USE_MAP
  vec4 tx = texture2D( map, vMapUv );
  float lum = dot( tx.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
  diffuseColor.rgb *= clamp( lum / ${avg.toFixed(3)}, 0.35, 1.7 );
#endif`);
  };
  m.customProgramCacheKey = () => 'tinted' + avg.toFixed(3);
  matCache.set(key, m);
  return m;
}

/** Cloth: a colour or a wrap texture. */
export function clothMaterial(c: string | THREE.Texture, rough = 0.85, normal?: THREE.Texture): THREE.Material {
  const key = (typeof c === 'string' ? 'c' + c + rough : 't' + c.uuid) + (normal ? 'n' + normal.uuid : '');
  const hit = matCache.get(key); if (hit) return hit;
  const m = typeof c === 'string' ? new THREE.MeshStandardMaterial({ color: c, roughness: rough }) : new THREE.MeshStandardMaterial({ map: c, roughness: rough });
  if (normal) { m.normalMap = normal; m.normalScale.set(0.35, 0.35); m.roughness = Math.min(rough, 0.72); }
  matCache.set(key, m);
  return m;
}

// ---------------------------------------------------------------------------------------- characters

/** How one person looks and dresses. */
export interface HumanSpec {
  gender: Gender;
  heightFt: number;
  /** Frame width, 0.85 (slight) .. 1.2 (heavy). Players stay near 1: their frame comes from `body`. */
  build: number;
  /** Body type (default 'average'). */
  body?: BodyType;
  skin: number; hair: number; hairColor: number;
  /** Adults only: a beard. */
  beard?: boolean;
  /** Garment key and its material, in draw order. */
  wear: { g: GarmentKey; m: THREE.Material }[];
}

const HAIR_STYLES: Record<Gender, string[]> = {
  male: ['', 'Hair_Buzzed', 'Hair_SimpleParted', 'Hair_Buzzed', 'Hair_Long', 'Hair_Buns', 'Hair_SimpleParted', 'Hair_Buzzed'],
  female: ['Hair_Long', 'Hair_Buns', 'Hair_BuzzedFemale', 'Hair_Long', 'Hair_SimpleParted', 'Hair_Buns', 'Hair_Long', 'Hair_Buns'],
};

/** Mixer-driven humans keep these bones by name. */
const BONES = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head', 'clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l', 'clavicle_r', 'upperarm_r', 'lowerarm_r', 'hand_r',
  'thigh_l', 'calf_l', 'foot_l', 'thigh_r', 'calf_r', 'foot_r'] as const;
type BoneName = typeof BONES[number];

const V = (): THREE.Vector3 => new THREE.Vector3();
const _A = V(), _B = V(), _C = V(), _E = V(), _T = V(), _d = V(), _p = V(), _v1 = V(), _v2 = V();
const _P = V(), _F = V(), _qf = new THREE.Quaternion();
const _q = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _qw = new THREE.Quaternion(), _q0 = new THREE.Quaternion(), _q1 = new THREE.Quaternion();

/** Rotates `bone` (in world space) so the point `from` moves toward `to`. */
function aimBone(bone: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3): void {
  bone.getWorldPosition(_p);
  _v1.subVectors(from, _p); _v2.subVectors(to, _p);
  if (_v1.lengthSq() < 1e-8 || _v2.lengthSq() < 1e-8) return;
  _q.setFromUnitVectors(_v1.normalize(), _v2.normalize());
  bone.getWorldQuaternion(_qw);
  bone.parent!.getWorldQuaternion(_qp);
  bone.quaternion.copy(_qp.invert().multiply(_q.multiply(_qw)));
  bone.updateMatrixWorld(true);
}

/**
 * Two-bone IK: bends `up`/`lo` so `hand` reaches `target`, elbow toward `pole`, blended by `w`.
 * Works for any bone axes because it only aims bones at points.
 */
export function solveTwoBone(up: THREE.Object3D, lo: THREE.Object3D, hand: THREE.Object3D, target: THREE.Vector3, pole: THREE.Vector3, w: number): void {
  if (w <= 0.001) return;
  _q0.copy(up.quaternion); _q1.copy(lo.quaternion);
  up.getWorldPosition(_A); lo.getWorldPosition(_B); hand.getWorldPosition(_C);
  const l1 = _A.distanceTo(_B), l2 = _B.distanceTo(_C);
  _d.subVectors(target, _A); let d = _d.length();
  if (d < 1e-5) return;
  _d.divideScalar(d);
  d = THREE.MathUtils.clamp(d, Math.abs(l1 - l2) + 1e-3, (l1 + l2) * 0.999);
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), hh = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  _E.subVectors(pole, _A); _E.addScaledVector(_d, -_E.dot(_d));
  if (_E.lengthSq() < 1e-8) _E.set(0, -1, 0).addScaledVector(_d, -_d.y);
  _E.normalize().multiplyScalar(hh).addScaledVector(_d, a).add(_A);
  aimBone(up, _B, _E);
  lo.getWorldPosition(_B); hand.getWorldPosition(_C);
  _T.copy(_A).addScaledVector(_d, d);
  aimBone(lo, _C, _T);
  if (w < 0.999) {
    up.quaternion.slerpQuaternions(_q0, up.quaternion.clone(), w);
    lo.quaternion.slerpQuaternions(_q1, lo.quaternion.clone(), w);
    up.updateMatrixWorld(true);
  }
}

/** Arm targets for one frame (world feet). Null target = leave the clip's arm alone. */
interface ArmGoal { target: THREE.Vector3 | null; pole: THREE.Vector3; w: number }

/** Context the view passes when posing a player. */
export interface PlayerCtx {
  defending: boolean; hasBall: boolean;
  ball: { x: number; y: number; z: number; vx: number; vy: number; vz: number; mode: string };
  /** The basket this player attacks (world feet). */
  rim: { x: number; y: number; z: number };
  idx: number;
}

/**
 * One animated person. Build with `new Human(lib, spec)`, add `root` to the scene, then call
 * `posePlayer` (players) or `poseExtra` (officials, coaches, managers) each frame.
 */
export class Human {
  readonly root = new THREE.Group();
  private model: THREE.Object3D;
  private mixer: THREE.AnimationMixer;
  private bones = {} as Record<BoneName, THREE.Bone>;
  private cur: THREE.AnimationAction | null = null;
  private curName = '';
  private oneShot = '';
  private goals: [ArmGoal, ArmGoal] = [{ target: null, pole: V(), w: 0 }, { target: null, pole: V(), w: 0 }];
  private wSmooth = [0, 0];
  private look = V(); private lookW = 0;
  private spinYaw = 0;
  readonly heightFt: number;
  private shoulder = 1;

  constructor(private L: HumanLib, spec: HumanSpec) {
    this.heightFt = spec.heightFt;
    this.shoulder = BODY_TYPES[spec.body ?? 'average'].shoulder;
    const src = L.body[spec.gender];
    this.model = SkeletonUtils.clone(src.scene);
    const body = mainMesh(this.model);
    const type = spec.body ?? 'average';
    const rest = bodyVariant(L, spec.gender, type);
    body.geometry = rest.geo;
    const s = (spec.heightFt / M2FT) / rest.height * M2FT;
    // Width varies a little; a big non-uniform scale shears bent limbs (bowed knees, long sideways arms).
    const w = THREE.MathUtils.clamp(spec.build, 0.88, 1.15);
    this.model.scale.set(s * w, s, s * (0.5 + w * 0.5));
    const skinTone = SKIN_TONES[THREE.MathUtils.clamp(Math.round(spec.skin), 0, SKIN_TONES.length - 1)];
    const hairTone = HAIR_TONES[spec.hairColor % HAIR_TONES.length];
    this.model.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (!m.isSkinnedMesh) return;
      m.frustumCulled = false; m.castShadow = true;
      const srcMat = m.material as THREE.MeshStandardMaterial;
      if (m === body) m.material = tintedMaterial(srcMat.map, skinTone, 0.62, 0.3);
      else if (/brow/i.test(m.name) || /Hair/.test(srcMat.name)) m.material = tintedMaterial(srcMat.map, hairTone, 0.9, 0.25);
    });
    // Hair, bound to this skeleton by bone name.
    const styles = HAIR_STYLES[spec.gender];
    for (const style of [styles[spec.hair % styles.length], spec.beard && spec.gender === 'male' ? 'Hair_Beard' : '']) {
      const hairSrc = style ? L.hair.get(style) : undefined;
      if (hairSrc) this.attach(hairSrc.geometry, tintedMaterial((hairSrc.material as THREE.MeshStandardMaterial).map, hairTone, 0.9, 0.25), body, hairSrc.skeleton);
    }
    // Clothes.
    for (const it of spec.wear) {
      const g = garmentGeometry(L, spec.gender, GARMENTS[it.g], type);
      this.attach(g, it.m, body);
    }
    this.root.add(this.model);
    for (const n of BONES) { const b = this.model.getObjectByName(n) as THREE.Bone | undefined; if (b) this.bones[n] = b; }
    this.mixer = new THREE.AnimationMixer(this.model);
    this.play('Idle_Loop', 0);
  }

  private attach(geo: THREE.BufferGeometry, mat: THREE.Material, body: THREE.SkinnedMesh, srcSkel?: THREE.Skeleton): void {
    const mesh = new THREE.SkinnedMesh(geo, mat);
    mesh.frustumCulled = false; mesh.castShadow = true;
    body.parent!.add(mesh);
    if (srcSkel) {
      // GLTFLoader de-duplicates repeated node names in one file with "_1", "_2"... suffixes.
      const find = (n: string): THREE.Bone | undefined => (this.model.getObjectByName(n) ?? this.model.getObjectByName(n.replace(/_\d+$/, ''))) as THREE.Bone | undefined;
      const bones = srcSkel.bones.map((b) => find(b.name) ?? b);
      mesh.bind(new THREE.Skeleton(bones, srcSkel.boneInverses), body.bindMatrix);
    } else mesh.bind(body.skeleton, body.bindMatrix);
  }

  /** Cross-fades to a clip. `once` plays it a single time and holds the last frame. */
  play(name: string, fade = 0.18, timeScale = 1, once = false): void {
    if (name === this.curName) { if (this.cur) this.cur.timeScale = timeScale; return; }
    const clip = this.L.clips.get(name); if (!clip) return;
    const a = this.mixer.clipAction(clip);
    a.reset(); a.enabled = true; a.setEffectiveWeight(1); a.timeScale = timeScale;
    a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); a.clampWhenFinished = once;
    if (this.cur && fade > 0) a.crossFadeFrom(this.cur, fade, false); else if (this.cur) this.cur.stop();
    a.play();
    this.cur = a; this.curName = name; this.oneShot = once ? name : '';
  }

  // ------------------------------------------------------------------------------------- players

  /** Poses a match player: locomotion clip from velocity, action overrides, then arm IK. */
  posePlayer(p: MP, c: PlayerCtx, dt: number): void {
    this.root.position.set(p.x, Math.max(0, p.y), p.z);
    const sp = Math.hypot(p.vx, p.vz);
    const fx = Math.cos(p.face), fz = Math.sin(p.face), rx = -fz, rz = fx;
    const fwd = sp > 0.1 ? (p.vx * fx + p.vz * fz) / sp : 1, side = sp > 0.1 ? (p.vx * rx + p.vz * rz) / sp : 0;
    // A spin move turns the body a full circle over the move.
    this.spinYaw = p.move === 'spin' && p.moveT > 0 ? (1 - p.moveT / 0.4) * Math.PI * 2 * -p.hand : 0;
    this.root.rotation.y = Math.PI / 2 - p.face + this.spinYaw;
    const act = p.act, airborne = p.y > 0.25;
    const vars = (a: string[]): string => a[c.idx % a.length];
    let clip = '', ts = 1, once = false;
    switch (act) {
      case 'sit': clip = vars(['Sitting_Idle_Loop', 'Sitting_Idle02_Loop', 'Sitting_Nodding_Loop', 'Sitting_Talking_Loop', 'Sitting_Idle03_Loop']); break;
      case 'celebrate': clip = vars(['Celebration', 'Yes', 'Dance_Loop', 'Celebration']); break;
      case 'dejected': clip = vars(['Idle_Tired_Loop', 'Idle_No_Loop', 'Idle_Tired_Loop']); break;
      case 'huddle': clip = vars(['Idle_Talking_Loop', 'Idle_Loop', 'Idle_FoldArms_Loop']); break;
      case 'stumble': clip = vars(['Hit_Knockback', 'Hit_Chest', 'Hit_Stomach']); once = true; break;
      // Jumps: the library's jump is a tuck jump, so legs are posed procedurally (see legIK).
      case 'shoot': case 'layup': case 'dunk': case 'jump': case 'block':
        clip = airborne ? 'Jump_Loop' : 'Idle_Loop'; break;
      case 'ft': clip = 'Idle_Loop'; break;
      case 'boxout': clip = 'Idle_Loop'; break;
      case 'steal': clip = p.hand > 0 ? 'Dodge_Right' : 'Dodge_Left'; once = true; ts = 1.4; break;
      default: break;
    }
    if (!clip) {
      const tired = p.energy < 0.3 && sp < 0.6 && !c.hasBall && !c.defending;
      if (sp < 0.7) clip = tired ? 'Idle_Tired_Loop' : 'Idle_Loop';
      else {
        const oct = ((Math.round(Math.atan2(side, fwd) / (Math.PI / 4)) % 8) + 8) % 8;
        if (c.defending && sp < 10) { clip = (sp < 5 ? WALK8 : JOG8)[oct]; ts = THREE.MathUtils.clamp(sp / (sp < 5 ? 4.2 : 10), 0.7, 1.8); }
        else if (sp < 5) { clip = WALK8[oct]; ts = THREE.MathUtils.clamp(sp / 4.6, 0.6, 1.5); }
        else if (sp > 16 && oct === 0 && !c.hasBall) { clip = 'Sprint_Loop'; ts = THREE.MathUtils.clamp(sp / 21, 0.8, 1.4); }
        else { clip = JOG8[oct]; ts = THREE.MathUtils.clamp(sp / 12, 0.7, 1.6); }
      }
    }
    if (this.oneShot && this.cur && this.cur.isRunning() && clip !== this.oneShot && (act === 'stumble' || act === 'steal')) { /* let the one-shot finish */ }
    else this.play(clip, 0.18, ts, once);
    this.resetProcedural();
    this.mixer.update(dt);
    this.narrowShoulders();
    this.root.updateMatrixWorld(true);
    this.legIK(fx, fz, rx, rz, 1, this.stanceFor(p, c, sp, airborne), airborne ? (act === 'layup' ? 2 : act === 'dunk' ? 3 : act === 'shoot' && p.style === 'fade' ? 4 : 1) : 0, p.hand);
    this.armGoals(p, c, fx, fz, rx, rz);
    this.applyIK(dt);
  }

  private armGoals(p: MP, c: PlayerCtx, fx: number, fz: number, rx: number, rz: number): void {
    const [gl, gr] = this.goals; // [left, right]
    gl.target = gr.target = null; gl.w = gr.w = 0;
    const H = p.heightFt, y0 = Math.max(0, p.y), b = c.ball;
    const at = (g: ArmGoal, f: number, s: number, y: number, w: number): void => {
      g.target = (g.target ?? V()).set(p.x + fx * f + rx * s, y0 + y, p.z + fz * f + rz * s); g.w = w;
    };
    const atPt = (g: ArmGoal, x: number, y: number, z: number, w: number): void => { g.target = (g.target ?? V()).set(x, y, z); g.w = w; };
    // Elbow poles: out to the side and back, a little down.
    gl.pole.set(p.x - rx * 2 - fx * 1.5, y0 + H * 0.4, p.z - rz * 2 - fz * 1.5);
    gr.pole.set(p.x + rx * 2 - fx * 1.5, y0 + H * 0.4, p.z + rz * 2 - fz * 1.5);
    const dom = p.hand > 0 ? gr : gl, off = p.hand > 0 ? gl : gr, domS = p.hand > 0 ? 1 : -1;
    const toBall = Math.hypot(b.x - p.x, b.z - p.z);
    this.lookW = 0;
    const act = p.act;
    if (c.hasBall) {
      if (act === 'dunk' && p.style === 'tomahawk' && p.y > 0.4) {
        // Tomahawk: the ball cocked back behind the head with one hand.
        atPt(dom, b.x - fx * 0.25, b.y - 0.25, b.z - fz * 0.25, 1); at(off, 0.8, -domS * 0.8, H * 0.95, 0.7);
      } else if (act === 'shoot' || act === 'ft' || act === 'inbound' || act === 'pass' || act === 'layup' || act === 'dunk' || b.y > H * 0.5) {
        // Both hands on the ball: shooting hand behind and under it, guide hand on the side.
        atPt(dom, b.x - fx * 0.32 + rx * domS * 0.1, b.y - 0.28, b.z - fz * 0.32 + rz * domS * 0.1, 1);
        atPt(off, b.x - rx * domS * 0.42, b.y, b.z - rz * domS * 0.42, 0.9);
        dom.pole.y = off.pole.y = y0 + H * 0.35;
      } else {
        // Dribbling: the hand rides the top half of the bounce, the off arm protects.
        const top = Math.max(b.y + 0.42, H * 0.36);
        atPt(dom, b.x - fx * 0.05, top, b.z - fz * 0.05, b.y > H * 0.2 ? 1 : 0.55);
        at(off, 0.9, -domS * 0.7, H * 0.52, c.defending ? 0 : 0.55);
      }
      this.look.set(c.rim.x, c.rim.y, c.rim.z); this.lookW = 0.45;
    } else {
      const released = b.mode === 'air' && toBall < 12;
      switch (act) {
        case 'shoot': case 'ft':
          if (!released) break;
          if (p.style === 'hook') { at(dom, 0.3, domS * 0.45, H * 1.26, 1); at(off, 0.6, -domS * 1.2, H * 0.7, 0.8); }
          else if (p.style === 'floater') { at(dom, 1.1, domS * 0.2, H * 1.18, 1); at(off, 0.3, -domS * 1.1, H * 0.85, 0.7); }
          // Follow-through: shooting arm up and out toward the rim, wrist snapped; guide hand up.
          else { at(dom, p.style === 'fade' ? 1.0 : 1.3, domS * 0.25, H * 1.12, 1); at(off, 0.7, -domS * 0.55, H * 1.0, 0.8); }
          this.look.set(c.rim.x, c.rim.y, c.rim.z); this.lookW = 0.6;
          break;
        case 'layup': case 'dunk':
          if (p.style === 'dunk2') { atPt(gl, c.rim.x - rx * 0.4, c.rim.y + 0.3, c.rim.z - rz * 0.4, 1); atPt(gr, c.rim.x + rx * 0.4, c.rim.y + 0.3, c.rim.z + rz * 0.4, 1); }
          else if (p.style === 'reverse') { atPt(dom, c.rim.x, Math.max(c.rim.y - 0.3, y0 + H * 1.15), c.rim.z, 0.95); at(off, -0.2, -domS * 0.9, H * 0.9, 0.6); }
          else { atPt(dom, c.rim.x, Math.max(c.rim.y - (p.style === 'tomahawk' || p.style === 'dunk1' ? -0.2 : 0.6), y0 + H * 1.1), c.rim.z, 0.95); at(off, 0.6, -domS * 0.6, H * (p.style === 'euro' ? 0.6 : 0.75), 0.5); }
          this.look.set(c.rim.x, c.rim.y, c.rim.z); this.lookW = 0.5;
          break;
        case 'block': case 'jump': {
          const reachBall = b.mode === 'air' && toBall < 6;
          if (reachBall) { atPt(dom, b.x, Math.max(b.y, y0 + H), b.z, 1); at(off, 0.4, -domS * 0.5, H * 1.15, 0.9); }
          else { at(gl, 0.5, -0.45, H * 1.2, 1); at(gr, 0.5, 0.45, H * 1.2, 1); }
          this.look.set(b.x, b.y, b.z); this.lookW = 0.5; break;
        }
        case 'steal': {
          const f = Math.min(1, 2.6 / Math.max(0.5, toBall));
          atPt(dom, p.x + (b.x - p.x) * f, Math.max(b.y, H * 0.3), p.z + (b.z - p.z) * f, 1); break;
        }
        case 'pass': {
          // Hands follow the ball out toward the receiver at chest height.
          const vx = b.vx, vz = b.vz, vl = Math.hypot(vx, vz) || 1;
          for (const [g, s] of [[gl, -0.35], [gr, 0.35]] as const) atPt(g, p.x + vx / vl * 2.2 + rx * s, y0 + H * 0.62, p.z + vz / vl * 2.2 + rz * s, 0.9);
          break;
        }
        case 'catch':
          if (toBall < 10) { atPt(gl, b.x - rx * 0.4, b.y, b.z - rz * 0.4, 0.85); atPt(gr, b.x + rx * 0.4, b.y, b.z + rz * 0.4, 0.85); }
          else { at(gl, 1.4, -0.5, H * 0.62, 0.7); at(gr, 1.4, 0.5, H * 0.62, 0.7); }
          this.look.set(b.x, b.y, b.z); this.lookW = 0.6; break;
        case 'inbound': at(gl, 0.4, -0.4, H * 1.1, 0.9); at(gr, 0.4, 0.4, H * 1.1, 0.9); break;
        case 'screen': at(gl, 0.55, 0.15, H * 0.62, 0.8); at(gr, 0.55, -0.15, H * 0.62, 0.8); break;
        case 'boxout': at(gl, -0.6, -1.9, H * 0.55, 0.9); at(gr, -0.6, 1.9, H * 0.55, 0.9); break;
        default:
          if (c.defending && act !== 'sit') {
            // Stance: one hand up to contest the passing lane, the other low; swapped per player.
            const up = c.idx % 2 ? gl : gr, lo = c.idx % 2 ? gr : gl, us = c.idx % 2 ? -1 : 1;
            at(up, 1.1, us * 0.9, H * (toBall < 7 ? 0.95 : 0.7), 0.75); at(lo, 1.0, -us * 1.4, H * 0.42, 0.7);
            this.look.set(b.x, b.y, b.z); this.lookW = 0.5;
          } else if (b.mode === 'air' && !b.mode.startsWith('dead') && toBall < 9 && b.y > H * 0.9 && act !== 'sit') {
            // Rebound pursuit: hands go up toward the ball.
            atPt(gl, b.x - rx * 0.4, b.y, b.z - rz * 0.4, 0.8); atPt(gr, b.x + rx * 0.4, b.y, b.z + rz * 0.4, 0.8);
            this.look.set(b.x, b.y, b.z); this.lookW = 0.6;
          } else if (act !== 'sit' && toBall < 40) { this.look.set(b.x, b.y, b.z); this.lookW = 0.35; }
          break;
      }
    }
  }

  private applyIK(dt: number): void {
    const B = this.bones;
    const k = 1 - Math.exp(-dt * 18);
    const sides: [ArmGoal, THREE.Bone, THREE.Bone, THREE.Bone][] = [
      [this.goals[0], B.upperarm_l, B.lowerarm_l, B.hand_l],
      [this.goals[1], B.upperarm_r, B.lowerarm_r, B.hand_r],
    ];
    sides.forEach(([g, up, lo, hand], i) => {
      this.wSmooth[i] += ((g.target ? g.w : 0) - this.wSmooth[i]) * k;
      if (g.target && up && lo && hand) solveTwoBone(up, lo, hand, g.target, g.pole, this.wSmooth[i]);
      else if (!g.target && this.lastTarget[i] && this.wSmooth[i] > 0.02 && up && lo && hand) solveTwoBone(up, lo, hand, this.lastTarget[i]!, g.pole, this.wSmooth[i]);
      if (g.target) this.lastTarget[i] = (this.lastTarget[i] ?? V()).copy(g.target);
    });
    if (this.lookW > 0 && B.Head && B.neck_01) this.lookAt(this.look, this.lookW);
  }
  private lastTarget: [THREE.Vector3 | null, THREE.Vector3 | null] = [null, null];

  /**
   * How low the hips sit, 0 (upright) .. 1 (deep). Defenders sit in a stance, ball handlers stay
   * low, rebounders load up; a jump shooter dips before take-off.
   */
  private stanceFor(p: MP, c: PlayerCtx, sp: number, airborne: boolean): number {
    if (airborne || p.act === 'sit' || p.act === 'celebrate' || p.act === 'stumble') return 0;
    const a = p.act;
    if (a === 'shoot' || a === 'layup' || a === 'dunk' || a === 'jump' || a === 'block') {
      // Load: dip to ~0.12 s, rise through take-off.
      const t = p.actT;
      return t < 0.14 ? 0.15 + t / 0.14 * 0.55 : Math.max(0, 0.7 - (t - 0.14) * 7);
    }
    if (a === 'boxout') return 0.75;
    if (a === 'ft' || a === 'inbound' || a === 'huddle' || a === 'dejected') return 0.05;
    if (c.defending) return sp > 12 ? 0.25 : 0.6;
    if (c.hasBall) return sp > 14 ? 0.2 : 0.38;
    return sp > 12 ? 0.08 : 0.18;
  }

  /**
   * Legs. Keeps each ankle where the clip put it (on the ground) while the hips drop into a
   * stance, and swings the knee into the plane of the body's forward direction, turned out a
   * little like real feet: knees bend forward over the toes and never cave in, splay sideways or
   * bend backwards. In the air (`air` 1 jumper, 2 layup, 3 dunk) the legs are posed instead of the
   * library's tuck jump: nearly straight for a jumper, the lead knee driven up on a layup, kicked
   * back on a dunk. Foot orientation from the clip is preserved.
   */
  private legIK(fx: number, fz: number, rx: number, rz: number, w: number, stance: number, air: number, hand: number): void {
    const B = this.bones, H = this.heightFt;
    if (!B.thigh_l || !B.thigh_r || !B.calf_l || !B.calf_r || !B.foot_l || !B.foot_r) return;
    this.stanceS += (stance - this.stanceS) * 0.25;
    const legs = [[B.thigh_l, B.calf_l, B.foot_l, -1], [B.thigh_r, B.calf_r, B.foot_r, 1]] as const;
    // Ankles before the hips move (the clip's footwork), and leg length.
    legs.forEach(([, , foot], i) => foot.getWorldPosition(this.ank[i]));
    B.thigh_l.getWorldPosition(_A); B.calf_l.getWorldPosition(_B);
    const legLen = _A.distanceTo(_B) + _B.distanceTo(this.ank[0]);
    const drop = air ? 0 : this.stanceS * H * 0.11;
    if (drop > 0.001) {
      this.model.position.y = -drop;
      // Lean the trunk forward a little in a stance so the head stays over the feet.
      if (B.spine_01) { _q.setFromAxisAngle(_v1.set(fz, 0, -fx), this.stanceS * 0.28); B.spine_01.getWorldQuaternion(_qw); B.spine_01.parent!.getWorldQuaternion(_qp); B.spine_01.quaternion.copy(_qp.invert().multiply(_q.multiply(_qw))); }
      this.root.updateMatrixWorld(true);
    } else if (this.model.position.y !== 0) { this.model.position.y = 0; this.root.updateMatrixWorld(true); }
    if (air === 4 && B.spine_01) {
      // Fadeaway: the trunk leans back away from the defender.
      _q.setFromAxisAngle(_v1.set(fz, 0, -fx), -0.3); B.spine_01.getWorldQuaternion(_qw); B.spine_01.parent!.getWorldQuaternion(_qp);
      B.spine_01.quaternion.copy(_qp.invert().multiply(_q.multiply(_qw))); this.root.updateMatrixWorld(true);
    }
    legs.forEach(([thigh, calf, foot, side], i) => {
      thigh.getWorldPosition(_A);
      foot.getWorldQuaternion(_qf);
      if (air) {
        // Air poses relative to the hip.
        const lead = air === 2 && side === -hand; // layup: knee of the non-shooting side drives up
        const down = air === 1 ? 0.95 : air === 3 ? 0.82 : air === 4 ? 0.9 : lead ? 0.5 : 0.9;
        const fwd = air === 1 ? 0.1 : air === 3 ? -0.3 : air === 4 ? 0.32 : lead ? 0.38 : -0.12;
        _F.set(_A.x + fx * fwd * legLen + rx * side * 0.06 * legLen, _A.y - down * legLen, _A.z + fz * fwd * legLen + rz * side * 0.06 * legLen);
      } else _F.copy(this.ank[i]);
      _P.addVectors(_A, _F).multiplyScalar(0.5);
      _P.x += (fx + rx * side * 0.21) * H * 0.5; _P.z += (fz + rz * side * 0.21) * H * 0.5;
      solveTwoBone(thigh, calf, foot, _F, _P, w);
      foot.parent!.getWorldQuaternion(_qp);
      foot.quaternion.copy(_qp.invert().multiply(_qf));
      foot.updateMatrixWorld(true);
    });
  }
  private stanceS = 0;
  private spineBase: THREE.Quaternion | null = null;
  private armBase: THREE.Vector3[] = [];
  /**
   * Bones the clips may not key are reset to their bind pose before the mixer runs, so procedural
   * layers never accumulate. The shoulder joints are then pulled in along the collarbone
   * (narrower shoulders than the superhero base skeleton): `narrowShoulders` runs after the mixer.
   */
  private resetProcedural(): void {
    const B = this.bones, sp = B.spine_01;
    if (sp) { if (!this.spineBase) this.spineBase = sp.quaternion.clone(); else sp.quaternion.copy(this.spineBase); }
    [B.upperarm_l, B.upperarm_r].forEach((u, i) => { if (!u) return; if (!this.armBase[i]) this.armBase[i] = u.position.clone(); else u.position.copy(this.armBase[i]); });
  }
  private narrowShoulders(): void {
    if (this.shoulder === 1) return;
    for (const u of [this.bones.upperarm_l, this.bones.upperarm_r]) if (u) u.position.multiplyScalar(this.shoulder);
  }
  private ank = [V(), V()];

  /** Turns neck and head toward a world point, at most ~70 degrees from the body's facing. */
  private lookAt(pt: THREE.Vector3, w: number): void {
    const head = this.bones.Head, neck = this.bones.neck_01;
    head.getWorldPosition(_A);
    _v2.subVectors(pt, _A); if (_v2.lengthSq() < 0.01) return; _v2.normalize();
    _v1.set(0, 0, 1).applyQuaternion(this.root.quaternion).normalize();
    const ang = _v1.angleTo(_v2);
    if (ang > 1.25) _v2.lerp(_v1, (ang - 1.25) / ang).normalize();
    _q.setFromUnitVectors(_v1, _v2);
    for (const [bone, f] of [[neck, 0.45], [head, 0.55]] as const) {
      _q1.identity().slerp(_q, w * f);
      bone.getWorldQuaternion(_qw); bone.parent!.getWorldQuaternion(_qp);
      bone.quaternion.copy(_qp.invert().multiply(_q1.clone().multiply(_qw)));
      bone.updateMatrixWorld(true);
    }
  }

  // ------------------------------------------------------------------------------------- extras

  /**
   * Officials, coaches, managers. `mode`: 0 stand, 1 walk/run, 2 signal (arm up), 3 clap,
   * 4 sit, 5 point, 6 arms folded, 7 talk. `role` picks the idle flavour.
   */
  poseExtra(x: number, z: number, face: number, speed: number, mode: number, dt: number, idx: number): void {
    this.root.position.set(x, 0, z); this.root.rotation.y = Math.PI / 2 - face;
    let clip = 'Idle_Loop', ts = 1;
    if (speed > 0.6) { if (speed > 7) { clip = 'Jog_Fwd_Loop'; ts = THREE.MathUtils.clamp(speed / 12, 0.7, 1.4); } else { clip = idx % 3 === 0 ? 'Walk_Formal_Loop' : 'Walk_Loop'; ts = THREE.MathUtils.clamp(speed / 4.6, 0.6, 1.5); } }
    else if (mode === 4) clip = ['Sitting_Idle_Loop', 'Sitting_Talking_Loop', 'Sitting_Nodding_Loop'][idx % 3];
    else if (mode === 6) clip = 'Idle_FoldArms_Loop';
    else if (mode === 7) clip = 'Idle_Talking_Loop';
    this.play(clip, 0.25, ts);
    this.resetProcedural();
    this.mixer.update(dt);
    this.narrowShoulders();
    this.root.updateMatrixWorld(true);
    this.legIK(Math.cos(face), Math.sin(face), -Math.sin(face), Math.cos(face), 1, 0, 0, 1);
    const [gl, gr] = this.goals; gl.target = gr.target = null;
    const fx = Math.cos(face), fz = Math.sin(face), rx = -fz, rz = fx, H = this.heightFt;
    const at = (g: ArmGoal, f: number, s: number, y: number, w: number): void => { g.target = (g.target ?? V()).set(x + fx * f + rx * s, y, z + fz * f + rz * s); g.w = w; };
    gl.pole.set(x - rx * 2 - fx, H * 0.4, z - rz * 2 - fz); gr.pole.set(x + rx * 2 - fx, H * 0.4, z + rz * 2 - fz);
    if (speed <= 0.6) {
      if (mode === 2) at(gr, 0.3, 0.5, H * 1.25, 1);
      if (mode === 5) at(gr, 2.4, 0.4, H * 0.8, 1);
      if (mode === 3) { const c = Math.abs(Math.sin(performance.now() / 1000 * 9 + idx)) * 0.35; at(gl, 1.0, -0.12 - c, H * 0.62, 0.9); at(gr, 1.0, 0.12 + c, H * 0.62, 0.9); }
    }
    this.lookW = 0;
    this.applyIK(dt);
  }

  /** Frees the per-character mixer (geometry and materials are shared). */
  dispose(): void { this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.model); }
}

const JOG8 = ['Jog_Fwd_Loop', 'Jog_Fwd_R_Loop', 'Jog_Right_Loop', 'Jog_Bwd_R_Loop', 'Jog_Bwd_Loop', 'Jog_Bwd_L_Loop', 'Jog_Left_Loop', 'Jog_Fwd_L_Loop'];
const WALK8 = ['Walk_Loop', 'Walk_Fwd_R_Loop', 'Walk_R_Loop', 'Walk_Bwd_R_Loop', 'Walk_Bwd_Loop', 'Walk_Bwd_L_Loop', 'Walk_L_Loop', 'Walk_Fwd_L_Loop'];
const CROUCH8 = ['Crouch_Fwd_Loop', 'Crouch_Fwd_R_Loop', 'Crouch_Right_Loop', 'Crouch_Bwd_R_Loop', 'Crouch_Bwd_Loop', 'Crouch_Bwd_L_Loop', 'Crouch_Left_Loop', 'Crouch_Fwd_L_Loop'];

/** Every clip name the game references, for a load check. */
export const USED_CLIPS = [...JOG8, ...WALK8, ...CROUCH8, 'Idle_Loop', 'Idle_Tired_Loop', 'Sprint_Loop', 'Crouch_Idle_Loop', 'Jump_Start', 'Jump_Loop',
  'Sitting_Idle_Loop', 'Sitting_Idle02_Loop', 'Sitting_Idle03_Loop', 'Sitting_Nodding_Loop', 'Sitting_Talking_Loop', 'Celebration', 'Yes', 'Dance_Loop',
  'Idle_No_Loop', 'Idle_Talking_Loop', 'Idle_FoldArms_Loop', 'Hit_Knockback', 'Hit_Chest', 'Hit_Stomach', 'Dodge_Left', 'Dodge_Right', 'Walk_Formal_Loop'];
