// Builds a room off the main thread, so the page stays smooth while it works.
import { rebuildView } from './views.js';
import { buildRoom } from './build.js';
import { scanRoom } from './scan.js';
import { pack } from './picture.worker.js';

const MODEL = 'onnx-community/depth-anything-v2-small'; // one picture at a time: the windows of a 360° photo
const SCANNER = 'onnx-community/depth-anything-v3-small'; // all photos of a room together
let model, scanner, latest = 0, queue = Promise.resolve();

async function loadScanner(report) {
  const { AutoModel, Tensor, env } = await import('@huggingface/transformers');
  env.allowLocalModels = false;
  const adapter = await navigator.gpu?.requestAdapter().catch(() => null), name = (e) => e.file?.endsWith('.onnx_data') || e.file?.endsWith('.onnx');
  const get = (device) => AutoModel.from_pretrained(SCANNER, { device, dtype: 'fp32', use_external_data_format: true, progress_callback: (e) => { if (e.status === 'progress' && name(e) && e.total > 1e7) report(e.loaded / e.total, e.total); } });
  const runner = (net, device) => ({ device, run: async (images, { w, h }, boxes) => {
    const c = new OffscreenCanvas(w, h), x = c.getContext('2d', { willReadFrequently: true }), n = images.length, data = new Float32Array(n * 3 * w * h); x.imageSmoothingQuality = 'high';
    images.forEach((im, i) => {
      x.fillStyle = '#7b746a'; x.fillRect(0, 0, w, h); im.small ??= shrunk(im); x.drawImage(im.small, boxes[i].x, boxes[i].y, boxes[i].w, boxes[i].h);
      const d = x.getImageData(0, 0, w, h).data; for (let k = 0; k < 3; k++) for (let j = 0, at = (i * 3 + k) * w * h; j < w * h; j++) data[at + j] = (d[j * 4 + k] / 255 - [0.485, 0.456, 0.406][k]) / [0.229, 0.224, 0.225][k];
    });
    const o = await net({ pixel_values: new Tensor('float32', data, [1, n, 3, h, w]) }), d = o.predicted_depth.data, size = w * h;
    if (!(d[size >> 1] > 0)) throw new Error('The depth model returned nothing.');
    return { depth: images.map((_, i) => d.subarray(i * size, (i + 1) * size)), k: Array.from(o.intrinsics.data), e: Array.from(o.extrinsics.data) };
  } });
  if (adapter) try { return runner(await get('webgpu'), 'webgpu'); } catch (e) { console.warn('scanner on webgpu:', e); }
  return runner(await get('wasm'), 'wasm');
}
const shrunk = (im) => { const c = new OffscreenCanvas(im.w, im.h); c.getContext('2d').putImageData(new ImageData(im.data, im.w, im.h), 0, 0); return c; };

// Photos often come one by one. The model is fetched once, one scan runs at a time, and a scan stops as soon as newer photos wait.
const memos = new Map(); // what the network said about each photo alone
const STALE = new Error('newer photos are waiting');
async function scan({ photos, id, careful }) {
  const step = (name, part = 0, size) => { postMessage({ step: name, part, size, id: latest }); if (name !== 'model' && id !== latest) throw STALE; };
  if (id !== latest) throw STALE;
  step('model'); const net = await (scanner ??= loadScanner((part, size) => step('model', part, size))), work = photos.map((p) => ({ image: pixels(p.bitmap), focal: p.focal, memo: memos.get(p.key) ?? memos.set(p.key, {}).get(p.key) }));
  for (const k of memos.keys()) if (!photos.some((p) => p.key === k)) memos.delete(k);
  // A graphics chip with little memory gets smaller pictures, and so does a phone from the start.
  const sizes = net.device === 'webgpu' ? [{ together: 4800, alone: 2304 }, { together: 2900, alone: 1600 }, { together: 1500, alone: 900 }].slice(careful ? 1 : 0) : [careful ? { together: 1900, alone: 1000 } : { together: 2900, alone: 1300 }];
  for (const [i, size] of sizes.entries()) try { const r = await scanRoom(work, net.run, { ...size, onStep: step }); r.device = net.device; return r; } catch (e) { if (e === STALE || i === sizes.length - 1) throw e; console.warn(e); }
}

async function loadModel(report) {
  const { pipeline, RawImage, env } = await import('@huggingface/transformers');
  env.allowLocalModels = false;
  const adapter = await navigator.gpu?.requestAdapter().catch(() => null);
  const tries = [...(adapter ? [{ device: 'webgpu', dtype: adapter.features.has('shader-f16') ? 'fp16' : 'fp32' }] : []), { device: 'wasm', dtype: 'q8' }];
  let last;
  for (const t of tries) {
    try {
      const pipe = await pipeline('depth-estimation', MODEL, { ...t, progress_callback: (e) => { if (e.status === 'progress' && e.file?.endsWith('.onnx') && e.total) report(e.loaded / e.total, e.total); } });
      return async (im) => {
        const { predicted_depth: d } = await pipe(new RawImage(im.data, im.w, im.h, 4));
        const [h, w] = d.dims.slice(-2), data = Float32Array.from(d.data);
        if (!data.some((v) => v > 0)) throw new Error('The depth model returned nothing.');
        return { w, h, data };
      };
    } catch (e) { last = e; console.warn(`depth on ${t.device}:`, e); }
  }
  throw last;
}

// Two helpers pack the pictures at the same time as the room is built. Without them it is done here, one after another.
let helpers = null, turn = 0; const waiting = new Map();
function hire() {
  try {
    return Array.from({ length: (navigator.hardwareConcurrency ?? 4) > 3 ? 2 : 1 }, () => {
      const w = new Worker(new URL('./picture.worker.js', import.meta.url), { type: 'module', name: 'pictures' });
      w.onmessage = ({ data: { id, bytes, why } }) => { const [ok, no] = waiting.get(id); waiting.delete(id); bytes ? ok(bytes) : no(new Error(why)); };
      w.onerror = (e) => { e.preventDefault?.(); helpers = []; for (const [, no] of waiting.values()) no(new Error('The picture helper stopped.')); waiting.clear(); };
      return w;
    });
  } catch { return []; }
}
const encodePicture = async (image, quality) => {
  helpers ??= hire(); if (!helpers.length) return pack(image, quality);
  const id = ++turn; try { return await new Promise((ok, no) => { waiting.set(id, [ok, no]); helpers[id % helpers.length].postMessage({ id, image, quality }); }); } catch (e) { console.warn(e); return pack(image, quality); }
};
const pixels = (bitmap) => {
  const c = new OffscreenCanvas(bitmap.width, bitmap.height), x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(bitmap, 0, 0); bitmap.close();
  const d = x.getImageData(0, 0, c.width, c.height);
  return { w: d.width, h: d.height, data: d.data };
};

onmessage = async ({ data }) => {
  if (data.photos) {
    latest = data.id;
    queue = queue.then(() => scan(data)).then((r) => postMessage({ scanned: r, id: data.id }, r.photos.map((p) => p.seen.depth.buffer))).catch((e) => { if (e === STALE) return; scanner = null; postMessage({ scanned: null, id: data.id, why: String(e?.message ?? e) }); });
    return;
  }
  const { shots, dims, furniture, openings } = data;
  const step = (name, part = 0, size) => postMessage({ step: name, part, size });
  try {
    const work = shots.map((s) => ({ view: rebuildView(s.view), image: pixels(s.bitmap), seen: s.seen, extra: s.extra }));
    let estimateDepth = null, plain = null;
    if (furniture) {
      step('model');
      try { estimateDepth = await (model ??= loadModel((part, size) => step('model', part, size))); } catch (e) { model = null; plain = 'model'; console.warn(e); }
    }
    let room;
    try { room = await buildRoom({ shots: work, dims, openings, estimateDepth, encodePicture, onStep: step }); } catch (e) {
      if (!estimateDepth) throw e;
      // The model loaded but failed on this device: the room itself is still worth having.
      console.warn(e); plain = 'model'; room = await buildRoom({ shots: work, dims, estimateDepth: null, encodePicture, onStep: step });
    }
    postMessage({ done: { glb: room.glb.buffer, extras: room.extras, plain, triangles: room.triangles } }, [room.glb.buffer]);
  } catch (e) { console.error(e); postMessage({ error: String(e?.message ?? e) }); }
};
