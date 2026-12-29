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
  ...v, words: words(i), id: `sample${i}`, sample: true, cover: `demo/${v.coverOf}.jpg`, coverDepth: `demo/${v.coverOf}-depth.jpg`, phone: '+998 00 000 00 00',
  ownerId: owner.id, ownerName: owner.name, status: v.status ?? 'approved', reason: null, createdAt: base + i * day, updatedAt: base + i * day, approvedAt: v.status ? null : base + (9 - i) * day,
});

// The invented listings in the site's other languages: title, neighbourhood, about, room names.
const other = {
  1: { uz: ['Kaminli bogʻ xonasi', 'Registon mahallasi', 'Birinchi qavatdagi, bogʻga qaragan sokin xona. Ikkita bir kishilik karavot, kamin yonida ikkita kreslo, butun devor boʻylab shkaflar, yozuv stoli yonida alohida hammom.\n\nDeraza tomonga yurib boring va kreslolar bilan stolcha orasi qancha ekanini koʻring: masofalar haqiqiy.', ['Yotoqxona va dam olish burchagi']],
    ru: ['Комната с камином и видом в сад', 'Квартал Регистан', 'Тихая комната на первом этаже с выходом в сад. Две односпальные кровати, два кресла у камина, шкафы во всю стену и своя ванная рядом с письменным столом.\n\nПодойдите к окну и посмотрите, сколько места между креслами и столиком: расстояния настоящие.', ['Спальня с зоной отдыха']] },
  2: { uz: ['Keng karavotli va ish stolli shahar kvartirasi', '', 'Yotoqxona ish xonasi ham: keng karavot, televizor ostida uzun ish stoli, deraza yonida kreslo va qalin pardalar. Hammom shisha eshik ortida. Ikkinchi xona hali suratga olinmagan.', ['Yotoqxona']],
    ru: ['Квартира с большой кроватью и рабочим столом', '', 'Спальня служит и кабинетом: большая кровать, длинный стол под телевизором, кресло у окна и плотные шторы. Ванная за стеклянной дверью. Вторая комната пока не снята.', ['Спальня']] },
  3: { uz: ['Oshxona oroli bor oq loft', '', 'Butun yon tomoni deraza boʻlgan 44 kvadrat metrlik uzun xona. Bir chetida karavot, ikkinchi chetida oq gʻishtli oshxona va orol, oʻrtada divan. Ikkinchi, kichikroq xona hali suratga olinmagan.', ['Loft']],
    ru: ['Белый лофт с кухонным островом', '', 'Одна длинная комната на 44 квадратных метра с окнами во всю сторону. В одном конце кровать, в другом кухня из белого кирпича с островом, между ними диван. Вторая комната, поменьше, пока не снята.', ['Лофт']] },
  4: { uz: ['Taʼmirlangan ikki xonali, balkonli kvartira', '', 'Ikkala xona shu yil taʼmirlangan, hali hech kim yashamagan. Har birida balkon eshigi, konditsioner va yetarli rozetka bor. Jihozsiz: oʻlchamlarga qarab mebelingiz sigʻishini tekshiring.', ['Katta xona', 'Kichik xona']],
    ru: ['Двухкомнатная квартира с балконами после ремонта', '', 'Обе комнаты закончили в этом году, в них ещё никто не жил. В каждой есть балконная дверь, кондиционер и много розеток. Без мебели: по размерам легко проверить, встанет ли ваша.', ['Большая комната', 'Маленькая комната']] },
  5: { uz: ['Baland derazali yorugʻ zal', 'Eski shahar', 'Ikkita baland derazali keng zal, ertalab quyosh butun polga tushadi. Ikki divan qarama-qarshi devorlarda turibdi. Orqadagi yoʻlak yotoqxona va oshxonaga olib boradi.', ['Zal']],
    ru: ['Светлый зал с высокими окнами', 'Старый город', 'Просторный зал с двумя высокими окнами, утром солнце лежит по всему полу. Два дивана стоят у противоположных стен. Коридор ведёт в спальню и на кухню.', ['Зал']] },
  6: { uz: ['Mebelingizga tayyor boʻsh mehmonxona', 'Al-Fargʻoniy', 'Hovliga qaragan katta derazali kvadrat mehmonxona, yogʻoch peshtaxta ortida yarim ochiq oshxona. Yuqoridagi ikki yotoqxona hali suratga olinmagan.', ['Mehmonxona']],
    ru: ['Пустая гостиная, готовая к вашей мебели', 'Аль-Фергани', 'Квадратная гостиная с большим окном во двор и полуоткрытой кухней за деревянной стойкой. Две спальни наверху пока не сняты.', ['Гостиная']] },
};
const words = (i) => Object.fromEntries(Object.entries(other[i]).map(([l, [title, near, about, rooms]]) => [l, { title, near, about, rooms }]));

const homes = await Promise.all([
  home(1, { title: 'Garden room with a working fireplace', city: 'Samarkand', district: '', near: 'Registan quarter', at: [39.6562, 66.9791], kind: 'flat', amenities: ['wifi', 'heating', 'fridge'], price: 380, roomCount: 2, area: 41, floor: 1, floors: 2, furnished: true, pets: true, coverOf: 'lythwood_room',
    about: 'A quiet ground-floor room that opens onto a garden. Two single beds, two armchairs by the fireplace, a full wall of wardrobes and a private bathroom next to the desk.\n\nWalk to the window to see how close the armchairs are to the coffee table: the distances are real.', rooms: [await room('lythwood_room', 'Bedroom and sitting area', { x: 1.75, z: 4.1, yaw: 0.42 })] }),
  home(2, { title: 'City flat with a king-size bed and a desk', city: 'Tashkent', district: 'Mirabad', near: '', at: [41.2925, 69.2782], kind: 'flat', amenities: ['wifi', 'air', 'fridge', 'lift'], price: 520, roomCount: 2, area: 44, floor: 6, floors: 12, furnished: true, pets: false, coverOf: 'hotel_room',
    about: 'The bedroom is a study too: king-size bed, a long desk under the television, an armchair by the window and blackout curtains. The bathroom is behind the glass door. The second room is not photographed yet.', rooms: [await room('hotel_room', 'Bedroom', { x: 1.75, z: 2.2, yaw: -0.75 })] }),
  home(3, { title: 'White loft with a kitchen island', city: 'Tashkent', district: 'Yunusabad', near: '', at: [41.3652, 69.2873], kind: 'flat', amenities: ['wifi', 'air', 'washer', 'fridge', 'parking'], price: 890, roomCount: 2, area: 58, floor: 3, floors: 4, furnished: true, pets: true, coverOf: 'brown_photostudio_04',
    about: 'One long room of 44 square metres with windows along the whole side. Bed at one end, white-brick kitchen with an island at the other, a sofa in between. The second, smaller room is not photographed yet.', rooms: [await room('brown_photostudio_04', 'Loft', { x: 2.3, z: 5.6, yaw: 0.18 })] }),
  home(4, { title: 'Renovated two-room flat with balconies', city: 'Tashkent', district: 'Chilanzar', near: '', at: [41.2748, 69.2035], kind: 'flat', amenities: ['air', 'heating', 'balcony', 'lift'], price: 460, roomCount: 2, area: 52, floor: 7, floors: 9, furnished: false, pets: false, coverOf: 'small_empty_room_1',
    about: 'Both rooms were finished this year and have never been lived in. Each one has its own balcony door, air conditioning and plenty of sockets. Unfurnished: use the measurements to check that your furniture fits.', rooms: [await room('small_empty_room_1', 'Larger room', { x: 1.6, z: 3.4, yaw: -0.25 }), await room('small_empty_room_4', 'Smaller room', { x: 1.4, z: 3.9, yaw: 0.1 })] }),
  home(5, { title: 'Bright salon with tall curtained windows', city: 'Bukhara', district: '', near: 'Old town', at: [39.7752, 64.4146], kind: 'flat', amenities: ['wifi', 'air', 'washer', 'fridge'], price: 640, roomCount: 2, area: 74, floor: 2, floors: 2, furnished: true, pets: false, coverOf: 'brown_photostudio_05',
    about: 'A wide panelled room with two tall windows and morning sun across the floor. Two sofas face each other from opposite walls. The hall behind it leads to the bedroom and kitchen.', rooms: [await room('brown_photostudio_05', 'Salon', { x: 3.2, z: 3.6, yaw: 0.75 })] }),
  home(6, { title: 'Empty living room, ready for your furniture', city: 'Fergana', district: '', near: 'Al-Fergani', at: null, kind: 'house', amenities: ['heating', 'parking'], price: 300, roomCount: 3, area: 68, floor: null, floors: 2, furnished: false, pets: true, status: 'pending', coverOf: 'lebombo',
    about: 'A square living room with a large window onto the yard and a half-open kitchen behind the wooden counter. Two bedrooms upstairs are not photographed yet.', rooms: [await room('lebombo', 'Living room', { x: 1.3, z: 3.2, yaw: 0.6 })] }),
]);
await writeFile(new URL('../public/demo/homes.json', import.meta.url), JSON.stringify({ users, homes }, null, 1));
console.log(homes.map((h) => `${h.title}: ${h.rooms.map((r) => `${r.dims.w} x ${r.dims.l} m, ${Math.round(r.coverage * 100)}%`).join('; ')}`).join('\n'));
