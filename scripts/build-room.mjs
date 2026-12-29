// node scripts/build-room.mjs <panorama.jpg> <room id from rooms.json> <out dir>
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { solvePanorama } from '../src/recon/views.js';
import { buildRoom } from '../src/recon/build.js';
import { loadImage, encodePicture, depthModel } from './node-env.mjs';

const [src, id, out] = process.argv.slice(2);
const spec = JSON.parse(await readFile(new URL('rooms.json', import.meta.url)))[id];
const corners = spec.corners.map(([u, top, bottom]) => ({ u, top, bottom }));
const { dims, view, error } = solvePanorama({ corners, cameraHeight: spec.cameraHeight });
console.log(id, 'dims', Object.values(dims).map((v) => v.toFixed(2)).join(' x '), 'camera', view.pos.map((v) => v.toFixed(2)).join(','), 'err', error.toFixed(4));
const t0 = Date.now();
const image = await loadImage(src, 6144);
// Depth is the slow part; keep it between runs while tuning (DEBUG only).
let model, n = 0;
const estimateDepth = async (im) => {
  const key = join(out, `${id}_depth${n++}.bin`);
  if (process.env.DEBUG && existsSync(key)) { const b = await readFile(key); const s = Math.sqrt(b.length / 4); return { w: s, h: s, data: new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)) }; }
  const d = await (model ??= await depthModel())(im);
  if (process.env.DEBUG) { await mkdir(out, { recursive: true }); await writeFile(key, new Uint8Array(d.data.buffer)); }
  return d;
};
let last = '';
const room = await buildRoom({ shots: [{ view, image }], dims, estimateDepth, encodePicture, onStep: (s) => { if (s !== last) { last = s; console.log(id, s, `${((Date.now() - t0) / 1000).toFixed(1)}s`); } } });
await mkdir(out, { recursive: true });
await writeFile(join(out, `${id}.glb`), room.glb);
if (process.env.DEBUG) {
  const r = room.ratios[0], px = new Uint8ClampedArray(r.w * r.h * 4);
  r.data.forEach((v, i) => { px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = v * 255; if (v >= 0.9) px[i * 4 + 2] = 90; px[i * 4 + 3] = 255; });
  await writeFile(join(out, `${id}_ratio.jpg`), await encodePicture({ w: r.w, h: r.h, data: px }, 0.9));
  for (const n of ['floor', 'a', 'c']) await writeFile(join(out, `${id}_${n}.jpg`), await encodePicture(room.surfaces[n].image, 0.8));
}
console.log(id, 'done', `${((Date.now() - t0) / 1000).toFixed(1)}s`, `${(room.glb.length / 1e6).toFixed(2)} MB`, 'coverage', room.extras.coverage, 'inliers', room.ratios[0].inliers.toFixed(2), 'triangles', JSON.stringify(room.triangles), 'jpeg kB', room.textureBytes.map((b) => Math.round(b / 1000)).join('/'), 'blocked cells', room.extras.grid.cells.reduce((a, b) => a + b, 0));
