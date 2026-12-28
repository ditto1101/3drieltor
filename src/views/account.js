import '../styles/account.css';
import { html, render, t, field, toast, icon, nothing } from '../ui.js';
import { api, DEMO } from '../data/api.js';
import { setUser, session } from '../main.js';
import { street, driveStreet } from '../fx/street.js';

export async function mount(root, { query }) {
  const back = /^\/[\w/-]*$/.test(query.get('next') ?? '') ? query.get('next') : '/homes';
  if (session.user) { location.replace(`#${back}`); return; }
  let mode = query.get('new') ? 'new' : 'in', errors = {}, problem = '', busy = false, v = { name: '', email: '', password: '' };
  const done = async (user, to = back) => { await setUser(user); toast(t('Welcome, {name}.', { name: user.name })); location.hash = `#${to}`; };
  const submit = async (e) => {
    e.preventDefault(); if (busy) return;
    v = Object.fromEntries(new FormData(e.target)); busy = true; errors = {}; problem = ''; draw();
    try { await done(await (mode === 'new' ? api.register(v) : api.signIn(v))); } catch (err) { errors = err.fields ?? {}; problem = err.fields ? '' : err.message; busy = false; draw(); root.querySelector('[aria-invalid=true], .note')?.focus?.(); }
  };
  const demo = async (role) => { try { await done(await api.demoSignIn(role), back !== '/homes' ? back : { admin: '/desk', owner: '/mine', renter: back }[role]); } catch (e) { problem = e.message; draw(); } };
  const swap = (m) => { mode = m; errors = {}; problem = ''; draw(); root.querySelector('input')?.focus(); };
  function draw() {
    const fresh = mode === 'new';
    document.title = `${fresh ? t('Create an account') : t('Sign in')} · 3drieltor`;
    render(html`<div class="account"><div class="box">
      <h1>${fresh ? t('Create an account') : t('Sign in')}</h1><p class="muted">${t('With an account you can see owners’ phone numbers and propose your own home.')}</p>
      <form @submit=${submit} novalidate>
        ${fresh ? field({ label: t('Name'), name: 'name', value: v.name, error: errors.name, autocomplete: 'name', maxlength: 60 }) : nothing}
        ${field({ label: t('Email'), name: 'email', type: 'email', value: v.email, error: errors.email, autocomplete: 'email', maxlength: 120 })}
        ${field({ label: t('Password'), name: 'password', type: 'password', value: v.password, error: errors.password, hint: fresh ? t('At least 8 characters.') : '', autocomplete: fresh ? 'new-password' : 'current-password' })}
        ${problem ? html`<p class="note bad" role="alert">${icon('close')}<span>${t(problem)}</span></p>` : nothing}
        <button class="btn ${busy ? 'busy' : ''}" ?disabled=${busy}>${busy ? icon('spin') : nothing}${fresh ? t('Create an account') : t('Sign in')}</button>
        <p class="muted">${fresh ? t('Already have an account?') : t('No account yet?')} <button type="button" class="text" @click=${() => swap(fresh ? 'in' : 'new')}>${fresh ? t('Sign in') : t('Create an account')}</button></p>
      </form>
      ${DEMO ? html`<div class="demo"><h2>${t('Just looking around?')}</h2><p class="muted">${t('This is a demo. Everything you add stays in this browser and nobody else can see it.')}</p>
        <div class="row"><button class="btn ghost small" @click=${() => demo('renter')}>${t('Enter as a renter')}</button><button class="btn ghost small" @click=${() => demo('owner')}>${t('Enter as an owner')}</button><button class="btn ghost small" @click=${() => demo('admin')}>${t('Enter as an administrator')}</button></div></div>` : nothing}
    </div>${street(5)}</div>`, root);
  }
  draw(); root.querySelector('input').focus({ preventScroll: true });
  return driveStreet(root.querySelector('.account'));
}
