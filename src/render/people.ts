// Procedural people: players, officials, coaches and managers built from a jointed hierarchy
// of primitives (no skinned meshes or downloaded models), animated procedurally from the
// match state. Proportions scale with each player's height and build, so a 5'9" freshman and
// a 6'9" senior look different. Faces are deliberately simple: no likeness of anyone real.
import * as THREE from 'three';
import type { School, UniformColors } from '../data/db';
import type { MP } from '../match/types';
import type { PlayerLook } from '../sim/players';
import { jerseyTexture, shade } from './textures';

const SKIN = ['#f3d6c2', '#e8bfa0', '#d6a27c', '#b97f57', '#8d5a3b', '#6b4329', '#4b2e1d', '#3a2316'];
const HAIR = ['#151210', '#3a2616', '#6b4a2b', '#a77b45', '#d8b878'];
const SHOE = ['#f4f4f4', '#111111', '#c8202b', '#1e4fb5', '#e8e8e8', '#f2b705'];

// Shared unit geometries; parts are scaled per person.
const G = {
  torso: new THREE.CylinderGeometry(0.5, 0.42, 1, 14, 1, false, -Math.PI / 2),
  hips: new THREE.CylinderGeometry(0.44, 0.46, 1, 12),
  limb: new THREE.CylinderGeometry(0.5, 0.42, 1, 8),
  head: new THREE.SphereGeometry(0.5, 16, 12),
  hairCap: new THREE.SphereGeometry(0.53, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
  hand: new THREE.SphereGeometry(0.5, 8, 6),
  shoe: new THREE.BoxGeometry(1, 1, 1),
  neck: new THREE.CylinderGeometry(0.5, 0.5, 1, 8),
  band: new THREE.TorusGeometry(0.5, 0.08, 6, 16),
};
for (const k of ['limb', 'torso', 'hips', 'neck'] as const) G[k].translate(0, -0.5, 0); // pivot at top

/** A built human: root group plus named joints for animation. */
export interface Rig {
  root: THREE.Group; hips: THREE.Group; spine: THREE.Group; head: THREE.Group;
  shL: THREE.Group; shR: THREE.Group; elL: THREE.Group; elR: THREE.Group;
  hipL: THREE.Group; hipR: THREE.Group; knL: THREE.Group; knR: THREE.Group;
  scale: number; pelvisY: number;
}

/** What a person wears. */
export interface Outfit {
  kind: 'player' | 'official' | 'coach' | 'manager' | 'cheer';
  top: THREE.Material; shorts: string; sock: string; shoe: string; sleeves: boolean; pants: boolean;
}

const matCache = new Map<string, THREE.MeshStandardMaterial>();
function mat(color: string, rough = 0.75): THREE.MeshStandardMaterial {
  const k = `${color}|${rough}`;
  let m = matCache.get(k);
  if (!m) { m = new THREE.MeshStandardMaterial({ color, roughness: rough }); matCache.set(k, m); }
  return m;
}
function part(geo: THREE.BufferGeometry, m: THREE.Material, sx: number, sy: number, sz: number, y = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, m); mesh.scale.set(sx, sy, sz); mesh.position.y = y; mesh.castShadow = true; return mesh;
}
const grp = (y = 0, x = 0, z = 0): THREE.Group => { const g = new THREE.Group(); g.position.set(x, y, z); return g; };

/**
 * Builds a human rig. Heights are in feet; `build` widens the frame (0.85..1.15).
 * @example const rig = buildRig(6.25, 1, look, outfit); scene.add(rig.root);
 */
export function buildRig(heightFt: number, build: number, look: Pick<PlayerLook, 'skin' | 'hair' | 'hairColor' | 'headband' | 'armSleeve' | 'legSleeve' | 'kneeSleeve' | 'sockHeight'>, o: Outfit): Rig {
  const s = heightFt / 6;
  const si = look.skin < 1 ? Math.floor(look.skin * SKIN.length) : Math.round(look.skin); // generated players carry 0..1
  const skin = mat(SKIN[Math.max(0, Math.min(SKIN.length - 1, si))], 0.65);
  const root = grp();
  const pelvisY = 3.0 * s;
  const hips = grp(pelvisY); root.add(hips);
  const w = build;
  hips.add(part(G.hips, mat(o.shorts), 0.95 * w, 0.75, 0.62 * w, 0.32));
  // Spine and torso.
  const spine = grp(0.3); hips.add(spine);
  const torso = part(G.torso, o.top, 1.15 * w * s, 2.0 * s, 0.68 * w * s, 2.05 * s);
  spine.add(torso);
  if (o.kind !== 'player') spine.add(part(G.torso, o.top, 1.17 * w * s, 0.4 * s, 0.7 * w * s, 2.1 * s)); // collar line
  const neck = part(G.neck, skin, 0.32 * s, 0.35 * s, 0.32 * s, 2.3 * s); spine.add(neck);
  const head = grp(2.3 * s); spine.add(head);
  head.add(part(G.head, skin, 0.78 * s, 0.92 * s, 0.84 * s, 0.42 * s));
  const hairStyle = look.hair;
  if (hairStyle > 0) {
    const hm = mat(HAIR[look.hairColor % HAIR.length], 0.95);
    const cap = part(G.hairCap, hm, 0.8 * s, (hairStyle >= 5 ? 1.15 : 0.9) * s, 0.86 * s, 0.48 * s);
    cap.position.z = -0.02; head.add(cap);
    if (hairStyle === 6) { const top = part(G.head, hm, 0.75 * s, 0.6 * s, 0.75 * s, 0.85 * s); head.add(top); }
  }
  if (look.headband) { const hb = new THREE.Mesh(G.band, mat('#ffffff', 0.9)); hb.rotation.x = Math.PI / 2; hb.scale.set(0.82 * s, 0.86 * s, 1.2 * s); hb.position.y = 0.6 * s; head.add(hb); }
  // Eyes: two tiny dark spheres so facing reads at a distance.
  for (const ex of [-0.13, 0.13]) { const e = part(G.hand, mat('#1a1a1a', 0.4), 0.07 * s, 0.05 * s, 0.03 * s, 0.48 * s); e.position.x = ex * s; e.position.z = 0.4 * s; head.add(e); }
  // Arms.
  const arm = (side: number): [THREE.Group, THREE.Group] => {
    const sh = grp(2.0 * s, side * 0.6 * w * s, 0); spine.add(sh);
    const upperMat = o.sleeves ? o.top : (look.armSleeve === side ? mat('#151515', 0.6) : skin);
    sh.add(part(G.limb, upperMat, 0.3 * w * s, 1.1 * s, 0.3 * w * s));
    const el = grp(-1.1 * s); sh.add(el);
    const fore = o.sleeves && o.kind === 'coach' ? o.top : (look.armSleeve === side ? mat('#151515', 0.6) : skin);
    el.add(part(G.limb, fore, 0.25 * s, 1.0 * s, 0.25 * s));
    el.add(part(G.hand, skin, 0.25 * s, 0.32 * s, 0.17 * s, -1.12 * s));
    return [sh, el];
  };
  const [shL, elL] = arm(1), [shR, elR] = arm(-1);
  // Legs.
  const leg = (side: number): [THREE.Group, THREE.Group] => {
    const hp = grp(0, side * 0.24 * w * s, 0); hips.add(hp);
    const thighMat = o.pants ? mat(o.shorts) : skin;
    hp.add(part(G.limb, thighMat, 0.36 * w * s, 1.45 * s, 0.38 * w * s));
    if (!o.pants) hp.add(part(G.limb, mat(o.shorts), 0.44 * w * s, 0.85 * s, 0.46 * w * s, 0.05)); // shorts leg
    const kn = grp(-1.45 * s); hp.add(kn);
    const shinMat = o.pants ? mat(o.shorts) : look.legSleeve ? mat('#151515', 0.6) : skin;
    kn.add(part(G.limb, shinMat, 0.28 * s, 1.4 * s, 0.3 * s));
    if (look.kneeSleeve && !o.pants) kn.add(part(G.limb, mat('#202020', 0.6), 0.33 * s, 0.4 * s, 0.35 * s, 0.1));
    if (!o.pants) kn.add(part(G.limb, mat(o.sock, 0.9), 0.29 * s, (look.sockHeight ? 0.6 : 0.25) * s, 0.31 * s, -1.4 * s + (look.sockHeight ? 0.6 : 0.25) * s));
    const shoe = part(G.shoe, mat(o.shoe, 0.5), 0.34 * s, 0.24 * s, 0.75 * s, -1.47 * s);
    shoe.position.z = 0.15 * s; kn.add(shoe);
    return [hp, kn];
  };
  const [hipL, knL] = leg(1), [hipR, knR] = leg(-1);
  return { root, hips, spine, head, shL, shR, elL, elR, hipL, hipR, knL, knR, scale: s, pelvisY };
}

/** Player outfit from a school uniform. */
export function playerOutfit(s: School, u: UniformColors, num: number, last: string, shoe: number): Outfit {
  const t = jerseyTexture(s, u, num, last, s.uniforms.template);
  return { kind: 'player', top: new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 }), shorts: u.body, sock: shade(u.body, 0.6), shoe: SHOE[shoe % SHOE.length], sleeves: false, pants: false };
}

let refTop: THREE.Material | null = null;
/** Official's striped shirt, black pants. */
export function officialOutfit(): Outfit {
  if (!refTop) {
    const c = document.createElement('canvas'); c.width = 64; c.height = 64; const g = c.getContext('2d')!;
    for (let x = 0; x < 64; x += 16) { g.fillStyle = '#f4f4f4'; g.fillRect(x, 0, 8, 64); g.fillStyle = '#111'; g.fillRect(x + 8, 0, 8, 64); }
    const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.repeat.set(3, 1); t.colorSpace = THREE.SRGBColorSpace;
    refTop = new THREE.MeshStandardMaterial({ map: t, roughness: 0.85 });
  }
  return { kind: 'official', top: refTop, shorts: '#111111', sock: '#111', shoe: '#111111', sleeves: true, pants: true };
}
/** Coach: polo or quarter-zip in school colours, slacks. */
export function coachOutfit(s: School, alt: boolean): Outfit {
  return { kind: 'coach', top: mat(alt ? s.colors.secondary : shade(s.colors.primary, -0.1), 0.85), shorts: '#2a2a2e', sock: '#222', shoe: '#1a1a1a', sleeves: true, pants: true };
}
/** Student manager: team T-shirt, track pants. */
export function managerOutfit(s: School): Outfit {
  return { kind: 'manager', top: mat(s.colors.primary, 0.9), shorts: '#3a3a3e', sock: '#eee', shoe: '#f0f0f0', sleeves: false, pants: true };
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Per-rig animation memory (smoothing). */
export interface AnimState { lean: number; crouch: number; armL: number; armR: number; t: number; prevAct: string }
export const newAnim = (): AnimState => ({ lean: 0, crouch: 0, armL: 0, armR: 0, t: 0, prevAct: '' });

/**
 * Poses a rig from a match player: run cycle scaled by speed, defensive stance, dribble arm
 * synced to the ball, jump shot, layup, block, pass, box-out, sitting on the bench.
 */
export function poseRig(r: Rig, p: MP, a: AnimState, dt: number, defending: boolean, hasBall: boolean, ballY: number): void {
  const sp = Math.hypot(p.vx, p.vz);
  const s = r.scale;
  r.root.position.set(p.x, p.y, p.z);
  r.root.rotation.y = Math.PI / 2 - p.face;
  // Relative movement direction (for slides / backpedal).
  const fx = Math.cos(p.face), fz = Math.sin(p.face);
  const fwd = sp > 0.1 ? (p.vx * fx + p.vz * fz) / sp : 1;
  const side = sp > 0.1 ? (p.vx * -fz + p.vz * fx) / sp : 0;
  const act = p.act;
  if (act !== a.prevAct) { a.prevAct = act; }
  a.t += dt;
  // Targets.
  let crouch = 0, lean = 0;
  let shLx = 0, shRx = 0, shLz = 0.08, shRz = -0.08, elL = -0.25, elR = -0.25;
  let hipLx = 0, hipRx = 0, knL = 0, knR = 0, spineY = 0;
  const ph = p.runPhase * Math.PI * 2;
  const stride = Math.min(1, sp / 14);
  const sliding = defending && sp > 1 && Math.abs(side) > 0.6;
  if (sp > 0.6 && act !== 'sit' && act !== 'shoot' && act !== 'layup' && act !== 'dunk' && act !== 'jump' && act !== 'block') {
    if (sliding) {
      // Defensive slide: wide base, low, legs push laterally.
      crouch = 0.55; const k = Math.sin(ph * 1.2);
      hipLx = -0.35; hipRx = -0.35; knL = 0.7; knR = 0.7;
      r.hipL.rotation.z = 0.25 + k * 0.18 * Math.sign(side); r.hipR.rotation.z = -0.25 + k * 0.18 * Math.sign(side);
      shLz = 0.9; shRz = -0.9; elL = -0.3; elR = -0.3; shLx = -0.4; shRx = -0.4;
    } else {
      const dirS = fwd < -0.3 ? -0.6 : 1;
      const amp = 0.25 + stride * 0.6;
      hipLx = Math.sin(ph) * amp * dirS; hipRx = -Math.sin(ph) * amp * dirS;
      knL = Math.max(0, -Math.cos(ph)) * (0.4 + stride * 1.1) + 0.1; knR = Math.max(0, Math.cos(ph)) * (0.4 + stride * 1.1) + 0.1;
      shLx = -Math.sin(ph) * amp * 0.9; shRx = Math.sin(ph) * amp * 0.9; elL = -0.5 - stride * 0.7; elR = -0.5 - stride * 0.7;
      lean = 0.08 + stride * 0.22 * dirS; crouch = 0.1 + stride * 0.15;
      r.hipL.rotation.z = 0; r.hipR.rotation.z = 0;
    }
  } else { r.hipL.rotation.z = 0.05; r.hipR.rotation.z = -0.05; }
  if (defending && (act === 'idle' || act === 'move') && !sliding) {
    crouch = Math.max(crouch, 0.45); hipLx = Math.min(hipLx, -0.3); hipRx = Math.min(hipRx, -0.3); knL = Math.max(knL, 0.6); knR = Math.max(knR, 0.6);
    shLz = 0.75; shRz = -0.75; shLx = -0.5; shRx = -0.3; elL = -0.4; elR = -0.4;
  }
  const handR = p.hand > 0; // dribbling hand (right = -x side in rig space)
  if (hasBall && (act === 'dribble' || act === 'idle' || act === 'move')) {
    const db = Math.max(0, Math.min(1, ballY / (p.heightFt * 0.47)));
    if (handR) { shRx = -0.3 - db * 0.4; elR = -0.4 - db * 0.6; shRz = -0.25; } else { shLx = -0.3 - db * 0.4; elL = -0.4 - db * 0.6; shLz = 0.25; }
    crouch = Math.max(crouch, 0.3); lean = Math.max(lean, 0.15);
    if (p.move === 'spin') spineY = Math.sin(Math.max(0, p.moveT) / 0.4 * Math.PI) * 1.2;
  }
  const t = p.actDur > 0 ? Math.min(1, p.actT / p.actDur) : 0;
  switch (act) {
    case 'shoot': case 'ft': {
      // Gather (dip) -> rise -> release -> follow through.
      const dip = t < 0.3 ? t / 0.3 : Math.max(0, 1 - (t - 0.3) / 0.2);
      crouch = 0.35 * dip; knL = knR = 0.6 * dip; hipLx = hipRx = -0.35 * dip;
      const up = Math.min(1, Math.max(0, (t - 0.15) / 0.5));
      shRx = shLx = lerp(-0.6, -2.7, up); elR = lerp(-1.6, t > 0.75 ? -0.1 : -1.3, up); elL = lerp(-1.6, -1.0, up);
      shLz = 0.25; shRz = -0.1;
      break;
    }
    case 'layup': case 'dunk': {
      const up = Math.min(1, t * 1.6);
      if (handR) { shRx = -2.9 * up; elR = -0.2; shLx = -1.0; elL = -1.1; } else { shLx = -2.9 * up; elL = -0.2; shRx = -1.0; elR = -1.1; }
      hipLx = -1.1 * up; knL = 1.4 * up; hipRx = 0.2; knR = 0.3; lean = 0.05;
      break;
    }
    case 'block': case 'jump': {
      shLx = shRx = -2.9; elL = elR = -0.1; shLz = 0.25; shRz = -0.25; knL = knR = 0.4 * (p.y > 0.2 ? 1 : 0);
      break;
    }
    case 'pass': { const k = Math.sin(t * Math.PI); shLx = shRx = -1.3 - k * 0.2; elL = elR = -1.2 + k * 1.1; lean = 0.15 + k * 0.1; break; }
    case 'catch': { shLx = shRx = -1.25; elL = elR = -0.6; shLz = 0.35; shRz = -0.35; break; }
    case 'inbound': { shLx = shRx = -2.8; elL = elR = -0.7; break; }
    case 'steal': { const k = Math.sin(t * Math.PI); if (handR) { shRx = -1.4 * k - 0.2; elR = -0.2; } else { shLx = -1.4 * k - 0.2; elL = -0.2; } lean = 0.35 * k; crouch = 0.4; break; }
    case 'screen': { crouch = 0.25; shLx = shRx = -0.35; shLz = 0.15; shRz = -0.15; elL = elR = -2.1; hipLx = hipRx = -0.15; knL = knR = 0.3; break; }
    case 'boxout': { crouch = 0.5; hipLx = hipRx = -0.4; knL = knR = 0.8; shLz = 1.1; shRz = -1.1; elL = elR = -0.9; lean = -0.15; break; }
    case 'stumble': { lean = 0.5 * Math.sin(t * Math.PI); shLz = 1.2; shRz = -1.2; break; }
    case 'celebrate': { shLx = -2.9; shRx = -0.5 + Math.sin(a.t * 12) * 0.5; elL = -0.2; break; }
    case 'dejected': { lean = 0.35; shLx = shRx = 0.1; elL = elR = -0.1; spineY = 0; break; }
    case 'huddle': { lean = 0.3; shLz = 0.5; shRz = -0.5; shLx = shRx = -0.7; elL = elR = -0.3; break; }
    case 'sit': {
      hipLx = hipRx = -1.55; knL = knR = 1.5; shLx = shRx = -0.5; elL = elR = -0.9; lean = 0.15;
      r.hips.position.y = r.pelvisY * 0.5; break;
    }
    default: break;
  }
  if (act !== 'sit') r.hips.position.y = r.pelvisY * (1 - crouch * 0.18);
  // Smooth.
  const k = 1 - Math.exp(-dt * 14);
  a.lean = lerp(a.lean, lean, k); a.crouch = lerp(a.crouch, crouch, k);
  r.spine.rotation.x = a.lean; r.spine.rotation.y = spineY;
  const sm = (o: THREE.Object3D, axis: 'x' | 'z', v: number): void => { o.rotation[axis] = lerp(o.rotation[axis], v, k); };
  sm(r.shL, 'x', shLx); sm(r.shR, 'x', shRx); sm(r.shL, 'z', shLz); sm(r.shR, 'z', shRz);
  sm(r.elL, 'x', elL); sm(r.elR, 'x', elR);
  sm(r.hipL, 'x', hipLx); sm(r.hipR, 'x', hipRx); sm(r.knL, 'x', knL); sm(r.knR, 'x', knR);
  void s;
}

/**
 * Simple stand/walk pose for non-player figures (officials, coaches, managers, cheerleaders).
 * `mode`: 0 stand, 1 walk/run, 2 signal (arm up), 3 clap, 4 sit, 5 point.
 */
export function poseSimple(r: Rig, x: number, z: number, face: number, speed: number, phase: number, mode: number, dt: number): void {
  r.root.position.set(x, 0, z); r.root.rotation.y = Math.PI / 2 - face;
  const ph = phase * Math.PI * 2, amp = Math.min(0.8, speed / 12);
  const k = 1 - Math.exp(-dt * 10);
  const set = (o: THREE.Object3D, axis: 'x' | 'z', v: number): void => { o.rotation[axis] = lerp(o.rotation[axis], v, k); };
  let shL = -Math.sin(ph) * amp, shR = Math.sin(ph) * amp, elL = -0.3 - amp * 0.6, elR = elL;
  let hipL = Math.sin(ph) * amp, hipR = -Math.sin(ph) * amp, knL = Math.max(0, -Math.cos(ph)) * amp * 1.4, knR = Math.max(0, Math.cos(ph)) * amp * 1.4;
  r.hips.position.y = r.pelvisY;
  if (mode === 2) { shR = -3.0; elR = -0.05; }
  if (mode === 3) { const c = Math.abs(Math.sin(phase * 20)); shL = shR = -1.2; elL = elR = -1.4; set(r.shL, 'z', -0.4 - c * 0.3); set(r.shR, 'z', 0.4 + c * 0.3); }
  if (mode === 5) { shR = -1.55; elR = 0; }
  if (mode === 4) { hipL = hipR = -1.55; knL = knR = 1.5; r.hips.position.y = r.pelvisY * 0.5; }
  if (mode !== 3) { set(r.shL, 'z', 0.08); set(r.shR, 'z', -0.08); }
  set(r.shL, 'x', shL); set(r.shR, 'x', shR); set(r.elL, 'x', elL); set(r.elR, 'x', elR);
  set(r.hipL, 'x', hipL); set(r.hipR, 'x', hipR); set(r.knL, 'x', knL); set(r.knR, 'x', knR);
}
