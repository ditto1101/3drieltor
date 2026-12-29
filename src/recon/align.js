// Finds the room in what the depth network saw. The network places all photos in one space of its own (any
// scale, any direction). Here that space is turned upright, its walls are found, and the corners of
// the wall each photo looks at are projected back into that photo, ready for the owner to check.
import { solveLinear, levenbergMarquardt } from './solve.js';
import { perspectiveView, basis, solvePhoto } from './views.js';
import { rayToRoom, raysToRoom, wallCorners, wallsOf, insideRoom, WALLS } from './room.js';
import { edgeMaps } from './edges.js';

const { hypot, abs, atan2, cos, sin, PI, round, floor, max, min } = Math;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const less = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], unit = (v) => { const n = hypot(v[0], v[1], v[2]) || 1; return [v[0] / n, v[1] / n, v[2] / n]; };

// One photo as the network sees it: depth map, 3x3 lens matrix, 3x4 world-to-camera matrix (y points down).
function camera({ w, h, k, e }) {
  const R = [[e[0], e[1], e[2]], [e[4], e[5], e[6]], [e[8], e[9], e[10]]], T = [e[3], e[7], e[11]];
  const back = ([x, y, z]) => { x -= T[0]; y -= T[1]; z -= T[2]; return [R[0][0] * x + R[1][0] * y + R[2][0] * z, R[0][1] * x + R[1][1] * y + R[2][1] * z, R[0][2] * x + R[1][2] * y + R[2][2] * z]; };
  return {
    forward: R[2], up: R[1].map((v) => -v), centre: back([0, 0, 0]),
    at: (x, y, z) => back([((x + 0.5 - k[2]) / k[0]) * z, ((y + 0.5 - k[5]) / k[4]) * z, z]),
    project: (p) => { const c = R.map((r, i) => dot(r, p) + T[i]); return c[2] > 1e-4 ? [(c[0] / c[2] * k[0] + k[2]) / w, (c[1] / c[2] * k[4] + k[5]) / h, c[2]] : null; },
  };
}

// Points with the direction their surface faces and the area they stand for.
function surfels(shot, cam, step) {
  const { w, h, depth } = shot, out = [], R = 2;
  for (let y = R + 1; y < h - R - 1; y += step) for (let x = R + 1; x < w - R - 1; x += step) {
    const z = depth[y * w + x], l = depth[y * w + x - R], r = depth[y * w + x + R], t = depth[(y - R) * w + x], b = depth[(y + R) * w + x];
    if (!(z > 0) || max(l, r, t, b) / min(l, r, t, b) > 1.12) continue;
    const p = cam.at(x, y, z), n = unit(cross(less(cam.at(x, y + R, b), cam.at(x, y - R, t)), less(cam.at(x + R, y, r), cam.at(x - R, y, l))));
    const see = unit([0, 1, 2].map((i) => cam.centre[i] - p[i])), facing = dot(n, see), N = facing < 0 ? n.map((v) => -v) : n;
    out.push({ p, n: N, a: (z * z) / max(0.15, abs(facing)) });
  }
  return out;
}

// Average direction of the surfaces within `spread` degrees of a guess (and of its opposite).
function settle(points, guess, spread) {
  let v = unit(guess);
  for (const deg of [spread, spread * 0.6, spread * 0.35]) {
    const lim = cos((deg * PI) / 180), s = [0, 0, 0];
    for (const q of points) { const c = dot(q.n, v); if (abs(c) > lim) for (let i = 0; i < 3; i++) s[i] += q.n[i] * Math.sign(c) * q.a; }
    if (hypot(...s) > 0) v = unit(s);
  }
  return v;
}

/**
 * Where a wall stands: positions of the surfaces that face the room from that side, along one axis.
 * Cupboards and columns stand in front of a wall, so the farthest place with a lot of surface wins.
 */
function wallAt(list, size) {
  if (list.length < 20) return null;
  const BINS = 240, lo = min(...list.map((q) => q[0])), hi = max(...list.map((q) => q[0])), k = BINS / (hi - lo || 1), bins = new Float64Array(BINS + 1);
  for (const [v, a] of list) bins[round((v - lo) * k)] += a;
  const wide = max(1, size * 0.012 * k), smooth = bins.map((_, i) => { let s = 0; for (let d = -floor(wide * 3); d <= wide * 3; d++) s += (bins[i + d] ?? 0) * Math.exp(-0.5 * (d / wide) ** 2); return s; });
  const top = max(...smooth); let at = BINS;
  while (at > 0 && !(smooth[at] > top * 0.3 && smooth[at] >= (smooth[at - 1] ?? 0) && smooth[at] >= (smooth[at + 1] ?? 0))) at--;
  // The middle of that peak, not the edge of a bin.
  let s = 0, n = 0; for (const [v, a] of list) { const d = abs((v - lo) * k - at); if (d < wide * 1.5) { s += v * a; n += a; } }
  return { at: n ? s / n : lo + at / k, share: smooth[at] / top };
}

/**
 * The network guesses the lens, and a wrong guess bends its space. What survives any lens is where two
 * flat surfaces meet in the picture: a flat surface is a linear function of 1/depth over the photo, so
 * its crease with another one is the line on which both functions agree.
 */
function creases(shot, cam, axes, planes, look, size) {
  const { w, h, depth } = shot, step = max(2, round(w / 220)), spots = []; // [place in the photo, 1 / depth, place in space, which way it faces]
  for (let y = step; y < h - step; y += step) for (let x = step; x < w - step; x += step) {
    const z = depth[y * w + x], q = cam.at(x, y, z), a = cam.at(x, y + 2, depth[min(h - 1, y + 2) * w + x]), b = cam.at(x + 2, y, depth[y * w + min(w - 1, x + 2)]); for (let k = 0; k < 3; k++) { a[k] -= q[k]; b[k] -= q[k]; }
    spots.push([x / w - 0.5, y / h - 0.5, 1 / z, q, unit(cross(a, b))]);
  }
  const fit = (i) => {
    const A = axes[i]; let list = []; for (const [x, y, d, q, n] of spots) if (abs(dot(n, A)) > 0.86 && abs(dot(q, A) - planes[i].at) < size * 0.1) list.push([x, y, d]);
    if (list.length < 40) return null;
    const all = list; let f = null;
    for (const lim of [0.12, 0.06, 0.035, 0.02, 0.02, 0.02]) {
      const M = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], b = [0, 0, 0];
      if (f) { list = all.filter(([x, y, q]) => abs((f[0] * x + f[1] * y + f[2]) / q - 1) < lim); if (list.length < 30) return null; }
      for (const [x, y, q] of list) { const r = [x, y, 1], k = 1 / (q * q); for (let c = 0; c < 3; c++) { b[c] += r[c] * q * k; for (let d = 0; d < 3; d++) M[c][d] += r[c] * r[d] * k; } }
      f = solveLinear(M, b); if (!f) return null;
    }
    return { f, n: list.length };
  };
  const front = fit(look), left = fit((look + 3) % 4), right = fit((look + 1) % 4), top = fit(4), bottom = fit(5);
  if (!front || !left || !right || !top || !bottom) return null;
  const meet = (a, b) => { const r = solveLinear([[front.f[0] - a.f[0], front.f[1] - a.f[1]], [front.f[0] - b.f[0], front.f[1] - b.f[1]]], [a.f[2] - front.f[2], b.f[2] - front.f[2]]); return r && [r[0] + 0.5, r[1] + 0.5]; };
  const c = [meet(left, top), meet(right, top), meet(right, bottom), meet(left, bottom)];
  return c.every((p) => p && p[0] > -0.6 && p[0] < 1.6 && p[1] > -0.6 && p[1] < 1.6) ? c : null;
}

/**
 * shots: [{ w, h, depth, k, e }] from the network. Returns for every photo the direction it looks in
 * (0 = like the first photo, 1 = a quarter turn to the right ...) and the corners of the wall there:
 * [[x, y] x4] top left, top right, bottom right, bottom left, in photo fractions. Null if no room is recognised.
 */
export function findRoom(shots) {
  const cams = shots.map(camera), step = max(3, round(shots[0].w / 150)), points = shots.flatMap((s, i) => surfels(s, cams[i], step));
  if (points.length < 500) return null;
  const up = settle(points, [0, 1, 2].map((i) => cams.reduce((s, c) => s + c.up[i], 0)), 25);
  // Walls of a room are square to each other: their directions agree after every quarter turn.
  const flat = unit(cross(up, cross(cams[0].forward, up))), side = unit(cross(flat, up));
  const turn = (v) => atan2(dot(v, side), dot(v, flat));
  let c4 = 0, s4 = 0, yaw = 0;
  const upright = points.filter((q) => abs(dot(q.n, up)) < 0.3);
  for (const q of upright) { const t = turn(q.n) * 4; c4 += cos(t) * q.a; s4 += sin(t) * q.a; }
  yaw = atan2(s4, c4) / 4;
  for (const lim of [0.35, 0.2, 0.12]) { let s = 0, n = 0; for (const q of upright) { const d = turn(q.n) - yaw, r = d - round(d / (PI / 2)) * (PI / 2); if (abs(r) < lim) { s += r * q.a; n += q.a; } } if (n) yaw += s / n; }
  const ahead = [0, 1, 2].map((i) => flat[i] * cos(yaw) + side[i] * sin(yaw)), right = [0, 1, 2].map((i) => side[i] * cos(yaw) - flat[i] * sin(yaw));
  // Four walls in the order you meet them turning right, then ceiling and floor.
  const axes = [ahead, right, ahead.map((v) => -v), right.map((v) => -v), up, up.map((v) => -v)];
  const reach = axes.map((a) => points.map((q) => dot(q.p, a)).sort((x, y) => x - y)[floor(points.length * 0.97)]), size = [reach[0] + reach[2], reach[1] + reach[3], reach[4] + reach[5]];
  const planes = axes.map((a, i) => wallAt(points.filter((q) => dot(q.n, a) < -0.9).map((q) => [dot(q.p, a), q.a]), size[i < 4 ? i % 2 : 2]));
  if (!planes[4] || !planes[5] || planes.slice(0, 4).filter(Boolean).length < 3) return null;
  planes.forEach((p, i) => { if (!p) planes[i] = { at: reach[i], share: 0 }; });
  const spot = (i, s, c) => { // wall i, its left or right edge, ceiling or floor
    const n = (i + (s ? 1 : 3)) % 4, v = c ? 4 : 5; return [0, 1, 2].map((k) => axes[i][k] * planes[i].at + axes[n][k] * planes[n].at + axes[v][k] * planes[v].at);
  };
  const looks = cams.map((c) => { const f = [dot(c.forward, ahead), dot(c.forward, right)]; return ((round(atan2(f[1], f[0]) / (PI / 2)) % 4) + 4) % 4; });
  const corners = looks.map((i, n) => creases(shots[n], cams[n], axes, planes, i, max(...size)) ?? [spot(i, 0, 1), spot(i, 1, 1), spot(i, 1, 0), spot(i, 0, 0)].map((c) => cams[n].project(c)?.slice(0, 2)));
  const [w, l, h] = [planes[1].at + planes[3].at, planes[0].at + planes[2].at, planes[4].at + planes[5].at];
  if (!(w > 0 && l > 0 && h > 0)) return null;
  // Every camera in the frame of the room, with its height as the unit.
  const poses = cams.map((c, i) => {
    const f = [dot(c.forward, ahead), dot(c.forward, right), dot(c.forward, up)], pos = [(dot(c.centre, right) + planes[3].at) / h, (dot(c.centre, up) + planes[5].at) / h, (planes[0].at - dot(c.centre, ahead)) / h];
    return { pos, yaw: atan2(f[1], f[0]), pitch: Math.asin(max(-1, min(1, f[2]))), roll: 0, focal: shots[i].k[0] / shots[i].w };
  });
  return { looks, corners, poses, size: { w, l, h } };
}

// Points spread evenly over the photo: [u, v, 1 / depth], depth in units of its own middle (`unit`: what 1 / depth was divided by).
export function spread(s, NX = 40) {
  const NY = round((NX * s.h) / s.w), list = [];
  for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++) { const u = (x + 0.5) / NX, v = (y + 0.5) / NY, z = s.depth[min(s.h - 1, floor(v * s.h)) * s.w + min(s.w - 1, floor(u * s.w))]; if (z > 0) list.push([u, v, 1 / z]); }
  const mid = list.map((q) => q[2]).sort((a, b) => a - b)[list.length >> 1]; for (const q of list) q[2] /= mid; list.unit = mid; return list;
}

// The points as plain numbers: [u - 0.5, v - 0.5, 1 / depth] one after the other.
const flats = new WeakMap(), flatOf = (list) => { let p = flats.get(list); if (!p) { p = new Float64Array(list.length * 3); list.forEach(([u, v, d], m) => { p[m * 3] = u - 0.5; p[m * 3 + 1] = v - 0.5; p[m * 3 + 2] = d; }); flats.set(list, p); } return p; };

/**
 * How the network's 1/depth differs from the bare room `wall` (1/depth of the walls at the same points), after the best
 * scale and tilt. Furniture is nearer than the walls and stops counting. `keep`: weights from before, for one plain step.
 */
export function flatten(list, wall, sigma, keep = null) {
  const n = list.length, p = flatOf(list), weights = keep ?? new Float64Array(n).fill(1), hold = n * TILT, near = 1 / sigma ** 2, far = near / 1.8 ** 2; let f = null;
  for (let it = 0; it < (keep ? 1 : 6); it++) {
    let ww = 0, wx = 0, wy = 0, w1 = 0, xx = 0, xy = 0, x1 = 0, yy = 0, y1 = 0, one = 0, bw = 0, bx = 0, by = 0, b1 = 0;
    for (let m = 0, j = 0; m < n; m++, j += 3) {
      const x = p[j], y = p[j + 1], d = p[j + 2], w = wall[m], k = weights[m] / (d * d), kw = k * w, kx = k * x, ky = k * y;
      ww += kw * w; wx += kw * x; wy += kw * y; w1 += kw; xx += kx * x; xy += kx * y; x1 += kx; yy += ky * y; y1 += ky; one += k; bw += kw * d; bx += kx * d; by += ky * d; b1 += k * d;
    }
    f = solveLinear([[ww, wx, wy, w1], [wx, xx + hold, xy, x1], [wy, xy, yy + hold, y1], [w1, x1, y1, one + hold]], [bw, bx, by, b1]); if (!f || !(f[0] > 0)) return null;
    if (!keep) for (let m = 0, j = 0, [a, b, c, g] = f; m < n; m++, j += 3) { const e = p[j + 2] / max(1e-6, a * wall[m] + b * p[j] + c * p[j + 1] + g) - 1, s = e > 0 ? near : far, q = 1 + e * e * s; weights[m] = 1 / (q * q); }
  }
  return { f, weights };
}

// 1 / depth of the bare room at the points of `list`.
let rays = new Float64Array(0);
export function bareDepth(v, list, D, out = new Float64Array(list.length)) {
  const { f, r, u } = basis(v.yaw, v.pitch, v.roll), n = list.length, p = flatOf(list), F = v.focal, G = v.focal * v.aspect, [f0, f1, f2] = f, [r0, r1, r2] = r, [u0, u1, u2] = u; if (rays.length !== n * 3) rays = new Float64Array(n * 3);
  // Along this direction one step is one metre of depth, so the distance along it is the depth.
  for (let j = 0; j < rays.length; j += 3) { const a = p[j] / F, b = -p[j + 1] / G; rays[j] = f0 + r0 * a + u0 * b; rays[j + 1] = f1 + r1 * a + u1 * b; rays[j + 2] = f2 + r2 * a + u2 * b; }
  raysToRoom(v.pos, rays, D, out); for (let m = 0; m < n; m++) out[m] = 1 / out[m];
  return out;
}

/**
 * Fits one box and all cameras to everything the photos show at once. Per shot: `focal` is the real lens (photo
 * widths) or null, `facing` the direction found from straight lines (edges.js) or null. Depth from the network is
 * trusted only up to what a wrong lens can do to it: along every ray, 1/depth may be scaled and tilted, which keeps
 * flat things flat. Furniture is nearer than the walls and simply stops counting. Height is 1.
 * `trust`: start from the places of the cameras in `found`, not from the corners; null where both say the same.
 * `room` given: its size and shape are known already and only the cameras are looked for, starting from `from` (views).
 */
const TRUST = 6; // what depth counts against edges: a patterned wall has edges everywhere, so edges alone could settle on the wrong ones
const TILT = 0.01, PULL = 5; // how firmly depth may not be tilted, and how firmly cameras stay where depth put them
export function fitRoom(shots, found, { room: given = null, from = null, trust = false } = {}) {
  const NX = 40, h = 1, rounds = from ? [0.05, 0.025] : [0.12, 0.07, 0.04, 0.025, 0.025], walls = found.looks.map((i) => WALLS[i]), out = [0, 0, 0];
  const samples = shots.map((s) => ({ aspect: s.w / s.h, list: spread(s, NX) }));
  const dims = given ?? { w: found.size.w / found.size.h, l: found.size.l / found.size.h, h }; let apart = false;
  // `trust`: start where the network put the cameras. Only worth it where the corners say something else.
  if (trust) { apart = shots.some((s, i) => { const v = solvePhoto({ wall: walls[i], corners: found.corners[i], dims, aspect: samples[i].aspect, focal: s.focal ?? s.facing?.focal }).view; return Math.hypot(...v.pos.map((x, c) => x - found.poses[i].pos[c])) > 0.25; }); if (!apart) return null; }
  const inside = (v, size) => min(size - 0.04, max(0.04, v));
  const start = from ?? shots.map((s, i) => {
    if (given || (trust && apart)) { const v = found.poses[i], k = [dims.w / (found.size.w / found.size.h), 1, dims.l / (found.size.l / found.size.h)]; return { ...v, pos: v.pos.map((x, c) => x * k[c]), ...s.facing, focal: s.focal ?? s.facing?.focal ?? v.focal }; }
    const v = solvePhoto({ wall: walls[i], corners: found.corners[i], dims, aspect: samples[i].aspect, focal: s.focal ?? s.facing?.focal }).view; return { ...v, ...s.facing }; });
  let p = [Math.log(dims.w), Math.log(dims.l), ...start.flatMap((v) => [inside(v.pos[0], dims.w), min(0.8, max(0.25, v.pos[1])), inside(v.pos[2], dims.l), v.yaw, v.pitch, v.roll, 0])];
  const N = 7, at = (i) => 2 + i * N, room = (q) => given ?? { w: Math.exp(q[0]), l: Math.exp(q[1]), h };
  const viewOf = (q, i) => { const a = at(i); return perspectiveView({ pos: q.slice(a, a + 3), yaw: q[a + 3], pitch: q[a + 4], roll: q[a + 5], focal: start[i].focal * Math.exp(q[a + 6]), aspect: samples[i].aspect }); };
  // For one photo: how the network's 1/depth differs from the bare room, after the best scale and tilt.
  const compare = (q, i, sigma, keep) => {
    const v = viewOf(q, i), D = room(q), { list } = samples[i], n = list.length, wall = new Float64Array(n), stiff = Math.sqrt(n * TILT);
    if (!(v.pos[0] > 0.02 && v.pos[0] < D.w - 0.02 && v.pos[1] > 0.02 && v.pos[1] < h - 0.02 && v.pos[2] > 0.02 && v.pos[2] < D.l - 0.02) || (D.outline && !insideRoom(v.pos[0], v.pos[2], D))) return null;
    bareDepth(v, list, D, wall);
    const flat = flatten(list, wall, sigma, keep); if (!flat) return null; const { f, weights } = flat;
    const err = new Float64Array(n); for (let m = 0; m < n; m++) { const [x, y, d] = list[m]; err[m] = Math.sqrt(weights[m]) * ((f[0] * wall[m] + f[1] * (x - 0.5) + f[2] * (y - 0.5) + f[3]) / d - 1); }
    return { err, weights, f, tilt: f.slice(1).map((t) => t * stiff) };
  };
  /**
   * The last step. Depth is right to a few percent; the lines of the room are right to the pixel. Every
   * crease of the box should lie on an edge of the photo that runs the same way. The size of the room is tried
   * on a grid, and each camera looks for its own best place in it.
   */
  function snap() {
    const D0 = room(p), eyes = shots.map((s, i) => {
      const v = viewOf(p, i), c = compare(p, i, 0.04), a = samples[i].aspect; return { v, a, f: c.f, maps: edgeMaps(s.edges, v), axes: basis(v.yaw, v.pitch, v.roll) };
    });
    // Does the photo see the bare room at this point, or is a cupboard in the way?
    for (const [i, e] of eyes.entries()) { const l = samples[i].list, W = 40, H = round(W / e.a), wall = bareDepth(e.v, l, D0); e.see = new Float32Array(W * H); l.forEach(([x, y, d], m) => { const k = d / (e.f[0] * wall[m] + e.f[1] * (x - 0.5) + e.f[2] * (y - 0.5) + e.f[3]) - 1; e.see[floor(y * H) * W + floor(x * W)] = k < 0.14 ? 1 : max(0.05, 1 - (k - 0.14) * 6); }); e.sw = W; e.sh = H; }
    const score = (e, D, pos, sigma) => {
      const { f, r, u } = e.axes, F = e.v.focal, G = F * e.a, k = 0.5 / sigma ** 2, d = [0, 0, 0]; let sum = 0;
      const crease = (axis, a, b) => {
        let hit = 0, seen = 0; const N = sigma > 0.012 ? 14 : 24, m = e.maps[axis], ax = a[0] - pos[0], ay = a[1] - pos[1], az = a[2] - pos[2], bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
        const z0 = f[0] * ax + f[1] * ay + f[2] * az, z1 = f[0] * bx + f[1] * by + f[2] * bz, x0 = r[0] * ax + r[1] * ay + r[2] * az, x1 = r[0] * bx + r[1] * by + r[2] * bz, y0 = u[0] * ax + u[1] * ay + u[2] * az, y1 = u[0] * bx + u[1] * by + u[2] * bz;
        for (let i = 0; i < N; i++) {
          const t = (i + 0.5) / N, z = z0 + z1 * t; if (z < 1e-3) continue; const p = 0.5 + (F * (x0 + x1 * t)) / z, q = 0.5 - (G * (y0 + y1 * t)) / z; if (!(p >= 0 && p < 1 && q >= 0 && q < 1)) continue;
          if (D.outline) { d[0] = ax + bx * t; d[1] = ay + by * t; d[2] = az + bz * t; if (rayToRoom(pos, d, D) < 0.98) continue; } // behind another wall
          const w = e.see[floor(q * e.sh) * e.sw + floor(p * e.sw)], o = m.data[floor(q * m.h) * m.w + floor(p * m.w)];
          hit += w * Math.exp(-o * o * k); seen += w;
        }
        // A crease of which only a little is visible proves little.
        if (seen > 0) sum += (hit / seen) * min(1, seen / (N * 0.5));
      };
      for (const e of wallsOf(D)) {
        crease(1, [e.x, 0, e.z], [e.x, h, e.z]); const axis = abs(e.dz) < e.len * 0.01 ? 0 : abs(e.dx) < e.len * 0.01 ? 2 : -1;
        if (axis >= 0) for (const Y of [0, h]) crease(axis, [e.x, Y, e.z], [e.x + e.dx, Y, e.z + e.dz]);
      }
      return sum;
    };
    const place = (e, D, from, sigma, sizes) => {
      const cost = (q) => (q[0] < 0.03 || q[0] > D.w - 0.03 || q[2] < 0.03 || q[2] > D.l - 0.03 || q[1] < 0.2 || q[1] > 0.85 || (D.outline && !insideRoom(q[0], q[2], D)) ? -9 : score(e, D, q, sigma) - ((q[0] / D.w - e.v.pos[0] / D0.w) ** 2 * D.w ** 2 + (q[1] - e.v.pos[1]) ** 2 + (q[2] / D.l - e.v.pos[2] / D0.l) ** 2 * D.l ** 2) * PULL);
      let q = from, s = cost(q);
      for (const size of sizes) for (let go = true, n = 0; go && n < 12; n++) { go = false; for (let i = 0; i < 3; i++) for (const d of [-size, size]) { const t = [...q]; t[i] += d; const c = cost(t); if (c > s) { s = c; q = t; go = true; } } }
      return { s, q };
    };
    // How much of what the network saw agrees with camera i standing at `pos` in a room of size D (0 to 1).
    const agree = (i, D, pos) => { const q = [...p]; q[0] = Math.log(D.w); q[1] = Math.log(D.l); q.splice(at(i), 3, ...pos); const c = compare(q, i, 0.04); return c ? c.weights.reduce((t, x) => t + x, 0) / c.weights.length : 0; };
    let best = null; const wide = given ? 0 : 6, fine = given ? 0 : 2;
    for (let a = -wide; a <= wide; a++) for (let b = -wide; b <= wide; b++) {
      const D = given ?? { w: D0.w * 1.03 ** a, l: D0.l * 1.03 ** b, h }, got = eyes.map((e) => place(e, D, [(e.v.pos[0] / D0.w) * D.w, e.v.pos[1], (e.v.pos[2] / D0.l) * D.l], 0.015, [0.08, 0.04, 0.02])), s = got.reduce((t, g, i) => t + g.s + agree(i, D, g.q) * TRUST, 0) - (a * a + b * b) * 0.01;
      if (!best || s > best.s) best = { s, D, got };
    }
    // The edge of a desk can pass for the edge of the floor. Try other heights, and let depth have a say in which one is right.
    best.got = best.got.map((g, i) => {
      let top = null; for (const up of [0, -0.08, 0.08, -0.16, 0.16]) {
        const o = place(eyes[i], best.D, [g.q[0], min(0.84, max(0.21, g.q[1] + up)), g.q[2]], 0.01, [0.02, 0.01]), s = o.s + agree(i, best.D, o.q) * TRUST; if (!top || s > top.s) top = { s, o };
      }
      return top.o;
    });
    for (const [k, sigma] of [[0.012, 0.008], [0.006, 0.006], [0.003, 0.005]]) {
      const base = best; best = null;
      for (let a = -fine; a <= fine; a++) for (let b = -fine; b <= fine; b++) { const D = given ?? { w: base.D.w * (1 + a * k), l: base.D.l * (1 + b * k), h }, got = eyes.map((e, i) => place(e, D, base.got[i].q, sigma, [0.01, 0.004])), s = got.reduce((t, g) => t + g.s, 0); if (!best || s > best.s) best = { s, D, got }; }
    }
    p[0] = Math.log(best.D.w); p[1] = Math.log(best.D.l); best.got.forEach((g, i) => p.splice(at(i), 3, ...g.q)); match = best.got.reduce((t, g, i) => t + g.s + agree(i, best.D, g.q) * TRUST, 0);
  }
  for (const sigma of rounds) {
    const weights = shots.map((_, i) => compare(p, i, sigma)?.weights); if (weights.some((x) => !x)) return null;
    const one = (q, i) => {
      const c = compare(q, i, sigma, weights[i]), a = at(i), firm = shots[i].facing ? 25 : 0; if (!c) return null; const r = [...c.err, ...c.tilt];
      r.push(q[a + 6] * (shots[i].focal ? 60 : firm ? 12 : 2), q[a + 5] * 2, q[a + 1] - 0.52);
      if (firm) r.push((q[a + 3] - shots[i].facing.yaw) * firm, (q[a + 4] - shots[i].facing.pitch) * firm, (q[a + 5] - shots[i].facing.roll) * firm);
      return r;
    };
    // A camera that did not move sees what it saw before: most of the work of the slope calculation is saved.
    const last = shots.map(() => []), cost = (q) => {
      const r = []; for (let i = 0; i < shots.length; i++) {
        const key = [q[0], q[1], ...q.slice(at(i), at(i) + N)]; let c = last[i].find((l) => l.key.every((v, k) => v === key[k])); if (!c) { c = { key, r: one(q, i) }; last[i] = [c, ...last[i].slice(0, 1)]; }
        if (!c.r) return null; for (const e of c.r) r.push(e);
      }
      return r;
    };
    const size = cost(p)?.length; if (!size) return null;
    p = levenbergMarquardt((q) => cost(q) ?? new Array(size).fill(1), p, { iterations: 10 }).p;
  }
  let match = 0; if (shots.every((s) => s.edges && s.facing)) snap();
  const D = room(p), views = shots.map((_, i) => viewOf(p, i));
  const corners = views.map((v, i) => wallCorners(walls[i], D).map((c) => { v.project(...c, out); return [out[0], out[1]]; }));
  const share = shots.map((_, i) => { const c = compare(p, i, rounds.at(-1)); return c ? c.weights.reduce((s, x) => s + x, 0) / c.weights.length : 0; });
  return { dims: D, views, corners, share, walls, score: match };
}
