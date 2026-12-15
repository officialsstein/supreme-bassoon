// The match presenter: owns the three.js scene for one game (gym, crowd, rigs, ball, officials,
// coaches, managers), reads the Match each frame and poses everything. It never changes the
// match; it only reads it, so the same Match runs headless in tests.
import * as THREE from 'three';
import type { School } from '../data/db';
import type { Match } from '../match/engine';
import { COURT } from '../match/court';
import type { MatchEvent, MP } from '../match/types';
import { CameraRig, type CamTarget } from './camera';
import { Crowd, type CrowdTheme } from './crowd';
import { buildGym, type GymBuild } from './gym';
import { type AnimState, type Rig, buildRig, coachOutfit, managerOutfit, newAnim, officialOutfit, playerOutfit, poseRig, poseSimple } from './people';
import { abbrev, shade } from './textures';
import { Human, type HumanSpec, clothMaterial, humans } from './humans';
import { designFor, fabricNormal, hash, jerseyWrap, refWrap, shortsWrap, teeWrap } from './uniforms';
import { mobileDevice } from '../save/saves';
import { PostChain, envIntensity, loadEnvironment } from './post';

/** Graphics settings the view honours. */
export interface GfxSettings { quality: 0 | 1 | 2; shadows: boolean; crowdDensity: 0 | 1 | 2; pixelRatio: number; showNames: boolean }

/** One recorded frame for instant replay. */
interface Frame { t: number; p: Float32Array; b: [number, number, number] }
const P_STRIDE = 6; // x, y, z, face, act index, runPhase

const ACTS = ['idle', 'move', 'dribble', 'shoot', 'layup', 'dunk', 'pass', 'catch', 'jump', 'block', 'steal', 'stumble', 'ft', 'inbound', 'celebrate', 'screen', 'boxout', 'sit', 'huddle', 'dejected'] as const;

/** Extra people placed by the presenter (not simulated by the engine). */
interface Extra { rig: Rig | null; hum: Human | null; x: number; z: number; face: number; speed: number; phase: number; mode: number; role: string; team: number }

/**
 * Builds and runs the 3D view of a match.
 * @example const view = new MatchView(renderer, match, settings, 'white-out'); view.frame(dt);
 */
export class MatchView {
  readonly scene = new THREE.Scene();
  readonly cam: CameraRig;
  readonly gym: GymBuild;
  readonly crowd: Crowd;
  private rigs: (Rig | null)[] = []; private anims: AnimState[] = [];
  /** Skinned people (null where the primitive figure is used: low quality, or models not loaded). */
  private hums: (Human | null)[] = [];
  private ball: THREE.Mesh; private ballShadow: THREE.Mesh;
  private ring: THREE.Mesh; // user indicator
  private extras: Extra[] = [];
  private netWobble = [0, 0];
  private frames: Frame[] = []; private recT = 0;
  replay: { i: number; speed: number; active: boolean } = { i: 0, speed: 0.5, active: false };
  private home: School; private away: School;
  private labelSprites: THREE.Sprite[] = [];
  private post: PostChain | null = null;
  private disposed = false;

  constructor(private renderer: THREE.WebGLRenderer, private m: Match, private gfx: GfxSettings, theme: CrowdTheme) {
    this.home = m.cfg.home.school; this.away = m.cfg.away.school;
    this.scene.background = new THREE.Color('#0d0f12');
    this.gym = buildGym(this.home, gfx.quality, [], m.cfg.neutral ? 'state-finals' : 'home');
    this.scene.add(this.gym.group);
    // Round 5: image-based lighting (Medium/High) and AO post chain (High).
    if (gfx.quality > 0) {
      void loadEnvironment(renderer).then((t) => {
        if (!t || this.disposed) return;
        this.scene.environment = t; this.scene.environmentIntensity = envIntensity(!!this.gym.spec.dark);
      });
    }
    renderer.shadowMap.enabled = gfx.shadows;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    this.crowd = new Crowd(this.gym.seats, this.home, this.away, theme, m.cfg.crowd, gfx.crowdDensity, m.cfg.seed ^ 77, gfx.quality > 0 ? humans() : null);
    this.scene.add(this.crowd.group);
    this.cam = new CameraRig(renderer.domElement.clientWidth / Math.max(1, renderer.domElement.clientHeight));
    if (gfx.quality >= 2) this.post = new PostChain(renderer, this.scene, this.cam.cam);
    const bd = this.gym.bounds;
    this.cam.room = { halfL: bd.maxX, halfW: bd.maxZ, H: bd.maxY + 2, standTop: this.gym.stands.top, standBack: this.gym.stands.back };
    // Players.
    const L = gfx.quality > 0 ? humans() : null;
    // Jersey detail: 2x textures and the mesh-fabric normal map on Medium/High, except on phones.
    const sharp = gfx.quality >= 2 || (gfx.quality === 1 && !mobileDevice());
    const texK = sharp ? 2 : 1;
    for (const p of m.players) {
      const setup = p.team === 0 ? m.cfg.home : m.cfg.away;
      const u = setup.school.uniforms[setup.uniform];
      const build = p.p.look.build * (0.92 + (p.p.weightLb - 160) / 600);
      let root: THREE.Object3D;
      if (L) {
        const lk = p.p.look, sch = setup.school, des = designFor(sch);
        const sockColor = hash(sch.id) % 3 === 0 ? u.body : '#f2f2f2';
        const wear: HumanSpec['wear'] = [
          { g: 'tank', m: clothMaterial(jerseyWrap(sch, u, p.p.number, p.p.last, des, texK), 0.75, sharp ? fabricNormal() : undefined) },
          { g: 'shorts', m: clothMaterial(shortsWrap(sch, u, p.p.number, des, texK), 0.75, sharp ? fabricNormal() : undefined) },
          { g: lk.sockHeight ? 'socksHigh' : 'socksLow', m: clothMaterial(sockColor, 0.95) },
          { g: 'shoes', m: clothMaterial(SHOES[lk.shoe % SHOES.length], 0.45) },
        ];
        if (lk.armSleeve === 1) wear.push({ g: 'sleeveL', m: clothMaterial('#151515', 0.6) });
        if (lk.armSleeve === -1) wear.push({ g: 'sleeveR', m: clothMaterial(u.body === '#ffffff' ? '#f4f4f4' : '#151515', 0.6) });
        if (lk.legSleeve) wear.push({ g: 'legSleeve', m: clothMaterial('#151515', 0.6) });
        if (lk.kneeSleeve) wear.push({ g: 'kneePad', m: clothMaterial('#1d1d1d', 0.6) });
        if (lk.headband) wear.push({ g: 'headband', m: clothMaterial(u.trim, 0.9) });
        const lean = p.p.pos === 'PG' || p.p.pos === 'SG' || (p.p.pos === 'SF' && p.p.weightLb < 205);
        const hum = new Human(L, { gender: 'male', heightFt: p.heightFt, build: 0.97 + (build - 1) * 0.35, body: lean ? 'lean' : 'athletic', skin: skinIndex(lk.skin), hair: lk.hair, hairColor: lk.hairColor, wear });
        this.hums.push(hum); this.rigs.push(null); root = hum.root;
      } else {
        const rig = buildRig(p.heightFt, build, p.p.look, playerOutfit(setup.school, u, p.p.number, p.p.last, p.p.look.shoe));
        this.hums.push(null); this.rigs.push(rig); root = rig.root;
      }
      this.scene.add(root); this.anims.push(newAnim());
      if (gfx.showNames) { const s = nameSprite(`${p.p.number} ${p.p.last}`); s.position.y = p.heightFt + 1.6; root.add(s); this.labelSprites.push(s); }
    }
    // Ball.
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(0.39, 24, 16), new THREE.MeshStandardMaterial({ map: ballTexture(), roughness: 0.55 }));
    this.ball.castShadow = true; this.scene.add(this.ball);
    this.ballShadow = new THREE.Mesh(new THREE.CircleGeometry(0.4, 16), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.3, depthWrite: false }));
    this.ballShadow.rotation.x = -Math.PI / 2; this.scene.add(this.ballShadow);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(1.3, 1.65, 32), new THREE.MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: 0.85, depthWrite: false }));
    this.ring.rotation.x = -Math.PI / 2; this.ring.position.y = 0.03; this.scene.add(this.ring);
    // Officials (NFHS three-person crew), coaches, student managers, scorers.
    // Who they are is generated from the game seed: fictional people, varied each game.
    const rs = m.cfg.seed >>> 0;
    const pick = (i: number, n: number): number => (hash(String(rs + i * 7919)) % n);
    const adult = (i: number, h: number, b: number, wear: HumanSpec['wear'], gender?: 'male' | 'female'): HumanSpec => {
      const g = gender ?? (pick(i, 4) === 0 ? 'female' : 'male');
      return { gender: g, heightFt: g === 'female' ? h - 0.35 : h, build: b, skin: pick(i + 1, 8), hair: pick(i + 2, 8), hairColor: pick(i + 3, 6), beard: g === 'male' && pick(i + 4, 3) === 0, wear };
    };
    const slacks = (c: string): HumanSpec['wear'] => [{ g: 'pants', m: clothMaterial(c, 0.8) }, { g: 'shoes', m: clothMaterial('#141414', 0.4) }];
    for (let i = 0; i < 3; i++) {
      this.addExtra(L ? adult(10 + i, 5.95, 1.05, [{ g: 'tee', m: clothMaterial(refWrap()) }, ...slacks('#121212')]) : null, buildRig, 5.95, 1.05, look(i + 2, 0), officialOutfit(), 'ref', -1);
    }
    for (const team of [0, 1]) {
      const s = team === 0 ? this.home : this.away;
      this.addExtra(L ? adult(20 + team, 5.95, 1.12, [{ g: 'longsleeve', m: clothMaterial(shade(s.colors.primary, -0.1), 0.85) }, ...slacks('#2a2a2e')]) : null, buildRig, 5.9, 1.1, look(team * 3 + 1, 3), coachOutfit(s, false), 'head-coach', team);
      this.addExtra(L ? adult(30 + team, 5.8, 1.0, [{ g: 'tee', m: clothMaterial(s.colors.secondary, 0.85) }, ...slacks('#33343a')]) : null, buildRig, 5.8, 1.0, look(team * 2 + 4, 2), coachOutfit(s, true), 'assistant', team);
      this.addExtra(L ? adult(40 + team, 5.5, 0.92, [{ g: 'tee', m: clothMaterial(teeWrap(s, s.colors.primary, s.colors.secondary === '#ffffff' ? '#ffffff' : s.colors.secondary)) }, ...slacks('#3a3a3e')]) : null, buildRig, 5.5, 0.95, look(team + 5, 1), managerOutfit(s), 'manager', team);
    }
    for (let i = 0; i < 2; i++) this.addExtra(L ? adult(50 + i, 5.7, 1.0, [{ g: 'tee', m: clothMaterial(i ? this.home.colors.secondary : this.home.colors.primary, 0.85) }, ...slacks('#2e2e33')]) : null, buildRig, 5.7, 1, look(i + 1, 4), coachOutfit(this.home, i === 1), 'scorer', 0);
  }

  private addExtra(spec: HumanSpec | null, make: typeof buildRig, h: number, b: number, lk: Parameters<typeof buildRig>[2], o: Parameters<typeof buildRig>[3], role: string, team: number): void {
    const L = humans();
    const hum = spec && L ? new Human(L, spec) : null;
    const rig = hum ? null : make(h, b, lk, o);
    this.scene.add(hum ? hum.root : rig!.root);
    this.extras.push({ rig, hum, x: 0, z: -COURT.halfWid - 4, face: Math.PI / 2, speed: 0, phase: Math.random(), mode: 0, role, team });
  }

  /** Window resize. */
  resize(w: number, h: number): void { this.cam.cam.aspect = w / Math.max(1, h); this.cam.cam.updateProjectionMatrix(); this.post?.resize(this.renderer); }

  /** Draws the scene through the post chain when there is one (High quality). */
  render(): void { if (this.post) this.post.render(); else this.renderer.render(this.scene, this.cam.cam); }

  /** Consumes this frame's match events for visual reactions. */
  onEvents(evs: MatchEvent[]): void {
    for (const e of evs) {
      if (e.t === 'score') {
        const dir = this.m.dir(e.team);
        this.netWobble[dir > 0 ? 1 : 0] = 1;
        this.crowd.react(e.team, e.pts >= 3 || e.dunk ? 0.9 : e.and1 ? 0.8 : 0.5);
        if (e.dunk && !document.body.classList.contains("rm")) this.cam.kick(0.6);
        if (e.dunk || e.and1 || e.clutch) this.crowd.onHighlight();
      }
      if (e.t === 'swish' || e.t === 'net') { const b = this.m.ball; this.netWobble[b.x > 0 ? 1 : 0] = 1; }
      if (e.t === 'block' || e.t === 'steal') this.crowd.react(e.team, 0.6);
      if (e.t === 'miss') this.crowd.onMiss(e.team, this.m.lateClose());
      if (e.t === 'final') this.crowd.react(0, 1);
    }
  }

  /** Renders one frame (dt seconds of wall time). */
  frame(dt: number, ctrlPid: string | null): void {
    const m = this.m;
    if (this.replay.active) { this.playReplay(dt); }
    else {
      this.record(dt);
      this.poseFromMatch(dt, ctrlPid);
    }
    // Officials, bench staff.
    this.updateExtras(dt);
    // Nets.
    for (let i = 0; i < 2; i++) {
      const w = this.netWobble[i]; const net = this.gym.nets[i];
      net.scale.set(1 - w * 0.12 * Math.sin(w * 20), 1 + w * 0.25, 1 - w * 0.12 * Math.cos(w * 18));
      this.netWobble[i] = Math.max(0, w - dt * 1.4);
    }
    // Scoreboards.
    const [hs, as] = m.score();
    const shot = m.rules.shot_clock > 0 ? m.shotClock : null;
    this.gym.scoreboard.update(hs, as, m.clock, m.period, shot, m.teams[0].fouls, m.teams[1].fouls);
    for (const sc of this.gym.shotClocks) sc.update(shot !== null && m.phase !== 'final' && m.phase !== 'break' ? shot : null);
    const late = m.period >= m.rules.periods && m.clock < 120 && Math.abs(hs - as) <= 6 ? 1 : 0;
    const cp = this.cam.cam.position;
    this.crowd.clearX = cp.x; this.crowd.clearY = cp.y; this.crowd.clearZ = cp.z;
    // Stadium pulse drives the stands: chants on the beat when it is loud, arms up behind the
    // basket on visiting free throws, and a higher baseline energy.
    const pl = m.pulse;
    this.crowd.chantBps = pl.chanting() && m.phase !== 'live' ? 1.1 + pl.level * 0.5 : pl.roaring() ? 1.4 : 0;
    this.crowd.distract = !m.cfg.neutral && m.pending.kind === 'ft' && m.pending.team === 1;
    this.crowd.excite = Math.max(this.crowd.excite, pl.level * 0.85);
    this.crowd.update(dt, Math.max(late, m.lateClose()));
    // Camera target.
    const b = this.ball.position;
    const pt = ctrlPid ? m.players.find(p => p.p.id === ctrlPid) : undefined;
    const attack = m.poss >= 0 ? m.dir(m.poss as 0 | 1) : 1;
    let fx = 0, fz = 0, n = 0;
    for (const p of m.players) if (p.onCourt) { fx += p.x; fz += p.z; n++; }
    const tgt: CamTarget = { ballX: b.x, ballY: b.y, ballZ: b.z, focusX: n ? fx / n : 0, focusZ: n ? fz / n : 0, attackDir: attack, px: pt?.x ?? b.x, pz: pt?.z ?? b.z, pface: pt?.face ?? 0 };
    this.cam.update(tgt, dt);
    this.render();
  }

  private poseFromMatch(dt: number, ctrlPid: string | null): void {
    const m = this.m, bl = m.ball;
    for (let i = 0; i < m.players.length; i++) {
      const p = m.players[i];
      const defending = m.poss >= 0 && p.team !== m.poss && p.onCourt;
      const hum = this.hums[i];
      if (hum) {
        const dir = m.dir(p.team);
        hum.posePlayer(p, { defending, hasBall: bl.holder === p, ball: bl, rim: { x: dir * COURT.rimX, y: COURT.rimY, z: 0 }, idx: i }, dt);
      } else poseRig(this.rigs[i]!, p, this.anims[i], dt, defending, bl.holder === p, bl.y);
    }
    this.ball.position.set(bl.x, bl.y, bl.z);
    this.ball.rotation.x += (bl.mode === 'air' ? 8 : Math.hypot(bl.vx, bl.vz) / 0.39) * dt * 0.5;
    this.ballShadow.position.set(bl.x, 0.02, bl.z);
    (this.ballShadow.material as THREE.MeshBasicMaterial).opacity = Math.max(0.05, 0.35 - bl.y * 0.02);
    const c: MP | undefined = ctrlPid ? m.players.find(p => p.p.id === ctrlPid && p.onCourt) : undefined;
    this.ring.visible = !!c && m.phase !== 'final';
    if (c) { this.ring.position.x = c.x; this.ring.position.z = c.z; }
  }

  private updateExtras(dt: number): void {
    const m = this.m, b = m.ball;
    const attack = m.poss >= 0 ? m.dir(m.poss as 0 | 1) : 1;
    let refI = 0;
    for (const e of this.extras) {
      let tx = e.x, tz = e.z, face = e.face, mode = 0;
      if (e.role === 'ref') {
        // Lead on the end line, trail behind the play on the near side, centre opposite.
        if (refI === 0) { tx = attack * (COURT.halfLen + 1.5); tz = THREE.MathUtils.clamp(b.z * 0.5 + 8, -18, 18); face = attack > 0 ? Math.PI : 0; }
        else if (refI === 1) { tx = THREE.MathUtils.clamp(b.x - attack * 12, -COURT.halfLen + 4, COURT.halfLen - 4); tz = -COURT.halfWid - 1.5; face = Math.PI / 2; }
        else { tx = THREE.MathUtils.clamp(b.x - attack * 4, -COURT.halfLen + 6, COURT.halfLen - 6); tz = COURT.halfWid + 1.5; face = -Math.PI / 2; }
        if (m.phase === 'jumpball' && m.phaseT < 2) { tx = refI === 0 ? 0 : refI === 1 ? -12 : 12; tz = refI === 0 ? 1.5 : refI === 1 ? -COURT.halfWid - 1 : COURT.halfWid + 1; face = refI === 0 ? -Math.PI / 2 : refI === 1 ? Math.PI / 2 : -Math.PI / 2; }
        if (m.phase === 'dead' || m.phase === 'ft') mode = refI === 0 ? 2 : 0;
        refI++;
      } else if (e.role === 'head-coach') {
        const sx = e.team === 0 ? -1 : 1;
        const standing = m.phase === 'live' || m.phase === 'inbound';
        tx = sx * (THREE.MathUtils.clamp(Math.abs(b.x), 8, 26)); tz = -COURT.halfWid - 1.6; face = Math.PI / 2;
        mode = standing ? (m.phaseT % 6 < 1.5 ? 5 : 0) : m.phase === 'timeout' ? 0 : 3;
        if (m.phase === 'timeout' || m.phase === 'break') { tx = sx * 14; tz = -COURT.halfWid - 1.2; }
      } else if (e.role === 'assistant') {
        const sx = e.team === 0 ? -1 : 1; tx = sx * 6.5; tz = -COURT.halfWid - 3; face = Math.PI / 2; mode = m.phase === 'live' ? 4 : 0;
      } else if (e.role === 'manager') {
        const sx = e.team === 0 ? -1 : 1; tx = sx * 27; tz = -COURT.halfWid - 4.6; face = Math.PI / 2; mode = m.phase === 'timeout' ? 1 : 4;
        if (m.phase === 'timeout') { tx = sx * 18; tz = -COURT.halfWid - 0.5; }
      } else if (e.role === 'scorer') { tx = this.extras.indexOf(e) % 2 ? 2.5 : -2.5; tz = -COURT.halfWid - 5.8; face = Math.PI / 2; mode = 4; }
      const dx = tx - e.x, dz = tz - e.z, d = Math.hypot(dx, dz);
      const sp = Math.min(d * 3, e.role === 'ref' ? 16 : 8);
      if (d > 0.05) { e.x += dx / d * sp * dt; e.z += dz / d * sp * dt; }
      e.speed = sp; e.phase += sp * dt * 0.3;
      const moveFace = sp > 2 ? Math.atan2(dz, dx) : face;
      let da = moveFace - e.face; while (da > Math.PI) da -= Math.PI * 2; while (da < -Math.PI) da += Math.PI * 2;
      e.face += da * Math.min(1, dt * 8);
      e.mode = sp > 2 ? 1 : mode;
      if (e.hum) {
        // Coaches fold their arms or talk now and then while play is on; managers and scorers sit.
        const flavour = e.mode === 0 && (e.role === 'head-coach' || e.role === 'assistant') ? (Math.floor(m.time / 9 + e.team) % 3 === 1 ? 6 : Math.floor(m.time / 9 + e.team) % 3 === 2 ? 7 : 0) : e.mode;
        e.hum.poseExtra(e.x, e.z, e.face, sp > 2 ? sp : 0, flavour, dt, this.extras.indexOf(e));
      } else poseSimple(e.rig!, e.x, e.z, e.face, sp > 2 ? sp : 0, e.phase, e.mode, dt);
    }
  }

  // ------------------------------------------------------------ instant replay
  private record(dt: number): void {
    this.recT += dt;
    if (this.recT < 1 / 30) return; this.recT = 0;
    const m = this.m, arr = new Float32Array(m.players.length * P_STRIDE);
    m.players.forEach((p, i) => {
      const o = i * P_STRIDE;
      arr[o] = p.x; arr[o + 1] = p.y; arr[o + 2] = p.z; arr[o + 3] = p.face; arr[o + 4] = ACTS.indexOf(p.act); arr[o + 5] = p.runPhase;
    });
    this.frames.push({ t: m.time, p: arr, b: [m.ball.x, m.ball.y, m.ball.z] });
    if (this.frames.length > 30 * 10) this.frames.shift();
  }

  /** Starts an instant replay of the last `sec` seconds. Returns false when nothing is recorded. */
  startReplay(sec = 6): boolean {
    if (this.frames.length < 10) return false;
    this.replay = { i: Math.max(0, this.frames.length - Math.round(sec * 30)), speed: 0.5, active: true };
    return true;
  }
  /** Ends the replay. */
  stopReplay(): void { this.replay.active = false; }

  private playReplay(dt: number): void {
    const f = this.frames[Math.min(this.frames.length - 1, Math.floor(this.replay.i))];
    this.replay.i += dt * 30 * this.replay.speed;
    if (this.replay.i >= this.frames.length - 1) { this.replay.active = false; return; }
    const m = this.m;
    // Pose with a scratch MP built from the recorded frame.
    m.players.forEach((p, i) => {
      const o = i * P_STRIDE;
      const fake: MP = { ...p, x: f.p[o], y: f.p[o + 1], z: f.p[o + 2], face: f.p[o + 3], act: ACTS[f.p[o + 4]] ?? 'idle', runPhase: f.p[o + 5], vx: 0, vz: 0 };
      const nf = this.frames[Math.min(this.frames.length - 1, Math.floor(this.replay.i) + 1)];
      fake.vx = (nf.p[o] - f.p[o]) * 30; fake.vz = (nf.p[o + 2] - f.p[o + 2]) * 30;
      const hum = this.hums[i];
      if (hum) {
        const nb = nf.b, vb = { x: f.b[0], y: f.b[1], z: f.b[2], vx: (nb[0] - f.b[0]) * 30, vy: (nb[1] - f.b[1]) * 30, vz: (nb[2] - f.b[2]) * 30, mode: 'air' };
        const near = Math.hypot(vb.x - fake.x, vb.z - fake.z) < 1.6 && vb.y < fake.heightFt * 1.3;
        hum.posePlayer(fake, { defending: false, hasBall: near, ball: vb, rim: { x: m.dir(p.team) * COURT.rimX, y: COURT.rimY, z: 0 }, idx: i }, dt);
      } else poseRig(this.rigs[i]!, fake, this.anims[i], dt, false, false, f.b[1]);
    });
    this.ball.position.set(f.b[0], f.b[1], f.b[2]);
    this.ballShadow.position.set(f.b[0], 0.02, f.b[2]);
  }

  /** Frees GPU resources. */
  dispose(): void {
    this.disposed = true; this.post?.dispose();
    for (const h of this.hums) h?.dispose();
    for (const e of this.extras) e.hum?.dispose();
    this.scene.traverse(o => {
      if (o instanceof THREE.Mesh || o instanceof THREE.InstancedMesh) {
        o.geometry.dispose();
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const mt of mats) { (mt as THREE.MeshStandardMaterial).map?.dispose(); mt.dispose(); }
      }
    });
  }

  /** Short label for HUD use. */
  static abbrev = abbrev;
}

function look(skin: number, hair: number): { skin: number; hair: number; hairColor: number; headband: boolean; armSleeve: 0; legSleeve: boolean; kneeSleeve: boolean; sockHeight: number } {
  return { skin, hair, hairColor: (skin + hair) % 5, headband: false, armSleeve: 0, legSleeve: false, kneeSleeve: false, sockHeight: 1 };
}

const SHOES = ['#f4f4f4', '#111111', '#c8202b', '#1e4fb5', '#e8e8e8', '#f2b705'];
/** Generated players carry skin as 0..1; older saves as an index. */
const skinIndex = (s: number): number => (s < 1 ? Math.floor(s * 8) : Math.round(s));

let ballTex: THREE.CanvasTexture | null = null;
function ballTexture(): THREE.CanvasTexture {
  if (ballTex) return ballTex;
  const c = document.createElement('canvas'); c.width = 256; c.height = 128; const g = c.getContext('2d')!;
  g.fillStyle = '#d0641f'; g.fillRect(0, 0, 256, 128);
  g.globalAlpha = 0.25; for (let i = 0; i < 3000; i++) { g.fillStyle = Math.random() > 0.5 ? '#000' : '#ffb070'; g.fillRect(Math.random() * 256, Math.random() * 128, 1, 1); } g.globalAlpha = 1;
  g.strokeStyle = '#1a0d05'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(0, 64); g.lineTo(256, 64); g.stroke();
  for (const x of [64, 192]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 128); g.stroke(); }
  for (const x of [0, 128]) { g.beginPath(); g.ellipse(x + 64, 64, 40, 64, 0, -Math.PI / 2, Math.PI / 2); g.stroke(); }
  ballTex = new THREE.CanvasTexture(c); ballTex.colorSpace = THREE.SRGBColorSpace;
  return ballTex;
}

function nameSprite(text: string): THREE.Sprite {
  const c = document.createElement('canvas'); c.width = 256; c.height = 48; const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(0, 0, 256, 48);
  g.fillStyle = '#fff'; g.font = 'bold 26px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 128, 25);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  s.scale.set(4, 0.75, 1);
  return s;
}
