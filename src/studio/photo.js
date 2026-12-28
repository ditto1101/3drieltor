// Opens a photo from disk: right way up, a sensible size, and with its lens if the file says so.
import { t } from '../ui.js';

export async function openPhoto(file, longest) {
  if (file.size > 60 * 1024 * 1024) throw new Error(t('This photo is larger than 60 MB. Choose a smaller one.'));
  let bitmap;
  try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch {
    // Safari opens HEIC only through an image element.
    const url = URL.createObjectURL(file), im = new Image(); im.src = url;
    try { await im.decode(); bitmap = await createImageBitmap(im); } catch { throw new Error(t('This photo did not open. Save it as JPEG or PNG and try again.')); } finally { URL.revokeObjectURL(url); }
  }
  if (bitmap.width < 500 || bitmap.height < 300) { bitmap.close(); throw new Error(t('This photo is too small. It needs to be at least 500 pixels wide.')); }
  const k = Math.min(1, longest / Math.max(bitmap.width, bitmap.height));
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(bitmap.width * k), height: Math.round(bitmap.height * k) });
  const x = canvas.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(bitmap, 0, 0, canvas.width, canvas.height); bitmap.close();
  const aspect = canvas.width / canvas.height, mm = lensOf(new DataView(await file.slice(0, 256 * 1024).arrayBuffer()));
  return { canvas, aspect, focal: mm ? focalFrom(mm, aspect) : null };
}

// 35 mm equivalents are defined on the diagonal of the frame.
export const focalFrom = (mm, aspect) => (mm / 43.27) * Math.sqrt(1 + 1 / aspect ** 2);
export const lensMm = (focal, aspect) => (focal * 43.27) / Math.sqrt(1 + 1 / aspect ** 2);

// FocalLengthIn35mmFilm from the EXIF block of a JPEG, or null.
export function lensOf(d) {
  try {
    if (d.getUint16(0) !== 0xffd8) return null;
    for (let p = 2; p < d.byteLength - 12; ) {
      const mark = d.getUint16(p), size = d.getUint16(p + 2);
      if ((mark & 0xff00) !== 0xff00 || mark === 0xffda) return null;
      if (mark === 0xffe1 && d.getUint32(p + 4) === 0x45786966) {
        const o = p + 10, le = d.getUint16(o) === 0x4949, u16 = (a) => d.getUint16(o + a, le), u32 = (a) => d.getUint32(o + a, le);
        const find = (dir, tag) => { for (let i = 0, n = u16(dir); i < n; i++) if (u16(dir + 2 + i * 12) === tag) return dir + 2 + i * 12; return 0; };
        const exif = find(u32(4), 0x8769); if (!exif) return null;
        const f = find(u32(exif + 8), 0xa405); const mm = f ? u16(f + 8) : 0;
        return mm >= 8 && mm <= 200 ? mm : null;
      }
      p += 2 + size;
    }
  } catch { /* cut short or damaged: behave as if there is no lens data */ }
  return null;
}
