// Packs finished pictures while the builder goes on with the next photo.
// WebP is a third smaller than JPEG at the same fidelity. Safari reads it but does not write it, and then gives something else.
let webp = true;
export async function pack({ w, h, data }, quality) {
  const c = new OffscreenCanvas(w, h); c.getContext('2d').putImageData(new ImageData(data, w, h), 0, 0);
  let blob = webp ? await c.convertToBlob({ type: 'image/webp', quality: quality + 0.04 }) : null;
  if (blob?.type !== 'image/webp') { webp = false; blob = await c.convertToBlob({ type: 'image/jpeg', quality }); }
  return new Uint8Array(await blob.arrayBuffer());
}
if (self.name === 'pictures') onmessage = async ({ data: { id, image, quality } }) => {
  try { const bytes = await pack(image, quality); postMessage({ id, bytes }, [bytes.buffer]); } catch (e) { postMessage({ id, why: String(e?.message ?? e) }); }
};
