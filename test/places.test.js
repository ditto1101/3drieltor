import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CITIES, PLACES, POPULAR, REGIONS, districtsOf, cityOf, wordsFor, fold, search, exact, pointOf, kmBetween } from '../src/shared/places.js';
import { districtAt, outlines, boxOf } from '../src/shared/borders.js';
import { checkHome, digitsLeft, modernHome } from '../src/shared/rules.js';

const options = PLACES.map((p) => ({ id: p.key, find: wordsFor(p), area: Object.values(REGIONS[p.region]).map(fold) })), first = (q) => search(options, q)[0]?.id;
const parts = districtsOf('Tashkent').map((d) => ({ id: d.key, find: wordsFor(d) }));

test('all 120 cities and the 12 districts of Tashkent are there, each once, each inside the country', () => {
  assert.equal(CITIES.length, 120); assert.equal(new Set(CITIES).size, 120); assert.equal(parts.length, 12);
  // Cities by region, as the statistics committee counts them.
  assert.deepEqual(REGIONS.map((_, r) => PLACES.filter((p) => p.region === r).length), [1, 16, 11, 11, 9, 6, 12, 12, 3, 8, 7, 11, 8, 5]);
  for (const p of [...PLACES, ...districtsOf('Tashkent')]) { assert.ok(p.uz && p.ru && p.lat > 37 && p.lat < 44.5 && p.lon > 56 && p.lon < 73.5, p.key); assert.ok(!/['’`‘]/.test(p.uz), `${p.uz}: the letter is ʻ`); }
  assert.ok(POPULAR.every(cityOf));
  for (const a of PLACES) for (const b of PLACES) if (a !== b) assert.ok(kmBetween(a, b) > 2, `${a.key} and ${b.key} stand on one spot`);
});

test('a place is found in any script, with any apostrophe and with a slip', () => {
  for (const [q, id] of [['toshk', 'Tashkent'], ['Тошкент', 'Tashkent'], ['ташкент', 'Tashkent'], ["g'ij", 'Gijduvon'], ['gʻij', 'Gijduvon'], ['Қўқон', 'Kokand'], ['хива', 'Khiva'], ['hiva', 'Khiva'], ['karshi', 'Qarshi'], ['samarqnd', 'Samarkand'], ['Toytepa', 'Nurafshon']]) assert.equal(first(q), id, q);
  assert.equal(search(parts, 'yunusobot')[0].id, 'Yunusabad'); assert.equal(search(parts, 'собир рахимов')[0].id, 'Olmazor'); assert.equal(search(parts, 'mirzo')[0].id, 'Mirzo Ulugbek');
  assert.ok(search(options, 'surxondaryo').length === 8, 'a region shows its cities'); assert.equal(search(options, 'Atlantis').length, 0); assert.equal(exact(options, 'Atlantis'), null); assert.equal(exact(options, ' БУХОРО ').id, 'Bukhara');
});

test('a point tells its district', () => {
  for (const d of districtsOf('Tashkent')) assert.equal(districtAt(d.lat, d.lon), d.key);
  assert.equal(districtAt(39.65, 66.97), null); assert.equal(outlines().features.length, 12); assert.equal(outlines(['Mirabad']).features.length, 1);
  const [w, s, e, n] = boxOf(['Mirabad', 'Sergeli']); assert.ok(w < e && s < n && w > 69 && e < 69.5); assert.equal(boxOf([]), null);
});

const good = JSON.parse(readFileSync(new URL('../public/demo/homes.json', import.meta.url))).homes;
const wrong = (change) => { try { checkHome({ ...good[1], ...change }); return []; } catch (e) { return Object.keys(e.fields); } };

test('only cities and districts from the lists, 2 to 10 rooms, a point near the city', () => {
  for (const h of good) assert.doesNotThrow(() => checkHome(h), h.id);
  assert.deepEqual(wrong({ city: 'Atlantis' }), ['city']); assert.deepEqual(wrong({ district: 'Registan' }), ['district']); assert.deepEqual(wrong({ district: '' }), ['district']);
  assert.equal(checkHome({ ...good[1], city: 'Navoi', district: 'Mirabad', at: null }).district, '', 'a city without districts keeps none');
  for (const n of [0, 1, 11, '', 'x']) assert.deepEqual(wrong({ roomCount: n }), ['roomCount'], String(n)); for (const n of [2, 10, '7']) assert.deepEqual(wrong({ roomCount: n }), []);
  assert.deepEqual(wrong({ at: [39.65, 66.97] }), ['at']); assert.deepEqual(wrong({ at: ['a', 1] }), ['at']); assert.deepEqual(wrong({ at: null }), []); assert.deepEqual(wrong({ near: 'x'.repeat(81) }), ['near']);
  assert.deepEqual(wrong({ kind: 'castle' }), ['kind']); assert.deepEqual(wrong({ floor: 5, floors: 3 }), ['floors']); assert.deepEqual(wrong({ kind: 'house', floor: 5, floors: 3 }), []); assert.deepEqual(wrong({ kind: 'house', floors: 40 }), ['floors']);
  assert.deepEqual(checkHome({ ...good[1], amenities: ['wifi', 'gold', 'wifi'] }).amenities, ['wifi']);
});

test('homes and drafts saved before the lists keep working', () => {
  const old = { title: 'x', city: 'Tashkent', district: 'Yunusobod tumani', bedrooms: 2, area: 50 }, now = modernHome(old);
  assert.equal(now.district, 'Yunusabad'); assert.equal(now.near, ''); assert.equal(now.roomCount, 3); assert.equal(now.kind, 'flat'); assert.deepEqual(now.amenities, []); assert.ok(!('bedrooms' in now));
  assert.deepEqual([modernHome({ city: 'Tashkent', district: 'Test quarter', bedrooms: 0 })].map((h) => [h.district, h.near, h.roomCount]), [['', 'Test quarter', 2]]);
  assert.equal(modernHome({ city: 'Samarkand', district: 'Old town', bedrooms: '' }).near, 'Old town'); assert.equal(modernHome(now), now); assert.equal(modernHome(null), null);
  assert.equal(pointOf(now).exact, false); assert.ok(kmBetween(pointOf(now), { lat: 41.36, lon: 69.3 }) < 3);
});

test('a phone number has at least nine digits of its own', () => {
  for (const [phone, left] of [['', 9], ['90 123 45', 2], ['901234567', 0], ['+998 90 123 45 67', 0], ['998901234567', 0], ['+998 90 123 45 6', 1], ['+998', 9], ['998901234', 0], ['+7 701 123 45 67', 0]]) assert.equal(digitsLeft(phone), left, phone);
  for (const phone of ['1234567', '12345678', '+998 90 123 45', '+998 90 123 45 6', 'call me: 901234567', '1234567890123456']) assert.deepEqual(wrong({ phone }), ['phone'], phone);
  for (const phone of ['901234567', '+998901234567', '(90) 123-45-67', '+7 701 123 45 67']) assert.deepEqual(wrong({ phone }), [], phone);
});
