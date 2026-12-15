// ?scene=humans: a lineup of the skinned characters, for checking models, garments, skin and
// hair tints and clips by eye (and for the QA screenshots). Not reachable from the menus.
// ?close=1 frames the first three players; ?face=N (0-6) frames one person's head and shoulders.
import * as THREE from 'three';
import { school } from '../data/db';
import type { MP } from '../match/types';
import { Human, type HumanLib, type HumanSpec, clothMaterial } from './humans';
import { fabricNormal, jerseyWrap, refWrap, shortsWrap } from './uniforms';

/** Builds the preview and returns a per-frame function. `clip` (from ?clip=) overrides the poses. */
export function humanPreview(renderer: THREE.WebGLRenderer, L: HumanLib, clip: string | null): (dt: number) => void {
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#2a2d33');
  const cam = new THREE.PerspectiveCamera(30, renderer.domElement.width / renderer.domElement.height, 0.5, 400);
  const qs = new URLSearchParams(location.search);
  const close = qs.get('close') === '1', face = qs.get('face');
  if (face !== null) { const fx = (Number(face) - 3) * 4.2; cam.fov = 14; cam.updateProjectionMatrix(); cam.position.set(fx + 0.6, 6.1, 9); cam.lookAt(fx, 5.6, 0); }
  else if (close) { cam.position.set(-7.4, 5.2, 14); cam.lookAt(-7.4, 4.4, 0); } else { cam.position.set(0, 7, 36); cam.lookAt(0, 3.6, 0); }
  scene.add(new THREE.HemisphereLight('#ffffff', '#554433', 1.4));
  const sun = new THREE.DirectionalLight('#ffffff', 2.2); sun.position.set(6, 20, 14); sun.castShadow = true; scene.add(sun);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(80, 40), new THREE.MeshStandardMaterial({ color: '#c89a5e', roughness: 0.6 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  renderer.shadowMap.enabled = true;
  const gw = school('glenbard-west'), lt = school('lyons-township');
  const kit = (s: typeof gw, home: boolean, num: number, last: string): HumanSpec['wear'] => {
    const u = home ? s.uniforms.home : s.uniforms.away;
    return [
      { g: 'tank', m: clothMaterial(jerseyWrap(s, u, num, last), 0.75, fabricNormal()) }, { g: 'shorts', m: clothMaterial(shortsWrap(s, u, num), 0.75, fabricNormal()) },
      { g: 'socksHigh', m: clothMaterial('#f2f2f2', 0.95) }, { g: 'shoes', m: clothMaterial(num % 2 ? '#111111' : '#f4f4f4', 0.5) },
    ];
  };
  const specs: (HumanSpec & { label: string })[] = [
    { label: 'guard', gender: 'male', heightFt: 5.9, build: 0.97, body: 'lean', skin: 1, hair: 1, hairColor: 1, wear: kit(gw, true, 3, 'Novak') },
    { label: 'wing', gender: 'male', heightFt: 6.4, build: 1.0, body: 'lean', skin: 5, hair: 2, hairColor: 0, wear: [...kit(gw, true, 24, 'Okafor'), { g: 'sleeveL', m: clothMaterial('#151515', 0.6) }] },
    { label: 'big', gender: 'male', heightFt: 6.9, build: 1.04, body: 'athletic', skin: 3, hair: 0, hairColor: 0, wear: [...kit(lt, false, 44, 'Brandt'), { g: 'kneePad', m: clothMaterial('#202020', 0.6) }] },
    { label: 'forward', gender: 'male', heightFt: 6.6, build: 1.0, body: 'athletic', skin: 7, hair: 4, hairColor: 0, wear: [...kit(lt, false, 12, 'Ramirez'), { g: 'headband', m: clothMaterial('#ffffff', 0.9) }] },
    { label: 'official', gender: 'male', heightFt: 6.0, build: 1.1, skin: 2, hair: 2, hairColor: 5, beard: true, wear: [{ g: 'tee', m: clothMaterial(refWrap()) }, { g: 'pants', m: clothMaterial('#141414', 0.8) }, { g: 'shoes', m: clothMaterial('#0d0d0d', 0.4) }] },
    { label: 'coach', gender: 'female', heightFt: 5.6, build: 0.95, skin: 4, hair: 5, hairColor: 2, wear: [{ g: 'longsleeve', m: clothMaterial(gw.colors.primary, 0.85) }, { g: 'pants', m: clothMaterial('#2a2a2e', 0.8) }, { g: 'shoes', m: clothMaterial('#1a1a1a', 0.5) }] },
    { label: 'fan', gender: 'female', heightFt: 5.4, build: 0.9, skin: 0, hair: 4, hairColor: 4, wear: [{ g: 'tee', m: clothMaterial('#ffffff', 0.9) }, { g: 'jeans', m: clothMaterial('#3b4f78', 0.9) }, { g: 'shoes', m: clothMaterial('#eeeeee', 0.5) }] },
  ];
  const people = specs.map((s, i) => { const h = new Human(L, s); h.root.position.x = (i - (specs.length - 1) / 2) * 4.2; scene.add(h.root); return h; });
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.39, 20, 14), new THREE.MeshStandardMaterial({ color: '#d0641f', roughness: 0.6 }));
  scene.add(ball);
  const acts = ['dribble', 'shoot', 'idle', 'block', 'idle', 'idle', 'idle'] as const;
  let t = 0;
  return (dt: number) => {
    t += dt;
    people.forEach((h, i) => {
      const x = (i - (people.length - 1) / 2) * 4.2;
      if (i >= 4) { h.poseExtra(x, 0, Math.PI / 2, 0, i === 4 ? 2 : i === 5 ? 6 : 3, dt, i); return; }
      const p = { x, z: 0, y: 0, vx: 0, vz: 0, face: Math.PI / 2, act: clip ? 'idle' : acts[i], actT: (t % 1.2), actDur: 1.2, hand: 1, move: null, moveT: 0, energy: 1, heightFt: h.heightFt, p: {} } as unknown as MP;
      const ph = (t * 1.9) % 1, by = 0.39 + (h.heightFt * 0.47 - 0.39) * Math.abs(Math.cos(Math.PI * ph));
      const bx = x - 0.85, bz = 0.6;
      const ctx = { defending: i === 2, hasBall: i <= 1, ball: { x: i === 0 ? bx : x + 0.1, y: i === 0 ? by : h.heightFt * 1.05, z: i === 0 ? bz : 0.35, vx: 0, vy: 0, vz: 0, mode: 'held' }, rim: { x: 0, y: 10, z: 20 }, idx: i };
      if (i === 0) ball.position.set(bx, by, bz);
      if (clip) (h as unknown as { play(n: string): void }).play(clip);
      h.posePlayer(p, ctx, dt);
    });
    renderer.render(scene, cam);
  };
}
