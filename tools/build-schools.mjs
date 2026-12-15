#!/usr/bin/env node
// Builds data/school_database.json (snake_case keys) from tools/data/schools-seed.txt.
//
// With tools/data/research_snapshot.json present (tools/research-schools.mjs), program
// strength comes from documented results: MaxPreps Illinois rating percentiles for 2024-25,
// 2025-26 and 2026-27 to date, IHSA state-series history (regional/sectional/super-sectional
// titles, state trophies, state titles, all-time record), IHSA 2025-26 class, MaxPreps
// conference and listed colours. The ratings themselves remain GAME-BALANCE ESTIMATES built
// from those results by the formulas below, plus a small stable per-school jitter.
// Nothing is derived from demographics, neighbourhoods or individual students.
// Without the snapshot it falls back to the seed's hand-set tier.
// Usage: node tools/build-schools.mjs
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { conv } from './snake-keys.mjs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const seed = readFileSync(join(here, 'data', 'schools-seed.txt'), 'utf8');
const snapPath = join(here, 'data', 'research_snapshot.json');
const snap = existsSync(snapPath) ? JSON.parse(readFileSync(snapPath, 'utf8')) : null;

/** Percentile (1 = best) of each ranked team per season, keyed by MaxPreps rank and season size. */
const pct = (r) => (r ? 1 - (r.rank - 1) / Math.max(1, r.of - 1) : null);
/** Research-derived strength 0..1 and its parts for one school, or null without data. */
function researched(id) {
  const r = snap?.schools?.[id]; if (!r) return null;
  const mp = r.maxpreps ?? {};
  const seasons = [['24-25', 0.35], ['25-26', 0.5], ['26-27', 0.15]];
  let w = 0, sum = 0;
  for (const [se, wt] of seasons) { const p = pct(mp[se]); if (p !== null) { sum += p * wt; w += wt; } else if (se !== '26-27') { sum += 0.05 * wt; w += wt; } }
  // No MaxPreps listing in any season (renamed or new school): no documented strength.
  const listed = seasons.some(([se]) => mp[se]);
  const strength = listed && w ? sum / w : null;
  const p24 = pct(mp['24-25']) ?? 0.05, p25 = pct(mp['25-26']) ?? 0.05;
  const sos = [mp['25-26']?.strength, mp['24-25']?.strength].filter((x) => typeof x === 'number');
  const h = r.history;
  const games = h ? h.all_time_w + h.all_time_l : 0;
  return {
    strength, trend: p25 - p24, swing: Math.abs(p25 - p24), sos: sos.length ? sos.reduce((a, b) => a + b, 0) / sos.length : null,
    titles: h?.state_titles?.length ?? 0, trophies: h?.state_trophies ?? 0, sectionals: h?.sectionals ?? 0, supers: h?.super_sectionals ?? 0, regionals: h?.regionals ?? 0,
    winPct: games > 50 ? h.all_time_w / games : 0.5,
    cls: r.ihsa_class_2025_26 ?? h?.last_class ?? null,
    conference: mp.conference ?? null, colors: mp.colors ?? null, mascot: mp.mascot ?? null,
    record: !listed ? null : { '2024-25': mp['24-25'] ? { overall: mp['24-25'].overall, state_rank: mp['24-25'].rank, of: mp['24-25'].of } : null, '2025-26': mp['25-26'] ? { overall: mp['25-26'].overall, state_rank: mp['25-26'].rank, of: mp['25-26'].of } : null, '2026-27': mp['26-27'] ? { overall: mp['26-27'].overall, state_rank: mp['26-27'].rank, of: mp['26-27'].of, in_progress: true } : null },
    ihsa: h ? { name: r.ihsa_name, state_titles: h.state_titles, state_trophies: h.state_trophies, sectionals: h.sectionals, super_sectionals: h.super_sectionals, regionals: h.regionals, all_time: `${h.all_time_w}-${h.all_time_l}`, seasons: h.seasons, recent: h.recent } : null,
    sources: { maxpreps: mp.link ?? null, ihsa_history: h?.source ?? null, ihsa_class: r.ihsa_class_2025_26 ? `https://www.ihsa.org/archive/bkb/2025-26/${r.ihsa_class_2025_26[0]}assign.htm` : null },
  };
}
/** Sectional titles needed to count as full tradition credit, etc.: see docs/game/program-ratings.md. */
/** Maps research strength 0..1 onto the base rating band (matches TIER_BASE 1..5). */
const STRENGTH = { floor: 50, span: 36 };
const TRADITION = { base: 46, per_sectional: 1.1, sectional_cap: 22, per_trophy: 2.4, trophy_cap: 14, per_title: 2.5, win_pct_weight: 40 };
const HISTORY = { base: 44, per_title: 6, per_trophy: 2.5, per_super: 1.2, per_sectional: 0.5, cap_titles: 30 };

/** FNV-1a string hash, so every rating is reproducible across runs. */
function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
/** A stable jitter in [-amp, amp] for one school and one rating key. */
const jit = (id, key, amp) => ((hash(id + ':' + key) % 1000) / 999 * 2 - 1) * amp;
const clamp = (v) => Math.max(25, Math.min(99, Math.round(v)));

const TIER_BASE = { 1: 50, 2: 58, 3: 67, 4: 76, 5: 85 };
const VENUE_FACILITY = { fieldhouse: 6, modern: 8, city: -4, catholic: 0, rural: -6, historic: 2, pit: 4, barn: -6 };
const RATING_KEYS = [
  'overall', 'roster', 'offense', 'defense', 'coaching', 'development', 'tradition', 'history',
  'facilities', 'weightRoom', 'training', 'academicSupport', 'academicEnvironment', 'community',
  'studentSection', 'homeCourt', 'boosters', 'stability', 'media', 'recruitingExposure', 'youth',
  'scheduleDifficulty', 'culture', 'rivalryIntensity',
];

/** Documented rivalry pairs (well-known local rivalries; intensity is an estimate). */
const RIVALRIES = [
  ['glenbard-west', 'york'], ['glenbard-west', 'hinsdale-central'], ['glenbard-west', 'lyons-township'],
  ['glenbard-west', 'glenbard-east'], ['lyons-township', 'hinsdale-central'], ['downers-grove-north', 'downers-grove-south'],
  ['naperville-central', 'naperville-north'], ['neuqua-valley', 'waubonsie-valley'], ['wheaton-north', 'wheaton-warrenville-south'],
  ['proviso-east', 'proviso-west'], ['oak-park-river-forest', 'york'], ['new-trier', 'evanston'], ['glenbrook-north', 'glenbrook-south'],
  ['maine-south', 'maine-east'], ['simeon', 'morgan-park'], ['simeon', 'whitney-young'], ['kenwood', 'simeon'],
  ['mount-carmel', 'st-rita'], ['brother-rice', 'st-rita'], ['st-ignatius', 'loyola-academy'],
  ['thornton', 'bloom'], ['lincoln-way-east', 'lincoln-way-central'], ['joliet-west', 'joliet-central'],
  ['normal-community', 'normal-west'], ['peoria', 'peoria-manual'], ['peoria-richwoods', 'peoria'],
  ['moline', 'rock-island'], ['champaign-central', 'champaign-centennial'], ['springfield', 'springfield-southeast'],
  ['belleville-east', 'belleville-west'], ['edwardsville', 'collinsville'], ['batavia', 'geneva'],
  ['st-charles-east', 'st-charles-north'], ['rockford-auburn', 'rockford-east'], ['barrington', 'palatine'],
  ['libertyville', 'stevenson'], ['benet', 'marist'], ['breese-central', 'breese-mater-dei'], ['paris', 'robinson'],
];

const UNIFORM_TEMPLATES = ['classic', 'side-panel', 'double-stripe', 'gradient-hem', 'throwback-block'];

const schools = [];
for (const line of seed.split('\n')) {
  const t = line.trim();
  if (!t || t.startsWith('#')) continue;
  let [id, name, mascot, city, region, conference, cls, primary, secondary, tierS, venue, capS, verifiedS] = t.split('|');
  const verified = verifiedS === 'none' ? [] : verifiedS.split(',');
  const R = researched(id);
  // Documented facts replace the seed's estimates where the snapshot has them.
  if (R?.cls && /^[1-4]A$/.test(R.cls)) { cls = R.cls; verified.push('classification'); }
  if (R?.conference) { conference = R.conference.replace(/ - /g, ' '); verified.push('conference'); }
  if (R?.colors?.[0] && !verified.includes('colors')) { primary = R.colors[0]; secondary = R.colors[1] ?? '#FFFFFF'; verified.push('colors', 'colors_listing'); }
  const tier = R?.strength != null ? (R.strength > 0.95 ? 5 : R.strength > 0.82 ? 4 : R.strength > 0.55 ? 3 : R.strength > 0.3 ? 2 : 1) : Number(tierS);
  const base = R?.strength != null ? STRENGTH.floor + R.strength * STRENGTH.span : TIER_BASE[tier]; // same 50..86 band the hand tiers used
  const r = {};
  for (const k of RATING_KEYS) r[k] = base + jit(id, k, R?.strength != null ? 4 : 7);
  if (R) {
    r.tradition = TRADITION.base + Math.min(TRADITION.sectional_cap, R.sectionals * TRADITION.per_sectional) + Math.min(TRADITION.trophy_cap, R.trophies * TRADITION.per_trophy) + R.titles * TRADITION.per_title + (R.winPct - 0.5) * TRADITION.win_pct_weight + jit(id, 'tradition', 2);
    r.history = HISTORY.base + Math.min(HISTORY.cap_titles, R.titles * HISTORY.per_title) + R.trophies * HISTORY.per_trophy + R.supers * HISTORY.per_super + R.sectionals * HISTORY.per_sectional + jit(id, 'history', 2);
    // Recent momentum: a program on the rise coaches and develops a bit above its rating.
    r.coaching += R.trend * 10; r.development += R.trend * 8; r.culture += R.trend * 6;
    r.stability = 82 - R.swing * 55 + jit(id, 'stability', 3);
    if (R.sos !== null) r.scheduleDifficulty = 55 + R.sos * 1.6 + jit(id, 'scheduleDifficulty', 2);
    r.roster = base + R.trend * 6 + jit(id, 'roster', 3);
  }
  // Facility-type ratings lean on the venue archetype estimate.
  r.facilities = base + VENUE_FACILITY[venue] + jit(id, 'facilities', 5);
  r.weightRoom = base + VENUE_FACILITY[venue] * 0.6 + jit(id, 'weightRoom', 6);
  // Academic ratings are NOT tied to program tier: neutral band with jitter, clearly an estimate.
  r.academicSupport = 72 + jit(id, 'academicSupport', 12);
  r.academicEnvironment = 72 + jit(id, 'academicEnvironment', 12);
  // Atmosphere: larger gyms and stronger programs draw bigger, louder sections.
  const capBoost = (Number(capS) - 2000) / 250;
  r.studentSection = base + capBoost + jit(id, 'studentSection', 6);
  r.homeCourt = (r.studentSection + r.community) / 2 + jit(id, 'homeCourt', 3);
  r.media = base + (region.startsWith('Chicago') || region.includes('Suburbs') || region === 'North Shore' ? 4 : -3) + jit(id, 'media', 5);
  r.overall = (r.roster * 2 + r.coaching + r.development + r.tradition + r.culture) / 6;
  for (const k of RATING_KEYS) r[k] = clamp(r[k]);

  const tpl = UNIFORM_TEMPLATES[hash(id) % UNIFORM_TEMPLATES.length];
  const darkPrimary = parseInt(primary.slice(1), 16) < 0x999999 || primary === '#FFFFFF';
  schools.push({
    id, name, mascot, city, region, conference, classification: cls,
    colors: { primary, secondary },
    verified: { colors: verified.includes('colors'), conference: verified.includes('conference'), classification: verified.includes('classification'), venue: verified.includes('venue_name') },
    tier,
    ratings: r,
    ratingsSource: R?.strength != null ? 'game-balance estimate built from documented results (MaxPreps IL ratings 2024-25..2026-27, IHSA state-series history) by tools/build-schools.mjs; not an official rating' : 'game-balance estimate (tools/build-schools.mjs) - not official',
    record: R?.record ?? null,
    ihsa: R?.ihsa ?? null,
    sources: R ? { ...R.sources, colors: verified.includes('colors_listing') ? 'MaxPreps school listing (MaxPreps palette colours)' : verified.includes('colors') ? 'checked by hand' : null } : null,
    coach: {
      // Philosophy drives CPU tempo, defense and shot profile. Fictional and editable.
      pace: clamp(50 + jit(id, 'pace', 30)),
      threePointRate: clamp(45 + jit(id, 'three', 25)),
      pressure: clamp(45 + jit(id, 'press', 30)),
      zoneRate: clamp(35 + jit(id, 'zone', 35)),
      patience: clamp(55 + jit(id, 'pat', 25)),
    },
    uniforms: {
      manufacturer: 'unverified',
      template: tpl,
      home: { body: '#FFFFFF', trim: primary, number: primary, accent: secondary },
      away: { body: primary, trim: secondary, number: darkPrimary ? '#FFFFFF' : secondary, accent: secondary },
      alternate: { body: secondary === '#FFFFFF' ? '#111111' : secondary, trim: primary, number: secondary === '#FFFFFF' ? '#FFFFFF' : primary, accent: primary },
    },
    venue: {
      name: id === 'glenbard-west' ? 'Biester Gym' : `${name} Gymnasium`,
      archetype: venue,
      capacity: Number(capS),
      capacityVerified: false,
    },
    rivals: [],
  });
}
const byId = new Map(schools.map(s => [s.id, s]));
for (const [a, b] of RIVALRIES) {
  if (!byId.has(a) || !byId.has(b)) throw new Error(`rivalry references unknown school ${a}/${b}`);
  byId.get(a).rivals.push(b); byId.get(b).rivals.push(a);
}
const out = {
  version: 1,
  season: '2026-27',
  generated: 'tools/build-schools.mjs',
  research: snap ? { fetched: snap.fetched, sources: snap.sources } : null,
  disclaimer: 'Names, mascots and city are public facts. Records, rankings, state-series history, 2025-26 IHSA classes and conferences come from the sources listed per school (fetched on research.fetched); 2026-27 records are in progress. Colors, conferences, classifications, capacities and all ratings are best-effort estimates unless the matching verified flag is true. See docs/data-verification.md.',
  schools,
};
writeFileSync(join(root, 'data', 'school_database.json'), JSON.stringify(conv(out), null, 1) + '\n');
console.log(`wrote ${schools.length} schools`);
