import '../styles/cards.css';
import '../styles/propose.css';
import '../combo.js';
import { html, render, nothing, t, icon, field, go, metres, src, toast, confirmBox, money, place, roomsText, floorText, kindName, amenityName, cityName, districtName, cityOptions, districtOptions, calm } from '../ui.js';
import { api, DEMO } from '../data/api.js';
import { AMENITIES, KINDS, LIMITS, ROOM_COUNTS, checkHome, digitsLeft, modernHome } from '../shared/rules.js';
import { PLACES, POPULAR, cityOf, districtOf, districtsOf, kmBetween } from '../shared/places.js';
import { districtAt } from '../shared/borders.js';
import { canScan } from '../scan/can.js';

const KEY = '3drieltor-draft';
const load = (who) => { try { const d = JSON.parse(localStorage.getItem(KEY)); return d?.who === who ? { ...d, v: { ...blank(), ...modernHome(d.v) } } : null; } catch { return null; } };
const store = (d) => { try { d ? localStorage.setItem(KEY, JSON.stringify(d)) : localStorage.removeItem(KEY); } catch { /* private mode: the draft lasts until the page closes */ } };
const blank = () => ({ title: '', city: '', district: '', near: '', at: null, kind: 'flat', roomCount: '', price: '', area: '', floor: '', floors: '', about: '', phone: '', furnished: false, pets: false, amenities: [], rooms: [], cover: null, coverDepth: null });

// The parts of the page and what belongs to each.
const PARTS = [['where', ['city', 'district', 'near', 'at']], ['home', ['kind', 'roomCount', 'area', 'floor', 'floors']], ['rooms', ['rooms']], ['rent', ['price']], ['words', ['title', 'about', 'phone']]];
const partName = (k) => t({ where: 'Where the home is', home: 'The home', rooms: 'Rooms in 3D', rent: 'Rent and comforts', words: 'Description and phone' }[k]);
const digits = (s) => s.replace(/\D/g, '');
// +998 90 123 45 67, whatever way it was typed. Numbers of other countries stay as they are.
export function tidyPhone(s) {
  let d = digits(s); if (!s.trim().startsWith('+') && d.length === 9) d = `998${d}`;
  return d.startsWith('998') && d.length <= 12 ? ['+998', d.slice(3, 5), d.slice(5, 8), d.slice(8, 10), d.slice(10)].filter(Boolean).join(' ') : s;
}
const whereAmI = () => new Promise((ok, no) => { if (!navigator.geolocation) no(new Error('none')); else navigator.geolocation.getCurrentPosition((p) => ok({ lat: p.coords.latitude, lon: p.coords.longitude }), no, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }); });

export async function mount(root, { args: [id], session }) {
  if (!session.user) { location.replace(`#/sign-in?next=/propose${id ? `/${id}` : ''}`); return; }
  document.title = `${id ? t('Edit the home') : t('Propose a home')} · 3drieltor`;
  const who = session.user.id, mine = await api.mine(), old = id ? mine.find((h) => h.id === id) ?? (await api.home(id)) : null;
  let v = old ? { ...blank(), ...old } : load(who)?.v ?? blank();
  let refused = {}, busy = '', restored = !old && !!load(who), tried = false, saved = false, finding = false;
  const touched = new Set(), cities = cityOptions();
  if (!old && !v.phone) v.phone = mine.find((h) => h.phone && !h.sample)?.phone ?? ''; // the same owner, most likely the same number
  const save = () => { if (!old) { store({ who, v }); saved = true; } };

  const missing = () => { try { checkHome(v); return {}; } catch (e) { return e.fields ?? {}; } };
  let gaps = missing();
  const error = (k) => { const e = refused[k] ?? (tried || touched.has(k) ? gaps[k] : undefined); return e ? t(e) : ''; };
  const change = (c) => { Object.assign(v, c); for (const k of Object.keys(c)) delete refused[k]; gaps = missing(); save(); draw(); };

  // 3D rooms
  let unsaved = null; // a finished room whose upload failed: nobody should have to build it twice
  async function addRoom() {
    const { openStudio } = await import('../studio/studio.js');
    const r = await openStudio({ taken: v.rooms.map((x) => x.name) }); if (r) await keepRoom(r);
  }
  async function keepRoom(r) {
    unsaved = null;
    busy = t('Saving the room'); draw();
    try {
      const [model, cover, coverDepth, ...photos] = await Promise.all([r.glb, r.cover.color, r.cover.depth, ...r.photos].map((b) => api.upload(b)));
      const next = { rooms: [...v.rooms, { name: r.name, model, dims: r.dims, coverage: r.coverage, method: r.method, photos, start: r.start, cover, coverDepth }] };
      change(v.cover ? next : { ...next, cover, coverDepth });
    } catch (e) { unsaved = r; toast(t(e.fields?.rooms ?? e.message), 'bad'); }
    busy = ''; draw(); root.querySelector('.room-cards li:nth-last-child(2) button')?.focus();
  }
  const drop = async (i) => {
    if (!(await confirmBox({ title: t('Remove this room?'), text: t('You would have to build “{name}” again.', { name: v.rooms[i].name }), yes: t('Remove') }))) return;
    const rooms = v.rooms.filter((_, k) => k !== i), gone = v.rooms[i];
    if (gone.cover === v.cover || !rooms.length) { const next = rooms.find((r) => r.cover); change({ rooms, cover: next?.cover ?? null, coverDepth: next?.coverDepth ?? null }); } else change({ rooms });
  };

  // The place
  let pins = null, mapState = '';
  const middle = () => districtOf(v.city, v.district) ?? cityOf(v.city);
  const near = () => (v.district ? 13 : v.city === 'Tashkent' ? 10.5 : 12.5);
  const chooseCity = (city) => { if (city === v.city) return; touched.add('city'); change({ city, district: '', at: null }); pins?.place(null); show(); };
  const chooseDistrict = (district) => { touched.add('district'); change({ district }); pins?.districts(district ? [district] : []); if (!v.at && district) pins?.move(middle(), near()); };
  // A point also says which district it is; what the owner has chosen is never changed without asking.
  const placed = (at) => { const d = v.city === 'Tashkent' ? districtAt(...at) : null; change({ at, ...(d && !v.district && { district: d }) }); if (d) pins?.districts([v.district]); };
  const doubt = () => {
    if (!v.at) return nothing;
    const [lat, lon] = v.at, d = v.city === 'Tashkent' ? districtAt(lat, lon) : null;
    if (d && v.district && d !== v.district) return html`<p class="note">${icon('start')}<span>${t('The point is in {name}.', { name: districtName(v.city, d) })} <button type="button" class="text" @click=${() => { chooseDistrict(d); }}>${t('Change the district to {name}', { name: districtName(v.city, d) })}</button></span></p>`;
    const far = kmBetween(cityOf(v.city), { lat, lon });
    return (v.city === 'Tashkent' ? !d : far > 12) && !error('at') ? html`<p class="note">${icon('start')}<span>${t('The point is outside {name}. Check that it is right.', { name: cityName(v.city) })}</span></p>` : nothing;
  };
  async function show() {
    if (!v.city) { pins?.close(); pins = null; mapState = ''; return; }
    if (pins) { pins.districts(v.district ? [v.district] : []); if (!v.at) pins.move(middle(), near()); return; }
    if (mapState === 'loading') return;
    mapState = 'loading'; draw();
    try {
      const { pointMap } = await import('../map/map.js'), el = root.querySelector('.point-map'); if (!el) { mapState = ''; return; }
      pins = pointMap(el, { at: v.at, center: middle(), zoom: near(), onPlace: placed }); pins.districts(v.district ? [v.district] : []); mapState = 'ready';
      const mine = pins; mine.ready.then(() => { el.dataset.ready = '1'; });
      mine.lost.then(() => { if (pins !== mine) return; mine.close(); pins = null; mapState = 'failed'; draw(); });
    } catch (e) { console.error(e); mapState = 'failed'; }
    draw();
  }
  async function here() {
    finding = true; draw();
    try {
      const p = await whereAmI(), d = districtAt(p.lat, p.lon), closest = d ? cityOf('Tashkent') : PLACES.filter((c) => c.key !== 'Tashkent').sort((a, b) => kmBetween(a, p) - kmBetween(b, p))[0];
      if (!d && kmBetween(closest, p) > 25) toast(t('No city near you. Choose one from the list.'), 'bad');
      else { touched.add('city'); const at = [Math.round(p.lat * 1e5) / 1e5, Math.round(p.lon * 1e5) / 1e5]; change({ city: closest.key, district: d ?? '', at }); await show(); pins?.place(at); pins?.districts(d ? [d] : []); }
    } catch { toast(t('Your location is not available'), 'bad'); }
    finding = false; draw();
  }

  // Everything that is typed or ticked
  const input = (e) => {
    const el = e.target, { name, type, checked } = el; let { value } = el; if (!name) return;
    if (name === 'amenities') { change({ amenities: checked ? [...v.amenities, value] : v.amenities.filter((k) => k !== value) }); return; }
    if (name === 'roomCount') { change({ roomCount: +value }); return; }
    if (name === 'price' || name === 'area' || name === 'floors') value = el.value = digits(value);
    if (name === 'floor') value = el.value = value.replace(/[^\d-]|(?!^)-/g, '');
    if (name === 'phone' && el.selectionStart === value.length && e.inputType !== 'deleteContentBackward' && digits(value).startsWith('998') && (value.trim().startsWith('+') || digits(value).length > 9)) value = el.value = tidyPhone(value);
    change({ [name]: type === 'checkbox' ? checked : value });
  };
  const left = (e) => { const { name, value } = e.target; if (!name) return; if (name === 'phone' && value.trim()) change({ phone: tidyPhone(value) }); if (value !== '' || touched.has(name)) touched.add(name); draw(); };
  const step = (name, by, least) => { const now = v[name] === '' || v[name] == null ? null : +v[name]; let n = now == null ? Math.max(1, name === 'floors' ? +v.floor || 1 : 1) : now + by; if (n === 0) n += by; change({ [name]: String(Math.max(least, n)) }); touched.add(name); draw(); };

  const send = async (e) => {
    e.preventDefault(); if (busy) return;
    tried = true; gaps = missing(); refused = {};
    if (Object.keys(gaps).length) { draw(); firstError(); return; }
    busy = t('Sending'); draw();
    try { await (old ? api.edit(id, v) : api.propose(v)); store(null); toast(t('Sent. An administrator will look at it next.')); go('/mine'); } catch (err) { refused = err.fields ?? {}; busy = ''; draw(); if (err.fields) firstError(); else toast(t(err.message), 'bad'); }
  };
  const firstError = () => { const el = root.querySelector('.main [aria-invalid=true], .main .err:not(:empty)'); el?.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' }); const combo = el?.closest('x-combo'); if (combo) combo.look(); else el?.focus?.({ preventScroll: true }); };
  const jump = (k) => { const el = root.querySelector(`#part-${k}`); el.scrollIntoView({ block: 'start', behavior: calm() ? 'auto' : 'smooth' }); el.focus({ preventScroll: true }); };
  const clear = async () => { if (await confirmBox({ title: t('Start over?'), text: t('The rooms and details you entered will be cleared.'), yes: t('Clear') })) { store(null); restored = saved = tried = false; v = blank(); refused = {}; touched.clear(); gaps = missing(); await show(); draw(); } };

  const idea = () => [v.roomCount && (v.kind === 'house' ? t('{n}-room house', { n: v.roomCount }) : t('{n}-room flat', { n: v.roomCount })), place(v), v.area && `${v.area} ${t('m²')}`].filter(Boolean).join(', ').slice(0, 80);
  const f = (name, label, rest = {}) => field({ name, label, value: v[name], error: error(name), ...rest });
  const stepper = (name, label, least) => html`<div class="field ${error(name) ? 'bad' : ''}"><label for="in-${name}">${label}</label><div class="stepper">
      <button type="button" aria-label=${t('One less: {name}', { name: label })} ?disabled=${v[name] === '' || +v[name] <= least} @click=${() => step(name, -1, least)}>${icon('minus')}</button>
      <input id="in-${name}" name=${name} class="num" inputmode="numeric" autocomplete="off" maxlength="3" placeholder="–" .value=${String(v[name] ?? '')} aria-invalid=${!!error(name)} aria-describedby="${name}-note" />
      <button type="button" aria-label=${t('One more: {name}', { name: label })} @click=${() => step(name, 1, least)}>${icon('plus')}</button></div><small id="${name}-note" class=${error(name) ? 'err' : ''}>${error(name)}</small></div>`;
  const chip = (name, value, text, on, type = 'radio', cls = '') => html`<label class="chip ${cls}"><input type=${type} name=${name} value=${value} .checked=${on} aria-invalid=${!!error(name)} />${text}</label>`;
  const part = (k, title, body, note = nothing) => { const done = PARTS.find(([x]) => x === k)[1].every((n) => !gaps[n]); return html`<section id="part-${k}" tabindex="-1" aria-labelledby="head-${k}"><header><h2 id="head-${k}">${title}</h2>${done ? html`<span class="done">${icon('check')}${t('Ready')}</span>` : note}</header>${body}</section>`; };

  function draw() {
    if (!root.isConnected && root.firstChild) return;
    const ready = PARTS.map(([k, names]) => [k, names.every((n) => !gaps[n])]), good = ready.filter(([, y]) => y).length, next = ready.find(([, y]) => !y)?.[0], list = districtsOf(v.city), length = v.about.trim().length;
    const cover = v.cover, perMetre = +v.price && +v.area ? +v.price / +v.area : 0;
    const sending = (text) => html`<button class="btn" ?disabled=${!!busy}>${busy ? icon('spin') : icon('check')}${text}</button>`;
    render(html`<form class="page propose" @submit=${send} @input=${input} @focusout=${left} @keydown=${(e) => { if (e.key === 'Enter' && e.target.matches('input')) e.preventDefault(); /* half a form is not sent by accident */ }} novalidate>
      <div class="page-head"><h1>${old ? t('Edit the home') : t('Propose a home')}</h1><p>${old ? t('After you save, the home goes back to an administrator. Until it is approved again it is off the site.') : t('Fill it in any order: everything is kept on this device as you go. An administrator checks the home before it appears on the site.')}</p></div>
      ${old?.reason ? html`<p class="note bad">${icon('edit')}<span><b>${t('The administrator asked for changes:')}</b><br />${old.reason}</span></p>` : nothing}
      ${restored ? html`<p class="note">${icon('check')}<span>${t('Your unfinished draft is back.')} <button type="button" class="text" @click=${clear}>${t('Start over')}</button></span></p>` : nothing}
      ${DEMO ? html`<p class="note">${icon('eye')}<span>${t('This is a demo: the home will be visible only in this browser.')}</span></p>` : nothing}
      <div class="cols"><div class="main">

      ${part('where', partName('where'), html`
        <div class="pair"><x-combo name="city" .props=${{ options: cities, value: v.city, label: t('City'), placeholder: t('Start typing or choose'), error: error('city') }} @pick=${(e) => chooseCity(e.detail)}></x-combo>
          ${list.length ? html`<x-combo name="district" .props=${{ options: districtOptions(v.city), value: v.district, label: t('District'), placeholder: t('Start typing or choose'), error: error('district') }} @pick=${(e) => chooseDistrict(e.detail)}></x-combo>` : nothing}</div>
        ${v.city ? nothing : html`<div class="chips" role="group" aria-label=${t('Large cities')}>${POPULAR.map((k) => html`<button type="button" class="chip" @click=${() => chooseCity(k)}>${cityName(k)}</button>`)}<button type="button" class="chip here" ?disabled=${finding} @click=${here}>${icon(finding ? 'spin' : 'here')}${t('I am in the home now')}</button></div>`}
        ${list.length && !v.district ? html`<div class="chips" role="group" aria-label=${t('Districts')}>${districtOptions(v.city).map((o) => html`<button type="button" class="chip" @click=${() => chooseDistrict(o.id)}>${o.text}</button>`)}</div>` : nothing}
        ${f('near', t('Street, neighbourhood or landmark'), { maxlength: 80, placeholder: t('Near the Chorsu bazaar'), hint: t('If you like. Do not write the number of the flat.') })}
        ${v.city ? html`<div class="point-box"><div class="cap"><b>${v.at ? t('The point is on the map') : t('Show the home on the map')}</b><p class="muted">${v.at ? t('Drag it if it is not in the right place. Everyone will see this point.') : t('Tap the map where the home is. Everyone will see this point: if you do not want to show the exact building, put it nearby.')}</p></div>
            <div class="point-map" ?hidden=${mapState === 'failed'}></div>
            ${mapState === 'failed' ? html`<p class="note">${icon('map')}<span>${t('The map did not load. You can send the home without a point: it will be shown in the middle of the district or city.')}</span></p>` : nothing}
            <div class="row"><button type="button" class="btn ghost small" ?disabled=${finding} @click=${here}>${icon(finding ? 'spin' : 'here')}${t('I am in the home now')}</button>${v.at ? html`<button type="button" class="btn ghost small" @click=${() => { pins?.place(null); change({ at: null }); }}>${icon('close')}${t('Remove the point')}</button>` : nothing}</div>
            ${doubt()}${error('at') ? html`<p class="err" role="alert">${error('at')}</p>` : nothing}</div>` : nothing}`)}

      ${part('home', partName('home'), html`
        <fieldset class="ask"><legend>${t('Flat or house')}</legend><div class="chips">${KINDS.map((k) => chip('kind', k, kindName(k), v.kind === k))}</div></fieldset>
        <fieldset class="ask"><legend>${t('How many rooms?')}</legend><div class="chips ${error('roomCount') ? 'bad' : ''}">${ROOM_COUNTS.map((n) => chip('roomCount', n, n, v.roomCount === n, 'radio', 'square num'))}</div>
          <small class=${error('roomCount') ? 'err' : ''}>${error('roomCount') || t('Living rooms and bedrooms together. The kitchen, bathroom and hall are not counted.')}</small></fieldset>
        <div class="trio"><div class="unit" data-unit=${t('m²')}>${f('area', t('Area'), { inputmode: 'numeric', maxlength: 4 })}</div>
          ${v.kind === 'house' ? nothing : stepper('floor', t('Floor'), -1)}${stepper('floors', v.kind === 'house' ? t('Floors in the house') : t('Floors in the building'), 1)}</div>`)}

      ${part('rooms', partName('rooms'), html`
        <ul class="room-cards">${v.rooms.map((r, i) => html`<li><div class="pic">${r.cover || v.cover ? html`<img src=${src(r.cover ?? v.cover)} alt="" />` : nothing}</div><div><b>${r.name}</b><span class="muted num">${metres(r.dims.w)} × ${metres(r.dims.l)} × ${metres(r.dims.h)} ${t('m')}</span></div>
            <div class="acts">${r.cover && v.rooms.length > 1 ? html`<label class="check"><input type="radio" name="" .checked=${v.cover === r.cover} @change=${() => change({ cover: r.cover, coverDepth: r.coverDepth })} />${t('Cover')}</label>` : nothing}<button type="button" class="btn ghost small square" aria-label=${t('Remove {name}', { name: r.name })} @click=${() => drop(i)}>${icon('trash')}</button></div></li>`)}
          ${v.rooms.length < LIMITS.rooms ? html`<li class="add"><button type="button" ?disabled=${!!busy} @click=${addRoom}>${icon(busy ? 'spin' : 'cube')}<b>${busy || (v.rooms.length ? t('Add another room') : t('Build the first room'))}</b><span>${canScan() ? t('Scan it with this phone, or use photos') : t('Four photos or one 360° photo')}</span></button></li>` : nothing}</ul>
        ${unsaved ? html`<p class="note bad" role="alert">${icon('cube')}<span>${t('“{name}” is built but not saved yet.', { name: unsaved.name })} <button type="button" class="text" @click=${() => keepRoom(unsaved)}>${t('Try again')}</button></span></p>` : nothing}
        ${error('rooms') ? html`<p class="err" role="alert">${error('rooms')}</p>` : v.rooms.length ? html`<p class="muted small">${t('One room is enough. The more rooms people can walk through, the fewer needless visits.')}</p>` : nothing}`)}

      ${part('rent', partName('rent'), html`
        <div class="money"><div class="unit" data-unit=${t('$ a month')}>${f('price', t('Rent'), { inputmode: 'numeric', maxlength: 6, hint: perMetre ? t('{n} for a square metre', { n: `$${+perMetre.toFixed(1)}` }) : t('In US dollars') })}</div></div>
        <fieldset class="ask"><legend>${t('Comforts')}</legend><div class="chips">${chip('furnished', '1', t('Furnished'), v.furnished, 'checkbox')}${AMENITIES.map((k) => chip('amenities', k, amenityName(k), v.amenities.includes(k), 'checkbox'))}${chip('pets', '1', t('Pets allowed'), v.pets, 'checkbox')}</div></fieldset>`)}

      ${part('words', partName('words'), html`
        <div class="with-idea">${f('title', t('Title'), { maxlength: 80, placeholder: t('Bright two-room flat near the park'), hint: v.title ? t('{n} of 80 characters', { n: v.title.length }) : '' })}
          ${idea().length >= 8 && v.title !== idea() && (v.roomCount || v.city) ? html`<button type="button" class="idea" @click=${() => { touched.add('title'); change({ title: idea() }); }}>${icon('idea')}<span>${t('Use')}: <b>${idea()}</b></span></button>` : nothing}</div>
        ${f('about', t('Description'), { rows: 6, maxlength: 2000, hint: length && length < 30 ? t('{n} more characters', { n: 30 - length }) : t('What is nearby, what stays in the home, when it is free.') })}
        <div class="pair">${f('phone', t('Phone number'), { type: 'tel', inputmode: 'tel', autocomplete: 'tel', placeholder: '+998 90 123 45 67', hint: v.phone.trim() && digitsLeft(v.phone) ? t('{n} more digits', { n: digitsLeft(v.phone) }) : t('Shown only to people who signed in.') })}</div>`)}
      </div>

      <aside class="side"><div class="stick">
        <div class="card look" aria-label=${t('How it will look')}><div class="pic">${cover ? html`<img src=${src(cover)} alt="" />` : html`<span>${icon('cube')}${t('The picture comes from the first 3D room')}</span>`}</div>
          <div class="body"><p class="price num"><b>${v.price ? money(v.price) : '$ …'}</b> ${t('a month')}</p><h3 class=${v.title ? '' : 'pale'}>${v.title || t('Title of the home')}</h3>
            <p class="meta ${v.city ? '' : 'pale'}">${place(v) || t('City and district')}</p><p class="meta num">${[v.roomCount && roomsText(v.roomCount), v.area && `${v.area} ${t('m²')}`, +v.floors && (v.kind === 'house' || +v.floor) ? floorText(v) : ''].filter(Boolean).join(', ')}</p></div></div>
        <ol class="steps">${ready.map(([k, y]) => html`<li data-done=${y}><button type="button" @click=${() => jump(k)}><i>${y ? icon('check') : nothing}</i>${partName(k)}</button></li>`)}</ol>
        ${sending(old ? t('Save and send for review') : t('Send for review'))}${old ? nothing : html`<p class="muted small">${saved || restored ? t('The draft is saved on this device.') : t('You can leave and come back: the draft stays.')}</p>`}</div></aside></div>
      <div class="bar"><button type="button" class="gauge" @click=${() => (next ? jump(next) : undefined)}><i style="--p:${good / ready.length}"></i><span><b class="num">${t('Ready')}: ${good}/${ready.length}</b><small>${next ? t('Next: {name}', { name: partName(next) }) : t('Everything is filled in')}</small></span></button>${sending(t('Send'))}</div></form>`, root);
  }
  draw(); show();
  return () => { pins?.close(); };
}
