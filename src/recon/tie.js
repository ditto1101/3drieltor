// Ties the photos of a room to each other. Two photos that show the same door must put it in the same place on the wall.
// Lines and depth alone leave every camera a hand's breadth off, and then the door is there twice, half see-through. Here
// each wall is drawn from every photo as seen straight ahead, small patches of it are looked up in the other photos, and all
// cameras (and the size of a plain room) move until the patches meet.
import { rayToRoom, insideRoom, surface, wallNames, wallsOf } from './room.js';
import { basis, perspectiveView } from './views.js';
import { spread, flatten, bareDepth } from './align.js';
import { levenbergMarquardt } from './solve.js';

const { max, min, abs, round, floor, hypot, sqrt } = Math;
const RES = 96, HALF = 11, STEP = 9; // wall pictures: pixels per room height, half a patch, distance between patches
const N = 7; // numbers per camera: place, yaw, pitch, roll, lens

// Brightness at half, quarter, ... size, so that a far smaller drawing of a wall does not flicker with fine detail.
function pyramid({ w, h, data }) {
  // Large photos start at half size: finer than that no wall is ever drawn, and memory is short on phones.
  const half = w * h > 1e6 ? 2 : 1, full = w, light = (i) => (data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11) / 255; w = (w / half) | 0; h = (h / half) | 0;
  let d = new Float32Array(w * h); for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { const o = y * half * full + x * half; d[i] = half === 1 ? light(o) : (light(o) + light(o + 1) + light(o + full) + light(o + full + 1)) / 4; }
  const out = [{ w, h, d }];
  while (out.length < 5 && min(w, h) > 60) { const W = w >> 1, H = h >> 1, e = new Float32Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * 2 * w + x * 2; e[y * W + x] = (d[i] + d[i + 1] + d[i + w] + d[i + w + 1]) / 4; } out.push({ w: W, h: H, d: e }); w = W; h = H; d = e; }
  return out;
}

// One wall as this photo shows it, straightened: { d: brightness, ok: seen here }, RES pixels per room height.
function drawWall(eye, view, f, room, W) {
  const H = RES, d = new Float32Array(W * H), ok = new Uint8Array(W * H), q = [0, 0, 0], { pos } = view; let many = 0; if ((pos[0] - f.o[0]) * f.n[0] + (pos[2] - f.o[2]) * f.n[2] < 0.05) return null;
  for (let x = 0; x < W; x++) {
    const a = (x + 0.5) / W, px = f.o[0] + f.s[0] * a, pz = f.o[2] + f.s[2] * a, dx = px - pos[0], dz = pz - pos[2], far = hypot(dx, dz), slant = abs(dx * f.n[0] + dz * f.n[2]) / far; if (slant < 0.17 || (room.outline && rayToRoom(pos, [dx, 0, dz], room) < 0.985)) continue;
    for (let y = 0; y < H; y++) {
      if (!view.project(px, 1 - (y + 0.5) / H, pz, q) || q[0] < 0.004 || q[0] > 0.996 || q[1] < 0.004 || q[1] > 0.996) continue;
      if (eye.near && eye.near(q[0], q[1]) < q[2] * 0.88) continue; // something stands in front
      const scale = (eye.w * view.focal) / q[2] / RES; if (scale * slant < 0.3) continue; // too few pixels to tell anything
      const l = eye.levels[min(eye.levels.length - 1, max(0, round(Math.log2((scale * eye.levels[0].w) / eye.w))))], u = q[0] * l.w - 0.5, v = q[1] * l.h - 0.5, i = min(l.w - 2, max(0, floor(u))), j = min(l.h - 2, max(0, floor(v))), s = min(1, max(0, u - i)), t = min(1, max(0, v - j)), k = j * l.w + i;
      d[y * W + x] = (l.d[k] * (1 - s) + l.d[k + 1] * s) * (1 - t) + (l.d[k + l.w] * (1 - s) + l.d[k + l.w + 1] * s) * t; ok[y * W + x] = 1; many++;
    }
  }
  return many > 900 ? { d, ok } : null;
}
// How many valid pixels any rectangle holds, in four look-ups.
function counts(ok, W, H) { const s = new Uint32Array((W + 1) * (H + 1)); for (let y = 0; y < H; y++) for (let x = 0, row = 0; x < W; x++) { row += ok[y * W + x]; s[(y + 1) * (W + 1) + x + 1] = s[y * (W + 1) + x + 1] + row; } return (x, y, r) => (x < r || y < r || x + r >= W || y + r >= H ? 0 : s[(y + r + 1) * (W + 1) + x + r + 1] - s[(y - r) * (W + 1) + x + r + 1] - s[(y + r + 1) * (W + 1) + x - r] + s[(y - r) * (W + 1) + x - r]); }

// How alike two patches are (1: the same but for brightness and contrast).
function alike(a, b, W, x, y, X, Y, every) {
  let n = 0, sa = 0, sb = 0, aa = 0, bb = 0, ab = 0;
  for (let j = -HALF; j <= HALF; j += every) for (let i = -HALF; i <= HALF; i += every) { const p = (y + j) * W + x + i, q = (Y + j) * W + X + i; if (!a.ok[p] || !b.ok[q]) continue; const u = a.d[p], v = b.d[q]; n++; sa += u; sb += v; aa += u * u; bb += v * v; ab += u * v; }
  if (!n) return -1; const va = aa - (sa * sa) / n, vb = bb - (sb * sb) / n; return va < n * 2e-5 || vb < n * 2e-5 ? -1 : (ab - (sa * sb) / n) / sqrt(va * vb);
}

// Places on wall `f` that photos a and b both show: [{ x, y, X, Y, dirs }] in pixels of the wall picture.
function links(a, b, W, reach) {
  const H = RES, full = (2 * HALF + 1) ** 2, inA = (a.count ??= counts(a.ok, W, H)), inB = (b.count ??= counts(b.ok, W, H)), out = [];
  for (let y = HALF + 1; y < H - HALF - 1; y += STEP) for (let x = HALF + 1; x < W - HALF - 1; x += STEP) {
    if (inA(x, y, HALF) < full * 0.85) continue;
    // Which way does this patch have detail? A plain edge says nothing about sliding along it.
    let xx = 0, xy = 0, yy = 0; for (let j = -HALF; j < HALF; j++) for (let i = -HALF; i < HALF; i++) { const p = (y + j) * W + x + i; if (!a.ok[p] || !a.ok[p + 1] || !a.ok[p + W]) continue; const g = a.d[p + 1] - a.d[p], k = a.d[p + W] - a.d[p]; xx += g * g; xy += g * k; yy += k * k; }
    const m = (xx + yy) / 2, e = sqrt(((xx - yy) / 2) ** 2 + xy * xy), turn = Math.atan2(2 * xy, xx - yy) / 2, much = (l) => l / full / (l / full + 1.2e-4); if (much(m + e) < 0.35) continue;
    let top = -1, X = 0, Y = 0, second = -1; const tries = [];
    for (let j = -reach; j <= reach; j += 2) for (let i = -reach; i <= reach; i += 2) { if (inB(x + i, y + j, HALF) < full * 0.85) continue; const s = alike(a, b, W, x, y, x + i, y + j, 2) - (i * i + j * j) * 6e-5; tries.push([s, i, j]); if (s > top) { top = s; X = i; Y = j; } }
    if (top < 0.6) continue;
    // Somewhere else on the wall it looks just as much alike (not counting along an edge): no proof.
    const [cx, cy] = [Math.cos(turn), Math.sin(turn)]; for (const [s, i, j] of tries) if (abs((i - X) * cx + (j - Y) * cy) > 5) second = max(second, s); if (second > top - 0.06) continue;
    let best = -1, bx = X, by = Y; for (let j = Y - 2; j <= Y + 2; j++) for (let i = X - 2; i <= X + 2; i++) { if (inB(x + i, y + j, HALF) < full * 0.8) continue; const s = alike(a, b, W, x, y, x + i, y + j, 1); if (s > best) { best = s; bx = i; by = j; } } if (best < 0.75) continue;
    const part = (i, j) => (inB(x + bx + i, y + by + j, HALF) ? alike(a, b, W, x, y, x + bx + i, y + by + j, 1) : -1), peak = (l, r) => (l < 0 || r < 0 || l + r - 2 * best > -1e-4 ? 0 : max(-0.5, min(0.5, (l - r) / (2 * (l + r - 2 * best)))));
    out.push({ x, y, X: x + bx + peak(part(-1, 0), part(1, 0)), Y: y + by + peak(part(0, -1), part(0, 1)), sure: (best - 0.7) / 0.3, dirs: [[cx, cy, much(m + e)], [-cy, cx, much(m - e)]] });
  }
  return out;
}

/**
 * shots: [{ image, w, h, depth, maps }] (maps: edges.js), views: their cameras in `room` (height 1). The size of a plain room
 * moves too, an outlined one stays. Returns { room, views, off: [before, after] in room heights, links } or null when the
 * photos have too little in common.
 */
export function tieTogether(shots, views, room, { reaches = [22, 11, 6] } = {}) {
  const n = shots.length; if (n < 2) return null; let now = views.map((v) => perspectiveView(v)), D = room, off = null, count = 0; const start = now, free = !room.outline, names = wallNames(room);
  const eyes = shots.map(({ image, w, h, depth, levels }, i) => { const list = spread({ w, h, depth }, 60), wall = bareDepth(views[i], list, room), f = flatten(list, wall, 0.035)?.f; return { w: image.w, levels: levels ?? (shots[i].levels = pyramid(image)), near: f && ((u, v) => 1 / max(0.02, (1 / depth[min(h - 1, (v * h) | 0) * w + min(w - 1, (u * w) | 0)] / list.unit - f[1] * (u - 0.5) - f[2] * (v - 0.5) - f[3]) / f[0])) }; });
  for (const reach of reaches) {
    const found = [];
    for (const name of names) {
      const f = surface(name, D); if (f.sw < 0.3) continue; const W = round(f.sw * RES), seen = now.map((v, i) => drawWall(eyes[i], v, f, D, W)), q = [0, 0, 0], spot = (v, x, y) => { v.project(f.o[0] + (f.s[0] * (x + 0.5)) / W, 1 - (y + 0.5) / RES, f.o[2] + (f.s[2] * (x + 0.5)) / W, q); return [q[0], q[1]]; };
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (seen[i] && seen[j]) for (const l of links(seen[i], seen[j], W, reach)) found.push({ i, j, name, a: spot(now[i], l.x, l.y), b: spot(now[j], l.X, l.Y), sure: l.sure, dirs: l.dirs.map(([c, s, k]) => [c, -s, k]) });
    }
    if (found.length < 14) break; count = found.length;
    // Creases of the room that lie on a line of the photo should stay there.
    const creases = []; now.forEach((v, i) => {
      const maps = shots[i].maps; if (!maps) return; const q = [0, 0, 0];
      wallsOf(D).forEach((e, k) => { for (const [axis, from, to] of [[1, [0, 0], [0, 1]], [abs(e.dx) > abs(e.dz) ? 0 : 2, [0, 0], [1, 0]], [abs(e.dx) > abs(e.dz) ? 0 : 2, [0, 1], [1, 1]]]) { if (axis !== 1 && min(abs(e.dx), abs(e.dz)) > e.len * 0.01) continue; for (let s = 0; s < 16; s++) { const t = (s + 0.5) / 16, a = from[0] + (to[0] - from[0]) * t, y = from[1] + (to[1] - from[1]) * t, x = e.x + e.dx * a, z = e.z + e.dz * a; if (!v.project(x, y, z, q) || (eyes[i].near && eyes[i].near(q[0], q[1]) < q[2] * 0.88) || (D.outline && rayToRoom(v.pos, [x - v.pos[0], y - v.pos[1], z - v.pos[2]], D) < 0.98)) continue; creases.push({ i, k, a, y, map: maps[axis] }); } } });
    });
    const p0 = [free ? Math.log(D.w) : 0, free ? Math.log(D.l) : 0, ...now.flatMap((v) => [...v.pos, v.yaw, v.pitch, v.roll, Math.log(v.focal)])], home = [free ? Math.log(room.w) : 0, free ? Math.log(room.l) : 0, ...start.flatMap((v) => [...v.pos, v.yaw, v.pitch, v.roll, Math.log(v.focal)])];
    const roomOf = (p) => (free ? { w: Math.exp(p[0]), l: Math.exp(p[1]), h: 1 } : room), cam = (p, i) => { const a = 2 + i * N; return { pos: p.slice(a, a + 3), ...basis(p[a + 3], p[a + 4], p[a + 5]), F: Math.exp(p[a + 6]), G: Math.exp(p[a + 6]) * now[i].aspect }; };
    // Where the line of sight through (u, v) meets a wall: [along it, height].
    const hit = (c, [u, v], e) => { const a = (u - 0.5) / c.F, b = (0.5 - v) / c.G, dx = c.f[0] + c.r[0] * a + c.u[0] * b, dy = c.f[1] + c.r[1] * a + c.u[1] * b, dz = c.f[2] + c.r[2] * a + c.u[2] * b, t = ((e.x - c.pos[0]) * e.nx + (e.z - c.pos[2]) * e.nz) / (dx * e.nx + dz * e.nz); return [((c.pos[0] + dx * t) * e.dx + (c.pos[2] + dz * t) * e.dz) / e.len, c.pos[1] + dy * t]; };
    const errors = (p) => { const walls = wallsOf(roomOf(p)), cams = now.map((_, i) => cam(p, i)); return found.map((l) => { const e = walls[names.indexOf(l.name)], a = hit(cams[l.i], l.a, e), b = hit(cams[l.j], l.b, e), x = a[0] - b[0], y = a[1] - b[1]; return l.dirs.map(([c, s, k]) => (x * c + y * s) * k); }); };
    const amount = (e) => hypot(e[0], e[1]), typical = (list) => { const s = list.map(amount).sort((a, b) => a - b); return s[floor(s.length * 0.6)]; };
    let p = p0; off ??= [typical(errors(p)), 0];
    for (const loose of [0.045, 0.022, 0.012]) {
      const trust = errors(p).map((e, k) => sqrt(found[k].sure) / (1 + (amount(e) / loose) ** 2)), TILES = 1 / sqrt(max(1, count / n / 25)); // many links do not make a camera's lines worthless
      const cost = (q) => {
        const D1 = roomOf(q), walls = wallsOf(D1), cams = now.map((_, i) => cam(q, i)), r = []; errors(q).forEach((e, k) => { r.push(e[0] * trust[k] * TILES, e[1] * trust[k] * TILES); });
        for (const { i, k, a, y, map } of creases) { const e = walls[k], c = cams[i], x = e.x + e.dx * a - c.pos[0], h = y - c.pos[1], z = e.z + e.dz * a - c.pos[2], t = c.f[0] * x + c.f[1] * h + c.f[2] * z, u = (0.5 + (c.F * (c.r[0] * x + c.r[1] * h + c.r[2] * z)) / t) * map.w - 0.5, v = (0.5 - (c.G * (c.u[0] * x + c.u[1] * h + c.u[2] * z)) / t) * map.h - 0.5; if (!(t > 0.01 && u > 0 && v > 0 && u < map.w - 1 && v < map.h - 1)) { r.push(0.012 * 0.6); continue; } const I = u | 0, J = v | 0, s = u - I, g = v - J, o = J * map.w + I, m = (map.data[o] * (1 - s) + map.data[o + 1] * s) * (1 - g) + (map.data[o + map.w] * (1 - s) + map.data[o + map.w + 1] * s) * g; r.push(min(m, 0.012) * 0.6); }
        const stay = [0.15, 0.15, ...now.flatMap(() => [0.12, 0.2, 0.12, 0.8, 0.8, 0.8, 0.8])]; q.forEach((v, i) => r.push((v - home[i]) * stay[i]));
        // Nobody takes a photo from inside a wall.
        for (const { pos: [x, , z] } of cams) r.push(2 * max(0, 0.03 - x, x - D1.w + 0.03), 2 * max(0, 0.03 - z, z - D1.l + 0.03)); return r;
      };
      p = levenbergMarquardt(cost, p, { iterations: 7 }).p;
    }
    const size = roomOf(p), moved = now.map((v, i) => { const a = 2 + i * N; return perspectiveView({ ...v, pos: p.slice(a, a + 3), yaw: p[a + 3], pitch: p[a + 4], roll: p[a + 5], focal: Math.exp(p[a + 6]) }); });
    if (moved.some((v) => !insideRoom(v.pos[0], v.pos[2], size) || v.pos[1] < 0.1 || v.pos[1] > 0.95)) break;
    D = size; now = moved; off[1] = typical(errors(p));
  }
  // Few links, or links that never meet, are chance: then the photos stay as they were.
  return off?.[1] && count >= 6 * n && off[1] < min(off[0], 0.045) ? { room: D, views: now, off, links: count } : null;
}
