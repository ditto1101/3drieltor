// Accounts, homes and moderation. The store decides where it all lives: SQLite on the server,
// IndexedDB in the browser demo.
import { Problem, checkAccount, checkHome, modernHome, FILE_TYPES, LIMITS } from './rules.js';

const DAY = 86400000;
const hex = (b) => Array.from(new Uint8Array(b), (v) => v.toString(16).padStart(2, '0')).join('');
const bytes = (s) => Uint8Array.from(s.match(/../g) ?? [], (h) => parseInt(h, 16));
const random = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
const digest = async (s) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));

async function stretch(password, salt, rounds) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes(salt), iterations: rounds }, key, 256));
}
export async function hashPassword(password, rounds = 600000) { const salt = random(16); return `${rounds}$${salt}$${await stretch(password, salt, rounds)}`; }
export async function passwordMatches(password, stored) {
  const [rounds, salt, want] = stored.split('$'), got = await stretch(password, salt, +rounds);
  let diff = got.length ^ want.length;
  for (let i = 0; i < want.length; i++) diff |= got.charCodeAt(i) ^ want.charCodeAt(i);
  return diff === 0;
}

const publicUser = (u) => u && { id: u.id, name: u.name, email: u.email, role: u.role };
// The owner's phone never travels with a home: it is asked for separately, by signed-in people.
const publicHome = ({ phone, ownerId, reviewedBy, reason, status, ...h }) => h;

export function createService({ store: kept, now = Date.now, rounds = 600000 }) {
  const store = { ...kept, home: async (id) => modernHome(await kept.home(id)), homes: async (q) => (await kept.homes(q)).map(modernHome) };
  const signedIn = (user) => { if (!user) throw new Problem(401, 'Sign in to continue.'); return user; };
  const admin = (user) => { if (signedIn(user).role !== 'admin') throw new Problem(403, 'Only administrators can do this.'); return user; };
  const own = async (user, id) => {
    signedIn(user);
    const h = await store.home(id);
    if (!h || (h.ownerId !== user.id && user.role !== 'admin')) throw new Problem(404, 'This home does not exist.');
    return h;
  };
  // Homes may only point at files their owner uploaded.
  const ownFiles = async (user, v) => {
    const ids = [v.cover, v.coverDepth, ...v.rooms.flatMap((r) => [r.model, ...r.photos])].filter(Boolean);
    for (const id of ids) {
      const m = await store.fileMeta(id);
      if (!m || (m.ownerId !== user.id && user.role !== 'admin')) throw new Problem(422, 'Check the highlighted fields.', { rooms: 'Some uploaded files are missing. Build the room again.' });
    }
  };
  let decoy;

  return {
    async register(input) {
      const v = checkAccount(input);
      if (await store.userByEmail(v.email)) throw new Problem(409, 'Check the highlighted fields.', { email: 'This email already has an account. Sign in instead.' });
      const user = { id: random(8), name: v.name, email: v.email, role: 'user', password: await hashPassword(v.password, rounds), createdAt: now() };
      await store.addUser(user);
      return this.open(user);
    },
    async signIn({ email, password }) {
      const user = await store.userByEmail(String(email ?? '').trim().toLowerCase());
      // Same work and same answer whether the email exists or not.
      decoy ??= hashPassword('decoy', rounds);
      const ok = await passwordMatches(String(password ?? '').slice(0, 200), user?.password ?? await decoy);
      if (!user || !ok) throw new Problem(401, 'The email or password is not right.');
      return this.open(user);
    },
    async open(user) {
      const token = random(32);
      await store.addSession({ id: await digest(token), userId: user.id, expires: now() + 30 * DAY });
      return { token, user: publicUser(user) };
    },
    async userFor(token) {
      if (!token) return null;
      const s = await store.session(await digest(token));
      if (!s || s.expires < now()) return null;
      return publicUser(await store.userById(s.userId));
    },
    async signOut(token) { if (token) await store.dropSession(await digest(token)); return { ok: true }; },

    async homes() {
      const list = await store.homes({ status: 'approved' });
      return list.sort((a, b) => b.approvedAt - a.approvedAt).map(publicHome);
    },
    async home(user, id) {
      const h = await store.home(id);
      const mine = h && user && (h.ownerId === user.id || user.role === 'admin');
      if (!h || (h.status !== 'approved' && !mine)) throw new Problem(404, 'This home is not on the site.');
      return mine ? h : publicHome(h);
    },
    async contact(user, id) {
      signedIn(user);
      const h = await store.home(id);
      if (!h || (h.status !== 'approved' && h.ownerId !== user.id && user.role !== 'admin')) throw new Problem(404, 'This home is not on the site.');
      return { phone: h.phone, name: h.ownerName };
    },
    async mine(user) { return (await store.homes({ ownerId: signedIn(user).id })).sort((a, b) => b.updatedAt - a.updatedAt); },

    async propose(user, input) {
      signedIn(user);
      const v = checkHome(input);
      await ownFiles(user, v);
      const waiting = (await store.homes({ ownerId: user.id })).filter((h) => h.status === 'pending').length;
      if (waiting >= LIMITS.open) throw new Problem(429, `You already have ${LIMITS.open} homes waiting for review.`);
      const t = now();
      const h = { ...v, id: random(6), ownerId: user.id, ownerName: user.name, status: 'pending', reason: null, createdAt: t, updatedAt: t, approvedAt: null };
      await store.saveHome(h);
      return h;
    },
    // Any edit goes back to the queue: what people see is always what an administrator approved.
    async edit(user, id, input) {
      const old = await own(user, id), v = checkHome(input);
      await ownFiles(user, v);
      const h = { ...old, ...v, status: 'pending', reason: null, updatedAt: Math.max(now(), old.updatedAt + 1) };
      await store.saveHome(h);
      return h;
    },
    async hide(user, id, hidden) {
      const h = await own(user, id);
      if (hidden && h.status !== 'approved') throw new Problem(409, 'Only a published home can be taken off the site.');
      if (!hidden && h.status !== 'hidden') throw new Problem(409, 'This home is not hidden.');
      const next = { ...h, status: hidden ? 'hidden' : 'approved', updatedAt: now() };
      await store.saveHome(next);
      return next;
    },
    async remove(user, id) { const h = await own(user, id); await store.dropHome(h); return { ok: true }; },

    // `seen` is the version the administrator looked at: nobody approves something they have not seen.
    async review(user, id, { approve, reason, seen }) {
      admin(user);
      const h = await store.home(id);
      if (!h) throw new Problem(404, 'This home does not exist.');
      if (seen !== h.updatedAt) throw new Problem(409, 'The owner changed this home while you were looking at it. Check it again.');
      const why = String(reason ?? '').trim();
      if (!approve && (why.length < 5 || why.length > 500)) throw new Problem(422, 'Tell the owner what to change.', { reason: 'Write what the owner should change, 5 to 500 characters.' });
      const t = now();
      const next = { ...h, status: approve ? 'approved' : 'rejected', reason: approve ? null : why, reviewedBy: user.id, updatedAt: t, approvedAt: approve ? t : h.approvedAt };
      await store.saveHome(next);
      return next;
    },
    async desk(user) {
      admin(user);
      const all = await store.homes({});
      return all.sort((a, b) => a.updatedAt - b.updatedAt);
    },

    async upload(user, { type, data }) {
      signedIn(user);
      if (!FILE_TYPES.includes(type)) throw new Problem(415, 'Only JPEG and WebP pictures and room files can be uploaded.');
      if (!data?.length || data.length > LIMITS.file) throw new Problem(413, 'This file is too large. The limit is 20 MB.');
      if (!looksLike(type, data)) throw new Problem(415, 'This file is damaged or is not what it claims to be.');
      if ((await store.usage(user.id)) + data.length > LIMITS.perUser) throw new Problem(413, 'Your storage is full. Delete homes you no longer rent out.');
      const id = `${random(16)}.${{ 'image/jpeg': 'jpg', 'image/webp': 'webp', 'model/gltf-binary': 'glb' }[type]}`;
      await store.addFile({ id, ownerId: user.id, type, size: data.length, createdAt: now() }, data);
      return { id };
    },
  };
}

function looksLike(type, d) {
  const s = (a, b) => String.fromCharCode(...d.subarray(a, b));
  if (type === 'image/jpeg') return d[0] === 0xff && d[1] === 0xd8 && d[2] === 0xff;
  if (type === 'image/webp') return s(0, 4) === 'RIFF' && s(8, 12) === 'WEBP';
  return s(0, 4) === 'glTF' && d.length > 100;
}
