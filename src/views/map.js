import { html, nothing, render, t, icon, src, money, place, roomsText } from '../ui.js';
import { api } from '../data/api.js';
import { filterBar, readFilters, writeFilters, fits, order, closePanels } from '../filters.js';
import { cityOf, pointOf } from '../shared/places.js';
import { boxOf } from '../shared/borders.js';
import '../styles/map.css';

export async function mount(root, { query }) {
  document.title = `${t('Homes on the map')} · 3drieltor`;
  const all = await api.homes(), f = readFilters(query), wanted = query.get('home');
  // An owner or an administrator may come here from a home that is not published yet.
  if (wanted && !all.some((h) => h.id === wanted)) { const h = await api.home(wanted).catch(() => null); if (h) all.push(h); }
  let view = null, seen = null, picked = [], failed = false;
  const list = () => all.filter(fits(f)).sort(order(f)), byId = (id) => all.find((h) => h.id === id);

  const set = (change) => {
    Object.assign(f, change); history.replaceState(null, '', `#/map${writeFilters(f)}`); picked = picked.filter((id) => fits(f)(byId(id)));
    draw(); view?.pick(picked.length === 1 ? picked[0] : null); view?.show(list());
    if ('city' in change || 'in' in change) frame();
  };
  // Where to look: the chosen districts, the chosen city, or all the homes there are.
  function frame() {
    if (!view) return;
    view.districts(f.in, f.city === 'Tashkent');
    const c = cityOf(f.city), box = f.in.length ? boxOf(f.in) : null;
    if (box) view.fit(box); else if (c) view.fit(f.city === 'Tashkent' ? boxOf(['Yangihayot', 'Olmazor', 'Bektemir', 'Uchtepa', 'Yunusabad', 'Mirzo Ulugbek']) : [c.lon - 0.07, c.lat - 0.05, c.lon + 0.07, c.lat + 0.05]); else view.fit(around(list()));
  }
  const around = (homes) => { const p = homes.map(pointOf).filter(Boolean); return p.length ? [Math.min(...p.map((x) => x.lon)), Math.min(...p.map((x) => x.lat)), Math.max(...p.map((x) => x.lon)), Math.max(...p.map((x) => x.lat))] : [55.9, 37.1, 73.3, 45.7]; };
  const pick = (ids, go) => { picked = ids; draw(); view?.pick(ids.length === 1 ? ids[0] : null); if (go) view?.goto(byId(ids[0]), 14); if (ids.length) root.querySelector(`.near [data-id="${ids[0]}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); };

  const row = (h, act) => html`<li class="row-home ${picked.includes(h.id) ? 'on' : ''}" data-id=${h.id} @pointerenter=${() => view?.hot(h.id)} @pointerleave=${() => view?.hot(null)} @focusin=${() => view?.hot(h.id)} @focusout=${() => view?.hot(null)}>
    <div class="pic"><img src=${src(h.cover)} alt="" loading="lazy" /></div><div><b class="num">${money(h.price)}</b><a href="#/home/${h.id}">${h.title}</a><small class="num">${place(h)}</small><small class="num">${roomsText(h.roomCount)}, ${h.area} ${t('m²')}</small></div>${act}</li>`;

  function draw() {
    const homes = list(), here = seen ? homes.filter((h) => seen.has(h.id)) : homes, chosen = picked.map(byId);
    render(html`<div class="map-page"><h1 class="sr">${t('Homes on the map')}</h1>
      ${filterBar({ all, f, set, page: 'map', n: homes.length })}
      <div class="split">
        <section class="near" aria-label=${t('Homes in this part of the map')}>
          ${here.length ? html`<p class="muted num">${here.length === homes.length ? t('All of them are on the map now') : t('{a} of {b} are in this part of the map', { a: here.length, b: homes.length })}</p><ul>${here.map((h) => row(h, html`<button type="button" aria-label=${t('Show “{name}” on the map', { name: h.title })} @click=${() => pick([h.id], true)}>${icon('start')}</button>`))}</ul>`
    : homes.length ? html`<h2>${t('No homes in this part')}</h2><p class="muted">${t('Move the map, or look at all of them at once.')}</p><button class="btn small" @click=${() => view?.fit(around(homes))}>${t('Show all homes')}</button>`
      : html`<h2>${t('No homes match these filters')}</h2><p class="muted">${t('Loosen a filter, or look at everything that is on the site.')}</p><button class="btn small" @click=${() => set(readFilters(new URLSearchParams()))}>${t('Show all homes')}</button>`}</section>
        <div class="map-box"><div class="map"></div>
          ${failed ? html`<div class="no-map"><p>${t('The map did not load. The list of homes still works.')}</p><a class="btn small" href="#/homes${writeFilters(f)}">${t('Open the list')}</a></div>` : nothing}
          ${chosen.length ? html`<div class="picked" role="region" aria-label=${t('Chosen home')}><button type="button" class="shut" aria-label=${t('Close')} @click=${() => pick([])}>${icon('close')}</button>
            ${chosen.length > 1 ? html`<p class="hint num">${t('{n} homes on one spot', { n: chosen.length })}</p>` : nothing}<ul>${chosen.map((h) => row(h, html`<button type="button" aria-label=${t('Look at the house in 3D')} title=${t('Look at the house in 3D')} @click=${() => view?.dive(h)}>${icon('cube')}</button>`))}</ul>
            ${chosen.some((h) => !pointOf(h).exact) ? html`<p class="hint">${t('The place is approximate: the owner did not put a point on the map.')}</p>` : nothing}</div>` : nothing}</div>
      </div></div>`, root);
  }
  draw();
  const quiet = closePanels(root); let gone = false;
  (async () => {
    try {
      const { homeMap } = await import('../map/map.js'); if (gone) return;
      const first = wanted && byId(wanted) ? null : around(list());
      view = homeMap(root.querySelector('.map'), { bounds: first ?? undefined, onPick: (ids) => pick(ids), onView: (ids) => { seen = new Set(ids); draw(); } });
      view.lost.then(() => { if (!gone) { failed = true; draw(); } });
      view.show(list()); if (f.city) frame();
      if (!first) { pick([wanted]); view.ready.then(() => view.dive(byId(wanted))); }
      root.querySelector('.map').dataset.ready = '1';
    } catch (e) { console.error(e); failed = true; draw(); }
  })();
  return () => { gone = true; quiet(); view?.close(); };
}
