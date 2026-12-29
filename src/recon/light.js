// Phones expose every photo differently, and the one that looks towards the window comes out darkest. Where two photos see
// the same spot of a wall they are compared, and all of them are brought to one light.
// One factor for a whole photo is not enough: the window is white in every photo while the wall beside it is three times
// darker in one of them. So brightness moves along a curve, and the curve works on the broad light of a place, not on
// single points: grain, letters and edges keep the contrast they had.
import { solveLinear } from './solve.js';
import { sampleColor } from './depth.js';

// Brightness on the scale phones think in: equal steps look equal, black stays black and white stays white (`bend` 1).
// A plain camera only multiplies (`bend` 0). The photos themselves show which it is.
const LOW = 0.012, HIGH = 0.988, tone = (v, bend = 1) => { const x = Math.min(HIGH, Math.max(LOW, v / 255)); return Math.log(x / (1 - bend * x)); }, table = (bend) => Float32Array.from({ length: 256 }, (_, i) => tone(i, bend)), TONE = table(1);
const STEPS = 2048, SPAN = 7, back = (t, bend) => { const e = Math.exp(t); return (255 * e) / (1 + bend * e); };
const luma = (r, g, b) => 0.3 * r + 0.59 * g + 0.11 * b;

/**
 * The broad light of a photo, following the outlines of windows and walls (a guided filter): `at(u, v, tone)` for any
 * point of the photo whose own brightness is `tone`.
 */
export function broadLight(image, wide = 160) {
  const k = wide / Math.max(image.w, image.h), w = Math.max(4, Math.round(image.w * k)), h = Math.max(4, Math.round(image.h * k)), n = w * h, L = new Float32Array(n), LL = new Float32Array(n), R = Math.max(2, Math.round(wide / 14));
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    let s = 0; for (let q = 0; q < 9; q++) { const X = Math.min(image.w - 1, (((x + (0.5 + (q % 3)) / 3) / w) * image.w) | 0), Y = Math.min(image.h - 1, (((y + (0.5 + ((q / 3) | 0)) / 3) / h) * image.h) | 0), j = (Y * image.w + X) * 4; s += TONE[Math.round(luma(image.data[j], image.data[j + 1], image.data[j + 2]))]; }
    L[i] = s / 9; LL[i] = L[i] * L[i];
  }
  const mean = box(L, w, h, R), sq = box(LL, w, h, R), a = new Float32Array(n), b = new Float32Array(n);
  for (let i = 0; i < n; i++) { const v = Math.max(0, sq[i] - mean[i] * mean[i]); a[i] = v / (v + 0.35); b[i] = mean[i] * (1 - a[i]); }
  return { w, h, a: box(a, w, h, R), b: box(b, w, h, R) };
}
function box(src, w, h, R) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) { let s = 0, n = 0; for (let x = 0; x < Math.min(R, w); x++) { s += src[y * w + x]; n++; } for (let x = 0; x < w; x++) { if (x + R < w) { s += src[y * w + x + R]; n++; } if (x - R - 1 >= 0) { s -= src[y * w + x - R - 1]; n--; } tmp[y * w + x] = s / n; } }
  for (let x = 0; x < w; x++) { let s = 0, n = 0; for (let y = 0; y < Math.min(R, h); y++) { s += tmp[y * w + x]; n++; } for (let y = 0; y < h; y++) { if (y + R < h) { s += tmp[(y + R) * w + x]; n++; } if (y - R - 1 >= 0) { s -= tmp[(y - R - 1) * w + x]; n--; } out[y * w + x] = s / n; } }
  return out;
}
const read = ({ w, h, a, b }, u, v, t) => {
  const x = Math.min(w - 1.001, Math.max(0, u * w - 0.5)), y = Math.min(h - 1.001, Math.max(0, v * h - 0.5)), i = (y | 0) * w + (x | 0), p = x - (x | 0), q = y - (y | 0), mix = (m) => (m[i] * (1 - p) + m[i + 1] * p) * (1 - q) + (m[i + w] * (1 - p) + m[i + w + 1] * p) * q;
  return mix(a) * t + mix(b);
};

/** What one photo shows at a point, for comparing: a small neighbourhood, because photos do not agree to the pixel. Null where it says nothing. */
export function lookAt(image, broad, u, v, wrap) {
  const c = [0, 0, 0], q = [0, 0, 0]; for (const [dx, dy] of [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]]) { sampleColor(image, Math.min(1, Math.max(0, u + dx * 0.004)), Math.min(1, Math.max(0, v + dy * 0.006)), wrap, q); for (let k = 0; k < 3; k++) c[k] += q[k] / 5; }
  if (Math.max(...c) < 7 || Math.min(...c) > 246) return null;
  const x = luma(...c) / 255;
  return { c, b: read(broad, u, v, tone(x * 255)), sure: 0.1 + 4 * x * (1 - x) };
}

/**
 * pairs: [[photo i, what it shows], [photo j, what it shows]] of the same spots. Per photo: `up`, how much brighter it gets
 * in its middle tones; `bend`, the scale that is meant in; `lift`, how much more than that its dark parts do; `hue`, a small correction per colour.
 */
const PIVOT = 0, FIRM = 0.012;
export function oneLight(pairs, n) {
  if (n < 2 || pairs.length < 12) return Array.from({ length: n }, () => ({ up: 0, lift: 0, bend: 1, hue: [0, 0, 0] }));
  if (pairs.length > 5000) { const k = pairs.length / 5000; pairs = Array.from({ length: 5000 }, (_, i) => pairs[Math.floor(i * k)]); }
  let best = null;
  for (const bend of [1, 0.6, 0]) {
    const list = settle(pairs, n, bend); let off = 0;
    for (const [[i, a], [j, b]] of pairs) { const x = lit(list[i], a), y = lit(list[j], b), w = Math.min(a.sure, b.sure); for (let k = 0; k < 3; k++) { const e = (x[k] - y[k]) / (x[k] + y[k] + 30); off += (w * e * e) / (e * e + 0.004); } }
    if (!best || off < best.off * 0.97) best = { off, list };
  }
  return best.list;
}
function settle(raw, n, bend) {
  const seen = new Map(), scale = (a) => seen.get(a) ?? seen.set(a, { ...a, t: a.c.map((v) => tone(v, bend)), l: tone(luma(...a.c), bend) }).get(a), pairs = raw.map(([[i, a], [j, b]]) => [[i, scale(a)], [j, scale(b)]]);
  // Each photo's word counts by what it can compare, or a photo with few shared spots would be left as it is.
  const N = 2 * n; let p = new Array(N).fill(0);
  const said = new Float64Array(n); for (const [[i, a], [j, b]] of pairs) { const w = Math.min(a.sure, b.sure); said[i] += w; said[j] += w; }
  const row = (a) => [1, PIVOT - a.b];
  for (const loose of [3, 3, 1.5, 1.5, 0.8, 0.8, 0.5, 0.5, 0.5, 0.5]) {
    const M = Array.from({ length: N }, () => new Array(N).fill(0)), r = new Array(N).fill(0);
    for (const [[i, a], [j, b]] of pairs) {
      const A = row(a), B = row(b), at = [2 * i, 2 * i + 1, 2 * j, 2 * j + 1], x = [A[0], A[1], -B[0], -B[1]], d = b.l - a.l; let e = -d; for (let k = 0; k < 4; k++) e += x[k] * p[at[k]];
      const w = Math.min(a.sure, b.sure) / (1 + (e / loose) ** 2) ** 2; for (let k = 0; k < 4; k++) { r[at[k]] += w * x[k] * d; for (let m = 0; m < 4; m++) M[at[k]][at[m]] += w * x[k] * x[m]; }
    }
    for (let i = 0; i < n; i++) { M[2 * i][2 * i] += FIRM * said[i] + 0.5; M[2 * i + 1][2 * i + 1] += FIRM * 3 * said[i] + 1; }
    // Flattening every photo to one grey would make them agree as well. So on the whole they keep their contrast.
    const all = said.reduce((x, y) => x + y, 0); for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) M[2 * i + 1][2 * j + 1] += (said[i] * said[j]) / all;
    p = solveLinear(M, r) ?? p;
  }
  const out = Array.from({ length: n }, (_, i) => ({ up: limit(p[2 * i], 1.6), lift: Math.min(0.6, Math.max(-0.35, p[2 * i + 1])), bend, hue: [0, 0, 0] }));
  // A photo with too little light gains more from being brightened than a good one can lose: the common light lies on the bright side.
  const down = out.reduce((s, g, i) => s + Math.max(0, -g.up) * said[i], 0) / said.reduce((s, x) => s + x, 1); for (const g of out) g.up += Math.min(0.35, down);
  for (let k = 0; k < 3; k++) {
    let g = new Array(n).fill(0); for (const loose of [1, 0.5, 0.3]) for (let it = 0; it < 30; it++) {
      const num = new Array(n).fill(0), den = Array.from(said, (s) => s * 0.05 + 1);
      for (const [[i, a], [j, b]] of pairs) { const x = (a.t[k] - a.l) * calm(change(out[i], a.b)), y = (b.t[k] - b.l) * calm(change(out[j], b.b)), e = x + g[i] - y - g[j], w = Math.min(a.sure, b.sure) / (1 + (e / loose) ** 2) ** 2; num[i] += w * (y + g[j] - x); den[i] += w; num[j] += w * (x + g[i] - y); den[j] += w; }
      g = g.map((_, i) => num[i] / den[i]);
    }
    g.forEach((v, i) => { out[i].hue[k] = limit(v, 0.3); });
  }
  return out;
}
// Shadows that are brightened show the colour noise of the camera, mostly blue: they come up a little greyer.
const calm = (d) => (d > 0 ? 1 / (1 + 0.35 * d) : 1);
const limit = (v, most) => Math.min(most, Math.max(-most, v));
const change = (g, b) => limit(g.up + g.lift * (PIVOT - b), 1.9);
/** The colour of a compared spot after the change. */
export const lit = (g, a) => { const d = change(g, a.b), c = calm(d), l = tone(luma(...a.c), g.bend); return a.c.map((v, k) => back(l + (tone(v, g.bend) - l) * c + d + g.hue[k], g.bend)); };

/** The photo as it will be shown. */
export function developed(image, g, broad) {
  if (Math.abs(g.up) < 0.02 && Math.abs(g.lift) < 0.02 && g.hue.every((v) => Math.abs(v) < 0.02)) return image;
  const { w, h, data } = image, out = new Uint8ClampedArray(data.length), { w: bw, h: bh, a, b } = broad, A = new Float32Array(bw), B = new Float32Array(bw), k = STEPS / (2 * SPAN), own = g.bend === 1 ? TONE : table(g.bend), BACK = Uint8ClampedArray.from({ length: STEPS + 1 }, (_, i) => Math.round(Math.min(255, back((i / STEPS) * 2 * SPAN - SPAN, g.bend))));
  const xs = new Float32Array(w), xi = new Int32Array(w); for (let x = 0; x < w; x++) { const v = Math.min(bw - 1.001, Math.max(0, ((x + 0.5) / w) * bw - 0.5)); xi[x] = v; xs[x] = v - xi[x]; }
  for (let y = 0, i = 0; y < h; y++) {
    const v = Math.min(bh - 1.001, Math.max(0, ((y + 0.5) / h) * bh - 0.5)), j = (v | 0) * bw, q = v - (v | 0); for (let x = 0; x < bw; x++) { A[x] = a[j + x] * (1 - q) + a[j + bw + x] * q; B[x] = b[j + x] * (1 - q) + b[j + bw + x] * q; }
    for (let x = 0; x < w; x++, i += 4) {
      const r = data[i], e = data[i + 1], l = data[i + 2], m = xi[x], p = xs[x], s = (luma(r, e, l) + 0.5) | 0, t = own[s], broadly = (A[m] * (1 - p) + A[m + 1] * p) * TONE[s] + B[m] * (1 - p) + B[m + 1] * p;
      let d = g.up - g.lift * (broadly - PIVOT); if (d > 1.9) d = 1.9; else if (d < -1.9) d = -1.9; const c = d > 0 ? 1 / (1 + 0.35 * d) : 1; d += SPAN + t * (1 - c);
      out[i] = BACK[((own[r] * c + d + g.hue[0]) * k + 0.5) | 0]; out[i + 1] = BACK[((own[e] * c + d + g.hue[1]) * k + 0.5) | 0]; out[i + 2] = BACK[((own[l] * c + d + g.hue[2]) * k + 0.5) | 0]; out[i + 3] = 255;
    }
  }
  return { w, h, data: out };
}
