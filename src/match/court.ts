// High-school court geometry (NFHS): 84 x 50 ft, rim 10 ft, 3-point arc 19'9" from the
// basket centre with 63" straight sections from the end line, 12 ft lane, FT line 15 ft
// from the backboard face. Origin at centre court; x along the length, z across, y up.

/** Court constants in feet. */
export const COURT = {
  halfLen: 42, halfWid: 25,
  boardX: 38, // backboard face, 4 ft inside the end line
  rimX: 36.75, // rim centre: board face + 15" to the centre of an 18" rim
  rimY: 10,
  boardHalfW: 3, boardBottom: 9.0, boardTop: 12.5,
  laneHalfW: 6, ftX: 23, // FT line: 19 ft from the end line
  centerR: 6,
  cornerLen: 5.25, // 63"
} as const;

/** A 2-D point on the floor. */
export interface V2 { x: number; z: number }
/** A 3-D point. */
export interface V3 { x: number; y: number; z: number }

/** Rim centre for the basket at end `dir` (+1 = +x end). */
export const hoop = (dir: number): V3 => ({ x: dir * COURT.rimX, y: COURT.rimY, z: 0 });

/** Distance on the floor from (x,z) to the basket at end `dir`. */
export function distToHoop(x: number, z: number, dir: number): number {
  return Math.hypot(x - dir * COURT.rimX, z);
}

/**
 * True when a shot from (x,z) at basket `dir` is a three. Beyond the 63" corner section
 * the line is the arc; inside it, the straight lines at |z| = radius.
 */
export function isThree(x: number, z: number, dir: number, radius: number): boolean {
  const fromEnd = COURT.halfLen - dir * x; // distance from that end line
  if (fromEnd <= COURT.cornerLen) return Math.abs(z) >= Math.min(radius, COURT.halfWid - 0.25);
  return distToHoop(x, z, dir) >= radius;
}

/** True inside the 12-ft lane at end `dir`. */
export function inLane(x: number, z: number, dir: number): boolean {
  return Math.abs(z) < COURT.laneHalfW && dir * x > COURT.halfLen - 19 && dir * x < COURT.halfLen;
}

/** True when (x,z) is in the frontcourt for a team attacking `dir`. */
export const inFrontcourt = (x: number, dir: number): boolean => x * dir > 0;

/** True when the point is out of bounds (lines are out). */
export const outOfBounds = (x: number, z: number): boolean => Math.abs(x) >= COURT.halfLen || Math.abs(z) >= COURT.halfWid;

/** Converts a floor point to attack space: u = feet from end line, v = lateral (signed). */
export function toAttack(x: number, z: number, dir: number): { u: number; v: number } {
  return { u: COURT.halfLen - dir * x, v: z * dir };
}
/** Converts attack space back to floor coordinates. */
export function fromAttack(u: number, v: number, dir: number): V2 {
  return { x: dir * (COURT.halfLen - u), z: v * dir };
}
