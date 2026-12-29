// What stands behind something else. A photo sees a desk with a laptop on it, and where the laptop is there is no desk: walk
// one step to the side and the desk has a hole. Where a level surface is seen on both sides of the thing in
// front of it, it goes on behind it, as flat as it was and in its own colours. That is a guess, but the right one nearly every time.
import { solveLinear } from './solve.js';
import { rayToRoom } from './room.js';
import { basis } from './views.js';

const JUMP = 1.08, SAME = 1.045, REACH = 0.2, LOOK = 7, ALIKE = 130, LEVEL = 0.85; // reach: how far behind a thing, in photo widths; look: in grid steps; alike: how far apart the colours of both ends may be, 0 to 441; level: 1 is exactly level

/**
 * grid: { gw, gh, r: distance at every point, keep: is it furniture }. Returns { positions, uvs, indices, image } or null.
 */
export function buildBehind({ view, image }, { gw, gh, r, keep }, dims) {
  const n = gw * gh, pano = view.type === 'panorama', ahead = pano ? null : basis(view.yaw, view.pitch, view.roll).f, rays = new Float32Array(n * 3), lean = new Float32Array(n), inv = new Float32Array(n), reach = Math.round(gw * REACH);
  // Over a photo, 1 / depth of a flat surface is a linear function: that is how it is carried on.
  for (let y = 0, i = 0; y < gh; y++) for (let x = 0; x < gw; x++, i++) { const d = view.ray((x + 0.5) / gw, (y + 0.5) / gh); rays.set(d, i * 3); lean[i] = pano ? 1 : d[0] * ahead[0] + d[1] * ahead[1] + d[2] * ahead[2]; inv[i] = 1 / (r[i] * lean[i]); }
  // Right at an edge the colours of both sides mix, so they are taken a little away from it.
  const torn = new Uint8Array(n), starts = []; for (let y = 1; y < gh - 1; y++) for (let x = 1; x < gw - 1; x++) { const i = y * gw + x; let near = false; for (let q = 0; q < 4; q++) { const j = i + (q === 0 ? -1 : q === 1 ? 1 : q === 2 ? -gw : gw); if (r[j] * JUMP < r[i]) { torn[i] = 1; if (keep[j]) near = true; } else if (r[i] * JUMP < r[j]) torn[i] = 1; } if (near && keep[i]) starts.push(i); }
  const mixed = new Uint8Array(n); for (let y = 2; y < gh - 2; y++) for (let x = 2; x < gw - 2; x++) if (torn[y * gw + x]) for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) mixed[(y + b) * gw + x + a] = 1;
  // How the surface runs around a point, [per step across, per step down, here], and `tint`, its colour. Null where it is too small to tell.
  const kx = image.w / gw, ky = image.h / gh, known = new Map(), surface = (i) => { let f = known.get(i); if (f === undefined) known.set(i, (f = measure(i))); return f; };
  function measure(i) {
    const X = i % gw, Y = (i / gw) | 0, x0 = Math.max(0, X - LOOK), x1 = Math.min(gw - 1, X + LOOK), y0 = Math.max(0, Y - LOOK), y1 = Math.min(gh - 1, Y + LOOK), lo = r[i] / SAME, hi = r[i] * SAME; let many = 0, xx = 0, xy = 0, sx = 0, yy = 0, sy = 0, xd = 0, yd = 0, sd = 0, seen = 0;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const j = y * gw + x; if (!keep[j] || r[j] > hi || r[j] < lo) continue; const a = x - X, b = y - Y, d = inv[j]; many++; xx += a * a; xy += a * b; sx += a; yy += b * b; sy += b; xd += a * d; yd += b * d; sd += d;
      if (!mixed[j]) seen++;
    }
    const f = many > 40 && seen > 8 && solveLinear([[xx + many * 0.5, xy, sx], [xy, yy + many * 0.5, sy], [sx, sy, many]], [xd, yd, sd]); if (!f) return null;
    let err = 0; for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const j = y * gw + x; if (keep[j] && r[j] <= hi && r[j] >= lo) err += (f[0] * (x - X) + f[1] * (y - Y) + f[2] - inv[j]) ** 2; }
    return Math.sqrt(err / many) / inv[i] > 0.012 || !level(i, f) ? null : [f[0], f[1], f[2]]; // a crumpled thing says nothing about what it does out of sight
  }
  // Does it lie level, like the top of a table? Upright things end where you see them end: a guess behind those is wrong as often as right.
  function level(i, f) {
    const x = i % gw, y = (i / gw) | 0, a = x < gw - 6 ? 5 : -5, b = y < gh - 6 ? 5 : -5, at = (j, v) => { const t = 1 / (Math.max(1e-6, v) * lean[j]); return [rays[j * 3] * t, rays[j * 3 + 1] * t, rays[j * 3 + 2] * t]; }, o = at(i, f[2]), p = at(i + a, f[2] + f[0] * a), q = at(i + b * gw, f[2] + f[1] * b);
    const u = p.map((v, k) => v - o[k]), w = q.map((v, k) => v - o[k]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; return Math.abs(n[1]) > LEVEL * Math.hypot(...n);
  }
  const tints = new Map(), some = [0, 1, 2].map(() => new Uint8Array((2 * LOOK + 1) ** 2)), tint = (i) => {
    let c = tints.get(i); if (c) return c; const X = i % gw, Y = (i / gw) | 0, lo = r[i] / SAME, hi = r[i] * SAME; let m = 0;
    for (let y = Math.max(0, Y - LOOK); y <= Math.min(gh - 1, Y + LOOK); y++) for (let x = Math.max(0, X - LOOK); x <= Math.min(gw - 1, X + LOOK); x++) { const j = y * gw + x; if (!keep[j] || mixed[j] || r[j] > hi || r[j] < lo) continue; const o = ((((y + 0.5) * ky) | 0) * image.w + (((x + 0.5) * kx) | 0)) * 4; for (let k = 0; k < 3; k++) some[k][m] = image.data[o + k]; m++; }
    tints.set(i, (c = some.map((l) => l.subarray(0, m).sort()[m >> 1]))); return c;
  };
  // From every place where a surface disappears behind something nearer, straight on in all directions: does it come out again?
  const depth = new Float32Array(n), sum = new Float32Array(n), color = new Float32Array(n * 3), slope = new Float32Array(n * 2), TURNS = 16, ways = Array.from({ length: TURNS }, (_, k) => { const a = (k / TURNS) * 2 * Math.PI, m = Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))); return [Math.cos(a) / m, Math.sin(a) / m]; });
  // The same surface, if each of the two lies where the other says. Where a box touches the table the depth is the same, but not the way it runs.
  const same = (f, X, Y, i) => { const g = keep[i] ? surface(i) : null; if (!g) return null; const a = (i % gw) - X, b = ((i / gw) | 0) - Y; return Math.abs(f[2] + f[0] * a + f[1] * b - g[2]) < g[2] * 0.06 && Math.abs(g[2] - g[0] * a - g[1] * b - f[2]) < f[2] * 0.06 ? g : null; };
  for (const s of starts) {
    const f = surface(s); if (!f) continue; const X = s % gw, Y = (s / gw) | 0;
    for (const [a, b] of ways) {
      let g = null, steps = 1; for (; steps < reach; steps++) {
        const x = Math.round(X + a * steps), y = Math.round(Y + b * steps); if (x < 0 || y < 0 || x >= gw || y >= gh) break; const i = y * gw + x, v = f[2] + f[0] * (x - X) + f[1] * (y - Y), d = v / inv[i]; // below 1: hidden, about 1: there it is again
        if (d < 0.955) { if (v < inv[s] * 0.55 || !keep[i]) break; continue; } if (d > 1.03 + (0.04 * steps) / reach || !keep[i]) break; if (steps > 2 && (g = same(f, X, Y, i))) break;
      }
      if (!g) continue; const x = Math.round(X + a * (steps + LOOK)), y = Math.round(Y + b * (steps + LOOK)), on = x >= 0 && y >= 0 && x < gw && y < gh && same(f, X, Y, y * gw + x), c0 = tint(s), c1 = tint(on ? y * gw + x : Math.round(Y + b * steps) * gw + Math.round(X + a * steps)); // its colour a little further on, clear of what stands there
      const unlike = Math.hypot(c0[0] - c1[0], c0[1] - c1[1], c0[2] - c1[2]); if (unlike > ALIKE) continue; const trust = 1 / (steps * steps); // wood on one side and paper on the other: those are two things
      for (let q = 1; q < steps; q++) {
        const i = Math.round(Y + b * q) * gw + Math.round(X + a * q), t = q / steps, v = f[2] * (1 - t) + g[2] * t; if (v > inv[i] * 0.985) continue; const w = trust;
        // Two surfaces may be hidden here. The nearer one hides the other.
        if (sum[i]) { const was = depth[i] / sum[i]; if (v < was * 0.94) continue; if (v > was * 1.06) sum[i] = depth[i] = slope[i * 2] = slope[i * 2 + 1] = color[i * 3] = color[i * 3 + 1] = color[i * 3 + 2] = 0; }
        sum[i] += w; depth[i] += w * v; for (let c = 0; c < 2; c++) slope[i * 2 + c] += w * (f[c] * (1 - t) + g[c] * t); for (let c = 0; c < 3; c++) color[i * 3 + c] += w * (c0[c] * (1 - t) + c1[c] * t);
      }
    }
  }
  // Gaps between the lines, and bays between them: filled from the edge, as long as a place has the surface on half of its sides.
  for (let i = 0; i < n; i++) if (sum[i]) { depth[i] /= sum[i]; slope[i * 2] /= sum[i]; slope[i * 2 + 1] /= sum[i]; for (let c = 0; c < 3; c++) color[i * 3 + c] /= sum[i]; sum[i] = 1; }
  const around = [-1, 1, -gw, gw, -gw - 1, -gw + 1, gw - 1, gw + 1], across = [-1, 1, 0, 0, -1, 1, -1, 1], down = [0, 0, -1, 1, -1, -1, 1, 1], inner = (i) => i > gw && i < n - gw - 1 && i % gw > 0 && i % gw < gw - 1, asked = new Int8Array(n).fill(-1); let ask = []; const wonder = (i, round) => { for (const d of around) { const j = i + d; if (!sum[j] && asked[j] !== round && keep[j] && inner(j)) { asked[j] = round; ask.push(j); } } };
  for (let i = 0; i < n; i++) if (sum[i] && inner(i)) wonder(i, 0);
  for (let round = 1; round <= 40 && ask.length; round++) {
    const add = []; for (const i of ask) { let k = 0, v = 0, a = 0, b = 0; for (let q = 0; q < 8; q++) { const j = i + around[q]; if (!sum[j]) continue; k++; v += depth[j] - slope[j * 2] * across[q] - slope[j * 2 + 1] * down[q]; a += slope[j * 2]; b += slope[j * 2 + 1]; } if (k >= 4 && v / k < inv[i] * 0.985) { depth[i] = v / k; slope[i * 2] = a / k; slope[i * 2 + 1] = b / k; for (let c = 0; c < 3; c++) { let q = 0; for (const d of around) if (sum[i + d]) q += color[(i + d) * 3 + c]; color[i * 3 + c] = q / k; } add.push(i); } }
    for (const i of add) sum[i] = 1; ask = []; for (const i of add) wonder(i, round);
  }
  // Lines from different sides disagree a little: calmed down, it is one even surface.
  const inside = []; for (let i = 0; i < n; i++) if (sum[i] && inner(i)) inside.push(i);
  for (let round = 0; round < 24; round++) for (const i of inside) { const own = depth[i], lo = own * 0.95, hi = own * 1.05; let t = own, k = 1; for (let q = 0; q < 4; q++) { const j = i + around[q], v = sum[j] ? depth[j] : keep[j] ? inv[j] : 0; if (v > lo && v < hi) { t += v; k++; } } depth[i] = t / k; }
  const part = new Uint8Array(n), dst = new Float32Array(n), data = new Uint8ClampedArray(n * 4), wall = (i) => rayToRoom(view.pos, [rays[i * 3], rays[i * 3 + 1], rays[i * 3 + 2]], dims); let hidden = 0;
  for (let i = 0; i < n; i++) { data[i * 4 + 3] = 255; if (!sum[i]) continue; dst[i] = Math.max(r[i] * 1.03, 1 / (depth[i] * lean[i])); if (dst[i] > wall(i) * 0.995) continue; part[i] = 2; hidden++; }
  if (hidden < 60) return null;
  // The seen rim comes along, so that no gap is left; and the picture is carried on around the parts that are used.
  for (let i = gw; i < n - gw; i++) if (!part[i] && keep[i]) { let j = -1; for (let q = 0; q < 4; q++) { const m = i + around[q]; if (part[m] === 2 && Math.abs(dst[m] / r[i] - 1) < 0.05) { j = m; break; } } if (j < 0) continue; part[i] = 1; dst[i] = r[i]; color.copyWithin(i * 3, j * 3, j * 3 + 3); }
  let rim = []; for (let i = 0; i < n; i++) if (part[i]) rim.push(i); const done = Uint8Array.from(part); const mean = [0, 0, 0]; for (const i of rim) for (let c = 0; c < 3; c++) mean[c] += color[i * 3 + c] / rim.length;
  for (let step = 0; step < 6; step++) { const next = []; for (const i of rim) { const x = i % gw; for (const j of [x ? i - 1 : -1, x < gw - 1 ? i + 1 : -1, i - gw, i + gw]) if (j >= 0 && j < n && !done[j]) { done[j] = 1; color.copyWithin(j * 3, i * 3, i * 3 + 3); next.push(j); } } rim = next; }
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) data[i * 4 + c] = done[i] ? color[i * 3 + c] : mean[c];
  const pos = [], tex = [], tri = [], index = new Int32Array(n).fill(-1), vertex = (i) => { if (index[i] < 0) { index[i] = pos.length / 3; for (let k = 0; k < 3; k++) pos.push(view.pos[k] + rays[i * 3 + k] * dst[i]); tex.push(((i % gw) + 0.5) / gw, (((i / gw) | 0) + 0.5) / gh); } return index[i]; };
  const joined = (a, b, c) => { if (!part[a] || !part[b] || !part[c] || (part[a] === 1 && part[b] === 1 && part[c] === 1)) return; const lo = Math.min(dst[a], dst[b], dst[c]), hi = Math.max(dst[a], dst[b], dst[c]); if (hi / lo < JUMP) tri.push(vertex(a), vertex(b), vertex(c)); };
  for (let y = 0; y < gh - 1; y++) for (let x = 0; x < gw - 1; x++) { const a = y * gw + x, b = a + 1, c = a + gw, d = c + 1; if (part[b] && part[c]) { joined(a, c, b); joined(b, c, d); } else { joined(a, c, d); joined(a, d, b); } }
  return tri.length < 120 ? null : { positions: new Float32Array(pos), uvs: new Float32Array(tex), indices: new Uint32Array(tri), image: { w: gw, h: gh, data } };
}
