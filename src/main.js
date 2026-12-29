import './styles/base.css';
import { html, render, nothing, t, icon, toast, calm } from './ui.js';
import { api, DEMO } from './data/api.js';
import { loadLanguage, setLanguage, LANGS, lang } from './i18n.js';

const main = document.getElementById('main'), top = document.getElementById('top');
export const session = { user: null };

const routes = [
  [/^\/?$/, () => import('./views/landing.js')],
  [/^\/homes$/, () => import('./views/homes.js')],
  [/^\/map$/, () => import('./views/map.js')],
  [/^\/home\/(\w+)$/, () => import('./views/home.js')],
  [/^\/sign-in$/, () => import('./views/account.js')],
  [/^\/propose(?:\/(\w+))?$/, () => import('./views/propose.js')],
  [/^\/mine$/, () => import('./views/mine.js')],
  [/^\/desk$/, () => import('./views/desk.js')],
];

let leave = null, turn = 0;
const path = () => location.hash.replace(/^#/, '').split('?')[0] || '/';
const query = () => new URLSearchParams(location.hash.split('?')[1] ?? '');

export async function setUser(user) { session.user = user; header(); }

function header() {
  const p = path(), u = session.user;
  const link = (to, text) => html`<a href="#${to}" aria-current=${p === to ? 'page' : nothing}>${text}</a>`;
  render(html`
    <a class="logo" href="#/" aria-label="3drieltor">
      <svg viewBox="0 0 34 30" aria-hidden="true"><path d="M2 27L17 18L32 27M17 18V2" /><circle cx="17" cy="26" r="2.600" /></svg><span>3drieltor</span></a>
    <nav id="nav" aria-label=${t('Main')}>
      ${link('/homes', t('Homes'))}${link('/map', t('On the map'))}${link('/propose', t('Propose a home'))}
      ${u ? link('/mine', t('My homes')) : nothing}${u?.role === 'admin' ? link('/desk', t('Review desk')) : nothing}
      <span class="sep"></span>
      <label class="lang"><span class="sr">${t('Language')}</span><select @change=${(e) => setLanguage(e.target.value)}>${Object.entries(LANGS).map(([k, v]) => html`<option value=${k} ?selected=${k === lang}>${v}</option>`)}</select></label>
      ${u ? html`<span class="who">${u.name}</span><button class="link" @click=${signOut}>${t('Sign out')}</button>` : html`<a class="btn small" href="#/sign-in">${t('Sign in')}</a>`}
    </nav>
    <button class="burger" aria-label=${t('Menu')} aria-expanded="false" aria-controls="nav" @click=${(e) => { const open = top.classList.toggle('open'); e.currentTarget.setAttribute('aria-expanded', open); }}>${icon('menu')}</button>`, top);
  foldMenu();
}
// The menu folds when its words no longer fit: that depends on the language and on who is signed in.
function foldMenu() {
  const nav = top.querySelector('#nav'); if (!nav) return; // not drawn yet
  top.classList.add('still'); top.classList.remove('folded'); // measured without the fade, or the menu would flash
  const room = top.clientWidth - 2 * parseFloat(getComputedStyle(top).paddingLeft);
  top.classList.toggle('folded', innerWidth <= 720 || top.querySelector('.logo').offsetWidth + 40 + nav.offsetWidth > room);
  void nav.offsetWidth; top.classList.remove('still');
}
addEventListener('resize', foldMenu); document.fonts?.ready.then(foldMenu);

async function signOut() {
  await api.signOut(); await setUser(null);
  toast(t('You are signed out.'));
  if (['/mine', '/desk', '/propose'].some((p) => path().startsWith(p))) location.hash = '#/'; else show();
}

async function show() {
  const mine = ++turn, p = path();
  top.classList.remove('open'); header();
  const [load, args] = routes.map(([re, load]) => { const m = re.exec(p); return m && [load, m.slice(1)]; }).find(Boolean) ?? [];
  let view;
  try { view = load ? await load() : { mount: missing }; } catch (e) { console.error(e); view = { mount: broken }; }
  if (mine !== turn) return;
  const swap = async () => {
    if (mine !== turn) return; // a newer page was asked for meanwhile
    leave?.(); leave = null;
    const root = document.createElement('div'); root.className = 'view';
    main.replaceChildren(root); scrollTo({ top: 0, behavior: 'instant' });
    document.body.dataset.view = p.split('/')[1] || 'landing';
    try { const off = await view.mount(root, { args, query: query(), session, refresh: show }); if (mine === turn) leave = off; else off?.(); } catch (e) { if (!(e.status >= 400 && e.status < 500)) console.error(e); broken(root, { error: e }); }
  };
  if (document.startViewTransition && !calm() && document.visibilityState === 'visible' && main.firstChild) {
    const v = document.startViewTransition(swap); v.ready.catch(() => {}); v.finished.catch(() => {}); // cut short by the next page
    await v.updateCallbackDone.catch((e) => console.error(e));
  } else await swap();
  if (mine === turn && main.dataset.ready) main.focus({ preventScroll: true });
  main.dataset.ready = '1';
}

function missing(root) { document.title = `${t('Page not found')} · 3drieltor`; render(html`<section class="blank"><h1>${t('This door leads nowhere')}</h1><p>${t('The address is wrong or the page has moved.')}</p><a class="btn" href="#/homes">${t('See homes')}</a></section>`, root); }
function broken(root, { error } = {}) {
  const known = error?.status >= 400 && error?.status < 500;
  render(html`<section class="blank"><h1>${known ? t(error.message) : t('This page did not load')}</h1><p>${known ? t('It may have been taken off the site.') : t('Check the internet connection and try again.')}</p><div class="row"><button class="btn" @click=${() => (known ? (location.hash = '#/homes') : location.reload())}>${known ? t('See homes') : t('Try again')}</button></div></section>`, root);
}

document.querySelector('.skip').addEventListener('click', (e) => { e.preventDefault(); main.focus(); });
addEventListener('hashchange', show);
addEventListener('scroll', () => top.classList.toggle('stuck', scrollY > 24), { passive: true });

await loadLanguage();
document.querySelector('.skip').textContent = t('Skip to content');
if (DEMO) document.documentElement.dataset.demo = '';
session.user = await api.me().catch(() => null);
show();
