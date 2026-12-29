// Rooms that are no plain rectangle: found in the photos, measured, cut into triangles, painted and walked in.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rooms, shoot, camerasOf } from './shape-room.js';
import { findShape, roomFrom, shapeRoom } from '../src/recon/shape.js';
import { edgePixels, edgeMaps } from '../src/recon/edges.js';
import { perspectiveView } from '../src/recon/views.js';
import { floorArea, floorTriangles, insideRoom, outlineOf, soundOutline, surfacesOf, toNearestWall, toWalls } from '../src/recon/room.js';
import { buildRoom } from '../src/recon/build.js';
import { fillHoles } from '../src/recon/bake.js';
import { Ground } from '../src/walk/ground.js';
import { roomLines } from '../src/studio/marker.js';

const SPOTS = { plain: [[2.1, 4.7, 3], [0.4, 2.5, 92], [2, 0.5, 178], [3.8, 2.8, 268]], L: [[1.6, 5.6, 8], [0.4, 4, 88], [1.5, 0.5, 170], [4.6, 4.2, 272]], column: [[2.4, 5, -4], [0.4, 1.9, 95], [2.3, 0.4, 182], [4, 3.2, 268]], niche: [[2.4, 5.4, 2], [0.4, 3.4, 90], [2.2, 0.5, 178], [4.2, 3.6, 271]], cut: [[2, 5, 6], [0.4, 2.8, 85], [2, 0.5, 178], [4.2, 3.2, 265]] };
const furnish = (D) => [{ lo: [0.02, 0, D.l - 1.6], hi: [0.6, 2.1, D.l - 0.7] }, { lo: [D.w * 0.4, 0, D.l * 0.5], hi: [D.w * 0.4 + 1.2, 0.75, D.l * 0.5 + 0.7] }]; // a wardrobe and a table
// Depth the way a network gives it: in a unit of its own, tilted, wavy and noisy.
function bent({ image: { w, h }, depth }, i) { let seed = 7 + i; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5, a = 0.8 + i * 0.1, b = [0.05, -0.04, 0.03, -0.06][i]; return { w, h, depth: depth.map((z, j) => { const x = (j % w) / w - 0.5, y = ((j / w) | 0) / h - 0.5; return (1 / (a / z + b * x * 0.3 + 0.02 * y)) * (1 + 0.02 * Math.sin((3 + i) * x * 3 + i) * Math.cos((5 - i) * y * 3) + 0.02 * rnd()); }) }; }

for (const [name, D] of Object.entries(rooms)) test(`the shape of a room is found from four photos: ${name}`, () => {
  const k = 1 / D.h, cams = camerasOf(D, SPOTS[name]), shots = cams.map((c) => shoot(D, furnish(D), c, 560)), views = cams.map((c) => perspectiveView({ ...c, pos: c.pos.map((v) => v * k) }));
  const r = findShape(shots.map(bent), views, { w: D.w * k, l: D.l * k, h: 1 }, shots.map((s, i) => edgeMaps(edgePixels(s.image), views[i])));
  if (name === 'plain') return assert.equal(r, null, 'a wardrobe does not become a wall');
  let same = 0, all = 0; for (let x = 0.03; x < D.w; x += 0.05) for (let z = 0.03; z < D.l; z += 0.05) { const a = insideRoom(x, z, D), b = insideRoom(x * k + r.shift[0], z * k + r.shift[1], r.room); all += a || b; same += a && b; }
  assert.ok(same / all > 0.97, `${(same / all).toFixed(3)} of the floor agrees`); r.views.forEach((v) => assert.ok(insideRoom(v.pos[0], v.pos[2], r.room)));
});

test('a wall that bulges out is found in one piece, although the photo that faces it took its scale from a flat wall', () => {
  // The photo of the window side sees little else than that side, so at first it is sure that the box is right.
  const D = { w: 4.5, l: 6.65, h: 2.7, outline: [[0, 0], [4.5, 0], [4.5, 6.2], [4.1, 6.65], [0.8, 6.65], [0, 6.2]] }, k = 1 / D.h, cams = camerasOf(D, [[2.6, 5.7, 2], [0.3, 2.8, 92], [2.3, 0.4, 179], [4.2, 2.9, 269]]); cams[2].focal = 0.75; const shots = cams.map((c) => shoot(D, furnish({ ...D, l: 5.9 }), c, 560));
  const views = cams.map((c, i) => perspectiveView({ ...c, yaw: c.yaw + [0.008, -0.01, 0.008, 0.01][i], pos: c.pos.map((v, j) => v * k + [0.012, 0, -0.012][j] * (i % 2 ? 1 : -1)) })), r = findShape(shots.map(bent), views, { w: D.w * k, l: 6.2 * k, h: 1 }, shots.map((s, i) => edgeMaps(edgePixels(s.image), views[i])));
  assert.deepEqual(r?.changes.map((c) => c.side), ['c'], 'one bay and nothing else'); assert.ok(Math.abs(r.room.l * D.h - D.l) < 0.15, `${(r.room.l * D.h).toFixed(2)} m long`);
});

test('the floor is measured and cut into triangles that cover it exactly', () => {
  for (const D of Object.values(rooms)) {
    const p = outlineOf(D), t = floorTriangles(p), area = t.reduce((s, [a, b, c]) => s + ((p[b][0] - p[a][0]) * (p[c][1] - p[a][1]) - (p[b][1] - p[a][1]) * (p[c][0] - p[a][0])) / 2, 0);
    assert.equal(t.length, p.length - 2); assert.ok(Math.abs(area - floorArea(D)) < 1e-9);
  }
  assert.equal(floorArea(rooms.L), 5 * 6 - 1.8 * 2.1); assert.equal(floorArea(rooms.plain), 4.2 * 5.2);
});

test('distances stop at the wall you really see', () => {
  const near = (a, b) => Object.keys(b).forEach((k) => assert.ok(Math.abs(a[k] - b[k]) < 1e-9, `${k}: ${a[k]} instead of ${b[k]}`));
  near(toWalls(4, 4, rooms.L), { a: 1.9, b: 1, c: 2, d: 4 }); near(toWalls(1, 1, rooms.L), { a: 1, b: 2.2, c: 5, d: 1 }); assert.ok(Math.abs(toNearestWall(3.4, 2.4, rooms.L) - 0.3) < 1e-9);
});

test('only real floors are accepted', () => {
  for (const D of Object.values(rooms)) assert.ok(soundOutline(outlineOf(D)));
  const box = [[0, 0], [4, 0], [4, 5], [0, 5]];
  for (const [why, p] of Object.entries({ crossing: [[0, 0], [4, 5], [4, 0], [0, 5]], backwards: [...box].reverse(), 'a wall of nothing': [[0, 0], [0.02, 0], [4, 0], [4, 5], [0, 5]], 'a spike': [[0, 0], [4, 0], [4, 5], [4, 7], [4, 5.5], [0, 5]], 'touching itself': [[0, 0], [4, 0], [4, 5], [2, 0], [0, 5]], 'three corners': box.slice(1), text: [['0', 0], ...box.slice(1)], nothing: null, endless: [[0, 0], [Infinity, 0], [4, 5], [0, 5]] })) assert.equal(soundOutline(p), false, why);
});

test('a room can start anywhere and with any corner', () => {
  const r = roomFrom([[2, 4], [2, 6], [-1, 6], [-1, 1], [0, 1], [2, 1]], 2.7); // one corner is none
  assert.deepEqual([r.w, r.l, r.outline, r.shift], [3, 5, undefined, [1, -1]]); assert.equal(roomFrom([[0, 0], [1, 0], [1, 1]], 2.7), null);
  const s = shapeRoom({ w: 4, l: 5, h: 2.7 }, [{ side: 'a', from: 1, to: 2, depth: 0.5 }, { side: 'c', from: 1, to: 3, depth: -1, in0: 0.5, in1: 0.5 }]); assert.equal(s.l, 6); assert.equal(s.outline.length, 12); assert.ok(soundOutline(s.outline)); assert.ok(Math.abs(floorArea(s) - (20 - 0.5 + 1.5)) < 1e-9);
});

test('an L-shaped room is built, painted, and walked around its corner', async () => {
  const D = rooms.L, cams = camerasOf(D, SPOTS.L), shots = cams.map((c) => { const s = shoot(D, furnish(D), c, 480); return { view: perspectiveView(c), image: s.image, seen: { w: s.image.w, h: s.image.h, depth: s.depth } }; });
  const r = await buildRoom({ shots, dims: D, estimateDepth: null, encodePicture: async () => new Uint8Array(4) });
  assert.deepEqual(surfacesOf(D), ['floor', 'ceiling', 'wall0', 'wall1', 'wall2', 'wall3', 'wall4', 'wall5']); assert.deepEqual(r.extras.dims, D); assert.ok(r.extras.coverage > 0.6 && r.extras.coverage < 1, `coverage ${r.extras.coverage}`);
  // Every wall has its own colour. Whatever a camera cannot see because a corner is in the way must not be painted with the wall in front of it.
  const COLOURS = [[205, 190, 170], [180, 195, 205], [200, 205, 185], [190, 180, 200], [210, 200, 190], [175, 185, 175]];
  COLOURS.forEach((want, i) => { const { image } = r.surfaces[`wall${i}`]; let off = 0, n = 0; for (let y = 0.1; y < 0.5; y += 0.1) for (let x = 0.1; x < 0.95; x += 0.1) { const j = (Math.floor(y * image.h) * image.w + Math.floor(x * image.w)) * 4, got = [0, 1, 2].map((k) => image.data[j + k]), m = got.map((v, k) => v / want[k]); off += Math.max(...m) / Math.min(...m) - 1; n++; } assert.ok(off / n < 0.06, `wall${i} is off by ${(off / n).toFixed(3)}`); });
  const g = new Ground(D, r.extras.grid); assert.equal(g.free(4.2, 1), false, 'outside'); assert.equal(g.free(1, 1), true); let at = [1, 1]; const way = g.path(1, 1, 4.4, 4);
  assert.ok(way.length && Math.hypot(way.at(-1)[0] - 4.4, way.at(-1)[1] - 4) < 0.6, 'there is a way around the corner'); for (const q of way) { assert.ok(g.clear(...at, ...q)); at = q; }
});

test('a wall seen only along one edge is filled from there, whatever its size', () => {
  for (const [w, h] of [[75, 405], [80, 400], [37, 61], [8, 8]]) for (const side of ['left', 'right', 'top', 'bottom']) {
    const c = new Float32Array(w * h * 3), a = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if ({ left: x < 2, right: x > w - 3, top: y < 2, bottom: y > h - 3 }[side]) { a[y * w + x] = 1; c.fill(190, (y * w + x) * 3, (y * w + x) * 3 + 3); }
    const { data } = fillHoles(c, a, w, h, 2); let low = 255; for (let i = 0; i < data.length; i += 4) low = Math.min(low, data[i]); assert.ok(low > 185, `${w} × ${h}, seen on the ${side}: ${low}`);
  }
});

test('the far sides of a column are not black: nobody photographed them, so they look like the walls beside them', async () => {
  // One photo from straight in front of the column: its two sides point away from the camera.
  const D = { w: 4.4, l: 5.4, h: 2.7, outline: [[0, 0], [1.8, 0], [1.8, 0.5], [2.8, 0.5], [2.8, 0], [4.4, 0], [4.4, 5.4], [0, 5.4]] }, cams = [2.3, 2.3, 2.3, 2.3].map((x, i) => ({ pos: [x, 1.5, [4.6, 2.6, 1.4, 2.8][i]], yaw: (i * Math.PI) / 2, pitch: 0, roll: 0, focal: 0.41, aspect: 4 / 3 }));
  const r = await buildRoom({ shots: cams.map((c) => { const s = shoot(D, [], c, 400); return { view: perspectiveView(c), image: s.image, seen: { w: s.image.w, h: s.image.h, depth: s.depth } }; }), dims: D, estimateDepth: null, encodePicture: async () => new Uint8Array(4) });
  for (const n of ['wall1', 'wall3']) { const { image } = r.surfaces[n]; assert.equal(r.surfaces[n].coverage, 0, `${n} is in no photo`); let low = 255; for (let i = 0; i < image.data.length; i += 4) low = Math.min(low, image.data[i]); assert.ok(low > 100, `${n}: ${low}`); }
});

test('the lines over a photo leave out what the corner of the room hides', () => {
  const v = perspectiveView({ pos: [1.6, 1.45, 5.6], yaw: 0, pitch: 0, roll: 0, focal: 0.41, aspect: 4 / 3 }), out = [0, 0, 0], lines = roomLines(v, rooms.L), near = (x, y, z) => { v.project(x, y, z, out); return lines.some((l) => l.some(([a, b]) => Math.hypot(a - out[0], b - out[1]) < 0.02)); };
  assert.ok(near(3.2, 1.35, 0), 'the corner at the far end is drawn'); assert.ok(near(3.2, 1.35, 2.1), 'so is the one that stands out');
  const w = perspectiveView({ pos: [4.6, 1.45, 4.2], yaw: 0, pitch: 0, roll: 0, focal: 0.41, aspect: 4 / 3 }); w.project(3.2, 1.35, 0, out); assert.ok(!roomLines(w, rooms.L).some((l) => l.some(([a, b]) => Math.hypot(a - out[0], b - out[1]) < 0.02)), 'behind the corner nothing is drawn');
});
