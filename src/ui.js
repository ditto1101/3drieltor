// Small shared pieces of interface.
import { html, nothing, render, svg } from 'lit-html';
import { floorArea, outlineOf } from './recon/room.js';
import { until } from 'lit-html/directives/until.js';
import { api } from './data/api.js';
import { t, locale, lang } from './i18n.js';
import { REGIONS, PLACES, cityOf, districtOf, districtsOf, nameIn, wordsFor, fold } from './shared/places.js';

export { html, nothing, render, t };

export const go = (path) => { location.hash = `#${path}`; };
export const money = (v) => `$${Number(v).toLocaleString(locale())}`;
export const metres = (v) => Number(v).toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
// Browsers often have no Uzbek month names and would write "2026 M12 26".
const UZ_MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
export const date = (v) => { const d = new Date(v); return lang === 'uz' ? `${d.getDate()}-${UZ_MONTHS[d.getMonth()]}, ${d.getFullYear()}` : d.toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' }); };
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const roomsArea = (h) => h.rooms.reduce((s, r) => s + floorArea(r.dims), 0);
export const roomsText = (n) => t('{n} rooms', { n });
export const floorText = (h) => (h.kind === 'house' ? t(h.floors === 1 ? '{n} floor' : '{n} floors', { n: h.floors }) : t('floor {a} of {b}', { a: h.floor, b: h.floors }));
export const kindName = (k) => t({ flat: 'Flat', house: 'House' }[k]);
export const amenityName = (k) => t({ wifi: 'Internet', air: 'Air conditioner', heating: 'Own heating', washer: 'Washing machine', fridge: 'Fridge', balcony: 'Balcony', lift: 'Lift', parking: 'Parking' }[k]);

export const cityName = (key) => nameIn(cityOf(key), lang) || key;
export const districtName = (city, key) => nameIn(districtOf(city, key), lang);
export const place = (h) => [districtName(h.city, h.district) || h.near, cityName(h.city)].filter(Boolean).join(', ');
/** Options for the searchable field: every city, and the districts of one. */
export const cityOptions = () => PLACES.map((p) => { const region = REGIONS[p.region]; return { id: p.key, text: nameIn(p, lang), note: nameIn(region, lang), group: nameIn(region, lang), find: wordsFor(p), area: Object.values(region).map(fold) }; });
export const districtOptions = (city) => districtsOf(city).map((d) => ({ id: d.key, text: nameIn(d, lang), find: wordsFor(d) }));

const urls = new Map();
export const fileUrl = (id) => { if (!urls.has(id)) urls.set(id, api.fileUrl(id).catch(() => { urls.delete(id); return ''; })); return urls.get(id); };
export const src = (id) => until(id ? fileUrl(id) : '', 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==');

export const icon = (name) => html`<svg class="i" aria-hidden="true" viewBox="0 0 24 24"><path d=${ICONS[name]} /></svg>`;
const ICONS = {
  search: 'M10.5 4a6.5 6.5 0 100 13 6.5 6.5 0 000-13zM15.5 15.500L20 20', down: 'M6 9l6 6 6-6', minus: 'M5 12h14', map: 'M9 4L3.500 6.500v13.500L9 17.500l6 2.500 5.500-2.500V4L15 6.500zM9 4v13.500M15 6.500V20', list: 'M4 6h16M4 12h16M4 18h16', filter: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.500a2.500 2.500 0 100 5 2.500 2.500 0 000-5zM9 14.500a2.500 2.500 0 100 5 2.500 2.500 0 000-5z', here: 'M12 2.500v4M12 17.500v4M2.500 12h4M17.500 12h4M12 6.500a5.500 5.500 0 100 11 5.500 5.500 0 000-11zM12 11a1 1 0 100 2 1 1 0 000-2z', idea: 'M9 18h6M10 21h4M12 3a6 6 0 00-3.500 10.900V16h7v-2.100A6 6 0 0012 3z',
  plus: 'M12 5v14M5 12h14', close: 'M6 6l12 12M18 6L6 18', check: 'M5 12.5l4.5 4.5L19 7.5', menu: 'M4 8h16M4 16h16', back: 'M14 6l-6 6 6 6', next: 'M10 6l6 6-6 6',
  full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', cube: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5', eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 9.2a2.8 2.8 0 100 5.6 2.8 2.8 0 000-5.6z',
  photo: 'M4 7h3l2-2.5h6L17 7h3v12H4zM12 9.5a3.5 3.5 0 100 7 3.5 3.5 0 000-7z', trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10.5 11v5M13.5 11v5', edit: 'M4 20l1-4.5L16.5 4 20 7.5 8.5 19zM14 6.5L17.5 10', phone: 'M5 4h4l1.5 5-2.5 1.5a12 12 0 005.5 5.5l1.5-2.5 5 1.5v4c-8.5 1-16-6.500-15-15z',
  spin: 'M20 12a8 8 0 11-2.600-5.900M20 3v4.500h-4.500', pano: 'M3 6c6 2 12 2 18 0v12c-6-2-12-2-18 0zM8 7.200v9.600M16 7.200v9.600', walk: 'M13 5.500a1.700 1.700 0 100-3.400 1.700 1.700 0 000 3.400zM9 21l2.500-6L9 12.500V8l3.500-1 2 3.500 3 1M11.500 15l3 2 1 4M9 8l-3 2v3', start: 'M12 21s7-6.200 7-11.500A7 7 0 005 9.500C5 14.800 12 21 12 21zM12 7a2.500 2.500 0 100 5 2.500 2.500 0 000-5z',
};

// To-scale outline of the rooms: lets you compare sizes at a glance.
export function planSketch(rooms, px = 9) {
  let x = 1; const h = Math.max(...rooms.map((r) => r.dims.l)) * px + 2;
  const boxes = rooms.map((r) => { const b = { x, dims: r.dims, h: r.dims.l * px }; x += r.dims.w * px + 5; return b; });
  return html`<svg class="sketch" width=${x - 3} height=${h} aria-hidden="true">${boxes.map((b) => svg`<polygon points=${outlineOf(b.dims).map(([a, z]) => `${b.x + a * px},${h - b.h - 1 + z * px}`).join(' ')} />`)}</svg>`;
}

export const statusName = (s) => t({ pending: 'Waiting for review', approved: 'On the site', rejected: 'Needs changes', hidden: 'Hidden by you' }[s]);
export const status = (s) => html`<span class="status" data-s=${s}>${statusName(s)}</span>`;

export function toast(text, kind = 'ok') {
  const box = document.getElementById('toasts');
  while (box.children.length > 1) box.firstChild.remove();
  if (box.showPopover) { if (box.matches(':popover-open')) box.hidePopover(); box.showPopover(); } // above open dialogs too
  const el = Object.assign(document.createElement('p'), { className: `toast ${kind}`, textContent: text });
  box.append(el); setTimeout(() => el.classList.add('out'), 3400); setTimeout(() => el.remove(), 3900);
}

// Asks before something that cannot be undone. Resolves to true or false.
export function confirmBox({ title, text, yes, no = t('Cancel') }) {
  return new Promise((done) => {
    const d = document.createElement('dialog'); d.className = 'ask';
    render(html`<form method="dialog"><h2>${title}</h2><p>${text}</p><div class="row end"><button class="btn ghost" value="no">${no}</button><button class="btn danger" value="yes">${yes}</button></div></form>`, d);
    d.addEventListener('close', () => { done(d.returnValue === 'yes'); d.remove(); });
    d.addEventListener('click', (e) => { if (e.target === d) d.close('no'); });
    document.body.append(d); d.showModal();
  });
}

export const field = ({ label, name, value, error, hint, type = 'text', ...rest }) => html`
  <label class="field ${error ? 'bad' : ''}"><span>${label}</span>
    ${rest.rows
    ? html`<textarea name=${name} rows=${rest.rows} maxlength=${rest.maxlength ?? 2000} .value=${value ?? ''} aria-invalid=${!!error} aria-describedby="${name}-note"></textarea>`
    : html`<input name=${name} type=${type} .value=${value ?? ''} inputmode=${rest.inputmode ?? nothing} autocomplete=${rest.autocomplete ?? 'off'} step=${rest.step ?? nothing} min=${rest.min ?? nothing} max=${rest.max ?? nothing} maxlength=${rest.maxlength ?? nothing} placeholder=${rest.placeholder ?? nothing} aria-invalid=${!!error} aria-describedby="${name}-note" />`}
    <small id="${name}-note" class=${error ? 'err' : ''}>${error ? t(error) : hint ?? ''}</small></label>`;
