// Looks at all photos of a room at once and says where everything is: which way each photo faces, where the corners
// of its wall are, how big the room is compared to its height, and how far away every pixel is.
// `net(images, w, h)` runs the network: it returns { depth: [Float32Array per image], k, e } for images of w x h.
import { findRoom, fitRoom } from './align.js';
import { edgePixels, straighten } from './edges.js';
import { mergeDepth } from './depth.js';

const PATCH = 14, tick = () => new Promise((r) => setTimeout(r));
const snap = (v) => Math.max(PATCH * 8, Math.round(v / PATCH) * PATCH);

/** Picture sizes for the network: as large as `patches` allows, keeping the shape of the photos. */
export function netSize(photos, patches) {
  const wide = Math.max(...photos.map((p) => Math.min(1, p.w / p.h))), high = Math.max(...photos.map((p) => Math.min(1, p.h / p.w))), k = PATCH * Math.sqrt(patches / (wide * high));
  return { w: snap(wide * k), h: snap(high * k) };
}
// A photo fitted into a frame it may not fill: portrait and landscape can be looked at together.
export function placed(p, { w, h }) { const s = Math.min(w / p.w, h / p.h), pw = Math.min(w, Math.round(p.w * s)), ph = Math.min(h, Math.round(p.h * s)); return { x: (w - pw) >> 1, y: (h - ph) >> 1, w: pw, h: ph }; }
function cut(depth, frame, b) { if (b.w === frame.w && b.h === frame.h) return Float32Array.from(depth); const d = new Float32Array(b.w * b.h); for (let y = 0; y < b.h; y++) d.set(depth.subarray((y + b.y) * frame.w + b.x, (y + b.y) * frame.w + b.x + b.w), y * b.w); return d; }

/**
 * photos: [{ image: {w,h,data}, focal }]. Returns { photos: [{ seen, facing, look, corners, view }], dims } where look
 * counts quarter turns to the right from the first photo. Without a recognised room only `seen` and `facing` are filled in.
 */
export async function scanRoom(photos, net, { together = 4800, alone = 2304, onStep = () => {} } = {}) {
  const images = photos.map((p) => p.image), n = images.length, frame = netSize(images, Math.min(alone, Math.floor(together / n))), boxes = images.map((im) => placed(im, frame));
  await tick(); onStep('depth', 0);
  const all = await net(images, frame, boxes);
  const coarse = all.depth.map((d, i) => ({ w: boxes[i].w, h: boxes[i].h, depth: cut(d, frame, boxes[i]), k: [all.k[i * 9], 0, all.k[i * 9 + 2] - boxes[i].x, 0, all.k[i * 9 + 4], all.k[i * 9 + 5] - boxes[i].y, 0, 0, 1], e: all.e.slice(i * 12, i * 12 + 12) }));
  const fine = [];
  for (const [i, im] of images.entries()) {
    await tick(); onStep('depth', (i + 1) / (n + 1.5));
    const size = netSize([im], alone); if (size.w <= frame.w * 1.1) { fine.push(coarse[i]); continue; }
    const one = await net([im], size, [{ x: 0, y: 0, ...size }]); fine.push({ ...size, depth: Float32Array.from(one.depth[0]) });
  }
  await tick(); onStep('depth', 0.95); await tick();
  const merged = fine.map((f, i) => (f === coarse[i] ? f : mergeDepth(f, coarse[i]))), found = findRoom(coarse), out = photos.map((p, i) => ({ seen: { w: merged[i].w, h: merged[i].h, depth: merged[i].depth } }));
  if (!found) return { photos: out, dims: null };
  const more = photos.map((p, i) => { const edges = edgePixels(p.image), facing = straighten(edges, { yaw: (found.looks[i] * Math.PI) / 2 }, p.focal); return { focal: p.focal, edges: facing && edges, facing }; });
  // Three versions of the same depth; the room whose creases lie best on real lines is the right one.
  let best = null; for (const set of [merged, fine, coarse]) { await tick(); const f = fitRoom(set.map((s, i) => ({ w: s.w, h: s.h, depth: s.depth, ...more[i] })), found); if (f && (!best || f.score > best.score)) best = f; }
  if (!best) return { photos: out.map((p, i) => ({ ...p, facing: more[i].facing })), dims: null };
  return { dims: best.dims, photos: out.map((p, i) => ({ ...p, facing: more[i].facing, look: found.looks[i], corners: best.corners[i], view: JSON.parse(JSON.stringify(best.views[i])) })) };
}
