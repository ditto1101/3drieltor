import { html, t, src, money, bedrooms, planSketch, roomsArea, metres, nothing } from '../ui.js';

export const homeCard = (h, i = 0) => html`
  <a class="card fade-up" style="--n:${i % 6}" href="#/home/${h.id}">
    <div class="pic" data-depth data-cover=${h.cover} data-depth-src=${h.coverDepth ?? ''}><img src=${src(h.cover)} alt="" loading="lazy" decoding="async" /></div>
    <div class="body"><p class="price num"><b>${money(h.price)}</b> ${t('a month')}</p><h3>${h.title}</h3>
      <p class="meta">${h.district}, ${t(h.city)}</p><p class="meta num">${bedrooms(h.bedrooms)}, ${h.area} ${t('m²')}, ${t('floor {a} of {b}', { a: h.floor, b: h.floors })}</p>
      <div class="rooms">${planSketch(h.rooms)}<span class="num">${h.rooms.length > 1 ? t('{n} rooms in 3D', { n: h.rooms.length }) : t('3D room')}, ${metres(roomsArea(h))} ${t('m²')}</span></div>
      ${h.sample ? html`<span class="sample">${t('Sample')}</span>` : nothing}</div>
  </a>`;
