#!/usr/bin/env node
// Gathers documented facts about every school in tools/data/schools-seed.txt and writes them to
// tools/data/research_snapshot.json, which tools/build-schools.mjs reads. Facts only: records,
// rankings, titles, classes, conferences, colours, the address of each school's mascot image.
// No articles or prose are copied.
//
// Sources (fetched with curl, cached under tools/data/cache/, which git ignores):
//   IHSA  https://www.ihsa.org/archive/bkb/2025-26/{1..4}assign.htm   class and sectional per school
//   IHSA  https://www.ihsa.org/data/bkb/records/sum-{a..w}.htm         season-by-season summaries
//   MaxPreps https://www.maxpreps.com/il/basketball/{season}/rankings/{page}/   state rankings
//   MaxPreps team pages (teamLink from the rankings)                  colours, mascot, conference
//
// Usage: node tools/research-schools.mjs [--add N] [--refresh]
//   --add N     also list the N highest-ranked 2025-26 teams that are not in the seed (default 0)
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const CACHE = join(here, 'data', 'cache');
mkdirSync(CACHE, { recursive: true });
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const REFRESH = process.argv.includes('--refresh');
const ADD = Number(arg('add', 0));
const TODAY = new Date().toISOString().slice(0, 10);

/** Fetches a URL through curl (honours the environment's proxy), caching the body on disk. */
function get(url, enc = 'utf8') {
  const f = join(CACHE, url.replace(/^https?:\/\//, '').replace(/[^a-z0-9.-]+/gi, '_').slice(0, 180));
  if (!REFRESH && existsSync(f)) return readFileSync(f, enc);
  const body = execFileSync('curl', ['-s', '-L', '-m', '40', '-A', 'Mozilla/5.0 (research script; facts only)', url], { maxBuffer: 64 << 20 });
  writeFileSync(f, body);
  execFileSync('sleep', ['0.8']); // be polite
  return body.toString(enc);
}
const text = (s) => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
/** Town names compare without spaces and with "Mount" as "Mt": "La Grange" = "LaGrange". */
const cityKey = (s) => norm(s).replace(/\bmount\b/g, 'mt').replace(/ /g, '');
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\b(high school|h s|hs|community|township|twp|the)\b/g, ' ').replace(/\s+/g, ' ').trim();

// ------------------------------------------------------------------ seed
const seed = readFileSync(join(here, 'data', 'schools-seed.txt'), 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
  .map((l) => { const [id, name, mascot, city, region, conference, cls] = l.split('|'); return { id, name, mascot, city, region, conference, cls }; });

// ------------------------------------------------------------------ IHSA classes (2025-26)
const ihsaClass = new Map(); // "City (School)" -> {cls, sectional}
for (const c of [1, 2, 3, 4]) {
  const url = `https://www.ihsa.org/archive/bkb/2025-26/${c}assign.htm`;
  const h = get(url, 'latin1');
  let sectional = '';
  for (const m of h.matchAll(/<(H3|P)[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const t = text(m[2]);
    if (/Sectional \(/.test(t) && !/Super/.test(t)) sectional = t.replace(/\s*\(.*$/, '');
    else if (sectional && /^#?[A-Z][\w .'-]+( \([^)]*\))?$/.test(t) && !/Manager|Phone|Date|Site|E-mail/.test(t)) ihsaClass.set(t.replace(/^#/, ''), { cls: `${c}A`, sectional, source: url });
  }
}

// ------------------------------------------------------------------ IHSA season summaries
const ihsaHist = new Map(); // heading -> rows
for (const L of 'abcdefghiklmnoprstuvwyz'.split('')) {
  const url = `https://www.ihsa.org/data/bkb/records/sum-${L}.htm`;
  let h; try { h = get(url, 'latin1'); } catch { continue; }
  if (h.length < 500) continue;
  const parts = h.split(/<H3>/i).slice(1);
  for (const p of parts) {
    const head = text(p.slice(0, p.search(/<\/H3>/i)));
    const rows = [];
    for (const tr of p.matchAll(/<TR[^>]*>([\s\S]*?)<\/TR>/gi)) {
      const cells = [...tr[1].matchAll(/<TD[^>]*>([\s\S]*?)<\/TD>/gi)].map((c) => text(c[1]));
      if (cells.length === 8 && /^\d{4}-\d{2}$/.test(cells[0])) {
        rows.push({ season: cells[0], cls: cells[1] || null, titles: cells[2] || '', place: cells[3] ? Number(cells[3]) || cells[3] : null, w: cells[4] ? Number(cells[4]) : null, l: cells[5] ? Number(cells[5]) : null });
      }
    }
    if (rows.length) ihsaHist.set(head, { rows, source: url });
  }
}

/** Schools whose IHSA name the matcher gets wrong (checked by hand against the IHSA pages). */
const IHSA_PIN = {
  'morgan-park': 'Chicago (Morgan Park)', curie: 'Chicago (Curie)', 'lane-tech': 'Chicago (Lane)', westinghouse: 'Chicago (Westinghouse College Prep)',
  'mount-carmel': 'Chicago (Mt. Carmel)', marist: 'Chicago (Marist)', quincy: 'Quincy (Sr.)', 'champaign-central': 'Champaign (Central)',
  'yorkville-christian': 'Yorkville (Y. Christian)', kankakee: 'Kankakee (Sr.)', alton: 'Alton (Sr.)', clark: 'Chicago (Clark)',
  farragut: 'Chicago (Farragut)', king: 'Chicago (King)', jones: 'Chicago (Jones)', 'north-lawndale': 'Chicago (North Lawndale Charter)',
  clemente: 'Chicago (Clemente)', brooks: 'Chicago (Brooks)', corliss: 'Chicago (Corliss)',
};
/** MaxPreps team pages pinned the same way. */
const MP_PIN = {
  'st-ignatius': 'https://www.maxpreps.com/il/chicago/saint-ignatius-college-prep-wolfpack/basketball/',
  jones: 'https://www.maxpreps.com/il/chicago/jones-eagles/basketball/', brooks: 'https://www.maxpreps.com/il/chicago/brooks-eagles/basketball/',
  'north-lawndale': 'https://www.maxpreps.com/il/chicago/north-lawndale-phoenix/basketball/',
};

/** Best IHSA "City (School)" key for a seed school. */
function ihsaKey(s, keys) {
  if (s.id && IHSA_PIN[s.id]) return IHSA_PIN[s.id];
  const city = norm(s.city), words = norm(s.name).split(' ').filter((w) => !city.split(' ').includes(w));
  let best = null, bestScore = 0;
  for (const k of keys) {
    const m = k.match(/^(.*?)(?: \((.*)\))?$/);
    if (cityKey(m[1]) !== cityKey(s.city)) continue;
    const inner = norm(m[2] ?? '');
    const iw = inner.split(' ').filter(Boolean);
    let score = 1;
    for (const w of words) if (iw.some((x) => x === w || (x.length <= 2 && w.startsWith(x)) || (w.length > 3 && x.startsWith(w.slice(0, 4))))) score += 2;
    if (!words.length && (!inner || inner === 'h s' || inner === 'sr')) score += 2;
    if (inner === 'h s' && words.length) score -= 0.5;
    if (score > bestScore) { bestScore = score; best = k; }
  }
  return bestScore >= 1 ? best : null;
}

// ------------------------------------------------------------------ MaxPreps rankings
const SEASONS = ['24-25', '25-26', '26-27'];
const ranks = {};
for (const se of SEASONS) {
  ranks[se] = [];
  for (let page = 1; page < 40; page++) {
    const url = se === '26-27' ? `https://www.maxpreps.com/il/basketball/rankings/${page}/` : `https://www.maxpreps.com/il/basketball/${se}/rankings/${page}/`;
    const h = get(url);
    const i = h.indexOf('"rankings":[{');
    if (i < 0) break;
    let depth = 0, j = i + 11;
    for (; j < h.length; j++) { if (h[j] === '[') depth++; else if (h[j] === ']') { depth--; if (!depth) break; } }
    const arr = JSON.parse(h.slice(i + 11, j + 1).replace(/\\u0026/g, '&'));
    if (!arr.length) break;
    const last = ranks[se].at(-1)?.rank ?? 0;
    if (arr[0].rank <= last) break; // past the last page: the site repeats
    for (const r of arr) ranks[se].push({ rank: r.rank, name: r.schoolName, formatted: r.schoolFormattedName, overall: r.overall, rating: r.rating, strength: r.strength, teamLink: r.teamLink.replace(/(\/basketball\/).*$/, '$1'), mascotUrl: r.schoolMascotUrl, schoolId: r.schoolId, source: url });
    const tm = h.match(/"totalCount":(\d+)/);
    if (tm && ranks[se].length >= Number(tm[1])) break;
  }
  console.log(`MaxPreps ${se}: ${ranks[se].length} ranked teams`);
}

/** City of a MaxPreps formatted name "Lyons (LaGrange, IL)"; a bare "(IL)" means the name is the city. */
function mpCity(r) { const m = r.formatted.match(/\(([^,)]+), IL\)/); return m ? m[1] : r.name; }
function mpMatch(s, list) {
  const city = norm(s.city);
  // Compare names without the town's words: "Peoria Manual" vs "Manual", "Peoria" vs "Peoria".
  const strip = (x) => norm(x).split(' ').filter((w) => !city.split(' ').includes(w)).join(' ');
  const name = strip(s.name);
  let best = null, bestScore = 0;
  for (const r of list) {
    if (cityKey(mpCity(r)) !== cityKey(s.city)) continue;
    const n = strip(r.name);
    let score = 1;
    if (n === name) score += 5;
    else { const a = new Set(n.split(' ').filter(Boolean)), b = name.split(' ').filter(Boolean); for (const w of b) if (a.has(w)) score += 2; if (!a.size || !b.length) score -= 0.5; }
    if (score > bestScore) { bestScore = score; best = r; }
  }
  return bestScore >= 2 || (best && list.filter((r) => cityKey(mpCity(r)) === cityKey(s.city)).length === 1) ? best : null;
}

/** Team page facts: colours, mascot, conference, the page's own current and last-season standings. */
function teamFacts(link) {
  const h = get(link).replace(/\\"/g, '"'); // the page embeds its data as an escaped JSON string
  const pick = (re) => { const m = h.match(re); return m ? m[1] : null; };
  return {
    mascot: pick(/"schoolMascot":"([^"]+)"/), color1: pick(/"schoolColor1":"([0-9A-Fa-f]{6})"/), color2: pick(/"schoolColor2":"([0-9A-Fa-f]{6})"/),
    conference: pick(/"leagueStanding":\{"leagueName":"([^"]+)"/), mascotUrl: pick(/"schoolMascotUrl":"([^"]+)"/)?.replace(/\\u0026/g, '&'),
    source: link,
  };
}

// ------------------------------------------------------------------ assemble
const ihsaKeys = [...new Set([...ihsaClass.keys(), ...ihsaHist.keys()])];
const out = { generated: 'tools/research-schools.mjs', fetched: TODAY, sources: { ihsa_classes: 'https://www.ihsa.org/archive/bkb/2025-26/{1..4}assign.htm', ihsa_history: 'https://www.ihsa.org/data/bkb/records/sum-{letter}.htm', maxpreps_rankings: 'https://www.maxpreps.com/il/basketball/{season}/rankings/{page}/' }, schools: {}, candidates: [], unmatched: [] };

function summarise(rows) {
  const recent = rows.filter((r) => r.season >= '2010-11');
  const cnt = (re) => rows.filter((r) => re.test(r.titles)).length;
  const w = rows.reduce((a, r) => a + (r.w ?? 0), 0), l = rows.reduce((a, r) => a + (r.l ?? 0), 0);
  return {
    seasons: rows.length, all_time_w: w, all_time_l: l,
    regionals: cnt(/R/), sectionals: cnt(/S/), super_sectionals: cnt(/U/),
    state_trophies: rows.filter((r) => typeof r.place === 'number' && r.place <= 4).length,
    state_titles: rows.filter((r) => r.place === 1).map((r) => `${r.season}${r.cls ? ' ' + r.cls : ''}`),
    last_class: [...rows].reverse().find((r) => r.cls)?.cls ?? null,
    recent: recent.slice(-12),
  };
}

for (const s of seed) {
  const rec = { ihsa_name: null, ihsa_class_2025_26: null, sectional_2025_26: null, history: null, maxpreps: null };
  const k = ihsaKey(s, ihsaKeys);
  if (k) {
    rec.ihsa_name = k;
    const c = ihsaClass.get(k); if (c) { rec.ihsa_class_2025_26 = c.cls; rec.sectional_2025_26 = c.sectional; }
    const hh = ihsaHist.get(k); if (hh) rec.history = { ...summarise(hh.rows), source: hh.source };
  }
  const mp = {};
  for (const se of SEASONS) { const r = MP_PIN[s.id] ? ranks[se].find((x) => x.teamLink === MP_PIN[s.id]) : mpMatch(s, ranks[se]); if (r) mp[se] = { rank: r.rank, of: ranks[se].length, overall: r.overall, rating: r.rating, strength: r.strength, source: r.source }; mp.link ??= r?.teamLink; mp.mascot_url ??= r?.mascotUrl; }
  if (mp.link) { const f = teamFacts(mp.link); mp.colors = f.color1 ? ['#' + f.color1.toUpperCase(), f.color2 ? '#' + f.color2.toUpperCase() : null] : null; mp.mascot = f.mascot; mp.conference = f.conference; mp.mascot_url = f.mascotUrl ?? mp.mascot_url; mp.team_source = f.source; }
  rec.maxpreps = Object.keys(mp).length ? mp : null;
  if (!rec.ihsa_name || !rec.maxpreps) out.unmatched.push({ id: s.id, ihsa: rec.ihsa_name, maxpreps: !!rec.maxpreps });
  out.schools[s.id] = rec;
}

if (ADD) {
  const have = new Set(Object.values(out.schools).map((r) => r.maxpreps?.link).filter(Boolean));
  for (const r of ranks['25-26']) {
    if (out.candidates.length >= ADD) break;
    if (have.has(r.teamLink)) continue;
    const f = teamFacts(r.teamLink);
    const city = mpCity(r);
    const k = ihsaKey({ name: r.name, city }, ihsaKeys);
    const c = k ? ihsaClass.get(k) : null, hh = k ? ihsaHist.get(k) : null;
    out.candidates.push({ name: r.name, city, mascot: f.mascot, colors: f.color1 ? ['#' + f.color1.toUpperCase(), f.color2 ? '#' + f.color2.toUpperCase() : null] : null, conference: f.conference, rank_25_26: r.rank, overall_25_26: r.overall, rating_25_26: r.rating, ihsa_name: k, ihsa_class_2025_26: c?.cls ?? null, history: hh ? summarise(hh.rows) : null, link: r.teamLink, mascot_url: f.mascotUrl ?? r.mascotUrl });
  }
}

writeFileSync(join(here, 'data', 'research_snapshot.json'), JSON.stringify(out, null, 1) + '\n');
console.log(`IHSA classes: ${ihsaClass.size} schools; IHSA histories: ${ihsaHist.size}`);
console.log(`matched ${seed.length - out.unmatched.length}/${seed.length}; unmatched:`, out.unmatched.map((u) => `${u.id}(${u.ihsa ? 'ihsa' : '-'}/${u.maxpreps ? 'mp' : '-'})`).join(' '));
if (ADD) console.log('candidates:', out.candidates.map((c) => `${c.rank_25_26}. ${c.name} (${c.city}) ${c.ihsa_class_2025_26 ?? '?'}`).join('; '));
