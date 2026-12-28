// Builds a room off the main thread, so the page stays smooth while it works.
import { rebuildView } from './views.js';
import { buildRoom } from './build.js';

const MODEL = 'onnx-community/depth-anything-v2-small';
let model;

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

const encodeJpeg = async (im, quality) => {
  const c = new OffscreenCanvas(im.w, im.h);
  c.getContext('2d').putImageData(new ImageData(im.data, im.w, im.h), 0, 0);
  return new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality })).arrayBuffer());
};
const pixels = (bitmap) => {
  const c = new OffscreenCanvas(bitmap.width, bitmap.height), x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(bitmap, 0, 0); bitmap.close();
  const d = x.getImageData(0, 0, c.width, c.height);
  return { w: d.width, h: d.height, data: d.data };
};

onmessage = async ({ data: { shots, dims, furniture } }) => {
  const step = (name, part = 0, size) => postMessage({ step: name, part, size });
  try {
    const work = shots.map((s) => ({ view: rebuildView(s.view), image: pixels(s.bitmap) }));
    let estimateDepth = null, plain = null;
    if (furniture) {
      step('model');
      try { estimateDepth = await (model ??= loadModel((part, size) => step('model', part, size))); } catch (e) { model = null; plain = 'model'; console.warn(e); }
    }
    let room;
    try { room = await buildRoom({ shots: work, dims, estimateDepth, encodeJpeg, onStep: step }); } catch (e) {
      if (!estimateDepth) throw e;
      // The model loaded but failed on this device: the room itself is still worth having.
      console.warn(e); plain = 'model'; room = await buildRoom({ shots: work, dims, estimateDepth: null, encodeJpeg, onStep: step });
    }
    postMessage({ done: { glb: room.glb.buffer, extras: room.extras, plain, triangles: room.triangles } }, [room.glb.buffer]);
  } catch (e) { console.error(e); postMessage({ error: String(e?.message ?? e) }); }
};
