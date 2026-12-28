// A made-up room with known colours and one table, "photographed" by ray tracing from four spots.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRoom } from '../src/recon/build.js';
import { solvePhoto, perspectiveView } from '../src/recon/views.js';
import { wallCorners, rayToBox, surface, SURFACES } from '../src/recon/room.js';
import { dot } from '../src/recon/solve.js';

const dims = { w: 4, l: 5, h: 2.6 };
const table = { lo: [1.5, 0, 2], hi: [2.5, 0.75, 3] };
const base = { a: [200, 90, 80], b: [80, 180, 90], c: [90, 110, 210], d: [210, 200, 90], floor: [150, 120, 90], ceiling: [230, 230, 235] };

function roomColor(p) {
  const e = 1e-3;
  const name = p[1] < e ? 'floor' : p[1] > dims.h - e ? 'ceiling' : p[2] < e ? 'a' : p[0] > dims.w - e ? 'b' : p[2] > dims.l - e ? 'c' : 'd';
  const check = (Math.floor(p[0] * 2 + 1e-6) + Math.floor(p[1] * 2 + 1e-6) + Math.floor(p[2] * 2 + 1e-6)) & 1;
  return base[name].map((v) => v * (check ? 1 : 0.85));
}
function trace(o, d) {
  let t = rayToBox(o, d, dims), hit = null, near = -Infinity, far = Infinity;
  for (let k = 0; k < 3; k++) {
    const a = (table.lo[k] - o[k]) / d[k], b = (table.hi[k] - o[k]) / d[k];
    near = Math.max(near, Math.min(a, b)); far = Math.min(far, Math.max(a, b));
  }
  if (near > 0 && near < far && near < t) { t = near; hit = [40, 40, 60]; }
  return { t, color: hit ?? roomColor(o.map((v, k) => v + d[k] * t)) };
}
function shoot(cam, w = 480) {
  const h = Math.round(w / cam.aspect), view = perspectiveView(cam);
  const data = new Uint8ClampedArray(w * h * 4), disparity = new Float32Array(w * h);
  const fwd = [Math.sin(cam.yaw) * Math.cos(cam.pitch), Math.sin(cam.pitch), -Math.cos(cam.yaw) * Math.cos(cam.pitch)];
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    const ray = view.ray((x + 0.5) / w, (y + 0.5) / h), { t, color } = trace(cam.pos, ray);
    data.set([...color.map((v) => v * cam.exposure), 255], i * 4);
    disparity[i] = 3.7 / (t * dot(ray, fwd)) + 0.4; // relative depth, the way the network gives it
  }
  return { view, image: { w, h, data, disparity } };
}
const common = { focal: 0.55, aspect: 4 / 3, roll: 0 };
const cams = {
  a: { ...common, pos: [2.2, 1.5, 4.6], yaw: 0.05, pitch: -0.1, exposure: 1 },
  b: { ...common, pos: [0.35, 1.5, 2.4], yaw: Math.PI / 2, pitch: -0.1, exposure: 0.85 },
  c: { ...common, pos: [1.8, 1.5, 0.4], yaw: Math.PI, pitch: -0.1, exposure: 1.1 },
  d: { ...common, pos: [3.65, 1.5, 2.6], yaw: -Math.PI / 2, pitch: -0.1, exposure: 0.95 },
};

const shots = Object.entries(cams).map(([wall, cam]) => {
  const { view, image } = shoot(cam), out = [0, 0, 0];
  const corners = wallCorners(wall, dims).map((p) => { view.project(...p, out); return [out[0], out[1]]; });
  const solved = solvePhoto({ wall, corners, dims, aspect: cam.aspect, focal: cam.focal });
  return { view: solved.view, image };
});
const room = await buildRoom({ shots, dims, estimateDepth: async (im) => ({ w: im.w, h: im.h, data: im.disparity }), encodeJpeg: async () => new Uint8Array(4) });

test('four photos cover the room', () => {
  assert.ok(room.extras.coverage > 0.85, `coverage ${room.extras.coverage}`);
  for (const w of ['a', 'b', 'c', 'd']) assert.ok(room.extras.surfaces[w] > 0.85, `${w} ${room.extras.surfaces[w]}`);
});

test('every surface gets its own picture, in the right place and the right way round', () => {
  for (const name of ['a', 'b', 'c', 'd', 'floor']) {
    const { image } = room.surfaces[name], f = surface(name, dims);
    let good = 0, all = 0;
    for (let s = 0.06; s < 1; s += 0.11) for (let t = 0.06; t < 1; t += 0.11) {
      const p = [0, 1, 2].map((k) => f.o[k] + f.s[k] * s + f.t[k] * t);
      if (name === 'floor' && p[0] > 1.2 && p[0] < 2.8 && p[2] > 1.7 && p[2] < 3.3) continue; // under the table
      if (p.some((v, k) => !f.n[k] && Math.abs(v * 2 - Math.round(v * 2)) < 0.12)) continue; // on a tile edge
      const i = (Math.floor(t * image.h) * image.w + Math.floor(s * image.w)) * 4, want = roomColor(p);
      const got = [image.data[i], image.data[i + 1], image.data[i + 2]], g = want.map((v, k) => got[k] / v);
      all++;
      if (Math.max(...g) / Math.min(...g) < 1.12 && Math.abs(g[1] - 1) < 0.25) good++;
    }
    assert.ok(all > 20 && good / all > 0.9, `${name}: ${good}/${all}`);
  }
});

test('the table stands where it really is and blocks the way', () => {
  const { grid } = room.extras;
  let inside = 0, outside = 0;
  grid.cells.forEach((v, i) => {
    if (!v) return;
    const x = ((i % grid.nx) + 0.5) * grid.cell, z = (Math.floor(i / grid.nx) + 0.5) * grid.cell;
    if (x > 1.3 && x < 2.7 && z > 1.8 && z < 3.2) inside++; else outside++;
  });
  assert.ok(inside > 60, `inside ${inside}`);
  assert.ok(outside < inside * 0.12, `outside ${outside} of ${inside}`);
});

test('the room file is valid glTF and small', () => {
  const dv = new DataView(room.glb.buffer);
  assert.equal(dv.getUint32(0, true), 0x46546c67);
  assert.equal(dv.getUint32(8, true), room.glb.length);
  const json = JSON.parse(new TextDecoder().decode(room.glb.subarray(20, 20 + dv.getUint32(12, true))));
  assert.deepEqual(json.nodes.slice(0, 6).map((n) => n.name), SURFACES);
  assert.deepEqual(json.extras.dims, dims);
  assert.ok(json.nodes.length > 6);
});

test('without a depth model the room is still built, just without furniture', async () => {
  const plain = await buildRoom({ shots, dims, estimateDepth: null, encodeJpeg: async () => new Uint8Array(4) });
  assert.equal(plain.extras.grid.cells.includes(1), false);
  assert.ok(plain.extras.coverage > 0.9);
});
