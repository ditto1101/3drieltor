import './styles/filters.css';
import './combo.js';
import { html, nothing, t, icon, money, cityName, districtName, cityOptions, districtOptions, kindName, amenityName } from './ui.js';
import { AMENITIES, KINDS, ROOM_COUNTS } from './shared/rules.js';
import { cityOf, districtsOf } from './shared/places.js';

// The filters of the list and of the map. They live in the address, so a search can be shared and both pages show the same homes.
const words = (v) => (v ?? '').split(',').filter(Boolean);
const amount = (v) => (/^\d{1,6}$/.test(v ?? '') ? v : '');
const FLOORS = ['notfirst', 'notlast'];
const EMPTY = () => ({ city: '', in: [], min: '', max: '', rooms: [], amin: '', amax: '', kind: '', floor: [], furnished: false, pets: false, has: [], sort: 'new' });

export function readFilters(q) {
  const city = cityOf(q.get('city'))?.key ?? '';
  return {
    city, in: words(q.get('in')).filter((k) => districtsOf(city).some((d) => d.key === k)), min: amount(q.get('min')), max: amount(q.get('max')),
    rooms: words(q.get('rooms')).map(Number).filter((n) => ROOM_COUNTS.includes(n)), amin: amount(q.get('amin')), amax: amount(q.get('amax')),
    kind: KINDS.includes(q.get('kind')) ? q.get('kind') : '', floor: words(q.get('floor')).filter((k) => FLOORS.includes(k)),
    furnished: q.has('furnished'), pets: q.has('pets'), has: words(q.get('has')).filter((k) => AMENITIES.includes(k)), sort: ['cheap', 'dear', 'large'].includes(q.get('sort')) ? q.get('sort') : 'new',
  };
}
export function writeFilters(f) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) { const s = Array.isArray(v) ? v.join(',') : v === true ? '1' : v; if (s && !(k === 'sort' && s === 'new')) q.set(k, s); }
  return q.size ? `?${q}`.replaceAll('%2C', ',') : '';
}
const high = (h) => h.kind === 'house' || h.floor > 1, low = (h) => h.kind === 'house' || h.floor < h.floors;
export const fits = (f) => (h) => (!f.city || h.city === f.city) && (!f.in.length || f.in.includes(h.district)) && (!f.min || h.price >= +f.min) && (!f.max || h.price <= +f.max)
  && (!f.rooms.length || f.rooms.includes(h.roomCount)) && (!f.amin || h.area >= +f.amin) && (!f.amax || h.area <= +f.amax) && (!f.kind || h.kind === f.kind)
  && (!f.floor.includes('notfirst') || high(h)) && (!f.floor.includes('notlast') || low(h)) && (!f.furnished || h.furnished) && (!f.pets || h.pets) && f.has.every((k) => h.amenities.includes(k));
export const order = (f) => ({ new: (a, b) => b.approvedAt - a.approvedAt, cheap: (a, b) => a.price - b.price, dear: (a, b) => b.price - a.price, large: (a, b) => b.area - a.area }[f.sort]);

const span = (a, b, unit) => (a && b ? (unit === size ? `${a}–${unit(b)}` : `${unit(a)}–${unit(b)}`) : a ? t('from {n}', { n: unit(a) }) : t('up to {n}', { n: unit(b) }));
const rent = (v) => money(v), size = (v) => `${v} ${t('m²')}`;
const floorName = (k) => t({ notfirst: 'Not the ground floor', notlast: 'Not the top floor' }[k]);

/** What is switched on besides the place, each with a way to switch it off. */
function active(f) {
  const list = [];
  if (f.min || f.max) list.push([span(f.min, f.max, rent), { min: '', max: '' }]);
  if (f.rooms.length) list.push([t('{n} rooms', { n: [...f.rooms].sort((a, b) => a - b).join(', ') }), { rooms: [] }]);
  if (f.amin || f.amax) list.push([span(f.amin, f.amax, size), { amin: '', amax: '' }]);
  if (f.kind) list.push([kindName(f.kind), { kind: '' }]);
  for (const k of f.floor) list.push([floorName(k), { floor: f.floor.filter((x) => x !== k) }]);
  if (f.furnished) list.push([t('Furnished'), { furnished: false }]);
  if (f.pets) list.push([t('Pets allowed'), { pets: false }]);
  for (const k of f.has) list.push([amenityName(k), { has: f.has.filter((x) => x !== k) }]);
  return list;
}

const RENTS = [['', '300'], ['300', '500'], ['500', '800'], ['800', '']], AREAS = [['', '40'], ['40', '60'], ['60', '90'], ['90', '']];

/**
 * The bar above the homes. `all`: every home; `f`: filters; `set(changes)`: called with what changed; `page`: 'homes' or 'map'; `n`: homes that fit now.
 */
export function filterBar({ all, f, set, page, n }) {
  const on = active(f), toggle = (list, k) => (list.includes(k) ? list.filter((x) => x !== k) : [...list, k]);
  const count = (key, value) => all.filter((h) => h[key] === value).length;
  // Cities that have homes come first, with their number; the rest are still there to be searched.
  const seen = [...new Set(all.map((h) => h.city))], every = cityOptions(), first = every.filter((o) => seen.includes(o.id)).map((o) => ({ ...o, group: t('Homes are here now'), count: count('city', o.id) })).sort((a, b) => b.count - a.count);
  const cities = [...first, ...every.filter((o) => !seen.includes(o.id))], inCity = all.filter((h) => h.city === f.city);
  const clear = () => set({ ...EMPTY(), city: f.city, in: f.in, sort: f.sort });

  const range = (a, b, from, to, quick, unit) => html`<div class="range"><label class="field"><span>${from}</span><input inputmode="numeric" maxlength="6" .value=${f[a]} @input=${(e) => { e.target.value = e.target.value.replace(/\D/g, ''); set({ [a]: e.target.value }); }} /></label>
      <label class="field"><span>${to}</span><input inputmode="numeric" maxlength="6" .value=${f[b]} @input=${(e) => { e.target.value = e.target.value.replace(/\D/g, ''); set({ [b]: e.target.value }); }} /></label></div>
    <div class="chips">${quick.map(([x, y]) => { const same = f[a] === x && f[b] === y; return html`<button type="button" class="chip num" aria-pressed=${same} @click=${() => set(same ? { [a]: '', [b]: '' } : { [a]: x, [b]: y })}>${span(x, y, unit)}</button>`; })}</div>
    ${f[a] && f[b] && +f[a] > +f[b] ? html`<p class="err small">${t('“From” is more than “to”.')}</p>` : nothing}`;
  const press = (yes, text, change, cls = '') => html`<button type="button" class="chip ${cls}" aria-pressed=${yes} @click=${() => set(change)}>${text}</button>`;
  const rentPart = () => range('min', 'max', t('From, $'), t('To, $'), RENTS, rent);
  const roomsPart = () => html`<div class="chips">${ROOM_COUNTS.map((k) => press(f.rooms.includes(k), k, { rooms: toggle(f.rooms, k) }, 'square num'))}</div>`;
  const kindPart = () => html`<div class="chips">${press(!f.kind, t('Any'), { kind: '' })}${KINDS.map((k) => press(f.kind === k, kindName(k), { kind: k }))}</div>`;
  const comfort = () => html`<div class="chips">${press(f.furnished, t('Furnished'), { furnished: !f.furnished })}${press(f.pets, t('Pets allowed'), { pets: !f.pets })}${AMENITIES.map((k) => press(f.has.includes(k), amenityName(k), { has: toggle(f.has, k) }))}</div>`;
  const sorts = [['new', t('Newest first')], ['cheap', t('Cheapest first')], ['dear', t('Most expensive first')], ['large', t('Largest first')]];
  const drop = (name, text, used, body) => html`<details class="drop" name="filter" data-drop=${name}><summary class="chip ${used ? 'used' : ''}">${text}${icon('down')}</summary><div class="drop-panel">${body()}</div></details>`;
  const open = (e) => { e.currentTarget.closest('.filters').querySelectorAll('details[open]').forEach((d) => { d.open = false; }); e.currentTarget.closest('.filters').querySelector('dialog').showModal(); };
  const shut = (e) => e.currentTarget.closest('dialog').close();
  const query = writeFilters(f);

  return html`<section class="filters" aria-label=${t('Filter homes')}>
    <div class="top-line">
      <x-combo name="city" .props=${{ options: cities, value: f.city, label: t('City'), placeholder: t('Any city') }} @pick=${(e) => set({ city: e.detail, in: [] })}></x-combo>
      <div class="drops">${drop('rent', f.min || f.max ? span(f.min, f.max, rent) : t('Rent'), f.min || f.max, rentPart)}${drop('rooms', f.rooms.length ? t('{n} rooms', { n: [...f.rooms].sort((a, b) => a - b).join(', ') }) : t('Rooms'), f.rooms.length, roomsPart)}${drop('kind', f.kind ? kindName(f.kind) : t('Flat or house'), f.kind, kindPart)}</div>
      <button type="button" class="chip all ${on.length ? 'used' : ''}" aria-haspopup="dialog" @click=${open}>${icon('filter')}<span class="long">${t('All filters')}</span><span class="short">${t('Filters')}</span>${on.length ? html`<b class="num">${on.length}</b>` : nothing}</button>
      <nav class="ways" aria-label=${t('How to look at the homes')}><a href="#/homes${query}" aria-current=${page === 'homes' ? 'page' : nothing}>${icon('list')}${t('List')}</a><a href="#/map${query}" aria-current=${page === 'map' ? 'page' : nothing}>${icon('map')}${t('Map')}</a></nav>
    </div>
    ${districtsOf(f.city).length ? html`<div class="chips quarters" role="group" aria-label=${t('Districts')}>${districtOptions(f.city).map((o) => { const k = inCity.filter((h) => h.district === o.id).length; return html`<button type="button" class="chip" aria-pressed=${f.in.includes(o.id)} ?data-none=${!k} @click=${() => set({ in: toggle(f.in, o.id) })}>${o.text}${k ? html`<small class="num">${k}</small>` : nothing}</button>`; })}</div>` : nothing}
    <div class="found"><p class="count num" role="status">${t(n === 1 ? '{n} home' : '{n} homes', { n })}</p>
      ${on.length ? html`<ul>${on.map(([text, off]) => html`<li><button type="button" class="tag num" @click=${() => set(off)}><span class="sr">${t('Remove the filter')}: </span>${text}${icon('close')}</button></li>`)}<li><button type="button" class="text" @click=${clear}>${t('Clear all')}</button></li></ul>` : nothing}
      <label class="sort"><span class="sr">${t('Order')}</span><select @change=${(e) => set({ sort: e.target.value })}>${sorts.map(([k, text]) => html`<option value=${k} .selected=${k === f.sort}>${text}</option>`)}</select></label></div>
    <dialog class="sheet" aria-label=${t('All filters')} @click=${(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
      <header><h2>${t('All filters')}</h2><button type="button" class="btn ghost small square" aria-label=${t('Close')} @click=${shut}>${icon('close')}</button></header>
      <div class="body">
        <section><h3>${t('Rent a month')}</h3>${rentPart()}</section>
        <section><h3>${t('Rooms')}</h3>${roomsPart()}</section>
        <section><h3>${t('Flat or house')}</h3>${kindPart()}</section>
        <section><h3>${t('Area')}</h3>${range('amin', 'amax', t('From, m²'), t('To, m²'), AREAS, size)}</section>
        <section><h3>${t('Floor')}</h3><div class="chips">${FLOORS.map((k) => press(f.floor.includes(k), floorName(k), { floor: toggle(f.floor, k) }))}</div></section>
        <section><h3>${t('In the home')}</h3>${comfort()}</section>
      </div>
      <footer><button type="button" class="btn ghost" ?disabled=${!on.length} @click=${clear}>${t('Clear')}</button><button type="button" class="btn" @click=${shut}>${n ? t(n === 1 ? 'Show {n} home' : 'Show {n} homes', { n }) : t('Nothing fits yet')}</button></footer>
    </dialog></section>`;
}

/** Panels close when something else is touched. Returns a way to stop. */
export function closePanels(root) {
  const away = (e) => root.querySelectorAll('.filters details[open]').forEach((d) => { if (!d.contains(e.target)) d.open = false; });
  const key = (e) => { if (e.key !== 'Escape') return; const d = root.querySelector('.filters details[open]'); if (d) { d.open = false; d.querySelector('summary').focus(); } };
  document.addEventListener('pointerdown', away); document.addEventListener('keydown', key);
  return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', key); };
}
export const placeName = (f) => (f.city ? [f.in.length === 1 ? districtName(f.city, f.in[0]) : '', cityName(f.city)].filter(Boolean).join(', ') : '');
