// Box scores. Both the live 3D match and the possession simulator record into these
// structures through the same functions, so every displayed number comes from an event.

/** One player's line. */
export interface StatLine {
  sec: number; pts: number; fgm: number; fga: number; tpm: number; tpa: number; ftm: number; fta: number;
  oreb: number; dreb: number; ast: number; stl: number; blk: number; tov: number; pf: number; pm: number;
}
/** A shot for the shot chart: court position relative to the attacked basket (feet). */
export interface ShotRecord { pid: string; u: number; v: number; made: boolean; three: boolean; period: number }
/** One team's box. */
export interface TeamBox {
  schoolId: string;
  players: Record<string, StatLine>;
  byPeriod: number[];
  paint: number; secondChance: number; fastBreak: number; bench: number; possessions: number;
  shots: ShotRecord[];
}
/** A full game box score. */
export interface BoxScore { teams: [TeamBox, TeamBox]; periods: number; final: boolean }

/** A zeroed stat line. */
export const emptyLine = (): StatLine => ({ sec: 0, pts: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, oreb: 0, dreb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0, pm: 0 });

/** Creates an empty box score for two teams and their player ids. */
export function newBox(a: { schoolId: string; ids: string[] }, b: { schoolId: string; ids: string[] }): BoxScore {
  const t = (x: { schoolId: string; ids: string[] }): TeamBox => ({
    schoolId: x.schoolId, players: Object.fromEntries(x.ids.map(id => [id, emptyLine()])),
    byPeriod: [], paint: 0, secondChance: 0, fastBreak: 0, bench: 0, possessions: 0, shots: [],
  });
  return { teams: [t(a), t(b)], periods: 0, final: false };
}

/** Team points: always the sum of player points, so the score can never disagree with the box. */
export const teamPoints = (t: TeamBox): number => Object.values(t.players).reduce((s, l) => s + l.pts, 0);

/** Sums lines. */
export function totals(t: TeamBox): StatLine {
  const s = emptyLine();
  for (const l of Object.values(t.players)) for (const k of Object.keys(s) as (keyof StatLine)[]) s[k] += l[k];
  return s;
}

/** Field-goal attempt context recorded with a shot. */
export interface ShotCtx {
  period: number; u: number; v: number; three: boolean; paint: boolean; secondChance: boolean; fastBreak: boolean; bench: boolean;
}

/** Records a field-goal attempt and, when made, its points (plus the assist). */
export function recordFG(box: BoxScore, team: 0 | 1, pid: string, made: boolean, ctx: ShotCtx, assistId?: string): void {
  const tb = box.teams[team], l = tb.players[pid];
  l.fga++; if (ctx.three) l.tpa++;
  tb.shots.push({ pid, u: ctx.u, v: ctx.v, made, three: ctx.three, period: ctx.period });
  if (!made) return;
  const pts = ctx.three ? 3 : 2;
  l.fgm++; if (ctx.three) l.tpm++;
  addPoints(box, team, pid, pts, ctx.period);
  if (ctx.paint) tb.paint += pts;
  if (ctx.secondChance) tb.secondChance += pts;
  if (ctx.fastBreak) tb.fastBreak += pts;
  if (ctx.bench) tb.bench += pts;
  if (assistId && assistId !== pid && tb.players[assistId]) tb.players[assistId].ast++;
}

/** Records a free throw. */
export function recordFT(box: BoxScore, team: 0 | 1, pid: string, made: boolean, period: number, bench: boolean): void {
  const tb = box.teams[team], l = tb.players[pid];
  l.fta++;
  if (made) { l.ftm++; addPoints(box, team, pid, 1, period); if (bench) tb.bench++; }
}

function addPoints(box: BoxScore, team: 0 | 1, pid: string, pts: number, period: number): void {
  const tb = box.teams[team];
  tb.players[pid].pts += pts;
  while (tb.byPeriod.length < period) tb.byPeriod.push(0);
  tb.byPeriod[period - 1] += pts;
  box.periods = Math.max(box.periods, period);
}

/** Applies plus/minus to the ten players on the floor when points are scored. */
export function plusMinus(box: BoxScore, scoringTeam: 0 | 1, pts: number, onCourt: [string[], string[]]): void {
  for (const id of onCourt[scoringTeam]) box.teams[scoringTeam].players[id].pm += pts;
  for (const id of onCourt[1 - scoringTeam]) box.teams[1 - scoringTeam].players[id].pm -= pts;
}

/** Advanced team metrics computed from the box (no invented numbers). */
export interface Advanced {
  pts: number; poss: number; ortg: number; drtg: number; efg: number; ts: number; astTo: number; fgPct: number; tpPct: number; ftPct: number; oppFgPct: number;
}
/** Estimated possessions (standard formula). */
export function possessions(t: StatLine): number { return t.fga - t.oreb + t.tov + 0.44 * t.fta; }
/** Advanced metrics for team index i. */
export function advanced(box: BoxScore, i: 0 | 1): Advanced {
  const a = totals(box.teams[i]), b = totals(box.teams[1 - i as 0 | 1]);
  const poss = Math.max(1, (possessions(a) + possessions(b)) / 2);
  const pct = (m: number, n: number): number => (n ? m / n : 0);
  return {
    pts: a.pts, poss,
    ortg: 100 * a.pts / poss, drtg: 100 * b.pts / poss,
    efg: pct(a.fgm + 0.5 * a.tpm, a.fga), ts: pct(a.pts, 2 * (a.fga + 0.44 * a.fta)),
    astTo: pct(a.ast, Math.max(1, a.tov)), fgPct: pct(a.fgm, a.fga), tpPct: pct(a.tpm, a.tpa), ftPct: pct(a.ftm, a.fta),
    oppFgPct: pct(b.fgm, b.fga),
  };
}

/** CSV export of a box score (downloadable statistics). */
export function boxToCsv(box: BoxScore, names: Record<string, string>): string {
  const rows = ['team,player,min,pts,fgm,fga,3pm,3pa,ftm,fta,oreb,dreb,ast,stl,blk,tov,pf,pm'];
  for (const t of box.teams) for (const [id, l] of Object.entries(t.players)) {
    if (l.sec === 0 && l.fga === 0) continue;
    rows.push([t.schoolId, `"${(names[id] ?? id).replace(/"/g, "'")}"`, (l.sec / 60).toFixed(1), l.pts, l.fgm, l.fga, l.tpm, l.tpa, l.ftm, l.fta, l.oreb, l.dreb, l.ast, l.stl, l.blk, l.tov, l.pf, l.pm].join(','));
  }
  return rows.join('\n');
}
