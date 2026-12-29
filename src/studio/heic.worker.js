// Turns the bytes of a HEIC photo into a bitmap, right way up. libheif and libde265 compiled to WebAssembly, about 0.5 MB, loaded only when needed.
import libheif from 'libheif-js/libheif-wasm/libheif.js';
import wasmUrl from 'libheif-js/libheif-wasm/libheif.wasm?url';

onmessage = async ({ data: { data, p3 } }) => {
  let wasmBinary;
  try { const r = await fetch(wasmUrl); if (!r.ok) throw new Error(`status ${r.status}`); wasmBinary = await r.arrayBuffer(); } catch (e) { return postMessage({ error: e.message, cause: 'load' }); }
  try {
    const all = new (libheif({ wasmBinary }).HeifDecoder)().decode(new Uint8Array(data)), photo = all.find((i) => i.is_primary()) ?? all[0];
    if (!photo) throw new Error('no picture inside');
    const picture = new ImageData(photo.get_width(), photo.get_height(), { colorSpace: p3 ? 'display-p3' : 'srgb' });
    if (!(await new Promise((r) => photo.display(picture, r)))) throw new Error('the picture is damaged');
    const bitmap = await createImageBitmap(picture); postMessage({ bitmap }, [bitmap]);
  } catch (e) { postMessage({ error: String(e?.message ?? e) }); }
};
