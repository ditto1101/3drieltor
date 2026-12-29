// Turns furniture (everything in front of the bare room) into real geometry you can walk around.
import { insideRoom } from './room.js';
import { sample } from './depth.js';

// Smooth on a surface, but never halfway between two of them: such a point would hang in the air at the edge.
function crisp(map, u, v, wrap) {
  const { w, h, data } = map, x = u * w - 0.5, y = v * h - 0.5, x0 = Math.floor(x), y0 = Math.min(h - 1, Math.max(0, Math.floor(y))), y1 = Math.min(h - 1, y0 + 1), X = (a) => (wrap ? (a + w) % w : Math.min(w - 1, Math.max(0, a))), a = data[y0 * w + X(x0)], b = data[y0 * w + X(x0 + 1)], c = data[y1 * w + X(x0)], d = data[y1 * w + X(x0 + 1)];
  if (Math.max(a, b, c, d) < Math.min(a, b, c, d) * 1.05) return sample(map, u, v, wrap);
  return data[Math.min(h - 1, Math.max(0, (v * h) | 0)) * w + X((u * w) | 0)];
}

export function buildRelief(shot, dims, others = []) {
  const { view, ratio, image } = shot;
  const pano = view.type === 'panorama';
  const gw = pano ? 840 : shot.seen ? 600 : 420, gh = pano ? 420 : Math.round(gw / view.aspect);
  const n = gw * gh;
  const r = new Float32Array(n), P = new Float32Array(n * 3), keep = new Uint8Array(n);
  const uv = [0, 0, 0], far = { w: ratio.w, h: ratio.h, data: ratio.far };
  for (let y = 0, i = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++, i++) {
      const u = (x + 0.5) / gw, v = (y + 0.5) / gh;
      const ray = view.ray(u, v), t = crisp(far, u, v, pano); r[i] = t;
      for (let a = 0; a < 3; a++) P[i * 3 + a] = view.pos[a] + ray[a] * t;
      if (ratio.mask[Math.min(ratio.h - 1, (v * ratio.h) | 0) * ratio.w + Math.min(ratio.w - 1, (u * ratio.w) | 0)] && !betterSeen(P[i * 3], P[i * 3 + 1], P[i * 3 + 2])) keep[i] = 1;
    }
  }
  // With several photos each object is modelled once, by the photo that shows it best.
  function betterSeen(x, y, z) {
    if (!others.length) return false;
    const mine = quality(shot, x, y, z);
    return others.some((o) => o !== shot && quality(o, x, y, z) > mine * 1.02);
  }
  function quality(s, x, y, z) {
    if (!s.view.project(x, y, z, uv)) return 0;
    const edge = Math.min(1, Math.min(uv[0], 1 - uv[0], uv[1], 1 - uv[1]) * 8);
    return (s.view.pixelsPerRadian(s.image.w) * edge) / Math.hypot(x - s.view.pos[0], y - s.view.pos[1], z - s.view.pos[2]);
  }

  const index = new Int32Array(n).fill(-1);
  const pos = [], tex = [], tri = [];
  const add = (i, u) => { pos.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); tex.push(u, (((i / gw) | 0) + 0.5) / gh); return pos.length / 3 - 1; };
  const vertex = (i) => (index[i] < 0 ? (index[i] = add(i, ((i % gw) + 0.5) / gw)) : index[i]);
  // Where the panorama wraps, texture coordinates run past 1 instead of jumping back to 0.
  const beyond = new Map();
  const wrapped = (i) => { if (!beyond.has(i)) beyond.set(i, add(i, 1 + ((i % gw) + 0.5) / gw)); return beyond.get(i); };
  // A jump in depth is the edge of an object, not a surface: no triangle is stretched across it.
  const joined = (...c) => { let lo = Infinity, hi = 0; for (const i of c) { if (!keep[i]) return false; lo = Math.min(lo, r[i]); hi = Math.max(hi, r[i]); } return hi / lo < 1.08; };
  for (let y = 0; y < gh - 1; y++) {
    for (let x = 0; x < (pano ? gw : gw - 1); x++) {
      const last = x === gw - 1;
      const a = y * gw + x, b = y * gw + ((x + 1) % gw), c = a + gw, d = b + gw;
      const B = last ? wrapped : vertex;
      if (joined(a, b, c, d)) tri.push(vertex(a), vertex(c), B(b), B(b), vertex(c), B(d));
      else if (joined(a, b, c)) tri.push(vertex(a), vertex(c), B(b));
      else if (joined(b, c, d)) tri.push(B(b), vertex(c), B(d));
      else if (joined(a, b, d)) tri.push(vertex(a), B(d), B(b));
      else if (joined(a, c, d)) tri.push(vertex(a), vertex(c), B(d));
    }
  }
  const mesh = dropSpecks({ positions: new Float32Array(pos), uvs: new Float32Array(tex), indices: new Uint32Array(tri) });
  smoothOutline(mesh, view);
  return Object.assign(mesh, { grid: { gw, gh, r, keep } });
}

// The grid leaves a saw-tooth outline. Outline points slide along the photo, so colour stays true.
function smoothOutline(mesh, view, rounds = 6) {
  const { indices, uvs, positions } = mesh, N = positions.length / 3;
  // An edge that only one triangle has is on the outline. Sorted, equal edges lie side by side.
  const sides = new Float64Array(indices.length);
  for (let i = 0; i < indices.length; i += 3) for (let k = 0; k < 3; k++) { const a = indices[i + k], b = indices[i + ((k + 1) % 3)]; sides[i + k] = Math.min(a, b) * N + Math.max(a, b); }
  sides.sort();
  const near = new Map();
  for (let i = 0; i < sides.length; i++) {
    const key = sides[i]; if (key === sides[i + 1] || key === sides[i - 1]) continue;
    const a = Math.floor(key / N), b = key % N;
    (near.get(a) ?? near.set(a, []).get(a)).push(b); (near.get(b) ?? near.set(b, []).get(b)).push(a);
  }
  const outline = [...near].filter(([, l]) => l.length === 2);
  const dist = new Map(outline.map(([v]) => [v, Math.hypot(positions[v * 3] - view.pos[0], positions[v * 3 + 1] - view.pos[1], positions[v * 3 + 2] - view.pos[2])]));
  for (let round = 0; round < rounds; round++) {
    const moved = outline.map(([v, [a, b]]) => [v, 0.5 * uvs[v * 2] + 0.25 * (uvs[a * 2] + uvs[b * 2]), 0.5 * uvs[v * 2 + 1] + 0.25 * (uvs[a * 2 + 1] + uvs[b * 2 + 1]), 0.5 * dist.get(v) + 0.25 * ((dist.get(a) ?? dist.get(v)) + (dist.get(b) ?? dist.get(v)))]);
    for (const [v, u, t, d] of moved) { uvs[v * 2] = u; uvs[v * 2 + 1] = t; dist.set(v, d); }
  }
  for (const [v] of outline) {
    const ray = view.ray(uvs[v * 2], uvs[v * 2 + 1]), d = dist.get(v);
    for (let k = 0; k < 3; k++) positions[v * 3 + k] = view.pos[k] + ray[k] * d;
  }
}

// Removes tiny floating crumbs left by depth noise.
function dropSpecks(mesh, minTriangles = 60) {
  const n = mesh.positions.length / 3;
  const parent = new Int32Array(n).map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const { indices } = mesh;
  for (let i = 0; i < indices.length; i += 3) { const a = find(indices[i]); parent[find(indices[i + 1])] = a; parent[find(indices[i + 2])] = a; }
  const size = new Int32Array(n);
  for (let i = 0; i < indices.length; i += 3) size[find(indices[i])]++;
  const map = new Int32Array(n).fill(-1);
  const pos = [], uv = [], tri = [];
  for (let i = 0; i < indices.length; i += 3) {
    if (size[find(indices[i])] < minTriangles) continue;
    for (let k = 0; k < 3; k++) {
      const v = indices[i + k];
      if (map[v] < 0) { map[v] = pos.length / 3; pos.push(mesh.positions[v * 3], mesh.positions[v * 3 + 1], mesh.positions[v * 3 + 2]); uv.push(mesh.uvs[v * 2], mesh.uvs[v * 2 + 1]); }
      tri.push(map[v]);
    }
  }
  return { positions: new Float32Array(pos), uvs: new Float32Array(uv), indices: new Uint32Array(tri) };
}

// Paints everything the relief does not use with a flat tone: the file gets much smaller.
export function trimTexture(shot, maxWidth) {
  const { image, ratio, view } = shot;
  const pano = view.type === 'panorama';
  const w = Math.min(maxWidth, image.w), h = Math.round((w * image.h) / image.w);
  const B = 16, bw = Math.ceil(w / B), bh = Math.ceil(h / B);
  const used = new Uint8Array(bw * bh);
  for (let y = 0; y < ratio.h; y++) for (let x = 0; x < ratio.w; x++) {
    if (!ratio.mask[y * ratio.w + x]) continue;
    const bx = Math.min(bw - 1, ((x / ratio.w) * bw) | 0), by = Math.min(bh - 1, ((y / ratio.h) * bh) | 0);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const X = pano ? (bx + dx + bw) % bw : bx + dx, Y = by + dy;
      if (X >= 0 && X < bw && Y >= 0 && Y < bh) used[Y * bw + X] = 1;
    }
  }
  const data = new Uint8ClampedArray(w * h * 4);
  const same = w === image.w;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
    data[i + 3] = 255;
    if (!used[((y / B) | 0) * bw + ((x / B) | 0)]) { data[i] = 96; data[i + 1] = 100; data[i + 2] = 110; continue; }
    if (same) { data[i] = image.data[i]; data[i + 1] = image.data[i + 1]; data[i + 2] = image.data[i + 2]; continue; }
    const sx = Math.min(image.w - 1, ((x + 0.5) * image.w / w) | 0), sy = Math.min(image.h - 1, ((y + 0.5) * image.h / h) | 0), j = (sy * image.w + sx) * 4;
    data[i] = image.data[j]; data[i + 1] = image.data[j + 1]; data[i + 2] = image.data[j + 2];
  }
  return { w, h, data };
}

/**
 * Floor plan of what blocks your way, in 10 cm cells: 1 = furniture. Photos do not agree to the centimetre and people
 * move between them, so a place that another photo looks right through is free, and so is where the photographer stood.
 */
const BANDS = [0.18, 0.5, 0.85, 1.2, 1.55, 1.85];
export function occupancy(meshes, dims, shots = [], cell = 0.1) {
  const nx = Math.ceil(dims.w / cell), nz = Math.ceil(dims.l / cell);
  const tall = BANDS.length - 1, hits = new Uint16Array(nx * nz * tall), uv = [0, 0, 0];
  for (const m of meshes) {
    for (let i = 0; i < m.indices.length; i += 3) {
      const [a, b, c] = [m.indices[i] * 3, m.indices[i + 1] * 3, m.indices[i + 2] * 3], y = (m.positions[a + 1] + m.positions[b + 1] + m.positions[c + 1]) / 3;
      if (y < BANDS[0] || y > BANDS[tall]) continue;
      const cx = Math.floor((m.positions[a] + m.positions[b] + m.positions[c]) / 3 / cell), cz = Math.floor((m.positions[a + 2] + m.positions[b + 2] + m.positions[c + 2]) / 3 / cell);
      if (cx >= 0 && cz >= 0 && cx < nx && cz < nz) hits[(cz * nx + cx) * tall + BANDS.findLastIndex((v) => y >= v)]++;
    }
  }
  const through = (x, y, z) => shots.some(({ view: v, ratio: r }) => {
    if (v.type !== 'photo' || !r || !v.project(x, y, z, uv)) return false;
    return sample({ w: r.w, h: r.h, data: r.far }, uv[0], uv[1]) > Math.hypot(x - v.pos[0], y - v.pos[1], z - v.pos[2]) + 0.3;
  });
  const cells = Array.from({ length: nx * nz }, (_, i) => {
    const x = ((i % nx) + 0.5) * cell, z = (Math.floor(i / nx) + 0.5) * cell;
    if (!insideRoom(x, z, dims)) return 1;
    if (shots.length > 1 && shots.some(({ view: v }) => Math.hypot(v.pos[0] - x, v.pos[2] - z) < 0.6)) return 0;
    let n = 0; for (let b = 0; b < tall; b++) { const k = hits[i * tall + b]; if (k && !(shots.length > 1 && through(x, (BANDS[b] + BANDS[b + 1]) / 2, z))) n += k; }
    return n >= 3 ? 1 : 0;
  });
  if (shots.length > 1) connect(cells, nx, nz, cell, shots.map(({ view: v }) => v.pos), (i) => insideRoom(((i % nx) + 0.5) * cell, (Math.floor(i / nx) + 0.5) * cell, dims));
  return { cell, nx, nz, cells };
}

// The photographer walked from one spot to the next, so there is a way. Where furniture seems to close it, the
// cheapest passage is opened: along free floor as far as possible, through as little furniture as possible.
function connect(cells, nx, nz, cell, spots, inside) {
  const at = ([x, , z]) => Math.min(nz - 3, Math.max(2, Math.floor(z / cell))) * nx + Math.min(nx - 3, Math.max(2, Math.floor(x / cell)));
  const tight = cells.map((_, i) => { let n = 0; const x = i % nx, z = (i / nx) | 0; for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) if (a * a + b * b < 7) n += x + a < 1 || z + b < 1 || x + a >= nx - 1 || z + b >= nz - 1 ? 3 : cells[(z + b) * nx + x + a]; return n; });
  const cost = new Float32Array(cells.length).fill(Infinity), back = new Int32Array(cells.length).fill(-1), open = new Set([at(spots[0])]); cost[at(spots[0])] = 0;
  while (open.size) {
    let i = -1; for (const j of open) if (i < 0 || cost[j] < cost[i]) i = j; open.delete(i);
    const x = i % nx; for (const j of [x ? i - 1 : -1, x < nx - 1 ? i + 1 : -1, i - nx, i + nx]) { if (j < 0 || j >= cells.length || !inside(j)) continue; const c = cost[i] + 1 + tight[j] * 2; if (c < cost[j] - 1e-6) { cost[j] = c; back[j] = i; open.add(j); } }
  }
  for (const s of spots) for (let i = at(s); i >= 0; i = back[i]) { const x = i % nx, z = (i / nx) | 0; for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) if (a * a + b * b < 10 && x + a >= 0 && z + b >= 0 && x + a < nx && z + b < nz && inside((z + b) * nx + x + a)) cells[(z + b) * nx + x + a] = 0; }
}
