import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBehind } from '../src/recon/behind.js';
import { perspectiveView } from '../src/recon/views.js';
import { simplify, ready } from '../src/recon/compact.js';

// A long table top seen from above its edge, with a box standing on it.
const dims = { w: 5, l: 5, h: 2.7 }, gw = 300, gh = 225, TOP = 0.75, box = { x: [2.2, 2.8], y: [TOP, 1.05], z: 2.6 };
const view = perspectiveView({ pos: [2.5, 1.7, 4.4], yaw: 0, pitch: -0.45, roll: 0, focal: 0.8, aspect: gw / gh });
const look = (withBox) => {
  const r = new Float32Array(gw * gh), keep = new Uint8Array(gw * gh), data = new Uint8ClampedArray(gw * gh * 4);
  for (let y = 0, i = 0; y < gh; y++) for (let x = 0; x < gw; x++, i++) {
    const d = view.ray((x + 0.5) / gw, (y + 0.5) / gh), at = (t) => view.pos.map((v, k) => v + d[k] * t); let t = d[1] < 0 ? -view.pos[1] / d[1] : 5, c = [90, 90, 90];
    const q = d[1] < 0 ? (TOP - view.pos[1]) / d[1] : 0, p = at(q); if (q > 0 && p[0] > 0.8 && p[0] < 4.2 && p[2] > 0.8 && p[2] < 3.6) { t = q; keep[i] = 1; c = [180, 130, 80]; }
    const s = (box.z - view.pos[2]) / d[2], b = at(s); if (withBox && s > 0 && s < t && b[0] > box.x[0] && b[0] < box.x[1] && b[1] > box.y[0] && b[1] < box.y[1]) { t = s; keep[i] = 1; c = [20, 20, 160]; }
    r[i] = t; data.set([...c, 255], i * 4);
  }
  return [{ view, image: { w: gw, h: gh, data } }, { gw, gh, r, keep }];
};

test('a table goes on behind the box that stands on it, flat and in its own colour', () => {
  const m = buildBehind(...look(true), dims); assert.ok(m, 'nothing was made'); let flat = 0, right = 0; const n = m.positions.length / 3;
  for (let i = 0; i < n; i++) {
    if (Math.abs(m.positions[i * 3 + 1] - TOP) < 0.03) flat++;
    const x = Math.floor(m.uvs[i * 2] * gw), y = Math.floor(m.uvs[i * 2 + 1] * gh), j = (y * gw + x) * 4; if (Math.abs(m.image.data[j] - 180) < 12 && Math.abs(m.image.data[j + 2] - 80) < 12) right++;
  }
  assert.ok(flat / n > 0.95, `flat ${flat} of ${n}`); assert.ok(right / n > 0.95, `right colour ${right} of ${n}`);
  // It covers most of what the box hides of the table, and nothing outside the table.
  let area = 0; for (let k = 0; k < m.indices.length; k += 3) { const [a, b, c] = [0, 1, 2].map((q) => m.indices[k + q] * 3), P = m.positions; area += Math.abs((P[b] - P[a]) * (P[c + 2] - P[a + 2]) - (P[c] - P[a]) * (P[b + 2] - P[a + 2])) / 2; }
  assert.ok(area > 0.15, `area ${area}`); for (let i = 0; i < n; i++) assert.ok(m.positions[i * 3] > 0.75 && m.positions[i * 3] < 4.25);
});

test('where nothing hides anything, nothing is made up', () => { assert.ok(buildBehind(...look(false), dims) === null); });

test('a surface too small to be simplified goes into the file as it is', async () => {
  await ready; const m = simplify({ positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), uvs: new Float32Array([0, 0, 1, 0, 0, 1]), indices: new Uint32Array([0, 1, 2]) });
  assert.equal(m.indices.length, 3); assert.equal(m.positions.length, 9);
});

test('upright things end where they are seen to end', () => {
  // The same picture turned on its side: what was a table top is now a wall of a cupboard.
  const [shot, grid] = look(true); assert.ok(buildBehind({ ...shot, view: perspectiveView({ pos: [2.5, 1.35, 2.5], yaw: 0, pitch: 0.75, roll: 0, focal: 0.8, aspect: gw / gh }) }, grid, { w: 9, l: 9, h: 9 }) === null);
});
