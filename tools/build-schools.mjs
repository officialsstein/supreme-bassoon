#!/usr/bin/env node
// Builds data/school_database.json (snake_case keys) from tools/data/schools-seed.txt.
//
// Ratings are deterministic GAME-BALANCE ESTIMATES derived only from the
// program-strength tier in the seed file plus a stable per-school hash jitter.
// Nothing is derived from demographics, neighborhoods or individual students.
// Usage: node tools/build-schools.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { conv } from './snake-keys.mjs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const seed = readFileSync(join(here, 'data', 'schools-seed.txt'), 'utf8');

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
const VENUE_FACILITY = { fieldhouse: 6, modern: 8, city: -4, catholic: 0, rural: -6, historic: 2 };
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
  const [id, name, mascot, city, region, conference, cls, primary, secondary, tierS, venue, capS, verifiedS] = t.split('|');
  const tier = Number(tierS);
  const base = TIER_BASE[tier];
  const verified = verifiedS === 'none' ? [] : verifiedS.split(',');
  const r = {};
  for (const k of RATING_KEYS) r[k] = base + jit(id, k, 7);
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
    verified: { colors: verified.includes('colors'), conference: false, classification: false, venue: verified.includes('venue_name') },
    tier,
    ratings: r,
    ratingsSource: 'game-balance estimate (tools/build-schools.mjs) — not official',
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
  disclaimer: 'Names, mascots and city are public facts. Colors, conferences, classifications, capacities and all ratings are best-effort estimates unless the matching verified flag is true. See docs/data-verification.md.',
  schools,
};
writeFileSync(join(root, 'data', 'school_database.json'), JSON.stringify(conv(out), null, 1) + '\n');
console.log(`wrote ${schools.length} schools`);
