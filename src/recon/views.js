// A "view" is one photo placed in the room: it maps room points to pixels (0..1) and back to rays.
import { levenbergMarquardt } from './solve.js';
import { wallCorners, WALLS } from './room.js';

const { sin, cos, PI, atan2, asin, hypot, tan, min, max } = Math;

// yaw 0 looks at wall A, growing to the right; pitch up; roll clockwise.
export function basis(yaw, pitch, roll = 0) {
  const f = [sin(yaw) * cos(pitch), sin(pitch), -cos(yaw) * cos(pitch)];
  const r0 = [cos(yaw), 0, sin(yaw)];
  const u0 = [-sin(yaw) * sin(pitch), cos(pitch), cos(yaw) * sin(pitch)];
  const c = cos(roll), s = sin(roll);
  return { f, r: r0.map((v, i) => v * c - u0[i] * s), u: u0.map((v, i) => u0[i] * c + r0[i] * s) };
}

// focal is in units of image width.
export function perspectiveView({ pos, yaw, pitch, roll = 0, focal, aspect }) {
  const { f, r, u } = basis(yaw, pitch, roll);
  return {
    type: 'photo', pos, yaw, pitch, roll, focal, aspect,
    // out: [u, v, forward distance]. Returns false when the point is behind the camera.
    project(x, y, z, out) {
      const dx = x - pos[0], dy = y - pos[1], dz = z - pos[2];
      const fw = f[0] * dx + f[1] * dy + f[2] * dz;
      out[2] = fw;
      if (fw < 1e-4) return false;
      out[0] = 0.5 + (focal * (r[0] * dx + r[1] * dy + r[2] * dz)) / fw;
      out[1] = 0.5 - (focal * aspect * (u[0] * dx + u[1] * dy + u[2] * dz)) / fw;
      return out[0] >= 0 && out[0] <= 1 && out[1] >= 0 && out[1] <= 1;
    },
    ray(s, t) {
      const a = (s - 0.5) / focal, b = (0.5 - t) / (focal * aspect);
      const x = f[0] + r[0] * a + u[0] * b, y = f[1] + r[1] * a + u[1] * b, z = f[2] + r[2] * a + u[2] * b, n = Math.sqrt(x * x + y * y + z * z);
      return [x / n, y / n, z / n];
    },
    pixelsPerRadian: (width) => focal * width,
  };
}

export function panoramaView({ pos, yaw }) {
  return {
    type: 'panorama', pos, yaw,
    project(x, y, z, out) {
      const dx = x - pos[0], dy = y - pos[1], dz = z - pos[2];
      const n = hypot(dx, dy, dz) || 1e-6;
      const a = atan2(dx, -dz) - yaw;
      out[0] = a / (2 * PI) + 0.5;
      out[0] -= Math.floor(out[0]);
      out[1] = 0.5 - asin(dy / n) / PI;
      out[2] = n;
      return true;
    },
    ray(s, t) {
      const a = (s - 0.5) * 2 * PI + yaw, p = (0.5 - t) * PI;
      return [sin(a) * cos(p), sin(p), -cos(a) * cos(p)];
    },
    pixelsPerRadian: (width) => width / (2 * PI),
  };
}

export const rebuildView = (v) => (v.type === 'panorama' ? panoramaView(v) : perspectiveView(v));

const WALL_YAW = { a: 0, b: PI / 2, c: PI, d: -PI / 2 };

/**
 * Where was the photographer standing? Solved from the four corners of one wall.
 * corners: [[x,y] x4] in photo fractions, order top-left, top-right, bottom-right, bottom-left
 * (values outside 0..1 are fine: the corner is simply out of frame).
 * focal: known lens (fraction of the photo width) from EXIF or the lens slider; null = estimate it.
 */
export function solvePhoto({ wall, corners, dims, aspect, focal = null }) {
  const pts = wallCorners(wall, dims);
  const { w, l, h } = dims;
  const guess = focal ?? (aspect >= 1 ? 26 / 36 : 26 / 24);
  const out = [0, 0, 0];
  const make = (p) => perspectiveView({ pos: [p[0], p[1], p[2]], yaw: p[3], pitch: p[4], roll: p[5], focal: guess * Math.exp(p[6]), aspect });
  const outside = (v, a, b) => (v < a ? a - v : v > b ? v - b : 0);
  const residuals = (p) => {
    const v = make(p);
    const r = [];
    pts.forEach((q, i) => {
      v.project(q[0], q[1], q[2], out);
      if (out[2] < 1e-3) { r.push(5, 5); return; }
      r.push(out[0] - corners[i][0], (out[1] - corners[i][1]) / aspect);
    });
    // Weak common sense: lens near its nominal value, phone held level, photographer inside the room.
    r.push(p[6] * (focal ? 2 : 0.02), p[5] * 0.01, (p[1] - min(1.5, h * 0.6)) * 0.002);
    r.push(outside(p[0], 0.05, w - 0.05) * 0.2, outside(p[1], 0.2, h - 0.1) * 0.2, outside(p[2], 0.05, l - 0.05) * 0.2);
    return r;
  };
  const yaw = WALL_YAW[wall];
  const back = wall === 'a' || wall === 'c' ? l : w;
  let best = null;
  for (const k of [0.9, 0.6]) {
    for (const side of [0.5, 0.2, 0.8]) {
      const pos = { a: [w * side, 1.5, back * k], b: [w - back * k, 1.5, l * side], c: [w * side, 1.5, l - back * k], d: [back * k, 1.5, l * side] }[wall];
      const s = levenbergMarquardt(residuals, [...pos, yaw, 0, 0, 0]);
      if (!best || s.cost < best.cost) best = s;
    }
  }
  const view = make(best.p);
  // Mean corner error as a fraction of the photo width: what the studio shows as fit quality.
  const error = pts.reduce((sum, q, i) => {
    view.project(q[0], q[1], q[2], out);
    return sum + hypot(out[0] - corners[i][0], (out[1] - corners[i][1]) / aspect) / 4;
  }, 0);
  return { view, error, focal: view.focal };
}

/**
 * Width of a photographed wall divided by its height, from its four corners alone. The perspective of
 * a rectangle gives its true proportions, so the owner only has to know the ceiling height.
 */
export function wallProportion({ corners, aspect, focal = null }) {
  const [tl, tr, br, bl] = corners.map(([x, y]) => [x - 0.5, (y - 0.5) / aspect]);
  const [ax, ay] = [tr[0] - br[0], tr[1] - br[1]], [bx, by] = [bl[0] - br[0], bl[1] - br[1]];
  const sx = tl[0] - tr[0] + br[0] - bl[0], sy = tl[1] - tr[1] + br[1] - bl[1], det = ax * by - bx * ay;
  if (Math.abs(det) < 1e-9) return null;
  const g = (sx * by - bx * sy) / det, k = (ax * sy - sx * ay) / det;
  const p = [tr[0] - tl[0] + g * tr[0], tr[1] - tl[1] + g * tr[1]], q = [bl[0] - tl[0] + k * bl[0], bl[1] - tl[1] + k * bl[1]];
  let f = focal ?? (aspect >= 1 ? 26 / 36 : 26 / 24);
  // Seen at an angle both ways, the corners also reveal the lens: the wall's edges must be square.
  if (!focal && Math.abs(g * k) > 0.02) { const f2 = -(p[0] * q[0] + p[1] * q[1]) / (g * k); if (f2 > 0.12 && f2 < 6) f = Math.sqrt(f2); }
  const r = hypot(p[0] / f, p[1] / f, g) / hypot(q[0] / f, q[1] / f, k);
  return r > 0.2 && r < 12 ? r : null;
}

/**
 * A 360° photo measures the room by itself once the camera height is known.
 * corners: four vertical edges left to right, starting with the left edge of wall A:
 * [{ u, top, bottom }] in photo fractions.
 */
export function solvePanorama({ corners, cameraHeight = 1.5 }) {
  const yawOf = (u) => (u - 0.5) * 2 * PI;
  const pitchOf = (v) => (0.5 - v) * PI;
  const obs = corners.map((c) => ({ yaw: yawOf(c.u), floor: pitchOf(c.bottom), ceil: pitchOf(c.top) }));
  const flat = obs.map((o) => {
    const d = cameraHeight / tan(max(-o.floor, 0.05));
    return [sin(o.yaw) * d, -cos(o.yaw) * d, d];
  });
  const len = (a, b) => hypot(flat[a][0] - flat[b][0], flat[a][1] - flat[b][1]);
  const heading = atan2(flat[1][1] - flat[0][1], flat[1][0] - flat[0][0]);
  const w0 = (len(0, 1) + len(2, 3)) / 2, l0 = (len(1, 2) + len(3, 0)) / 2;
  const h0 = cameraHeight + obs.reduce((s, o, i) => s + flat[i][2] * tan(o.ceil), 0) / 4;
  // Camera position in the room frame: undo the heading, measured from corner 0.
  const c = cos(-heading), s = sin(-heading);
  const rx = -(flat[0][0] * c - flat[0][1] * s), rz = -(flat[0][0] * s + flat[0][1] * c);
  const wrap = (a) => atan2(sin(a), cos(a));
  const residuals = ([w, l, h, x, z, yaw]) => {
    const at = [[0, 0], [w, 0], [w, l], [0, l]];
    return at.flatMap(([px, pz], i) => {
      const dx = px - x, dz = pz - z, d = hypot(dx, dz);
      return [wrap(atan2(dx, -dz) - yaw - obs[i].yaw), atan2(-cameraHeight, d) - obs[i].floor, atan2(h - cameraHeight, d) - obs[i].ceil];
    });
  };
  const { p, cost } = levenbergMarquardt(residuals, [w0, l0, h0, rx, rz, -heading]);
  const [w, l, h, x, z, yaw] = p;
  return { dims: { w, l, h }, view: panoramaView({ pos: [x, cameraHeight, z], yaw: wrap(yaw) }), error: Math.sqrt(cost / 12) };
}

export const wallAtYaw = (yaw) => WALLS[((Math.round(yaw / (PI / 2)) % 4) + 4) % 4];
