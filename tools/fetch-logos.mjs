// Downloads each school's mascot logo as listed on its MaxPreps page into a LOCAL logo pack,
// assets/logos-local/<school-id>.png (gitignored). The game loads the pack when it is present
// at build time and falls back to its own original marks when it is not.
//
// The logos are the schools' trademarks. MaxPreps serves them for display on MaxPreps; this
// tool exists so a player can build a personal copy of the game with them. The pack is never
// committed and the committed release (release/illinois-hardwood-27.html) is built without it.
//
// Requires tools/data/research_snapshot.json (node tools/research-schools.mjs).
// Usage: node tools/fetch-logos.mjs [--size 256] [--refresh]
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const out = join(root, 'assets', 'logos-local');
const args = process.argv.slice(2);
const size = Number(args[args.indexOf('--size') + 1]) || 256;
const refresh = args.includes('--refresh');

const snap = JSON.parse(readFileSync(join(here, 'data', 'research_snapshot.json'), 'utf8'));
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Listings are GIFs on a white square. Pixels that are near-white AND connected to the image
 * edge become transparent (flood fill), so white inside the mark (letters, eyes) is kept.
 */
async function clearBackdrop({ data, info }) {
  const { width: w, height: h } = info, n = w * h, seen = new Uint8Array(n), stack = [];
  const light = (i) => data[i * 4 + 3] < 20 || (data[i * 4] > 236 && data[i * 4 + 1] > 236 && data[i * 4 + 2] > 236);
  for (let x = 0; x < w; x++) stack.push(x, x + (h - 1) * w);
  for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
  while (stack.length) {
    const i = stack.pop(); if (seen[i] || !light(i)) continue;
    seen[i] = 1; data[i * 4 + 3] = 0;
    const x = i % w; if (x > 0) stack.push(i - 1); if (x < w - 1) stack.push(i + 1); if (i >= w) stack.push(i - w); if (i < n - w) stack.push(i + w);
  }
  return sharp(data, { raw: info }).png({ compressionLevel: 9, palette: true, quality: 90, effort: 10 }).toBuffer();
}

let got = 0, kept = 0, missing = 0, failed = 0;
const manifest = {};
for (const [id, s] of Object.entries(snap.schools)) {
  const url = s.maxpreps?.mascot_url;
  if (!url) { missing++; continue; }
  const dest = join(out, `${id}.png`);
  manifest[id] = { source: url, page: s.maxpreps.link ?? null };
  if (existsSync(dest) && !refresh) { kept++; continue; }
  try {
    // Node's fetch ignores the session proxy; curl honours it.
    const sized = url.replace(/width=\d+&height=\d+/, `width=${size * 2}&height=${size * 2}`);
    const buf = execFileSync('curl', ['-sSfL', '--max-time', '30', sized], { maxBuffer: 16 << 20 });
    // Trim the white margin some listings carry and fit into a transparent square.
    const png = await clearBackdrop(await sharp(buf, { animated: false }).trim({ threshold: 8 }).resize(size, size, { fit: 'contain', background: { r: 255, g: 255, b: 255, alpha: 0 } }).ensureAlpha().raw().toBuffer({ resolveWithObject: true }));
    writeFileSync(dest, png);
    got++;
    await sleep(400);
  } catch (e) {
    failed++; delete manifest[id];
    console.warn(`  ${id}: ${String(e.message ?? e).split('\n')[0]}`);
  }
}
writeFileSync(join(out, 'manifest.json'), JSON.stringify({ fetched: new Date().toISOString().slice(0, 10), note: 'Local logo pack. School trademarks; not for redistribution. Not committed.', logos: manifest }, null, 1));
console.log(`logos: ${got} downloaded, ${kept} already present, ${missing} schools without a MaxPreps logo, ${failed} failed -> ${out}`);
