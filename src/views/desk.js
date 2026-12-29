import '../styles/desk.css';
import { html, render, nothing, t, src, status, money, place, kindName, amenityName, roomsText, floorText, metres, date, toast, field, fileUrl } from '../ui.js';
import { api } from '../data/api.js';
import { mountStage } from '../walk/stage.js';

export async function mount(root, { session }) {
  if (!session.user) { location.replace('#/sign-in?next=/desk'); return; }
  document.title = `${t('Review desk')} · 3drieltor`;
  let all = await api.desk(), tab = 'pending', id = null, stage = null, reason = '', error = '', asking = false, busy = false;
  const list = () => all.filter((h) => (tab === 'pending' ? h.status === 'pending' : h.status !== 'pending'));
  const pick = (h) => { id = h?.id ?? null; reason = ''; error = ''; asking = false; stage?.destroy(); stage = null; draw(); if (h) stage = mountStage(root.querySelector('.host'), { rooms: h.rooms, poster: h.cover, wide: false }); };
  const decide = async (approve) => {
    if (busy) return; busy = true; draw();
    try {
      await api.review(id, { approve, reason, seen: all.find((h) => h.id === id).updatedAt }); toast(approve ? t('Approved. The home is on the site.') : t('Sent back to the owner.'));
      all = await api.desk(); busy = false; pick(list()[0]);
    } catch (e) { busy = false; error = e.fields?.reason ?? ''; if (!error) toast(t(e.message), 'bad');
      if (e.status === 409 || e.status === 404) { all = await api.desk(); pick(all.find((h) => h.id === id) ?? list()[0]); return; }
      draw(); root.querySelector('[name=reason]')?.focus(); }
  };
  const photos = async (e, p) => { e.preventDefault(); open(await fileUrl(p), '_blank', 'noopener'); };
  function draw() {
    const l = list(), h = all.find((x) => x.id === id);
    render(html`<div class="page desk"><div class="page-head"><h1>${t('Review desk')}</h1><p>${t('Walk through each room and compare it with the photos. Only approved homes appear on the site.')}</p></div>
      <div class="cols"><div class="queue"><div class="seg-tabs" role="tablist">${[['pending', t('Waiting')], ['rest', t('Decided')]].map(([k, n]) => html`<button role="tab" aria-selected=${tab === k} @click=${() => { tab = k; pick(list()[0]); }}>${n} <span class="num">${all.filter((x) => (k === 'pending') === (x.status === 'pending')).length}</span></button>`)}</div>
          <ul>${l.map((x) => html`<li><button aria-current=${x.id === id} @click=${() => pick(x)}><img src=${src(x.cover)} alt="" /><span><b>${x.title}</b><small>${tab === 'pending' ? `${x.ownerName}, ${date(x.updatedAt)}` : status(x.status)}</small></span></button></li>`)}</ul>
          ${l.length ? nothing : html`<p class="muted">${t('Nothing is waiting for you.')}</p>`}</div>
        ${h ? html`<div class="case"><div class="host"></div>
          <div class="facts"><h2>${h.title}</h2><p class="muted num">${place(h)}${h.near && h.district ? `, ${h.near}` : ''}. ${money(h.price)} ${t('a month')}. ${kindName(h.kind)}, ${roomsText(h.roomCount)}, ${h.area} ${t('m²')}, ${floorText(h)}. ${h.furnished ? t('Furnished') : t('Unfurnished')}${h.pets ? `, ${t('Pets allowed')}` : ''}${h.amenities.length ? `. ${t('What the home has')}: ${h.amenities.map(amenityName).join(', ')}` : ''}. ${t('Owner')}: ${h.ownerName}, ${h.phone}</p>
            <p><a href="#/map?home=${h.id}">${h.at ? t('See the point on the map') : t('The owner did not put a point on the map')}</a></p>
            ${h.about.split('\n\n').map((p) => html`<p>${p}</p>`)}
            <ul class="checks-list num">${h.rooms.map((r) => html`<li><b>${r.name}</b> ${metres(r.dims.w)} × ${metres(r.dims.l)} × ${metres(r.dims.h)} ${t('m')}, ${t('{n}% seen in photos', { n: Math.round(r.coverage * 100) })}${r.photos.length ? html`<span class="orig">${r.photos.map((p, i) => html`<a href="#/desk" @click=${(e) => photos(e, p)} aria-label=${t('Original photo {n}', { n: i + 1 })}><img src=${src(p)} alt="" loading="lazy" /></a>`)}</span>` : nothing}</li>`)}</ul></div>
          <div class="verdict">${asking ? html`${field({ label: t('What should the owner change?'), name: 'reason', value: reason, error, rows: 3, maxlength: 500 })}<div class="row"><button class="btn danger" ?disabled=${busy} @click=${() => decide(false)}>${t('Send back')}</button><button class="btn ghost" @click=${() => { asking = false; draw(); }}>${t('Cancel')}</button></div>`
            : html`<div class="row">${h.status === 'approved' ? nothing : html`<button class="btn" ?disabled=${busy} @click=${() => decide(true)}>${t('Approve')}</button>`}<button class="btn ghost" @click=${() => { asking = true; draw(); root.querySelector('[name=reason]').focus(); }}>${h.status === 'approved' ? t('Take off and send back') : t('Send back with a reason')}</button></div>`}</div></div>` : nothing}</div></div>`, root);
  }
  root.addEventListener('input', (e) => { if (e.target.name === 'reason') reason = e.target.value; });
  pick(list()[0]);
  return () => stage?.destroy();
}
