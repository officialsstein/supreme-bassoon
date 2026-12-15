// Ball physics: fixed sub-steps, gravity, hardwood bounce, rim as a torus, backboard as a
// slab, net damping, gym walls. The outcome of every shot is decided here, not by a dice
// roll: the shot model only chooses where the ball is aimed.
import { COURT } from './court';
import type { BallState } from './types';

/** Physics constants (from data/match_tuning.json `physics`). */
export interface PhysTune {
  gravity: number; ball_radius: number; rim_radius: number; rim_tube: number; rim_height: number;
  floor_restitution: number; rim_restitution: number; board_restitution: number; floor_friction: number; substeps: number;
}

/** Collision results of one step. */
export interface PhysOut { floor: number; rim: number; board: number; through: number; netDir: number; out: boolean }

const DIRS = [1, -1] as const;
const OUT: PhysOut = { floor: 0, rim: 0, board: 0, through: 0, netDir: 0, out: false };

/**
 * Advances a free ball by dt. Returns impact speeds (0 when none); `through` is +1/-1 for
 * the end whose rim the ball passed downward through. Reuses one result object (no allocation).
 * @example const o = stepBall(ball, 1/60, tune); if (o.through) score(o.through);
 */
export function stepBall(b: BallState, dt: number, k: PhysTune): PhysOut {
  OUT.floor = 0; OUT.rim = 0; OUT.board = 0; OUT.through = 0; OUT.netDir = 0; OUT.out = false;
  const n = Math.max(1, k.substeps), h = dt / n, r = k.ball_radius;
  for (let s = 0; s < n; s++) {
    const py = b.y;
    b.vy -= k.gravity * h;
    b.x += b.vx * h; b.y += b.vy * h; b.z += b.vz * h;
    // Floor.
    if (b.y < r) {
      b.y = r;
      if (b.vy < -1.2) { OUT.floor = Math.max(OUT.floor, -b.vy); b.vy = -b.vy * k.floor_restitution; }
      else b.vy = 0;
      b.vx *= k.floor_friction; b.vz *= k.floor_friction; b.spin *= 0.9;
    }
    for (const dir of DIRS) {
      const cx = dir * COURT.rimX;
      // Backboard slab (face at |x| = boardX, 0.12 ft thick).
      const face = dir * COURT.boardX;
      if (Math.abs(b.z) < COURT.boardHalfW + r * 0.6 && b.y > COURT.boardBottom - r * 0.5 && b.y < COURT.boardTop + r * 0.5) {
        const pen = dir * (b.x - face) + r; // >0 when the ball overlaps the face from the court side
        if (pen > 0 && dir * b.x < COURT.boardX + 0.25) {
          b.x -= dir * pen;
          if (dir * b.vx > 0) { OUT.board = Math.max(OUT.board, Math.abs(b.vx)); b.vx = -b.vx * k.board_restitution; b.vy *= 0.92; b.vz *= 0.9; }
        }
      }
      // Rim torus.
      const dx = b.x - cx, dz = b.z, hd = Math.hypot(dx, dz) || 1e-6;
      const qx = cx + dx / hd * k.rim_radius, qz = dz / hd * k.rim_radius;
      const ex = b.x - qx, ey = b.y - k.rim_height, ez = b.z - qz;
      const d = Math.hypot(ex, ey, ez), min = r + k.rim_tube;
      if (d < min && d > 1e-6) {
        const nx = ex / d, ny = ey / d, nz = ez / d;
        b.x = qx + nx * min; b.y = k.rim_height + ny * min; b.z = qz + nz * min;
        const vn = b.vx * nx + b.vy * ny + b.vz * nz;
        if (vn < 0) {
          OUT.rim = Math.max(OUT.rim, -vn);
          const j = (1 + k.rim_restitution) * vn;
          b.vx -= j * nx; b.vy -= j * ny; b.vz -= j * nz;
          b.vx *= 0.86; b.vz *= 0.86; b.spin = -b.spin * 0.5;
        }
      }
      // Through the rim, downward, centre inside the ring.
      if (py >= k.rim_height && b.y < k.rim_height && b.vy < 0 && hd < k.rim_radius - r * 0.25) { OUT.through = dir; }
      // Net: damp the ball while it falls through the net volume.
      if (b.y < k.rim_height && b.y > k.rim_height - 1.5 && hd < k.rim_radius) {
        b.vx *= 0.9; b.vz *= 0.9; if (b.vy < -6) b.vy *= 0.94; OUT.netDir = dir;
        // Steer gently towards the net centre so the ball drops below the hoop.
        b.vx -= dx * 2 * h * 10; b.vz -= dz * 2 * h * 10;
      }
    }
    // Gym walls.
    if (Math.abs(b.x) > 52) { b.x = Math.sign(b.x) * 52; b.vx = -b.vx * 0.5; }
    if (Math.abs(b.z) > 38) { b.z = Math.sign(b.z) * 38; b.vz = -b.vz * 0.5; }
    if (b.y > 40) { b.y = 40; b.vy = -Math.abs(b.vy) * 0.4; }
  }
  if (b.y < r + 0.6 && (Math.abs(b.x) > COURT.halfLen + 0.05 || Math.abs(b.z) > COURT.halfWid + 0.05)) OUT.out = true;
  return OUT;
}

/**
 * Initial velocity that carries a ball from `from` to `to` in T seconds under gravity.
 * @example const v = ballistic({x:0,y:8,z:0}, hoop(1), 1.1, 32.17);
 */
export function ballistic(from: { x: number; y: number; z: number }, to: { x: number; y: number; z: number }, T: number, g: number): { x: number; y: number; z: number } {
  return { x: (to.x - from.x) / T, y: (to.y - from.y + 0.5 * g * T * T) / T, z: (to.z - from.z) / T };
}

/** Flight time for an arc entering the target at `entryDeg` degrees below horizontal. */
export function flightTime(horiz: number, rise: number, entryDeg: number, g: number): number {
  const t = Math.tan(entryDeg * Math.PI / 180);
  return Math.sqrt(Math.max(0.05, 2 * (rise + horiz * t) / g));
}
