// A room measured by an iPhone with LiDAR (the app in ios/) becomes what the builder understands: the shape of the floor, and
// photos that know where they were taken and how far away everything in them is. The phone sends its measurements as they are;
// all reasoning is here, where it can be tested and improved without a new version of the app.
//
// raw: { walls, floors, doors, windows, openings: [{ m, w, h, corners }], objects: [{ kind, m, size }], shots: [{ m, k, w, h, sharp }] }
// m: 4 x 4 matrices, column by column, from the thing's own space into the world of the phone (metres, y up, a camera looks
// along -z). corners: world points. k: [fx, fy, cx, cy] in pixels of the picture, which always lies on its side (w > h).
import { roomFrom } from '../recon/shape.js';
import { soundOutline, wallsOf, rayToRoom, lastHit, insideRoom, surfacesOf, surface, pointOn } from '../recon/room.js';
import { perspectiveView } from '../recon/views.js';
import { solveLinear } from '../recon/solve.js';

const { abs, atan2, asin, cos, sin, hypot, max, min, round, PI } = Math, QUARTER = PI / 2;
const at = (m) => [m[12], m[13], m[14]], cross = (a, b) => a[0] * b[1] - a[1] * b[0];
// The middle value when every value counts as much as its weight.
function middle(list) { const s = list.filter(([v, k]) => Number.isFinite(v) && k > 0).sort((a, b) => a[0] - b[0]), half = s.reduce((n, [, k]) => n + k, 0) / 2; let n = 0; for (const [v, k] of s) if ((n += k) >= half) return v; return null; }

// ---- the shape of the floor -------------------------------------------------------------------------

// Walls in any order become one closed line. The phone usually sends the floor as well; this is for when it does not.
function chain(walls) {
  const left = walls.map(({ m, w }) => { const [x, , z] = at(m), d = [m[0] * w / 2, m[2] * w / 2]; return [[x - d[0], z - d[1]], [x + d[0], z + d[1]]]; }); if (left.length < 3) return null;
  const path = [...left.shift()];
  while (left.length) {
    const end = path.at(-1); let best = null; left.forEach((s, i) => s.forEach((p, k) => { const g = hypot(p[0] - end[0], p[1] - end[1]); if (!best || g < best.g) best = { g, i, k }; })); if (best.g > 1.2) break; // the rest belongs to something else
    const [s] = left.splice(best.i, 1), a = path.at(-2), near = s[best.k], far = s[1 - best.k], u = [end[0] - a[0], end[1] - a[1]], v = [far[0] - near[0], far[1] - near[1]], c = cross(u, v);
    // Two walls meet where their lines cross.
    if (abs(c) > 0.3 * hypot(...u) * hypot(...v)) { const t = cross([near[0] - a[0], near[1] - a[1]], v) / c; path[path.length - 1] = [a[0] + u[0] * t, a[1] + u[1] * t]; } else if (best.g > 0.05) path.push(near);
    path.push(far);
  }
  const [a, b] = path, [y, z] = path.slice(-2), u = [b[0] - a[0], b[1] - a[1]], v = [z[0] - y[0], z[1] - y[1]], c = cross(u, v);
  if (hypot(z[0] - a[0], z[1] - a[1]) < 1.2) { if (abs(c) > 0.3 * hypot(...u) * hypot(...v)) { const t = cross([y[0] - a[0], y[1] - a[1]], v) / c; path[0] = [a[0] + u[0] * t, a[1] + u[1] * t]; } path.pop(); }
  return path;
}

/** Straightens a measured floor: no tiny edges, and what is almost square is square. Points clockwise on the plan, any position. */
export function tidy(points, near = 0.05) {
  let p = points.map((q) => [...q]); const area = (l) => l.reduce((s, q, i) => s + cross(q, l[(i + 1) % l.length]), 0) / 2; if (area(p) < 0) p.reverse();
  for (let go = true; go && p.length > 3;) {
    go = false; for (let i = 0; i < p.length && p.length > 3; i++) {
      const a = p[(i + p.length - 1) % p.length], q = p[i], b = p[(i + 1) % p.length], n = hypot(b[0] - a[0], b[1] - a[1]);
      if (hypot(b[0] - q[0], b[1] - q[1]) < near) { p[(i + 1) % p.length] = [(q[0] + b[0]) / 2, (q[1] + b[1]) / 2]; p.splice(i, 1); go = true; break; }
      if (n < 1e-6 || abs(cross([b[0] - a[0], b[1] - a[1]], [q[0] - a[0], q[1] - a[1]])) / n < near * 0.6) { p.splice(i, 1); go = true; break; }
    }
  }
  const edges = p.map((q, i) => { const b = p[(i + 1) % p.length], d = [b[0] - q[0], b[1] - q[1]], len = hypot(...d); return { mid: [(q[0] + b[0]) / 2, (q[1] + b[1]) / 2], len, turn: atan2(d[1], d[0]) }; });
  // Most walls agree on one direction or its quarter turns.
  let c = 0, s = 0; for (const e of edges) { c += e.len * cos(4 * e.turn); s += e.len * sin(4 * e.turn); } const main = atan2(s, c) / 4;
  for (const e of edges) { const off = e.turn - main, q = round(off / QUARTER) * QUARTER; e.turn = abs(off - q) < (e.len < 0.6 ? 0.21 : 0.09) ? main + q : e.turn; e.dir = [cos(e.turn), sin(e.turn)]; }
  const straight = edges.map((e, i) => { const b = edges[(i + edges.length - 1) % edges.length], k = cross(b.dir, e.dir); if (abs(k) < 0.12) return p[i]; const t = cross([e.mid[0] - b.mid[0], e.mid[1] - b.mid[1]], e.dir) / k; return [b.mid[0] + b.dir[0] * t, b.mid[1] + b.dir[1] * t]; });
  const fine = straight.every((q, i) => hypot(q[0] - p[i][0], q[1] - p[i][1]) < 0.3);
  return { points: fine ? straight : p, main };
}

/**
 * The room from what the phone measured: { dims, spin, move, floor }. A world point (x, y, z) lies in the room at
 * turned(x, z) + move and at the height y - floor. The first photo looks at wall A.
 */
export function measured(raw) {
  const walls = (raw.walls ?? []).filter((q) => q.w > 0.05 && q.h > 0.3), flat = (raw.floors ?? []).map((f) => (f.corners ?? []).map(([x, , z]) => [x, z])).filter((p) => p.length > 2);
  const size = (p) => abs(p.reduce((s, q, i) => s + cross(q, p[(i + 1) % p.length]), 0) / 2), ground = flat.sort((a, b) => size(b) - size(a))[0];
  if (walls.length < 3) return null; const floor = middle(walls.map((q) => [at(q.m)[1] - q.h / 2, q.w])), h = middle(walls.map((q) => [q.h, q.w]));
  const first = raw.shots?.[0]?.m, ahead = first ? [-first[8], -first[10]] : [0, -1];
  for (const points of [ground, chain(walls)]) {
    if (!points || size(points) < 1) continue;
    const { points: p, main } = tidy(points); let spin = -main; const turned = ([x, z], a) => [x * cos(a) - z * sin(a), x * sin(a) + z * cos(a)];
    const best = [0, 1, 2, 3].map((k) => [k, -turned(ahead, spin + k * QUARTER)[1]]).sort((a, b) => b[1] - a[1])[0][0]; spin += best * QUARTER;
    const r = roomFrom(p.map((q) => turned(q, spin)), h); if (!r || (r.outline && !soundOutline(r.outline, 0.045)) || r.w > 30 || r.l > 30 || h < 1.6 || h > 12) continue;
    const { shift, ...dims } = r; return { dims: clean(dims), spin, move: shift, floor };
  }
  return null;
}
const clean = ({ w, l, h, outline }) => { const r = (v) => max(0, round(v * 1000) / 1000); return { w: r(w), l: r(l), h: r(h), ...(outline && { outline: outline.map((q) => q.map(r)) }) }; };

// ---- where every photo was taken --------------------------------------------------------------------

/**
 * One photo in the room: its camera, how the picture must be turned to stand upright (quarter turns to the right), and which
 * part of the turned picture to keep, so that the camera looks exactly through its middle: [left, top, width, height] of 1.
 */
export function cameraOf({ m, k: [fx, fy, cx, cy], w, h }, { spin, move, floor }) {
  const c = cos(spin), s = sin(spin), way = (i) => [m[i] * c - m[i + 2] * s, m[i + 1], m[i] * s + m[i + 2] * c], neg = (v) => v.map((q) => -q);
  const right = way(0), up = way(4), f = neg(way(8)), p = way(12), pos = [p[0] + move[0], p[1] - floor, p[2] + move[1]];
  // Turned to the right, what pointed up points right, and what pointed left points up.
  const ways = [[right, up], [up, neg(right)], [neg(right), neg(up)], [neg(up), right]], turn = [0, 1, 2, 3].sort((a, b) => ways[b][1][1] - ways[a][1][1])[0], [r, u] = ways[turn];
  const [W, H, x, y, F, G] = [[w, h, cx, cy, fx, fy], [h, w, h - cy, cx, fy, fx], [w, h, w - cx, h - cy, fx, fy], [h, w, cy, w - cx, fy, fx]][turn], a = min(x, W - x), b = min(y, H - y);
  const yaw = atan2(f[0], -f[2]), pitch = asin(max(-1, min(1, f[1]))), r0 = [cos(yaw), 0, sin(yaw)], u0 = [-sin(yaw) * sin(pitch), cos(pitch), cos(yaw) * sin(pitch)], dot = (q, v) => q[0] * v[0] + q[1] * v[1] + q[2] * v[2];
  return { view: perspectiveView({ pos, yaw, pitch, roll: atan2(-dot(r, u0), dot(r, r0)), focal: (F + G) / 2 / (2 * a), aspect: a / b }), turn, keep: [(x - a) / W, (y - b) / H, (2 * a) / W, (2 * b) / H] };
}

/** The distances that belong to the photo, turned and cut the same way. mm: whole millimetres, 0 = nothing measured. */
export function depthOf({ mm, w, h }, { turn, keep }) {
  const W = turn % 2 ? h : w, H = turn % 2 ? w : h, x0 = round(keep[0] * W), y0 = round(keep[1] * H), nw = min(W - x0, round(keep[2] * W)), nh = min(H - y0, round(keep[3] * H)), depth = new Float32Array(nw * nh);
  for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) { const X = x + x0, Y = y + y0, [a, b] = [[X, Y], [Y, h - 1 - X], [w - 1 - X, h - 1 - Y], [w - 1 - Y, X]][turn]; depth[y * nw + x] = mm[b * w + a] / 1000; }
  return { w: nw, h: nh, depth, metric: true };
}

/**
 * The phone loses a few centimetres while you walk. Walls, floor and ceiling do not move, so every photo is shifted and
 * turned a little until the walls it measured lie on the walls of the room. What it cannot know stays as it was.
 */
export function settled(view, seen, dims) {
  const walls = wallsOf(dims), { w, h, depth } = seen, step = max(1, round(Math.sqrt((w * h) / 2400))), rays = []; let v = view;
  for (let y = step >> 1; y < h; y += step) for (let x = step >> 1; x < w; x += step) { const z = depth[y * w + x]; if (z > 0.2 && z < 6) rays.push([(x + 0.5) / w, (y + 0.5) / h, z]); }
  if (rays.length < 200) return view;
  for (const reach of [0.3, 0.2, 0.12, 0.08, 0.06, 0.06]) {
    if (!insideRoom(v.pos[0], v.pos[2], dims)) return view;
    const f = v.ray(0.5, 0.5), M = [0, 1, 2, 3].map(() => [0, 0, 0, 0]), b = [0, 0, 0, 0];
    for (const [s, t, z] of rays) {
      const d = v.ray(s, t), far = z / (d[0] * f[0] + d[1] * f[1] + d[2] * f[2]); rayToRoom(v.pos, d, dims); const k = lastHit(), e = walls[k - 2], q = d.map((c) => c * far);
      const n = k === 0 ? [0, 1, 0] : k === 1 ? [0, -1, 0] : [e.nx, 0, e.nz], o = k === 0 ? 0 : k === 1 ? dims.h : 0, gap = k < 2 ? n[1] * (v.pos[1] + q[1] - o) : n[0] * (v.pos[0] + q[0] - e.x) + n[2] * (v.pos[2] + q[2] - e.z);
      if (abs(gap) > reach) continue; const weight = (1 - (gap / reach) ** 2) ** 2 / (1 + (far / 3) ** 2), g = [n[0], n[1], n[2], n[0] * -q[2] + n[2] * q[0]]; // yaw turns (x, z) to (-z, x)
      for (let i = 0; i < 4; i++) { b[i] -= g[i] * gap * weight; for (let j = 0; j < 4; j++) M[i][j] += g[i] * g[j] * weight; }
    }
    const hold = rays.length * 0.004; for (let i = 0; i < 4; i++) M[i][i] += hold; const x = solveLinear(M, b); if (!x) return view;
    v = perspectiveView({ ...v, pos: [v.pos[0] + x[0], v.pos[1] + x[1], v.pos[2] + x[2]], yaw: v.yaw + x[3] });
  }
  // A big jump means that something else was taken for a wall.
  return hypot(...v.pos.map((q, i) => q - view.pos[i])) < 0.3 && abs(v.yaw - view.yaw) < 0.07 && insideRoom(v.pos[0], v.pos[2], dims) ? v : view;
}

// ---- which photos are worth keeping -----------------------------------------------------------------

// What stands in the room, as spots a hand's breadth or two apart, each with the side it turns to us. The laser has measured it all.
function bodies(shots, dims) {
  const found = new Map(), walls = wallsOf(dims);
  for (const { view, seen: { w, h, depth } } of shots) {
    const f = view.ray(0.5, 0.5), spot = (x, y) => { const z = depth[y * w + x]; if (!(z > 0.3 && z < 4.5)) return null; const d = view.ray((x + 0.5) / w, (y + 0.5) / h), t = z / (d[0] * f[0] + d[1] * f[1] + d[2] * f[2]); return [view.pos[0] + d[0] * t, view.pos[1] + d[1] * t, view.pos[2] + d[2] * t]; };
    for (let y = 4; y < h - 4; y += 7) for (let x = 4; x < w - 4; x += 7) {
      const p = spot(x, y); if (!p || p[1] < 0.12 || p[1] > dims.h - 0.3 || walls.some((e) => (p[0] - e.x) * e.nx + (p[2] - e.z) * e.nz < 0.18 && abs((p[0] - e.x) * e.dx + (p[2] - e.z) * e.dz) <= e.len * e.len)) continue;
      const a = spot(x + 3, y), b = spot(x, y + 3); if (!a || !b) continue; const u = a.map((v, i) => v - p[i]), v = b.map((q, i) => q - p[i]); if (hypot(...u) > 0.25 || hypot(...v) > 0.25) continue; // an edge lies between them
      const n = [v[1] * u[2] - v[2] * u[1], v[2] * u[0] - v[0] * u[2], v[0] * u[1] - v[1] * u[0]], l = hypot(...n); if (l < 1e-7) continue;
      const key = [...p.map((q) => round(q / 0.2)), ...n.map((q) => round(q / l))].join(), s = found.get(key); if (s) s.count++; else found.set(key, { p, n: n.map((q) => q / l), body: true, count: 1 });
    }
  }
  return [...found.values()].filter((s) => s.count > 1);
}

/** shots: [{ view, seen, sharp }]. The numbers of the best `most` photos: together they show every part of the room as close, straight and sharp as possible. */
export function chosen(shots, dims, most = 10) {
  const spots = []; for (const name of surfacesOf(dims)) { const f = surface(name, dims), nx = max(1, round(f.sw / 0.3)), ny = max(1, round(f.sh / 0.3)); for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { const p = pointOn(f, (x + 0.5) / nx, (y + 0.5) / ny); if (f.n[1] === 0 || insideRoom(p[0], p[2], dims)) spots.push({ p, n: f.n }); } }
  if (shots.some((s) => s.seen.metric)) spots.push(...bodies(shots, dims));
  const sharpest = [...shots].map((s) => s.sharp ?? 1).sort((a, b) => a - b)[shots.length >> 1] || 1, out = [0, 0, 0];
  const worth = shots.map(({ view, seen, sharp = 1 }) => {
    const quality = min(1, 0.35 + 0.65 * (sharp / sharpest)); if (!insideRoom(view.pos[0], view.pos[2], dims)) return new Float32Array(spots.length);
    return Float32Array.from(spots, ({ p, n, body }) => {
      if (!view.project(...p, out)) return 0; const d = p.map((q, i) => q - view.pos[i]), far = hypot(...d), slant = -(d[0] * n[0] + d[1] * n[1] + d[2] * n[2]) / far; if (slant < 0.08 || rayToRoom(view.pos, d.map((q) => q / far), dims) < far * 0.98 - 0.03) return 0;
      const z = seen.depth[min(seen.h - 1, (out[1] * seen.h) | 0) * seen.w + min(seen.w - 1, (out[0] * seen.w) | 0)]; if (body && !(abs(z - out[2]) < 0.12)) return 0; // something else is in front of it
      const open = !z || z > out[2] - 0.2; // something stands in front: it is seen, but not the wall
      const edge = min(1, min(out[0], 1 - out[0], out[1], 1 - out[1]) * 12); return (open ? 1 : 0.35) * quality * edge * min(1, (view.focal * slant * 2.2) / far) ** 0.6;
    });
  });
  const pick = [], have = new Float32Array(spots.length);
  while (pick.length < min(most, shots.length)) {
    let best = -1, gain = 0; worth.forEach((q, i) => { if (pick.includes(i)) return; let g = 0; for (let k = 0; k < q.length; k++) g += max(0, q[k] - have[k]); if (g > gain) { gain = g; best = i; } });
    if (best < 0 || (pick.length >= 4 && gain < spots.length * 0.002)) break; pick.push(best); worth[best].forEach((q, k) => { have[k] = max(have[k], q); });
  }
  return { pick, seen: have.reduce((s, q) => s + (q > 0 ? 1 : 0), 0) / spots.length };
}

// ---- doors, windows and furniture -------------------------------------------------------------------

/** Doors and windows as pieces of the walls, for the plan: [{ kind, a: [x, z], b: [x, z], y0, y1 }]. */
export function openingsOf(raw, { dims, spin, move, floor }) {
  const walls = wallsOf(dims), c = cos(spin), s = sin(spin), out = [];
  for (const [kind, list] of [['door', raw.doors], ['door', raw.openings], ['window', raw.windows]]) for (const { m, w, h } of list ?? []) {
    const x = m[12] * c - m[14] * s + move[0], z = m[12] * s + m[14] * c + move[1], y = m[13] - floor; let best = null;
    for (const e of walls) { const t = ((x - e.x) * e.dx + (z - e.z) * e.dz) / (e.len * e.len), off = abs((x - e.x) * e.nx + (z - e.z) * e.nz); if (t > -0.05 && t < 1.05 && off < 0.35 && (!best || off < best.off)) best = { e, t, off }; }
    if (!best) continue; const { e, t } = best, half = w / 2 / e.len, on = (q) => { const k = max(0, min(1, q)); return [round((e.x + e.dx * k) * 1000) / 1000, round((e.z + e.dz * k) * 1000) / 1000]; }, r = (v) => round(max(0, min(dims.h, v)) * 1000) / 1000;
    if (min(1, t + half) - max(0, t - half) > 0.02) out.push({ kind, a: on(t - half), b: on(t + half), y0: r(y - h / 2), y1: r(y + h / 2) });
  }
  return out;
}

// A phone that kept the distances to itself: then the furniture RoomPlan recognised stands in as plain boxes.
function imagined(view, dims, things) {
  const w = view.aspect > 1 ? 256 : 192, h = round(w / view.aspect), depth = new Float32Array(w * h), f = view.ray(0.5, 0.5), o = view.pos;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const d = view.ray((x + 0.5) / w, (y + 0.5) / h); let t = rayToRoom(o, d, dims);
    for (const { corners: [a, b, , e], y0, y1 } of things) {
      let near = 0.05, far = t; const u = [b[0] - a[0], b[1] - a[1]], v = [e[0] - a[0], e[1] - a[1]], uu = u[0] ** 2 + u[1] ** 2, vv = v[0] ** 2 + v[1] ** 2, p = [o[0] - a[0], o[2] - a[1]];
      for (const [at, by, high] of [[(p[0] * u[0] + p[1] * u[1]) / uu, (d[0] * u[0] + d[2] * u[1]) / uu, 1], [(p[0] * v[0] + p[1] * v[1]) / vv, (d[0] * v[0] + d[2] * v[1]) / vv, 1], [o[1] - y0, d[1], y1 - y0]]) { const k = by || 1e-9, m = -at / k, n = (high - at) / k; near = max(near, min(m, n)); far = min(far, max(m, n)); }
      if (near < far && near > 0.05) t = near;
    }
    depth[y * w + x] = t * (d[0] * f[0] + d[1] * f[1] + d[2] * f[2]);
  }
  return { w, h, depth, metric: true };
}

/** Furniture as upright boxes on the floor plan: [{ kind, corners: [[x, z] x4], y0, y1 }]. */
export function thingsOf(raw, { spin, move, floor }) {
  const c = cos(spin), s = sin(spin);
  return (raw.objects ?? []).map(({ kind, m, size: [w, h, d] }) => ({ kind, y0: m[13] - floor - h / 2, y1: m[13] - floor + h / 2, corners: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => { const x = m[12] + (m[0] * i * w + m[8] * j * d) / 2, z = m[14] + (m[2] * i * w + m[10] * j * d) / 2; return [x * c - z * s + move[0], x * s + z * c + move[1]]; }) }));
}

// ---- all of it ---------------------------------------------------------------------------------------

const PAINT = 20; // photos besides the best ten: they only help to paint walls, floor and ceiling

/**
 * Everything the builder needs from one walk with the phone, or null if it is no room. Pictures are not touched: `shots` tells
 * for each one that is used which it is (`at`), how to turn it and what to keep of it (see cameraOf), where it was taken and
 * how far away everything is. The best ten come first, the rest is marked `extra`.
 */
export function roomOfPhone(raw, most = 10) {
  const frame = measured(raw); if (!frame) return null; const { dims } = frame;
  const things = thingsOf(raw, frame);
  const all = raw.shots.map((s, i) => { const q = cameraOf(s, frame), seen = s.depth ? depthOf(s.depth, q) : imagined(q.view, dims, things); return { at: i, turn: q.turn, keep: q.keep, view: s.depth ? settled(q.view, seen, dims) : q.view, seen, sharp: s.sharp }; }).filter((s) => insideRoom(s.view.pos[0], s.view.pos[2], dims) && s.view.pos[1] < dims.h);
  const { pick, seen } = chosen(all, dims, most); if (pick.length < 4) return null;
  const best = pick.map((i) => all[i]), rest = all.filter((s) => !best.includes(s)), more = chosen(rest, dims, PAINT).pick.map((i) => ({ ...rest[i], extra: true }));
  return { dims, seen, shots: [...best, ...more], openings: openingsOf(raw, frame), things };
}
