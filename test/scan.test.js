// The corners of a room are found without anybody marking them, even though the network is wrong about the lens.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dims, table, trace, shoot, cams } from './made-up-room.js';
import { perspectiveView, basis } from '../src/recon/views.js';
import { wallCorners } from '../src/recon/room.js';
import { dot } from '../src/recon/solve.js';
import { edgePixels, straighten } from '../src/recon/edges.js';
import { photoRatio } from '../src/recon/depth.js';
import { occupancy } from '../src/recon/relief.js';
import { scanRoom, netSize, placed } from '../src/recon/scan.js';
import { fitRoom } from '../src/recon/align.js';
import { drawFrame } from '../src/studio/marker.js';

const WALLS = ['a', 'b', 'c', 'd'], list = WALLS.map((k) => cams[k]), photos = list.map((c) => ({ image: smooth(shoot(c, 1400).image), focal: c.focal }));
// A real camera has no jagged edges: every pixel is the average of a small area.
function smooth({ w, h, data }) { const W = w >> 1, H = h >> 1, out = new Uint8ClampedArray(W * H * 4); for (let i = 0; i < W * H; i++) for (let k = 0; k < 4; k++) { const a = (((i / W) | 0) * 2 * w + (i % W) * 2) * 4 + k; out[i * 4 + k] = (data[a] + data[a + 4] + data[a + w * 4] + data[a + w * 4 + 4]) / 4; } return { w: W, h: H, data: out }; }
const depthOf = (cam, w, h) => { const v = perspectiveView(cam), f = basis(cam.yaw, cam.pitch, cam.roll).f, d = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const r = v.ray((x + 0.5) / w, (y + 0.5) / h); d[y * w + x] = trace(cam.pos, r).t * dot(r, f); } return d; };
// What the network would say: right shapes in a unit of its own, but with a lens 25% too long.
const LENS = 1.25, UNIT = 0.4;
const net = (order) => async (images, { w, h }, boxes) => {
  const cs = images.map((im) => list[photos.findIndex((p) => p.image === im)] ?? list[order[0]]), k = [], e = [], first = basis(cs[0].yaw, cs[0].pitch, cs[0].roll), axes = [first.r, first.u.map((v) => -v), first.f];
  for (const [i, c] of cs.entries()) {
    const b = boxes[i]; k.push(c.focal * LENS * b.w, 0, b.x + b.w / 2, 0, c.focal * LENS * b.w, b.y + b.h / 2, 0, 0, 1);
    const { f, r, u } = basis(c.yaw, c.pitch, c.roll), d = c.pos.map((v, i) => (v - cs[0].pos[i]) * UNIT * LENS), at = axes.map((a) => dot(a, d));
    for (const row of [r, u.map((v) => -v), f]) { const m = axes.map((a) => dot(a, row)); e.push(...m, -dot(m, at)); }
  }
  // Portrait and landscape photos share a frame; what lies beside a photo means nothing.
  return { depth: cs.map((c, i) => { const b = boxes[i], d = depthOf(c, b.w, b.h), all = new Float32Array(w * h).fill(1); for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) all[(y + b.y) * w + x + b.x] = d[y * b.w + x] * UNIT * LENS; return all; }), k, e };
};
const truth = (i) => { const out = [0, 0, 0]; return wallCorners(WALLS[i], dims).map((p) => { perspectiveView(list[i]).project(...p, out); return [out[0], out[1]]; }); };

test('straight lines alone give the direction of the camera', () => {
  for (const [i, c] of list.entries()) {
    const r = straighten(edgePixels(photos[i].image), { yaw: (i * Math.PI) / 2 }, c.focal), off = [r.yaw - (i === 3 ? c.yaw + 2 * Math.PI : c.yaw), r.pitch - c.pitch, r.roll].map((v) => Math.abs(v) * 57.3);
    assert.ok(Math.max(...off) < 0.8, `wall ${WALLS[i]}: ${off.map((v) => v.toFixed(2))} degrees`);
  }
});

test('all sixteen corners and the size of the room are found, in whatever order the photos come', async () => {
  for (const order of [[0, 1, 2, 3], [0, 2, 3, 1]]) {
    const r = await scanRoom(order.map((i) => photos[i]), net(order), { together: 1600, alone: 700 });
    assert.deepEqual(r.photos.map((p) => p.look), order);
    assert.ok(Math.abs(r.dims.w / (dims.w / dims.h) - 1) < 0.03 && Math.abs(r.dims.l / (dims.l / dims.h) - 1) < 0.03, `size ${r.dims.w} ${r.dims.l}`);
    r.photos.forEach((p, n) => truth(order[n]).forEach(([x, y], k) => assert.ok(Math.hypot(p.corners[k][0] - x, p.corners[k][1] - y) < 0.025, `wall ${WALLS[order[n]]}, corner ${k}: ${p.corners[k]} instead of ${x},${y}`)));
  }
});

test('one wrong corner does not throw a camera across the room', () => {
  const k = 1 / dims.h, shots = list.map((c, i) => { const w = 420, h = 315, edges = edgePixels(photos[i].image); return { w, h, depth: depthOf(c, w, h), focal: c.focal, edges, facing: straighten(edges, { yaw: (i * Math.PI) / 2 }, c.focal) }; });
  // The edge of the table is taken for the edge of the floor, and a shelf for the ceiling.
  const corners = [0, 1, 2, 3].map(truth), bad = corners[0].map(([x, y], i) => [x, i < 2 ? y + 0.12 : y - 0.2]), found = { looks: [0, 1, 2, 3], corners: [bad, ...corners.slice(1)], poses: list.map((c) => ({ ...c, pos: c.pos.map((v, i) => v * k + [0.05, 0.02, -0.06][i]) })), size: { w: dims.w * k * 1.04, l: dims.l * k * 0.97, h: 1 } };
  const lost = fitRoom(shots, found), right = fitRoom(shots, found, { trust: true }), off = (r) => Math.max(...r.views.map((v, i) => Math.hypot(...v.pos.map((x, j) => x * dims.h - list[i].pos[j]))));
  assert.ok(off(right) < 0.15, `${off(right).toFixed(2)} m off`); assert.ok(!lost || lost.score <= right.score || off(lost) < 0.15); assert.equal(fitRoom(shots, { ...found, corners }, { trust: true }), null, 'where both agree one fit is enough');
});

test('more photos: the four walls are measured by the photos that show them best, the others find their place', async () => {
  // Two more: one along the room from a corner, one portrait photo of wall B.
  const extra = [{ ...cams.a, pos: [3.4, 1.5, 4.3], yaw: -0.35 }, { ...cams.b, pos: [0.6, 1.4, 2.9], yaw: Math.PI / 2 + 0.12, focal: 0.75, aspect: 3 / 4 }], six = extra.map((c) => ({ image: smooth(shoot(c, 1000).image), focal: c.focal, memo: {} })), at = list.length;
  list.push(...extra); photos.push(...six);
  try {
    let looks = 0; const run = net([0]), counted = (...q) => { looks++; return run(...q); }, order = [4, 0, 1, 2, 3, 5].map((i) => photos[i]), r = await scanRoom(order, counted, { together: 2400, alone: 700 });
    assert.deepEqual(r.photos.map((p) => p.look), [0, 0, 1, 2, 3, 1]); assert.equal(r.photos.filter((p) => p.main).length, 4); assert.ok(r.photos.every((p) => p.view), 'all six have their place');
    assert.ok(Math.abs(r.box.w / (dims.w / dims.h) - 1) < 0.03 && Math.abs(r.box.l / (dims.l / dims.h) - 1) < 0.03, `size ${r.box.w} ${r.box.l}`);
    [4, 0, 1, 2, 3, 5].forEach((i, n) => { const p = r.photos[n].view.pos, miss = Math.hypot(...list[i].pos.map((v, k) => v - (p[k] - (k === 0 ? r.shift[0] : k === 2 ? r.shift[1] : 0)) * dims.h)); assert.ok(miss < 0.2, `photo ${i} is ${miss.toFixed(2)} m off`); });
    const before = looks; await scanRoom(order, counted, { together: 2400, alone: 700 }); assert.ok(looks - before < before, 'what is known about a photo alone is not asked again');
  } finally { list.length = photos.length = at; }
});

test('a table is told apart from the floor, and what the network bent is bent back', () => {
  const c = cams.a, w = 420, h = 315, depth = depthOf(c, w, h); for (let i = 0; i < depth.length; i++) depth[i] = 1 / (0.8 / depth[i] + 0.06 * ((i % w) / w - 0.5) + 0.03); // tilted
  const view = perspectiveView(c), r = photoRatio(view, { w, h, depth }, dims); let right = 0, off = 0, n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const ray = view.ray((x + 0.5) / w, (y + 0.5) / h), t = trace(c.pos, ray), isTable = t.color[0] === 40 && t.color[2] === 60, i = y * w + x; right += !!r.mask[i] === isTable; if (isTable && r.mask[i]) { n++; const p = t.t; off += Math.abs(r.data[i] * boxFar(c.pos, ray) / p - 1); }
  }
  assert.ok(right / (w * h) > 0.985, `right ${right / (w * h)}`); assert.ok(off / n < 0.06, `distance off by ${off / n}`);
});
const boxFar = (o, d) => Math.min(...[dims.w, dims.h, dims.l].map((s, k) => (d[k] > 0 ? (s - o[k]) / d[k] : -o[k] / d[k])));

test('nothing in the way where a photo looks through, and every photo spot can be reached', () => {
  const quad = (x0, z0, x1, z1, y) => { const p = [], t = []; for (let z = z0; z < z1; z += 0.05) for (let x = x0; x < x1; x += 0.05) { const i = p.length / 3; p.push(x, y, z, x + 0.05, y, z, x, y, z + 0.05); t.push(i, i + 1, i + 2); } return { positions: p, indices: t }; };
  const shots = WALLS.map((k) => { const v = perspectiveView(cams[k]), w = 200, h = 150; return { view: v, ratio: photoRatio(v, { w, h, depth: depthOf(cams[k], w, h) }, dims) }; });
  const g = occupancy([quad(1.5, 2, 2.5, 3, 0.75), quad(2.8, 3.4, 3.4, 4, 1)], dims, shots), at = (x, z) => g.cells[Math.floor(z / g.cell) * g.nx + Math.floor(x / g.cell)];
  assert.equal(at(2, 2.5), 1, 'the table blocks'); assert.equal(at(3.1, 3.7), 0, 'a ghost only one photo believes in does not');
  for (const k of WALLS) assert.equal(at(cams[k].pos[0], cams[k].pos[2]), 0);
});

test('portrait and landscape photos share one frame', () => {
  const a = { w: 400, h: 300 }, b = { w: 300, h: 400 }, f = netSize([a, b], 1200);
  assert.ok(f.w % 14 === 0 && f.h % 14 === 0 && Math.abs(f.w - f.h) <= 14); for (const p of [a, b]) { const r = placed(p, f); assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= f.w && r.y + r.h <= f.h && Math.abs(r.w / r.h - p.w / p.h) < 0.02); }
});

test('the lines on the photo start in the points, wherever the owner drags them, and follow the edges of the room', () => {
  const c = cams.a, right = truth(0), out = [0, 0, 0], view = perspectiveView(c), px = ([x, y]) => [x, y / c.aspect];
  // Where the edges running towards the camera are one metre in front of the wall.
  const nearer = [[0, dims.h, 1], [dims.w, dims.h, 1], [dims.w, 0, 1], [0, 0, 1]].map((p) => { view.project(...p, out); return px([out[0], out[1]]); });
  for (const moved of [0, 0.08]) {
    const corners = right.map(([x, y], i) => (i === 3 ? [x + moved, y - moved] : [x, y])), lines = []; let at;
    const pen = { save() {}, restore() {}, beginPath() {}, closePath() {}, stroke() {}, moveTo: (...p) => { at = p; }, lineTo: (...p) => { lines.push([at, p]); at = p; } };
    drawFrame(pen, corners, { ...c, turned: c.yaw }, px);
    corners.forEach((q, i) => {
      const [x, y] = px(q), from = lines.filter(([a]) => Math.hypot(a[0] - x, a[1] - y) < 1e-9); assert.ok(from.length, `no line starts in point ${i}`);
      if (moved && i === 3) return;
      const n = nearer[i], miss = Math.min(...from.map(([a, b]) => { const d = [b[0] - a[0], b[1] - a[1]]; return Math.abs(d[0] * (n[1] - a[1]) - d[1] * (n[0] - a[0])) / Math.hypot(...d); })); assert.ok(miss < 1e-6, `line ${i} misses the edge of the room by ${miss}`);
    });
  }
});
