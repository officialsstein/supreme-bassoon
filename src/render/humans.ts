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
interface BodyRest { mesh: THREE.SkinnedMesh; pos: Float32Array; ratio: number; height: number }

/** Everything loaded once and shared by every character. */
export interface HumanLib {
  body: Record<Gender, GLTF>;
  rest: Record<Gender, BodyRest>;
  hair: Map<string, THREE.SkinnedMesh>;
  crowd: GLTF;
  clips: Map<string, THREE.AnimationClip>;
  garments: Map<string, THREE.BufferGeometry>;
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
      lib = { body: { male, female }, rest: { male: restOf(male), female: restOf(female) }, hair: hairs, crowd, clips, garments: new Map() };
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
  return { mesh, pos, ratio, height: top - bot };
}

// ---------------------------------------------------------------------------------------- garments

/** A region of the body (metres, rest pose, y up, figure facing +z) and how far cloth stands off it. */
export interface GarmentSpec {
  key: string;
  /** Does the triangle with this centroid belong to the garment? `h` is the body height. */
  keep(x: number, y: number, z: number, h: number): boolean;
  /** Stand-off from the skin in metres at this point. */
  inflate(x: number, y: number, z: number, h: number): number;
  /** Wrap UVs (u round the body from the right side seam, v up the garment between these heights). */
  vRange?: [number, number];
}

const ax = Math.abs;
/** The garments the game dresses people in. Heights are fractions of body height. */
export const GARMENTS = {
  tank: { key: 'tank', keep: (x, y, z, h) => y > 0.555 * h && y < 0.835 * h && (y < 0.735 * h ? ax(x) < 0.26 : ax(x) < 0.125 + (0.835 * h - y) * 0.25) && !(y > 0.79 * h && z > 0.03 && ax(x) < 0.07), inflate: (_x, y, _z, h) => 0.014 + (y < 0.62 * h ? 0.012 : 0), vRange: [0.555, 0.835] },
  tee: { key: 'tee', keep: (x, y, _z, h) => y > 0.545 * h && y < 0.845 * h && ax(x) < (y > 0.7 * h ? 0.36 : 0.26) && !(y > 0.815 * h && ax(x) < 0.075), inflate: () => 0.014, vRange: [0.545, 0.845] },
  longsleeve: { key: 'longsleeve', keep: (x, y, _z, h) => y > 0.54 * h && y < 0.848 * h && ax(x) < (y > 0.68 * h ? 0.69 : 0.26) && !(y > 0.825 * h && ax(x) < 0.07), inflate: () => 0.016, vRange: [0.54, 0.848] },
  shorts: { key: 'shorts', keep: (x, y, _z, h) => y > 0.262 * h && y < 0.6 * h && ax(x) < 0.3, inflate: (_x, y, _z, h) => 0.022 + Math.min(0.045, Math.max(0, 0.5 * h - y) * 0.22), vRange: [0.262, 0.6] },
  pants: { key: 'pants', keep: (x, y, _z, h) => y > 0.045 * h && y < 0.6 * h && ax(x) < 0.3, inflate: () => 0.012, vRange: [0.045, 0.6] },
  jeans: { key: 'jeans', keep: (x, y, _z, h) => y > 0.05 * h && y < 0.58 * h && ax(x) < 0.3, inflate: () => 0.008, vRange: [0.05, 0.58] },
  socksLow: { key: 'socksLow', keep: (_x, y, _z, h) => y > 0.03 * h && y < 0.085 * h, inflate: () => 0.006 },
  socksHigh: { key: 'socksHigh', keep: (_x, y, _z, h) => y > 0.03 * h && y < 0.2 * h, inflate: () => 0.006 },
  shoes: { key: 'shoes', keep: (_x, y, _z, h) => y < 0.052 * h, inflate: (_x, y) => 0.012 + (y < 0.02 ? 0.006 : 0) },
  sleeveL: { key: 'sleeveL', keep: (x, y, _z, h) => x > 0.24 && x < 0.71 && y > 0.7 * h, inflate: () => 0.005 },
  sleeveR: { key: 'sleeveR', keep: (x, y, _z, h) => x < -0.24 && x > -0.71 && y > 0.7 * h, inflate: () => 0.005 },
  legSleeve: { key: 'legSleeve', keep: (_x, y, _z, h) => y > 0.075 * h && y < 0.27 * h, inflate: () => 0.005 },
  kneePad: { key: 'kneePad', keep: (_x, y, _z, h) => y > 0.255 * h && y < 0.31 * h, inflate: () => 0.01 },
  headband: { key: 'headband', keep: (_x, y, _z, h) => y > 0.952 * h && y < 0.972 * h, inflate: () => 0.006 },
} satisfies Record<string, GarmentSpec>;
export type GarmentKey = keyof typeof GARMENTS;

/** Cuts (and caches) one garment's geometry from a body. */
export function garmentGeometry(L: HumanLib, gender: Gender, spec: GarmentSpec): THREE.BufferGeometry {
  const key = gender + ':' + spec.key;
  const hit = L.garments.get(key); if (hit) return hit;
  const R = L.rest[gender], src = R.mesh.geometry;
  const geo = src.index ? src.toNonIndexed() : src.clone();
  const n = geo.attributes.position.count;
  const map = src.index ? src.index.array : null;
  const P = R.pos, h = R.height;
  const restAt = (i: number): number => (map ? map[i] : i);
  const pos = geo.attributes.position as THREE.BufferAttribute, nor = geo.attributes.normal as THREE.BufferAttribute;
  const keepTri: number[] = [];
  for (let t = 0; t < n; t += 3) {
    let cx = 0, cy = 0, cz = 0;
    for (let k = 0; k < 3; k++) { const r = restAt(t + k) * 3; cx += P[r]; cy += P[r + 1]; cz += P[r + 2]; }
    if (spec.keep(cx / 3, cy / 3, cz / 3, h)) keepTri.push(t);
  }
  const outPos = new Float32Array(keepTri.length * 9), outNor = new Float32Array(keepTri.length * 9), outUv = new Float32Array(keepTri.length * 6);
  const skI = geo.attributes.skinIndex as THREE.BufferAttribute, skW = geo.attributes.skinWeight as THREE.BufferAttribute;
  const outSi = new Uint16Array(keepTri.length * 12), outSw = new Float32Array(keepTri.length * 12);
  const nv = new THREE.Vector3(), pv = new THREE.Vector3();
  const [v0, v1] = spec.vRange ?? [0, 1];
  keepTri.forEach((t, ti) => {
    const us: number[] = [];
    for (let k = 0; k < 3; k++) {
      const i = t + k, o = ti * 3 + k, r = restAt(i) * 3;
      const x = P[r], y = P[r + 1], z = P[r + 2];
      nv.fromBufferAttribute(nor, i).normalize(); pv.fromBufferAttribute(pos, i);
      pv.addScaledVector(nv, spec.inflate(x, y, z, h) / R.ratio);
      outPos.set([pv.x, pv.y, pv.z], o * 3); outNor.set([nv.x, nv.y, nv.z], o * 3);
      const a = Math.atan2(x, z) / (Math.PI * 2) + 0.25;
      us.push(a - Math.floor(a));
      outUv[o * 2 + 1] = (y / h - v0) / Math.max(1e-3, v1 - v0);
      for (let c = 0; c < 4; c++) { outSi[o * 4 + c] = skI.getComponent(i, c); outSw[o * 4 + c] = skW.getComponent(i, c); }
    }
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
  geo.dispose();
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
export function clothMaterial(c: string | THREE.Texture, rough = 0.85): THREE.Material {
  const key = typeof c === 'string' ? 'c' + c + rough : 't' + c.uuid;
  const hit = matCache.get(key); if (hit) return hit;
  const m = typeof c === 'string' ? new THREE.MeshStandardMaterial({ color: c, roughness: rough }) : new THREE.MeshStandardMaterial({ map: c, roughness: rough });
  matCache.set(key, m);
  return m;
}

// ---------------------------------------------------------------------------------------- characters

/** How one person looks and dresses. */
export interface HumanSpec {
  gender: Gender;
  heightFt: number;
  /** Frame width, 0.85 (slight) .. 1.2 (heavy). */
  build: number;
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
const BONES = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head', 'clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l', 'clavicle_r', 'upperarm_r', 'lowerarm_r', 'hand_r'] as const;
type BoneName = typeof BONES[number];

const V = (): THREE.Vector3 => new THREE.Vector3();
const _A = V(), _B = V(), _C = V(), _E = V(), _T = V(), _d = V(), _p = V(), _v1 = V(), _v2 = V();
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

  constructor(private L: HumanLib, spec: HumanSpec) {
    this.heightFt = spec.heightFt;
    const src = L.body[spec.gender];
    this.model = SkeletonUtils.clone(src.scene);
    const body = mainMesh(this.model);
    const rest = L.rest[spec.gender];
    const s = (spec.heightFt / M2FT) / rest.height * M2FT;
    const w = THREE.MathUtils.clamp(spec.build, 0.82, 1.25);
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
      const g = garmentGeometry(L, spec.gender, GARMENTS[it.g]);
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
      case 'shoot': case 'layup': case 'dunk': case 'jump': case 'block':
        clip = airborne ? 'Jump_Loop' : p.actT < 0.25 ? 'Jump_Start' : (act === 'shoot' && p.y <= 0.05 ? 'Idle_Loop' : 'Jump_Start'); ts = 1.6; break;
      case 'ft': clip = 'Idle_Loop'; break;
      case 'boxout': clip = 'Crouch_Idle_Loop'; break;
      case 'steal': clip = p.hand > 0 ? 'Dodge_Right' : 'Dodge_Left'; once = true; ts = 1.4; break;
      default: break;
    }
    if (!clip) {
      const tired = p.energy < 0.3 && sp < 0.6 && !c.hasBall && !c.defending;
      if (sp < 0.7) clip = c.defending ? 'Crouch_Idle_Loop' : tired ? 'Idle_Tired_Loop' : 'Idle_Loop';
      else {
        const oct = ((Math.round(Math.atan2(side, fwd) / (Math.PI / 4)) % 8) + 8) % 8;
        if (c.defending && sp < 10) { clip = CROUCH8[oct]; ts = THREE.MathUtils.clamp(sp / 4.5, 0.7, 2.2); }
        else if (sp < 5) { clip = WALK8[oct]; ts = THREE.MathUtils.clamp(sp / 4.6, 0.6, 1.5); }
        else if (sp > 16 && oct === 0 && !c.hasBall) { clip = 'Sprint_Loop'; ts = THREE.MathUtils.clamp(sp / 21, 0.8, 1.4); }
        else { clip = JOG8[oct]; ts = THREE.MathUtils.clamp(sp / 12, 0.7, 1.6); }
      }
    }
    if (this.oneShot && this.cur && this.cur.isRunning() && clip !== this.oneShot && (act === 'stumble' || act === 'steal')) { /* let the one-shot finish */ }
    else this.play(clip, 0.18, ts, once);
    this.mixer.update(dt);
    this.root.updateMatrixWorld(true);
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
      if (act === 'shoot' || act === 'ft' || act === 'inbound' || act === 'pass' || act === 'layup' || act === 'dunk' || b.y > H * 0.5) {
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
          // Follow-through: shooting arm up and out toward the rim, wrist snapped; guide hand up.
          if (released) { at(dom, 1.3, domS * 0.25, H * 1.12, 1); at(off, 0.7, -domS * 0.55, H * 1.0, 0.8); this.look.set(c.rim.x, c.rim.y, c.rim.z); this.lookW = 0.6; }
          break;
        case 'layup': case 'dunk':
          atPt(dom, c.rim.x, Math.max(c.rim.y - 0.6, y0 + H * 1.1), c.rim.z, 0.9); at(off, 0.6, -domS * 0.6, H * 0.75, 0.5); break;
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
    this.mixer.update(dt);
    this.root.updateMatrixWorld(true);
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
