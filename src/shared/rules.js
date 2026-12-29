import { soundOutline } from '../recon/room.js';

// What a valid account and a valid home look like. Used by the forms and again by the server.
export const CITIES = ['Tashkent', 'Samarkand', 'Bukhara', 'Namangan', 'Andijan', 'Fergana', 'Khiva', 'Nukus'];
export const LIMITS = { photos: 24 * 1024 * 1024, file: 20 * 1024 * 1024, perUser: 400 * 1024 * 1024, rooms: 8, open: 20, shots: 10 };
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

export function checkHome(input) {
  const f = {}, i = input ?? {};
  const v = {
    title: text(i.title), city: text(i.city), district: text(i.district), about: long(i.about), phone: text(i.phone),
    price: whole(i.price), bedrooms: whole(i.bedrooms), area: whole(i.area), floor: whole(i.floor), floors: whole(i.floors),
    furnished: !!i.furnished, pets: !!i.pets, cover: i.cover ?? null, coverDepth: i.coverDepth ?? null, rooms: [],
  };
  if (v.title.length < 8 || v.title.length > 80) f.title = 'Give the home a title, 8 to 80 characters.';
  if (!CITIES.includes(v.city)) f.city = 'Choose a city.';
  if (v.district.length < 2 || v.district.length > 60) f.district = 'Enter the district or neighbourhood.';
  if (v.about.length < 30 || v.about.length > 2000) f.about = 'Describe the home in 30 to 2000 characters.';
  if (!/^\+?[\d\s()-]{7,20}$/.test(v.phone) || v.phone.replace(/\D/g, '').length < 7) f.phone = 'Enter a phone number, for example +998 90 123 45 67.';
  if (!within(v.price, 10, 100000)) f.price = 'Enter the monthly rent in US dollars.';
  if (!within(v.bedrooms, 0, 20)) f.bedrooms = 'Enter a number from 0 to 20.';
  if (!within(v.area, 8, 5000)) f.area = 'Enter the area in square metres, 8 or more.';
  if (!within(v.floor, -1, 200)) f.floor = 'Enter the floor.';
  if (!within(v.floors, 1, 200) || v.floors < v.floor) f.floors = 'The building cannot have fewer floors than the home is on.';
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
