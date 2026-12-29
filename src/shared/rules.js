import { soundOutline } from '../recon/room.js';
import { cityOf, districtsOf, districtOf, exact, wordsFor, kmBetween } from './places.js';

// What a valid account and a valid home look like. Used by the forms and again by the server.
export const LIMITS = { photos: 24 * 1024 * 1024, file: 20 * 1024 * 1024, perUser: 400 * 1024 * 1024, rooms: 10, open: 20, shots: 10 };
export const ROOM_COUNTS = [2, 3, 4, 5, 6, 7, 8, 9, 10];
export const KINDS = ['flat', 'house'];
export const AMENITIES = ['wifi', 'air', 'heating', 'washer', 'fridge', 'balcony', 'lift', 'parking'];
export const FAR = 60; // km a home may be from the middle of its city
export const FILE_TYPES = ['image/jpeg', 'image/webp', 'model/gltf-binary'];

export class Problem extends Error {
  constructor(status, message, fields) { super(message); this.status = status; this.fields = fields; }
}

const text = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const long = (v) => String(v ?? '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
const whole = (v) => (v === '' || v == null ? NaN : Math.round(Number(v)));
const within = (v, a, b) => typeof v === 'number' && Number.isFinite(v) && v >= a && v <= b;
const FILE_ID = /^[a-z0-9][a-z0-9/_.-]{5,90}$/i;
export const isFileId = (v) => typeof v === 'string' && FILE_ID.test(v) && !v.includes('..');

export function checkAccount({ name, email, password }) {
  const f = {}, value = { name: text(name), email: text(email).toLowerCase(), password: String(password ?? '') };
  if (value.name.length < 2 || value.name.length > 60) f.name = 'Enter your name, 2 to 60 characters.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.email) || value.email.length > 120) f.email = 'Enter an email address like name@example.com.';
  if (value.password.length < 8 || value.password.length > 200) f.password = 'Use at least 8 characters.';
  if (Object.keys(f).length) throw new Problem(422, 'Check the highlighted fields.', f);
  return value;
}

// Homes saved before the lists of cities, districts and rooms: brings them to today's form.
export function modernHome(h) {
  if (!h || (h.roomCount != null && h.kind)) return h;
  const { bedrooms, ...rest } = h, old = text(h.district), list = districtsOf(h.city);
  const known = list.length ? districtOf(h.city, old) ?? exact(list.map((d) => ({ ...d, find: wordsFor(d) })), old.replace(/\s+(district|tumani|район)$/i, '')) : null;
  return {
    ...rest, kind: h.kind ?? 'flat', amenities: h.amenities ?? [], at: h.at ?? null, district: known?.key ?? '', near: h.near ?? (known ? '' : old),
    roomCount: h.roomCount ?? (bedrooms === '' || bedrooms == null ? '' : Math.min(10, Math.max(2, Number(bedrooms) + 1))), // the living room was not counted before
  };
}

/** How many digits a phone number still needs: nine of its own, and the code of Uzbekistan does not count as part of them. */
export function digitsLeft(phone) {
  const d = String(phone ?? '').replace(/\D/g, ''), coded = d.startsWith('998') && (d.length > 9 || String(phone).trim().startsWith('+'));
  return Math.max(0, 9 - (coded ? d.length - 3 : d.length));
}

export function checkHome(input) {
  const f = {}, i = input ?? {};
  const v = {
    title: text(i.title), city: text(i.city), district: text(i.district), near: text(i.near), at: null, about: long(i.about), phone: text(i.phone),
    kind: text(i.kind), price: whole(i.price), roomCount: whole(i.roomCount), area: whole(i.area), floor: whole(i.floor), floors: whole(i.floors),
    furnished: !!i.furnished, pets: !!i.pets, amenities: AMENITIES.filter((k) => Array.isArray(i.amenities) && i.amenities.includes(k)), cover: i.cover ?? null, coverDepth: i.coverDepth ?? null, rooms: [],
  };
  if (v.title.length < 8 || v.title.length > 80) f.title = 'Give the home a title, 8 to 80 characters.';
  const city = cityOf(v.city);
  if (!city) f.city = 'Choose a city from the list.';
  if (!districtsOf(v.city).length) v.district = ''; else if (!districtOf(v.city, v.district)) f.district = 'Choose a district from the list.';
  if (v.near.length > 80) f.near = 'Keep it under 80 characters.';
  if (i.at != null) {
    const [lat, lon] = Array.isArray(i.at) ? i.at : [];
    if (!within(lat, 36, 46.5) || !within(lon, 55, 74) || (city && kmBetween(city, { lat, lon }) > FAR)) f.at = 'The point is too far from the city. Put it where the home is.';
    else v.at = [Math.round(lat * 1e5) / 1e5, Math.round(lon * 1e5) / 1e5];
  }
  if (!KINDS.includes(v.kind)) f.kind = 'Choose a flat or a house.';
  if (v.about.length < 30 || v.about.length > 2000) f.about = 'Describe the home in 30 to 2000 characters.';
  if (!/^\+?[\d\s()-]{9,24}$/.test(v.phone) || digitsLeft(v.phone) > 0 || v.phone.replace(/\D/g, '').length > 15) f.phone = 'Enter the whole number, at least 9 digits: +998 90 123 45 67.';
  if (!within(v.price, 10, 100000)) f.price = 'Enter the monthly rent in US dollars.';
  if (!ROOM_COUNTS.includes(v.roomCount)) f.roomCount = 'Choose how many rooms, from 2 to 10.';
  if (!within(v.area, 8, 5000)) f.area = 'Enter the area in square metres, 8 or more.';
  if (v.kind === 'house') { v.floor = null; if (!within(v.floors, 1, 10)) f.floors = 'Enter how many floors the house has, 1 to 10.'; } else {
    if (!within(v.floor, -1, 200) || v.floor === 0) f.floor = 'Enter the floor.';
    if (!within(v.floors, 1, 200)) f.floors = 'Enter how many floors the building has.'; else if (v.floors < v.floor) f.floors = 'The building cannot have fewer floors than the home is on.';
  }
  const rooms = Array.isArray(i.rooms) ? i.rooms : [];
  if (!rooms.length) f.rooms = 'Add at least one 3D room.';
  if (rooms.length > LIMITS.rooms) f.rooms = `Add up to ${LIMITS.rooms} rooms.`;
  for (const r of rooms.slice(0, LIMITS.rooms)) {
    const d = r?.dims ?? {}, name = text(r?.name);
    if (!isFileId(r?.model) || !within(d.w, 0.8, 30) || !within(d.l, 0.8, 30) || !within(d.h, 1.6, 12)) { f.rooms = 'One of the rooms is damaged. Build it again.'; break; }
    // A room that is no plain rectangle: its floor corners, inside the box w x l.
    const shape = d.outline == null ? null : Array.isArray(d.outline) ? d.outline.map((p) => (Array.isArray(p) ? p.map((n) => (within(n, -0.002, 30.002) ? round(n) : NaN)) : p)) : [];
    if (shape && (!soundOutline(shape, 0.05) || shape.some(([x, z]) => x > d.w + 0.002 || z > d.l + 0.002))) { f.rooms = 'One of the rooms is damaged. Build it again.'; break; }
    const photos = (Array.isArray(r.photos) ? r.photos : []).filter(isFileId).slice(0, LIMITS.shots), method = ['panorama', 'lidar'].includes(r.method) ? r.method : 'photos'; // lidar: scanned with the iPhone app
    if (method !== 'panorama' && photos.length < 4) { f.rooms = 'A room needs a photo of each of its four walls. Build it again.'; break; }
    if (name.length < 2 || name.length > 40) { f.rooms = 'Name every room, for example Living room.'; break; }
    const s = r.start ?? {};
    v.rooms.push({
      name, model: r.model, dims: { w: round(d.w), l: round(d.l), h: round(d.h), ...(shape && { outline: shape }) }, coverage: within(r.coverage, 0, 1) ? round(r.coverage) : 0,
      method, photos,
      start: within(s.x, 0, 30) && within(s.z, 0, 30) && within(s.yaw, -10, 10) ? { x: round(s.x), z: round(s.z), yaw: round(s.yaw) } : null,
    });
  }
  for (const k of ['cover', 'coverDepth']) if (v[k] != null && !isFileId(v[k])) f.rooms = 'The cover picture is damaged. Take it again.';
  if (rooms.length && !v.cover) f.rooms ??= 'Take a cover picture.';
  if (Object.keys(f).length) throw new Problem(422, 'Check the highlighted fields.', f);
  return v;
}
const round = (v) => Math.round(v * 1000) / 1000;
