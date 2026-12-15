// Builds the game's animation clips (and, before round 5, its human models) from Quaternius' CC0 kits.
// The bodies, hair and crowd now come from tools/humans/build-mh.mjs (MakeHuman, CC0); this script
// is still how anims_a.glb and anims_b.glb are made, and it made tools/humans/reference_rig.glb.
//
//   node tools/build-humans.mjs --ubc "<Universal Base Characters[Standard] folder>" \
//        --ual1 <UAL1.glb> --ual2 <UAL2.glb> [--out assets/models]
//
// Inputs (all CC0 1.0, "Models by @Quaternius", see assets/provenance.yaml for where each came from):
//   Universal Base Characters [Standard]: two rigged bodies, eight hair/brow meshes rigged to the head.
//   Universal Animation Library 1 and 2: 254 clips on the same 65-bone skeleton.
// Outputs, all meshopt-compressed GLB:
//   human_male.glb, human_female.glb  bodies with eyes and brows, 512px base colour
//   human_hair.glb                    one scene per hairstyle
//   human_crowd.glb                   simplified bodies and hair for the instanced crowd
//   anims_a.glb, anims_b.glb          only the clips the game uses (CLIPS below), no meshes
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { prune, dedup, resample, quantize, simplify, weld, meshopt, mergeDocuments } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { join } from 'node:path';
import { mkdirSync, existsSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const UBC = arg('ubc'), UAL1 = arg('ual1'), UAL2 = arg('ual2'), OUT = arg('out', 'assets/models');
if (!UBC || !UAL1 || !UAL2) { console.error('usage: --ubc <dir> --ual1 <glb> --ual2 <glb> [--out dir]'); process.exit(1); }
mkdirSync(OUT, { recursive: true });

/** Clips kept from each library. Anything not listed is dropped. */
const CLIPS = {
  a: ['Idle_Loop', 'Idle_Tired_Loop', 'Idle_LookAround_Loop', 'Idle_Talking_Loop', 'Walk_Loop', 'Walk_Formal_Loop',
    'Jog_Fwd_Loop', 'Jog_Bwd_Loop', 'Jog_Left_Loop', 'Jog_Right_Loop', 'Jog_Fwd_L_Loop', 'Jog_Fwd_R_Loop',
    'Jog_Bwd_L_Loop', 'Jog_Bwd_R_Loop', 'Jog_Fwd_LeanL_Loop', 'Jog_Fwd_LeanR_Loop', 'Sprint_Loop', 'Sprint_Enter', 'Sprint_Exit',
    'Crouch_Idle_Loop', 'Crouch_Fwd_Loop', 'Crouch_Bwd_Loop', 'Crouch_Left_Loop', 'Crouch_Right_Loop',
    'Crouch_Fwd_L_Loop', 'Crouch_Fwd_R_Loop', 'Crouch_Bwd_L_Loop', 'Crouch_Bwd_R_Loop', 'Crouch_Enter', 'Crouch_Exit',
    'Dodge_Left', 'Dodge_Right', 'Jump_Start', 'Jump_Loop', 'Jump_Land', 'Turn90_L', 'Turn90_R',
    'Hit_Chest', 'Hit_Shoulder_L', 'Hit_Shoulder_R', 'Hit_Stomach', 'Push_Enter', 'Punch_Jab', 'Interact', 'PickUp_Kneeling',
    'Celebration', 'Dance_Loop', 'Crying', 'Counter_Give', 'Counter_Show',
    'Sitting_Idle_Loop', 'Sitting_Idle02_Loop', 'Sitting_Idle03_Loop', 'Sitting_Nodding_Loop', 'Sitting_Talking_Loop',
    'Sitting_Enter', 'Sitting_Exit', 'GroundSit_Idle_Loop', 'Spell_Simple_Shoot', 'Spell_Double_Shoot_Loop'],
  b: ['Idle_FoldArms_Loop', 'Idle_No_Loop', 'Idle_Rail_Call', 'Idle_Rail_Loop', 'Idle_TalkingPhone_Loop',
    'Walk_Bwd_Loop', 'Walk_L_Loop', 'Walk_R_Loop', 'Walk_Fwd_L_Loop', 'Walk_Fwd_R_Loop', 'Walk_Bwd_L_Loop', 'Walk_Bwd_R_Loop',
    'OverhandThrow', 'Surprise', 'Yes', 'DoubleJump', 'Hit_Knockback', 'KipUp', 'Turn180_L', 'Turn180_R',
    'LiftAir', 'Consume', 'Slide_Start'],
};
/** Bones whose translation tracks are kept; every other translation and every scale track is dropped. */
const KEEP_TRANSLATION = new Set(['pelvis']);

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': (await import('meshoptimizer')).MeshoptDecoder,
});
await MeshoptEncoder.ready; await MeshoptSimplifier.ready;

/** Reads a .gltf whose image names may carry a stray "_png" (the kit's mirrors differ); falls back to the plain name. */
async function readGltf(path) {
  if (!path.endsWith('.gltf')) return io.read(path);
  const json = JSON.parse(readFileSync(path, 'utf8')), dir = dirname(path), resources = {};
  for (const img of json.images || []) {
    if (!existsSync(join(dir, img.uri))) img.uri = img.uri.replace('_png.png', '.png');
    resources[img.uri] = new Uint8Array(readFileSync(join(dir, img.uri)));
  }
  for (const b of json.buffers || []) resources[b.uri] = new Uint8Array(readFileSync(join(dir, b.uri)));
  return io.readJSON({ json, resources });
}

/** Shrinks every texture to `size` px JPEG (PNG kept for textures with alpha). Normal and roughness maps are removed. */
async function shrinkTextures(doc, size) {
  for (const mat of doc.getRoot().listMaterials()) {
    mat.setNormalTexture(null); mat.setMetallicRoughnessTexture(null); mat.setOcclusionTexture(null);
    mat.setMetallicFactor(0); mat.setRoughnessFactor(0.8);
  }
  await doc.transform(prune());
  for (const tex of doc.getRoot().listTextures()) {
    const img = sharp(Buffer.from(tex.getImage())).resize(size, size, { fit: 'fill' });
    const meta = await sharp(Buffer.from(tex.getImage())).metadata();
    if (meta.hasAlpha) tex.setImage(new Uint8Array(await img.png().toBuffer())).setMimeType('image/png').setURI('');
    else tex.setImage(new Uint8Array(await img.jpeg({ quality: 82 }).toBuffer())).setMimeType('image/jpeg').setURI('');
  }
}

/** Drops vertex attributes the game never reads. */
function stripAttributes(doc) {
  for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
    for (const sem of prim.listSemantics()) if (!['POSITION', 'NORMAL', 'TEXCOORD_0', 'JOINTS_0', 'WEIGHTS_0'].includes(sem)) prim.setAttribute(sem, null);
  }
}

/** Disposes an animation with its samplers and their accessors (dispose() alone leaves them orphaned). */
function disposeAnimation(anim) {
  for (const s of anim.listSamplers()) { const i = s.getInput(), o = s.getOutput(); s.dispose(); if (i && !i.listParents().some((p) => p.propertyType !== 'Root')) i.dispose(); if (o && !o.listParents().some((p) => p.propertyType !== 'Root')) o.dispose(); }
  for (const c of anim.listChannels()) c.dispose();
  anim.dispose();
}

async function finish(doc, file) {
  await doc.transform(prune(), dedup());
  const [main, ...extra] = doc.getRoot().listBuffers();
  for (const a of doc.getRoot().listAccessors()) a.setBuffer(main);
  for (const b of extra) b.dispose();
  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'high', quantizePosition: 14, quantizeNormal: 8, quantizeTexcoord: 12 }));
  await io.write(join(OUT, file), doc);
  console.log('wrote', file);
}

const bodyPath = (g) => join(UBC, 'Base Characters', 'Godot - UE', `Superhero_${g}_FullBody.gltf`);
const skinTex = { Male: 'T_Superhero_Male_Ligh.png', Female: 'T_Superhero_Female_Light_BaseColor.png' };

// --- bodies ------------------------------------------------------------------------------------------
for (const g of ['Male', 'Female']) {
  const doc = await readGltf(bodyPath(g));
  stripAttributes(doc);
  // swap the dark preset texture for the light one: the game tints skin per character at runtime
  const light = await sharp(join(UBC, 'Base Characters', 'Textures', skinTex[g])).toBuffer();
  for (const tex of doc.getRoot().listTextures()) if (/Superhero/.test(tex.getURI()) && /Dark/.test(tex.getURI())) tex.setImage(new Uint8Array(light));
  await shrinkTextures(doc, 512);
  await finish(doc, `human_${g.toLowerCase()}.glb`);
}

// --- hair --------------------------------------------------------------------------------------------
const HAIRS = ['Hair_Buzzed', 'Hair_SimpleParted', 'Hair_Long', 'Hair_Buns', 'Hair_BuzzedFemale', 'Hair_Beard'];
const hairDir = join(UBC, 'Hairstyles', 'Rigged to Head Bone', 'glTF (Godot -Unreal)');
let hairDoc = null;
for (const h of HAIRS) {
  const d = await readGltf(join(hairDir, h + '.gltf'));
  d.getRoot().listScenes()[0].setName(h);
  if (!hairDoc) hairDoc = d; else mergeDocuments(hairDoc, d);
}
stripAttributes(hairDoc);
await shrinkTextures(hairDoc, 256);
await finish(hairDoc, 'human_hair.glb');

// --- crowd LOD ---------------------------------------------------------------------------------------
{
  const crowd = await readGltf(bodyPath('Male'));
  crowd.getRoot().listScenes()[0].setName('Male');
  mergeDocuments(crowd, await readGltf(bodyPath('Female')));
  crowd.getRoot().listScenes()[1].setName('Female');
  for (const h of ['Hair_Buzzed', 'Hair_SimpleParted', 'Hair_Long', 'Hair_Buns']) {
    const d = await readGltf(join(hairDir, h + '.gltf')); d.getRoot().listScenes()[0].setName(h); mergeDocuments(crowd, d);
  }
  // eyes and brows are invisible at crowd distance
  for (const node of crowd.getRoot().listNodes()) if (/^(Eyes|Eyebrows)$/.test(node.getName())) { node.getMesh()?.dispose(); node.dispose(); }
  for (const mat of crowd.getRoot().listMaterials()) { mat.setBaseColorTexture(null); }
  stripAttributes(crowd);
  for (const mesh of crowd.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) p.setAttribute('TEXCOORD_0', null);
  await crowd.transform(prune(), weld(), simplify({ simplifier: MeshoptSimplifier, ratio: 0.12, error: 0.004, lockBorder: false }));
  await shrinkTextures(crowd, 64);
  await finish(crowd, 'human_crowd.glb');
}

// --- animation clips ---------------------------------------------------------------------------------
for (const [key, file] of [['a', UAL1], ['b', UAL2]]) {
  const doc = await io.read(file);
  const keep = new Set(CLIPS[key]);
  for (const anim of doc.getRoot().listAnimations()) {
    if (!keep.has(anim.getName())) { disposeAnimation(anim); continue; }
    for (const ch of anim.listChannels()) {
      const path = ch.getTargetPath(), node = ch.getTargetNode();
      if (path === 'scale' || (path === 'translation' && !KEEP_TRANSLATION.has(node?.getName()))) {
        const smp = ch.getSampler(); ch.dispose();
        if (smp) { const o = smp.getOutput(); smp.dispose(); if (o && !o.listParents().some((p) => p.propertyType !== 'Root')) o.dispose(); }
      }
    }
  }
  const missing = [...keep].filter((n) => !doc.getRoot().listAnimations().some((a) => a.getName() === n));
  if (missing.length) throw new Error('clips not found in ' + file + ': ' + missing.join(', '));
  for (const node of doc.getRoot().listNodes()) if (node.getMesh()) { node.getMesh().dispose(); node.setMesh(null); node.setSkin(null); }
  for (const s of doc.getRoot().listSkins()) s.dispose();
  await doc.transform(prune({ keepLeaves: true }), resample({ tolerance: 5e-4 }), prune({ keepLeaves: true }));
  await finish(doc, `anims_${key}.glb`);
}
