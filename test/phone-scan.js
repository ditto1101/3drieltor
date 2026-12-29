// What an iPhone with LiDAR would send of a made-up room: its own world (turned and shifted anyhow), pictures lying on their
// side, distances in millimetres with the noise and the holes of a real sensor, and a position that drifts while you walk.
import { outlineOf, wallsOf } from '../src/recon/room.js';
import { basis } from '../src/recon/views.js';
import { trace } from './shape-room.js';

const chance = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const add = (a, b, k) => a.map((v, i) => v + b[i] * k), neg = (v) => v.map((q) => -q);

/** things: boxes { lo, hi, kind }. path: [{ pos, yaw, pitch, roll }] in the room. world: { spin, move: [x, z], floor } takes the room into the world of the phone. */
export function phoneScan(dims, things, path, { turn = 1, w = 640, h = 480, dw = 256, dh = 192, wide = 0.74, world = { spin: 0.7, move: [1.3, -2.1], floor: -1.42 }, noise = 0.006, drift = 0, floors = true, pictures = true, openings = [], seed = 7 } = {}) {
  const r = chance(seed), bell = () => (r() + r() + r() - 1.5) * 1.2, c = Math.cos(world.spin), s = Math.sin(world.spin);
  const way = ([x, y, z]) => [x * c - z * s, y, x * s + z * c], out = (p) => { const [x, y, z] = way(p); return [x + world.move[0], y + world.floor, z + world.move[1]]; };
  const matrix = (x, y, z, p) => [...way(x), 0, ...way(y), 0, ...way(z), 0, ...out(p), 1], up = [0, 1, 0];
  const plate = (e, t, y, len, high) => matrix([e.dx / e.len, 0, e.dz / e.len], up, [e.nx, 0, e.nz], [e.x + e.dx * t, y, e.z + e.dz * t]);
  const walls = wallsOf(dims), raw = { floors: floors ? [{ corners: outlineOf(dims).map(([x, z]) => out([x + bell() * noise, 0, z + bell() * noise])) }] : [] };
  raw.walls = walls.map((e) => ({ m: plate(e, 0.5, dims.h / 2), w: e.len, h: dims.h + bell() * noise })).sort(() => r() - 0.5);
  for (const kind of ['door', 'window']) raw[`${kind}s`] = openings.filter((o) => o.kind === kind).map((o) => ({ m: plate(walls[o.wall], o.at, o.y + o.h / 2), w: o.w, h: o.h }));
  raw.openings = []; raw.objects = things.map(({ lo, hi, kind = 'table' }) => ({ kind, m: matrix([1, 0, 0], up, [0, 0, 1], lo.map((v, i) => (v + hi[i]) / 2)), size: hi.map((v, i) => v - lo[i]) }));
  raw.shots = path.map((cam, n) => {
    const b = basis(cam.yaw, cam.pitch, cam.roll ?? 0), right = [b.r, neg(b.u), neg(b.r), b.u][turn], top = [b.u, b.r, neg(b.u), neg(b.r)][turn], f = b.f;
    const k = [w * wide, w * wide, w * 0.503, h * 0.494], ray = (x, y) => { const d = add(add(f, right, (x - k[2]) / k[0]), top, -(y - k[3]) / k[1]), l = Math.hypot(...d); return { d: d.map((q) => q / l), l }; };
    const mm = new Uint16Array(dw * dh); for (let y = 0, i = 0; y < dh; y++) for (let x = 0; x < dw; x++, i++) { const { d, l } = ray(((x + 0.5) * w) / dw, ((y + 0.5) * h) / dh), z = trace(dims, things, cam.pos, d).t / l; mm[i] = z > 5 || r() < 0.01 ? 0 : Math.round((z + bell() * noise * z * 0.5) * 1000); }
    let image = null; if (pictures) { const data = new Uint8ClampedArray(w * h * 4); for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { const { t, colour } = trace(dims, things, cam.pos, ray(x + 0.5, y + 0.5).d), k2 = cam.light ?? 1; data.set([colour[0] * k2, colour[1] * k2, colour[2] * k2, 255], i * 4); } image = { w, h, data }; }
    const lost = add(cam.pos, [bell(), bell() * 0.4, bell()], n ? drift : 0); return { m: matrix(right, top, neg(f), lost), k, w, h, sharp: cam.sharp ?? 1, image, depth: { mm, w: dw, h: dh }, true: cam };
  });
  return raw;
}

/** Somebody walks round the middle of the room and looks at the walls, a little up and a little down. */
export function walk(dims, n = 12, away = 0.32) {
  const [cx, cz] = dims.middle ?? [dims.w / 2, dims.l / 2];
  return Array.from({ length: n }, (_, i) => { const a = (i / n) * 2 * Math.PI, look = a; return { pos: [cx - Math.sin(a) * dims.w * away * 0.6, 1.45 + 0.05 * (i % 3), cz + Math.cos(a) * dims.l * away * 0.6], yaw: Math.atan2(Math.sin(look), Math.cos(look)), pitch: [-0.28, 0.12, -0.08][i % 3], roll: 0.03 * ((i % 3) - 1) }; });
}
