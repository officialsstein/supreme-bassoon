// Box-downsamples a Radiance .hdr (e.g. a Poly Haven 1k HDRI) and writes it as flat (uncompressed) RGBE.
//   node tools/shrink-hdr.mjs <in.hdr> <out.hdr> <width>
import fs from 'node:fs';
import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

const [inp, out, w] = process.argv.slice(2);
const buf = fs.readFileSync(inp);
const loader = new HDRLoader(); loader.setDataType(THREE.FloatType);
const d = loader.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
const W = Number(w), f = d.width / W, H = Math.round(d.height / f);
const rows = [];
for (let y = 0; y < H; y++) {
  const row = Buffer.alloc(W * 4);
  for (let x = 0; x < W; x++) {
    const c = [0, 0, 0];
    for (let dy = 0; dy < f; dy++) for (let dx = 0; dx < f; dx++) {
      const i = ((y * f + dy) * d.width + x * f + dx) * 4; // HDRLoader returns RGBA floats
      for (let k = 0; k < 3; k++) c[k] += d.data[i + k] / (f * f);
    }
    const m = Math.max(...c);
    if (m < 1e-32) continue;
    const e = Math.ceil(Math.log2(m) + 1e-9), s = 256 / 2 ** e;
    row.set([Math.min(255, Math.floor(c[0] * s)), Math.min(255, Math.floor(c[1] * s)), Math.min(255, Math.floor(c[2] * s)), e + 128], x * 4);
  }
  rows.push(row);
}
fs.writeFileSync(out, Buffer.concat([Buffer.from(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${H} +X ${W}\n`), ...rows]));
console.log(`${d.width}x${d.height} -> ${W}x${H}`, fs.statSync(out).size, 'bytes');
