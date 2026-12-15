// Possession-based quick simulation for games the user does not play (statewide schedule,
// sim-to-end, brackets). Every point is recorded through sim/stats, so simulated box scores
// obey the same invariants as played ones. Formulas: docs/game/formulas.md#quick-sim.
import { type Rng, weighted } from '../core/rng';
import type { School } from '../data/db';
import seasonTuning from '../../data/season_tuning.json';
import { type BoxScore, newBox, plusMinus, recordFG, recordFT, teamPoints } from './stats';
import { type Player, overall } from './players';

export type QuickSimTuning = typeof seasonTuning.quick_sim;
export const QS: QuickSimTuning = seasonTuning.quick_sim;

/** A team as the quick sim sees it. */
export interface SimTeam { school: School; roster: Player[] }

/** Team strength: top-8 player overall weighted by minutes, plus coaching. */
export function teamRating(t: SimTeam): number {
  const ovr = t.roster.slice(0, 8).map(overall);
  const w = [1.2, 1.2, 1.15, 1.1, 1.05, 0.75, 0.6, 0.45];
  let s = 0, ws = 0;
  ovr.forEach((o, i) => { s += o * w[i]; ws += w[i]; });
  return s / Math.max(1, ws) + (t.school.ratings.coaching - 60) * 0.06;
}

/** Result of a simulated game. */
export interface SimResult { box: BoxScore; score: [number, number]; ot: number }

/**
 * Simulates one game possession by possession.
 * @param neutral true for neutral-site games (state finals)
 * @example const r = simGame(rng, { school: gw, roster: gwRoster }, { school: lt, roster: ltRoster });
 */
export function simGame(rng: Rng, home: SimTeam, away: SimTeam, neutral = false, periods = 4, k: QuickSimTuning = QS): SimResult {
  const teams = [home, away] as const;
  const box = newBox({ schoolId: home.school.id, ids: home.roster.map(p => p.id) }, { schoolId: away.school.id, ids: away.roster.map(p => p.id) });
  const hca = neutral ? 0 : k.home_court_rating_bonus + home.school.ratings.home_court * k.home_court_per_rating;
  const rat = [teamRating(home) + hca, teamRating(away)];
  const pace = (home.school.coach.pace + away.school.coach.pace) / 2;
  const perPeriod = (k.possessions_base + (pace - 50) * k.possessions_per_pace_point) / periods;
  // Minutes: starters ~26 of 32, bench split by order.
  const minShare = (i: number): number => [0.8, 0.8, 0.78, 0.75, 0.72, 0.42, 0.33, 0.22, 0.1, 0.05, 0.02, 0.01, 0.01][i] ?? 0;
  const regMin = 8 * periods;
  for (const ti of [0, 1] as const) teams[ti].roster.forEach((p, i) => { box.teams[ti].players[p.id].sec = Math.round(minShare(i) * regMin * 60); });
  const onCourt = (ti: 0 | 1): Player[] => {
    // Rotate: 70% starters, otherwise swap in bench pieces (per possession, cheap approximation).
    const r = teams[ti].roster;
    const five = r.slice(0, 5);
    if (rng() < 0.3 && r.length > 6) five[Math.floor(rng() * 5)] = r[5 + Math.floor(rng() * Math.min(3, r.length - 5))];
    return five;
  };
  let ot = 0;
  const playPeriod = (period: number, poss: number): void => {
    let off: 0 | 1 = rng() < 0.5 ? 0 : 1;
    for (let n = 0; n < poss * 2; n++) {
      const def = (1 - off) as 0 | 1;
      const o5 = onCourt(off), d5 = onCourt(def);
      const diff = rat[off] - rat[def];
      box.teams[off].possessions++;
      // Turnover?
      if (rng() < k.turnover_base - diff * k.turnover_per_rating_diff) {
        const who = o5[weighted(rng, o5.map(p => 100 - p.r.handle + 20))];
        box.teams[off].players[who.id].tov++;
        if (rng() < k.steal_share_of_turnovers) { const s = d5[weighted(rng, d5.map(p => p.r.steal))]; box.teams[def].players[s.id].stl++; }
        off = def; continue;
      }
      let second = false;
      for (let attempt = 0; attempt < 4; attempt++) {
        const shooter = o5[weighted(rng, o5.map(p => Math.pow(overall(p), 2.2) * (1 + (p.r.three + p.r.mid) / 400)))];
        const coach = teams[off].school.coach.three_point_rate;
        const three = rng() < Math.max(0.05, k.three_rate_base + (coach - 50) * k.three_rate_per_coach_point + (shooter.r.three - 60) * 0.004 - (shooter.pos === 'C' ? 0.15 : 0));
        const skill = three ? shooter.r.three : (shooter.r.close + shooter.r.mid + shooter.r.layup) / 3;
        const scheme = (teams[off].school.ratings.offense - teams[def].school.ratings.defense) * 0.0015; // program scheme ratings
        const pMake = (three ? k.three_make_base : k.two_make_base) + diff * k.make_per_rating_diff + (skill - 62) * 0.0035 + scheme;
        const ctx = { period, u: three ? 20 : 6 + rng() * 8, v: (rng() - 0.5) * 30, three, paint: !three && rng() < 0.6, secondChance: second, fastBreak: false, bench: teams[off].roster.indexOf(shooter) >= 5 };
        const fouled = rng() < k.shooting_foul_rate;
        const onIds: [string[], string[]] = off === 0 ? [o5.map(p => p.id), d5.map(p => p.id)] : [d5.map(p => p.id), o5.map(p => p.id)];
        if (fouled) {
          const f = d5[Math.floor(rng() * 5)]; box.teams[def].players[f.id].pf++;
          const made = rng() < pMake * 0.6;
          if (made) { recordFG(box, off, shooter.id, true, ctx); plusMinus(box, off, three ? 3 : 2, onIds); }
          const fts = made ? 1 : three ? 3 : 2;
          for (let i = 0; i < fts; i++) {
            const m = rng() < k.ft_make_base + (shooter.r.ft - 65) * 0.005;
            recordFT(box, off, shooter.id, m, period, ctx.bench); if (m) plusMinus(box, off, 1, onIds);
          }
          break;
        }
        if (rng() < k.block_rate) { const b = d5[weighted(rng, d5.map(p => p.r.block))]; box.teams[def].players[b.id].blk++; recordFG(box, off, shooter.id, false, ctx); }
        else {
          const made = rng() < pMake;
          const assist = made && rng() < k.assist_rate ? o5.filter(p => p !== shooter)[weighted(rng, o5.filter(p => p !== shooter).map(p => p.r.passing))] : undefined;
          recordFG(box, off, shooter.id, made, ctx, assist?.id);
          if (made) { plusMinus(box, off, three ? 3 : 2, onIds); break; }
        }
        // Rebound.
        if (rng() < k.oreb_base + diff * k.oreb_per_rating_diff) {
          const r = o5[weighted(rng, o5.map(p => p.r.oreb))]; box.teams[off].players[r.id].oreb++; second = true; continue;
        }
        const r = d5[weighted(rng, d5.map(p => p.r.dreb))]; box.teams[def].players[r.id].dreb++;
        break;
      }
      off = def;
    }
  };
  for (let p = 1; p <= periods; p++) playPeriod(p, perPeriod * (0.9 + rng() * 0.2));
  while (teamPoints(box.teams[0]) === teamPoints(box.teams[1])) { ot++; playPeriod(periods + ot, k.ot_possessions / 2); if (ot > 6) { // break pathological ties with a FT
    const p = teams[0].roster[0]; recordFT(box, 0, p.id, true, periods + ot, false); } }
  box.final = true;
  return { box, score: [teamPoints(box.teams[0]), teamPoints(box.teams[1])], ot };
}
