// HEIC photos: the lens is read from the file, and the decoder gives the picture right way up.
// test/fixtures/*.heic are the sample photos saved the way a phone does it: pixels sideways, an instruction to turn them, a 14 mm lens.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { isHeic, infoOf } from '../src/studio/heic.js';
import { lensOf } from '../src/studio/lens.js';

const need = createRequire(import.meta.url), photo = await readFile(new URL('fixtures/a.heic', import.meta.url)), jpeg = await readFile(new URL('../public/demo/photos/a.jpg', import.meta.url));

test('the lens is read from HEIC and JPEG alike', async () => {
  assert.equal(await isHeic(new Blob([photo])), true); assert.equal(await isHeic(new Blob([jpeg])), false);
  assert.equal(await lensOf(new Blob([photo])), 14); assert.equal(await lensOf(new Blob([jpeg])), 14);
});

test('the table of contents may come after the picture', async () => {
  const at = photo.indexOf('meta') - 4, size = photo.readUInt32BE(at), moved = Buffer.concat([photo, photo.subarray(at, at + size)]);
  moved.write('free', at + 4); assert.equal(await lensOf(new Blob([moved])), 14);
});

test('iPhone colours (Display P3) are recognised', async () => {
  assert.equal((await infoOf(new Blob([photo]))).p3, false);
  const at = photo.indexOf('meta'), wide = Buffer.from(photo), name = Buffer.from('Display P3', 'utf16le').swap16(), icc = photo.indexOf('colr', at);
  assert.ok(icc > 0); name.copy(wide, icc + 200); assert.equal((await infoOf(new Blob([wide]))).p3, true);
});

test('damaged files never throw: there is simply no lens', async () => {
  for (let n = 0; n < photo.length; n += n < 2000 ? 13 : 9973) assert.ok([null, 14].includes(await lensOf(new Blob([photo.subarray(0, n)]))));
  let seed = 7; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let k = 0; k < 300; k++) { const b = Buffer.from(photo.subarray(0, 4000)); for (let i = 0; i < 12; i++) b[Math.floor(12 + rnd() * 1600)] = Math.floor(rnd() * 256); const mm = await lensOf(new Blob([b])); assert.ok(mm === null || (mm >= 8 && mm <= 200)); }
});

test('the decoder turns the photo upright and keeps its colours', async () => {
  const wasmBinary = await readFile(need.resolve('libheif-js/libheif-wasm/libheif.wasm')), lib = need('libheif-js/libheif-wasm/libheif.js')({ wasmBinary });
  const im = new lib.HeifDecoder().decode(new Uint8Array(photo)).find((i) => i.is_primary()), width = im.get_width(), height = im.get_height();
  assert.deepEqual([width, height], [1800, 1350]);
  const got = await new Promise((r) => im.display({ data: new Uint8ClampedArray(width * height * 4), width, height }, r));
  const small = (img) => img.resize(60, 45).removeAlpha().raw().toBuffer();
  const [a, b] = await Promise.all([small(sharp(got.data, { raw: { width, height, channels: 4 } })), small(sharp(jpeg))]);
  const off = a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length; assert.ok(off < 3, `colours differ by ${off.toFixed(1)} of 255`);
});
