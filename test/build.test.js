import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRoom } from '../src/recon/build.js';
import { writeGlb, surfaceMesh } from '../src/recon/glb.js';
import { solvePhoto, perspectiveView } from '../src/recon/views.js';
import { wallCorners, rayToRoom, surface, SURFACES } from '../src/recon/room.js';
import { dims, table, base, roomColor, trace, shoot, cams } from './made-up-room.js';


const shots = Object.entries(cams).map(([wall, cam]) => {
  const { view, image } = shoot(cam), out = [0, 0, 0];
  const corners = wallCorners(wall, dims).map((p) => { view.project(...p, out); return [out[0], out[1]]; });
  const solved = solvePhoto({ wall, corners, dims, aspect: cam.aspect, focal: cam.focal });
  return { view: solved.view, image };
});
const room = await buildRoom({ shots, dims, estimateDepth: async (im) => ({ w: im.w, h: im.h, data: im.disparity }), encodePicture: async () => new Uint8Array(4) });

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
  const plain = await buildRoom({ shots, dims, estimateDepth: null, encodePicture: async () => new Uint8Array(4) });
  assert.equal(plain.extras.grid.cells.includes(1), false);
  assert.ok(plain.extras.coverage > 0.9);
});

test('every photo is in the file whole, also that of a bare wall, or the viewer would paint its walls black', async () => {
  const names = (r) => JSON.parse(new TextDecoder().decode(r.glb.subarray(20, 20 + new DataView(r.glb.buffer).getUint32(12, true)))).nodes.map((n) => n.name).filter((n) => n.startsWith('furniture'));
  // Depth as the network gives it with the photos; the last photo is told that it sees nothing but walls.
  const all = Object.values(cams).map((cam, i) => { const { view, image } = shoot(cam, 240), depth = Float32Array.from(image.disparity, (d) => 3.7 / (d - 0.4)); if (i === 3) for (let y = 0, k = 0; y < image.h; y++) for (let x = 0; x < image.w; x++, k++) { const r = view.ray((x + 0.5) / image.w, (y + 0.5) / image.h), f = view.ray(0.5, 0.5), n = Math.hypot(...f) * Math.hypot(...r); depth[k] = rayToRoom(cam.pos, r, dims) * ((r[0] * f[0] + r[1] * f[1] + r[2] * f[2]) / n); } return { view, image, seen: { w: image.w, h: image.h, depth } }; });
  const go = (shots) => buildRoom({ shots, dims, estimateDepth: null, encodePicture: async () => new Uint8Array(4) });
  const full = await go(all), plain = await go(all.map((s) => ({ ...s, seen: undefined })));
  assert.deepEqual(names(full), ['furniture_0', 'furniture_1', 'furniture_2', 'furniture_3']); assert.equal(full.extras.layered, true); assert.equal(full.triangles[3][1], 1);
  assert.equal(plain.extras.layered, false);
});

test('pictures may be WebP or JPEG, and the file says which', () => {
  const read = (glb) => JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + new DataView(glb.buffer).getUint32(12, true)))), mesh = (picture) => ({ name: 'floor', ...surfaceMesh('floor', dims), picture });
  const jpeg = read(writeGlb({ meshes: [mesh(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))], extras: {}, dims })), webp = read(writeGlb({ meshes: [mesh(new TextEncoder().encode('RIFF0000WEBP'))], extras: {}, dims }));
  assert.equal(jpeg.images[0].mimeType, 'image/jpeg'); assert.equal(jpeg.textures[0].source, 0); assert.ok(!jpeg.extensionsRequired.includes('EXT_texture_webp'));
  assert.equal(webp.images[0].mimeType, 'image/webp'); assert.deepEqual(webp.textures[0].extensions, { EXT_texture_webp: { source: 0 } }); assert.ok(webp.extensionsUsed.includes('EXT_texture_webp') && webp.extensionsRequired.includes('EXT_texture_webp'));
});
