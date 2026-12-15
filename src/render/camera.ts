// Camera modes: broadcast (high sideline, follows play), 2K-style (lower, closer, tilted toward
// the attacking basket), baseline, livestream (fixed high corner, like a school stream),
// courtside, player-lock and a free debug camera. Replays reuse these modes on recorded frames.
import * as THREE from 'three';
import { COURT } from '../match/court';

export type CamMode = 'broadcast' | 'sideline2k' | 'baseline' | 'livestream' | 'courtside' | 'player' | 'free';
export const CAM_MODES: { id: CamMode; label: string }[] = [
  { id: 'broadcast', label: 'Broadcast' }, { id: 'sideline2k', label: '2K Sideline' }, { id: 'baseline', label: 'Baseline' },
  { id: 'livestream', label: 'Livestream (fixed)' }, { id: 'courtside', label: 'Courtside' }, { id: 'player', label: 'Player lock' },
  { id: 'free', label: 'Free (debug)' },
];

/** What the camera follows this frame. */
export interface CamTarget { ballX: number; ballY: number; ballZ: number; focusX: number; focusZ: number; attackDir: number; px: number; pz: number; pface: number }

/** Smoothed camera rig. */
export class CameraRig {
  readonly cam: THREE.PerspectiveCamera;
  mode: CamMode = 'broadcast';
  zoom = 1; height = 1;
  private look = new THREE.Vector3(); private pos = new THREE.Vector3();
  private tPos = new THREE.Vector3(); private tLook = new THREE.Vector3();
  private shake = 0;
  free = { x: 0, y: 30, z: -60, yaw: 0, pitch: -0.35 };
  /** Room limits so cameras stay inside the gym and above the stands. */
  room = { halfL: 80, halfW: 70, H: 60, standTop: 20, standBack: 50 };

  constructor(aspect: number) {
    this.cam = new THREE.PerspectiveCamera(38, aspect, 0.5, 900);
    this.pos.set(0, 40, -80); this.look.set(0, 4, 0);
    this.cam.position.copy(this.pos); this.cam.lookAt(this.look);
  }

  /** Adds a short shake (dunks). */
  kick(a: number): void { this.shake = Math.max(this.shake, a); }

  /** Yaw of the camera's forward direction on the floor (for stick-to-court mapping). */
  yaw(): number { const d = new THREE.Vector3(); this.cam.getWorldDirection(d); return Math.atan2(d.z, d.x); }

  /** Updates position from the target; `snap` skips smoothing (cuts). */
  update(t: CamTarget, dt: number, snap = false): void {
    const fx = THREE.MathUtils.clamp(t.focusX * 0.75 + t.ballX * 0.25, -30, 30);
    const z = this.zoom, h = this.height;
    let fov = 38;
    switch (this.mode) {
      case 'broadcast': {
        const r = this.room;
        const bz = Math.min((COURT.halfWid + 52) * z, r.halfW - 3);
        this.tPos.set(fx * 0.85, Math.min(Math.max(34 * h, r.standTop + 9), r.H - 5), -bz);
        this.tLook.set(fx, 3, t.focusZ * 0.25 + 3);
        fov = 29; break;
      }
      case 'sideline2k': {
        const lead = t.attackDir * 7;
        this.tPos.set(fx * 0.8 - lead * 0.6, Math.min(16 * h, this.room.H - 5), -Math.min((COURT.halfWid + 21) * z, this.room.halfW - 3));
        this.tLook.set(fx + lead, 4, t.focusZ * 0.3 + 2);
        fov = 44; break;
      }
      case 'baseline': {
        const end = -t.attackDir;
        this.tPos.set(end * Math.min((COURT.halfLen + 24) * z, this.room.halfL - 3), 17 * h, t.focusZ * 0.35);
        this.tLook.set(t.attackDir * 14, 5, t.focusZ * 0.5);
        fov = 50; break;
      }
      case 'livestream': {
        this.tPos.set(-COURT.halfLen - 4, Math.min(Math.max(30, this.room.standTop + 7), this.room.H - 5), -Math.min(COURT.halfWid + 26, this.room.halfW - 3));
        this.tLook.set(fx * 0.6, 2, 0);
        fov = 40; break;
      }
      case 'courtside': {
        this.tPos.set(fx * 0.6, 5.5, -COURT.halfWid - 7);
        this.tLook.set(fx, 6, t.focusZ * 0.4);
        fov = 62; break;
      }
      case 'player': {
        const bx = Math.cos(t.pface), bz = Math.sin(t.pface);
        this.tPos.set(t.px - bx * 18, 11 * h, t.pz - bz * 18);
        this.tLook.set(t.px + bx * 10, 5, t.pz + bz * 10);
        fov = 55; break;
      }
      case 'free': {
        const f = this.free;
        this.tPos.set(f.x, f.y, f.z);
        // Aim 30 ft out, so easing between two looks turns the view instead of swinging it.
        this.tLook.set(f.x + Math.cos(f.yaw) * Math.cos(f.pitch) * 30, f.y + Math.sin(f.pitch) * 30, f.z + Math.sin(f.yaw) * Math.cos(f.pitch) * 30);
        fov = 55; break;
      }
    }
    const k = snap ? 1 : 1 - Math.exp(-dt * (this.mode === 'livestream' ? 1.2 : 3.2));
    this.pos.lerp(this.tPos, k); this.look.lerp(this.tLook, k);
    this.cam.position.copy(this.pos);
    if (this.shake > 0.001) {
      this.cam.position.x += (Math.random() - 0.5) * this.shake; this.cam.position.y += (Math.random() - 0.5) * this.shake;
      this.shake *= Math.exp(-dt * 8);
    }
    if (Math.abs(this.cam.fov - fov) > 0.05) { this.cam.fov += (fov - this.cam.fov) * (snap ? 1 : Math.min(1, dt * 4)); this.cam.updateProjectionMatrix(); }
    this.cam.lookAt(this.look);
  }
}
