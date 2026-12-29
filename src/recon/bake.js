// Projects the photos onto the inner surfaces of the room.
import { surfacesOf, surface, pointOn, rayToRoom, insideRoom, outlineOf } from './room.js';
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

// In a room with steps and columns a wall can hide another wall from the camera. Is this point in sight?
const inSight = (view, p, dims) => {
  if (!dims.outline) return true;
  const d = [p[0] - view.pos[0], p[1] - view.pos[1], p[2] - view.pos[2]], n = Math.hypot(...d) || 1e-6;
  return rayToRoom(view.pos, d.map((v) => v / n), dims) > n * 0.99 - 0.02;
};
// Asked for every 8th texel only, soft in between.
function sightMap(view, f, w, h, dims) {
  const S = 8, gw = Math.ceil(w / S) + 1, gh = Math.ceil(h / S) + 1, g = new Float32Array(gw * gh); let all = true;
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { const v = inSight(view, pointOn(f, Math.min(0.999, Math.max(0.001, (x * S) / w)), Math.min(0.999, Math.max(0.001, (y * S) / h))), dims) ? 1 : 0; g[y * gw + x] = v; all &&= !!v; }
  if (all) return null;
  return (x, y) => { const a = x / S, b = y / S, i = a | 0, j = b | 0, p = a - i, q = b - j, k = j * gw + i; const v = (g[k] * (1 - p) + g[k + 1] * p) * (1 - q) + (g[k + gw] * (1 - p) + g[k + gw + 1] * p) * q; return v > 0.98 ? 1 : v * v * v * 0.5; };
}
// Which part of each row of the floor picture lies inside the room: [from, to] pairs in texels.
function rows(f, w, h, dims) {
  const p = outlineOf(dims);
  return Array.from({ length: h }, (_, y) => {
    const z = f.o[2] + (f.t[2] * (y + 0.5)) / h, xs = [];
    for (let i = 0; i < p.length; i++) { const [ax, az] = p[i], [bx, bz] = p[(i + 1) % p.length]; if (az > z !== bz > z) xs.push(((ax + ((z - az) / (bz - az)) * (bx - ax)) / dims.w) * w); }
    return xs.sort((a, b) => a - b);
  });
}

/** `rough`: the viewer paints the walls with the photos themselves, and this is only what shows through where no photo looks. */
export function bakeSurfaces(shots, dims, rough = false) {
  const SURFACES = surfacesOf(dims);
  const views = shots.map((s) => ({
    ...s, wrap: s.view.type === 'panorama', res: s.view.pixelsPerRadian(s.image.w),
    mask: s.ratio && { w: s.ratio.w, h: s.ratio.h, data: grownMask(s.ratio, s.view.type === 'panorama', rough ? Math.round(s.ratio.w / 55) : 4) }, // a filling may keep a wide berth of furniture and its shadow
    tight: rough && s.ratio ? { w: s.ratio.w, h: s.ratio.h, data: grownMask(s.ratio, false) } : null,
  }));
  const gains = matchExposure(views, dims);
  views.forEach((s, i) => { if (gains[i].some((g) => Math.abs(g - 1) > 0.01)) s.image = shots[i].image = developed(s.image, gains[i]); });
  const result = {};
  for (const name of SURFACES) {
    const f = surface(name, dims);
    const { w, h } = rough ? textureSize(f, 150, 1024) : textureSize(f);
    const color = new Float32Array(w * h * 3), weight = new Float32Array(w * h), clear = new Float32Array(w * h), shown = new Uint8Array(w * h);
    const uv = [0, 0, 0], c = [0, 0, 0], flat = name === 'floor' || name === 'ceiling', spans = flat && dims.outline ? rows(f, w, h, dims) : null;
    views.forEach((s) => {
      const near = f.n[0] * (s.view.pos[0] - f.o[0]) + f.n[1] * (s.view.pos[1] - f.o[1]) + f.n[2] * (s.view.pos[2] - f.o[2]); if (near <= 0) return; // it faces away, like the far side of a column
      const sight = dims.outline ? sightMap(s.view, f, w, h, dims) : null;
      for (let y = 0, i = 0; y < h; y++) {
        const t = (y + 0.5) / h;
        for (let x = 0; x < w; x++, i++) {
          const a = (x + 0.5) / w;
          const px = f.o[0] + f.s[0] * a + f.t[0] * t, py = f.o[1] + f.s[1] * a + f.t[1] * t, pz = f.o[2] + f.s[2] * a + f.t[2] * t;
          if (!s.view.project(px, py, pz, uv)) continue;
          const plain = sight ? sight(x, y) : 1; if (plain <= 0.001) continue; // another wall is in the way
          const open = s.mask ? 1 - sample(s.mask, uv[0], uv[1], s.wrap) : 1;
          if (open > 0.01 || (s.tight && sample(s.tight, uv[0], uv[1]) < 0.99)) shown[i] = 1;
          if (open <= 0.01) continue;
          const dx = px - s.view.pos[0], dy = py - s.view.pos[1], dz = pz - s.view.pos[2];
          const d2 = dx * dx + dy * dy + dz * dz + 1e-6;
          // Pixels per metre this photo really has here; the sharpest photo should win.
          const density = (s.res * near) / d2;
          const edge = s.wrap ? 1 : Math.min(1, Math.min(uv[0], 1 - uv[0], uv[1], 1 - uv[1]) * 12);
          const k = (density * density * density * density * edge * edge + 1e-9) * open * open * plain;
          sampleColor(s.image, uv[0], uv[1], s.wrap, c);
          color[i * 3] += c[0] * k; color[i * 3 + 1] += c[1] * k; color[i * 3 + 2] += c[2] * k;
          weight[i] += k; clear[i] = Math.max(clear[i], open);
        }
      }
    });
    let seen = 0, all = 0;
    const counts = spans && ((i) => { const s = spans[(i / w) | 0], x = (i % w) + 0.5; let n = 0; while (n < s.length && s[n] <= x) n++; return n & 1; });
    for (let i = 0; i < weight.length; i++) {
      const inside = !counts || counts(i); if (inside) { all++; seen += shown[i]; }
      if (!weight[i]) continue;
      color[i * 3] /= weight[i]; color[i * 3 + 1] /= weight[i]; color[i * 3 + 2] /= weight[i];
      weight[i] = clear[i]; // soft edge towards the parts that have to be filled in
    }
    result[name] = { image: fillHoles(color, weight, w, h, flat ? 0 : 2), coverage: seen / (all || 1), area: (f.sw * f.sh * all) / weight.length };
  }
  // A surface nobody photographed at all, like the far side of a column, takes the colour of the walls beside it, or else of all walls.
  const known = SURFACES.filter((n) => result[n].coverage > 0.02), walls = SURFACES.filter((n) => n !== 'floor' && n !== 'ceiling');
  for (const n of SURFACES) if (!known.includes(n)) {
    const i = walls.indexOf(n), beside = i < 0 ? [] : [walls.at(i - 1), walls[(i + 1) % walls.length]].filter((k) => known.includes(k));
    paint(result[n].image, average((beside.length ? beside : known.filter((k) => k !== 'floor')).map((k) => result[k].image)));
  }
  const area = SURFACES.reduce((s, n) => s + result[n].area, 0);
  return { surfaces: result, gains, coverage: SURFACES.reduce((s, n) => s + result[n].coverage * result[n].area, 0) / area };
}

function average(images) {
  const c = [0, 0, 0]; let n = 0;
  for (const im of images) for (let i = 0; i < im.data.length; i += 4 * 97) { for (let k = 0; k < 3; k++) c[k] += im.data[i + k]; n++; }
  return n ? c.map((v) => v / n) : [200, 205, 215];
}
function paint(im, c) { for (let i = 0; i < im.data.length; i += 4) for (let k = 0; k < 3; k++) im.data[i + k] = c[k]; }

// Phones expose every shot differently. Compare photos where they see the same spot and even them out. A plain factor would
// burn the windows out, so brightness moves along a curve that keeps black black and white white: factor g near black, 1 / g near white.
// That is `bend` 1, the way phones do it. A plain camera only multiplies: `bend` 0. The photos themselves show which it is.
const tone = (v, bend) => { const x = Math.min(0.985, Math.max(0.015, v / 255)); return Math.log(x / (1 - bend * x)); };
export const curve = (g, bend = 1) => { const t = new Float32Array(256); for (let i = 0; i < 256; i++) t[i] = Math.min(255, (g * i) / (1 + bend * (g - 1) * (i / 255))); return t; };
// Near black and near white a tiny difference is a huge step on that curve, so mid tones say most.
const sure = (c) => { const x = (c[0] + c[1] + c[2]) / 765; return (4 * x * (1 - x)) ** 2; };
function matchExposure(views, dims) {
  const n = views.length, same = views.map(() => [1, 1, 1]);
  if (n < 2) return same;
  let pairs = []; const uv = [0, 0, 0];
  for (const name of surfacesOf(dims)) {
    const f = surface(name, dims), flat = name === 'floor' || name === 'ceiling'; if (!flat && f.sw < 0.4) continue;
    for (let a = 0.03; a < 1; a += 0.045) for (let b = 0.03; b < 1; b += 0.045) {
      const p = pointOn(f, a, b), seen = []; if (flat && dims.outline && !insideRoom(p[0], p[2], dims)) continue;
      views.forEach((s, i) => {
        if (!s.view.project(p[0], p[1], p[2], uv) || !inSight(s.view, p, dims)) return;
        if (s.mask && sample(s.mask, uv[0], uv[1], s.wrap) > 0) return;
        // A small neighbourhood, because photos do not agree to the pixel.
        const c = [0, 0, 0], q = [0, 0, 0]; for (const [dx, dy] of [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]]) { sampleColor(s.image, Math.min(1, Math.max(0, uv[0] + dx * 0.004)), Math.min(1, Math.max(0, uv[1] + dy * 0.006)), s.wrap, q); for (let k = 0; k < 3; k++) c[k] += q[k] / 5; }
        if (Math.max(...c) > 7 && Math.min(...c) < 246) seen.push([i, c, sure(c)]);
      });
      for (let i = 0; i < seen.length; i++) for (let j = i + 1; j < seen.length; j++) pairs.push([seen[i], seen[j]]);
    }
  }
  if (pairs.length < 12) return same;
  if (pairs.length > 9000) { const k = pairs.length / 9000; pairs = Array.from({ length: 9000 }, (_, i) => pairs[Math.floor(i * k)]); }
  const solve = (value, limit) => {
    const g = new Array(n).fill(0);
    for (const loose of [2, 1, 0.5]) for (let it = 0; it < 40; it++) {
      const num = new Array(n).fill(0), den = new Array(n).fill(pairs.length * 0.01 + 1);
      for (const [[i, ci, si], [j, cj, sj]] of pairs) {
        const a = value(ci), b = value(cj), e = a + g[i] - (b + g[j]), w = Math.min(si, sj) / (1 + (e / loose) ** 2) ** 2;
        num[i] += w * (b + g[j] - a); den[i] += w; num[j] += w * (a + g[i] - b); den[j] += w;
      }
      for (let i = 0; i < n; i++) g[i] = num[i] / den[i];
    }
    return g.map((v) => Math.min(limit, Math.max(-limit, v)));
  };
  let best = null;
  for (const bend of [1, 0.75, 0.4, 0]) {
    const mean = (c) => (tone(c[0], bend) + tone(c[1], bend) + tone(c[2], bend)) / 3, light = solve(mean, 1.7), gains = views.map(() => Object.assign([1, 1, 1], { bend }));
    for (let k = 0; k < 3; k++) solve((c) => tone(c[k], bend) - mean(c), 0.3).forEach((v, i) => { gains[i][k] = Math.exp(light[i] + v); });
    // How different the same spot still looks in two photos.
    const maps = gains.map((g) => g.map((v) => curve(v, bend))); let off = 0;
    for (const [[i, a], [j, b]] of pairs) for (let k = 0; k < 3; k++) { const x = maps[i][k][Math.round(a[k])], y = maps[j][k][Math.round(b[k])], e = (x - y) / (x + y + 30); off += (e * e) / (e * e + 0.004); }
    if (!best || off < best.off * 0.97) best = { off, gains };
  }
  return best.gains;
}
// The photo as it will be shown.
export function developed(image, gain) {
  const t = gain.map((g) => curve(g, gain.bend)), { w, h, data } = image, out = new Uint8ClampedArray(data.length);
  for (let i = 0; i < data.length; i += 4) { out[i] = t[0][data[i]]; out[i + 1] = t[1][data[i + 1]]; out[i + 2] = t[2][data[i + 2]]; out[i + 3] = 255; }
  return { w, h, data: out };
}

/**
 * Fills what no photo shows (behind and under furniture). Coarse colour comes from the
 * surroundings (push-pull), fine grain is borrowed from a visible patch so a floor still reads as a floor.
 */
// On walls the first `across` steps look sideways only: behind an armchair there is more of the same
// wall, not the garden from the window above it.
export function fillHoles(color, weight, w, h, across = 0) {
  const levels = [{ w, h, c: color, a: typical(color, weight, w, h, across ? 8 : 1) }];
  // Halved upwards, down to a single point: what is seen only in the last column still reaches everything else.
  while (levels.at(-1).w > 1 || levels.at(-1).h > 1) {
    const p = levels.at(-1), flat = levels.length <= across && p.w > 8, nw = (p.w + 1) >> 1, nh = flat ? p.h : (p.h + 1) >> 1, rows = flat ? 1 : 2;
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
  }
  for (let l = levels.length - 2; l >= 0; l--) {
    const p = levels[l], q = levels[l + 1];
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
      const i = y * p.w + x, a = l ? p.a[i] : weight[i];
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

// What lies under furniture looks like most of the floor, not like the dark or coloured rim right next to the furniture.
// A wall is compared at the same height only (in `bands`): below a window there is wall, not more window.
function typical(color, weight, w, h, bands) {
  const middle = (from, to) => { const v = [[], [], []]; for (let i = from; i < to; i += 23) if (weight[i] >= 1) for (let k = 0; k < 3; k++) v[k].push(color[i * 3 + k]); return v[0].length < 60 ? null : v.map((c) => c.sort((a, b) => a - b)[c.length >> 1]); };
  const all = middle(0, w * h) ?? [0, 0, 0], row = (b) => Math.min(h, Math.max(0, Math.round((b * h) / bands))) * w, mids = Array.from({ length: bands }, (_, b) => middle(row(b - 0.5), row(b + 1.5)) ?? all);
  return weight.map((a, i) => { if (!a) return 0; const mid = mids[Math.floor((((i / w) | 0) * bands) / h)]; return a * (0.004 + Math.exp(-((color[i * 3] - mid[0]) ** 2 + (color[i * 3 + 1] - mid[1]) ** 2 + (color[i * 3 + 2] - mid[2]) ** 2) / 1800)); });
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
