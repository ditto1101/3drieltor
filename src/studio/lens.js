// What a photo file says about its lens: the 35 mm equivalent of the focal length. Works for JPEG and HEIC.
import { isHeic, infoOf } from './heic.js';

// 35 mm equivalents are defined on the diagonal of the frame: of the sensor, not of the picture. A phone cuts wide (16:9) and square
// pictures out of its 4:3 sensor and still writes the number of the whole sensor. Returns diagonal / picture width.
function diagonal(aspect) {
  const long = Math.max(aspect, 1 / aspect), onLong = long > 1.6 ? 1.25 : long < 1.2 ? 5 / 3 / long : Math.sqrt(1 + 1 / long ** 2);
  return aspect >= 1 ? onLong : onLong * long;
}
export const focalFrom = (mm, aspect) => (mm / 43.27) * diagonal(aspect);
export const lensMm = (focal, aspect) => (focal * 43.27) / diagonal(aspect);

// Millimetres, or null when the file does not say.
export async function lensOf(file) {
  try {
    if (await isHeic(file)) { const { exif } = await infoOf(file); return exif && fromExif(exif, 0); }
    return fromJpeg(new DataView(await file.slice(0, 256 * 1024).arrayBuffer()));
  } catch { return null; } // cut short or damaged: behave as if there is no lens data
}

function fromJpeg(d) {
  if (d.getUint16(0) !== 0xffd8) return null;
  for (let p = 2; p < d.byteLength - 12; ) {
    const mark = d.getUint16(p), size = d.getUint16(p + 2);
    if ((mark & 0xff00) !== 0xff00 || mark === 0xffda) return null;
    if (mark === 0xffe1 && d.getUint32(p + 4) === 0x45786966) return fromExif(d, p + 10);
    p += 2 + size;
  }
  return null;
}
// FocalLengthIn35mmFilm from the EXIF block that begins at `o`.
function fromExif(d, o) {
  const le = d.getUint16(o) === 0x4949, u16 = (a) => d.getUint16(o + a, le), u32 = (a) => d.getUint32(o + a, le);
  const find = (dir, tag) => { for (let i = 0, n = u16(dir); i < n; i++) if (u16(dir + 2 + i * 12) === tag) return dir + 2 + i * 12; return 0; };
  const exif = find(u32(4), 0x8769); if (!exif) return null;
  const f = find(u32(exif + 8), 0xa405), mm = f ? u16(f + 8) : 0;
  return mm >= 8 && mm <= 200 ? mm : null;
}
