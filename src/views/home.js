import '../styles/home.css';
import { html, render, t, icon, nothing, money, cityName, districtName, kindName, amenityName, metres, status, toast, date } from '../ui.js';
import { api } from '../data/api.js';
import { mountStage } from '../walk/stage.js';

export async function mount(root, { args: [id], session, query }) {
  const h = await api.home(id);
  document.title = `${h.title} · 3drieltor`;
  let contact = null, asking = false;
  const ask = async () => {
    if (!session.user) { location.hash = `#/sign-in?next=/home/${id}`; return; }
    asking = true; draw();
    try { contact = await api.contact(id); } catch (e) { toast(t(e.message), 'bad'); }
    asking = false; draw(); root.querySelector('.owner a')?.focus();
  };
  const share = async () => {
    try { if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: h.title, url: location.href }); else { await navigator.clipboard.writeText(location.href); toast(t('Link copied.')); } } catch (e) { if (e.name !== 'AbortError') toast(t('The link could not be copied.'), 'bad'); }
  };
  const facts = [[t('City'), cityName(h.city)], [t('District'), districtName(h.city, h.district)], [t('Address'), h.near], [t('Type'), kindName(h.kind)], [t('Rooms'), h.roomCount], [t('Area'), `${h.area} ${t('m²')}`], h.kind === 'house' ? [t('Floors in the house'), h.floors] : [t('Floor'), t('{a} of {b}', { a: h.floor, b: h.floors })], [t('Furniture'), h.furnished ? t('Furnished') : t('Unfurnished')], [t('Pets'), h.pets ? t('Allowed') : t('Not allowed')]].filter(([, v]) => v);
  root.innerHTML = '<div class="walk-host"></div><div class="info"></div>';
  const info = root.querySelector('.info');
  function draw() {
    render(html`<article class="about">
      <div class="main">
        ${h.status && h.status !== 'approved' ? html`<p class="note">${icon('eye')}<span>${status(h.status)}<br />${t('Only you and administrators can see this page.')}</span></p>` : nothing}
        <h1>${h.title}</h1>
        ${h.about.split('\n\n').map((p) => html`<p class="lead">${p}</p>`)}
        ${h.amenities.length ? html`<ul class="has" aria-label=${t('What the home has')}>${h.amenities.map((k) => html`<li>${icon('check')}${amenityName(k)}</li>`)}</ul>` : nothing}
        <h2>${t('Rooms you can walk through')}</h2>
        <ul class="room-list">${h.rooms.map((r, i) => html`<li><button @click=${() => { stage.open(i); root.querySelector('.walk-host').scrollIntoView({ block: 'start', behavior: 'smooth' }); }}><b>${r.name}</b><span class="num">${metres(r.dims.w)} × ${metres(r.dims.l)} ${t('m')}, ${t('ceiling {h} m', { h: metres(r.dims.h) })}</span><span class="cover num"><i style="--v:${r.coverage}"></i>${t('{n}% seen in photos', { n: Math.round(r.coverage * 100) })}</span></button></li>`)}</ul>
        <p class="muted small">${t('Parts that no photo shows, such as the floor under a bed, are filled in with similar colours. Check them when you visit.')}</p>
      </div>
      <aside class="panel side">
        <p class="price num"><b>${money(h.price)}</b> ${t('a month')}</p>
        <dl>${facts.map(([k, v]) => html`<div><dt>${k}</dt><dd class="num">${v}</dd></div>`)}</dl>
        <div class="owner" aria-live="polite">${contact ? html`<p>${t('Call {name}', { name: contact.name })}</p><a class="btn" href="tel:${contact.phone.replace(/[^\d+]/g, '')}">${icon('phone')}<span class="num">${contact.phone}</span></a>`
        : html`<button class="btn" ?disabled=${asking} @click=${ask}>${icon('phone')}${t('Show the phone number')}</button>${session.user ? nothing : html`<p class="muted small">${t('You need to sign in first.')}</p>`}`}</div>
        <a class="btn ghost" href="#/map?home=${h.id}">${icon('map')}${t('See it on the map')}</a>
        <button class="btn ghost" @click=${share}>${t('Copy the link')}</button>
        ${h.approvedAt ? html`<p class="muted small">${t('Checked and published on {date}', { date: date(h.approvedAt) })}</p>` : nothing}
        ${h.sample ? html`<p class="muted small">${t('This is a sample listing. The home is not for rent.')}</p>` : nothing}
      </aside></article>`, info);
  }
  const start = Math.min(h.rooms.length - 1, Math.max(0, (+query.get('room') || 1) - 1));
  const stage = mountStage(root.querySelector('.walk-host'), { rooms: h.rooms, poster: start ? null : h.cover });
  if (start) stage.open(start);
  draw();
  return () => stage.destroy();
}
