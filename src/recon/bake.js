// Projects the photos onto the six inner surfaces of the room.
import { SURFACES, surface, pointOn } from './room.js';
import { sample, sampleColor } from './depth.js';

export function textureSize(f, maxPpm = 380, maxSide = 2048) {
  const ppm = Math.min(maxPpm, maxSide / Math.max(f.sw, f.sh));
  return { w: Math.max(8, Math.round(f.sw * ppm)), h: Math.max(8, Math.round(f.sh * ppm)) };
}

// Furniture grown by a few pixels, so its outline is not printed on the wall behind it.
function grownMask({ w, h, mask }, wrap, grow = 4) {
  let now = mask;
  for (let k = 0; k < grow; k++) {
    const next = now.slice();
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (now[y * w + x]) continue;
        const l = x ? x - 1 : wrap ? w - 1 : 0, r = x < w - 1 ? x + 1 : wrap ? 0 : x;
        if (now[y * w + l] || now[y * w + r] || (y && now[(y - 1) * w + x]) || (y < h - 1 && now[(y + 1) * w + x])) next[y * w + x] = 1;
      }
    }
    now = next;
  }
  return now;
}

export function bakeSurfaces(shots, dims) {
  const views = shots.map((s) => ({
    ...s, wrap: s.view.type === 'panorama', res: s.view.pixelsPerRadian(s.image.w),
    mask: s.ratio && { w: s.ratio.w, h: s.ratio.h, data: grownMask(s.ratio, s.view.type === 'panorama') },
  }));
  const gains = matchExposure(views, dims);
  const result = {};
  for (const name of SURFACES) {
    const f = surface(name, dims);
    const { w, h } = textureSize(f);
    const color = new Float32Array(w * h * 3), weight = new Float32Array(w * h), clear = new Float32Array(w * h);
    const uv = [0, 0, 0], c = [0, 0, 0];
    views.forEach((s, vi) => {
      const g = gains[vi];
      const near = Math.abs(f.n[0] * (s.view.pos[0] - f.o[0]) + f.n[1] * (s.view.pos[1] - f.o[1]) + f.n[2] * (s.view.pos[2] - f.o[2]));
      for (let y = 0, i = 0; y < h; y++) {
        const t = (y + 0.5) / h;
        for (let x = 0; x < w; x++, i++) {
          const a = (x + 0.5) / w;
          const px = f.o[0] + f.s[0] * a + f.t[0] * t, py = f.o[1] + f.s[1] * a + f.t[1] * t, pz = f.o[2] + f.s[2] * a + f.t[2] * t;
          if (!s.view.project(px, py, pz, uv)) continue;
          const open = s.mask ? 1 - sample(s.mask, uv[0], uv[1], s.wrap) : 1;
          if (open <= 0.01) continue;
          const dx = px - s.view.pos[0], dy = py - s.view.pos[1], dz = pz - s.view.pos[2];
          const d2 = dx * dx + dy * dy + dz * dz + 1e-6;
          // Pixels per metre this photo really has here; the sharpest photo should win.
          const density = (s.res * near) / d2;
          const edge = s.wrap ? 1 : Math.min(1, Math.min(uv[0], 1 - uv[0], uv[1], 1 - uv[1]) * 12);
          const k = (density * density * density * density * edge * edge + 1e-9) * open * open;
          sampleColor(s.image, uv[0], uv[1], s.wrap, c);
          color[i * 3] += c[0] * g[0] * k; color[i * 3 + 1] += c[1] * g[1] * k; color[i * 3 + 2] += c[2] * g[2] * k;
          weight[i] += k; clear[i] = Math.max(clear[i], open);
        }
      }
    });
    let seen = 0;
    for (let i = 0; i < weight.length; i++) {
      if (!weight[i]) continue;
      seen++;
      color[i * 3] /= weight[i]; color[i * 3 + 1] /= weight[i]; color[i * 3 + 2] /= weight[i];
      weight[i] = clear[i]; // soft edge towards the parts that have to be filled in
    }
    result[name] = { image: fillHoles(color, weight, w, h, name.length === 1 ? 2 : 0), coverage: seen / weight.length, area: f.sw * f.sh };
  }
  // A surface nobody photographed at all takes the average colour of the walls.
  const known = SURFACES.filter((n) => result[n].coverage > 0.02);
  for (const n of SURFACES) if (result[n].coverage <= 0.02) paint(result[n].image, average(known.filter((k) => k !== 'floor').map((k) => result[k].image)));
  const area = SURFACES.reduce((s, n) => s + result[n].area, 0);
  return { surfaces: result, gains, coverage: SURFACES.reduce((s, n) => s + result[n].coverage * result[n].area, 0) / area };
}

function average(images) {
  const c = [0, 0, 0]; let n = 0;
  for (const im of images) for (let i = 0; i < im.data.length; i += 4 * 97) { for (let k = 0; k < 3; k++) c[k] += im.data[i + k]; n++; }
  return n ? c.map((v) => v / n) : [200, 205, 215];
}
function paint(im, c) { for (let i = 0; i < im.data.length; i += 4) for (let k = 0; k < 3; k++) im.data[i + k] = c[k]; }

// Phones expose every shot differently. Compare photos where they see the same spot and even them out.
function matchExposure(views, dims) {
  const n = views.length;
  const gains = views.map(() => [1, 1, 1]);
  if (n < 2) return gains;
  const pairs = [];
  const uv = [0, 0, 0];
  for (const name of SURFACES) {
    const f = surface(name, dims);
    for (let a = 0.05; a < 1; a += 0.06) for (let b = 0.05; b < 1; b += 0.06) {
      const p = pointOn(f, a, b);
      const seen = [];
      views.forEach((s, i) => {
        if (!s.view.project(p[0], p[1], p[2], uv)) return;
        if (s.mask && sample(s.mask, uv[0], uv[1], s.wrap) > 0) return;
        const c = [0, 0, 0]; sampleColor(s.image, uv[0], uv[1], s.wrap, c);
        if (Math.min(...c) > 12 && Math.max(...c) < 245) seen.push([i, c.map(Math.log)]);
      });
      for (let i = 0; i < seen.length; i++) for (let j = i + 1; j < seen.length; j++) pairs.push([seen[i], seen[j]]);
    }
  }
  if (pairs.length < 12) return gains;
  for (let k = 0; k < 3; k++) {
    const g = new Array(n).fill(0);
    for (let it = 0; it < 60; it++) {
      const num = new Array(n).fill(0), den = new Array(n).fill(pairs.length * 0.05 + 1);
      for (const [[i, ci], [j, cj]] of pairs) {
        const e = ci[k] + g[i] - (cj[k] + g[j]);
        const w = Math.abs(e) < 0.5 ? 1 : 0.1;
        num[i] += w * (cj[k] + g[j] - ci[k]); den[i] += w;
        num[j] += w * (ci[k] + g[i] - cj[k]); den[j] += w;
      }
      for (let i = 0; i < n; i++) g[i] = num[i] / den[i];
    }
    g.forEach((v, i) => { gains[i][k] = Math.exp(Math.min(0.5, Math.max(-0.5, v))); });
  }
  return gains;
}

/**
 * Fills what no photo shows (behind and under furniture). Coarse colour comes from the
 * surroundings (push-pull), fine grain is borrowed from a visible patch so a floor still reads as a floor.
 */
// On walls the first `across` steps look sideways only: behind an armchair there is more of the same
// wall, not the garden from the window above it.
export function fillHoles(color, weight, w, h, across = 0) {
  const levels = [{ w, h, c: color, a: weight }];
  while (levels.at(-1).w > 2 || levels.at(-1).h > 2) {
    const p = levels.at(-1), flat = levels.length <= across && p.w > 8, nw = Math.max(1, p.w >> 1), nh = flat ? p.h : Math.max(1, p.h >> 1), rows = flat ? 1 : 2;
    p.rows = rows;
    const c = new Float32Array(nw * nh * 3), a = new Float32Array(nw * nh);
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
      const i = y * nw + x; let s = 0;
      for (let dy = 0; dy < rows; dy++) for (let dx = 0; dx < 2; dx++) {
        const j = Math.min(p.h - 1, y * rows + dy) * p.w + Math.min(p.w - 1, x * 2 + dx), k = p.a[j];
        c[i * 3] += p.c[j * 3] * k; c[i * 3 + 1] += p.c[j * 3 + 1] * k; c[i * 3 + 2] += p.c[j * 3 + 2] * k; s += k;
      }
      if (s) { c[i * 3] /= s; c[i * 3 + 1] /= s; c[i * 3 + 2] /= s; a[i] = Math.min(1, s); }
    }
    levels.push({ w: nw, h: nh, c, a });
    if (nw === 1 && nh === 1) break;
  }
  for (let l = levels.length - 2; l >= 0; l--) {
    const p = levels[l], q = levels[l + 1];
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
      const i = y * p.w + x, a = p.a[i];
      if (a >= 1) continue;
      const fx = Math.min(q.w - 1, Math.max(0, x / 2 - 0.25)), fy = p.rows === 1 ? y : Math.min(q.h - 1, Math.max(0, y / 2 - 0.25));
      const x0 = fx | 0, y0 = fy | 0, x1 = Math.min(q.w - 1, x0 + 1), y1 = Math.min(q.h - 1, y0 + 1), tx = fx - x0, ty = fy - y0;
      for (let k = 0; k < 3; k++) {
        const v = (q.c[(y0 * q.w + x0) * 3 + k] * (1 - tx) + q.c[(y0 * q.w + x1) * 3 + k] * tx) * (1 - ty) + (q.c[(y1 * q.w + x0) * 3 + k] * (1 - tx) + q.c[(y1 * q.w + x1) * 3 + k] * tx) * ty;
        p.c[i * 3 + k] = p.c[i * 3 + k] * a + v * (1 - a);
      }
    }
  }
  addGrain(color, weight, w, h);
  const out = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { out[i * 4] = color[i * 3]; out[i * 4 + 1] = color[i * 3 + 1]; out[i * 4 + 2] = color[i * 3 + 2]; out[i * 4 + 3] = 255; }
  return { w, h, data: out };
}

// Copies the fine texture (boards, carpet, plaster) of the calmest fully visible square into the filled parts.
function addGrain(color, weight, w, h) {
  let holes = 0;
  for (let i = 0; i < weight.length; i++) holes += weight[i] < 1 ? 1 : 0;
  if (holes < weight.length * 0.01 || holes > weight.length * 0.95) return;
  const W = w + 1, known = new Float64Array(W * (h + 1)), sum = new Float64Array(W * (h + 1)), sq = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, j = (y + 1) * W + x + 1, g = color[i * 3 + 1];
    known[j] = known[j - 1] + known[j - W] - known[j - W - 1] + weight[i];
    sum[j] = sum[j - 1] + sum[j - W] - sum[j - W - 1] + g;
    sq[j] = sq[j - 1] + sq[j - W] - sq[j - W - 1] + g * g;
  }
  const box = (t, x, y, n) => t[(y + n) * W + x + n] - t[y * W + x + n] - t[(y + n) * W + x] + t[y * W + x];
  // Prefer a large calm patch; take a smaller one when the large ones contain windows or pictures.
  let pick = null;
  for (const n of [256, 192, 128, 80, 48]) {
    if (n > w || n > h) continue;
    for (let y = 0; y + n <= h; y += 8) for (let x = 0; x + n <= w; x += 8) {
      if (box(known, x, y, n) < n * n - 0.5) continue;
      const m = box(sum, x, y, n) / (n * n), v = box(sq, x, y, n) / (n * n) - m * m;
      if (!pick || v < pick.v) pick = { x, y, v, n };
    }
    if (pick && pick.v < 90) break;
  }
  if (!pick || pick.v > 700) return;
  {
    const best = pick, n = pick.n;
    const R = Math.max(4, n >> 5);
    const grain = new Float32Array(n * n * 3);
    for (let k = 0; k < 3; k++) {
      const t = new Float64Array((n + 1) * (n + 1));
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) t[(y + 1) * (n + 1) + x + 1] = t[(y + 1) * (n + 1) + x] + t[y * (n + 1) + x + 1] - t[y * (n + 1) + x] + color[((best.y + y) * w + best.x + x) * 3 + k];
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const x0 = Math.max(0, x - R), x1 = Math.min(n, x + R + 1), y0 = Math.max(0, y - R), y1 = Math.min(n, y + R + 1);
        const mean = (t[y1 * (n + 1) + x1] - t[y0 * (n + 1) + x1] - t[y1 * (n + 1) + x0] + t[y0 * (n + 1) + x0]) / ((x1 - x0) * (y1 - y0));
        grain[(y * n + x) * 3 + k] = color[((best.y + y) * w + best.x + x) * 3 + k] - mean;
      }
    }
    const fold = (v) => { const m = v % (2 * n); return m < n ? m : 2 * n - 1 - m; };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (weight[i] >= 1) continue;
      const g = (fold(y) * n + fold(x)) * 3;
      for (let k = 0; k < 3; k++) color[i * 3 + k] += grain[g + k] * (1 - weight[i]);
    }
  }
}
