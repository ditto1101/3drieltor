import '../styles/cards.css';
import '../styles/homes.css';
import { html, render, t } from '../ui.js';
import { api } from '../data/api.js';
import { filterBar, readFilters, writeFilters, fits, order, closePanels } from '../filters.js';
import { homeCard } from './card.js';
import { depthCards } from '../fx/depthcard.js';
import { reveal } from '../fx/reveal.js';

export async function mount(root, { query }) {
  document.title = `${t('Homes for rent')} · 3drieltor`;
  const all = await api.homes(), f = readFilters(query);
  let stop = () => {};
  const set = (change) => { Object.assign(f, change); history.replaceState(null, '', `#/homes${writeFilters(f)}`); draw(); };
  const everything = () => set(readFilters(new URLSearchParams()));
  function draw() {
    const list = all.filter(fits(f)).sort(order(f));
    render(html`<div class="page homes">
      <div class="page-head"><h1>${t('Homes for rent')}</h1><p>${t('Every home here was checked by an administrator and has at least one room you can walk through.')}</p></div>
      ${filterBar({ all, f, set, page: 'homes', n: list.length })}
      <h2 class="sr">${t('All homes')}</h2>
      ${list.length ? html`<div class="cards">${list.map((h, i) => homeCard(h, i))}</div>` : !all.length ? html`<div class="blank short"><h2>${t('No homes yet')}</h2><p>${t('No homes have been approved yet. Yours can be the first.')}</p><a class="btn" href="#/propose">${t('Propose a home')}</a></div>` : html`<div class="blank short"><h2>${t('No homes match these filters')}</h2><p>${t('Loosen a filter, or look at everything that is on the site.')}</p><button class="btn" @click=${everything}>${t('Show all homes')}</button></div>`}
      </div>`, root);
    stop(); stop = reveal(root);
  }
  draw();
  const off = depthCards(root), quiet = closePanels(root);
  return () => { off(); quiet(); stop(); };
}
