// Converts camelCase JSON keys to snake_case (keys only, values untouched).
// Usage: node tools/snake-keys.mjs <in.json> <out.json>
import { readFileSync, writeFileSync } from 'node:fs';
const snake = k => k.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
export const conv = v => Array.isArray(v) ? v.map(conv) : v && typeof v === 'object'
  ? Object.fromEntries(Object.entries(v).map(([k, x]) => [snake(k), conv(x)])) : v;
if (process.argv[2]) writeFileSync(process.argv[3], JSON.stringify(conv(JSON.parse(readFileSync(process.argv[2], 'utf8'))), null, 1) + '\n');
