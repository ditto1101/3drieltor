// Made-up rooms of other shapes: an outline with coloured walls and a cupboard, "photographed" by ray tracing.
import { rayToRoom, lastHit, wallsOf } from '../src/recon/room.js';
import { perspectiveView, basis } from '../src/recon/views.js';

const H = 2.7, box = (w, l, outline) => ({ w, l, h: H, ...(outline && { outline }) });
export const rooms = {
  plain: box(4.2, 5.2),
  L: box(5, 6, [[0, 0], [3.2, 0], [3.2, 2.1], [5, 2.1], [5, 6], [0, 6]]),
  column: box(4.4, 5.4, [[0, 0], [4.4, 0], [4.4, 5.4], [0, 5.4], [0, 3.2], [0.45, 3.2], [0.45, 2.6], [0, 2.6]]),
  niche: box(4.6, 5.8, [[0, 0.8], [1.2, 0.8], [1.2, 0], [3.4, 0], [3.4, 0.8], [4.6, 0.8], [4.6, 5.8], [0, 5.8]]),
  cut: box(4.6, 5.4, [[0, 0], [3.2, 0], [4.6, 1.3], [4.6, 5.4], [0, 5.4]]),
};
const COLOURS = [[205, 190, 170], [180, 195, 205], [200, 205, 185], [190, 180, 200], [210, 200, 190], [175, 185, 175], [195, 205, 210], [205, 185, 185]];
export function trace(dims, things, o, d) {
  let t = rayToRoom(o, d, dims), k = lastHit(), colour;
  for (const b of things) { let near = -Infinity, far = Infinity, side = 0; for (let i = 0; i < 3; i++) { const a = (b.lo[i] - o[i]) / d[i], c = (b.hi[i] - o[i]) / d[i]; if (Math.min(a, c) > near) { near = Math.min(a, c); side = i; } far = Math.min(far, Math.max(a, c)); } if (near > 0 && near < far && near < t) { t = near; colour = [90 + side * 30, 70 + side * 25, 55 + side * 20]; } }
  if (!colour) { const w = wallsOf(dims)[k - 2]; colour = k === 0 ? [135, 115, 95] : k === 1 ? [238, 238, 236] : COLOURS[(k - 2) % 8].map((v) => v * (0.86 + 0.14 * Math.abs(w.nx * 0.8 + w.nz * 0.6))); }
  return { t, colour };
}
export function shoot(dims, things, cam, w = 700) {
  const h = Math.round(w / cam.aspect), v = perspectiveView(cam), f = basis(cam.yaw, cam.pitch, cam.roll).f, data = new Uint8ClampedArray(w * h * 4), depth = new Float32Array(w * h);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { let c = [0, 0, 0]; for (const [a, b] of [[0.25, 0.25], [0.75, 0.75]]) { const r = v.ray((x + a) / w, (y + b) / h), s = trace(dims, things, cam.pos, r); c = c.map((q, k) => q + s.colour[k] / 2); if (a > 0.5) depth[i] = s.t * (r[0] * f[0] + r[1] * f[1] + r[2] * f[2]); } data.set([...c, 255], i * 4); }
  return { image: { w, h, data }, depth };
}
// Someone stands with the back to each wall in turn and takes a wide photo, a little off every time.
export function camerasOf(dims, spots) { return spots.map(([x, z, yaw], i) => ({ pos: [x, 1.45 + (i % 3) * 0.05, z], yaw: (yaw * Math.PI) / 180, pitch: -0.05 + (i % 2) * 0.03, roll: 0.01 * ((i % 3) - 1), focal: 0.41, aspect: 4 / 3 })); }
