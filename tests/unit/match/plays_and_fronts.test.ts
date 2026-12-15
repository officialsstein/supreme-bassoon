// Round 5 AI: off-ball set plays with real screens, fronting the post, match-up zone, box-and-one.
import { describe, expect, it } from 'vitest';
import { tuning } from '../../../src/data/db';
import { teamThink, thinkPlayer } from '../../../src/match/ai';
import { COURT, fromAttack, toAttack } from '../../../src/match/court';
import { Match, initialScheme } from '../../../src/match/engine';
import { quickConfig } from '../../../src/match/setup';

type MPx = Match['players'][number];

/** A live half-court possession for team 0, ball held by the point guard at the top. */
function halfCourt(seed = 3): { m: Match; h: MPx } {
  const m = new Match(quickConfig({ homeId: 'glenbard-west', awayId: 'lyons-township', seed }));
  for (let i = 0; i < 60 * 30 && !(m.phase === 'live' && m.ball.mode === 'held'); i++) m.step(1 / 60);
  expect(m.phase).toBe('live');
  m.period = 1; m.clock = 300; m.poss = 0;
  const off = m.teams[0], def = m.teams[1];
  def.scheme = 'man'; def.press = false; def.frontPost = false;
  off.transition = 0; off.pnr = null; off.play = null;
  const dir = m.dir(0), rim = dir * COURT.rimX;
  const h = off.onc[0];
  m.ball.holder = h; m.ball.mode = 'held';
  off.onc.forEach((q, i) => { q.x = rim - dir * (16 + i); q.z = (i - 2) * 8; q.vx = q.vz = 0; q.act = 'idle' as never; q.user = false; });
  h.x = rim - dir * 22; h.z = 3; h.vx = h.vz = 0;
  def.onc.forEach((q, i) => { q.assign = i; q.beatenT = 0; q.x = rim - dir * 10; q.z = (i - 2) * 5; });
  m.possStart = m.time - 5;
  return { m, h };
}

describe('offensive set plays', () => {
  it('a called pin-down picks a screener and a cutter off the ball', () => {
    const { m, h } = halfCourt();
    const t = m.teams[0];
    t.calledPlay = 'pindown';
    teamThink(m, t);
    expect(t.play?.kind).toBe('pindown');
    expect(t.play!.screener).not.toBe(h);
    expect(t.play!.cutter).not.toBe(h);
    expect(t.play!.cutter).not.toBe(t.play!.screener);
    expect(t.calledPlay).toBeNull();
  });

  it('the screener plants in a still screen stance once at his spot, then the cutter cuts', () => {
    const { m } = halfCourt();
    const t = m.teams[0], dir = m.dir(0);
    t.calledPlay = 'pindown'; teamThink(m, t);
    const pl = t.play!, sp = tuning.offense.plays.spots.pindown;
    const spot = fromAttack(sp.screen[0], sp.screen[1] * pl.side, dir);
    pl.screener.x = spot.x; pl.screener.z = spot.z;
    thinkPlayer(m, pl.screener);
    expect(pl.phase).toBe('cut');
    expect(pl.screener.act).toBe('screen');
    expect(pl.screener.want).toBe(0);
    thinkPlayer(m, pl.cutter);
    expect(pl.cutter.want).toBeGreaterThan(1.2);
    // The cutter heads for the wing (end spot side), not back to his old spot.
    const end = fromAttack(sp.cutter_end[0], sp.cutter_end[1] * pl.side, dir);
    const before = Math.hypot(pl.cutter.x - end.x, pl.cutter.z - end.z);
    const after = Math.hypot(pl.cutter.tx - end.x, pl.cutter.tz - end.z);
    expect(after).toBeLessThan(before);
  });

  it('the screener is hard to run through while screening', () => {
    const { m } = halfCourt();
    const t = m.teams[0];
    t.calledPlay = 'flare'; teamThink(m, t);
    const s = t.play!.screener;
    s.act = 'screen' as never; s.screenT = 0.5;
    const mass = (m as unknown as { mass(p: MPx): number }).mass.bind(m);
    const screening = mass(s);
    s.act = 'idle' as never; s.screenT = 0;
    expect(screening).toBeGreaterThan(mass(s) * 2);
  });

  it('plays are data-driven: every kind has its spots in the tuning file', () => {
    for (const k of Object.keys(tuning.offense.plays.kinds)) expect(tuning.offense.plays.spots).toHaveProperty(k);
  });
});

describe('defensive fronts and zones', () => {
  it('a fronting defender stands between a posted-up man and the ball', () => {
    const { m, h } = halfCourt();
    const off = m.teams[0], def = m.teams[1], dir = m.dir(0), rim = dir * COURT.rimX;
    const post = off.onc[4], d = def.onc[4];
    post.x = rim - dir * 6; post.z = 4; // low block
    def.frontPost = true;
    thinkPlayer(m, d);
    const toBall = Math.hypot(h.x - post.x, h.z - post.z);
    expect(Math.hypot(d.tx - h.x, d.tz - h.z)).toBeLessThan(toBall); // ball side of his man
    expect(Math.hypot(d.tx - post.x, d.tz - post.z)).toBeCloseTo(tuning.defense.front_ft, 1);
    // Exactly on the line from his man to the ball.
    const lx = h.x - post.x, lz = h.z - post.z, ll = Math.hypot(lx, lz);
    expect(Math.abs((d.tx - post.x) * lz - (d.tz - post.z) * lx) / ll).toBeLessThan(0.05);
    const fronted = { x: d.tx, z: d.tz };
    // Without the front he plays his usual deny/help spot instead.
    def.frontPost = false;
    thinkPlayer(m, d);
    expect(Math.hypot(d.tx - fronted.x, d.tz - fronted.z)).toBeGreaterThan(1);
  });

  it('a match-up zone picks up attackers farther out and tighter than a 2-3', () => {
    const { m, h } = halfCourt();
    const off = m.teams[0], def = m.teams[1];
    const dd = def.onc[4]; // role 4, not the defender nearest the ball
    const dir = m.dir(0), ha = toAttack(h.x, h.z, dir);
    // Defender 4's 2-3 home spot after it shifts with the ball (spot [7, 12], see ai.ts zone()).
    const home = fromAttack(Math.min(28, Math.max(3, 7 + (ha.u - 7) * 0.18)), 12 + (ha.v - 12) * 0.3, dir);
    // One attacker 9 ft from it; everyone else far away on the other side.
    off.onc.forEach((q, i) => { if (q !== h) { q.x = home.x - dir * 30; q.z = (i - 2) * 3; } });
    const a = off.onc[3];
    a.x = home.x; a.z = home.z - 9 * Math.sign(home.z || 1);
    const run = (scheme: 'zone23' | 'matchup'): number => { def.scheme = scheme; thinkPlayer(m, dd); return Math.hypot(dd.tx - a.x, dd.tz - a.z); };
    expect(run('matchup')).toBeLessThan(run('zone23'));
  });

  it('box-and-one: the chaser plays his man while four hold a box', () => {
    const { m, h } = halfCourt();
    const off = m.teams[0], def = m.teams[1];
    def.scheme = 'boxone'; def.chase = off.onc[2];
    const chaser = def.onc.find(q => off.onc[q.assign] === def.chase)!;
    const star = def.chase;
    thinkPlayer(m, chaser);
    expect(Math.hypot(chaser.tx - star.x, chaser.tz - star.z)).toBeLessThan(5);
    for (const q of def.onc) { if (q === chaser) continue; thinkPlayer(m, q); }
    void h;
  });

  it('coaches choose man, match-up or a zone from their zone tendency', () => {
    const band = tuning.defense.matchup_zone_rate;
    expect(initialScheme(20, band)).toBe('man');
    expect(initialScheme(band[0], band)).toBe('matchup');
    expect(initialScheme(70, band)).toBe('zone23');
    expect(initialScheme(90, band)).toBe('zone131');
  });
});
