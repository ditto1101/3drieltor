// A made-up room with known colours and one table, "photographed" by ray tracing from four spots.
import { perspectiveView } from '../src/recon/views.js';
import { rayToRoom } from '../src/recon/room.js';
import { dot } from '../src/recon/solve.js';

export const dims = { w: 4, l: 5, h: 2.6 };
export const table = { lo: [1.5, 0, 2], hi: [2.5, 0.75, 3] };
export const base = { a: [200, 90, 80], b: [80, 180, 90], c: [90, 110, 210], d: [210, 200, 90], floor: [150, 120, 90], ceiling: [230, 230, 235] };

export function roomColor(p) {
  const e = 1e-3;
  const name = p[1] < e ? 'floor' : p[1] > dims.h - e ? 'ceiling' : p[2] < e ? 'a' : p[0] > dims.w - e ? 'b' : p[2] > dims.l - e ? 'c' : 'd';
  const check = (Math.floor(p[0] * 2 + 1e-6) + Math.floor(p[1] * 2 + 1e-6) + Math.floor(p[2] * 2 + 1e-6)) & 1;
  return base[name].map((v) => v * (check ? 1 : 0.85));
}
export function trace(o, d) {
  let t = rayToRoom(o, d, dims), hit = null, near = -Infinity, far = Infinity;
  for (let k = 0; k < 3; k++) {
    const a = (table.lo[k] - o[k]) / d[k], b = (table.hi[k] - o[k]) / d[k];
    near = Math.max(near, Math.min(a, b)); far = Math.min(far, Math.max(a, b));
  }
  if (near > 0 && near < far && near < t) { t = near; hit = [40, 40, 60]; }
  return { t, color: hit ?? roomColor(o.map((v, k) => v + d[k] * t)) };
}
export function shoot(cam, w = 480) {
  const h = Math.round(w / cam.aspect), view = perspectiveView(cam);
  const data = new Uint8ClampedArray(w * h * 4), disparity = new Float32Array(w * h);
  const fwd = [Math.sin(cam.yaw) * Math.cos(cam.pitch), Math.sin(cam.pitch), -Math.cos(cam.yaw) * Math.cos(cam.pitch)];
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    const ray = view.ray((x + 0.5) / w, (y + 0.5) / h), { t, color } = trace(cam.pos, ray);
    data.set([...color.map((v) => v * cam.exposure), 255], i * 4);
    disparity[i] = 3.7 / (t * dot(ray, fwd)) + 0.4; // relative depth, the way the network gives it
  }
  return { view, image: { w, h, data, disparity } };
}
const common = { focal: 0.55, aspect: 4 / 3, roll: 0 };
export const cams = {
  a: { ...common, pos: [2.2, 1.5, 4.6], yaw: 0.05, pitch: -0.1, exposure: 1 },
  b: { ...common, pos: [0.35, 1.5, 2.4], yaw: Math.PI / 2, pitch: -0.1, exposure: 0.85 },
  c: { ...common, pos: [1.8, 1.5, 0.4], yaw: Math.PI, pitch: -0.1, exposure: 1.1 },
  d: { ...common, pos: [3.65, 1.5, 2.6], yaw: -Math.PI / 2, pitch: -0.1, exposure: 0.95 },
};

