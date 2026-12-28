// One interface for the whole site. With VITE_API it talks to the server; without it (GitHub Pages)
// the same rules run inside the browser and everything stays on this device.
import { Problem } from '../shared/rules.js';

const HOST = (import.meta.env.VITE_API ?? '').replace(/\/$/, '');
export const DEMO = !HOST && import.meta.env.VITE_MODE !== 'server';
const KEY = '3drieltor-session';

const token = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const keep = (t) => { try { t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY); } catch { /* private mode: the session lasts until the tab closes */ } };

function remote() {
  const call = async (method, path, body, type) => {
    let r;
    try {
      r = await fetch(`${HOST}/api${path}`, {
        method, headers: { ...(token() && { Authorization: `Bearer ${token()}` }), ...(body && { 'Content-Type': type ?? 'application/json' }) },
        body: body && (type ? body : JSON.stringify(body)),
      });
    } catch { throw new Problem(0, 'No connection to the server. Check the internet and try again.'); }
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Problem(r.status, data.error ?? 'Something broke on our side. Try again.', data.fields);
    return data;
  };
  const open = (r) => { keep(r.token); return r.user; };
  return {
    me: async () => (token() ? (await call('GET', '/me')).user : null),
    register: async (v) => open(await call('POST', '/register', v)), signIn: async (v) => open(await call('POST', '/sign-in', v)),
    signOut: async () => { await call('POST', '/sign-out').catch(() => {}); keep(null); },
    homes: () => call('GET', '/homes'), home: (id) => call('GET', `/homes/${id}`), contact: (id) => call('GET', `/homes/${id}/contact`),
    mine: () => call('GET', '/mine'), desk: () => call('GET', '/desk'),
    propose: (v) => call('POST', '/homes', v), edit: (id, v) => call('PUT', `/homes/${id}`, v), remove: (id) => call('DELETE', `/homes/${id}`),
    hide: (id, hidden) => call('POST', `/homes/${id}/hide`, { hidden }), review: (id, v) => call('POST', `/homes/${id}/review`, v),
    upload: async (blob) => (await call('POST', '/files', blob, blob.type)).id,
    fileUrl: async (id) => `${HOST}/files/${id}`,
  };
}

function local() {
  // Loaded only when needed, so the server build does not carry the demo.
  const ready = import('./local.js').then((m) => m.openLocal());
  const as = async (fn) => { const { service, store } = await ready; return fn(service, await service.userFor(token()), store); };
  const open = (r) => { keep(r.token); return r.user; };
  return {
    me: async () => (token() ? as((s, u) => u) : null),
    register: async (v) => open(await as((s) => s.register(v))), signIn: async (v) => open(await as((s) => s.signIn(v))),
    demoSignIn: async (role) => open(await as((s, u, store) => store.demoUser(role).then((x) => s.open(x)))),
    signOut: async () => { await as((s) => s.signOut(token())); keep(null); },
    homes: () => as((s) => s.homes()), home: (id) => as((s, u) => s.home(u, id)), contact: (id) => as((s, u) => s.contact(u, id)),
    mine: () => as((s, u) => s.mine(u)), desk: () => as((s, u) => s.desk(u)),
    propose: (v) => as((s, u) => s.propose(u, v)), edit: (id, v) => as((s, u) => s.edit(u, id, v)), remove: (id) => as((s, u) => s.remove(u, id)),
    hide: (id, hidden) => as((s, u) => s.hide(u, id, hidden)), review: (id, v) => as((s, u) => s.review(u, id, v)),
    upload: (blob) => as(async (s, u) => (await s.upload(u, { type: blob.type, data: new Uint8Array(await blob.arrayBuffer()) })).id),
    fileUrl: (id) => as((s, u, store) => store.fileUrl(id)),
    resetDemo: async () => { const { reset } = await import('./local.js'); keep(null); await reset(); },
  };
}

export const api = DEMO ? local() : remote();
