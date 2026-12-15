// Crowd. Two looks:
//  - people (default): baked human poses from crowd_humans.ts, one InstancedMesh per body type
//    and pose, each fan in their own clothes and skin and hair colours;
//  - figures (low quality, or if the models failed to load): capsule bodies and sphere heads.
// Fans sit, nod, talk, stand, clap, jump and throw their arms up depending on excitement, the
// student section's chant and free throws (it waves at the visiting shooter). The student section
// holds signs. The presenter feeds it events; it never touches the match.
import * as THREE from 'three';
import type { School } from '../data/db';
import { makeRng, type Rng } from '../core/rng';
import type { Seat } from './gym';
import type { HumanLib } from './humans';
import { CROWD_TYPES, POSE, POSE_COUNT, SITTING, SIT_HEIGHT_FT, crowdGeometries, crowdMaterial } from './crowd_humans';

/** Student-section themes (the shirt colours the section wears). */
export type CrowdTheme = 'school-colors' | 'white-out' | 'black-out' | 'pink-out' | 'hawaiian' | 'neon' | 'jersey' | 'pajama';
export const THEMES: CrowdTheme[] = ['school-colors', 'white-out', 'black-out', 'pink-out', 'hawaiian', 'neon', 'jersey', 'pajama'];

const SKIN = ['#e9c3a6', '#ddb08e', '#d39e78', '#b98058', '#986142', '#7a4a30', '#5a3522', '#3f2418'];
const HAIR = ['#16110e', '#3a2616', '#6b4a2b', '#a47a48', '#d6b77c', '#8a8a8a', '#16110e', '#3a2616'];
const PANTS = ['#2b3a55', '#3b4f78', '#1d1d1f', '#4a4a4f', '#6b5b45', '#2c2c38', '#7d8aa0'];

/** Crowd instance set with a per-frame animation. */
export class Crowd {
  readonly group = new THREE.Group();
  private seats: Seat[]; private phase: Float32Array; private standBias: Float32Array; private kind: Uint8Array;
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private v = new THREE.Vector3(); private sc = new THREE.Vector3(1, 1, 1);
  private eul = new THREE.Euler();
  /** Overall excitement 0..1 (decays). */
  excite = 0.2;
  /** Home-side boost: home sections react to home scores, away to away. */
  homeExcite = 0; awayExcite = 0;
  /** Student-section chant: 0 none, else the clap tempo in beats per second. */
  chantBps = 0;
  /** Waving arms at a visiting free-throw shooter. */
  distract = false;
  private t = 0;
  readonly count: number;
  /** Fans closer than `clearR` to this point are hidden so the camera never films the back of a head. */
  clearX = 0; clearY = -999; clearZ = 0; clearR = 9;
  /** 'people' or 'figures' (see the header). */
  readonly look: 'people' | 'figures';
  // figures
  private bodies: THREE.InstancedMesh | null = null; private heads: THREE.InstancedMesh | null = null;
  // people
  private type!: Uint8Array; private colors!: Float32Array; private scale!: Float32Array;
  private poseMeshes: THREE.InstancedMesh[][] = [];
  private signs: { mesh: THREE.Object3D; seat: number }[] = [];

  /**
   * @param fill attendance 0..1 (empty seats are skipped)
   * @param density quality setting 0..2 (thins the crowd at low quality)
   * @param lib the human models; null draws figures
   */
  constructor(seatsIn: Seat[], home: School, away: School, theme: CrowdTheme, fill: number, density: number, seed: number, lib: HumanLib | null = null) {
    const rng: Rng = makeRng(seed);
    const keepStudents = Math.min(1, fill + 0.25);
    const thin = density === 0 ? 0.45 : density === 1 ? 0.93 : 1;
    this.seats = seatsIn.filter(s => rng() < (s.section === 'student' || s.section === 'awayStudent' ? keepStudents : s.section === 'away' ? fill * 0.75 : fill) * thin);
    const n = this.count = this.seats.length;
    this.phase = new Float32Array(n); this.standBias = new Float32Array(n); this.kind = new Uint8Array(n);
    const themeCol = (): string => {
      switch (theme) {
        case 'white-out': return rng() < 0.9 ? '#f4f4f4' : home.colors.primary;
        case 'black-out': return rng() < 0.9 ? '#141414' : '#2a2a2a';
        case 'pink-out': return rng() < 0.85 ? (rng() < 0.5 ? '#ff6fb5' : '#ff9fcf') : '#ffffff';
        case 'hawaiian': return ['#ff7b39', '#2ec4b6', '#ffd23f', '#e71d36', '#3dd65b'][Math.floor(rng() * 5)];
        case 'neon': return ['#39ff14', '#ff073a', '#fff01f', '#0ff0fc', '#fe4164'][Math.floor(rng() * 5)];
        case 'pajama': return ['#8fb8de', '#f2c6de', '#c9e4ca', '#f9f7c9', '#7a6c9b'][Math.floor(rng() * 5)];
        case 'jersey': return rng() < 0.5 ? home.colors.primary : rng() < 0.5 ? home.colors.secondary : '#f4f4f4';
        default: return rng() < 0.7 ? home.colors.primary : home.colors.secondary;
      }
    };
    const casual = ['#3a4a5e', '#6b6b6b', '#2f3b2f', '#7a2d2d', '#d8d2c4', '#24324a', '#5a4632', '#1d1d1d', '#9aa6b2'];
    const shirts: string[] = [];
    for (let i = 0; i < n; i++) {
      const s = this.seats[i];
      this.phase[i] = rng() * Math.PI * 2;
      this.standBias[i] = s.section === 'student' || s.section === 'awayStudent' ? 0.85 + rng() * 0.15 : rng() * 0.5;
      this.kind[i] = s.section === 'student' ? 0 : s.section === 'home' || s.section === 'band' ? 1 : s.section === 'away' || s.section === 'awayStudent' ? 2 : 3;
      let shirt: string;
      if (s.section === 'student') shirt = themeCol();
      else if (s.section === 'band') shirt = rng() < 0.85 ? home.colors.primary : '#111';
      else if (s.section === 'home') shirt = rng() < 0.45 ? home.colors.primary : rng() < 0.3 ? home.colors.secondary : casual[Math.floor(rng() * casual.length)];
      else if (s.section === 'awayStudent') shirt = rng() < 0.8 ? away.colors.primary : '#f4f4f4';
      else if (s.section === 'away') shirt = rng() < 0.55 ? away.colors.primary : rng() < 0.3 ? away.colors.secondary : casual[Math.floor(rng() * casual.length)];
      else shirt = casual[Math.floor(rng() * casual.length)];
      shirts.push(shirt);
    }
    this.look = lib ? 'people' : 'figures'; // low density thins the people, it does not swap them for figures
    if (this.look === 'people') this.buildPeople(lib!, shirts, theme, home, away, rng);
    else this.buildFigures(shirts, rng);
    this.update(0, 0);
  }

  private buildFigures(shirts: string[], rng: Rng): void {
    const n = this.count, col = new THREE.Color();
    const bodyGeo = new THREE.CapsuleGeometry(0.62, 1.5, 3, 8); bodyGeo.translate(0, 1.4, 0);
    const headGeo = new THREE.SphereGeometry(0.42, 8, 6); headGeo.translate(0, 3.0, 0);
    this.bodies = new THREE.InstancedMesh(bodyGeo, new THREE.MeshStandardMaterial({ roughness: 0.9 }), Math.max(1, n));
    this.heads = new THREE.InstancedMesh(headGeo, new THREE.MeshStandardMaterial({ roughness: 0.8 }), Math.max(1, n));
    for (let i = 0; i < n; i++) {
      col.set(shirts[i]).offsetHSL(0, 0, (rng() - 0.5) * 0.06); this.bodies.setColorAt(i, col);
      col.set(SKIN[Math.floor(rng() * SKIN.length)]); this.heads.setColorAt(i, col);
    }
    this.bodies.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.heads.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.bodies, this.heads);
  }

  private buildPeople(L: HumanLib, shirts: string[], theme: CrowdTheme, home: School, away: School, rng: Rng): void {
    const n = this.count, geos = crowdGeometries(L), mat = crowdMaterial();
    this.type = new Uint8Array(n); this.colors = new Float32Array(n * 13); this.scale = new Float32Array(n);
    const perType = new Array(CROWD_TYPES.length).fill(0);
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const female = rng() < 0.5;
      // Six body types: two of each gender's short styles plus a long-haired male and a parted-hair female.
      const r3 = rng();
      const t = female ? (r3 < 0.36 ? 2 : r3 < 0.7 ? 3 : 5) : (r3 < 0.4 ? 0 : r3 < 0.8 ? 1 : 4);
      this.type[i] = t; perType[t]++;
      const o = i * 13;
      c.set(shirts[i]).offsetHSL(0, 0, (rng() - 0.5) * 0.06); c.toArray(this.colors, o);
      // Student themes dress the whole outfit (white-out pants are light, pajama pants match).
      const st = this.kind[i] === 0;
      const pants = st && theme === 'white-out' && rng() < 0.4 ? '#e8e8e8' : st && theme === 'pajama' ? shirts[i] : st && theme === 'black-out' ? '#151515' : PANTS[Math.floor(rng() * PANTS.length)];
      c.set(pants); c.toArray(this.colors, o + 3);
      c.set(SKIN[Math.floor(rng() * SKIN.length)]); c.toArray(this.colors, o + 6);
      c.set(HAIR[Math.floor(rng() * HAIR.length)]); c.toArray(this.colors, o + 9);
      this.colors[o + 12] = rng() < (st ? 0.35 : 0.55) ? 1 : 0; // long sleeves / hoodie
      this.scale[i] = (st ? 0.93 : 0.95) + rng() * 0.12 - (female ? 0.04 : 0);
    }
    this.poseMeshes = CROWD_TYPES.map((_, t) => {
      const meshes: THREE.InstancedMesh[] = [];
      for (let p = 0; p < POSE_COUNT; p++) {
        const cap = Math.max(1, perType[t]);
        const g = geos[t][p].clone();
        for (const [name, size] of [['iShirt', 3], ['iPants', 3], ['iSkin', 3], ['iHair', 3], ['iLong', 1]] as const) {
          const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * size), size); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, a);
        }
        const im = new THREE.InstancedMesh(g, mat, cap);
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.count = 0; im.frustumCulled = false;
        this.group.add(im); meshes.push(im);
      }
      return meshes;
    });
    // Signs: a few students hold them up.
    const words = signWords(home, away);
    let k = 0;
    for (let i = 0; i < n && this.signs.length < 18; i++) {
      if (this.kind[i] !== 0 || rng() > 0.07) continue;
      const mesh = board(new THREE.PlaneGeometry(4.2, 2.1), signTexture(words[k++ % words.length], home, rng));
      this.group.add(mesh); this.signs.push({ mesh, seat: i });
    }
    // Front row of the student section: one big letter board per fan, spelling the mascot.
    const word = (home.mascot.replace(/[^A-Za-z]/g, '').length <= 10 ? home.mascot : home.name.split(/\s+/)[0]).replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 10);
    const front: number[] = [];
    for (let i = 0; i < n; i++) if (this.kind[i] === 0 && this.seats[i].row === 0) front.push(i);
    if (front.length >= word.length && word.length >= 3) {
      // Order along the viewer's right as seen from the floor (the board faces the court).
      const f0 = this.seats[front[0]].face, rx = Math.cos(f0), rz = -Math.sin(f0);
      front.sort((a, b) => (this.seats[a].x * rx + this.seats[a].z * rz) - (this.seats[b].x * rx + this.seats[b].z * rz));
      const start = Math.floor((front.length - word.length) / 2);
      const bg = home.colors.primary.toLowerCase() === '#ffffff' ? home.colors.secondary : home.colors.primary;
      const order = [...word];
      order.forEach((ch, k) => {
        const mesh = board(new THREE.PlaneGeometry(1.6, 2.0), letterTexture(ch, bg));
        this.group.add(mesh); this.letters.push({ mesh, seat: front[start + k] });
      });
    }
  }
  private letters: { mesh: THREE.Object3D; seat: number }[] = [];

  /** Home fans' dismay (hands on heads) 0..1, decays. */
  shock = 0;
  /** Student section taunting a visiting miss (pointing) 0..1, decays. */
  taunt = 0;
  /** Phones up (a dunk, a big moment) 0..1, decays. */
  phones = 0;
  private tension = 0;

  /** A missed shot: a home miss late in a close game stuns the home side; a visiting miss gets pointed at. */
  onMiss(team: 0 | 1, tension: number): void {
    if (team === 0 && tension > 0.35) this.shock = Math.min(1, this.shock + 0.8);
    if (team === 1) this.taunt = Math.min(1, this.taunt + 0.7);
  }
  /** A dunk or a huge play: phones come out. */
  onHighlight(): void { this.phones = 1; }

  /** Feeds a scoring reaction: team 0 home, 1 away; size 0..1. */
  react(team: 0 | 1, size: number): void {
    if (team === 0) this.homeExcite = Math.min(1, this.homeExcite + size); else this.awayExcite = Math.min(1, this.awayExcite + size);
    this.excite = Math.min(1, this.excite + size * 0.5);
  }

  /** Animates all instances; `tension` raises the baseline late in close games. */
  update(dt: number, tension: number): void {
    this.t += dt;
    const decay = Math.exp(-dt * 0.45);
    this.homeExcite *= decay; this.awayExcite *= decay;
    const fast = Math.exp(-dt * 0.9);
    this.shock *= fast; this.taunt *= fast; this.phones *= Math.exp(-dt * 0.35); this.tension = tension;
    this.excite = Math.max(0.15 + tension * 0.5, this.excite * decay);
    if (this.look === 'people') this.updatePeople(); else this.updateFigures();
  }

  /** Excitement felt by fan i. */
  private exOf(i: number): number {
    const kd = this.kind[i];
    return kd === 2 ? this.awayExcite : kd === 3 ? this.excite * 0.6 : Math.max(this.homeExcite, kd === 0 ? 0.35 : 0) + this.excite * 0.4;
  }
  private hidden(s: Seat): boolean {
    const cx = s.x - this.clearX, cy = s.y - this.clearY, cz = s.z - this.clearZ;
    return cx * cx + cy * cy + cz * cz < this.clearR * this.clearR;
  }

  private updateFigures(): void {
    const n = this.count, t = this.t, bodies = this.bodies!, heads = this.heads!;
    for (let i = 0; i < n; i++) {
      const s = this.seats[i], kd = this.kind[i];
      if (this.hidden(s)) { this.m.makeScale(0, 0, 0); bodies.setMatrixAt(i, this.m); heads.setMatrixAt(i, this.m); continue; }
      const ex = this.exOf(i);
      const stand = Math.min(1, Math.max(0, this.standBias[i] * (kd === 0 ? 1 : 0.4) + ex - 0.25));
      const bounce = ex > 0.55 ? Math.max(0, Math.sin(t * 9 + this.phase[i])) * 0.6 * ex : 0;
      const sway = Math.sin(t * 1.3 + this.phase[i]) * 0.06 * (0.4 + ex);
      const y = s.y - 1.2 + stand * 1.0 + bounce;
      this.v.set(s.x, y, s.z);
      this.eul.set(sway, s.face, sway * 0.5); this.q.setFromEuler(this.eul);
      this.sc.set(1, 0.72 + stand * 0.28, 1);
      this.m.compose(this.v, this.q, this.sc);
      bodies.setMatrixAt(i, this.m);
      this.sc.set(1, 1, 1); this.v.y = y - (1 - (0.72 + stand * 0.28)) * 3.0; this.m.compose(this.v, this.q, this.sc);
      heads.setMatrixAt(i, this.m);
    }
    bodies.instanceMatrix.needsUpdate = true; heads.instanceMatrix.needsUpdate = true;
  }

  private warm = 0;
  /** Picks each fan's pose for this frame and packs the instance buffers. */
  private updatePeople(): void {
    const n = this.count, t = this.t;
    for (const ms of this.poseMeshes) for (const im of ms) im.count = 0;
    const beat = this.chantBps > 0 ? Math.floor(t * this.chantBps * 2) % 2 : -1;
    for (let i = 0; i < n; i++) {
      const s = this.seats[i], kd = this.kind[i];
      if (this.hidden(s)) continue;
      const ex = this.exOf(i), ph = this.phase[i];
      const standing = kd === 0 ? this.standBias[i] > 0.3 : this.standBias[i] * 0.4 + ex > 0.75;
      let pose: number; let hop = 0;
      const r1 = (ph * 5.3) % 1; // per-fan fixed random 0..1
      if (standing) {
        // The student section's wave at a visiting free-throw shooter travels along the rows.
        if (kd === 0 && this.distract) pose = r1 < 0.15 ? POSE.armsUp : Math.sin(t * 2.4 + s.x * 0.06) > 0 ? POSE.waveL : POSE.waveR;
        else if (this.shock > 0.3 && kd !== 2 && r1 < 0.45 * this.shock) pose = POSE.handsOnHead;
        else if (this.taunt > 0.3 && kd === 0 && r1 < 0.5 * this.taunt) pose = POSE.point;
        else if (this.phones > 0.2 && r1 > 1 - 0.12 * this.phones) pose = POSE.phone;
        else if (ex > 0.7) { pose = Math.sin(t * 6 + ph) > -0.2 ? POSE.armsUp : POSE.fist; hop = Math.max(0, Math.sin(t * 8.5 + ph)) * 0.9 * ex; }
        else if (kd === 0 && beat >= 0) pose = beat ? POSE.clapA : POSE.clapB;
        else if (ex > 0.5) pose = Math.floor(t * 4.6 + ph) % 2 ? POSE.clapA : POSE.clapB;
        else if (kd === 0 && s.row === 0) pose = POSE.rail;
        else pose = (ph * 10) % 3 < 1 ? POSE.standTalk : POSE.stand;
      } else {
        if (this.shock > 0.3 && kd !== 2 && r1 < 0.35 * this.shock) pose = POSE.handsOnHead;
        else if (ex > 0.45 && (ph * 7) % 2 < 1.3) pose = Math.floor(t * 4.2 + ph) % 2 ? POSE.sitClapA : POSE.sitClapB;
        else if (this.tension > 0.5 && r1 < 0.55) pose = POSE.sitTense;
        else { const r = (ph * 13 + Math.floor(t / 7 + ph)) % 5; pose = r < 2.6 ? POSE.sit : r < 3.8 ? POSE.sitNod : POSE.sitTalk; }
      }
      const sitting = SITTING.has(pose);
      const sway = Math.sin(t * 1.3 + ph) * 0.04 * (0.4 + ex);
      const y = (sitting ? s.y - SIT_HEIGHT_FT : s.y - 0.9) + hop;
      const sc = this.scale[i];
      this.v.set(s.x, y, s.z); this.eul.set(sway, s.face + Math.sin(ph * 3) * 0.25, 0); this.q.setFromEuler(this.eul);
      this.sc.set(sc, sc, sc);
      this.m.compose(this.v, this.q, this.sc);
      const im = this.poseMeshes[this.type[i]][pose], k = im.count++;
      im.setMatrixAt(k, this.m);
      const g = im.geometry, o = i * 13;
      (g.attributes.iShirt.array as Float32Array).set(this.colors.subarray(o, o + 3), k * 3);
      (g.attributes.iPants.array as Float32Array).set(this.colors.subarray(o + 3, o + 6), k * 3);
      (g.attributes.iSkin.array as Float32Array).set(this.colors.subarray(o + 6, o + 9), k * 3);
      (g.attributes.iHair.array as Float32Array).set(this.colors.subarray(o + 9, o + 12), k * 3);
      (g.attributes.iLong.array as Float32Array)[k] = this.colors[o + 12];
    }
    // Warm-up: for the first frames draw every pose mesh at least once (one zero-size instance), so
    // its geometry and shader are on the GPU before the first big cheer instead of hitching then.
    if (this.warm < 3) {
      this.warm++;
      this.m.makeScale(0, 0, 0);
      for (const ms of this.poseMeshes) for (const im of ms) if (!im.count) { im.count = 1; im.setMatrixAt(0, this.m); }
    }
    for (const ms of this.poseMeshes) for (const im of ms) {
      if (!im.count) continue;
      im.instanceMatrix.needsUpdate = true;
      for (const a of ['iShirt', 'iPants', 'iSkin', 'iHair', 'iLong']) (im.geometry.attributes[a] as THREE.InstancedBufferAttribute).needsUpdate = true;
    }
    // Signs ride above their holder's head, higher and shaking when the place is loud.
    for (const sg of this.signs) {
      const s = this.seats[sg.seat], ex = this.exOf(sg.seat);
      sg.mesh.visible = !this.hidden(s);
      const up = ex > 0.6 || this.distract ? 7.6 : 5.9;
      const sh = ex > 0.6 ? Math.sin(t * 10 + this.phase[sg.seat]) * 0.12 : 0;
      sg.mesh.position.set(s.x + Math.sin(s.face) * 0.6, s.y - 0.9 + up, s.z + Math.cos(s.face) * 0.6);
      sg.mesh.rotation.set(0, s.face, sh);
    }
    // Letter boards: chest high normally, straight up over their heads when the place is loud.
    for (const lb of this.letters) {
      const s = this.seats[lb.seat], ex = this.exOf(lb.seat);
      lb.mesh.visible = !this.hidden(s);
      const loud = ex > 0.55 || this.distract || this.taunt > 0.4;
      const up = loud ? 6.6 + Math.max(0, Math.sin(t * 7 + this.phase[lb.seat])) * 0.5 : 3.9;
      lb.mesh.position.set(s.x + Math.sin(s.face) * 0.9, s.y - 0.9 + up, s.z + Math.cos(s.face) * 0.9);
      lb.mesh.rotation.set(0, s.face, 0);
    }
  }
}

const boardBack = new THREE.MeshLambertMaterial({ color: '#e9e4d8' });
/** A hand-held board: printed on the front, plain card on the back (never a mirrored word). */
function board(geo: THREE.PlaneGeometry, front: THREE.Texture): THREE.Object3D {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: front })));
  const back = new THREE.Mesh(geo, boardBack); back.rotation.y = Math.PI; g.add(back);
  return g;
}

/** One big letter on a board (original lettering in a system font). */
function letterTexture(ch: string, bg: string): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 128; c.height = 160; const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 128, 160);
  g.fillStyle = bg; g.fillRect(6, 6, 116, 148);
  g.fillStyle = '#ffffff'; g.font = '900 120px "Arial Black", Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(ch, 64, 86);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Original sign slogans; the school's own name and mascot fill some of them in. */
function signWords(home: School, away: School): string[] {
  const m = home.mascot.toUpperCase(), ab = home.name.split(/\s+/).map(w => w[0]).join('').toUpperCase();
  return ['DEFENSE!', `${m} NATION`, 'OUR HOUSE', `ROLL ${ab}`, 'LOUD HOUSE', 'WE BELIEVE', `BEAT ${away.mascot.toUpperCase()}`, 'SCOREBOARD', `${home.city.toUpperCase()} STAND UP`, 'STATE BOUND?', '#1 FANS', 'D-FENSE'];
}

function signTexture(word: string, home: School, rng: Rng): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128; const g = c.getContext('2d')!;
  const bgs = ['#ffffff', home.colors.primary, '#fff27a', home.colors.secondary];
  const bg = bgs[Math.floor(rng() * bgs.length)];
  g.fillStyle = bg; g.fillRect(0, 0, 256, 128);
  g.strokeStyle = '#111'; g.lineWidth = 6; g.strokeRect(3, 3, 250, 122);
  const ink = new THREE.Color(bg).getHSL({ h: 0, s: 0, l: 0 }).l > 0.55 ? (bg === home.colors.primary ? '#111' : home.colors.primary === '#ffffff' ? '#111' : home.colors.primary) : '#ffffff';
  g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle';
  // Long phrases wrap to two lines; every line is measured and squeezed to fit inside the border.
  const sp = word.indexOf(' ', Math.floor(word.length / 2) - 3);
  const lines = word.length > 10 && sp > 0 ? [word.slice(0, sp), word.slice(sp + 1)] : [word];
  const size = lines.length > 1 ? 44 : 54;
  g.font = `900 ${size}px "Arial Black", Impact, sans-serif`;
  lines.forEach((ln, i) => g.fillText(ln, 128, lines.length > 1 ? 40 + i * 48 : 66, 228));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
