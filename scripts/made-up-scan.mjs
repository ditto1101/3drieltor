// A scan as the iPhone app stores it, of a made-up room: node scripts/made-up-scan.mjs <folder> [plain|L|column|niche|cut]
// For trying the scanner without a phone: test/browser/lidar.py, and the app in the simulator (-recorded <folder>).
import { mkdir, writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { rooms } from '../test/shape-room.js';
import { phoneScan, walk } from '../test/phone-scan.js';

const [folder, name = 'L'] = process.argv.slice(2), dims = rooms[name];
const things = [{ lo: [1.6, 0, 2.6], hi: [2.8, 0.75, 3.4], kind: 'table' }, { lo: [0.02, 0, 4.6], hi: [0.5, 2, 5.3], kind: 'storage' }];
const raw = phoneScan(dims, things, walk({ ...dims, middle: name === 'L' ? [2.4, 4] : null }, 28, 0.5), { w: 1280, h: 960, drift: 0.03, openings: [{ kind: 'door', wall: 3, at: 0.7, y: 0, w: 0.9, h: 2.1 }, { kind: 'window', wall: 2, at: 0.5, y: 0.9, w: 1.4, h: 1.3 }] });
await mkdir(folder, { recursive: true });
const shots = await Promise.all(raw.shots.map(async ({ m, k, w, h, sharp: detail, image, depth }, i) => {
  await sharp(image.data, { raw: { width: w, height: h, channels: 4 } }).removeAlpha().jpeg({ quality: 86 }).toFile(`${folder}/${i}.jpg`); await writeFile(`${folder}/${i}.depth`, Buffer.from(depth.mm.buffer));
  return { m, k, w, h, sharp: detail, dw: depth.w, dh: depth.h, exposure: 0.01 };
}));
const plate = (q) => ({ ...q, w: q.w ?? 0, h: q.h ?? 0, m: q.m ?? new Array(16).fill(0) }), { walls, floors, doors, windows, openings, objects } = raw;
await writeFile(`${folder}/scan.json`, JSON.stringify({ version: 1, device: 'made up', walls, floors: floors.map(plate), doors, windows, openings, objects, shots }));
console.log(`${shots.length} views of room ${name} in ${folder}`);
