// HEIC, the format iPhones and many Android phones keep photos in. Safari opens it by itself; every other browser gets a decoder.
const BRANDS = ['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1'];
const bytes = async (file, at, size) => new DataView(await file.slice(at, at + size).arrayBuffer());
const word = (d, p) => String.fromCharCode(d.getUint8(p), d.getUint8(p + 1), d.getUint8(p + 2), d.getUint8(p + 3));

// By content: Windows gives these files no type, and a renamed .jpg is still a HEIC.
export async function isHeic(file) {
  const d = await bytes(file, 0, 12);
  return d.byteLength === 12 && word(d, 4) === 'ftyp' && BRANDS.includes(word(d, 8));
}

// Decodes in a worker of its own, so the page stays alive and the memory (up to half a gigabyte) goes back at once.
// Rejects with cause 'load' when the decoder itself did not arrive.
export async function openHeic(file) {
  const p3 = await infoOf(file).then((i) => i.p3, () => false), data = await file.arrayBuffer();
  const worker = new Worker(new URL('./heic.worker.js', import.meta.url), { type: 'module' });
  try {
    return await new Promise((ok, no) => {
      worker.onmessage = ({ data: m }) => (m.bitmap ? ok(m.bitmap) : no(new Error(m.error, { cause: m.cause })));
      worker.onerror = (e) => { e.preventDefault(); no(new Error(e.message || 'the decoder did not start', { cause: 'load' })); };
      worker.postMessage({ data, p3 }, [data]);
    });
  } finally { worker.terminate(); }
}

// Reads the table of contents: where the EXIF block is, and whether the colours are Display P3 (all iPhones).
export async function infoOf(file) {
  const m = await contents(file); if (!m) return { exif: null, p3: false };
  const parts = Object.fromEntries([...boxes(m, 0, m.byteLength)].map((b) => [b.name, b]));
  const p3 = new TextDecoder('latin1').decode(m).replaceAll('\0', '').includes('Display P3');
  const place = parts.iinf && parts.iloc && locate(m, parts.iloc.at, exifId(m, parts.iinf)); if (!place) return { exif: null, p3 };
  const d = await bytes(file, place.at, Math.min(place.size, 256 * 1024)), skip = 4 + d.getUint32(0);
  return { exif: new DataView(d.buffer, skip), p3 };
}

// The "meta" box, wherever it is: some programs write it after the picture.
async function contents(file) {
  for (let p = 0, n = 0; p + 16 <= file.size && n < 64; n++) {
    const d = await bytes(file, p, 16), wide = d.getUint32(0) === 1, size = wide ? Number(d.getBigUint64(8)) : d.getUint32(0) || file.size - p;
    if (word(d, 4) === 'meta') { const head = (wide ? 16 : 8) + 4; return bytes(file, p + head, Math.min(size - head, 4e6)); }
    if (size < 8) return null;
    p += size;
  }
  return null;
}
function* boxes(d, p, end) {
  while (p + 8 <= end) {
    const size = d.getUint32(p) || end - p; if (size < 8) return;
    yield { name: word(d, p + 4), at: p + 8, end: Math.min(end, p + size) }; p += size;
  }
}
function exifId(d, { at, end }) {
  for (const b of boxes(d, at + (d.getUint8(at) ? 8 : 6), end)) {
    const long = d.getUint8(b.at) === 3, p = b.at + 4;
    if (word(d, p + (long ? 6 : 4)) === 'Exif') return long ? d.getUint32(p) : d.getUint16(p);
  }
  return null;
}
function locate(d, p, wanted) {
  const v = d.getUint8(p), sizes = d.getUint16(p + 4), nibble = (i) => (sizes >> (12 - i * 4)) & 15; p += 6;
  const take = (n) => { const x = n === 8 ? Number(d.getBigUint64(p)) : n === 4 ? d.getUint32(p) : n === 2 ? d.getUint16(p) : 0; p += n; return x; };
  for (let left = take(v < 2 ? 2 : 4); left > 0; left--) {
    const id = take(v < 2 ? 2 : 4), inFile = v === 0 || (take(2) & 15) === 0; take(2);
    const base = take(nibble(2)); let first = null;
    for (let k = take(2); k > 0; k--) { if (v) take(nibble(3)); const at = base + take(nibble(0)), size = take(nibble(1)); first ??= { at, size }; }
    if (id === wanted) return inFile ? first : null;
  }
  return null;
}
