import test from 'node:test';
import assert from 'node:assert/strict';
import { broadLight, lookAt, oneLight, lit, developed } from '../src/recon/light.js';

// One wall with a bright window in it, photographed several times.
const W = 160, H = 120, scene = (x, y) => (x > 50 && x < 90 && y > 20 && y < 70 ? [250, 250, 250] : [90 + 50 * Math.sin(x / 9), 100 + 40 * Math.sin(y / 11), 70 + 30 * Math.sin((x + y) / 13)]);
const photo = (change) => { const data = new Uint8ClampedArray(W * H * 4); for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) { const c = scene(x, y).map(change); data.set([...c, 255], i); } return { w: W, h: H, data }; };
const compare = (photos) => {
  const broad = photos.map((p) => broadLight(p)), pairs = [];
  for (let v = 0.05; v < 1; v += 0.05) for (let u = 0.05; u < 1; u += 0.05) { const seen = photos.map((p, i) => [i, lookAt(p, broad[i], u, v)]).filter(([, c]) => c); for (let i = 0; i < seen.length; i++) for (let j = i + 1; j < seen.length; j++) pairs.push([seen[i], seen[j]]); }
  return { broad, pairs };
};
const apart = (a, b, inside = () => true) => { const all = []; for (let y = 6; y < H - 6; y += 5) for (let x = 6; x < W - 6; x += 5) { if (!inside(x, y)) continue; const i = (y * W + x) * 4; all.push(Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2])); } return all.sort((p, q) => p - q)[all.length >> 1] / 3; };
const wall = (x, y) => x < 40 || x > 100 || y > 80;

test('photos exposed differently come to one light', () => {
  const photos = [1, 0.8, 1.15, 0.9].map((k) => photo((v) => v * k)), { broad, pairs } = compare(photos), light = oneLight(pairs, 4), out = photos.map((p, i) => developed(p, light[i], broad[i]));
  assert.ok(apart(photos[1], photos[2], wall) > 20);
  for (let i = 1; i < 4; i++) assert.ok(apart(out[0], out[i], wall) < 5, `photo ${i}: ${apart(out[0], out[i], wall)}`);
});

test('a photo taken against the window gets its walls back, and the window stays white', () => {
  // The phone darkens everything but the window.
  const dark = (v) => (v > 240 ? v : v * 0.35), photos = [photo((v) => v), photo((v) => v * 0.95), photo(dark)], { broad, pairs } = compare(photos), light = oneLight(pairs, 3), out = photos.map((p, i) => developed(p, light[i], broad[i]));
  assert.ok(apart(out[0], out[2], wall) < 0.4 * apart(photos[0], photos[2], wall), `${apart(out[0], out[2], wall)} of ${apart(photos[0], photos[2], wall)}`);
  assert.ok(out[2].data[(45 * W + 70) * 4] > 235);
});

test('photos that agree, or show nothing in common, stay as they are', () => {
  const p = photo((v) => v), { broad, pairs } = compare([p, p]);
  assert.equal(developed(p, oneLight(pairs, 2)[0], broad[0]), p);
  assert.equal(developed(p, oneLight([], 2)[1], broad[1]), p);
  for (const g of oneLight(pairs, 2)) for (const [[, a]] of pairs.slice(0, 20)) lit(g, a).forEach((v, k) => assert.ok(Math.abs(v - a.c[k]) < 4));
});
