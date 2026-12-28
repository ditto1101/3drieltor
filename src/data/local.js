// The browser demo: the server's own rules on top of IndexedDB, seeded with sample homes.
import { createService } from '../shared/service.js';
import { lang } from '../i18n.js';

const NAME = '3drieltor', TABLES = ['users', 'sessions', 'homes', 'files'];
const wait = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });

const openDb = () => new Promise((ok, no) => {
  const r = indexedDB.open(NAME, 1);
  r.onupgradeneeded = () => { for (const t of TABLES) r.result.createObjectStore(t, { keyPath: 'id' }); };
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});

// Private windows can refuse IndexedDB; the demo then works from memory until the tab closes.
function memory() {
  const data = Object.fromEntries(TABLES.map((t) => [t, new Map()]));
  return { get: async (t, id) => data[t].get(id) ?? null, all: async (t) => [...data[t].values()], put: async (t, v) => { data[t].set(v.id, v); }, del: async (t, id) => { data[t].delete(id); } };
}
function disk(db) {
  const at = (t, mode) => db.transaction(t, mode).objectStore(t);
  return {
    get: async (t, id) => (await wait(at(t).get(id))) ?? null, all: (t) => wait(at(t).getAll()),
    put: async (t, v) => { await wait(at(t, 'readwrite').put(structuredClone(v))); }, del: async (t, id) => { await wait(at(t, 'readwrite').delete(id)); },
  };
}

export async function openLocal() {
  const base = await openDb().then(disk, memory);
  const seed = await fetch('demo/homes.json').then((r) => r.json());
  for (const h of seed.homes) { const w = h.words?.[lang]; delete h.words; if (w) { h.rooms.forEach((r, i) => { r.name = w.rooms[i]; }); delete w.rooms; Object.assign(h, w); } }
  const urls = new Map();
  const byId = (list, id) => list.find((x) => x.id === id) ?? null;
  const store = {
    async userByEmail(email) { return [...seed.users, ...(await base.all('users'))].find((u) => u.email === email) ?? null; },
    async userById(id) { return byId(seed.users, id) ?? base.get('users', id); },
    addUser: (u) => base.put('users', u),
    demoUser: async (role) => seed.users.find((u) => u.demo === role),
    addSession: (s) => base.put('sessions', s), session: (id) => base.get('sessions', id), dropSession: (id) => base.del('sessions', id),
    // A sample home that was edited or deleted here lives on as an entry of its own.
    async home(id) { const own = await base.get('homes', id); return own ? (own.gone ? null : own) : byId(seed.homes, id); },
    async homes({ status, ownerId }) {
      const own = await base.all('homes'), changed = new Set(own.map((h) => h.id));
      return [...own.filter((h) => !h.gone), ...seed.homes.filter((h) => !changed.has(h.id))].filter((h) => (!status || h.status === status) && (!ownerId || h.ownerId === ownerId)).map((h) => structuredClone(h));
    },
    saveHome: (h) => base.put('homes', h),
    async dropHome(h) {
      const files = [h.cover, h.coverDepth, ...h.rooms.flatMap((r) => [r.model, ...r.photos])].filter(Boolean);
      if (byId(seed.homes, h.id)) await base.put('homes', { id: h.id, gone: true, ownerId: h.ownerId, status: 'gone', rooms: [] }); else await base.del('homes', h.id);
      const used = new Set((await store.homes({})).flatMap((x) => [x.cover, x.coverDepth, ...x.rooms.flatMap((r) => [r.model, ...r.photos])]));
      for (const id of files) if (!used.has(id)) await base.del('files', id);
    },
    // Plain bytes: Safari refuses to keep Blobs in private windows.
    async addFile(meta, data) { await base.put('files', { ...meta, data: data.slice().buffer }); },
    async fileMeta(id) { return id.startsWith('demo/') ? { id, ownerId: seed.homes.find((h) => JSON.stringify(h).includes(`"${id}"`))?.ownerId } : base.get('files', id); },
    async usage(ownerId) { return (await base.all('files')).reduce((n, f) => n + (f.ownerId === ownerId ? f.size : 0), 0); },
    async fileUrl(id) {
      if (id.startsWith('demo/')) return id;
      if (!urls.has(id)) { const f = await base.get('files', id); if (!f) throw new Error('missing file'); urls.set(id, URL.createObjectURL(new Blob([f.data], { type: f.type }))); }
      return urls.get(id);
    },
  };
  return { store, service: createService({ store, rounds: 150000 }) };
}

export const reset = () => new Promise((ok) => { const r = indexedDB.deleteDatabase(NAME); r.onsuccess = r.onerror = r.onblocked = ok; });
