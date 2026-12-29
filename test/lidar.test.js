// A made-up room is measured by a made-up phone. What comes out has to be the same room.
import test from 'node:test';
import assert from 'node:assert/strict';
import { measured, tidy, cameraOf, depthOf, settled, chosen, openingsOf, thingsOf, roomOfPhone } from '../src/scan/lidar.js';
import { buildRoom } from '../src/recon/build.js';
import { outlineOf, floorArea } from '../src/recon/room.js';
import { rooms, trace } from './shape-room.js';
import { phoneScan, walk } from './phone-scan.js';

const TABLE = [{ lo: [1.6, 0, 2.6], hi: [2.8, 0.75, 3.4], kind: 'table' }], bare = { pictures: false };
// The room may come back a quarter turn round: compare what does not depend on it.
const sides = (d) => outlineOf(d).map(([x, z], i, p) => { const [a, b] = p[(i + 1) % p.length]; return Math.hypot(a - x, b - z); });
const same = (a, b, by) => { const p = sides(a), q = sides(b); assert.equal(p.length, q.length, `${p.length} walls instead of ${q.length}`); assert.ok(q.some((_, k) => p.every((v, i) => Math.abs(v - q[(i + k) % q.length]) < by)), `walls ${p.map((v) => v.toFixed(2))} instead of ${q.map((v) => v.toFixed(2))}`); };

test('every shape of room comes out as it was, wherever the phone thinks it is', () => {
  for (const [name, dims] of Object.entries(rooms)) for (const spin of [0, 0.7, -2.6]) for (const floors of [true, false]) {
    const raw = phoneScan(dims, TABLE, walk(dims, 1), { ...bare, floors, world: { spin, move: [1.3, -2.1], floor: -1.42 } }), r = measured(raw);
    assert.ok(r, `${name} was lost`); same(r.dims, dims, floors ? 0.05 : 0.02); assert.ok(Math.abs(r.dims.h - dims.h) < 0.02); assert.ok(Math.abs(floorArea(r.dims) - floorArea(dims)) < 0.3, name);
  }
});

test('too few walls, or no room at all, is no room', () => {
  const raw = phoneScan(rooms.plain, [], walk(rooms.plain, 1), bare); assert.equal(measured({ ...raw, floors: [], walls: raw.walls.slice(0, 2) }), null); assert.equal(measured({}), null);
  assert.equal(measured({ ...raw, walls: raw.walls.map((w) => ({ ...w, h: 0.9 })) }), null, 'a ceiling at 90 cm');
});

test('a floor measured a little crooked becomes square, a slanting wall stays slanting', () => {
  const p = tidy([[0, 0], [4.02, 0.05], [3.98, 5.03], [2, 5.01], [-0.04, 4.98]]).points; assert.equal(p.length, 4);
  for (let i = 0; i < 4; i++) { const a = p[i], b = p[(i + 1) % 4], c = p[(i + 2) % 4]; assert.ok(Math.abs((b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])) < 1e-6, 'square'); }
  assert.equal(tidy(rooms.cut.outline).points.length, 5);
});

test('a photo knows where it was taken, however the phone was held', () => {
  for (const turn of [0, 1, 2, 3]) {
    const dims = rooms.L, path = [{ pos: [2, 1.5, 4.5], yaw: 0.2, pitch: -0.1, roll: 0.05 }], raw = phoneScan(dims, TABLE, path, { ...bare, turn }), r = measured(raw), [s] = raw.shots, q = cameraOf(s, r);
    assert.equal(q.turn, turn); assert.ok(turn % 2 ? q.view.aspect < 1 : q.view.aspect > 1); assert.ok(Math.abs(q.view.roll - 0.05) < 0.03 && Math.abs(q.view.pitch + 0.1) < 0.03); assert.ok(Math.abs(q.view.pos[1] - 1.5) < 0.03);
    // A spot of the picture, followed through the turn and the cut, meets the ray of the camera.
    const [X, Y] = [200, 130], [fx, fy, cx, cy] = s.k, m = s.m, a = (X - cx) / fx, b = -(Y - cy) / fy, d = [0, 1, 2].map((i) => m[i] * a + m[i + 4] * b - m[i + 8]), c = Math.cos(r.spin), z = Math.sin(r.spin), room = [d[0] * c - d[2] * z, d[1], d[0] * z + d[2] * c].map((v, i) => q.view.pos[i] + v * 2);
    const [u, v] = [[X / s.w, Y / s.h], [1 - Y / s.h, X / s.w], [1 - X / s.w, 1 - Y / s.h], [Y / s.h, 1 - X / s.w]][turn], out = [0, 0, 0]; q.view.project(...room, out);
    assert.ok(Math.abs(out[0] - (u - q.keep[0]) / q.keep[2]) < 1e-3 && Math.abs(out[1] - (v - q.keep[1]) / q.keep[3]) < 1e-3, `turn ${turn}: ${out} ${u} ${v}`); assert.ok(Math.abs(out[2] - 2) < 1e-6);
  }
});

test('the distances belong to the same spots as the photo', () => {
  for (const turn of [0, 1, 2, 3]) {
    const dims = rooms.plain, path = [{ pos: [2, 1.5, 4], yaw: 0, pitch: -0.2, roll: 0 }], raw = phoneScan(dims, TABLE, path, { ...bare, turn, noise: 0 }), r = measured(raw), q = cameraOf(raw.shots[0], r), d = depthOf(raw.shots[0].depth, q);
    assert.ok(Math.abs(d.w / d.h - q.view.aspect) < 0.02); let good = 0, all = 0; const f = q.view.ray(0.5, 0.5);
    for (let y = 3; y < d.h; y += 9) for (let x = 3; x < d.w; x += 9) { const z = d.depth[y * d.w + x]; if (!z) continue; const ray = q.view.ray((x + 0.5) / d.w, (y + 0.5) / d.h), t = z / ray.reduce((s, v, i) => s + v * f[i], 0), p = q.view.pos.map((v, i) => v + ray[i] * t); all++; if (Math.min(p[1], Math.abs(p[1] - 0.75), dims.h - p[1], ...[p[0], dims.w - p[0], p[2], dims.l - p[2]].map(Math.abs), Math.abs(p[2] - 3.4), Math.abs(p[2] - 2.6), Math.abs(p[0] - 1.6), Math.abs(p[0] - 2.8)) < 0.03) good++; }
    assert.ok(all > 200 && good > all * 0.98, `turn ${turn}: ${good} of ${all} lie on something`);
  }
});

test('what the phone drifted on the way is put right by the walls', () => {
  const dims = rooms.L, path = walk({ ...dims, middle: [1.8, 4] }, 8), raw = phoneScan(dims, TABLE, path, { ...bare, drift: 0.09 }), r = measured(raw), zero = r && cameraOf(phoneScan(dims, TABLE, path, bare).shots[0], r).view;
  assert.ok(zero); const off = [[], []]; const clean = phoneScan(dims, TABLE, path, bare);
  raw.shots.forEach((s, i) => { const good = cameraOf(clean.shots[i], r).view.pos, q = cameraOf(s, r), v = settled(q.view, depthOf(s.depth, q), r.dims); [q.view, v].forEach((c, k) => off[k].push(Math.hypot(...c.pos.map((x, j) => x - good[j])))); });
  const mean = (l) => l.reduce((a, b) => a + b) / l.length; assert.ok(mean(off[0]) > 0.04, `drift ${mean(off[0])}`); assert.ok(mean(off[1]) < 0.02 && Math.max(...off[1]) < 0.045, `left ${off[1].map((v) => v.toFixed(3))}`);
});

test('of many photos the ones that show all of the room are kept, and blurred ones are not', () => {
  const dims = rooms.plain, path = walk(dims, 24).map((c, i) => ({ ...c, sharp: i % 2 ? 0.1 : 1 })), raw = phoneScan(dims, TABLE, path, bare), r = measured(raw), shots = raw.shots.map((s) => { const q = cameraOf(s, r); return { view: q.view, seen: depthOf(s.depth, q), sharp: s.sharp }; });
  const { pick, seen } = chosen(shots, r.dims, 10); assert.ok(pick.length >= 6 && pick.length <= 10, `${pick.length} photos`); assert.equal(new Set(pick).size, pick.length); assert.ok(seen > 0.8, `${seen} of the room is seen`); assert.ok(pick.filter((i) => i % 2).length <= 2, `blurred: ${pick}`);
});

test('doors, windows and furniture are where they were', () => {
  const dims = rooms.L, openings = [{ kind: 'door', wall: 4, at: 0.3, y: 0, w: 0.9, h: 2.1 }, { kind: 'window', wall: 3, at: 0.5, y: 0.9, w: 1.6, h: 1.4 }], raw = phoneScan(dims, TABLE, walk(dims, 1), { ...bare, openings, noise: 0 }), r = measured(raw), o = openingsOf(raw, r), t = thingsOf(raw, r);
  assert.deepEqual(o.map((q) => q.kind), ['door', 'window']); const long = (q) => Math.hypot(q.b[0] - q.a[0], q.b[1] - q.a[1]); assert.ok(Math.abs(long(o[0]) - 0.9) < 0.01 && Math.abs(long(o[1]) - 1.6) < 0.01); assert.ok(Math.abs(o[1].y0 - 0.9) < 0.02 && Math.abs(o[0].y1 - 2.1) < 0.02);
  assert.equal(t.length, 1); assert.equal(t[0].kind, 'table'); assert.ok(Math.abs(t[0].y1 - 0.75) < 0.02 && t[0].corners.every(([x, z]) => x > 0 && z > 0 && x < r.dims.w && z < r.dims.l));
});

test('furniture is photographed from the sides that can be seen', () => {
  const dims = rooms.plain, cupboard = [{ lo: [0.02, 0, 2.2], hi: [0.6, 2, 3.2], kind: 'storage' }], at = (x, z, a, b) => ({ pos: [x, 1.5, z], yaw: Math.atan2(a - x, z - b), pitch: -0.1, roll: 0 }), raw = phoneScan(dims, cupboard, [...walk(dims, 28, 0.5), at(1.5, 0.7, 0.35, 2.2), at(1.5, 4.7, 0.35, 3.2)], bare), r = roomOfPhone(raw), best = r.shots.filter((s) => !s.extra);
  assert.ok(best.length <= 10 && r.shots.length <= 30 && r.shots.slice(0, best.length).every((s) => !s.extra), 'the best come first');
  for (const [name, p] of [['front', [0.6, 1.2, 2.7]], ['one side', [0.35, 1.2, 2.2]], ['other side', [0.35, 1.2, 3.2]]]) { const out = [0, 0, 0]; assert.ok(best.some(({ view, seen }) => view.project(...p, out) && Math.abs(seen.depth[((out[1] * seen.h) | 0) * seen.w + ((out[0] * seen.w) | 0)] - out[2]) < 0.1), `${name} of the cupboard is on no photo`); }
});

test('without distances the furniture that was recognised stands in as boxes', () => {
  const dims = rooms.plain, raw = phoneScan(dims, TABLE, walk(dims, 16, 0.5), bare), blind = { ...raw, shots: raw.shots.map((s) => ({ ...s, depth: null })) }, a = roomOfPhone(raw), b = roomOfPhone(blind); assert.ok(b.shots.length >= 4);
  for (const s of b.shots) { const t = a.shots.find((q) => q.at === s.at); if (!t) continue; let good = 0, all = 0; for (let y = 5; y < t.seen.h; y += 11) for (let x = 5; x < t.seen.w; x += 11) { const z = t.seen.depth[y * t.seen.w + x]; if (!z) continue; all++; if (Math.abs(s.seen.depth[((y + 0.5) * s.seen.h / t.seen.h | 0) * s.seen.w + ((x + 0.5) * s.seen.w / t.seen.w | 0)] - z) < 0.12) good++; } assert.ok(good > all * 0.9, `${good} of ${all}`); }
});

test('the builder takes laser distances as they are: a table keeps its size and place', async () => {
  const dims = rooms.plain, raw = phoneScan(dims, TABLE, walk(dims, 14, 0.5), { w: 320, h: 240 }), r = roomOfPhone(raw);
  const shots = r.shots.map((s) => { const w = 240, h = Math.round(w / s.view.aspect), data = new Uint8ClampedArray(w * h * 4); for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) data.set([...trace(dims, TABLE, s.view.pos, s.view.ray((x + 0.5) / w, (y + 0.5) / h)).colour, 255], i * 4); return { ...s, image: { w, h, data } }; });
  const room = await buildRoom({ shots, dims: r.dims, openings: [{ kind: 'door', a: [0, 1], b: [0, 2], y0: 0, y1: 2 }], encodePicture: async () => new Uint8Array(4) }); assert.ok(room.extras.layered); assert.equal(room.extras.shots.length, r.shots.filter((s) => !s.extra).length); assert.equal(room.extras.openings.length, 1);
  const { nx, cells, cell } = room.extras.grid, on = cells.map((c, i) => (c ? [((i % nx) + 0.5) * cell, (Math.floor(i / nx) + 0.5) * cell] : null)).filter(Boolean), xs = on.map((p) => p[0]), zs = on.map((p) => p[1]);
  assert.ok(on.length > 15 && Math.min(...xs) > 1.4 && Math.max(...xs) < 3 && Math.min(...zs) > 2.4 && Math.max(...zs) < 3.6, `blocked ${Math.min(...xs)}..${Math.max(...xs)} x ${Math.min(...zs)}..${Math.max(...zs)}`);
});
