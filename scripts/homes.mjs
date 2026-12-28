// Writes public/demo/homes.json: sample homes for the browser demo. Rooms are real photographs from
// Poly Haven (CC0) turned into 3D by scripts/build-room.mjs; the listings themselves are invented.
import { readFile, writeFile } from 'node:fs/promises';

const owner = { id: 'demo-owner', demo: 'owner', name: 'Demo owner', email: 'owner@demo', role: 'user' };
const users = [owner, { id: 'demo-admin', demo: 'admin', name: 'Demo administrator', email: 'admin@demo', role: 'admin' }, { id: 'demo-renter', demo: 'renter', name: 'Demo renter', email: 'renter@demo', role: 'user' }];
const day = 86400000, base = Date.UTC(2026, 11, 20);

async function room(id, name, start) {
  const b = await readFile(new URL(`../public/demo/${id}.glb`, import.meta.url));
  const { dims, coverage } = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()).extras;
  const r3 = (v) => Math.round(v * 1000) / 1000;
  return { name, model: `demo/${id}.glb`, dims: { w: r3(dims.w), l: r3(dims.l), h: r3(dims.h) }, coverage, method: 'panorama', photos: [], start };
}
const home = async (i, v) => ({
  ...v, id: `sample${i}`, sample: true, cover: `demo/${v.coverOf}.jpg`, coverDepth: `demo/${v.coverOf}-depth.jpg`, phone: '+998 00 000 00 00',
  ownerId: owner.id, ownerName: owner.name, status: v.status ?? 'approved', reason: null, createdAt: base + i * day, updatedAt: base + i * day, approvedAt: v.status ? null : base + (9 - i) * day,
});

const homes = await Promise.all([
  home(1, { title: 'Garden room with a working fireplace', city: 'Samarkand', district: 'Registan quarter', price: 380, bedrooms: 1, area: 41, floor: 1, floors: 2, furnished: true, pets: true, coverOf: 'lythwood_room',
    about: 'A quiet ground-floor room that opens onto a garden. Two single beds, two armchairs by the fireplace, a full wall of wardrobes and a private bathroom next to the desk.\n\nWalk to the window to see how close the armchairs are to the coffee table: the distances are real.', rooms: [await room('lythwood_room', 'Bedroom and sitting area', { x: 1.75, z: 4.1, yaw: 0.42 })] }),
  home(2, { title: 'City studio with a king-size bed and a desk', city: 'Tashkent', district: 'Mirabad', price: 520, bedrooms: 0, area: 24, floor: 6, floors: 12, furnished: true, pets: false, coverOf: 'hotel_room',
    about: 'Everything in one compact room: king-size bed, a long desk under the television, an armchair by the window and blackout curtains. The bathroom is behind the glass door.', rooms: [await room('hotel_room', 'Studio', { x: 1.75, z: 2.2, yaw: -0.75 })] }),
  home(3, { title: 'White loft with a kitchen island', city: 'Tashkent', district: 'Yunusabad', price: 890, bedrooms: 1, area: 58, floor: 3, floors: 4, furnished: true, pets: true, coverOf: 'brown_photostudio_04',
    about: 'One long room of 44 square metres with windows along the whole side. Bed at one end, white-brick kitchen with an island at the other, a sofa in between.', rooms: [await room('brown_photostudio_04', 'Loft', { x: 2.3, z: 5.6, yaw: 0.18 })] }),
  home(4, { title: 'Renovated two-room flat with balconies', city: 'Tashkent', district: 'Chilanzar', price: 460, bedrooms: 2, area: 52, floor: 7, floors: 9, furnished: false, pets: false, coverOf: 'small_empty_room_1',
    about: 'Both rooms were finished this year and have never been lived in. Each one has its own balcony door, air conditioning and plenty of sockets. Unfurnished: use the measurements to check that your furniture fits.', rooms: [await room('small_empty_room_1', 'Larger room', { x: 1.6, z: 3.4, yaw: -0.25 }), await room('small_empty_room_4', 'Smaller room', { x: 1.4, z: 3.9, yaw: 0.1 })] }),
  home(5, { title: 'Bright salon with tall curtained windows', city: 'Bukhara', district: 'Old town', price: 640, bedrooms: 1, area: 74, floor: 2, floors: 2, furnished: true, pets: false, coverOf: 'brown_photostudio_05',
    about: 'A wide panelled room with two tall windows and morning sun across the floor. Two sofas face each other from opposite walls. The hall behind it leads to the bedroom and kitchen.', rooms: [await room('brown_photostudio_05', 'Salon', { x: 3.2, z: 3.6, yaw: 0.75 })] }),
  home(6, { title: 'Empty living room, ready for your furniture', city: 'Fergana', district: 'Al-Fergani', price: 300, bedrooms: 2, area: 68, floor: 1, floors: 2, furnished: false, pets: true, status: 'pending', coverOf: 'lebombo',
    about: 'A square living room with a large window onto the yard and a half-open kitchen behind the wooden counter. Two bedrooms upstairs are not photographed yet.', rooms: [await room('lebombo', 'Living room', { x: 1.3, z: 3.2, yaw: 0.6 })] }),
]);
await writeFile(new URL('../public/demo/homes.json', import.meta.url), JSON.stringify({ users, homes }, null, 1));
console.log(homes.map((h) => `${h.title}: ${h.rooms.map((r) => `${r.dims.w} x ${r.dims.l} m, ${Math.round(r.coverage * 100)}%`).join('; ')}`).join('\n'));
