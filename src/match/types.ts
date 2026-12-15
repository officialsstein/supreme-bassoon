// Runtime types of a live match. Pure data: no three.js, no DOM, so the engine runs in Node.
import type { DifficultyId, Rules, School } from '../data/db';
import type { Player } from '../sim/players';

/** What a player's body is doing (drives the animation state machine in the renderer). */
export type Act =
  | 'idle' | 'move' | 'dribble' | 'shoot' | 'layup' | 'dunk' | 'pass' | 'catch' | 'jump' | 'block'
  | 'steal' | 'stumble' | 'ft' | 'inbound' | 'celebrate' | 'screen' | 'boxout' | 'sit' | 'huddle' | 'dejected';

/** Dribble move currently being performed. */
export type DribbleMove = 'crossover' | 'behind' | 'between' | 'spin' | 'hesitation' | 'retreat' | 'stepback' | 'inout' | null;

/** How a shot is taken, for the renderer (the engine's shot kind decides scoring). */
export type ShotStyle = 'jumper' | 'fade' | 'hook' | 'floater' | 'layup' | 'reverse' | 'euro' | 'dunk1' | 'dunk2' | 'tomahawk' | 'ft';

/** A player on a match roster at runtime. */
export interface MP {
  idx: number; team: 0 | 1; p: Player; name: string;
  x: number; z: number; vx: number; vz: number; face: number; y: number; vy: number;
  onCourt: boolean; benchX: number; benchZ: number;
  energy: number; fouls: number; secOnCourt: number;
  act: Act; actT: number; actDur: number;
  tx: number; tz: number; want: number; // target and desired speed factor (0 stop, 1 run, 1.35 sprint)
  faceTarget: number | null;
  runPhase: number; dribbleT: number; hand: 1 | -1; move: DribbleMove; moveT: number;
  thinkT: number; laneT: number; beatenT: number; closelyT: number;
  catchT: number; dribbledSinceCatch: boolean; pickedUp: boolean;
  heightFt: number; reachFt: number; jumpV: number; maxRun: number; maxSprint: number; accel: number;
  user: boolean; assign: number; // index of matched opponent (team-local index), -1 none
  role: number; // offensive slot 0..4
  shotHot: number; // confidence -1..1 from recent makes/misses
  screenT: number; jumpCd: number; stealCd: number;
  releaseWant: number; // user shot release request (meter), -1 none
  lastSub: number; // game seconds at the last substitution in/out
  /** Style of the current or last shot (renderer). */
  style: ShotStyle;
}

/** A shot in flight. */
export interface ShotInfo {
  shooter: MP; three: boolean; value: number; kind: 'jumper' | 'layup' | 'dunk' | 'ft' | 'hook' | 'floater';
  u: number; v: number; dir: number;
  assistFrom: MP | null; secondChance: boolean; fastBreak: boolean;
  fouledBy: MP | null; counted: boolean; made: boolean; touchedRim: boolean;
  releasedAt: number; beforeBuzzer: boolean; pMake: number; timing: number; blocked: boolean;
  ftLast?: boolean;
}

/** A pass in flight. */
export interface PassInfo { from: MP; to: MP; kind: 'chest' | 'bounce' | 'overhead' | 'lob'; rolled: Set<number>; inbound: boolean }

/** Ball state. */
export interface BallState {
  x: number; y: number; z: number; vx: number; vy: number; vz: number; spin: number;
  mode: 'held' | 'air' | 'loose' | 'dead';
  holder: MP | null; shot: ShotInfo | null; pass: PassInfo | null;
  lastTouch: 0 | 1; lastToucher: MP | null; airT: number;
}

/** What happens after a dead ball. */
export type Pending =
  | { kind: 'inbound'; team: 0 | 1; x: number; z: number; baseline: boolean; reason: string }
  | { kind: 'ft'; team: 0 | 1; shooter: MP; n: number; total: number; oneAndOne: boolean; thenPossession?: 0 | 1 }
  | { kind: 'periodEnd' }
  | { kind: 'none' };

/** Match phases (game-state machine). */
export type Phase = 'pregame' | 'jumpball' | 'live' | 'dead' | 'inbound' | 'ft' | 'timeout' | 'break' | 'final';

/** Defensive schemes. */
/** Defensive schemes: man, three zones, a match-up zone, box-and-one, and the two presses. */
export type Scheme = 'man' | 'zone23' | 'zone32' | 'zone131' | 'matchup' | 'boxone' | 'press' | 'zonepress';
/** Off-ball set plays run by the AI (and callable from the Strategy menu). */
export type PlayKind = 'pindown' | 'flare' | 'backscreen';

/** Events for renderer, audio, commentary and PA. */
export type MatchEvent =
  | { t: 'bounce'; x: number; z: number; v: number }
  | { t: 'rim'; v: number } | { t: 'board'; v: number } | { t: 'swish' } | { t: 'net' }
  | { t: 'squeak'; x: number; z: number }
  | { t: 'whistle'; reason: string }
  | { t: 'buzzer'; kind: 'period' | 'shot' | 'game' }
  | { t: 'score'; team: 0 | 1; pts: number; pid: string; kind: string; three: boolean; dunk: boolean; and1: boolean; clutch: boolean }
  | { t: 'miss'; team: 0 | 1; pid: string; three: boolean }
  | { t: 'block'; team: 0 | 1; pid: string }
  | { t: 'steal'; team: 0 | 1; pid: string }
  | { t: 'foul'; team: 0 | 1; pid: string; kind: string; shooting: boolean }
  | { t: 'turnover'; team: 0 | 1; pid: string; kind: string }
  | { t: 'violation'; team: 0 | 1; kind: string }
  | { t: 'ft'; team: 0 | 1; pid: string; made: boolean; n: number; total: number }
  | { t: 'timeout'; team: 0 | 1; left: number }
  | { t: 'sub'; team: 0 | 1; inId: string; outId: string }
  | { t: 'period'; period: number; ended: boolean }
  | { t: 'final' }
  | { t: 'tip' }
  | { t: 'rebound'; team: 0 | 1; pid: string; off: boolean }
  | { t: 'pass'; kind: string } | { t: 'catch' } | { t: 'shot'; pid: string; kind: string; three: boolean }
  | { t: 'move'; pid: string; move: string }
  | { t: 'run'; team: 0 | 1; pts: number };

/** One side's setup. */
export interface TeamSetup {
  school: School; roster: Player[]; uniform: 'home' | 'away' | 'alternate';
  control: 'cpu' | 'user'; userPid?: string; // userPid locks the user to one player (MyCareer-style)
}
/** Everything a match needs. */
export interface MatchConfig {
  home: TeamSetup; away: TeamSetup; rules: Rules; difficulty: DifficultyId; seed: number;
  autoSubs: boolean; sliders: Record<string, number>; crowd: number; // 0..1 attendance fill
  rivalry: number; // 0..1
  shotMeter: boolean; timingWindowMul: number;
  /** Neutral site (state semifinals/finals): no home-court crowd edge, played in the finals arena. */
  neutral?: boolean;
}

/** Per-frame user input, already converted to court space by the caller. */
export interface UserInput {
  mx: number; mz: number; sprint: boolean;
  shoot: boolean; pass: boolean; bounce: boolean; lob: boolean; moveBtn: boolean; switchP: boolean;
  steal: boolean; jump: boolean; timeout: boolean; screen: boolean; post: boolean;
}

/** An empty input. */
export const noInput = (): UserInput => ({ mx: 0, mz: 0, sprint: false, shoot: false, pass: false, bounce: false, lob: false, moveBtn: false, switchP: false, steal: false, jump: false, timeout: false, screen: false, post: false });
