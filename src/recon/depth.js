// Depth from a neural network is only relative. The room is measured, so we can pin that relative
// depth to metres: walls, floor and ceiling have a known distance along every ray, and whatever
// is clearly in front of them is furniture.
import { perspectiveView, basis } from './views.js';
import { rayToRoom, lastHit, wallsOf } from './room.js';
import { rng, dot, solveLinear } from './solve.js';

const DEG = Math.PI / 180;
const TILE = 518; // native input size of Depth Anything V2

export const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Bilinear read of a one-channel map; u wraps for panoramas.
export function sample(map, u, v, wrap = false) {
  const { w, h, data } = map;
  const x = u * w - 0.5, y = Math.min(h - 1, Math.max(0, v * h - 0.5));
  let x0 = Math.floor(x), x1 = x0 + 1;
  const fx = x - x0;
  if (wrap) { x0 = (x0 + w) % w; x1 = (x1 + w) % w; } else { x0 = Math.min(w - 1, Math.max(0, x0)); x1 = Math.min(w - 1, Math.max(0, x1)); }
  const y0 = Math.floor(y), y1 = Math.min(h - 1, y0 + 1), fy = y - y0;
  return (data[y0 * w + x0] * (1 - fx) + data[y0 * w + x1] * fx) * (1 - fy) + (data[y1 * w + x0] * (1 - fx) + data[y1 * w + x1] * fx) * fy;
}

export function sampleColor(img, u, v, wrap, out) {
  const { w, h, data } = img;
  const x = u * w - 0.5, y = Math.min(h - 1, Math.max(0, v * h - 0.5));
  let x0 = Math.floor(x), x1 = x0 + 1;
  const fx = x - x0;
  if (wrap) { x0 = (x0 + w) % w; x1 = (x1 + w) % w; } else { x0 = Math.min(w - 1, Math.max(0, x0)); x1 = Math.min(w - 1, Math.max(0, x1)); }
  const y0 = Math.floor(y), y1 = Math.min(h - 1, y0 + 1), fy = y - y0;
  const a = (y0 * w + x0) * 4, b = (y0 * w + x1) * 4, c = (y1 * w + x0) * 4, d = (y1 * w + x1) * 4;
  const wa = (1 - fx) * (1 - fy), wb = fx * (1 - fy), wc = (1 - fx) * fy, wd = fx * fy;
  for (let k = 0; k < 3; k++) out[k] = data[a + k] * wa + data[b + k] * wb + data[c + k] * wc + data[d + k] * wd;
}

// A panorama is looked at through several ordinary "windows", which is what the network knows.
export function depthTiles(view, image) {
  if (view.type === 'photo') return [{ view, image }];
  const tiles = [];
  const add = (yaw, pitch, fov) => tiles.push(perspectiveView({ pos: view.pos, yaw: view.yaw + yaw * DEG, pitch: pitch * DEG, focal: 0.5 / Math.tan((fov / 2) * DEG), aspect: 1 }));
  for (let y = 0; y < 360; y += 45) add(y, -12, 95);
  for (let y = 22.5; y < 360; y += 90) add(y, -48, 95);
  return tiles.map((t) => ({ view: t, image: renderTile(view, image, t) }));
}

function renderTile(view, image, tile) {
  const data = new Uint8ClampedArray(TILE * TILE * 4);
  const uv = [0, 0, 0], c = [0, 0, 0];
  for (let y = 0, i = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++, i += 4) {
      const d = tile.ray((x + 0.5) / TILE, (y + 0.5) / TILE);
      view.project(tile.pos[0] + d[0], tile.pos[1] + d[1], tile.pos[2] + d[2], uv);
      sampleColor(image, uv[0], uv[1], true, c);
      data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255;
    }
  }
  return { w: TILE, h: TILE, data };
}

/**
 * Finds s, t so that disparity = s / z + t agrees with the bare room on as many pixels as possible.
 * Furniture is always nearer than the wall behind it, so "behind the wall" counts against a fit.
 */
export function fitDisparity(disp, view, dims, seed = 7) {
  const N = 56;
  const d = [], q = [];
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const u = (x + 0.5) / N, v = (y + 0.5) / N;
      const ray = view.ray(u, v);
      const fw = dot(ray, [Math.sin(view.yaw) * Math.cos(view.pitch), Math.sin(view.pitch), -Math.cos(view.yaw) * Math.cos(view.pitch)]);
      q.push(1 / (rayToRoom(view.pos, ray, dims) * fw));
      d.push(sample(disp, u, v));
    }
  }
  const rand = rng(seed);
  const n = d.length;
  const spread = Math.max(...q) - Math.min(...q);
  let best = null;
  for (let k = 0; k < 500; k++) {
    const i = (rand() * n) | 0, j = (rand() * n) | 0;
    if (Math.abs(q[i] - q[j]) < spread * 0.15) continue;
    const s = (d[i] - d[j]) / (q[i] - q[j]);
    if (!(s > 1e-9)) continue;
    const t = d[i] - s * q[i];
    let score = 0;
    for (let m = 0; m < n; m++) {
      const e = ((d[m] - t) / s) / q[m] - 1;
      if (Math.abs(e) < 0.07) score += 1 - Math.abs(e) / 0.07 * 0.5;
      else if (e < -0.12) score -= 0.6;
    }
    if (!best || score > best.score) best = { s, t, score };
  }
  if (!best) return null;
  for (let it = 0; it < 4; it++) {
    let sw = 0, sq = 0, sd = 0, sqq = 0, sqd = 0;
    for (let m = 0; m < n; m++) {
      if (Math.abs(((d[m] - best.t) / best.s) / q[m] - 1) > 0.07) continue;
      sw++; sq += q[m]; sd += d[m]; sqq += q[m] * q[m]; sqd += q[m] * d[m];
    }
    const det = sw * sqq - sq * sq;
    if (sw < 20 || det < 1e-12) break;
    const s = (sw * sqd - sq * sd) / det;
    if (!(s > 0)) break;
    best = { s, t: (sd - s * sq) / sw, score: best.score };
  }
  return { ...best, inliers: d.reduce((c, v, m) => c + (Math.abs(((v - best.t) / best.s) / q[m] - 1) < 0.07), 0) / n };
}

/**
 * For every direction of the photo: how far the visible thing is, as a fraction of the distance
 * to the bare room (1 = it is the wall itself, 0.5 = half way), and a mask of what is furniture.
 */
export function ratioMap(view, tiles, dims) {
  const pano = view.type === 'panorama';
  const w = pano ? 1024 : 512, h = pano ? 512 : Math.round(512 / view.aspect);
  const data = new Float32Array(w * h).fill(1), far = new Float32Array(w * h);
  const surfaceOf = new Uint8Array(w * h), pitch = new Float32Array(w * h);
  const fits = tiles.map((t) => ({ ...t, fit: fitDisparity(t.disparity, t.view, dims) })).filter((t) => t.fit && t.fit.inliers > 0.2);
  const uv = [0, 0, 0];
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i++) {
      const ray = view.ray((x + 0.5) / w, (y + 0.5) / h);
      const box = rayToRoom(view.pos, ray, dims);
      surfaceOf[i] = lastHit(); far[i] = box; pitch[i] = Math.asin(ray[1]);
      let sum = 0, tot = 0;
      for (const t of fits) {
        if (!t.view.project(view.pos[0] + ray[0] * box, view.pos[1] + ray[1] * box, view.pos[2] + ray[2] * box, uv)) continue;
        const edge = pano ? Math.min(uv[0], 1 - uv[0], uv[1], 1 - uv[1]) * 2 : 1;
        const weight = (edge * edge + 1e-4) * t.fit.inliers;
        const inv = (sample(t.disparity, uv[0], uv[1]) - t.fit.t) / t.fit.s;
        const ratio = Math.min(1.35, Math.max(0.08, 1 / (Math.max(inv, 1e-4) * uv[2])));
        sum += weight / ratio; tot += weight;
      }
      if (tot) data[i] = tot / sum;
    }
  }
  level(data, surfaceOf, pitch);
  sharpen({ w, h, data }, pano);
  const mask = furnitureMask({ w, h, data }, surfaceOf, pano);
  for (let i = 0; i < data.length; i++) { data[i] = mask[i] ? Math.min(data[i], 0.995) : 1; far[i] *= data[i]; }
  return { w, h, data, far, mask, inliers: fits.length ? fits.reduce((s, t) => s + t.fit.inliers, 0) / fits.length : 0 };
}

/**
 * The same for a photo, from a network that saw all photos of the room together. It guesses the lens, and a wrong
 * guess bends its space, but flat things stay flat: over the photo, 1/depth of a flat surface is a linear function.
 * So every wall, the floor and the ceiling get their own flat surface in the network's space, and everything
 * is measured against the one behind it. Things that hang on a wall or under the ceiling, or stand close
 * to it, are painted on it: that looks right from everywhere. What stands free in the room becomes geometry.
 */
export function photoRatio(view, { w, h, depth }, dims) {
  const walls = wallsOf(dims), n = w * h, bare = new Float32Array(n), dist = new Float32Array(n), slant = new Float32Array(n), surfaceOf = new Uint8Array(n), data = new Float32Array(n), ax = basis(view.yaw, view.pitch, view.roll).f;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    const ray = view.ray((x + 0.5) / w, (y + 0.5) / h), t = rayToRoom(view.pos, ray, dims), k = lastHit(), e = walls[k - 2];
    bare[i] = 1 / (t * dot(ray, ax)); dist[i] = t; surfaceOf[i] = k; slant[i] = Math.abs(e ? ray[0] * e.nx + ray[2] * e.nz : ray[1]);
  }
  // Robust straight fit of 1/depth: `row(i, r, k)` writes the numbers of pixel i to r from place k. In front of a wall is
  // furniture and counts little; behind it is impossible and counts more.
  const fit = (at, row, size, hold, sigmas, first) => {
    const n = at.length, weight = new Float64Array(n).fill(1), rows = new Float64Array(n * size), D = new Float64Array(n), M = Array.from({ length: size }, () => new Array(size)), b = new Array(size); let f = first ?? null;
    for (let m = 0; m < n; m++) { row(at[m], rows, m * size); D[m] = 1 / depth[at[m]]; }
    const under = (g, k) => { let s = 0; for (let c = 0; c < size; c++) s += g[c] * rows[k + c]; return s; };
    for (const sigma of sigmas) {
      if (f) for (let m = 0; m < n; m++) { const e = D[m] / Math.max(1e-9, under(f, m * size)) - 1, q = 1 + (e / (e > 0 ? sigma : sigma * 1.8)) ** 2; weight[m] = 1 / (q * q); }
      for (const r of M) r.fill(0); b.fill(0);
      const add = (m, d, k) => { for (let c = 0, o = m * size; c < size; c++) { const v = rows[o + c] * k; b[c] += v * d; for (let e = c; e < size; e++) M[c][e] += v * rows[o + e]; } };
      for (let m = 0; m < n; m++) { add(m, D[m], weight[m] / (D[m] * D[m])); if (first && m % 5 === 0) { const g = under(first, m * size); add(m, g, hold / (g * g)); } }
      for (let c = 1; c < size; c++) for (let e = 0; e < c; e++) M[c][e] = M[e][c];
      const g = solveLinear(M, b); if (!g) break; f = g;
    }
    return { f, share: weight.reduce((s, x) => s + x, 0) / (n || 1) };
  };
  const px = (i) => (i % w) / w - 0.5, py = (i) => ((i / w) | 0) / h - 0.5, some = (is, step) => { const l = []; for (let i = 0; i < n; i += step) if (depth[i] > 0 && is(i)) l.push(i); return l; };
  const whole = fit(some(() => true, 7), (i, r, k) => { r[k] = bare[i]; r[k + 1] = px(i); r[k + 2] = py(i); r[k + 3] = 1; }, 4, 0, [1, 0.2, 0.12, 0.08, 0.05, 0.035, 0.03, 0.03]); if (!whole.f || !(whole.f[0] > 0)) return null;
  const model = (i) => Math.max(1e-9, whole.f[0] * bare[i] + whole.f[1] * px(i) + whole.f[2] * py(i) + whole.f[3]), shift = new Float32Array(n).fill(1);
  for (let k = 0; k < walls.length + 2; k++) {
    const at = some((i) => surfaceOf[i] === k, 5); if (at.length < n / 5 / 150) continue;
    // Where the whole-photo fit puts this surface, as a flat function; then pulled onto what is really there.
    const row = (i, r, k) => { r[k] = px(i); r[k + 1] = py(i); r[k + 2] = 1; }, M = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], b = [0, 0, 0], r = [0, 0, 1]; for (const i of at) { const d = model(i); row(i, r, 0); for (let c = 0; c < 3; c++) { b[c] += r[c] * d; for (let e = 0; e < 3; e++) M[c][e] += r[c] * r[e]; } }
    const first = solveLinear(M, b), f = first && fit(at, row, 3, 0.06, [0.12, 0.08, 0.05, 0.03, 0.025, 0.025], first).f; if (!f) continue;
    for (let i = 0; i < n; i++) if (surfaceOf[i] === k) shift[i] = Math.min(1.3, Math.max(0.77, (f[0] * px(i) + f[1] * py(i) + f[2]) / model(i)));
  }
  // Things that stand before two surfaces at once must not break where those meet: for them the shift changes gradually.
  const soft = blur(blur(shift, w, h, Math.round(w / 40)), w, h, Math.round(w / 40)), off = new Float32Array(n);
  for (let i = 0; i < n; i++) data[i] = depth[i] > 0 ? Math.min(1.35, Math.max(0.05, model(i) * depth[i])) : 1;
  sharpen({ w, h, data }, false);
  for (let i = 0; i < n; i++) { off[i] = (1 - data[i] * shift[i]) * dist[i] * slant[i]; data[i] *= soft[i]; }
  const mask = standing({ w, h, data }, off, surfaceOf);
  for (let i = 0; i < n; i++) { data[i] = mask[i] ? Math.min(data[i], 0.995) : 1; dist[i] *= data[i]; }
  return { w, h, data, far: dist, mask, inliers: whole.share };
}

/**
 * The same when a laser measured the distances: they are metres already, and only few of them are missing or wrong. But they
 * are coarse (one per 7 or 8 pixels of the photo), so the outlines of things are taken from the picture itself.
 */
export function measuredRatio(view, seen, dims, image) { // without an image: as coarse as it was measured
  const fine = finer(seen, image), { w, h } = fine, n = w * h, walls = wallsOf(dims), data = new Float32Array(n), dist = new Float32Array(n), off = new Float32Array(n), surfaceOf = new Uint8Array(n), ax = basis(view.yaw, view.pitch, view.roll).f, slant = new Float32Array(n);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    const ray = view.ray((x + 0.5) / w, (y + 0.5) / h), t = rayToRoom(view.pos, ray, dims), k = lastHit(), e = walls[k - 2];
    dist[i] = t; surfaceOf[i] = k; slant[i] = Math.abs(e ? ray[0] * e.nx + ray[2] * e.nz : ray[1]); data[i] = fine.depth[i] > 0 ? Math.min(1.35, fine.depth[i] / (t * dot(ray, ax))) : 1;
  }
  sharpen({ w, h, data }, false);
  let fits = 0, all = 0; for (let i = 0; i < n; i++) { off[i] = (1 - data[i]) * dist[i] * slant[i]; if (fine.depth[i] > 0) { all++; if (Math.abs(off[i]) < 0.06) fits++; } }
  const mask = standing({ w, h, data }, off, surfaceOf, NEAR);
  for (let i = 0; i < n; i++) { data[i] = mask[i] ? Math.min(data[i], 0.995) : 1; dist[i] *= data[i]; }
  return { w, h, data, far: dist, mask, inliers: all ? fits / all : 0 };
}

// Every pixel of a finer picture asks the measured spots around it, and listens to those that have its colour. 0 = not measured.
function finer({ w, h, depth }, image) {
  const k = Math.max(1, Math.min(2.5, 640 / Math.max(w, h))), W = Math.round(w * k), H = Math.round(h * k), out = new Float32Array(W * H), look = (gw, gh) => { const c = new Float32Array(gw * gh * 3), px = [0, 0, 0]; for (let y = 0, i = 0; y < gh; y++) for (let x = 0; x < gw; x++, i += 3) { sampleColor(image, (x + 0.5) / gw, (y + 0.5) / gh, false, px); c[i] = px[0]; c[i + 1] = px[1]; c[i + 2] = px[2]; } return c; };
  if (!image) return { w, h, depth }; const low = look(w, h), high = look(W, H), lo = slidingExtreme(depth, w, h, 3, false, Math.min), hi = slidingExtreme(depth, w, h, 3, false, Math.max), even = lo.map((v, i) => (v > 0 && hi[i] < v * 1.06 ? 1 : 0)); // most of a room is one smooth surface or another
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
    const cx = ((x + 0.5) * w) / W - 0.5, cy = ((y + 0.5) * h) / H - 0.5, x0 = Math.min(w - 1, Math.max(0, Math.round(cx))), y0 = Math.min(h - 1, Math.max(0, Math.round(cy))); let sum = 0, all = 0, holes = 0;
    if (even[y0 * w + x0]) { out[i] = sample({ w, h, data: depth }, (x + 0.5) / W, (y + 0.5) / H); continue; }
    for (let b = Math.max(0, y0 - 2); b <= Math.min(h - 1, y0 + 2); b++) for (let a = Math.max(0, x0 - 2); a <= Math.min(w - 1, x0 + 2); a++) {
      const j = b * w + a, d = (high[i * 3] - low[j * 3]) ** 2 + (high[i * 3 + 1] - low[j * 3 + 1]) ** 2 + (high[i * 3 + 2] - low[j * 3 + 2]) ** 2, g = Math.exp(-((a - cx) ** 2 + (b - cy) ** 2) / 2.4 - d / 700) + 1e-9; if (depth[j] > 0) { sum += g * depth[j]; all += g; } else holes += g;
    }
    out[i] = all > holes ? sum / all : 0;
  }
  return { w: W, h: H, depth: out };
}

/**
 * Two looks at one photo: `sharp` was seen alone in high resolution (crisp outlines, but a desk that fills the
 * foreground may pass for the floor), `coarse` together with the other photos in low resolution (right shape,
 * soft outlines). Takes the shape from the second and the outlines from the first.
 */
export function mergeDepth(sharp, coarse) {
  const { w, h } = sharp, low = { w: coarse.w, h: coarse.h, data: coarse.depth }, k = new Float32Array(w * h), R = Math.round(w / 45);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) k[i] = Math.log(Math.max(1e-6, sample(low, (x + 0.5) / w, (y + 0.5) / h)) / Math.max(1e-6, sharp.depth[i]));
  const soft = blur(blur(k, w, h, R), w, h, R), depth = new Float32Array(w * h);
  for (let i = 0; i < depth.length; i++) depth[i] = sharp.depth[i] * Math.exp(soft[i]);
  return { w, h, depth };
}

export function blur(src, w, h, R) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h), n = 2 * R + 1;
  for (let y = 0; y < h; y++) { let s = 0; for (let x = -R; x <= R; x++) s += src[y * w + Math.min(w - 1, Math.max(0, x))]; for (let x = 0; x < w; x++) { tmp[y * w + x] = s / n; s += src[y * w + Math.min(w - 1, x + R + 1)] - src[y * w + Math.max(0, x - R)]; } }
  for (let x = 0; x < w; x++) { let s = 0; for (let y = -R; y <= R; y++) s += tmp[Math.min(h - 1, Math.max(0, y)) * w + x]; for (let y = 0; y < h; y++) { out[y * w + x] = s / n; s += tmp[Math.min(h - 1, y + R + 1) * w + x] - tmp[Math.max(0, y - R) * w + x]; } }
  return out;
}

// Metres in front of the surface behind: [surely furniture, still part of it when connected to it].
const STANDS = (surface) => [[0.16, 0.05], [0.7, 0.4]][surface] ?? [0.42, 0.2], NEAR = (surface) => [[0.07, 0.02], [0.35, 0.15]][surface] ?? [0.16, 0.07];
function standing({ w, h, data }, off, surfaceOf, stands = STANDS) { // a laser sees no phantoms
  const mask = new Uint8Array(w * h); let front = [];
  for (let i = 0; i < off.length; i++) if (off[i] > stands(surfaceOf[i])[0]) { mask[i] = 1; front.push(i); }
  while (front.length) {
    const next = []; for (const i of front) { const x = i % w; for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w < w * h ? i + w : -1]) if (j >= 0 && !mask[j] && off[j] > stands(surfaceOf[j])[1] && Math.abs(data[i] / data[j] - 1) < 0.04) { mask[j] = 1; next.push(j); } }
    front = next;
  }
  if (stands === STANDS) dropPhantoms({ w, h, data }, mask, false);
  return mask;
}

const FLOOR = 0;

/**
 * The network bends flat surfaces a little. The bare surface is always the farthest thing in its
 * direction, so the upper end of the measured distances shows where it really sits; shift it back to 1.
 * Floor error grows towards your feet, so the floor is levelled ring by ring; walls and ceiling as a whole.
 */
function level(data, surfaceOf, pitch) {
  const RINGS = 30;
  const groups = [{ is: (s) => s === FLOOR, at: (i) => (-pitch[i] / (Math.PI / 2)) * RINGS, n: RINGS, lo: 0.72, hi: 1.2, q: 0.8 }];
  for (const k of new Set(surfaceOf)) if (k !== FLOOR) groups.push({ is: (s) => s === k, at: () => 0.5, n: 1, lo: 0.88, hi: 1.2, q: 0.72 });
  for (const g of groups) {
    const clampBin = (b) => Math.min(g.n - 1, Math.max(0, b));
    const bins = Array.from({ length: g.n }, () => []);
    for (let i = 0; i < data.length; i += 3) if (g.is(surfaceOf[i])) bins[clampBin(Math.floor(g.at(i)))].push(data[i]);
    let k = bins.map((r) => {
      if (r.length < 30) return null;
      r.sort((x, y) => x - y);
      return Math.min(g.hi, Math.max(g.lo, r[Math.floor((r.length - 1) * g.q)]));
    });
    k = k.map((v, i) => v ?? k.slice(i).find((x) => x) ?? k.slice(0, i).findLast((x) => x) ?? 1);
    k = k.map((_, i) => (k[clampBin(i - 1)] + 2 * k[i] + k[clampBin(i + 1)]) / 4);
    for (let i = 0; i < data.length; i++) {
      if (!g.is(surfaceOf[i])) continue;
      const f = g.at(i) - 0.5, a = Math.floor(f), t = f - a;
      const bias = k[clampBin(a)] * (1 - t) + k[clampBin(a + 1)] * t;
      // Only the surface itself moves. Objects well in front of it keep their measured distance.
      data[i] /= 1 + (bias - 1) * smoothstep(bias * 0.74, bias * 0.92, data[i]);
    }
  }
}

// The network blurs depth across outlines, which would hang a curtain of wall-coloured pixels around
// every object. Pixels on such a ramp are given to whichever side they are closer to.
// A real outline is over within a few pixels; a slanted surface keeps changing in a wider window.
function sharpen({ w, h, data }, wrap) {
  const lo = slidingExtreme(data, w, h, 3, wrap, Math.min), hi = slidingExtreme(data, w, h, 3, wrap, Math.max);
  const wideLo = slidingExtreme(data, w, h, 8, wrap, Math.min), wideHi = slidingExtreme(data, w, h, 8, wrap, Math.max);
  for (let i = 0; i < data.length; i++) {
    const range = hi[i] - lo[i];
    if (range < lo[i] * 0.09 || range < (wideHi[i] - wideLo[i]) * 0.68) continue;
    data[i] = data[i] - lo[i] < range * 0.45 ? lo[i] : hi[i];
  }
}

// The least or greatest value within R steps, across and then down. Windows are doubled: 1, 2, 4 ... wide, and the last two overlap.
function slidingExtreme(src, w, h, R, wrap, pick) {
  const least = pick === Math.min, size = 2 * R + 1, line = new Float32Array(Math.max(w, h) + 2 * R), out = new Float32Array(w * h);
  const run = (n) => { let d = 1; const go = (by, end) => { if (least) { for (let i = 0; i < end; i++) if (line[i + by] < line[i]) line[i] = line[i + by]; } else for (let i = 0; i < end; i++) if (line[i + by] > line[i]) line[i] = line[i + by]; }; for (; d * 2 <= size; d *= 2) go(d, n + 2 * R - 2 * d + 1); if (size > d) go(size - d, n); };
  for (let y = 0; y < h; y++) { const o = y * w; for (let x = -R; x < w + R; x++) line[x + R] = src[o + (wrap ? (x + w) % w : x < 0 ? 0 : x < w ? x : w - 1)]; run(w); for (let x = 0; x < w; x++) out[o + x] = line[x]; }
  for (let x = 0; x < w; x++) { for (let y = -R; y < h + R; y++) line[y + R] = out[(y < 0 ? 0 : y < h ? y : h - 1) * w + x]; run(h); for (let y = 0; y < h; y++) out[y * w + x] = line[y]; }
  return out;
}

/**
 * Starts from what is clearly in front of the room and spreads to where the object meets the
 * floor or wall, so its foot stays with the object instead of being printed on the floor.
 */
function furnitureMask({ w, h, data }, surfaceOf, wrap) {
  const SURE = 0.885, FOOT = Math.round(w / 48), REACH = Math.round(w / 10);
  const mask = new Uint8Array(w * h);
  let front = [];
  for (let i = 0; i < data.length; i++) if (data[i] < SURE) { mask[i] = 1; front.push(i); }
  const spread = (step) => {
    const next = [];
    for (const i of front) {
      const x = i % w, y = (i / w) | 0;
      const around = [x ? i - 1 : wrap ? i + w - 1 : -1, x < w - 1 ? i + 1 : wrap ? i - w + 1 : -1, y ? i - w : -1, y < h - 1 ? i + w : -1];
      for (const j of around) if (j >= 0 && !mask[j] && data[j] < (surfaceOf[j] === FLOOR ? (step < FOOT ? 0.968 : 0) : 0.955)) { mask[j] = 1; next.push(j); }
    }
    front = next;
  };
  for (let k = 0; k < REACH && front.length; k++) spread(k);
  dropPhantoms({ w, h, data }, mask, wrap);
  return mask;
}

// A real object has an outline where depth jumps. A smooth swelling of the floor or a wall does not.
function dropPhantoms({ w, h, data }, mask, wrap) {
  const seen = new Uint8Array(w * h);
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue;
    const part = [start]; seen[start] = 1;
    let sharp = 0, edge = 0;
    for (let q = 0; q < part.length; q++) {
      const i = part[q], x = i % w, y = (i / w) | 0;
      const around = [x ? i - 1 : wrap ? i + w - 1 : -1, x < w - 1 ? i + 1 : wrap ? i - w + 1 : -1, y ? i - w : -1, y < h - 1 ? i + w : -1];
      for (const j of around) {
        if (j < 0) continue;
        if (Math.abs(data[i] - data[j]) > 0.025) sharp++;
        if (!mask[j]) edge++;
        else if (!seen[j]) { seen[j] = 1; part.push(j); }
      }
    }
    if (sharp < edge * 0.2 || part.length < 60) for (const i of part) mask[i] = 0;
  }
}
