// Which photo becomes which wall, and what happens to the ones that are left.
import test from 'node:test';
import assert from 'node:assert/strict';
import { arrange, turned, inMetres } from '../src/studio/assemble.js';
import { insideRoom } from '../src/recon/room.js';

const view = (x, z, yaw) => ({ pos: [x, 0.5, z], yaw, pitch: 0, roll: 0, focal: 0.4, aspect: 4 / 3, type: 'photo' }), box = { w: 1.6, l: 2, h: 1 };
const LOOK = [view(0.8, 1.8, 0), view(0.2, 1, Math.PI / 2), view(0.8, 0.2, Math.PI), view(1.4, 1, -Math.PI / 2)];
const scan = (looks, main = looks.map((_, i) => i < 4), dims = box, shift = [0, 0]) => ({ dims, box, shift, photos: looks.map((q, i) => ({ look: q, main: main[i], view: q == null ? undefined : { ...LOOK[q], pos: [LOOK[q].pos[0] + shift[0], 0.5, LOOK[q].pos[2] + shift[1]] }, corners: [] })) });
const names = (r) => [Object.fromEntries(Object.entries(r.walls).map(([k, p]) => [k, p.n])), r.extras.map((p) => p.n)], make = (n) => Array.from({ length: n }, (_, i) => ({ n: i }));

test('photos in any order find their walls, and the rest help out', () => {
  const p = make(6), r = arrange(p, { walls: { a: p[0], b: p[1], c: p[2], d: p[3] }, extras: [p[4], p[5]] }, scan([0, 2, 1, 1, 3, 0], [true, true, false, true, true, false]));
  assert.deepEqual(names(r), [{ a: 0, b: 3, c: 1, d: 4 }, [2, 5]]); assert.equal(r.twins, null); assert.deepEqual(r.right, [true, true, false, true, true, false]); assert.deepEqual(r.found, { w: 1.6, l: 2 }); assert.equal(r.points, null);
});

test('if no photo shows a wall, everything stays where the owner put it and the twins are named', () => {
  const p = make(5), r = arrange(p, { walls: { a: p[0], b: p[1], c: p[2], d: p[3] }, extras: [p[4]] }, scan([0, 1, 2, 1, null]));
  assert.deepEqual(names(r), [{ a: 0, b: 1, c: 2, d: 3 }, [4]]); assert.deepEqual(r.twins, ['b', 'd']); assert.deepEqual(r.right, [true, true, true, false, false]); assert.equal(r.views[4], undefined);
});

test('a wall the owner has marked stays, and the room is turned to it with its shape and cameras', () => {
  const p = make(4), dims = { ...box, l: 2.3, outline: [[0, 0], [1.6, 0], [1.6, 2], [1.2, 2.3], [0.4, 2.3], [0, 2]] }; // a bay behind wall C
  const r = arrange(p, { walls: { b: p[0], c: p[1], d: p[2], a: p[3] }, extras: [] }, scan([0, 1, 2, 3], undefined, dims), (q) => q === p[0]);
  assert.deepEqual(names(r)[0], { a: 3, b: 0, c: 1, d: 2 }); assert.ok(r.right.every(Boolean)); assert.deepEqual(r.found, { w: 2, l: 1.6 });
  const m = inMetres({ w: 2 * 2.7, l: 1.6 * 2.7, h: 2.7 }, r.points); assert.ok(Math.abs(m.dims.w - 2.3 * 2.7) < 1e-9 && Math.abs(m.shift[0] - 0.3 * 2.7) < 1e-9, 'the bay is now behind wall D');
  r.views.forEach((v) => assert.ok(insideRoom(v.pos[0] * 2.7 + m.shift[0], v.pos[2] * 2.7 + m.shift[1], m.dims))); assert.ok(Math.abs(r.views[0].yaw - Math.PI / 2) < 1e-9);
});

test('four quarter turns lead back to the start', () => {
  const a = { w: 3, l: 4, points: [[0, 0], [3, 0], [3, 4], [0, 4]], views: [view(1, 3, 0.2)] }, b = turned(turned(a, 1), 3); assert.deepEqual([b.w, b.l, b.points], [3, 4, a.points]); assert.deepEqual(b.views[0].pos, [1, 0.5, 3]);
});

test('what the scan added to the coordinates is taken off again', () => {
  const p = make(4), dims = { ...box, l: 2.3, outline: [[0.4, 0], [1.2, 0], [1.6, 0.3], [1.6, 2.3], [0, 2.3], [0, 0.3]] }, r = arrange(p, { walls: { a: p[0], b: p[1], c: p[2], d: p[3] }, extras: [] }, scan([0, 1, 2, 3], undefined, dims, [0, 0.3]));
  assert.ok(Math.abs(r.views[0].pos[2] - 1.8) < 1e-9); assert.ok(Math.abs(r.points[0][1] + 0.15) < 1e-9); assert.ok(Math.abs(inMetres({ w: 1.6, l: 2, h: 1 }, r.points).dims.l - 2.3) < 1e-9);
});
