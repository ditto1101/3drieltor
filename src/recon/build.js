// Photos in, walkable room out. Runs the same in a browser worker and in Node.
import { depthTiles, ratioMap, photoRatio, measuredRatio } from './depth.js';
import { bakeSurfaces } from './bake.js';
import { buildRelief, trimTexture, occupancy } from './relief.js';
import { writeGlb, surfaceMesh } from './glb.js';
import { surfacesOf } from './room.js';
import { buildBehind } from './behind.js';
import { simplify, ready } from './compact.js';

/**
 * shots: [{ view, image: {w,h,data}, seen, extra }]; `extra` photos come last and only help to paint the walls; estimateDepth(image) -> {w,h,data} (bigger = nearer), or null.
 * encodePicture(image, quality) -> Uint8Array. onStep(name, fraction) reports progress.
 */
export async function buildRoom({ shots, dims, openings, estimateDepth, encodePicture, onStep = () => {} }) {
  await ready;
  const names = surfacesOf(dims);
  const work = shots.map((s) => ({ ...s, ratio: s.seen ? (s.seen.metric ? measuredRatio(s.view, s.seen, dims, s.extra ? null : s.image) : photoRatio(s.view, s.seen, dims)) : null }));
  if (estimateDepth) {
    const all = work.map((s) => depthTiles(s.view, s.image));
    const total = all.reduce((n, t) => n + t.length, 0);
    let done = 0;
    for (let i = 0; i < work.length; i++) {
      for (const tile of all[i]) {
        onStep('depth', done / total);
        tile.disparity = await estimateDepth(tile.image);
        tile.image = null;
        done++;
      }
      work[i].ratio = ratioMap(work[i].view, all[i], dims);
    }
  }
  onStep('surfaces', 0);
  await tick();
  // Photos that carry their own full camera are layered by the viewer (walk/layers.js); others are cut to fit each other here.
  const main = work.filter((s) => !s.extra), layered = main.length > 1 && work.every((s) => s.view.type === 'photo' && s.ratio);
  const { surfaces, coverage, light } = bakeSurfaces(work, dims, layered);
  onStep('furniture', 0);
  await tick();
  // Pictures are packed on the side; the file waits for them at the end.
  const packing = [], pack = (mesh, image, quality) => { const p = encodePicture(image, quality).then((bytes) => { mesh.picture = bytes; }); p.catch(() => {}); packing.push(p); return mesh; };
  const meshes = names.map((name) => pack({ name, ...surfaceMesh(name, dims) }, surfaces[name].image, 0.82));
  const reliefs = [], behind = []; // behind: what goes on where something nearer hides it
  for (const [i, s] of main.entries()) {
    if (!s.ratio) continue; onStep('furniture', i / main.length);
    const m = buildRelief(s, dims, layered ? [] : work);
    // A photo of a bare wall has no furniture, but the viewer still paints the walls with it: it comes along on one empty triangle.
    if (m.indices.length < 180) { if (layered) reliefs.push(pack({ name: `furniture_${i}`, positions: new Float32Array(9).fill(0.01), uvs: new Float32Array(6), indices: new Uint32Array([0, 1, 2]), doubleSided: true }, s.image, 0.8)); continue; }
    const pano = s.view.type === 'panorama';
    const b = buildBehind(s, m.grid, dims); if (b) behind.push(pack({ name: `behind_${i}`, ...simplify(b, 0.02, 0.4), doubleSided: true }, b.image, 0.75));
    reliefs.push(pack({ name: `furniture_${i}`, full: m, ...simplify(m), doubleSided: true }, work.length > 1 ? s.image : trimTexture(s, pano ? 4096 : 2048), 0.8)); await tick();
  }
  onStep('packing', 0);
  await tick();
  const grid = occupancy(reliefs.filter((r) => r.full).map((r) => r.full), dims, work);
  await Promise.all(packing);
  const extras = {
    dims, coverage: +coverage.toFixed(3), grid, layered, ...(openings?.length && { openings }),
    shots: main.map(({ view: v }) => (v.type === 'photo' ? { type: v.type, pos: v.pos, yaw: v.yaw, pitch: v.pitch, roll: v.roll, focal: v.focal, aspect: v.aspect } : { type: v.type, pos: v.pos, yaw: v.yaw })),
    surfaces: Object.fromEntries(names.map((n) => [n, +surfaces[n].coverage.toFixed(3)])),
  };
  return { glb: writeGlb({ meshes: [...meshes, ...reliefs, ...behind], extras, dims }), extras, light, ratios: work.map((s) => s.ratio), surfaces, triangles: reliefs.map((r) => [(r.full ?? r).indices.length / 3, r.indices.length / 3]), textureBytes: [...meshes, ...reliefs].map((m) => m.picture.length) };
}

const tick = () => new Promise((r) => setTimeout(r));
