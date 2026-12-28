// Photos in, walkable room out. Runs the same in a browser worker and in Node.
import { depthTiles, ratioMap } from './depth.js';
import { bakeSurfaces } from './bake.js';
import { buildRelief, trimTexture, occupancy } from './relief.js';
import { writeGlb, surfaceMesh, SURFACES } from './glb.js';
import { simplify, ready } from './compact.js';

/**
 * shots: [{ view, image: {w,h,data} }]; estimateDepth(image) -> {w,h,data} (bigger = nearer), or null.
 * encodeJpeg(image, quality) -> Uint8Array. onStep(name, fraction) reports progress.
 */
export async function buildRoom({ shots, dims, estimateDepth, encodeJpeg, onStep = () => {} }) {
  await ready;
  const work = shots.map((s) => ({ ...s, ratio: null }));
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
  const { surfaces, coverage } = bakeSurfaces(work, dims);
  onStep('furniture', 0);
  await tick();
  const meshes = [];
  for (const name of SURFACES) meshes.push({ name, ...surfaceMesh(name, dims), jpeg: await encodeJpeg(surfaces[name].image, 0.82) });
  const reliefs = [];
  for (const [i, s] of work.entries()) {
    if (!s.ratio) continue;
    const m = buildRelief(s, dims, work.length > 1 ? work : []);
    if (m.indices.length < 180) continue;
    const pano = s.view.type === 'panorama';
    reliefs.push({ name: `furniture_${i}`, full: m, ...simplify(m), doubleSided: true, jpeg: await encodeJpeg(trimTexture(s, pano ? 4096 : 2048), 0.8) });
  }
  onStep('packing', 0);
  await tick();
  const grid = occupancy(reliefs.map((r) => r.full), dims);
  const extras = {
    dims, coverage: +coverage.toFixed(3), grid,
    shots: work.map(({ view: v }) => ({ type: v.type, pos: v.pos, yaw: v.yaw })),
    surfaces: Object.fromEntries(SURFACES.map((n) => [n, +surfaces[n].coverage.toFixed(3)])),
  };
  return { glb: writeGlb({ meshes: [...meshes, ...reliefs], extras, dims }), extras, ratios: work.map((s) => s.ratio), surfaces, triangles: reliefs.map((r) => [r.full.indices.length / 3, r.indices.length / 3]), textureBytes: [...meshes, ...reliefs].map((m) => m.jpeg.length) };
}

const tick = () => new Promise((r) => setTimeout(r));
