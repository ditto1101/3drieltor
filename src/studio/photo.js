// Opens a photo from disk: right way up, a sensible size, and with its lens if the file says so.
import { t } from '../ui.js';
import { isHeic, openHeic } from './heic.js';
import { focalFrom, lensOf } from './lens.js';

export async function openPhoto(file, longest) {
  if (file.size > 60 * 1024 * 1024) throw new Error(t('This photo is larger than 60 MB. Choose a smaller one.'));
  const bitmap = await decode(file);
  if (bitmap.width < 500 || bitmap.height < 300) { bitmap.close(); throw new Error(t('This photo is too small. It needs to be at least 500 pixels wide.')); }
  const k = Math.min(1, longest / Math.max(bitmap.width, bitmap.height));
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(bitmap.width * k), height: Math.round(bitmap.height * k) });
  const x = canvas.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(bitmap, 0, 0, canvas.width, canvas.height); bitmap.close();
  const aspect = canvas.width / canvas.height, mm = await lensOf(file);
  return { canvas, aspect, focal: mm ? focalFrom(mm, aspect) : null };
}

async function decode(file) {
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* not a format this browser opens directly */ }
  // Safari opens HEIC only through an image element.
  const url = URL.createObjectURL(file), im = new Image(); im.src = url;
  try { await im.decode(); return await createImageBitmap(im); } catch { /* nor this way */ } finally { URL.revokeObjectURL(url); }
  try { if (await isHeic(file)) return await openHeic(file); } catch (e) {
    console.warn('HEIC:', e.message);
    if (e.cause === 'load') throw new Error(t('The part of the site that opens HEIC photos did not load. Check the connection and try again.'));
  }
  throw new Error(t('This photo did not open. Save it as JPEG or PNG and try again.'));
}
