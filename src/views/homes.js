import '../styles/cards.css';
import '../styles/homes.css';
import { html, render, t } from '../ui.js';
import { api } from '../data/api.js';
import { CITIES } from '../shared/rules.js';
import { homeCard } from './card.js';
import { depthCards } from '../fx/depthcard.js';
import { reveal } from '../fx/reveal.js';

export async function mount(root, { query }) {
  document.title = `${t('Homes for rent')} · 3drieltor`;
  const all = await api.homes();
  const f = { city: query.get('city') ?? '', max: query.get('max') ?? '', beds: query.get('beds') ?? '', furnished: query.has('furnished'), pets: query.has('pets'), sort: query.get('sort') ?? 'new' };
  let stop = () => {};
  const pick = () => all.filter((h) => (!f.city || h.city === f.city) && (!f.max || h.price <= +f.max) && (f.beds === '' || (f.beds === '3' ? h.bedrooms >= 3 : h.bedrooms === +f.beds)) && (!f.furnished || h.furnished) && (!f.pets || h.pets))
    .sort({ new: (a, b) => b.approvedAt - a.approvedAt, cheap: (a, b) => a.price - b.price, large: (a, b) => b.area - a.area }[f.sort] ?? (() => 0));
  const change = (e) => {
    const { name, type, checked, value } = e.target; f[name] = type === 'checkbox' ? checked : value;
    const q = new URLSearchParams(Object.entries(f).filter(([k, v]) => v && !(k === 'sort' && v === 'new')).map(([k, v]) => [k, v === true ? '1' : v]));
    history.replaceState(null, '', `#/homes${q.size ? `?${q}` : ''}`); draw();
  };
  const clear = () => { Object.assign(f, { city: '', max: '', beds: '', furnished: false, pets: false }); history.replaceState(null, '', '#/homes'); draw(); };
  const option = (v, text, cur) => html`<option value=${v} .selected=${v === cur}>${text}</option>`;
  function draw() {
    const list = pick();
    render(html`<div class="page homes">
      <div class="page-head"><h1>${t('Homes for rent')}</h1><p>${t('Every home here was checked by an administrator and has at least one room you can walk through.')}</p></div>
      <form class="filters" @change=${change} @submit=${(e) => e.preventDefault()} aria-label=${t('Filter homes')}>
        <label class="field"><span>${t('City')}</span><select name="city">${option('', t('Any city'), f.city)}${CITIES.map((c) => option(c, t(c), f.city))}</select></label>
        <label class="field"><span>${t('Rent up to')}</span><select name="max">${option('', t('Any price'), f.max)}${[300, 400, 500, 700, 1000, 1500].map((v) => option(`${v}`, `$${v}`, f.max))}</select></label>
        <label class="field"><span>${t('Bedrooms')}</span><select name="beds">${option('', t('Any number'), f.beds)}${option('0', t('Studio'), f.beds)}${option('1', '1', f.beds)}${option('2', '2', f.beds)}${option('3', '3+', f.beds)}</select></label>
        <label class="field"><span>${t('Order')}</span><select name="sort">${option('new', t('Newest first'), f.sort)}${option('cheap', t('Cheapest first'), f.sort)}${option('large', t('Largest first'), f.sort)}</select></label>
        <div class="checks"><label class="check"><input type="checkbox" name="furnished" .checked=${f.furnished} />${t('Furnished')}</label><label class="check"><input type="checkbox" name="pets" .checked=${f.pets} />${t('Pets allowed')}</label></div>
      </form>
      <p class="count num" role="status">${t(list.length === 1 ? '{n} home' : '{n} homes', { n: list.length })}</p>
      <h2 class="sr">${t('All homes')}</h2>
      ${list.length ? html`<div class="cards">${list.map((h, i) => homeCard(h, i))}</div>` : !all.length ? html`<div class="blank short"><h2>${t('No homes yet')}</h2><p>${t('No homes have been approved yet. Yours can be the first.')}</p><a class="btn" href="#/propose">${t('Propose a home')}</a></div>` : html`<div class="blank short"><h2>${t('No homes match these filters')}</h2><p>${t('Loosen a filter, or look at everything that is on the site.')}</p><button class="btn" @click=${clear}>${t('Show all homes')}</button></div>`}
      </div>`, root);
    stop(); stop = reveal(root);
  }
  draw();
  const off = depthCards(root);
  return () => { off(); stop(); };
}
