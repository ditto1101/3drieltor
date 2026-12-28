import test from 'node:test';
import assert from 'node:assert/strict';
import { solvePhoto, solvePanorama, perspectiveView, panoramaView, wallProportion } from '../src/recon/views.js';
import { wallCorners, WALLS } from '../src/recon/room.js';

const dims = { w: 4.2, l: 5.6, h: 2.7 };
const cams = {
  a: { pos: [2.4, 1.45, 5.0], yaw: 0.08, pitch: -0.05, roll: 0.02 },
  b: { pos: [0.4, 1.6, 2.2], yaw: Math.PI / 2 - 0.12, pitch: 0.03, roll: -0.02 },
  c: { pos: [1.5, 1.5, 0.5], yaw: Math.PI + 0.1, pitch: -0.08, roll: 0 },
  d: { pos: [3.9, 1.4, 3.1], yaw: -Math.PI / 2 + 0.05, pitch: 0, roll: 0.01 },
};
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) < tol, `${what}: ${a} vs ${b}`);

for (const wall of WALLS) {
  test(`finds the photographer from the corners of wall ${wall}`, () => {
    const truth = perspectiveView({ ...cams[wall], focal: 0.6, aspect: 4 / 3 });
    const out = [0, 0, 0];
    const corners = wallCorners(wall, dims).map((p) => { truth.project(...p, out); return [out[0], out[1]]; });
    const { view, error } = solvePhoto({ wall, corners, dims, aspect: 4 / 3, focal: 0.6 });
    assert.ok(error < 0.002, `error ${error}`);
    truth.pos.forEach((v, i) => near(view.pos[i], v, 0.06, `pos[${i}]`));
    // The far side of the room must land where the real camera saw it.
    const other = [0, 0, 0];
    const p = [2, 0, 2.5];
    if (truth.project(...p, out) && view.project(...p, other)) { near(other[0], out[0], 0.02, 'u'); near(other[1], out[1], 0.02, 'v'); }
  });
}

test('small corner mistakes keep the photographer within 35 cm', () => {
  const truth = perspectiveView({ ...cams.a, focal: 0.72, aspect: 4 / 3 });
  const out = [0, 0, 0];
  const jitter = [[0.004, -0.003], [-0.003, 0.004], [0.002, 0.004], [-0.004, -0.002]];
  const corners = wallCorners('a', dims).map((p, i) => { truth.project(...p, out); return [out[0] + jitter[i][0], out[1] + jitter[i][1]]; });
  const { view } = solvePhoto({ wall: 'a', corners, dims, aspect: 4 / 3, focal: 0.72 });
  assert.ok(Math.hypot(...view.pos.map((v, i) => v - truth.pos[i])) < 0.35);
});

test('a 360 photo measures the room and places the camera', () => {
  const truth = panoramaView({ pos: [1.7, 1.5, 3.3], yaw: 0.6 });
  const out = [0, 0, 0];
  const at = [[0, 0], [dims.w, 0], [dims.w, dims.l], [0, dims.l]];
  const corners = at.map(([x, z]) => {
    truth.project(x, 0, z, out); const bottom = out[1];
    truth.project(x, dims.h, z, out);
    return { u: out[0], top: out[1], bottom };
  });
  const r = solvePanorama({ corners, cameraHeight: 1.5 });
  near(r.dims.w, dims.w, 0.01, 'w'); near(r.dims.l, dims.l, 0.01, 'l'); near(r.dims.h, dims.h, 0.01, 'h');
  near(r.view.pos[0], 1.7, 0.01, 'x'); near(r.view.pos[2], 3.3, 0.01, 'z'); near(r.view.yaw, 0.6, 0.01, 'yaw');
});

test('reads the proportions of a wall from its corners', () => {
  const out = [0, 0, 0];
  for (const wall of WALLS) for (const focal of [0.41, 0.7]) {
    const truth = perspectiveView({ ...cams[wall], yaw: cams[wall].yaw + 0.25, pitch: -0.2, focal, aspect: 4 / 3 });
    const corners = wallCorners(wall, dims).map((p) => { truth.project(...p, out); return [out[0], out[1]]; });
    const real = (wall === 'a' || wall === 'c' ? dims.w : dims.l) / dims.h;
    near(wallProportion({ corners, aspect: 4 / 3, focal }), real, 0.01, `${wall} known lens`);
    near(wallProportion({ corners, aspect: 4 / 3 }), real, 0.02, `${wall} unknown lens`);
  }
});
