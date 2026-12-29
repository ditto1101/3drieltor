// Room frame, in metres. Origin is the floor corner between wall D and wall A.
// x runs along wall A (0..w), z runs away from it (0..l), y is up (0..h).
// Standing inside and turning right you face A, B, C, D in that order.
//
// A plain room is the box w x l x h. A room of another shape has an `outline` as well: the corners of its floor as
// [[x, z], ...] inside that box, in the order in which you meet them turning right. Walls are upright, the ceiling is flat.
export const WALLS = ['a', 'b', 'c', 'd'];
export const SURFACES = ['floor', 'ceiling', 'a', 'b', 'c', 'd'];

export const outlineOf = ({ w, l, outline }) => outline ?? [[0, 0], [w, 0], [w, l], [0, l]];
export const wallNames = (dims) => (dims.outline ? dims.outline.map((_, i) => `wall${i}`) : WALLS);
export const surfacesOf = (dims) => ['floor', 'ceiling', ...wallNames(dims)];

// The walls as segments: from (x, z) along (dx, dz), length, and the direction into the room (nx, nz). Kept per room.
const known = new WeakMap();
export function wallsOf(dims) {
  const key = dims.outline ?? dims; let s = known.get(key); if (s && (dims.outline || (s.w === dims.w && s.l === dims.l))) return s;
  const p = outlineOf(dims);
  s = p.map(([x, z], i) => { const [a, b] = p[(i + 1) % p.length], dx = a - x, dz = b - z, len = Math.hypot(dx, dz) || 1e-9; return { x, z, dx, dz, len, nx: -dz / len, nz: dx / len }; });
  s.w = dims.w; s.l = dims.l; known.set(key, s); return s;
}

// Every surface is origin + s*S + t*T with s to the right and t downwards in its texture.
export function surface(name, dims) {
  const { w, l, h } = dims;
  if (name === 'floor') return { o: [0, 0, 0], s: [w, 0, 0], t: [0, 0, l], n: [0, 1, 0], sw: w, sh: l };
  if (name === 'ceiling') return { o: [0, h, l], s: [w, 0, 0], t: [0, 0, -l], n: [0, -1, 0], sw: w, sh: l };
  const e = wallsOf(dims)[wallNames(dims).indexOf(name)]; if (!e) throw new Error(`Unknown surface ${name}`);
  return { o: [e.x, h, e.z], s: [e.dx, 0, e.dz], t: [0, -h, 0], n: [e.nx, 0, e.nz], sw: e.len, sh: h };
}

export const pointOn = (f, s, t) => [0, 1, 2].map((i) => f.o[i] + f.s[i] * s + f.t[i] * t);

// Corners of a side of the box as seen from inside: top-left, top-right, bottom-right, bottom-left.
export function wallCorners(name, { w, l, h }) {
  const f = surface(name, { w, l, h });
  return [pointOn(f, 0, 0), pointOn(f, 1, 0), pointOn(f, 1, 1), pointOn(f, 0, 1)];
}

/**
 * Distance along a ray (from a point inside the room) to the walls, floor or ceiling.
 * `lastHit()` tells what it met: 0 floor, 1 ceiling, 2 and up the walls in their order.
 */
let hit = 0;
export const lastHit = () => hit;
export function rayToRoom(o, d, dims) {
  let t = d[1] > 1e-9 ? (dims.h - o[1]) / d[1] : d[1] < -1e-9 ? -o[1] / d[1] : Infinity; hit = d[1] > 0 ? 1 : 0;
  const walls = wallsOf(dims);
  for (let i = 0; i < walls.length; i++) {
    const e = walls[i], into = d[0] * e.nx + d[2] * e.nz; if (into > -1e-9) continue; // seen from behind
    const k = ((e.x - o[0]) * e.nx + (e.z - o[2]) * e.nz) / into; if (k >= t || k < 0) continue;
    if (dims.outline) { const s = ((o[0] + d[0] * k - e.x) * e.dx + (o[2] + d[2] * k - e.z) * e.dz) / (e.len * e.len); if (s < -1e-6 || s > 1 + 1e-6) continue; }
    t = k; hit = 2 + i;
  }
  return t;
}

/** The same for many rays from one point (`rays`: three numbers each), written out because it runs for every room that is tried. */
export function raysToRoom(o, rays, dims, out, met = null, every = 1) {
  const walls = wallsOf(dims), n = walls.length, shaped = !!dims.outline, W = new Float64Array(n * 7), up = dims.h - o[1], down = -o[1];
  for (let i = 0; i < n; i++) { const e = walls[i], j = i * 7, q = 1 / (e.len * e.len); W[j] = e.nx; W[j + 1] = e.nz; W[j + 2] = (e.x - o[0]) * e.nx + (e.z - o[2]) * e.nz; W[j + 3] = ((o[0] - e.x) * e.dx + (o[2] - e.z) * e.dz) * q; W[j + 4] = e.dx * q; W[j + 5] = e.dz * q; }
  for (let m = 0; m * 3 < rays.length; m += every) {
    const dx = rays[m * 3], dy = rays[m * 3 + 1], dz = rays[m * 3 + 2]; let t = dy > 1e-9 ? up / dy : dy < -1e-9 ? down / dy : Infinity, h = dy > 0 ? 1 : 0;
    for (let i = 0, j = 0; i < n; i++, j += 7) {
      const into = dx * W[j] + dz * W[j + 1]; if (into > -1e-9) continue; const k = W[j + 2] / into; if (k >= t || k < 0) continue;
      if (shaped) { const s = W[j + 3] + (dx * W[j + 4] + dz * W[j + 5]) * k; if (s < -1e-6 || s > 1 + 1e-6) continue; }
      t = k; h = 2 + i;
    }
    out[m] = t; if (met) met[m] = h;
  }
  return out;
}

export function insideRoom(x, z, dims) {
  if (!dims.outline) return x >= 0 && z >= 0 && x <= dims.w && z <= dims.l;
  let inside = false; const p = dims.outline;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > z) !== (p[j][1] > z) && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) inside = !inside;
  return inside;
}
/** How far a place on the floor is from the nearest wall. */
export function toNearestWall(x, z, dims) {
  let best = Infinity;
  for (const e of wallsOf(dims)) { const s = Math.min(1, Math.max(0, ((x - e.x) * e.dx + (z - e.z) * e.dz) / (e.len * e.len))); best = Math.min(best, Math.hypot(e.x + e.dx * s - x, e.z + e.dz * s - z)); }
  return best;
}
export function floorArea(dims) {
  const p = outlineOf(dims); let s = 0; for (let i = 0; i < p.length; i++) { const [a, b] = p[i], [c, d] = p[(i + 1) % p.length]; s += a * d - c * b; } return s / 2;
}
/** Could this be a floor? Walls that do not cross or touch, none shorter than `least`, corners in the usual order. */
export function soundOutline(p, least = 0.1) {
  if (!Array.isArray(p) || p.length < 4 || p.length > 40 || !p.every((q) => Array.isArray(q) && q.length === 2 && q.every(Number.isFinite))) return false;
  const n = p.length, turn = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])), within = (a, b, c) => Math.min(a[0], b[0]) <= c[0] && c[0] <= Math.max(a[0], b[0]) && Math.min(a[1], b[1]) <= c[1] && c[1] <= Math.max(a[1], b[1]);
  for (let i = 0; i < n; i++) {
    const a = p[i], b = p[(i + 1) % n], c = p[(i + 2) % n]; if (Math.hypot(b[0] - a[0], b[1] - a[1]) < least) return false;
    if (turn(a, b, c) === 0 && (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) < 0) return false; // folds back onto itself
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; const d = p[j], e = p[(j + 1) % n];
      if ((turn(a, b, d) !== turn(a, b, e) && turn(d, e, a) !== turn(d, e, b)) || (!turn(a, b, d) && within(a, b, d)) || (!turn(d, e, a) && within(d, e, a))) return false;
    }
  }
  return floorArea({ outline: p }) > 0.6;
}
/** Metres to the walls straight ahead in the four directions. */
export const toWalls = (x, z, dims) => ({ a: rayToRoom([x, dims.h / 2, z], [0, 0, -1], dims), b: rayToRoom([x, dims.h / 2, z], [1, 0, 0], dims), c: rayToRoom([x, dims.h / 2, z], [0, 0, 1], dims), d: rayToRoom([x, dims.h / 2, z], [-1, 0, 0], dims) });

/** Cuts the floor into triangles: [a, b, c] as indices into the outline, all turning the same way. */
export function floorTriangles(p) {
  const left = p.map((_, i) => i), out = [], cross = (a, b, c) => (p[b][0] - p[a][0]) * (p[c][1] - p[a][1]) - (p[b][1] - p[a][1]) * (p[c][0] - p[a][0]);
  while (left.length > 3) {
    let cut = -1, size = -Infinity;
    for (let i = 0; i < left.length; i++) {
      const a = left[(i + left.length - 1) % left.length], b = left[i], c = left[(i + 1) % left.length], area = cross(a, b, c); if (area <= 1e-12) continue;
      if (left.some((q) => q !== a && q !== b && q !== c && cross(a, b, q) >= 0 && cross(b, c, q) >= 0 && cross(c, a, q) >= 0)) continue;
      // The roundest piece first: long slivers would flicker.
      const long = Math.max(Math.hypot(p[a][0] - p[b][0], p[a][1] - p[b][1]), Math.hypot(p[b][0] - p[c][0], p[b][1] - p[c][1]), Math.hypot(p[a][0] - p[c][0], p[a][1] - p[c][1])), round = area / (long * long); if (round > size) { size = round; cut = i; }
    }
    if (cut < 0) cut = 0;
    out.push([left[(cut + left.length - 1) % left.length], left[cut], left[(cut + 1) % left.length]]); left.splice(cut, 1);
  }
  out.push(left); return out;
}
