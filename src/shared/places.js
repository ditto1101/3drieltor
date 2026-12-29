// Every city of Uzbekistan (all 120 that have the status of a city) and the 12 districts of Tashkent.
// Names and status: Wikipedia and Wikidata; places and borders: © OpenStreetMap contributors (ODbL).
// A row: key, Uzbek, Russian, latitude, longitude, other names people still use. The key is what is stored, and the English name.
export const LANGS = ['en', 'uz', 'ru'];
export const REGIONS = [
  ['Tashkent city', 'Toshkent shahri', 'город Ташкент'],
  ['Tashkent region', 'Toshkent viloyati', 'Ташкентская область'],
  ['Andijan region', 'Andijon viloyati', 'Андижанская область'],
  ['Bukhara region', 'Buxoro viloyati', 'Бухарская область'],
  ['Fergana region', 'Fargʻona viloyati', 'Ферганская область'],
  ['Jizzakh region', 'Jizzax viloyati', 'Джизакская область'],
  ['Karakalpakstan', 'Qoraqalpogʻiston', 'Каракалпакстан'],
  ['Kashkadarya region', 'Qashqadaryo viloyati', 'Кашкадарьинская область'],
  ['Khorezm region', 'Xorazm viloyati', 'Хорезмская область'],
  ['Namangan region', 'Namangan viloyati', 'Наманганская область'],
  ['Navoi region', 'Navoiy viloyati', 'Навоийская область'],
  ['Samarkand region', 'Samarqand viloyati', 'Самаркандская область'],
  ['Surkhandarya region', 'Surxondaryo viloyati', 'Сурхандарьинская область'],
  ['Syrdarya region', 'Sirdaryo viloyati', 'Сырдарьинская область'],
].map(([en, uz, ru]) => ({ en, uz, ru }));

const ROWS = [
  [ // Tashkent city
    ['Tashkent', 'Toshkent', 'Ташкент', 41.3123, 69.2787],
  ],
  [ // Tashkent region
    ['Angren', 'Angren', 'Ангрен', 41.0212, 70.0795],
    ['Bekobod', 'Bekobod', 'Бекабад', 40.232, 69.2531],
    ['Boka', 'Boʻka', 'Бука', 40.8169, 69.1998],
    ['Chinoz', 'Chinoz', 'Чиназ', 40.94, 68.763],
    ['Chirchiq', 'Chirchiq', 'Чирчик', 41.4726, 69.5812],
    ['Dostobod', 'Doʻstobod', 'Дустабад', 40.8571, 68.9303],
    ['Gazalkent', 'Gʻazalkent', 'Газалкент', 41.5625, 69.775],
    ['Keles', 'Keles', 'Келес', 41.4034, 69.207],
    ['Nurafshon', 'Nurafshon', 'Нурафшон', 41.0429, 69.3578, 'Toytepa Тойтепа'],
    ['Ohangaron', 'Ohangaron', 'Ахангаран', 40.9054, 69.6401],
    ['Olmaliq', 'Olmaliq', 'Алмалык', 40.8457, 69.6072],
    ['Oqqorgon', 'Oqqoʻrgʻon', 'Аккурган', 40.8785, 69.0444],
    ['Parkent', 'Parkent', 'Паркент', 41.2923, 69.669],
    ['Piskent', 'Piskent', 'Пскент', 40.8951, 69.3417],
    ['Yangiobod', 'Yangiobod', 'Янгиабад', 41.1195, 70.0949],
    ['Yangiyol', 'Yangiyoʻl', 'Янгиюль', 41.1196, 69.0568],
  ],
  [ // Andijan region
    ['Andijan', 'Andijon', 'Андижан', 40.7833, 72.3507],
    ['Asaka', 'Asaka', 'Асака', 40.6462, 72.2489],
    ['Jalaquduq', 'Jalaquduq', 'Джалакудук', 40.7186, 72.6423],
    ['Marhamat', 'Marhamat', 'Мархамат', 40.5039, 72.3326],
    ['Paxtaobod', 'Paxtaobod', 'Пахтаабад', 40.9275, 72.4981],
    ['Poytug', 'Poytugʻ', 'Пайтуг', 40.8986, 72.2475],
    ['Qorasuv', 'Qorasuv', 'Карасу', 40.7305, 72.8857],
    ['Qorgontepa', 'Qoʻrgʻontepa', 'Кургантепа', 40.734, 72.7629],
    ['Shahrixon', 'Shahrixon', 'Шахрихан', 40.709, 72.0578],
    ['Xonobod', 'Xonobod', 'Ханабад', 40.801, 72.9866],
    ['Xojaobod', 'Xoʻjaobod', 'Ходжаабад', 40.666, 72.5682],
  ],
  [ // Bukhara region
    ['Bukhara', 'Buxoro', 'Бухара', 39.776, 64.4152],
    ['Galaosiyo', 'Galaosiyo', 'Галаасия', 39.8591, 64.4419],
    ['Gazli', 'Gazli', 'Газли', 40.1339, 63.454],
    ['Gijduvon', 'Gʻijduvon', 'Гиждуван', 40.103, 64.6829],
    ['Kogon', 'Kogon', 'Каган', 39.7245, 64.5452],
    ['Olot', 'Olot', 'Алат', 39.4181, 63.8071],
    ['Qorakol', 'Qorakoʻl', 'Каракуль', 39.5187, 63.8425],
    ['Qorovulbozor', 'Qorovulbozor', 'Караулбазар', 39.4973, 64.7833],
    ['Romitan', 'Romitan', 'Ромитан', 39.9332, 64.3827],
    ['Shofirkon', 'Shofirkon', 'Шафиркан', 40.1186, 64.5022],
    ['Vobkent', 'Vobkent', 'Вабкент', 40.0212, 64.5181],
  ],
  [ // Fergana region
    ['Beshariq', 'Beshariq', 'Бешарык', 40.438, 70.604],
    ['Fergana', 'Fargʻona', 'Фергана', 40.3765, 71.7913],
    ['Margilan', 'Margʻilon', 'Маргилан', 40.4695, 71.7195],
    ['Kokand', 'Qoʻqon', 'Коканд', 40.5408, 70.9474],
    ['Quva', 'Quva', 'Кува', 40.5251, 72.0713],
    ['Quvasoy', 'Quvasoy', 'Кувасай', 40.2939, 71.9851],
    ['Rishton', 'Rishton', 'Риштан', 40.3618, 71.2789],
    ['Tinchlik', 'Tinchlik', 'Тинчлик', 40.4235, 71.5113, 'Hamza Хамза'],
    ['Yaypan', 'Yaypan', 'Яйпан', 40.3764, 70.8145],
  ],
  [ // Jizzakh region
    ['Dashtobod', 'Dashtobod', 'Даштабад', 40.1275, 68.4909],
    ['Dostlik', 'Doʻstlik', 'Дустлик', 40.5288, 68.0329],
    ['Gagarin', 'Gagarin', 'Гагарин', 40.6631, 68.1706],
    ['Gallaorol', 'Gʻallaorol', 'Галляарал', 40.028, 67.5893],
    ['Jizzakh', 'Jizzax', 'Джизак', 40.1332, 67.8234],
    ['Paxtakor', 'Paxtakor', 'Пахтакор', 40.3115, 67.9613],
  ],
  [ // Karakalpakstan
    ['Beruniy', 'Beruniy', 'Беруни', 41.6945, 60.7497],
    ['Buston', 'Boʻston', 'Бустан', 41.8394, 60.9125],
    ['Chimboy', 'Chimboy', 'Чимбай', 42.9337, 59.7785],
    ['Mangit', 'Mangʻit', 'Мангит', 42.1162, 60.0625],
    ['Moynaq', 'Moʻynoq', 'Муйнак', 43.7643, 59.0297],
    ['Nukus', 'Nukus', 'Нукус', 42.46, 59.6177],
    ['Qungrad', 'Qoʻngʻirot', 'Кунград', 43.0457, 58.8475, 'Kungrad'],
    ['Shumanay', 'Shumanay', 'Шуманай', 42.6372, 58.9298],
    ['Taxiatosh', 'Taxiatosh', 'Тахиаташ', 42.3347, 59.5792],
    ['Tortkol', 'Toʻrtkoʻl', 'Турткуль', 41.5544, 61.0002],
    ['Xalqobod', 'Xalqobod', 'Халкабад', 42.6897, 59.7322],
    ['Xojayli', 'Xoʻjayli', 'Ходжейли', 42.4133, 59.4525],
  ],
  [ // Kashkadarya region
    ['Beshkent', 'Beshkent', 'Бешкент', 38.8209, 65.6567],
    ['Chiroqchi', 'Chiroqchi', 'Чиракчи', 39.0334, 66.5758],
    ['Guzor', 'Gʻuzor', 'Гузар', 38.6215, 66.2525],
    ['Kitob', 'Kitob', 'Китаб', 39.118, 66.8736],
    ['Koson', 'Koson', 'Касан', 39.0407, 65.5859],
    ['Muborak', 'Muborak', 'Мубарек', 39.2615, 65.158],
    ['Qamashi', 'Qamashi', 'Камаши', 38.8156, 66.4666],
    ['Qarshi', 'Qarshi', 'Карши', 38.8398, 65.7928],
    ['Shahrisabz', 'Shahrisabz', 'Шахрисабз', 39.0526, 66.8279],
    ['Talimarjon', 'Talimarjon', 'Талимарджан', 38.3013, 65.5524],
    ['Yakkabog', 'Yakkabogʻ', 'Яккабаг', 38.9785, 66.6831],
    ['Yangi Nishon', 'Yangi Nishon', 'Янги-Нишан', 38.6477, 65.6915],
  ],
  [ // Khorezm region
    ['Pitnak', 'Pitnak', 'Питнак', 41.2028, 61.3068, 'Druzhba Дружба'],
    ['Urgench', 'Urganch', 'Ургенч', 41.5511, 60.6315],
    ['Khiva', 'Xiva', 'Хива', 41.3896, 60.3628],
  ],
  [ // Namangan region
    ['Chortoq', 'Chortoq', 'Чартак', 41.0714, 71.819],
    ['Chust', 'Chust', 'Чуст', 40.9966, 71.2273],
    ['Haqqulobod', 'Haqqulobod', 'Хаккулабад', 40.9165, 72.1186],
    ['Kosonsoy', 'Kosonsoy', 'Касансай', 41.2529, 71.5446],
    ['Namangan', 'Namangan', 'Наманган', 40.9996, 71.6726],
    ['Pop', 'Pop', 'Пап', 40.8744, 71.097],
    ['Toraqorgon', 'Toʻraqoʻrgʻon', 'Туракурган', 40.9991, 71.5089],
    ['Uchqorgon', 'Uchqoʻrgʻon', 'Учкурган', 41.1146, 72.0776],
  ],
  [ // Navoi region
    ['Gozgon', 'Gʻozgʻon', 'Газган', 40.5894, 65.494, 'Gazgan'],
    ['Navoi', 'Navoiy', 'Навои', 40.1035, 65.3734],
    ['Nurota', 'Nurota', 'Нурата', 40.5628, 65.6904],
    ['Qiziltepa', 'Qiziltepa', 'Кызылтепа', 40.0361, 64.8448],
    ['Uchquduq', 'Uchquduq', 'Учкудук', 42.1533, 63.5622],
    ['Yangirabot', 'Yangirabot', 'Янгирабад', 40.031, 65.9695],
    ['Zarafshon', 'Zarafshon', 'Зарафшан', 41.5716, 64.2053],
  ],
  [ // Samarkand region
    ['Bulungur', 'Bulungʻur', 'Булунгур', 39.76, 67.2761],
    ['Chelak', 'Chelak', 'Челек', 39.9212, 66.8632],
    ['Ishtixon', 'Ishtixon', 'Иштыхан', 39.9652, 66.484],
    ['Jomboy', 'Jomboy', 'Джамбай', 39.6946, 67.1012],
    ['Juma', 'Juma', 'Джума', 39.7108, 66.6613],
    ['Kattaqorgon', 'Kattaqoʻrgʻon', 'Каттакурган', 39.9018, 66.2685],
    ['Nurobod', 'Nurobod', 'Нурабад', 39.6093, 66.2912],
    ['Oqtosh', 'Oqtosh', 'Акташ', 39.9242, 65.9302],
    ['Payariq', 'Payariq', 'Пайарык', 39.9909, 66.85],
    ['Samarkand', 'Samarqand', 'Самарканд', 39.655, 66.9757],
    ['Urgut', 'Urgut', 'Ургут', 39.4092, 67.2494],
  ],
  [ // Surkhandarya region
    ['Boysun', 'Boysun', 'Байсун', 38.2041, 67.2034],
    ['Denov', 'Denov', 'Денау', 38.2754, 67.8951],
    ['Jarqorgon', 'Jarqoʻrgʻon', 'Джаркурган', 37.5092, 67.4206],
    ['Qumqorgon', 'Qumqoʻrgʻon', 'Кумкурган', 37.8293, 67.595],
    ['Shargun', 'Shargʻun', 'Шаргунь', 38.4672, 67.9654],
    ['Sherobod', 'Sherobod', 'Шерабад', 37.6716, 67.0162],
    ['Shorchi', 'Shoʻrchi', 'Шурчи', 37.9982, 67.7908],
    ['Termez', 'Termiz', 'Термез', 37.2442, 67.2832],
  ],
  [ // Syrdarya region
    ['Baxt', 'Baxt', 'Бахт', 40.7204, 68.6926],
    ['Guliston', 'Guliston', 'Гулистан', 40.496, 68.7759],
    ['Shirin', 'Shirin', 'Ширин', 40.2303, 69.1263],
    ['Sirdaryo', 'Sirdaryo', 'Сырдарья', 40.8309, 68.6662],
    ['Yangiyer', 'Yangiyer', 'Янгиер', 40.2701, 68.8166],
  ],
];
const DISTRICT_ROWS = {
  Tashkent: [
    ['Bektemir', 'Bektemir', 'Бектемир', 41.2116, 69.3133],
    ['Chilanzar', 'Chilonzor', 'Чиланзар', 41.2553, 69.1841],
    ['Mirabad', 'Mirobod', 'Мирабад', 41.2862, 69.2851],
    ['Mirzo Ulugbek', 'Mirzo Ulugʻbek', 'Мирзо-Улугбек', 41.3322, 69.3415],
    ['Olmazor', 'Olmazor', 'Алмазар', 41.3543, 69.233, 'Sobir Rahimov Собир Рахимов'],
    ['Sergeli', 'Sergeli', 'Сергели', 41.24, 69.2644],
    ['Shaykhantakhur', 'Shayxontohur', 'Шайхантахур', 41.3164, 69.2135],
    ['Uchtepa', 'Uchtepa', 'Учтепа', 41.2915, 69.1687, 'Akmal Ikromov'],
    ['Yakkasaray', 'Yakkasaroy', 'Яккасарай', 41.2782, 69.2502],
    ['Yangihayot', 'Yangihayot', 'Янгихаёт', 41.188, 69.2273],
    ['Yashnabad', 'Yashnobod', 'Яшнабад', 41.2825, 69.3397, 'Hamza Хамза'],
    ['Yunusabad', 'Yunusobod', 'Юнусабад', 41.3613, 69.2976],
  ],
};

const row = (region) => ([key, uz, ru, lat, lon, also = '']) => ({ key, en: key, uz, ru, lat, lon, also, region });
export const PLACES = ROWS.flatMap((list, region) => list.map(row(region)));
export const CITIES = PLACES.map((p) => p.key);
const cities = new Map(PLACES.map((p) => [p.key, p]));
const districts = new Map(Object.entries(DISTRICT_ROWS).map(([city, list]) => [city, list.map(row(cities.get(city).region))]));
/** The cities people look for most. */
export const POPULAR = ['Tashkent', 'Samarkand', 'Bukhara', 'Namangan', 'Andijan', 'Fergana', 'Qarshi', 'Nukus'];

export const cityOf = (key) => cities.get(key) ?? null;
export const districtsOf = (city) => districts.get(city) ?? [];
export const districtOf = (city, key) => districtsOf(city).find((d) => d.key === key) ?? null;
export const nameIn = (place, lang) => place?.[lang] ?? place?.en ?? '';

// Where a home is drawn. Without a point of its own it stands in the middle of its district or city.
export function pointOf(h) {
  if (h.at) return { lat: h.at[0], lon: h.at[1], exact: true };
  const p = districtOf(h.city, h.district) ?? cityOf(h.city);
  return p && { lat: p.lat, lon: p.lon, exact: false };
}
export const kmBetween = (a, b) => Math.hypot((a.lat - b.lat) * 111.2, (a.lon - b.lon) * 111.2 * Math.cos((a.lat * Math.PI) / 180));

// Search that forgives: Latin or Cyrillic, any apostrophe, x or h, q or k, one slip of the finger.
const CYRILLIC = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya', ў: 'o', қ: 'k', ғ: 'g', ҳ: 'h' };
export const fold = (s) => String(s ?? '').toLowerCase().replace(/[а-яёўқғҳ]/g, (c) => CYRILLIC[c]).normalize('NFD').replace(/[^a-z0-9 -]/g, '').replace(/-/g, ' ')
  .replace(/kh/g, 'h').replace(/x/g, 'h').replace(/q/g, 'k').replace(/w/g, 'v').replace(/zh|dj/g, 'j').replace(/\s+/g, ' ').trim();
export const wordsFor = (p) => [p.uz, p.en, p.ru, ...p.also.split(' ')].filter(Boolean).map(fold);

// How many slips turn a into the beginning of b.
function slips(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const now = [i];
    for (let j = 1; j <= b.length; j++) now[j] = Math.min(prev[j] + 1, now[j - 1] + 1, prev[j - 1] + (a[i - 1] !== b[j - 1]));
    prev = now;
  }
  return Math.min(...prev);
}
/** Options that fit what was typed, best first. An option has `find` (folded words) and may have `area` (folded, the region it is in). */
export function search(options, typed) {
  const q = fold(typed), words = q.split(' ');
  if (!q) return options;
  const rank = (o) => {
    if (o.find.includes(q)) return 0;
    if (o.find.some((w) => w.startsWith(q))) return 1;
    if (o.find.some((w) => w.includes(` ${q}`))) return 2;
    if (words.length > 1 && words.every((x) => o.find.some((w) => w.startsWith(x)))) return 2; // "Sobir Rahimov", "Ulugbek Mirzo"
    if (o.area?.some((w) => w.startsWith(q))) return 3;
    if (q.length > 2 && o.find.some((w) => w.includes(q))) return 4;
    return 9;
  };
  const best = (list) => list.map((o, i) => [rank(o), i, o]).filter(([r]) => r < 9).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([, , o]) => o);
  const found = best(options);
  if (found.length || q.length < 4) return found;
  const most = q.length > 6 ? 2 : 1;
  return options.map((o, i) => [Math.min(...o.find.map((w) => slips(q, w))), i, o]).filter(([n]) => n <= most).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([, , o]) => o);
}
/** The one option whose name was typed in full, if there is one. */
export const exact = (options, typed) => { const q = fold(typed), hit = q ? options.filter((o) => o.find.includes(q)) : []; return hit.length === 1 ? hit[0] : null; };
