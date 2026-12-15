import { describe, expect, it } from 'vitest';
import { makeRng } from '../../../src/core/rng';
import { allSchools, school } from '../../../src/data/db';
import { makeRoster } from '../../../src/sim/players';
import { simGame } from '../../../src/sim/quicksim';
import { teamPoints, totals } from '../../../src/sim/stats';
import { CLASSES, advanceWeek, makeBracket, newWorld, nextBracketGame, offseason, rankings, simBracketGame, simBracketUntilUser, userGame } from '../../../src/sim/season';

const team = (id: string, seed: number) => ({ school: school(id), roster: makeRoster(makeRng(seed), school(id)) });

describe('quick sim', () => {
  it('produces a final with no tie and the score equal to the box score', () => {
    // Arrange
    const rng = makeRng(5);
    // Act
    const r = simGame(rng, team('glenbard-west', 1), team('lyons-township', 2));
    // Assert
    expect(r.score[0]).not.toBe(r.score[1]);
    expect(r.score).toEqual([teamPoints(r.box.teams[0]), teamPoints(r.box.teams[1])]);
    for (const t of r.box.teams) { const s = totals(t); expect(s.pts).toBe(2 * (s.fgm - s.tpm) + 3 * s.tpm + s.ftm); }
  });

  it('averages high-school-like scores and favours the stronger program', () => {
    // Arrange
    const rng = makeRng(9);
    const strong = team('glenbard-west', 3), weak = team([...allSchools()].sort((a, b) => a.ratings.overall - b.ratings.overall)[0].id, 4);
    let ptsSum = 0, strongWins = 0; const n = 200;
    // Act
    for (let i = 0; i < n; i++) { const r = simGame(rng, strong, weak, true); ptsSum += r.score[0] + r.score[1]; if (r.score[0] > r.score[1]) strongWins++; }
    // Assert
    const avgTeam = ptsSum / n / 2;
    expect(avgTeam).toBeGreaterThan(40); expect(avgTeam).toBeLessThan(75);
    expect(strongWins / n).toBeGreaterThan(0.75);
  });
});

describe('season', () => {
  it('schedules every school close to the regular-season game count with no self games', () => {
    // Arrange / Act
    const w = newWorld(2027, 'glenbard-west', 11);
    // Assert
    const count: Record<string, number> = {};
    for (const g of w.games) { expect(g.home).not.toBe(g.away); count[g.home] = (count[g.home] ?? 0) + 1; count[g.away] = (count[g.away] ?? 0) + 1; }
    const counts = allSchools().map(s => count[s.id] ?? 0);
    expect(Math.min(...counts)).toBeGreaterThanOrEqual(20);
    expect(Math.max(...counts)).toBeLessThanOrEqual(26);
  });

  it('runs a full regular season and keeps wins equal to losses statewide', () => {
    // Arrange
    const w = newWorld(2027, null, 12);
    // Act
    for (let i = 0; i < 40 && w.phase !== 'postseason'; i++) advanceWeek(w);
    // Assert
    expect(w.phase).toBe('postseason');
    const recs = Object.values(w.records);
    expect(recs.reduce((s, r) => s + r.w, 0)).toBe(recs.reduce((s, r) => s + r.l, 0));
    expect(w.games.every(g => g.result)).toBe(true);
    expect(rankings(w, '4A', 5)).toHaveLength(5);
  });

  it('leaves the user game unplayed for the user', () => {
    // Arrange
    const w = newWorld(2027, 'glenbard-west', 13);
    advanceWeek(w);
    // Act
    const g = userGame(w);
    // Assert
    expect(g).toBeDefined();
    expect(g!.result).toBeUndefined();
  });
});

describe('state series bracket', () => {
  it('crowns exactly one champion per class and plays a third-place game', () => {
    // Arrange
    const w = newWorld(2027, null, 21);
    for (const cls of CLASSES) {
      const b = makeBracket(w, cls);
      // Act
      for (let i = 0; i < 300; i++) { const g = nextBracketGame(b); if (!g) break; simBracketGame(w, b, g); }
      // Assert
      expect(b.champion).toBeTruthy();
      expect(b.third?.winner).toBeTruthy();
      expect(b.rounds[b.rounds.length - 1]).toBe('State Championship');
      expect(b.games.filter(g => g.winner).length).toBe(b.size - 1);
    }
  });

  it('stops before a game that involves the user school', () => {
    // Arrange
    const w = newWorld(2027, 'glenbard-west', 22);
    const b = makeBracket(w, school('glenbard-west').classification);
    // Act
    const g = simBracketUntilUser(w, b);
    // Assert
    expect(g).not.toBeNull();
    expect([g!.a, g!.b]).toContain('glenbard-west');
  });
});

describe('offseason', () => {
  it('graduates seniors, ages the roster and refills it with freshmen', () => {
    // Arrange
    const w = newWorld(2027, 'glenbard-west', 31);
    const seniors = w.userRoster!.filter(p => p.grade === 12).map(p => p.id);
    // Act
    offseason(w);
    // Assert
    expect(w.year).toBe(2028);
    expect(w.userRoster!.some(p => seniors.includes(p.id))).toBe(false);
    expect(w.userRoster!.length).toBeGreaterThanOrEqual(10);
    expect(w.userRoster!.some(p => p.grade === 9)).toBe(true);
  });
});
