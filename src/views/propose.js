import '../styles/propose.css';
import { html, render, nothing, t, icon, field, go, metres, src, toast, confirmBox } from '../ui.js';
import { api, DEMO } from '../data/api.js';
import { CITIES, LIMITS, checkHome } from '../shared/rules.js';
import { canScan } from '../scan/can.js';

const KEY = '3drieltor-draft';
const load = (who) => { try { const d = JSON.parse(localStorage.getItem(KEY)); return d?.who === who ? d : null; } catch { return null; } };
const store = (d) => { try { d ? localStorage.setItem(KEY, JSON.stringify(d)) : localStorage.removeItem(KEY); } catch { /* private mode: the draft lasts until the page closes */ } };

export async function mount(root, { args: [id], session }) {
  if (!session.user) { location.replace(`#/sign-in?next=/propose${id ? `/${id}` : ''}`); return; }
  document.title = `${id ? t('Edit the home') : t('Propose a home')} · 3drieltor`;
  const who = session.user.id, old = id ? (await api.mine()).find((h) => h.id === id) ?? (await api.home(id)) : null;
  let v = old ? { ...old } : load(who)?.v ?? { title: '', city: '', district: '', price: '', bedrooms: '', area: '', floor: '', floors: '', about: '', phone: '', furnished: false, pets: false, rooms: [], cover: null, coverDepth: null };
  let errors = {}, busy = '', restored = !old && !!load(who);
  const save = () => { if (!old) store({ who, v }); };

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
      v = { ...v, rooms: [...v.rooms, { name: r.name, model, dims: r.dims, coverage: r.coverage, method: r.method, photos, start: r.start, cover, coverDepth }] };
      if (!v.cover) Object.assign(v, { cover, coverDepth });
      delete errors.rooms; save();
    } catch (e) { unsaved = r; toast(t(e.fields?.rooms ?? e.message), 'bad'); }
    busy = ''; draw(); root.querySelector('.room-cards li:nth-last-child(2) button')?.focus();
  }
  const drop = async (i) => {
    if (!(await confirmBox({ title: t('Remove this room?'), text: t('You would have to build “{name}” again.', { name: v.rooms[i].name }), yes: t('Remove') }))) return;
    const [gone] = v.rooms.splice(i, 1);
    if (gone.cover === v.cover || !v.rooms.length) { const next = v.rooms.find((r) => r.cover); Object.assign(v, { cover: next?.cover ?? null, coverDepth: next?.coverDepth ?? null }); }
    save(); draw();
  };
  const input = (e) => { const { name, type, checked, value } = e.target; if (!name) return; v[name] = type === 'checkbox' ? checked : value; if (errors[name]) { delete errors[name]; draw(); } save(); };
  const send = async (e) => {
    e.preventDefault(); if (busy) return;
    try { checkHome(v); errors = {}; } catch (err) { errors = err.fields ?? {}; draw(); firstError(); return; }
    busy = t('Sending'); draw();
    try { await (old ? api.edit(id, v) : api.propose(v)); store(null); toast(t('Sent. An administrator will look at it next.')); go('/mine'); } catch (err) { errors = err.fields ?? {}; busy = ''; draw(); if (err.fields) firstError(); else toast(t(err.message), 'bad'); }
  };
  const firstError = () => { const el = root.querySelector('[aria-invalid=true], .err:not(:empty)'); el?.scrollIntoView({ block: 'center' }); el?.focus?.({ preventScroll: true }); };
  const clear = async () => { if (await confirmBox({ title: t('Start over?'), text: t('The rooms and details you entered will be cleared.'), yes: t('Clear') })) { store(null); restored = false; v = { title: '', city: '', district: '', price: '', bedrooms: '', area: '', floor: '', floors: '', about: '', phone: '', furnished: false, pets: false, rooms: [], cover: null, coverDepth: null }; errors = {}; draw(); } };
  const f = (name, label, rest = {}) => field({ name, label, value: v[name], error: errors[name], ...rest });

  function draw() {
    render(html`<form class="page narrow propose" @submit=${send} @input=${input} novalidate>
      <div class="page-head"><h1>${old ? t('Edit the home') : t('Propose a home')}</h1><p>${old ? t('After you save, the home goes back to an administrator. Until it is approved again it is off the site.') : t('Build at least one room in 3D and describe the home. An administrator checks it before it appears on the site.')}</p></div>
      ${old?.reason ? html`<p class="note bad">${icon('edit')}<span><b>${t('The administrator asked for changes:')}</b><br />${old.reason}</span></p>` : nothing}
      ${restored ? html`<p class="note">${icon('check')}<span>${t('Your unfinished draft is back.')} <button type="button" class="text" @click=${clear}>${t('Start over')}</button></span></p>` : nothing}
      ${DEMO ? html`<p class="note">${icon('eye')}<span>${t('This is a demo: the home will be visible only in this browser.')}</span></p>` : nothing}
      <section><h2>${t('Rooms in 3D')}</h2>
        <ul class="room-cards">${v.rooms.map((r, i) => html`<li><div class="pic">${r.cover || v.cover ? html`<img src=${src(r.cover ?? v.cover)} alt="" />` : nothing}</div><div><b>${r.name}</b><span class="muted num">${metres(r.dims.w)} × ${metres(r.dims.l)} × ${metres(r.dims.h)} ${t('m')}</span></div>
            <div class="acts">${r.cover && v.rooms.length > 1 ? html`<label class="check"><input type="radio" name="cover-of" .checked=${v.cover === r.cover} @change=${() => { v.cover = r.cover; v.coverDepth = r.coverDepth; save(); draw(); }} />${t('Cover')}</label>` : nothing}<button type="button" class="btn ghost small square" aria-label=${t('Remove {name}', { name: r.name })} @click=${() => drop(i)}>${icon('trash')}</button></div></li>`)}
          ${v.rooms.length < LIMITS.rooms ? html`<li class="add"><button type="button" ?disabled=${!!busy} @click=${addRoom}>${icon(busy ? 'spin' : 'cube')}<b>${busy || (v.rooms.length ? t('Add another room') : t('Build the first room'))}</b><span>${canScan() ? t('Scan it with this phone, or use photos') : t('Four photos or one 360° photo')}</span></button></li>` : nothing}</ul>
        ${unsaved ? html`<p class="note bad" role="alert">${icon('cube')}<span>${t('“{name}” is built but not saved yet.', { name: unsaved.name })} <button type="button" class="text" @click=${() => keepRoom(unsaved)}>${t('Try again')}</button></span></p>` : nothing}
        ${errors.rooms ? html`<p class="err" role="alert">${t(errors.rooms)}</p>` : nothing}</section>
      <section><h2>${t('About the home')}</h2><div class="grid">
        <div class="full">${f('title', t('Title'), { maxlength: 80, placeholder: t('Bright two-room flat near the park') })}</div>
        <label class="field ${errors.city ? 'bad' : ''}"><span>${t('City')}</span><select name="city" aria-invalid=${!!errors.city}><option value="" ?selected=${!v.city}>${t('Choose')}</option>${CITIES.map((c) => html`<option value=${c} ?selected=${c === v.city}>${t(c)}</option>`)}</select><small class="err">${errors.city ? t(errors.city) : ''}</small></label>
        <div class="span2">${f('district', t('District or neighbourhood'), { maxlength: 60 })}</div>
        ${f('price', t('Rent a month, US dollars'), { inputmode: 'numeric' })}${f('area', t('Area, m²'), { inputmode: 'numeric' })}${f('bedrooms', t('Bedrooms'), { inputmode: 'numeric', hint: t('0 for a studio') })}
        ${f('floor', t('Floor'), { inputmode: 'numeric' })}${f('floors', t('Floors in the building'), { inputmode: 'numeric' })}
        <div class="checks"><label class="check"><input type="checkbox" name="furnished" .checked=${v.furnished} />${t('Furnished')}</label><label class="check"><input type="checkbox" name="pets" .checked=${v.pets} />${t('Pets allowed')}</label></div>
        <div class="full">${f('about', t('Description'), { rows: 6, maxlength: 2000, hint: t('What is nearby, what stays in the home, when it is free.') })}</div>
        <div class="span2">${f('phone', t('Phone number'), { type: 'tel', autocomplete: 'tel', placeholder: '+998 90 123 45 67', hint: t('Shown only to people who signed in.') })}</div></div></section>
      <div class="send"><button class="btn" ?disabled=${!!busy}>${busy ? icon('spin') : icon('check')}${old ? t('Save and send for review') : t('Send for review')}</button></div></form>`, root);
  }
  draw();
}
