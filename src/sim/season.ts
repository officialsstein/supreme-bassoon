// Season layer: schedule generation, statewide simulation, results-based Elo rankings,
// conference standings, the IHSA-style state series bracket, fictional news/social feed and
// the dynasty offseason (progression, graduation, freshmen, coaching carousel, college offers).
//
// High-school programs do not recruit players (IHSA by-laws restrict it), so "recruiting" here
// is college recruiting OF your players, driven by exposure, plus incoming freshmen from the
// program's youth pipeline. That is a deliberate authenticity choice.
import { type Rng, hashStr, makeRng, normal, shuffle } from '../core/rng';
import { type School, allSchools } from '../data/db';
import seasonTuning from '../../data/season_tuning.json';
import { type Player, assignNumbers, makePlayer, makeRoster, overall, sortRoster } from './players';
import { type SimResult, simGame } from './quicksim';
import { type BoxScore, totals } from './stats';

const ST = seasonTuning.season, PR = seasonTuning.progression, RC = seasonTuning.recruiting;
export type ClassId = School['classification'];
export const CLASSES: ClassId[] = ['1A', '2A', '3A', '4A'];

/** One scheduled game. */
export interface Game {
  id: string; week: number; home: string; away: string; kind: 'conference' | 'nonconference' | 'tournament' | 'playoff';
  label?: string; neutral?: boolean;
  result?: { score: [number, number]; ot: number; played: boolean; topHome?: string; topAway?: string };
}
/** A team's season record. */
export interface Record { w: number; l: number; cw: number; cl: number; pf: number; pa: number; streak: number }
/** News item (fictional outlet; generated from results only). */
export interface NewsItem { week: number; kind: 'news' | 'social'; author: string; text: string; school?: string }

/** Bracket node. */
export interface BracketGame { round: number; slot: number; a: string | null; b: string | null; seedA: number; seedB: number; winner: string | null; score?: [number, number]; site?: string }
/** One class's state series. */
export interface Bracket { cls: ClassId; size: number; rounds: string[]; games: BracketGame[]; third: BracketGame | null; champion: string | null; seeds: string[] }

/** Player season stats (for leaders and awards). */
export interface PlayerSeason { gp: number; pts: number; reb: number; ast: number; stl: number; blk: number; fgm: number; fga: number; tpm: number; tpa: number }

/** Persistent world state for a season/dynasty. */
export interface World {
  version: 1; seed: number; year: number; week: number; userSchool: string | null;
  phase: 'preseason' | 'regular' | 'postseason' | 'offseason';
  elo: Record_<number>; records: Record_<Record>;
  games: Game[]; brackets: Partial<Record_<Bracket>>;
  news: NewsItem[]; userRoster: Player[] | null; rosterOverrides: Record_<Player[]>;
  playerStats: Record_<PlayerSeason>;
  programDelta: Record_<Partial<School['ratings']>>; coachYears: Record_<number>;
  history: { year: number; champions: Record_<string>; userRecord?: string; userFinish?: string }[];
  titlesWon: Record_<string[]>; // school id -> banner lines
}
type Record_<T> = { [k: string]: T };

/** Effective school with dynasty rating changes applied. */
export function effSchool(w: World, s: School): School {
  const d = w.programDelta[s.id];
  if (!d) return s;
  const r = { ...s.ratings };
  for (const [k, v] of Object.entries(d)) (r as Record_<number>)[k] = Math.max(25, Math.min(99, (r as Record_<number>)[k] + (v ?? 0)));
  return { ...s, ratings: r };
}

/** Roster for a school this season: user roster persists; CPU rosters regenerate from the seed. */
export function rosterFor(w: World, s: School): Player[] {
  if (s.id === w.userSchool && w.userRoster) return w.userRoster;
  const o = w.rosterOverrides[s.id]; if (o) return o;
  const r = makeRoster(makeRng(hashStr(`${s.id}:${w.year}:${w.seed}`)), effSchool(w, s));
  w.rosterOverrides[s.id] = r; // cache for the season (dropped at offseason, not saved)
  return r;
}

const emptyRec = (): Record => ({ w: 0, l: 0, cw: 0, cl: 0, pf: 0, pa: 0, streak: 0 });

/**
 * Starts a new world. `userSchool` null = spectator/statewide only.
 * @example const w = newWorld(2027, 'glenbard-west', 7);
 */
export function newWorld(year: number, userSchool: string | null, seed: number): World {
  const w: World = {
    version: 1, seed, year, week: 0, userSchool, phase: 'preseason', elo: {}, records: {}, games: [], brackets: {}, news: [],
    userRoster: null, rosterOverrides: {}, playerStats: {}, programDelta: {}, coachYears: {}, history: [], titlesWon: {},
  };
  const rng = makeRng(seed);
  for (const s of allSchools()) {
    w.elo[s.id] = ST.elo_start_base + (s.ratings.overall - 60) * ST.elo_start_per_overall + (s.ratings.tradition - 60) * 1.5;
    w.records[s.id] = emptyRec();
    w.coachYears[s.id] = 1 + Math.floor(rng() * 12);
  }
  if (userSchool) w.userRoster = makeRoster(makeRng(hashStr(`${userSchool}:${year}:${seed}`)), allSchools().find(s => s.id === userSchool)!);
  w.games = makeSchedule(w, rng);
  w.news.push({ week: 0, kind: 'news', author: 'Hardwood Wire (fictional)', text: `Preseason: ${allSchools().length} programs open the ${year - 1}-${String(year).slice(2)} season.` });
  return w;
}

/** Builds a regular-season schedule: conference round-robin, a holiday tournament, then non-conference fill. */
export function makeSchedule(w: World, rng: Rng): Game[] {
  const schools = allSchools();
  const games: Game[] = [];
  const count: Record_<number> = {}; for (const s of schools) count[s.id] = 0;
  const slots = ST.regular_season_games;
  const perWeek = Math.ceil(slots / ST.weeks);
  const add = (wk: number, h: string, a: string, kind: Game['kind'], label?: string): void => {
    games.push({ id: `${w.year}-${games.length}`, week: wk, home: h, away: a, kind, label });
    count[h]++; count[a]++;
  };
  const inWeek = (wk: number, id: string): number => games.filter(g => g.week === wk && (g.home === id || g.away === id)).length;
  // Conference round-robin (home and away when the conference is small).
  const confs = new Map<string, School[]>();
  for (const s of schools) { if (s.conference === 'Independent') continue; const a = confs.get(s.conference) ?? []; a.push(s); confs.set(s.conference, a); }
  for (const [name, members] of confs) {
    if (members.length < 2) continue;
    const double = members.length <= 7;
    const pairs: [School, School][] = [];
    for (let i = 0; i < members.length; i++) for (let j = i + 1; j < members.length; j++) { pairs.push([members[i], members[j]]); if (double) pairs.push([members[j], members[i]]); }
    shuffle(rng, pairs);
    for (const [h, a] of pairs) {
      for (let wk = 6; wk <= ST.weeks; wk++) {
        if (inWeek(wk, h.id) < perWeek && inWeek(wk, a.id) < perWeek && count[h.id] < slots - 2 && count[a.id] < slots - 2) { add(wk, h.id, a.id, 'conference', name); break; }
      }
    }
  }
  // Holiday tournaments (weeks 4-5): groups of 4 by region.
  const byRegion = new Map<string, School[]>();
  for (const s of schools) { const a = byRegion.get(s.region) ?? []; a.push(s); byRegion.set(s.region, a); }
  for (const [region, list] of byRegion) {
    const l = shuffle(rng, [...list]);
    for (let i = 0; i + 3 < l.length; i += 4) {
      const g4 = l.slice(i, i + 4); const label = `${region} Holiday Classic`;
      add(4, g4[0].id, g4[1].id, 'tournament', label); add(4, g4[2].id, g4[3].id, 'tournament', label);
      add(5, g4[0].id, g4[2].id, 'tournament', label); add(5, g4[1].id, g4[3].id, 'tournament', label);
    }
  }
  // Non-conference fill: opponents near in strength and region, more often stronger for high schedule_difficulty.
  // A second pass allows one extra game per week so late-scheduled teams still reach the count.
  for (const cap of [perWeek, perWeek + 1]) for (let wk = 1; wk <= ST.weeks; wk++) {
    const order = shuffle(rng, schools.filter(s => count[s.id] < slots && inWeek(wk, s.id) < cap));
    for (const s of order) {
      if (count[s.id] >= slots || inWeek(wk, s.id) >= cap) continue;
      const want = w.elo[s.id] + (s.ratings.schedule_difficulty - 60) * 4;
      let best: School | null = null, bd = 1e9;
      for (const o of order) {
        if (o === s || count[o.id] >= slots || inWeek(wk, o.id) >= cap) continue;
        const met = games.filter(g => (g.home === s.id && g.away === o.id) || (g.home === o.id && g.away === s.id)).length;
        if (met >= (cap === perWeek ? 1 : 2)) continue;
        const d = Math.abs(w.elo[o.id] - want) / 60 + (o.region === s.region ? 0 : 3) + (o.classification === s.classification ? 0 : 1.5) + rng() * 2 + met * 4;
        if (d < bd) { bd = d; best = o; }
      }
      if (best) { if (rng() < 0.5) add(wk, s.id, best.id, 'nonconference'); else add(wk, best.id, s.id, 'nonconference'); }
    }
  }
  games.sort((a, b) => a.week - b.week);
  return games;
}

/** Applies a finished game to records, Elo, player stats and the news feed. */
export function applyResult(w: World, g: Game, r: SimResult | { box: BoxScore; score: [number, number]; ot: number }, played: boolean): void {
  const [hs, as] = r.score;
  const top = (i: 0 | 1): string => {
    const ent = Object.entries(r.box.teams[i].players).sort((a, b) => b[1].pts - a[1].pts)[0];
    return ent ? `${ent[0]}:${ent[1].pts}` : '';
  };
  g.result = { score: [hs, as], ot: r.ot, played, topHome: top(0), topAway: top(1) };
  if (g.kind === 'playoff') { /* playoff results still count toward the record */ }
  const H = w.records[g.home], A = w.records[g.away];
  const homeWon = hs > as;
  for (const [rec, won, pf, pa] of [[H, homeWon, hs, as], [A, !homeWon, as, hs]] as const) {
    if (won) { rec.w++; rec.streak = rec.streak > 0 ? rec.streak + 1 : 1; } else { rec.l++; rec.streak = rec.streak < 0 ? rec.streak - 1 : -1; }
    rec.pf += pf; rec.pa += pa;
  }
  if (g.kind === 'conference') { if (homeWon) { H.cw++; A.cl++; } else { A.cw++; H.cl++; } }
  // Elo with margin-of-victory multiplier.
  const hAdv = g.neutral ? 0 : ST.elo_home;
  const exp = 1 / (1 + Math.pow(10, (w.elo[g.away] - w.elo[g.home] - hAdv) / 400));
  const mov = Math.log(Math.abs(hs - as) + 1) * 0.9;
  const delta = ST.elo_k * mov * ((homeWon ? 1 : 0) - exp);
  w.elo[g.home] += delta; w.elo[g.away] -= delta;
  // Player season stats.
  for (const t of r.box.teams) for (const [pid, l] of Object.entries(t.players)) {
    if (l.sec === 0 && l.fga === 0 && l.fta === 0) continue;
    const ps = (w.playerStats[pid] ??= { gp: 0, pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0 });
    ps.gp++; ps.pts += l.pts; ps.reb += l.oreb + l.dreb; ps.ast += l.ast; ps.stl += l.stl; ps.blk += l.blk; ps.fgm += l.fgm; ps.fga += l.fga; ps.tpm += l.tpm; ps.tpa += l.tpa;
  }
  // News: only for the user's games, upsets, and big performances. Fictional outlets and handles.
  const sch = (id: string): School => allSchools().find(s => s.id === id)!;
  const hName = sch(g.home).name, aName = sch(g.away).name;
  const winner = homeWon ? hName : aName, loser = homeWon ? aName : hName;
  const ws = Math.max(hs, as), ls = Math.min(hs, as);
  const upset = (homeWon ? exp < 0.3 : exp > 0.7);
  const involvesUser = g.home === w.userSchool || g.away === w.userSchool;
  if (involvesUser || upset || g.kind === 'playoff') {
    w.news.push({ week: w.week, kind: 'news', author: 'Hardwood Wire (fictional)', school: homeWon ? g.home : g.away,
      text: `${upset ? 'UPSET: ' : ''}${winner} ${ws}, ${loser} ${ls}${r.ot ? ` (${r.ot > 1 ? r.ot : ''}OT)` : ''}${g.label ? ` — ${g.label}` : ''}.` });
  }
  if (involvesUser) {
    const userWon = (g.home === w.userSchool) === homeWon;
    const handles = ['@bleacher_creature_27', '@gymrat_dad', '@prepcourt_fan', '@studentsection_vibes', '@hoops_mom_dupage', '@il_hardwood_takes'];
    const h = handles[(hashStr(g.id) >>> 0) % handles.length];
    w.news.push({ week: w.week, kind: 'social', author: `${h} (fictional)`, school: w.userSchool!, text: userWon ? (ws - ls > 15 ? 'Never in doubt. Defense traveled tonight.' : 'Whew. Heart rate still up. W is a W.') : (ws - ls < 5 ? 'Tough one. One more stop and that is ours.' : 'Rough night. Back in the gym Monday.') });
  }
  if (w.news.length > 400) w.news.splice(0, w.news.length - 400);
}

/** Simulates every unplayed game of the current week except the user's (unless `includeUser`). */
export function simWeek(w: World, includeUser: boolean): Game[] {
  const pending = w.games.filter(g => g.week === w.week && !g.result && (includeUser || (g.home !== w.userSchool && g.away !== w.userSchool)));
  const rng = makeRng(hashStr(`${w.seed}:${w.year}:${w.week}`));
  const sch = new Map(allSchools().map(s => [s.id, s]));
  for (const g of pending) {
    const H = effSchool(w, sch.get(g.home)!), A = effSchool(w, sch.get(g.away)!);
    applyResult(w, g, simGame(rng, { school: H, roster: rosterFor(w, H) }, { school: A, roster: rosterFor(w, A) }, !!g.neutral), false);
  }
  return pending;
}

/** The user's game this week, if any. */
export const userGame = (w: World): Game | undefined => w.games.find(g => g.week === w.week && !g.result && (g.home === w.userSchool || g.away === w.userSchool));

/** Moves to the next week (or into the postseason). */
export function advanceWeek(w: World): void {
  if (w.phase === 'preseason') { w.phase = 'regular'; w.week = 1; return; }
  if (w.phase === 'regular') {
    simWeek(w, false);
    if (w.week >= ST.weeks) { w.phase = 'postseason'; for (const c of CLASSES) w.brackets[c] = makeBracket(w, c); w.news.push({ week: w.week, kind: 'news', author: 'Hardwood Wire (fictional)', text: 'Pairings are out: the state series begins with regionals.' }); }
    else w.week++;
  }
}

/** Rankings (top N) for a class by Elo, record as tiebreak. */
export function rankings(w: World, cls: ClassId | 'all', n = 25): { id: string; elo: number; rec: Record }[] {
  return allSchools().filter(s => cls === 'all' || s.classification === cls)
    .map(s => ({ id: s.id, elo: w.elo[s.id], rec: w.records[s.id] }))
    .sort((a, b) => b.elo - a.elo || (b.rec.w - b.rec.l) - (a.rec.w - a.rec.l)).slice(0, n);
}

/** Conference standings. */
export function standings(w: World, conference: string): { id: string; rec: Record }[] {
  return allSchools().filter(s => s.conference === conference).map(s => ({ id: s.id, rec: w.records[s.id] }))
    .sort((a, b) => (b.rec.cw - b.rec.cl) - (a.rec.cw - a.rec.cl) || (b.rec.w - b.rec.l) - (a.rec.w - a.rec.l));
}

// ------------------------------------------------------------------ state series
const ROUND_NAMES = ['Regional Semifinal', 'Regional Final', 'Sectional Semifinal', 'Sectional Final', 'Super-Sectional', 'State Semifinal', 'State Championship'];

/**
 * Builds a class bracket: the field is every school in the class, seeded by rating (auto) or by
 * the order given (manual). Byes fill to a power of two. Real IHSA assignment groups schools
 * geographically into sectional complexes; this seeds statewide (documented simplification).
 */
export function makeBracket(w: World, cls: ClassId, manualSeeds?: string[]): Bracket {
  const field = manualSeeds ?? rankings(w, cls, 999).map(r => r.id);
  let size = 2; while (size < field.length) size *= 2;
  size = Math.min(size, 128);
  const seeds = field.slice(0, size);
  const nRounds = Math.log2(size);
  const rounds = ROUND_NAMES.slice(Math.max(0, ROUND_NAMES.length - nRounds));
  while (rounds.length < nRounds) rounds.unshift('First Round');
  // Standard seeding order (1 v N, ...).
  let order = [1];
  while (order.length < size) { const n = order.length * 2; order = order.flatMap(s => [s, n + 1 - s]); }
  const games: BracketGame[] = [];
  for (let i = 0; i < size / 2; i++) {
    const sa = order[i * 2], sb = order[i * 2 + 1];
    games.push({ round: 0, slot: i, a: seeds[sa - 1] ?? null, b: seeds[sb - 1] ?? null, seedA: sa, seedB: sb, winner: null });
  }
  for (let r = 1; r < nRounds; r++) for (let i = 0; i < size / Math.pow(2, r + 1); i++) games.push({ round: r, slot: i, a: null, b: null, seedA: 0, seedB: 0, winner: null });
  const b: Bracket = { cls, size, rounds, games, third: nRounds >= 2 ? { round: nRounds - 1, slot: 1, a: null, b: null, seedA: 0, seedB: 0, winner: null, site: 'State Finals (Champaign)' } : null, champion: null, seeds };
  // Byes advance immediately.
  for (const g of games.filter(g => g.round === 0)) if (!g.a || !g.b) { g.winner = g.a ?? g.b; propagate(b, g); }
  return b;
}

function propagate(b: Bracket, g: BracketGame): void {
  const last = b.rounds.length - 1;
  if (g.round === last) { if (g.slot === 0) b.champion = g.winner; return; }
  const next = b.games.find(x => x.round === g.round + 1 && x.slot === Math.floor(g.slot / 2))!;
  const sd = g.winner === g.a ? g.seedA : g.seedB;
  if (g.slot % 2 === 0) { next.a = g.winner; next.seedA = sd; } else { next.b = g.winner; next.seedB = sd; }
  if (g.round === last - 1 && b.third) {
    const loser = g.winner === g.a ? g.b : g.a;
    if (g.slot % 2 === 0) b.third.a = loser; else b.third.b = loser;
    if (!loser) { b.third.winner = g.slot % 2 === 0 ? b.third.b : b.third.a; }
  }
  if (next.a && next.b) { /* ready */ } else if (b.games.filter(x => x.round === g.round && Math.floor(x.slot / 2) === next.slot).every(x => x.winner) && (!next.a || !next.b)) {
    next.winner = next.a ?? next.b; if (next.winner) propagate(b, next);
  }
}

/** Next unplayed bracket game for a class (lowest round first). */
export function nextBracketGame(b: Bracket): BracketGame | null {
  const ready = b.games.filter(g => !g.winner && g.a && g.b).sort((x, y) => x.round - y.round || x.slot - y.slot)[0];
  if (ready) {
    if (b.third && !b.third.winner && b.third.a && b.third.b && ready.round === b.rounds.length - 1) return b.third; // 3rd place before the title game
    return ready;
  }
  if (b.third && !b.third.winner && b.third.a && b.third.b) return b.third;
  return null;
}

/** Records a bracket result (from sim or a played 3D game). */
export function recordBracket(w: World, b: Bracket, g: BracketGame, scoreA: number, scoreB: number, box?: BoxScore, ot = 0): void {
  g.score = [scoreA, scoreB]; g.winner = scoreA > scoreB ? g.a : g.b;
  const game: Game = { id: `${w.year}-${b.cls}-${g.round}-${g.slot}${g === b.third ? '-3rd' : ''}`, week: ST.weeks + 1 + g.round, home: g.a!, away: g.b!, kind: 'playoff', neutral: g.round >= b.rounds.length - 2, label: `${b.cls} ${g === b.third ? 'Third Place' : b.rounds[g.round]}` };
  w.games.push(game);
  if (box) applyResult(w, game, { box, score: [scoreA, scoreB], ot }, true);
  else { game.result = { score: [scoreA, scoreB], ot, played: false }; const rec = w.records; if (scoreA > scoreB) { rec[g.a!].w++; rec[g.b!].l++; } else { rec[g.b!].w++; rec[g.a!].l++; } }
  if (g !== b.third) propagate(b, g);
  if (g.round === b.rounds.length - 1 && g !== b.third) {
    const s = allSchools().find(x => x.id === g.winner)!;
    w.news.push({ week: w.week, kind: 'news', author: 'Hardwood Wire (fictional)', school: s.id, text: `${s.name} wins the Class ${b.cls} state championship, ${Math.max(scoreA, scoreB)}-${Math.min(scoreA, scoreB)}.` });
    (w.titlesWon[s.id] ??= []).push(`${w.year} ${b.cls}`);
  }
}

/** Simulates a bracket game (neutral from the state semifinals on). */
export function simBracketGame(w: World, b: Bracket, g: BracketGame): void {
  const rng = makeRng(hashStr(`${w.seed}:${w.year}:${b.cls}:${g.round}:${g.slot}:${g === b.third}`));
  const sch = new Map(allSchools().map(s => [s.id, s]));
  const A = effSchool(w, sch.get(g.a!)!), B = effSchool(w, sch.get(g.b!)!);
  const r = simGame(rng, { school: A, roster: rosterFor(w, A) }, { school: B, roster: rosterFor(w, B) }, g.round >= b.rounds.length - 2);
  recordBracket(w, b, g, r.score[0], r.score[1], r.box, r.ot);
}

/** Sims every remaining bracket game that does not involve the user. Returns the user's next game if any. */
export function simBracketUntilUser(w: World, b: Bracket): BracketGame | null {
  for (let guard = 0; guard < 300; guard++) {
    const g = nextBracketGame(b);
    if (!g) return null;
    if (w.userSchool && (g.a === w.userSchool || g.b === w.userSchool)) return g;
    simBracketGame(w, b, g);
  }
  return null;
}

// ------------------------------------------------------------------ offseason
/** Player progression for one offseason (pure, deterministic given rng). */
export function progressPlayer(rng: Rng, p: Player, s: School): void {
  const r = s.ratings;
  const grow = PR.base_growth + (r.development - 60) * PR.development_weight + Math.max(0, p.r.potential - overall(p)) * PR.potential_gap_weight;
  const ath = (r.weight_room + r.training - 120) * 0.02;
  const fac = (r.facilities - 60) * 0.01;
  const cult = (r.culture - 60) * 0.015;
  for (const k of Object.keys(p.r) as (keyof Player['r'])[]) {
    if (k === 'potential') continue;
    const physical = k === 'strength' || k === 'vertical' || k === 'speed' || k === 'stamina' || k === 'accel';
    const g = grow * (physical ? 0.8 : 1) + (physical ? ath : fac) + (k === 'consistency' || k === 'iq' ? cult : 0) + normal(rng, 0, PR.random_sd);
    p.r[k] = Math.max(25, Math.min(99, Math.round(p.r[k] + g)));
  }
  const hg = (PR.height_growth_in_by_grade as Record_<number>)[String(p.grade)] ?? 0;
  p.heightIn += Math.max(0, Math.round(normal(rng, hg, 0.6)));
  p.weightLb += Math.round(normal(rng, 8 + (r.weight_room - 60) * 0.1, 3));
  // Academics: GPA drifts toward the program's academic support level.
  p.gpa = Math.round(Math.max(1.5, Math.min(4.0, p.gpa + (r.academic_support - 65) * 0.004 + (r.academic_environment - 65) * 0.002 + normal(rng, 0, 0.12))) * 100) / 100;
}

/** College interest for a senior (fictional levels only; no real college names). */
export function collegeOffers(p: Player, s: School): string[] {
  const vis = overall(p) + (s.ratings.recruiting_exposure - 60) * RC.exposure_weight + (s.ratings.media - 60) * RC.exposure_weight * 0.5;
  const o: string[] = [];
  if (vis >= RC.offer_threshold_d1) o.push('NCAA Division I interest');
  if (vis >= RC.offer_threshold_d2) o.push('NCAA Division II offer');
  if (vis >= RC.offer_threshold_d3) o.push('NCAA Division III / NAIA interest');
  if (!o.length && overall(p) >= 52) o.push('Junior college interest');
  return o;
}

/** Runs the offseason: graduation, progression, freshmen, program changes, coaching carousel. */
export function offseason(w: World): string[] {
  const log: string[] = [];
  const rng = makeRng(hashStr(`${w.seed}:off:${w.year}`));
  const champs: Record_<string> = {};
  for (const c of CLASSES) { const b = w.brackets[c]; if (b?.champion) champs[c] = b.champion; }
  const userRec = w.userSchool ? w.records[w.userSchool] : undefined;
  w.history.push({ year: w.year, champions: champs, userRecord: userRec ? `${userRec.w}-${userRec.l}` : undefined });
  // Program ratings move with results (bounded): winning grows tradition, community, exposure.
  for (const s of allSchools()) {
    const rec = w.records[s.id]; const pct = rec.w / Math.max(1, rec.w + rec.l);
    const d = (w.programDelta[s.id] ??= {});
    const bump = (k: keyof School['ratings'], v: number): void => { d[k] = Math.max(-20, Math.min(20, (d[k] ?? 0) + v)); };
    bump('tradition', (pct - 0.5) * 2); bump('community', (pct - 0.5) * 2.5); bump('recruiting_exposure', (pct - 0.5) * 3);
    bump('student_section', (pct - 0.5) * 2); bump('overall', (pct - 0.5) * 3); bump('roster', (pct - 0.5) * 2);
    if (Object.values(champs).includes(s.id)) { bump('history', 3); bump('tradition', 2); bump('media', 3); }
    if (rng() < (s.ratings.boosters - 40) / 400) { bump('facilities', 1); bump('weight_room', 1); }
    // Coaching carousel: low stability or a long losing run can move a coach on.
    w.coachYears[s.id] = (w.coachYears[s.id] ?? 0) + 1;
    const leaveP = 0.03 + (70 - s.ratings.stability) * 0.002 + (pct < 0.3 ? 0.08 : 0) + (w.coachYears[s.id] > 20 ? 0.1 : 0);
    if (s.id !== w.userSchool && rng() < leaveP) {
      w.coachYears[s.id] = 0; bump('coaching', Math.round(normal(rng, 0, 4))); bump('stability', -2);
      if (s.ratings.media > 70) w.news.push({ week: 0, kind: 'news', author: 'Hardwood Wire (fictional)', school: s.id, text: `${s.name} begins a search for a new head coach.` });
    }
  }
  // User roster: offers for seniors, graduation, progression, freshmen.
  if (w.userSchool && w.userRoster) {
    const s = effSchool(w, allSchools().find(x => x.id === w.userSchool)!);
    for (const p of w.userRoster.filter(p => p.grade === 12)) {
      p.offers = collegeOffers(p, s);
      log.push(`${p.first} ${p.last} graduates${p.offers.length ? ` (${p.offers[0]})` : ''}.`);
    }
    const stay = w.userRoster.filter(p => p.grade < 12);
    for (const p of stay) { progressPlayer(rng, p, s); p.grade = (p.grade + 1) as Player['grade']; }
    // Winning programs draw their feeder kids: tradition and history lift incoming freshmen a little.
    const q = s.ratings.youth * 0.8 + s.ratings.roster * 0.2 + PR.freshman_quality_offset + (s.ratings.tradition - 60) * 0.05 + (s.ratings.history - 60) * 0.03;
    const need = Math.max(PR.freshmen_per_year, 13 - stay.length);
    const pos = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
    for (let i = 0; i < need; i++) {
      const f = makePlayer(rng, s, pos[i % 5], i < 2 && stay.length < 11 ? 10 : 9, q + normal(rng, 0, 5), `${s.id}-y${w.year + 1}-${i}-${Math.floor(rng() * 1e6)}`);
      stay.push(f); log.push(`New ${f.grade === 9 ? 'freshman' : 'sophomore call-up'}: ${f.first} ${f.last} (${f.pos}).`);
    }
    assignNumbers(rng, stay);
    w.userRoster = sortRoster(stay.slice(0, 15));
  }
  // New season.
  w.year++; w.week = 0; w.phase = 'preseason';
  for (const s of allSchools()) { w.records[s.id] = emptyRec(); w.elo[s.id] = w.elo[s.id] * 0.6 + (ST.elo_start_base + (effSchool(w, s).ratings.overall - 60) * ST.elo_start_per_overall) * 0.4; }
  w.rosterOverrides = {}; w.playerStats = {}; w.brackets = {};
  w.games = makeSchedule(w, rng);
  w.news.push({ week: 0, kind: 'news', author: 'Hardwood Wire (fictional)', text: `A new season begins (${w.year - 1}-${String(w.year).slice(2)}).` });
  return log;
}

/** Season leaders across the state (points per game). */
export function leaders(w: World, n = 10): { pid: string; ppg: number; gp: number }[] {
  return Object.entries(w.playerStats).filter(([, s]) => s.gp >= 3).map(([pid, s]) => ({ pid, ppg: s.pts / s.gp, gp: s.gp })).sort((a, b) => b.ppg - a.ppg).slice(0, n);
}

/** Team totals helper for analytics screens. */
export const teamLine = totals;
