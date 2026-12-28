// Cuts four ordinary wide-angle photos out of a CC0 panorama, for the "Try with sample photos" button.
// node scripts/sample-photos.mjs <panorama.jpg> <room id from rooms.json>
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import sharp from 'sharp';
import { solvePanorama, perspectiveView } from '../src/recon/views.js';
import { wallCorners } from '../src/recon/room.js';
import { sampleColor } from '../src/recon/depth.js';
import { loadImage } from './node-env.mjs';

const [src, id] = process.argv.slice(2), out = new URL('../public/demo/photos/', import.meta.url);
const spec = JSON.parse(await readFile(new URL('rooms.json', import.meta.url)))[id];
const { dims, view } = solvePanorama({ corners: spec.corners.map(([u, top, bottom]) => ({ u, top, bottom })), cameraHeight: spec.cameraHeight });
const pano = await loadImage(src, 8192), W = 1800, H = 1350, focal = 0.41; // about 14 mm: the 0.5x lens of a phone
await mkdir(out, { recursive: true });
const r4 = (v) => Math.round(v * 1e4) / 1e4, corners = {};
const tilt = { a: [0.03, -0.05, 0.01], b: [-0.04, -0.06, -0.012], c: [0.02, -0.04, 0.008], d: [-0.02, -0.07, 0] };
for (const [i, k] of ['a', 'b', 'c', 'd'].entries()) {
  // Aim at the middle of the wall, a little off, the way people do.
  const cs = wallCorners(k, dims), mid = [0, 1, 2].map((n) => cs.reduce((s, c) => s + c[n], 0) / 4);
  const cam = perspectiveView({ pos: view.pos, yaw: Math.atan2(mid[0] - view.pos[0], -(mid[2] - view.pos[2])) + tilt[k][0], pitch: tilt[k][1], roll: tilt[k][2], focal, aspect: W / H });
  const px = Buffer.alloc(W * H * 3), uv = [0, 0, 0], c = [0, 0, 0];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const d = cam.ray((x + 0.5) / W, (y + 0.5) / H); view.project(...d.map((v, n) => view.pos[n] + v * 5), uv); sampleColor(pano, uv[0], uv[1], true, c);
    for (let n = 0; n < 3; n++) px[(y * W + x) * 3 + n] = c[n];
  }
  await sharp(px, { raw: { width: W, height: H, channels: 3 } }).withExif({ IFD2: { FocalLengthIn35mmFilm: '14' } }).jpeg({ quality: 80, mozjpeg: true }).toFile(new URL(`${k}.jpg`, out).pathname);
  corners[k] = cs.map((p) => { cam.project(...p, uv); return [r4(uv[0]), r4(uv[1])]; });
  console.log(k, JSON.stringify(corners[k]));
}
await sharp(src).resize(4096).jpeg({ quality: 74, mozjpeg: true }).toFile(new URL('360.jpg', out).pathname);
await writeFile(new URL('photos.json', out), JSON.stringify({ height: Math.round(dims.h * 100) / 100, corners, pano: spec.corners }));
console.log('dims', dims);
