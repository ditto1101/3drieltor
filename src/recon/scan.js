// Looks at all photos of a room at once and says where everything is: where every photo was taken, how big the room is
// compared to its height, what shape its floor has, where the corners of the walls are, and how far away every pixel is.
// `net(images, w, h)` runs the network: it returns { depth: [Float32Array per image], k, e } for images of w x h.
import { findRoom, fitRoom } from './align.js';
import { edgePixels, edgeMaps, straighten } from './edges.js';
import { mergeDepth } from './depth.js';
import { findShape } from './shape.js';
import { tieTogether } from './tie.js';
import { perspectiveView } from './views.js';
import { wallCorners, WALLS } from './room.js';

const PATCH = 14, tick = () => new Promise((r) => setTimeout(r)), QUARTER = Math.PI / 2;
const snap = (v) => Math.max(PATCH * 8, Math.round(v / PATCH) * PATCH);

/** Picture sizes for the network: as large as `patches` allows, keeping the shape of the photos. */
export function netSize(photos, patches) {
  const wide = Math.max(...photos.map((p) => Math.min(1, p.w / p.h))), high = Math.max(...photos.map((p) => Math.min(1, p.h / p.w))), k = PATCH * Math.sqrt(patches / (wide * high));
  return { w: snap(wide * k), h: snap(high * k) };
}
// A photo fitted into a frame it may not fill: portrait and landscape can be looked at together.
export function placed(p, { w, h }) { const s = Math.min(w / p.w, h / p.h), pw = Math.min(w, Math.round(p.w * s)), ph = Math.min(h, Math.round(p.h * s)); return { x: (w - pw) >> 1, y: (h - ph) >> 1, w: pw, h: ph }; }
function cut(depth, frame, b) { if (b.w === frame.w && b.h === frame.h) return Float32Array.from(depth); const d = new Float32Array(b.w * b.h); for (let y = 0; y < b.h; y++) d.set(depth.subarray((y + b.y) * frame.w + b.x, (y + b.y) * frame.w + b.x + b.w), y * b.w); return d; }

// How much of a wall straight ahead a photo shows: the one that shows most of it measures it best.
const width = ({ image: { w }, focal }, { yaw, focal: guess }, look) => { const half = Math.atan(0.5 / (focal ?? guess)), off = Math.abs(Math.atan2(Math.sin(yaw - look * QUARTER), Math.cos(yaw - look * QUARTER))); return off > 0.6 ? 0 : (half * 2 - off * 1.2) * (w ? 1 : 0); };

/**
 * photos: [{ image: {w,h,data}, focal }]. Returns { photos: [{ seen, facing, look, corners, view, main }], dims } where look
 * counts quarter turns to the right from the first photo. The four walls are measured from the photos that show them best
 * (`main`); all others are then placed into that room (`view` is missing where that failed) and help with its shape:
 * dims.outline. `box` is the plain room before that, `shift` what was added to its coordinates. Without a recognised room only `seen` and `facing` are filled in. Lengths are in room heights.
 */
export async function scanRoom(photos, net, { together = 4800, alone = 2304, onStep = () => {} } = {}) {
  const n = photos.length, images = photos.map((p) => p.image), extra = n > 4 ? 1 + Math.ceil((n - 4) / 2) : 0, rounds = n + 1.5 + extra + 2; let done = 0;
  const step = async () => { await tick(); onStep('depth', Math.min(0.97, done++ / rounds)); await tick(); };
  // Some photos in one look of the network: their depth, cut back to the shape of each photo.
  const look = async (ids) => {
    await step(); const ims = ids.map((i) => images[i]), frame = netSize(ims, Math.min(alone, Math.floor(together / ids.length))), boxes = ims.map((im) => placed(im, frame)), all = await net(ims, frame, boxes);
    return all.depth.map((d, i) => ({ w: boxes[i].w, h: boxes[i].h, frame, depth: cut(d, frame, boxes[i]), k: [all.k[i * 9], 0, all.k[i * 9 + 2] - boxes[i].x, 0, all.k[i * 9 + 4], all.k[i * 9 + 5] - boxes[i].y, 0, 0, 1], e: all.e.slice(i * 12, i * 12 + 12) }));
  };
  // Many photos: a quick look at all of them tells which ones show the four walls, then those are looked at closely.
  let main = images.map((_, i) => i).slice(0, 4);
  if (n > 4) {
    const all = images.map((_, i) => i), first = findRoom(await look(all));
    if (first) { const best = [0, 1, 2, 3].map((q) => all.filter((i) => first.looks[i] === q).map((i) => [width(photos[i], first.poses[i], q) + (i < 4 ? 0.15 : 0), i]).sort((a, b) => b[0] - a[0])[0]).filter((b) => b?.[0] > 0).map((b) => b[1]); if (best.length >= 3) main = best.length < 4 ? [...best, ...all.filter((i) => !best.includes(i))].slice(0, 4) : best; }
  }
  const coarse = [], fine = [], near = await look(main); main.forEach((i, k) => { coarse[i] = near[k]; });
  const others = images.map((_, i) => i).filter((i) => !main.includes(i)), found = findRoom(near), poses = [];
  if (found) for (let k = 0; k < others.length; k += 2) {
    const pair = others.slice(k, k + 2), all = await look([...main, ...pair]), room = findRoom(all);
    pair.forEach((i, m) => { coarse[i] = all[4 + m]; if (room) poses[i] = { ...room.poses[4 + m], size: room.size, look: room.looks[4 + m] }; });
  }
  for (const [i, im] of images.entries()) {
    await step(); const size = netSize([im], alone), c = coarse[i]; if (c && size.w * size.h <= c.frame.w * c.frame.h * 1.2 && size.w <= c.w * 1.1) { fine[i] = c; continue; }
    // A photo looks the same every time it is looked at alone: `memo` keeps that for the next scan.
    const memo = photos[i].memo, key = `${size.w}x${size.h}`; if (memo?.[key]) { fine[i] = memo[key]; continue; }
    const one = await net([im], size, [{ x: 0, y: 0, ...size }]); fine[i] = { ...size, depth: Float32Array.from(one.depth[0]) }; if (memo) memo[key] = fine[i];
  }
  await tick(); onStep('depth', 0.97); await tick();
  const merged = fine.map((f, i) => (!coarse[i] ? { ...f, depth: f.depth.slice() } : f === coarse[i] ? f : mergeDepth(f, coarse[i]))), out = photos.map((p, i) => ({ seen: { w: merged[i].w, h: merged[i].h, depth: merged[i].depth }, main: main.includes(i) }));
  if (!found) return { photos: out, dims: null };
  // Which way every camera points, from straight lines. Quarter turns are counted from the first photo.
  const facing = (i, yaw) => { const edges = edgePixels(images[i]), f = straighten(edges, { yaw }, photos[i].focal); return { focal: photos[i].focal, edges: f && edges, facing: f }; };
  const shot = (set, i, m) => ({ w: set[i].w, h: set[i].h, depth: set[i].depth, ...m });
  const more = main.map((i, k) => facing(i, found.looks[k] * QUARTER)); main.forEach((i, k) => { out[i].facing = more[k].facing; });
  // Three versions of the same depth; the room whose creases lie best on real lines is the right one.
  const sets = [merged, fine, coarse]; let best = null;
  // Cameras start from the corners seen in the photos or from where the network put them: one wrong corner can throw a camera
  // across the room, and the network can be a little wrong everywhere.
  for (const set of sets) for (const trust of [false, true]) { await tick(); const f = fitRoom(main.map((i, k) => shot(set, i, more[k])), found, { trust }); if (f && (!best || f.score > best.score)) best = Object.assign(f, { set }); }
  if (!best) return { photos: out, dims: null };
  let room = best.dims; const place = (i, view, turn, corners) => Object.assign(out[i], { view: { ...view, project: undefined, ray: undefined, pixelsPerRadian: undefined }, look: turn, corners });
  main.forEach((i, k) => place(i, best.views[k], found.looks[k], best.corners[k]));
  // The other photos: the room is known now, only the place of the camera is not.
  const know = { ...Object.fromEntries(main.map((i, k) => [i, more[k]])) };
  for (const i of others) {
    await step(); const pose = poses[i]; if (!pose) continue; const m = (know[i] = facing(i, pose.yaw)); let top = null; out[i].facing = m.facing;
    for (const set of sets) { const f = fitRoom([shot(set, i, m)], { looks: [pose.look], poses: [pose], size: pose.size }, { room }); if (f && (!top || f.score > top.score)) top = f; }
    if (top && top.share[0] > 0.12) place(i, top.views[0], pose.look, null);
  }
  // With more witnesses the size of the room can be told better: all cameras and the box once more, together.
  const all = photos.map((_, i) => i).filter((i) => out[i].view);
  if (all.length > 4) {
    await step(); const f = fitRoom(all.map((i) => shot(best.set, i, know[i])), { looks: all.map((i) => out[i].look), size: { ...room, h: 1 } }, { from: all.map((i) => out[i].view) });
    if (f) { room = f.dims; all.forEach((i, k) => { place(i, f.views[k], out[i].look, out[i].main ? f.corners[k] : null); }); }
  }
  // What two photos both show must be in one place: this moves the cameras by the last hand's breadth.
  await step(); const used = photos.map((_, i) => i).filter((i) => out[i].view), maps = used.map((i) => (know[i].edges ? edgeMaps(know[i].edges, out[i].view) : null)), shots = used.map((i, k) => ({ image: images[i], ...merged[i], maps: maps[k] }));
  const tie = (r) => { const t = tieTogether(shots, used.map((i) => out[i].view), r); if (t) used.forEach((i, k) => { out[i].view = { ...t.views[k], project: undefined, ray: undefined, pixelsPerRadian: undefined }; }); return t; }, first = tie(room); if (first) room = first.room;
  // Every photo that has its place now says whether the room is more than a box.
  await step(); const shape = findShape(shots, used.map((i) => out[i].view), room, maps), plain = room, shift = shape?.shift ?? [0, 0]; let last = null;
  if (shape) { room = shape.room; used.forEach((i, k) => { out[i].view = shape.views[k]; }); await tick(); last = tie(room); }
  for (const i of main) { const v = perspectiveView(out[i].view), q = [0, 0, 0]; out[i].corners = wallCorners(WALLS[out[i].look], plain).map(([x, y, z]) => { v.project(x + shift[0], y, z + shift[1], q); return [q[0], q[1]]; }); }
  return { dims: room, box: plain, shift, shape, tied: [first?.off, last?.off], photos: out };
}
