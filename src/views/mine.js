import '../styles/propose.css';
import { html, render, nothing, t, src, status, money, confirmBox, toast, icon } from '../ui.js';
import { api, DEMO } from '../data/api.js';

export async function mount(root, { session }) {
  if (!session.user) { location.replace('#/sign-in?next=/mine'); return; }
  document.title = `${t('My homes')} · 3drieltor`;
  let list = await api.mine();
  const act = async (fn, text) => { try { await fn(); toast(text); } catch (e) { toast(t(e.message), 'bad'); } list = await api.mine(); draw(); };
  const remove = async (h) => { if (await confirmBox({ title: t('Delete this home?'), text: t('“{name}” and its 3D rooms will be deleted for good.', { name: h.title }), yes: t('Delete') })) act(() => api.remove(h.id), t('The home is deleted.')); };
  const reset = async () => { if (await confirmBox({ title: t('Reset the demo?'), text: t('Accounts, homes and rooms added in this browser will be deleted.'), yes: t('Reset') })) { await api.resetDemo(); try { localStorage.removeItem('3drieltor-draft'); } catch { /* nothing stored */ } location.hash = '#/'; location.reload(); } };
  function draw() {
    render(html`<div class="page"><div class="page-head"><h1>${t('My homes')}</h1><a class="btn" href="#/propose">${icon('plus')}${t('Propose a home')}</a></div>
      ${list.length ? html`<ul class="home-rows">${list.map((h) => html`<li><a class="pic" href="#/home/${h.id}" tabindex="-1" aria-hidden="true"><img src=${src(h.cover)} alt="" /></a>
        <div class="txt">${status(h.status)}<h2>${h.title}</h2><p class="muted num">${h.district}, ${t(h.city)}. ${money(h.price)} ${t('a month')}</p>${h.reason ? html`<p class="why">${t('The administrator asked for changes:')} ${h.reason}</p>` : nothing}</div>
        <div class="acts"><a class="btn ghost small" href="#/home/${h.id}">${t('View')}</a><a class="btn ghost small" href="#/propose/${h.id}">${t('Edit')}</a>
          ${h.status === 'approved' ? html`<button class="btn ghost small" @click=${() => act(() => api.hide(h.id, true), t('The home is off the site.'))}>${t('Take off the site')}</button>` : nothing}
          ${h.status === 'hidden' ? html`<button class="btn ghost small" @click=${() => act(() => api.hide(h.id, false), t('The home is on the site again.'))}>${t('Put back')}</button>` : nothing}
          <button class="btn danger small" @click=${() => remove(h)}>${t('Delete')}</button></div></li>`)}</ul>`
      : html`<div class="blank short"><h2>${t('You have not proposed a home yet')}</h2><p>${t('Photograph the walls of one room and build it in 3D. It takes about ten minutes.')}</p><a class="btn" href="#/propose">${t('Propose a home')}</a></div>`}
      ${DEMO ? html`<p class="muted" style="margin-top:3rem">${t('This is a demo. Everything you add stays in this browser and nobody else can see it.')} <button class="btn ghost small" @click=${reset}>${t('Reset the demo')}</button></p>` : nothing}</div>`, root);
  }
  draw();
}
