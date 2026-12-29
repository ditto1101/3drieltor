// Node versions of the two things the browser does natively: JPEG coding and running the depth model.
import sharp from 'sharp';
import { pipeline, RawImage } from '@huggingface/transformers';

export async function loadImage(path, width) {
  const { data, info } = await sharp(path, { limitInputPixels: false }).rotate().resize({ width, withoutEnlargement: true }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { w: info.width, h: info.height, data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.length) };
}
export const encodePicture = async (im, quality) =>
  new Uint8Array(await sharp(Buffer.from(im.data.buffer, im.data.byteOffset, im.data.byteLength), { raw: { width: im.w, height: im.h, channels: 4 } }).removeAlpha().jpeg({ quality: Math.round(quality * 100), mozjpeg: true }).toBuffer());

export async function depthModel() {
  const pipe = await pipeline('depth-estimation', 'onnx-community/depth-anything-v2-small', { dtype: 'fp32' });
  return async (im) => {
    const { predicted_depth: d } = await pipe(new RawImage(im.data, im.w, im.h, 4));
    const [h, w] = d.dims.slice(-2);
    return { w, h, data: Float32Array.from(d.data) };
  };
}
