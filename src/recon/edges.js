// Which way the camera points, read from the straight lines in the photo itself. A room is full of edges that run along
// its three directions (up, along one wall, along the other). In a picture each of the three families meets in one point,
// so the direction of every edge says something about the camera. No network, no guess of the lens needed.
import { basis } from './views.js';
import { blur } from './depth.js';

const { hypot, abs, min, max, exp, log, round, PI } = Math;

// Pixels on clear edges: [x, y (both from the middle, in photo widths), direction of the edge as a unit vector].
export function edgePixels({ w, h, data }, limit = 9000) {
  const W = min(900, w), H = round((W * h) / w), g = new Float32Array(W * H), k = w / W;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let s = 0, n = 0; const x1 = min(w, max(((x + 1) * k) | 0, ((x * k) | 0) + 1)), y1 = min(h, max(((y + 1) * k) | 0, ((y * k) | 0) + 1));
    for (let b = (y * k) | 0; b < y1; b++) for (let a = (x * k) | 0; a < x1; a++) { const i = (b * w + a) * 4; s += data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11; n++; }
    g[y * W + x] = log(12 + s / n); // dark corners count as much as bright ones
  }
  // A light blur: single noisy or jagged pixels say nothing about the direction of a line.
  for (const s of [1, W]) { const a = g.slice(); for (let i = s; i < g.length - s; i++) g[i] = (a[i - s] + 2 * a[i] + a[i + s]) / 4; }
  const gx = new Float32Array(W * H), gy = new Float32Array(W * H), m = new Float32Array(W * H);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x, a = g[i - W - 1], b = g[i - W], c = g[i - W + 1], d = g[i - 1], e = g[i + 1], f = g[i + W - 1], q = g[i + W], r = g[i + W + 1];
    gx[i] = c + 2 * e + r - a - 2 * d - f; gy[i] = f + 2 * q + r - a - 2 * b - c; m[i] = hypot(gx[i], gy[i]);
  }
  // The direction comes from a small neighbourhood, not from one pixel. Where that has no single direction (leaves, cables,
  // letters, corners) there is no straight edge.
  const sum = (f) => { const v = new Float32Array(W * H); for (let i = 0; i < v.length; i++) v[i] = f(i); return blur(v, W, H, 3); }, xx = sum((i) => gx[i] * gx[i]), yy = sum((i) => gy[i] * gy[i]), xy = sum((i) => gx[i] * gy[i]), list = [];
  for (let y = 4; y < H - 4; y++) for (let x = 4; x < W - 4; x++) {
    const i = y * W + x; if (m[i] < 0.12) continue;
    const s = abs(gx[i]) > abs(gy[i]) ? 1 : W; if (m[i] < m[i - s] || m[i] <= m[i + s]) continue;
    const d = hypot(xx[i] - yy[i], 2 * xy[i]); if (d < (xx[i] + yy[i]) * 0.93) continue;
    const across = Math.atan2(2 * xy[i], xx[i] - yy[i]) / 2; list.push([(x + 0.5) / W - 0.5, (y + 0.5 - H / 2) / W, -Math.sin(across), Math.cos(across)]);
  }
  const keep = min(1, limit / list.length); let n = 0;
  return list.filter(() => { n += keep; if (n < 1) return false; n -= 1; return true; });
}

// How many edges run along one of the room's directions when the camera is turned like this.
function agreement(edges, focal, yaw, pitch, roll, sigma, step) {
  const { f, r, u } = basis(yaw, pitch, roll), axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((_, i) => [r[i] * focal, -u[i] * focal, f[i]]), k = 0.5 / sigma ** 2; let sum = 0;
  for (let i = 0; i < edges.length; i += step) {
    const [x, y, dx, dy] = edges[i]; let best = 1;
    for (const [a, b, c] of axes) { const tx = a - c * x, ty = b - c * y, s = (tx * dy - ty * dx) ** 2 / (tx * tx + ty * ty + 1e-12); if (s < best) best = s; }
    sum += exp(-best * k);
  }
  return (sum * step) / edges.length;
}

/**
 * Turns a rough direction into an exact one. guess: { yaw, pitch, roll }, focal in photo widths (null: found as well).
 * Returns { yaw, pitch, roll, focal, share } where share is the part of the edges that agree.
 */
export function straighten(edges, guess, focal, wide = 14) {
  if (edges.length < 300) return null;
  const DEG = PI / 180, lenses = focal ? [focal] : [0.36, 0.42, 0.5, 0.6, 0.7, 0.8, 0.95, 1.15]; let best = null;
  const step = max(1, (edges.length / 1800) | 0);
  for (const f of lenses) for (let a = -wide; a <= wide; a += 2) for (let b = -wide; b <= wide; b += 2) for (let c = -6; c <= 6; c += 2) {
    const s = agreement(edges, f, guess.yaw + a * DEG, b * DEG, c * DEG, 0.05, step) - (a * a + b * b * 0.5 + c * c) * 1e-4;
    if (!best || s > best.s) best = { s, p: [guess.yaw + a * DEG, b * DEG, c * DEG, log(f)] };
  }
  for (const [sigma, size] of [[0.035, 1], [0.02, 0.5], [0.014, 0.2], [0.014, 0.08]]) {
    let p = best.p, s = agreement(edges, exp(p[3]), p[0], p[1], p[2], sigma, 1);
    for (let round = 0, moved = true; moved && round < 12; round++) {
      moved = false;
      for (let i = 0; i < (focal ? 3 : 4); i++) for (const d of [-1, 1]) {
        const q = [...p]; q[i] += d * size * (i === 3 ? 0.02 : DEG); const t = agreement(edges, exp(q[3]), q[0], q[1], q[2], sigma, 1); if (t > s) { p = q; s = t; moved = true; }
      }
    }
    best = { s, p };
  }
  const [yaw, pitch, roll, l] = best.p; return { yaw, pitch, roll, focal: exp(l), share: best.s };
}

/** For each of the room's three directions: how far (in photo widths) every place of the photo is from an edge that runs that way. */
export function edgeMaps(edges, { yaw, pitch, roll, focal, aspect }, W = 360) {
  const { f, r, u } = basis(yaw, pitch, roll), H = round(W / aspect), axes = [0, 1, 2].map((i) => [r[i] * focal, -u[i] * focal, f[i]]);
  return axes.map(([a, b, c], k) => {
    const d = new Float32Array(W * H).fill(1e3), count = new Uint8Array(W * H);
    for (const [x, y, dx, dy] of edges) {
      const off = axes.map(([p, q, z]) => { const tx = p - z * x, ty = q - z * y; return abs(tx * dy - ty * dx) / hypot(tx, ty); }); if (off[k] > 0.03 || off.some((o) => o < off[k])) continue;
      const X = min(W - 1, ((x + 0.5) * W) | 0), Y = min(H - 1, max(0, (y * W + H / 2) | 0)); count[Y * W + X]++;
      // One stray pixel is not a line: look for company along the direction.
      const tx = a - c * x, ty = b - c * y, n = hypot(tx, ty) || 1; for (const s of [-3, -2, -1, 1, 2, 3]) { const p = round(X + (tx / n) * s), q = round(Y + (ty / n) * s); if (p >= 0 && q >= 0 && p < W && q < H) count[q * W + p]++; }
    }
    for (let i = 0; i < d.length; i++) if (count[i] >= 3) d[i] = 0;
    const pull = (i, j, s) => { if (d[j] + s < d[i]) d[i] = d[j] + s; };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (x) pull(i, i - 1, 1); if (y) { pull(i, i - W, 1); if (x) pull(i, i - W - 1, 1.41); if (x < W - 1) pull(i, i - W + 1, 1.41); } }
    for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { const i = y * W + x; if (x < W - 1) pull(i, i + 1, 1); if (y < H - 1) { pull(i, i + W, 1); if (x < W - 1) pull(i, i + W + 1, 1.41); if (x) pull(i, i + W - 1, 1.41); } }
    for (let i = 0; i < d.length; i++) d[i] /= W;
    return { w: W, h: H, data: d };
  });
}
