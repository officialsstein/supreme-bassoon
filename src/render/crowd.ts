// Crowd: every seat is an instance of one low-poly body (InstancedMesh), coloured by section
// (student-section theme, home colours, visitors, families, band). Fans stand, sway, jump
// and wave depending on excitement, which the presenter feeds from match events.
import * as THREE from 'three';
import type { School } from '../data/db';
import { makeRng, type Rng } from '../core/rng';
import type { Seat } from './gym';

/** Student-section themes (the shirt colours the section wears). */
export type CrowdTheme = 'school-colors' | 'white-out' | 'black-out' | 'pink-out' | 'hawaiian' | 'neon' | 'jersey' | 'pajama';
export const THEMES: CrowdTheme[] = ['school-colors', 'white-out', 'black-out', 'pink-out', 'hawaiian', 'neon', 'jersey', 'pajama'];

const SKIN = ['#f3d6c2', '#e8bfa0', '#d6a27c', '#b97f57', '#8d5a3b', '#6b4329', '#4b2e1d'];

/** Crowd instance set with a per-frame animation. */
export class Crowd {
  readonly group = new THREE.Group();
  private bodies: THREE.InstancedMesh; private heads: THREE.InstancedMesh;
  private seats: Seat[]; private phase: Float32Array; private standBias: Float32Array; private kind: Uint8Array;
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private v = new THREE.Vector3(); private sc = new THREE.Vector3(1, 1, 1);
  private eul = new THREE.Euler();
  /** Overall excitement 0..1 (decays). */
  excite = 0.2;
  /** Home-side boost: home sections react to home scores, away to away. */
  homeExcite = 0; awayExcite = 0;
  private t = 0;
  readonly count: number;
  /** Fans closer than `clearR` to this point are hidden so the camera never films the back of a head. */
  clearX = 0; clearY = -999; clearZ = 0; clearR = 9;

  /**
   * @param fill attendance 0..1 (empty seats are skipped)
   * @param density quality setting 0..2 (thins the crowd at low quality)
   */
  constructor(seatsIn: Seat[], home: School, away: School, theme: CrowdTheme, fill: number, density: number, seed: number) {
    const rng: Rng = makeRng(seed);
    const keepStudents = Math.min(1, fill + 0.25);
    const thin = density === 0 ? 0.45 : density === 1 ? 0.8 : 1;
    this.seats = seatsIn.filter(s => rng() < (s.section === 'student' ? keepStudents : s.section === 'away' ? fill * 0.75 : fill) * thin);
    const n = this.count = this.seats.length;
    const bodyGeo = new THREE.CapsuleGeometry(0.62, 1.5, 3, 8); bodyGeo.translate(0, 1.4, 0);
    const headGeo = new THREE.SphereGeometry(0.42, 8, 6); headGeo.translate(0, 3.0, 0);
    this.bodies = new THREE.InstancedMesh(bodyGeo, new THREE.MeshStandardMaterial({ roughness: 0.9 }), Math.max(1, n));
    this.heads = new THREE.InstancedMesh(headGeo, new THREE.MeshStandardMaterial({ roughness: 0.8 }), Math.max(1, n));
    this.phase = new Float32Array(n); this.standBias = new Float32Array(n); this.kind = new Uint8Array(n);
    const col = new THREE.Color();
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
    for (let i = 0; i < n; i++) {
      const s = this.seats[i];
      this.phase[i] = rng() * Math.PI * 2;
      this.standBias[i] = s.section === 'student' ? 0.85 + rng() * 0.15 : rng() * 0.5;
      this.kind[i] = s.section === 'student' ? 0 : s.section === 'home' || s.section === 'band' ? 1 : s.section === 'away' ? 2 : 3;
      let shirt: string;
      if (s.section === 'student') shirt = themeCol();
      else if (s.section === 'band') shirt = rng() < 0.85 ? home.colors.primary : '#111';
      else if (s.section === 'home') shirt = rng() < 0.45 ? home.colors.primary : rng() < 0.3 ? home.colors.secondary : casual[Math.floor(rng() * casual.length)];
      else if (s.section === 'away') shirt = rng() < 0.55 ? away.colors.primary : rng() < 0.3 ? away.colors.secondary : casual[Math.floor(rng() * casual.length)];
      else shirt = casual[Math.floor(rng() * casual.length)];
      col.set(shirt).offsetHSL(0, 0, (rng() - 0.5) * 0.06);
      this.bodies.setColorAt(i, col);
      col.set(SKIN[Math.floor(rng() * SKIN.length)]); this.heads.setColorAt(i, col);
    }
    this.bodies.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.heads.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.bodies, this.heads);
    this.update(0, 0);
  }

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
    this.excite = Math.max(0.15 + tension * 0.5, this.excite * decay);
    const n = this.count, t = this.t;
    for (let i = 0; i < n; i++) {
      const s = this.seats[i], kd = this.kind[i];
      const cx = s.x - this.clearX, cy = s.y - this.clearY, cz = s.z - this.clearZ;
      if (cx * cx + cy * cy + cz * cz < this.clearR * this.clearR) { this.m.makeScale(0, 0, 0); this.bodies.setMatrixAt(i, this.m); this.heads.setMatrixAt(i, this.m); continue; }
      const ex = kd === 2 ? this.awayExcite : kd === 3 ? this.excite * 0.6 : Math.max(this.homeExcite, kd === 0 ? 0.35 : 0) + this.excite * 0.4;
      const stand = Math.min(1, Math.max(0, this.standBias[i] * (kd === 0 ? 1 : 0.4) + ex - 0.25));
      const bounce = ex > 0.55 ? Math.max(0, Math.sin(t * 9 + this.phase[i])) * 0.6 * ex : 0;
      const sway = Math.sin(t * 1.3 + this.phase[i]) * 0.06 * (0.4 + ex);
      const y = s.y - 1.2 + stand * 1.0 + bounce;
      this.v.set(s.x, y, s.z);
      this.eul.set(sway, s.face, sway * 0.5); this.q.setFromEuler(this.eul);
      this.sc.set(1, 0.72 + stand * 0.28, 1);
      this.m.compose(this.v, this.q, this.sc);
      this.bodies.setMatrixAt(i, this.m);
      this.sc.set(1, 1, 1); this.v.y = y - (1 - (0.72 + stand * 0.28)) * 3.0; this.m.compose(this.v, this.q, this.sc);
      this.heads.setMatrixAt(i, this.m);
    }
    this.bodies.instanceMatrix.needsUpdate = true; this.heads.instanceMatrix.needsUpdate = true;
  }
}
