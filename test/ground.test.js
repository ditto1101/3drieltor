import test from 'node:test';
import assert from 'node:assert/strict';
import { Ground } from '../src/walk/ground.js';

const dims = { w: 4, l: 5, h: 2.7 };
const room = (boxes) => {
  const nx = 40, nz = 50, cells = new Array(nx * nz).fill(0);
  for (const [x0, z0, x1, z1] of boxes) for (let z = z0 * 10; z < z1 * 10; z++) for (let x = x0 * 10; x < x1 * 10; x++) cells[z * nx + x] = 1;
  return new Ground(dims, { cell: 0.1, nx, nz, cells });
};

test('walls and furniture stop you, and you slide along them', () => {
  const g = room([[1, 2, 3, 3]]);
  assert.equal(g.free(2, 2.5), false);
  assert.equal(g.free(0.05, 1), false);
  assert.deepEqual(g.slide(2, 1.7, 0.1, 0.3), [2.1, 1.7]);
});

test('the path goes around a table and never crosses it', () => {
  const g = room([[0, 2, 3, 3]]);
  const p = g.path(1, 1, 1, 4);
  assert.ok(p.length >= 2);
  let [x, z] = [1, 1];
  for (const [a, b] of p) { assert.ok(g.clear(x, z, a, b), `blocked ${x},${z} -> ${a},${b}`); [x, z] = [a, b]; }
  assert.ok(Math.hypot(x - 1, z - 4) < 0.15);
});

test('clicking on furniture walks to the closest free spot', () => {
  const g = room([[1, 2, 3, 3]]);
  const p = g.path(2, 1, 2, 2.4).at(-1);
  assert.ok(g.free(...p));
  assert.ok(Math.hypot(p[0] - 2, p[1] - 2.4) < 0.9);
});

test('a sealed pocket is not walkable, and an overfull room does not trap you', () => {
  const g = room([[0, 3.5, 4, 3.8]]);
  assert.equal(g.free(2, 4.5), false);
  assert.equal(g.free(2, 1), true);
  assert.equal(room([[0, 0, 4, 5]]).free(2, 2), true);
});
