// Gym generator. Each venue archetype has its own proportions, bleachers, walls, ceiling,
// basket supports, scoreboard and lighting, and capacity drives bleacher rows, so a 700-seat
// rural gym and a 3,000-seat fieldhouse are different rooms, not a recoloured arena.
// Venue details are approximations (docs/data-verification.md lists what is verified).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { type School, type VenueArchetype, allSchools } from '../data/db';
import { COURT } from '../match/court';
import gymSigDb from '../../data/gym_signatures.json';
import { ScoreboardFace, ShotClockFace, bannerTexture, floorTexture, onColor, shade, signTexture } from './textures';

/** Physical layout of a gym archetype (feet). */
export interface GymSpec {
  archetype: VenueArchetype;
  sideMargin: number; endMargin: number; ceiling: number;
  bleacherSides: 'both' | 'near' | 'far';
  endBleachers: boolean; balcony: boolean; stage: boolean; windows: boolean;
  wall: string; wallKind: 'brick' | 'block' | 'panel' | 'wood';
  seat: 'wood' | 'plastic';
  basket: 'stanchion' | 'ceiling' | 'wall';
  scoreboard: 'center' | 'wall';
  lights: 'led' | 'highbay' | 'cage';
  wood: string; lanePaint: boolean; borderPaint: boolean;
  reverb: number; // acoustic size 0..1
  /** Roof shape: flat deck with trusses, or an arched barrel roof (old barn gyms). */
  roof: 'flat' | 'arch';
  /** Seating on all four sides (pits and arenas). */
  fourSided: boolean;
  /** Second seating tier above a concourse (arenas). */
  upperDeck: boolean;
  /** Dark bowl with the light focused on the floor (arenas). */
  dark: boolean;
  /** Which side a balcony runs along when there is one (New Trier's is on one side only). */
  balconySide: 'both' | 'far' | 'near';
  /** Signature-gym dressing (data/gym_signatures.json `extras`); defaults for every other gym. */
  extras: GymExtras;
  /** Documented facts behind a signature gym, and what is approximated (shown on the team screen). */
  signature: { sourced: string[]; approximated: string[] } | null;
}

/** Optional set dressing for a gym. */
export interface GymExtras {
  /** Large painted wall word above the main stand (null: the generic "Home of the ..."). */
  mural: string | null;
  /** Rafter pennants in school colours. */
  pennants: boolean;
  /** Suspended running track ringing the room above the stands. */
  track: boolean;
  /** Glossy glazed-block walls. */
  glazed: boolean;
  /** US flag on the end wall. */
  flag: boolean;
  /** One extra documented banner. */
  banner: string[] | null;
  /** The band section is a drumline (standing, drums). */
  drumline: boolean;
}

interface SigEntry { venue_name: string | null; sourced: string[]; approximated: string[]; spec: Record<string, unknown>; extras: Partial<GymExtras> }
const SIGS = gymSigDb.gyms as unknown as Record<string, SigEntry>;
const SPEC_KEYS: Record<string, keyof GymSpec> = { end_bleachers: 'endBleachers', wall_kind: 'wallKind', border_paint: 'borderPaint', balcony_side: 'balconySide', four_sided: 'fourSided' };
const DEFAULT_EXTRAS: GymExtras = { mural: null, pennants: true, track: false, glazed: false, flag: true, banner: null, drumline: false };

/** The signature-gym record for a school, or null. */
export function signatureGym(id: string): SigEntry | null { return SIGS[id] ?? null; }

/** Where a game is played: the home school's gym, or the neutral state-finals arena. */
export type Site = 'home' | 'state-finals';

const FLAT = { roof: 'flat', fourSided: false, upperDeck: false, dark: false } as const;
const SPECS: Record<VenueArchetype, Omit<GymSpec, 'archetype' | 'bleacherSides' | 'endBleachers' | 'balconySide' | 'extras' | 'signature'>> = {
  historic: { sideMargin: 9, endMargin: 10, ceiling: 34, balcony: true, stage: false, windows: true, wall: '#8a4b38', wallKind: 'brick', seat: 'wood', basket: 'ceiling', scoreboard: 'wall', lights: 'highbay', wood: '#c9935a', lanePaint: true, borderPaint: false, reverb: 0.75, ...FLAT },
  fieldhouse: { sideMargin: 10, endMargin: 12, ceiling: 42, balcony: false, stage: false, windows: true, wall: '#bfb7a8', wallKind: 'block', seat: 'wood', basket: 'ceiling', scoreboard: 'center', lights: 'highbay', wood: '#d2a36a', lanePaint: true, borderPaint: false, reverb: 0.9, ...FLAT },
  modern: { sideMargin: 10, endMargin: 11, ceiling: 36, balcony: false, stage: false, windows: false, wall: '#d9d9de', wallKind: 'panel', seat: 'plastic', basket: 'ceiling', scoreboard: 'wall', lights: 'led', wood: '#dcb27c', lanePaint: true, borderPaint: true, reverb: 0.6, ...FLAT },
  city: { sideMargin: 7, endMargin: 6, ceiling: 26, balcony: false, stage: false, windows: true, wall: '#c8c3b0', wallKind: 'block', seat: 'wood', basket: 'wall', scoreboard: 'wall', lights: 'cage', wood: '#b9864f', lanePaint: true, borderPaint: false, reverb: 0.85, ...FLAT },
  catholic: { sideMargin: 8, endMargin: 8, ceiling: 30, balcony: false, stage: true, windows: true, wall: '#b8a98d', wallKind: 'brick', seat: 'wood', basket: 'ceiling', scoreboard: 'wall', lights: 'highbay', wood: '#c4935c', lanePaint: true, borderPaint: false, reverb: 0.8, ...FLAT },
  // Sunken bowl: the floor sits below a concourse, seats drop to the court on all four sides.
  pit: { sideMargin: 8, endMargin: 9, ceiling: 38, balcony: false, stage: false, windows: false, wall: '#3c424b', wallKind: 'panel', seat: 'plastic', basket: 'ceiling', scoreboard: 'center', lights: 'led', wood: '#d8ab72', lanePaint: true, borderPaint: true, reverb: 0.85, roof: 'flat', fourSided: true, upperDeck: false, dark: false },
  // Old small-town gym: arched roof, stage at one end, walls tight to the lines.
  barn: { sideMargin: 4, endMargin: 5, ceiling: 27, balcony: false, stage: true, windows: true, wall: '#d6c39c', wallKind: 'wood', seat: 'wood', basket: 'wall', scoreboard: 'wall', lights: 'highbay', wood: '#c99558', lanePaint: false, borderPaint: false, reverb: 0.95, roof: 'arch', fourSided: false, upperDeck: false, dark: false },
  // Neutral college arena for the state semifinals and finals: bowl, upper deck, centre-hung board.
  arena: { sideMargin: 16, endMargin: 18, ceiling: 78, balcony: false, stage: false, windows: false, wall: '#16191e', wallKind: 'panel', seat: 'plastic', basket: 'stanchion', scoreboard: 'center', lights: 'led', wood: '#e0b680', lanePaint: true, borderPaint: true, reverb: 1, roof: 'flat', fourSided: true, upperDeck: true, dark: true },
  rural: { sideMargin: 7, endMargin: 7, ceiling: 25, balcony: false, stage: true, windows: true, wall: '#e1d6bd', wallKind: 'block', seat: 'wood', basket: 'wall', scoreboard: 'wall', lights: 'highbay', wood: '#cf9f63', lanePaint: false, borderPaint: false, reverb: 0.7, ...FLAT },
};

/** Builds the spec for a school's venue. Wall tone and finish vary per school within the archetype. */
export function gymSpec(s: School): GymSpec {
  const sig = SIGS[s.id];
  const a = ((sig?.spec.archetype as VenueArchetype | undefined) ?? s.venue.archetype), base = SPECS[a];
  const cap = s.venue.capacity;
  const hv = hashId(s.id);
  const wall = base.dark ? base.wall : new THREE.Color(base.wall).offsetHSL(((hv % 7) - 3) / 140, 0, ((hv >> 3) % 5 - 2) / 40);
  const kinds: GymSpec['wallKind'][] = ['brick', 'block', 'panel', 'wood'];
  const out: GymSpec = {
    ...base, archetype: a,
    wall: typeof wall === 'string' ? wall : `#${wall.getHexString()}`,
    wallKind: (hv >> 6) % 4 === 0 && !base.dark ? kinds[(hv >> 8) % 4] : base.wallKind,
    bleacherSides: cap < 1100 && !base.fourSided ? 'near' : 'both',
    endBleachers: base.fourSided || (cap > 2600 && a !== 'city'),
    ceiling: base.ceiling + Math.max(0, (Math.min(cap, 6000) - 2500) / 400),
    balconySide: 'both',
    extras: { ...DEFAULT_EXTRAS, pennants: !base.dark },
    signature: null,
  };
  if (!sig) return out;
  const o = out as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(sig.spec)) if (k !== 'archetype') o[SPEC_KEYS[k] ?? k] = v;
  out.extras = { ...out.extras, ...sig.extras };
  out.signature = { sourced: sig.sourced, approximated: sig.approximated };
  if (out.fourSided) out.bleacherSides = 'both';
  return out;
}

function hashId(id: string): number { let h = 2166136261; for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

/** The neutral host used to paint the state-finals arena (no school's colours or name). */
export function finalsHost(): School {
  return {
    id: '__state-finals', name: 'State Finals', mascot: 'Boys Basketball', city: 'Champaign', region: 'Central Illinois', conference: 'IHSA State Series',
    classification: '4A', colors: { primary: '#1d2b53', secondary: '#f2b31b' },
    verified: { colors: false, conference: false, classification: false, venue: false }, tier: 3,
    ratings: allSchools()[0].ratings, ratings_source: '', coach: allSchools()[0].coach, uniforms: allSchools()[0].uniforms,
    venue: { name: 'State Finals arena (Champaign)', archetype: 'arena', capacity: 15000, capacity_verified: false }, rivals: [],
  };
}

/** A seat in the crowd: position, facing and section tag. */
export interface Seat { x: number; y: number; z: number; face: number; section: 'student' | 'awayStudent' | 'home' | 'away' | 'family' | 'band'; row: number }

/** Everything the renderer needs from the built gym. */
export interface GymBuild {
  group: THREE.Group; spec: GymSpec; seats: Seat[];
  scoreboard: ScoreboardFace; shotClocks: ShotClockFace[]; nets: THREE.Mesh[];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number; maxY: number };
  lights: THREE.Light[]; floorMat: THREE.MeshStandardMaterial;
  /** Top of the near bleachers (y) and their back edge (|z|), for camera placement. */
  stands: { top: number; back: number };
}

/**
 * Builds a complete gym for the home school.
 * @example const gym = buildGym(school('glenbard-west'), 2, []); scene.add(gym.group);
 */
export function buildGym(home: School, quality: number, extraBanners: string[][], site: Site = 'home'): GymBuild {
  const finals = site === 'state-finals';
  const s = finals ? finalsHost() : home;
  const spec = gymSpec(s);
  const g = new THREE.Group();
  const P = s.colors.primary, S2 = s.colors.secondary;
  const halfL = COURT.halfLen + spec.endMargin, halfW = COURT.halfWid + spec.sideMargin;
  const rowsBySide = (spec.bleacherSides === 'both' ? 2 : 1) + (spec.endBleachers ? 0.8 : 0);
  const perRow = (halfL * 2 - 10) / 1.75;
  const rows = Math.max(5, Math.min(spec.balcony ? 14 : spec.upperDeck ? 22 : 24, Math.round((spec.upperDeck ? s.venue.capacity * 0.55 : s.venue.capacity) / (perRow * rowsBySide))));
  const rise = 0.95, depth = 2.15;
  const bleachDepth = rows * depth;
  const deckDepth = spec.upperDeck ? 14 * depth + 10 : spec.fourSided ? 6 : 0; // concourse (+ upper deck)
  const roomHalfW = halfW + bleachDepth + 2 + deckDepth;
  const roomHalfL = halfL + (spec.endBleachers ? bleachDepth * (spec.fourSided ? 1 : 0.7) + deckDepth : 0) + (spec.stage ? 14 : 3);
  const H = Math.max(spec.ceiling, rows * rise + 18 + (spec.upperDeck ? 14 * rise + 16 : 0), 40); // room for a broadcast camera above the stands

  // Floor (court + apron, textured) and surrounding floor.
  const floorMat = new THREE.MeshStandardMaterial({
    map: floorTexture(s, { wood: spec.wood, grain: 1, lanePaint: spec.lanePaint, borderPaint: spec.borderPaint, logoText: `${s.mascot}`, baseline: finals ? 'Illinois' : s.name, sideline: s.city }, quality),
    roughness: 0.32, metalness: 0.0,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(COURT.halfLen * 2 + 12, COURT.halfWid * 2 + 12), floorMat);
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; g.add(floor);
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(roomHalfL * 2 + 2, roomHalfW * 2 + 2), new THREE.MeshStandardMaterial({ color: shade(spec.wood, -0.25), roughness: 0.6 }));
  outer.rotation.x = -Math.PI / 2; outer.position.y = -0.02; outer.receiveShadow = true; g.add(outer);

  // Walls.
  const wallMat = new THREE.MeshStandardMaterial({ color: spec.wall, roughness: spec.extras.glazed ? 0.28 : 0.9, metalness: spec.extras.glazed ? 0.05 : 0, map: wallTexture(spec), side: THREE.BackSide });
  const room = new THREE.Mesh(new THREE.BoxGeometry(roomHalfL * 2, H, roomHalfW * 2), wallMat);
  room.position.y = H / 2 - 0.05; g.add(room);
  // Wainscot / padding in school colours.
  const padMat = new THREE.MeshStandardMaterial({ color: P, roughness: 0.8 });
  for (const sx of [-1, 1]) {
    const pad = new THREE.Mesh(new THREE.BoxGeometry(0.6, 6, roomHalfW * 2 - 2), padMat);
    pad.position.set(sx * (roomHalfL - 0.35), 3, 0); g.add(pad);
  }
  // Windows (high clerestory) for older gyms.
  if (spec.windows) {
    const winMat = new THREE.MeshStandardMaterial({ color: '#30425a', emissive: '#1d2a3c', emissiveIntensity: 0.6, roughness: 0.2 });
    const n = Math.floor(roomHalfL * 2 / 14);
    for (let i = 0; i < n; i++) for (const sz of [-1, 1]) {
      const w = new THREE.Mesh(new THREE.PlaneGeometry(spec.archetype === 'historic' ? 6 : 8, spec.archetype === 'historic' ? 9 : 5), winMat);
      w.position.set(-roomHalfL + 7 + i * 14, H - 7, sz * (roomHalfW - 0.1)); w.rotation.y = sz > 0 ? Math.PI : 0; g.add(w);
    }
  }
  // Ceiling: beams / trusses, HVAC ducts, light fixtures.
  const beamMat = new THREE.MeshStandardMaterial({ color: spec.archetype === 'historic' ? '#5a3d24' : '#6d7178', roughness: 0.7, metalness: spec.archetype === 'historic' ? 0 : 0.4 });
  const beamGeos: THREE.BufferGeometry[] = [];
  const beamN = Math.floor(roomHalfL * 2 / 12);
  for (let i = 0; i <= beamN; i++) {
    const x = -roomHalfL + i * (roomHalfL * 2 / beamN);
    const b = new THREE.BoxGeometry(0.8, spec.archetype === 'fieldhouse' ? 4 : 2, roomHalfW * 2); b.translate(x, H - (spec.archetype === 'fieldhouse' ? 2.5 : 1.2), 0); beamGeos.push(b);
    if (spec.archetype === 'fieldhouse' || spec.archetype === 'modern') {
      for (let k = -3; k <= 3; k++) { const d = new THREE.BoxGeometry(0.25, 4.5, 0.25); d.rotateX(k % 2 ? 0.6 : -0.6); d.translate(x, H - 3, k * roomHalfW / 3.5); beamGeos.push(d); }
    }
  }
  if (spec.roof === 'arch') {
    // Barrel roof: curved glulam ribs and a curved deck instead of a flat truss ceiling.
    beamGeos.length = 0;
    const rise2 = Math.min(10, H * 0.35), spring = H - rise2;
    for (let i = 0; i <= beamN; i++) {
      const rib = new THREE.TorusGeometry(roomHalfW, 0.6, 6, 28, Math.PI);
      rib.scale(1, rise2 / roomHalfW, 1); rib.rotateY(Math.PI / 2); rib.translate(-roomHalfL + i * (roomHalfL * 2 / beamN), spring, 0); beamGeos.push(rib);
    }
    const deck = new THREE.CylinderGeometry(roomHalfW, roomHalfW, roomHalfL * 2, 32, 1, true, 0, Math.PI);
    deck.rotateZ(Math.PI / 2); deck.scale(1, rise2 / roomHalfW, 1); deck.translate(0, spring, 0);
    g.add(new THREE.Mesh(deck, new THREE.MeshStandardMaterial({ color: '#c9a77a', roughness: 0.85, side: THREE.BackSide, map: wallTexture({ ...spec, wallKind: 'wood', wall: '#c9a77a' }) })));
  }
  const beams = new THREE.Mesh(mergeGeometries(beamGeos), spec.roof === 'arch' ? new THREE.MeshStandardMaterial({ color: '#7a5532', roughness: 0.7 }) : beamMat); g.add(beams);
  const ductMat = new THREE.MeshStandardMaterial({ color: '#9aa1a8', roughness: 0.4, metalness: 0.6 });
  for (const sz of [-0.55, 0.55]) {
    const duct = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, roomHalfL * 1.9, 14), ductMat);
    duct.rotation.z = Math.PI / 2; duct.position.set(0, H - 5.5, sz * roomHalfW); g.add(duct);
  }
  // Light fixtures (emissive) in a grid over the court.
  const fixMat = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: spec.lights === 'led' ? '#f4f7ff' : '#fff1d6', emissiveIntensity: 2.2 });
  const fixGeo = spec.lights === 'led' ? new THREE.BoxGeometry(4, 0.3, 1.2) : new THREE.CylinderGeometry(1.1, 1.5, 1.2, 12);
  const fixGeos: THREE.BufferGeometry[] = [];
  for (let i = -3; i <= 3; i++) for (let k = -2; k <= 2; k++) { const f = fixGeo.clone(); f.translate(i * 13, H - (spec.archetype === 'fieldhouse' ? 8 : 4), k * 12); fixGeos.push(f); }
  g.add(new THREE.Mesh(mergeGeometries(fixGeos), fixMat));
  if (spec.lights === 'cage') {
    const cage = new THREE.Mesh(mergeGeometries(fixGeos.map(f => f.clone().scale(1.15, 1.4, 1.15))), new THREE.MeshBasicMaterial({ color: '#333', wireframe: true }));
    g.add(cage);
  }

  // Lighting: gym light is mostly overhead and even; one shadow-casting key.
  const lights: THREE.Light[] = [];
  const hemi = new THREE.HemisphereLight(spec.lights === 'led' ? '#ffffff' : '#fff2dc', shade(spec.wood, -0.4), spec.dark ? 0.75 : spec.lights === 'cage' ? 1.25 : 1.5);
  g.add(hemi); lights.push(hemi);
  const key = new THREE.DirectionalLight(spec.lights === 'led' ? '#ffffff' : '#ffeed6', spec.dark ? 2.6 : spec.lights === 'cage' ? 1.4 : 1.9);
  key.position.set(8, H + 20, 6); key.target.position.set(0, 0, 0);
  key.castShadow = quality > 0;
  key.shadow.mapSize.set(quality >= 2 ? 2048 : 1024, quality >= 2 ? 2048 : 1024);
  const sc = key.shadow.camera; sc.left = -50; sc.right = 50; sc.top = 32; sc.bottom = -32; sc.near = 5; sc.far = H + 60;
  key.shadow.bias = -0.0008; key.shadow.normalBias = 0.03;
  g.add(key); g.add(key.target); lights.push(key);
  for (const sx of [-1, 1]) { const fill = new THREE.PointLight('#fff4e4', 280, 120, 1.4); fill.position.set(sx * 26, H - 6, 0); g.add(fill); lights.push(fill); }

  // Bleachers and seats.
  const seats: Seat[] = [];
  const seatMat = new THREE.MeshStandardMaterial({ color: spec.seat === 'wood' ? '#b98a55' : P, roughness: 0.6 });
  const riserMat = new THREE.MeshStandardMaterial({ color: '#555b63', roughness: 0.8, metalness: 0.3 });
  const benchGeos: THREE.BufferGeometry[] = [], riserGeos: THREE.BufferGeometry[] = [];
  const addRun = (side: number, axis: 'z' | 'x', start: number, nRows: number, from: number, to: number, baseY: number, section: (t: number, row: number) => Seat['section']): void => {
    for (let r = 0; r < nRows; r++) {
      const y = baseY + r * rise, off = start + r * depth;
      const len = to - from;
      const bench = new THREE.BoxGeometry(axis === 'z' ? len : depth * 0.45, 0.25, axis === 'z' ? depth * 0.45 : len);
      const riser = new THREE.BoxGeometry(axis === 'z' ? len : depth, y + 0.6, axis === 'z' ? depth : len);
      if (axis === 'z') { bench.translate((from + to) / 2, y + 1.4, side * (off + depth * 0.35)); riser.translate((from + to) / 2, (y + 0.6) / 2, side * (off + depth * 0.5)); }
      else { bench.translate(side * (off + depth * 0.35), y + 1.4, (from + to) / 2); riser.translate(side * (off + depth * 0.5), (y + 0.6) / 2, (from + to) / 2); }
      benchGeos.push(bench); riserGeos.push(riser);
      // About 18 inches a fan, as bleachers are sold and packed for a big game.
      for (let t = from + 0.8; t < to - 0.5; t += 1.5) {
        const tn = (t - from) / len;
        const p = axis === 'z' ? { x: t, z: side * (off + depth * 0.4) } : { x: side * (off + depth * 0.4), z: t };
        seats.push({ x: p.x, y: y + 1.5, z: p.z, face: axis === 'z' ? (side > 0 ? Math.PI : 0) : (side > 0 ? -Math.PI / 2 : Math.PI / 2), section: section(tn, r), row: r });
      }
    }
  };
  const nearStart = halfW + 1.5, farStart = halfW + 1.5;
  const len = halfL - 2;
  // Main stand across the floor from the benches and the TV cameras (+z), as on a broadcast: home
  // fans, the band and the student section face the camera. The bench side (-z) holds the visitors.
  addRun(1, 'z', farStart, rows, -len, len, 0, (t) => (finals ? (t < 0.5 ? 'away' : 'home') : t < 0.34 ? 'student' : t > 0.88 ? 'band' : 'home'));
  if (spec.bleacherSides === 'both') addRun(-1, 'z', nearStart, rows, -len, len, 0, (t) => (finals ? (t < 0.5 ? 'home' : 'away') : t > 0.55 ? 'away' : 'family'));
  if (spec.fourSided) {
    // Bowl: full end stands. At the finals each end is a school's student section.
    for (const sx of [-1, 1]) addRun(sx, 'x', halfL + 1.5, rows, -halfW + 2, halfW - 2, 0, () => (sx > 0 ? 'student' : finals ? 'awayStudent' : 'family'));
    // Concourse ring with a rail at the top of the lower bowl.
    const cy = rows * rise + 0.6, ringMat = new THREE.MeshStandardMaterial({ color: '#2b2f36', roughness: 0.8 });
    const railMat = new THREE.MeshStandardMaterial({ color: P, emissive: finals ? P : '#000000', emissiveIntensity: 0.25 });
    const cw = halfW + 1.5 + bleachDepth, cl = halfL + 1.5 + bleachDepth;
    for (const sz of [-1, 1]) {
      const deck = new THREE.Mesh(new THREE.BoxGeometry(cl * 2 + 12, 0.6, 6), ringMat); deck.position.set(0, cy, sz * (cw + 3)); g.add(deck);
      const end = new THREE.Mesh(new THREE.BoxGeometry(6, 0.6, cw * 2), ringMat); end.position.set(sz * (cl + 3), cy, 0); g.add(end);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(cl * 2, 1.6, 0.3), railMat); rail.position.set(0, cy + 1.1, sz * cw); g.add(rail);
      const rail2 = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.6, cw * 2), railMat); rail2.position.set(sz * cl, cy + 1.1, 0); g.add(rail2);
    }
    if (spec.upperDeck) {
      const by = cy + 10, up = 14;
      for (const sz of [-1, 1]) addRun(sz, 'z', cw + 6, up, -cl, cl, by, (t) => (sz < 0 ? (t > 0.5 ? 'home' : 'family') : t < 0.5 ? 'away' : 'family'));
      for (const sx of [-1, 1]) addRun(sx, 'x', cl + 6, up, -cw, cw, by, () => 'family');
      // LED ribbon board on the upper-deck fascia.
      const ribbon = new THREE.MeshBasicMaterial({ map: signTexture(finals ? 'Boys Basketball State Finals' : `${s.name} ${s.mascot}`, '#0b0d10', '#f2b31b', 2048, 96) });
      for (const sz of [-1, 1]) { const rb = new THREE.Mesh(new THREE.PlaneGeometry(cl * 2, 3), ribbon); rb.position.set(0, by - 1.5, sz * (cw + 5.9)); rb.rotation.y = sz > 0 ? Math.PI : 0; g.add(rb); }
    }
  } else if (spec.endBleachers) for (const sx of [-1, 1]) addRun(sx, 'x', halfL + 1.5, Math.round(rows * 0.7), -halfW + 4, halfW - 4, 0, () => (sx > 0 ? 'student' : 'family'));
  if (spec.balcony) {
    // Historic gyms: a balcony ring above the main bleachers.
    const by = rows * rise + 6;
    const sides = spec.balconySide === 'both' ? [-1, 1] : spec.balconySide === 'far' ? [1] : [-1];
    for (const sz of sides) addRun(sz, 'z', nearStart + bleachDepth - 6, 4, -len, len, by, () => (sz > 0 ? 'student' : 'family'));
    const rail = new THREE.Mesh(new THREE.BoxGeometry(len * 2, 3, 0.4), new THREE.MeshStandardMaterial({ color: P }));
    for (const sz of sides) { const r = rail.clone(); r.position.set(0, by + 1.4, sz * (nearStart + bleachDepth - 6.3)); g.add(r); }
  }
  g.add(new THREE.Mesh(mergeGeometries(benchGeos), seatMat));
  g.add(new THREE.Mesh(mergeGeometries(riserGeos), riserMat));

  // Stage at one end (Catholic and rural gyms).
  if (spec.stage) {
    const stage = new THREE.Mesh(new THREE.BoxGeometry(10, 4, roomHalfW * 1.2), new THREE.MeshStandardMaterial({ color: '#6b4a2f' }));
    stage.position.set(roomHalfL - 5, 2, 0); g.add(stage);
    const curtain = new THREE.Mesh(new THREE.PlaneGeometry(roomHalfW * 1.2, 14), new THREE.MeshStandardMaterial({ color: shade(P, -0.35), roughness: 1, side: THREE.DoubleSide }));
    curtain.position.set(roomHalfL - 7, 11, 0); curtain.rotation.y = -Math.PI / 2; g.add(curtain);
  }

  // Baskets.
  const nets: THREE.Mesh[] = [];
  const shotClocks: ShotClockFace[] = [];
  for (const dir of [-1, 1]) {
    const hoopG = buildHoop(dir, spec, H, halfL, roomHalfL, P);
    g.add(hoopG.group); nets.push(hoopG.net);
    const scf = new ShotClockFace(); shotClocks.push(scf);
    const scm = new THREE.Mesh(new THREE.PlaneGeometry(2, 1), new THREE.MeshBasicMaterial({ map: scf.texture }));
    scm.position.set(dir * (COURT.boardX + 0.5), COURT.boardTop + 1.1, 0); scm.rotation.y = dir > 0 ? -Math.PI / 2 : Math.PI / 2; g.add(scm);
    const scb = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.2, 2.2), new THREE.MeshStandardMaterial({ color: '#111' }));
    scb.position.set(dir * (COURT.boardX + 0.8), COURT.boardTop + 1.1, 0); g.add(scb);
  }

  // Scoreboard.
  const board = new ScoreboardFace(s, s);
  const sbMat = new THREE.MeshBasicMaterial({ map: board.texture });
  const housing = new THREE.MeshStandardMaterial({ color: '#15171a', roughness: 0.5 });
  if (spec.scoreboard === 'center') {
    const cube = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(14, 7.5, 14), housing); cube.add(box);
    for (let i = 0; i < 4; i++) { const f = new THREE.Mesh(new THREE.PlaneGeometry(13, 6.5), sbMat); f.position.set(Math.sin(i * Math.PI / 2) * 7.05, 0, Math.cos(i * Math.PI / 2) * 7.05); f.rotation.y = i * Math.PI / 2; cube.add(f); }
    const sign = new THREE.Mesh(new THREE.BoxGeometry(14.2, 1.6, 14.2), new THREE.MeshStandardMaterial({ color: P, emissive: P, emissiveIntensity: 0.3 })); sign.position.y = -4.6; cube.add(sign);
    cube.position.set(0, H - 10, 0); g.add(cube);
  } else {
    for (const sx of [-1, 1]) {
      const wb = new THREE.Group();
      const box = new THREE.Mesh(new THREE.BoxGeometry(1, 8.5, 16.5), housing); wb.add(box);
      const f = new THREE.Mesh(new THREE.PlaneGeometry(16, 8), sbMat); f.position.x = -sx * 0.51; f.rotation.y = sx > 0 ? -Math.PI / 2 : Math.PI / 2; wb.add(f);
      const top = new THREE.Mesh(new THREE.PlaneGeometry(16, 2.2), new THREE.MeshBasicMaterial({ map: signTexture(`${s.name} ${s.mascot}`, P, onColor(P, S2)) }));
      top.position.set(-sx * 0.52, 5.4, 0); top.rotation.y = f.rotation.y; wb.add(top);
      wb.position.set(sx * (roomHalfL - 0.7), Math.min(H - 7, 19), 0); g.add(wb);
    }
  }

  // Banners on the side walls high up: real, documented history only + titles won in dynasty.
  const banners: string[][] = finals ? ['1A', '2A', '3A', '4A'].map(c => ['ILLINOIS', 'STATE FINALS', `CLASS ${c}`, 'BOYS BASKETBALL'])
    : [...documentedBanners(s), [s.name.toUpperCase(), s.mascot.toUpperCase(), 'BASKETBALL'], [s.conference.toUpperCase(), 'CONFERENCE', 'MEMBER'], ...(spec.extras.banner ? [spec.extras.banner] : []), ...extraBanners];
  banners.forEach((lines, i) => {
    const sx = i % 2 ? 1 : -1;
    const bm = new THREE.Mesh(new THREE.PlaneGeometry(5, 7.5), new THREE.MeshStandardMaterial({ map: bannerTexture(lines, i % 3 === 2 ? S2 : P, i % 3 === 2 ? P : onColor(P, S2)), side: THREE.DoubleSide, roughness: 0.9 }));
    const slot = Math.floor(i / 2);
    bm.position.set(-roomHalfL * 0.6 + slot * 7.5, H - 12, sx * (roomHalfW - 0.4)); bm.rotation.y = sx > 0 ? Math.PI : 0; g.add(bm);
  });
  // Wall lettering above the student section.
  const word = new THREE.Mesh(new THREE.PlaneGeometry(34, 5), new THREE.MeshBasicMaterial({ map: signTexture(finals ? 'March in Champaign' : spec.extras.mural ?? `Home of the ${s.mascot}`, shade(P, -0.15), onColor(P, S2), 1024, 150) }));
  word.position.set(roomHalfL * 0.35, Math.min(H - 4, rows * rise + 10), -(roomHalfW - 0.15)); g.add(word);

  // Scorer's table and team benches (chairs) on the near sideline.
  const table = new THREE.Group();
  const top = new THREE.Mesh(new THREE.BoxGeometry(14, 2.6, 2.4), new THREE.MeshStandardMaterial({ color: P, roughness: 0.5 }));
  top.position.y = 1.3; table.add(top);
  const front = new THREE.Mesh(new THREE.PlaneGeometry(13.6, 2), new THREE.MeshBasicMaterial({ map: signTexture(s.name, P, onColor(P, S2)) }));
  front.position.set(0, 1.3, 1.22); table.add(front);
  table.position.set(0, 0, -COURT.halfWid - 4.2); g.add(table);
  sideline(g, P, s.colors.secondary);

  dressGym(g, spec, s, { roomHalfL, roomHalfW, H, topY: rows * rise, back: halfW + 1.5 + bleachDepth, finals });

  g.traverse(o => { if (o instanceof THREE.Mesh && !(o.material instanceof THREE.MeshBasicMaterial)) { o.receiveShadow = true; } });
  return {
    group: g, spec, seats, scoreboard: board, shotClocks, nets,
    bounds: { minX: -roomHalfL + 1, maxX: roomHalfL - 1, minZ: -roomHalfW + 1, maxZ: roomHalfW - 1, maxY: H - 2 },
    lights, floorMat, stands: { top: rows * rise + (spec.balcony ? 10 : 1.5), back: halfW + 1.5 + bleachDepth },
  };
}

/** Room measurements the set dressing needs. */
interface RoomDims { roomHalfL: number; roomHalfW: number; H: number; topY: number; back: number; finals: boolean }

/**
 * Set dressing shared by every gym, switched by {@link GymExtras}: a suspended running track,
 * rafter pennants, a US flag, exit signs, a two-tone stripe round the walls and corner doors.
 */
/**
 * The bench side of the floor: a rubber mat and a row of folding chairs per team (home chairs in the
 * school colour), towels over every other chair back, a water-bottle carrier and a ball rack at each
 * bench end, and the scorer's table furniture (laptops, possession arrow, bonus lights).
 * Benches sit where the engine seats the players (x = +-(7 + 1.7 i), z = -halfWid - 2.6).
 */
function sideline(g: THREE.Group, P: string, S2: string): void {
  const z0 = -COURT.halfWid - 2.9;
  const geos = { frame: [] as THREE.BufferGeometry[], home: [] as THREE.BufferGeometry[], away: [] as THREE.BufferGeometry[], towel: [] as THREE.BufferGeometry[], mat: [] as THREE.BufferGeometry[] };
  const box = (arr: THREE.BufferGeometry[], w: number, h: number, d: number, x: number, y: number, z: number, rx = 0): void => {
    const b = new THREE.BoxGeometry(w, h, d); if (rx) b.rotateX(rx); b.translate(x, y, z); arr.push(b);
  };
  for (const sx of [-1, 1]) {
    // Rubber floor mat under the bench.
    box(geos.mat, 12 * 1.7 + 2, 0.06, 3.6, sx * (7 + 5.5 * 1.7), 0.03, z0 - 0.3);
    for (let i = 0; i < 12; i++) {
      const x = sx * (7 + i * 1.7), col = sx < 0 ? geos.home : geos.away;
      // Folding chair: four legs, padded seat and back in the team colour.
      for (const [lx, lz] of [[-0.55, 0.5], [0.55, 0.5], [-0.55, -0.55], [0.55, -0.55]]) box(geos.frame, 0.08, 1.45, 0.08, x + lx, 0.72, z0 + lz);
      box(col, 1.35, 0.22, 1.3, x, 1.5, z0);
      box(col, 1.35, 1.05, 0.16, x, 2.45, z0 - 0.62, -0.08);
      box(geos.frame, 0.06, 1.2, 0.06, x - 0.6, 2.2, z0 - 0.6); box(geos.frame, 0.06, 1.2, 0.06, x + 0.6, 2.2, z0 - 0.6);
      // A towel over every other chair back.
      if (i % 2 === 0) { box(geos.towel, 0.9, 0.06, 0.55, x, 3.0, z0 - 0.62); box(geos.towel, 0.9, 0.9, 0.05, x, 2.55, z0 - 0.38); }
    }
  }
  const std = (c: string, r = 0.7): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color: c, roughness: r });
  g.add(new THREE.Mesh(mergeGeometries(geos.frame), new THREE.MeshStandardMaterial({ color: '#9aa0a8', roughness: 0.35, metalness: 0.8 })));
  g.add(new THREE.Mesh(mergeGeometries(geos.home), std(P, 0.55)));
  g.add(new THREE.Mesh(mergeGeometries(geos.away), std('#3a3e46', 0.55)));
  g.add(new THREE.Mesh(mergeGeometries(geos.towel), std('#f1f1ee', 0.95)));
  g.add(new THREE.Mesh(mergeGeometries(geos.mat), std('#1d1f23', 0.95)));
  // Bench ends: water cooler, bottle carrier (six bottles), ball rack with balls.
  const ballMat = std('#c8641f', 0.6), bottleMat = new THREE.MeshStandardMaterial({ color: '#e8eef2', roughness: 0.25, transparent: true, opacity: 0.85 });
  for (const sx of [-1, 1]) {
    const ex = sx * (7 + 12 * 1.7 + 1.2);
    const cooler = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 1.8, 16), std(sx < 0 ? P : '#e05a1c', 0.5)); cooler.position.set(ex + sx * 1.6, 0.9, z0); g.add(cooler);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.72, 0.18, 16), std('#f4f4f4', 0.4)); lid.position.set(ex + sx * 1.6, 1.86, z0); g.add(lid);
    const carrier = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.7, 1.0), std(sx < 0 ? S2 : '#2a2d33', 0.6)); carrier.position.set(ex, 0.35, z0 + 0.4); g.add(carrier);
    for (let k = 0; k < 6; k++) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.75, 10), bottleMat); b.position.set(ex - 0.5 + (k % 3) * 0.5, 1.05, z0 + 0.15 + Math.floor(k / 3) * 0.5); g.add(b); }
    const rack = new THREE.Group();
    for (const [w, h, d, y] of [[3.2, 0.08, 1.2, 1.2], [3.2, 0.08, 1.2, 2.3]] as const) { const shelf = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), std('#8f969e', 0.4)); shelf.position.y = y; rack.add(shelf); }
    for (const lx of [-1.55, 1.55]) for (const lz of [-0.55, 0.55]) { const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.4, 6), std('#8f969e', 0.4)); leg.position.set(lx, 1.2, lz); rack.add(leg); }
    for (let k = 0; k < 6; k++) { const ball = new THREE.Mesh(new THREE.SphereGeometry(0.39, 16, 12), ballMat); ball.position.set(-1.05 + (k % 3) * 1.05, k < 3 ? 1.62 : 2.72, 0); rack.add(ball); }
    rack.position.set(ex + sx * 4.2, 0, z0 - 0.6); g.add(rack);
  }
  // Scorer's table top: two laptops, the possession arrow and the bonus lights.
  const tz = -COURT.halfWid - 4.2;
  for (const lx of [-3, 3]) {
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.06, 0.85), std('#26282c', 0.4)); base.position.set(lx, 2.64, tz); g.add(base);
    const screen = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.8, 0.05), new THREE.MeshStandardMaterial({ color: '#0d1b2a', emissive: '#3a6ea5', emissiveIntensity: 0.6, roughness: 0.3 }));
    screen.position.set(lx, 3.0, tz - 0.42); screen.rotation.x = -0.25; g.add(screen);
  }
  const arrowBox = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.7, 0.5), std('#15171a', 0.5)); arrowBox.position.set(0, 2.95, tz); g.add(arrowBox);
  const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.6, 3), new THREE.MeshStandardMaterial({ color: '#ff3b2f', emissive: '#ff3b2f', emissiveIntensity: 1.2 }));
  arrow.rotation.z = -Math.PI / 2; arrow.position.set(0, 2.95, tz + 0.26); g.add(arrow);
  for (const lx of [-6, 6]) { const bonus = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.3, 0.3), new THREE.MeshStandardMaterial({ color: '#ffd23f', emissive: '#ffb000', emissiveIntensity: 0.8 })); bonus.position.set(lx, 2.75, tz + 1.1); g.add(bonus); }
}

function dressGym(g: THREE.Group, spec: GymSpec, s: School, d: RoomDims): void {
  const P = s.colors.primary, S2 = s.colors.secondary;
  const { roomHalfL: L, roomHalfW: W, H } = d;
  // Two-tone stripe round the room at door height.
  if (!spec.dark) {
    const stripeMat = new THREE.MeshStandardMaterial({ color: S2.toLowerCase() === '#ffffff' ? shade(P, 0.25) : S2, roughness: 0.7 });
    for (const sz of [-1, 1]) { const st = new THREE.Mesh(new THREE.BoxGeometry(L * 2, 0.9, 0.12), stripeMat); st.position.set(0, Math.max(d.topY + 3, 8), sz * (W - 0.12)); g.add(st); }
    for (const sx of [-1, 1]) { const st = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.9, W * 2), stripeMat); st.position.set(sx * (L - 0.12), 8, 0); g.add(st); }
  }
  // Corner exit doors with lit EXIT signs.
  const doorMat = new THREE.MeshStandardMaterial({ color: '#5b6068', roughness: 0.5, metalness: 0.4 });
  const exitMat = new THREE.MeshBasicMaterial({ map: signTexture('EXIT', '#120707', '#ff3b2f', 256, 120) });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const door = new THREE.Mesh(new THREE.BoxGeometry(6, 7.5, 0.2), doorMat);
    door.position.set(sx * (L - 6), 3.75, sz * (W - 0.15)); g.add(door);
    const ex = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.9), exitMat);
    ex.position.set(sx * (L - 6), 8.4, sz * (W - 0.3)); ex.rotation.y = sz > 0 ? Math.PI : 0; g.add(ex);
  }
  // US flag on the end wall opposite the stage.
  if (spec.extras.flag && !d.finals) {
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(12, 6.5), new THREE.MeshStandardMaterial({ map: flagTexture(), roughness: 0.9, side: THREE.DoubleSide }));
    flag.position.set(-(L - 0.4), Math.min(H - 6, 26), -W * 0.45); flag.rotation.y = Math.PI / 2; g.add(flag);
  }
  // Rafter pennants: alternating school colours on a line across the room.
  if (spec.extras.pennants && !spec.dark) {
    const geos: THREE.BufferGeometry[][] = [[], []];
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.Float32BufferAttribute([-0.9, 0, 0, 0.9, 0, 0, 0, -2.4, 0], 3));
    tri.setIndex([0, 2, 1]); tri.computeVertexNormals();
    for (const fx of [-0.55, 0, 0.55]) for (let z = -W + 4, i = 0; z < W - 4; z += 2.4, i++) {
      const t = tri.clone(); t.rotateY(Math.PI / 2); t.translate(fx * L, H - 9, z); geos[i % 2].push(t);
    }
    geos.forEach((gs, i) => g.add(new THREE.Mesh(mergeGeometries(gs), new THREE.MeshStandardMaterial({ color: i ? S2 : P, roughness: 0.9, side: THREE.DoubleSide }))));
  }
  // Suspended running track: a banked ring with a railing above the stands.
  if (spec.extras.track) {
    const ty = Math.min(H - 12, Math.max(d.topY + 12, 22)), w = 6;
    const deckMat = new THREE.MeshStandardMaterial({ color: '#8c3b2e', roughness: 0.85 });
    const railMat = new THREE.MeshStandardMaterial({ color: '#2c3036', roughness: 0.4, metalness: 0.7 });
    const facia = new THREE.MeshStandardMaterial({ color: P, roughness: 0.6 });
    for (const sz of [-1, 1]) {
      const deck = new THREE.Mesh(new THREE.BoxGeometry(L * 2, 0.5, w), deckMat); deck.position.set(0, ty, sz * (W - w / 2)); g.add(deck);
      const f = new THREE.Mesh(new THREE.BoxGeometry(L * 2, 1.4, 0.2), facia); f.position.set(0, ty - 0.4, sz * (W - w)); g.add(f);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(L * 2, 0.15, 0.15), railMat); rail.position.set(0, ty + 3.4, sz * (W - w)); g.add(rail);
    }
    for (const sx of [-1, 1]) {
      const deck = new THREE.Mesh(new THREE.BoxGeometry(w, 0.5, W * 2), deckMat); deck.position.set(sx * (L - w / 2), ty, 0); g.add(deck);
      const f = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.4, W * 2 - w * 2), facia); f.position.set(sx * (L - w), ty - 0.4, 0); g.add(f);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.15, W * 2 - w * 2), railMat); rail.position.set(sx * (L - w), ty + 3.4, 0); g.add(rail);
    }
    // Balusters.
    const bal: THREE.BufferGeometry[] = [];
    for (let x = -L + w; x <= L - w; x += 3) for (const sz of [-1, 1]) { const b = new THREE.BoxGeometry(0.1, 3.4, 0.1); b.translate(x, ty + 1.7, sz * (W - w)); bal.push(b); }
    g.add(new THREE.Mesh(mergeGeometries(bal), railMat));
  }
}

/** A plain US flag (public-domain design) drawn on a canvas. */
function flagTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 380; c.height = 200;
  const x = c.getContext('2d')!;
  for (let i = 0; i < 13; i++) { x.fillStyle = i % 2 ? '#ffffff' : '#b22234'; x.fillRect(0, i * 200 / 13, 380, 200 / 13 + 1); }
  x.fillStyle = '#3c3b6e'; x.fillRect(0, 0, 152, 200 * 7 / 13);
  x.fillStyle = '#fff';
  for (let r = 0; r < 9; r++) for (let k = 0; k < (r % 2 ? 5 : 6); k++) { x.beginPath(); x.arc(12.6 + k * 25.3 + (r % 2 ? 12.6 : 0), 10.8 + r * 10.8, 3, 0, Math.PI * 2); x.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/**
 * Documented, verifiable banner content only (everything else is generic): IHSA state titles
 * and trophy finishes from the school's IHSA records page (data/school_database.json `ihsa`).
 */
function documentedBanners(s: School): string[][] {
  const out: string[][] = [];
  for (const t of s.ihsa?.state_titles ?? []) {
    const [season, cls] = t.split(' ');
    const year = season.includes('-') ? String(Number(season.slice(0, 4)) + 1) : season;
    out.push(['IHSA STATE', 'CHAMPIONS', cls ? `CLASS ${cls}` : 'BOYS BASKETBALL', year]);
  }
  return out.slice(-8);
}

function wallTexture(spec: GymSpec): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = spec.wall; g.fillRect(0, 0, 256, 256);
  if (spec.wallKind === 'brick' || spec.wallKind === 'block') {
    const bw = spec.wallKind === 'brick' ? 32 : 64, bh = spec.wallKind === 'brick' ? 12 : 32;
    g.strokeStyle = spec.wallKind === 'brick' ? 'rgba(220,210,200,0.5)' : 'rgba(0,0,0,0.12)'; g.lineWidth = 2;
    for (let y = 0; y < 256; y += bh) { g.beginPath(); g.moveTo(0, y); g.lineTo(256, y); g.stroke(); for (let x = (y / bh) % 2 ? bw / 2 : 0; x < 256; x += bw) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + bh); g.stroke(); } }
    if (spec.wallKind === 'brick') { g.globalAlpha = 0.15; for (let i = 0; i < 300; i++) { g.fillStyle = Math.random() > 0.5 ? '#000' : '#fff'; g.fillRect(Math.random() * 256, Math.random() * 256, 6, 3); } g.globalAlpha = 1; }
  } else if (spec.wallKind === 'wood') {
    // Vertical tongue-and-groove boards.
    for (let x = 0; x < 256; x += 16) { g.fillStyle = `rgba(${x % 32 ? '60,35,15' : '255,240,220'},0.07)`; g.fillRect(x, 0, 16, 256); g.fillStyle = 'rgba(50,30,10,0.25)'; g.fillRect(x, 0, 1, 256); }
  } else if (spec.wallKind === 'panel') {
    g.strokeStyle = 'rgba(0,0,0,0.08)'; for (let x = 0; x < 256; x += 64) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 256); g.stroke(); }
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(12, 4); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Backboard, rim, net and support for one end. */
function buildHoop(dir: number, spec: GymSpec, H: number, halfL: number, roomHalfL: number, primary: string): { group: THREE.Group; net: THREE.Mesh } {
  const g = new THREE.Group();
  // Glass backboard with border and shooter's square.
  const glass = new THREE.Mesh(new THREE.BoxGeometry(0.12, 3.5, 6), new THREE.MeshPhysicalMaterial({ color: '#dfefff', transparent: true, opacity: 0.22, roughness: 0.05, metalness: 0, transmission: 0 }));
  glass.position.set(dir * (COURT.boardX + 0.06), (COURT.boardBottom + COURT.boardTop) / 2, 0); g.add(glass);
  const lineMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  const bar = (w: number, h: number, y: number, z: number): void => { const m = new THREE.Mesh(new THREE.BoxGeometry(0.14, h, w), lineMat); m.position.set(dir * (COURT.boardX + 0.06), y, z); g.add(m); };
  bar(6, 0.17, COURT.boardTop, 0); bar(6, 0.17, COURT.boardBottom, 0); bar(0.17, 3.5, (COURT.boardBottom + COURT.boardTop) / 2, 3); bar(0.17, 3.5, (COURT.boardBottom + COURT.boardTop) / 2, -3);
  bar(2, 0.12, 11.5, 0); bar(2, 0.12, 10.0, 0); bar(0.12, 1.5, 10.75, 1); bar(0.12, 1.5, 10.75, -1);
  const pad = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.6, 6.4), new THREE.MeshStandardMaterial({ color: primary })); pad.position.set(dir * (COURT.boardX + 0.15), COURT.boardBottom - 0.3, 0); g.add(pad);
  // Rim and flange.
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.045, 10, 36), new THREE.MeshStandardMaterial({ color: '#ff5a1f', roughness: 0.4, metalness: 0.5 }));
  rim.rotation.x = Math.PI / 2; rim.position.set(dir * COURT.rimX, COURT.rimY, 0); rim.castShadow = true; g.add(rim);
  const flange = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.1, 0.5), rim.material); flange.position.set(dir * (COURT.boardX - 0.25), COURT.rimY - 0.05, 0); g.add(flange);
  // Net: tapered open cylinder with a diamond texture.
  const nc = document.createElement('canvas'); nc.width = 64; nc.height = 64; const ng = nc.getContext('2d')!;
  ng.strokeStyle = '#ffffff'; ng.lineWidth = 3; for (let i = -64; i < 128; i += 16) { ng.beginPath(); ng.moveTo(i, 0); ng.lineTo(i + 64, 64); ng.stroke(); ng.beginPath(); ng.moveTo(i + 64, 0); ng.lineTo(i, 64); ng.stroke(); }
  const nt = new THREE.CanvasTexture(nc); nt.wrapS = THREE.RepeatWrapping; nt.repeat.set(6, 2);
  const net = new THREE.Mesh(new THREE.CylinderGeometry(0.74, 0.45, 1.5, 18, 4, true), new THREE.MeshStandardMaterial({ map: nt, transparent: true, alphaTest: 0.4, side: THREE.DoubleSide, color: '#ffffff' }));
  net.geometry.translate(0, -0.75, 0);
  net.position.set(dir * COURT.rimX, COURT.rimY, 0); g.add(net);
  // Support.
  const steel = new THREE.MeshStandardMaterial({ color: '#4b5058', roughness: 0.5, metalness: 0.6 });
  if (spec.basket === 'ceiling') {
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, H - COURT.boardTop, 8), steel);
    strut.position.set(dir * (COURT.boardX + 1.2), (H + COURT.boardTop) / 2, 0); g.add(strut);
    for (const sz of [-1, 1]) { const brace = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, H - COURT.boardTop + 2, 6), steel); brace.position.set(dir * (COURT.boardX + 4), (H + COURT.boardTop) / 2, sz * 3); brace.rotation.z = dir * 0.25; g.add(brace); }
    const frame = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.3, 0.3), steel); frame.position.set(dir * (COURT.boardX + 1.2), COURT.boardTop - 0.4, 0); g.add(frame);
  } else if (spec.basket === 'stanchion') {
    // Portable arena stanchion: padded base on the floor behind the baseline, boom arm to the board.
    const pad = new THREE.MeshStandardMaterial({ color: primary, roughness: 0.7 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(6, 3.2, 5), pad); base.position.set(dir * (COURT.halfLen + 7), 1.6, 0); g.add(base);
    const post = new THREE.Mesh(new THREE.BoxGeometry(1, 9, 1), pad); post.position.set(dir * (COURT.halfLen + 6), 7.5, 0); post.rotation.z = dir * 0.12; g.add(post);
    const boom = new THREE.Mesh(new THREE.BoxGeometry(COURT.halfLen + 6 - COURT.boardX, 0.6, 0.8), steel);
    boom.position.set(dir * (COURT.boardX + (COURT.halfLen + 6 - COURT.boardX) / 2), COURT.boardTop - 0.2, 0); g.add(boom);
  } else {
    // Wall-mounted: a truss from the end wall.
    const span = roomHalfL - COURT.boardX;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(span, 0.4, 0.4), steel); arm.position.set(dir * (COURT.boardX + span / 2), 11.3, 0); g.add(arm);
    for (const sz of [-1.5, 1.5]) { const a2 = new THREE.Mesh(new THREE.BoxGeometry(span, 0.25, 0.25), steel); a2.position.set(dir * (COURT.boardX + span / 2), 9.6, sz); g.add(a2); }
    const wp = new THREE.Mesh(new THREE.BoxGeometry(0.8, 8, 6), new THREE.MeshStandardMaterial({ color: primary })); wp.position.set(dir * (roomHalfL - 0.4), 4, 0); g.add(wp);
  }
  void halfL;
  return { group: g, net };
}
