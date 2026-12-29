// Photos of one room are tied to each other by what they both show on the walls.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tieTogether } from '../src/recon/tie.js';
import { perspectiveView, basis } from '../src/recon/views.js';
import { rayToRoom, lastHit } from '../src/recon/room.js';
import { edgePixels, edgeMaps } from '../src/recon/edges.js';
import { dot } from '../src/recon/solve.js';

// A room with patchy walls (pictures, doors, shelves...), or with plain ones. Lengths are in room heights.
const hash = (a, b, c) => { const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return s - Math.floor(s); };
function shoot(room, cam, plain, w = 700) {
  const h = Math.round(w / cam.aspect), view = perspectiveView(cam), { f } = basis(cam.yaw, cam.pitch, cam.roll), data = new Uint8ClampedArray(w * h * 4), depth = new Float32Array(w * h), side = new Uint8Array(w * h);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    const d = view.ray((x + 0.5) / w, (y + 0.5) / h), t = rayToRoom(cam.pos, d, room), k = lastHit(), p = cam.pos.map((v, c) => v + d[c] * t), along = p[0] * 0.97 + p[2] * 1.03, own = 120 + 14 * k, soft = (s) => hash(Math.floor(along / s), Math.floor(p[1] / s), k);
    const v = plain || k < 2 ? own : own + 60 * (soft(0.21) - 0.5) + 40 * (soft(0.09) - 0.5); data.set([v, v * 0.95, v * 0.9, 255], i * 4); depth[i] = t * dot(d, f); side[i] = k;
  }
  return { image: { w, h, data }, w, h, depth };
}
const ROOM = { w: 1.6, l: 2.1, h: 1 }, L = { ...ROOM, outline: [[0, 0], [1, 0], [1, 0.7], [1.6, 0.7], [1.6, 2.1], [0, 2.1]] };
const cam = (x, z, yaw, more) => ({ pos: [x, 0.52, z], yaw, pitch: -0.05, roll: 0, focal: 0.42, aspect: 4 / 3, ...more }), CAMS = [cam(0.8, 1.95, 0), cam(0.12, 1.1, Math.PI / 2), cam(0.7, 0.15, Math.PI), cam(1.45, 1.2, -Math.PI / 2), cam(0.3, 1.8, 0.5, { focal: 0.7, aspect: 3 / 4 })];
// Cameras as the first fit leaves them: a hand's breadth or two away, and turned a little.
const off = (c, i) => { const r = (k) => 2 * hash(i, k, 5) - 1; return { ...c, pos: [c.pos[0] + 0.06 * r(1), c.pos[1] + 0.02 * r(2), c.pos[2] + 0.06 * r(3)], yaw: c.yaw + 0.006 * r(4), pitch: c.pitch + 0.006 * r(5), roll: 0.006 * r(6) }; };
const worst = (views, cams) => Math.max(...views.map((v, i) => Math.hypot(...v.pos.map((x, k) => x - cams[i].pos[k]))));
const withMaps = (s, v) => ({ ...s, maps: edgeMaps(edgePixels(s.image), v) });

test('cameras move until the photos agree, and the size of the room with them', () => {
  const guess = CAMS.map(off), shots = CAMS.map((c, i) => withMaps(shoot(ROOM, c), guess[i])), r = tieTogether(shots, guess, { w: 1.66, l: 2.04, h: 1 });
  assert.ok(r, 'the photos have enough in common'); assert.ok(worst(guess, CAMS) > 0.05); assert.ok(worst(r.views, CAMS) < 0.012, `a camera is still ${worst(r.views, CAMS).toFixed(3)} off`);
  assert.ok(Math.abs(r.room.w - 1.6) < 0.012 && Math.abs(r.room.l - 2.1) < 0.012, `room ${r.room.w} ${r.room.l}`); assert.ok(r.off[1] < r.off[0] / 4 && r.links > 60);
});

test('a room with a corner standing out keeps its shape while the cameras move', () => {
  const cams = [cam(0.6, 1.95, 0.1), cam(0.12, 1.3, Math.PI / 2), cam(0.5, 0.15, Math.PI), cam(1.45, 1.4, -Math.PI / 2)], guess = cams.map(off), shots = cams.map((c, i) => withMaps(shoot(L, c), guess[i])), r = tieTogether(shots, guess, L);
  assert.ok(r); assert.equal(r.room, L); assert.ok(worst(r.views, cams) < 0.015, `a camera is still ${worst(r.views, cams).toFixed(3)} off`);
});

test('bare walls say nothing: then every camera stays where it was', () => {
  const shots = CAMS.map((c) => shoot(ROOM, c, true)); assert.equal(tieTogether(shots, CAMS.map(off), ROOM), null); assert.equal(tieTogether(shots.slice(0, 1), CAMS.slice(0, 1), ROOM), null);
});
