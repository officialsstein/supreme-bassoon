// Human crowd: the simplified CC0 MakeHuman bodies (mh_crowd.glb) are posed with library clips plus arm
// IK, then baked into static meshes, one per pose and body type. Each pose is an InstancedMesh;
// every frame each fan is drawn with the pose that fits what they are doing (sitting, nodding,
// standing, clapping in two beats, arms up, jumping, leaning on the rail). Clothing and skin are
// per-fan colours chosen in the shader from a per-vertex body region, so two thousand fans cost
// a few dozen draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { type HumanLib, M2FT, mainMesh, solveTwoBone } from './humans';

/** Body regions painted per fan. */
export const REGION = { skin: 0, shirt: 1, pants: 2, hair: 3, shoes: 4, sleeve: 5 } as const;

/** One body type: gender plus hairstyle, baked in every pose. */
export interface CrowdType { gender: 'Male' | 'Female'; hair: string }
export const CROWD_TYPES: CrowdType[] = [
  { gender: 'Male', hair: 'Hair_Buzzed' }, { gender: 'Male', hair: 'Hair_SimpleParted' },
  { gender: 'Female', hair: 'Hair_Long' }, { gender: 'Female', hair: 'Hair_Buns' },
  { gender: 'Male', hair: 'Hair_Long' }, { gender: 'Female', hair: 'Hair_SimpleParted' },
];

/** A crowd pose: the clip and time to sample, plus optional arm targets (metres, figure space). */
interface PoseDef { clip: string; t: number; arms?: { l?: [number, number, number]; r?: [number, number, number] } }
/** Pose ids, in the order the crowd uses them. Poses up to sitTense... see `SITTING`. */
export const POSE = {
  sit: 0, sitNod: 1, sitTalk: 2, sitClapA: 3, sitClapB: 4, stand: 5, clapA: 6, clapB: 7, armsUp: 8, fist: 9, rail: 10, standTalk: 11,
  point: 12, handsOnHead: 13, phone: 14, waveL: 15, waveR: 16, sitTense: 17,
} as const;
/** Poses in which the fan sits (their y offset differs). */
export const SITTING = new Set<number>([POSE.sit, POSE.sitNod, POSE.sitTalk, POSE.sitClapA, POSE.sitClapB, POSE.sitTense]);
const POSES: PoseDef[] = [
  { clip: 'Sitting_Idle_Loop', t: 0.3 },
  { clip: 'Sitting_Nodding_Loop', t: 1.1 },
  { clip: 'Sitting_Talking_Loop', t: 0.8 },
  { clip: 'Sitting_Idle_Loop', t: 0.3, arms: { l: [0.1, 0.95, 0.38], r: [-0.1, 0.95, 0.38] } },
  { clip: 'Sitting_Idle_Loop', t: 0.3, arms: { l: [0.025, 0.97, 0.36], r: [-0.025, 0.97, 0.36] } },
  { clip: 'Idle_Loop', t: 0.5 },
  { clip: 'Idle_Loop', t: 0.5, arms: { l: [0.12, 1.32, 0.36], r: [-0.12, 1.32, 0.36] } },
  { clip: 'Idle_Loop', t: 0.5, arms: { l: [0.025, 1.34, 0.34], r: [-0.025, 1.34, 0.34] } },
  { clip: 'Idle_Loop', t: 0.5, arms: { l: [0.32, 2.25, 0.12], r: [-0.32, 2.25, 0.12] } },
  { clip: 'Idle_Loop', t: 0.5, arms: { l: [0.25, 1.0, 0.1], r: [-0.18, 2.2, 0.2] } },
  { clip: 'Idle_Rail_Loop', t: 0.6 },
  { clip: 'Idle_Talking_Loop', t: 1.0 },
  // Pointing at the court (a visiting miss), hands on head (a home miss late), phone up (filming a
  // dunk), the student section's side-to-side wave at a visiting free-throw shooter, and leaning in
  // with elbows on knees in a tense finish.
  { clip: 'Idle_Loop', t: 0.5, arms: { r: [-0.18, 1.62, 0.75] } },
  { clip: 'Idle_Loop', t: 0.5, arms: { l: [0.1, 1.78, 0.06], r: [-0.1, 1.78, 0.06] } },
  { clip: 'Idle_Loop', t: 0.5, arms: { r: [-0.06, 1.58, 0.4], l: [0.12, 1.2, 0.25] } },
  { clip: 'Idle_Loop', t: 0.5, arms: { l: [0.62, 2.0, 0.12], r: [0.08, 2.22, 0.12] } },
  { clip: 'Idle_Loop', t: 0.5, arms: { l: [-0.08, 2.22, 0.12], r: [-0.62, 2.0, 0.12] } },
  { clip: 'Sitting_Idle_Loop', t: 0.3, arms: { l: [0.1, 0.78, 0.46], r: [-0.1, 0.78, 0.46] } },
];
export const POSE_COUNT = POSES.length;
/** Height (feet) of the seat surface above the feet in the sitting clips. */
export const SIT_HEIGHT_FT = 1.5;

function findIn(model: THREE.Object3D, n: string): THREE.Object3D | undefined {
  return model.getObjectByName(n) ?? model.getObjectByName(n.replace(/_\d+$/, ''));
}

/** Bakes one body type in one pose: merged body+hair, feet at y=0, facing +z, in feet. */
function bake(L: HumanLib, type: CrowdType, pose: PoseDef): THREE.BufferGeometry {
  const src = L.crowd.scenes.find((s) => s.name === type.gender)!;
  const model = SkeletonUtils.clone(src);
  // Bones of later skeletons in a merged file carry loader suffixes ("pelvis_1"); the clips use plain names.
  const known = new Set((L.clips.get('Idle_Loop')?.tracks ?? []).map((tr) => tr.name.split('.')[0]));
  model.traverse((o) => { const b = o.name.replace(/_\d+$/, ''); if (!known.has(o.name) && known.has(b)) o.name = b; });
  model.updateMatrixWorld(true);
  const body = mainMesh(model);
  // Regions from the rest pose (before the clip moves anything).
  const rest = new Float32Array(body.geometry.attributes.position.count * 3); const v = new THREE.Vector3();
  let h = 0;
  for (let i = 0; i < rest.length / 3; i++) { body.getVertexPosition(i, v).applyMatrix4(body.matrixWorld); rest.set([v.x, v.y, v.z], i * 3); h = Math.max(h, v.y); }
  const hairScene = L.crowd.scenes.find((s) => s.name === type.hair);
  let hair: THREE.SkinnedMesh | null = L.hair.get(type.hair) ?? null;
  hairScene?.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) hair = o as THREE.SkinnedMesh; });
  let hairMesh: THREE.SkinnedMesh | null = null;
  if (hair) {
    const hs = hair as THREE.SkinnedMesh;
    hairMesh = new THREE.SkinnedMesh(hs.geometry, hs.material);
    model.add(hairMesh);
    hairMesh.bind(new THREE.Skeleton(hs.skeleton.bones.map((b) => (findIn(model, b.name) as THREE.Bone) ?? b), hs.skeleton.boneInverses), hs.bindMatrix);
  }
  const mixer = new THREE.AnimationMixer(model);
  const clip = L.clips.get(pose.clip);
  if (clip) { mixer.clipAction(clip).play(); mixer.setTime(pose.t); }
  model.updateMatrixWorld(true);
  if (pose.arms) {
    const B = (n: string): THREE.Object3D => findIn(model, n)!;
    for (const [side, tgt] of [['l', pose.arms.l], ['r', pose.arms.r]] as const) {
      if (!tgt) continue;
      const pole = new THREE.Vector3(side === 'l' ? 1 : -1, 0.8, -0.6);
      solveTwoBone(B('upperarm_' + side), B('lowerarm_' + side), B('hand_' + side), new THREE.Vector3(...tgt), pole, 1);
    }
  }
  const out: THREE.BufferGeometry[] = [];
  for (const [mesh, isHair] of [[body, false], [hairMesh, true]] as const) {
    if (!mesh) continue;
    const n = mesh.geometry.attributes.position.count;
    const pos = new Float32Array(n * 3), region = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).multiplyScalar(M2FT);
      pos.set([v.x, v.y, v.z], i * 3);
      if (isHair) { region[i] = REGION.hair; continue; }
      const x = rest[i * 3], y = rest[i * 3 + 1], ax = Math.abs(x);
      region[i] = y < 0.052 * h ? REGION.shoes
        : y < 0.575 * h && ax < 0.3 ? REGION.pants
          : y > 0.545 * h && y < 0.845 * h && ax < 0.36 && !(y > 0.815 * h && ax < 0.075) ? REGION.shirt
            : y > 0.68 * h && ax >= 0.36 && ax < 0.69 ? REGION.sleeve : REGION.skin;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('region', new THREE.BufferAttribute(region, 1));
    g.setIndex(mesh.geometry.index ? Array.from(mesh.geometry.index.array) : null);
    out.push(g);
  }
  mixer.stopAllAction();
  const merged = mergeGeometries(out)!;
  merged.computeVertexNormals();
  return merged;
}

/** Per-type, per-pose baked geometries (cached on the library). */
const baked = new WeakMap<HumanLib, THREE.BufferGeometry[][]>();
export function crowdGeometries(L: HumanLib): THREE.BufferGeometry[][] {
  let b = baked.get(L);
  if (!b) { b = CROWD_TYPES.map((t) => POSES.map((p) => bake(L, t, p))); baked.set(L, b); }
  return b;
}

/**
 * The crowd material: Lambert, colour chosen per vertex from the fan's four instance colours
 * (shirt, pants, skin, hair) by the vertex's body region. Sleeves take the shirt colour when the
 * fan wears long sleeves (aLong = 1), else skin.
 */
export function crowdMaterial(): THREE.Material {
  const m = new THREE.MeshLambertMaterial({ color: '#ffffff' });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute float region; attribute vec3 iShirt; attribute vec3 iPants; attribute vec3 iSkin; attribute vec3 iHair; attribute float iLong;
varying vec3 vFan;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
float r = region;
vFan = r < 0.5 ? iSkin : r < 1.5 ? iShirt : r < 2.5 ? iPants : r < 3.5 ? iHair : r < 4.5 ? vec3(0.85) * (0.3 + 0.7 * step(0.5, iLong)) + 0.05 : mix(iSkin, iShirt, iLong);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFan;')
      .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( diffuse * vFan, opacity );');
  };
  m.customProgramCacheKey = () => 'crowd-fan';
  return m;
}
