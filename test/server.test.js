import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, mkdir, writeFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sqliteStore } from '../server/store.mjs';
import { createApp } from '../server/app.mjs';

let dir, store, app, base;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), '3dr-'));
  await mkdir(join(dir, 'site')); await writeFile(join(dir, 'site/index.html'), '<h1>site</h1>'); await writeFile(join(dir, 'secret.txt'), 'no');
  store = sqliteStore(join(dir, 'data'));
  app = createApp({ store, site: join(dir, 'site'), origins: ['https://good.example'], rounds: 1000, signUpsPerHour: 40 });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${app.address().port}`;
});
after(async () => { app.closeAllConnections(); app.close(); store.close(); await rm(dir, { recursive: true }); });

const call = async (method, path, { token, body, type, raw } = {}) => {
  const r = await fetch(base + path, { method, headers: { ...(token && { authorization: `Bearer ${token}` }), ...((body || raw) && { 'content-type': type ?? 'application/json' }) }, body: raw ?? (body && JSON.stringify(body)) });
  return { status: r.status, headers: r.headers, data: r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text() };
};
const account = async (email, role) => {
  const { data } = await call('POST', '/api/register', { body: { name: 'Test Person', email, password: 'long-enough' } });
  if (role) store.saveUser({ ...store.userById(data.user.id), role });
  return data;
};
const jpeg = () => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);
const glb = () => Buffer.concat([Buffer.from('glTF'), Buffer.alloc(200, 2)]);
const upload = async (token, raw, type) => (await call('POST', '/api/files', { token, raw, type })).data.id;
const review = async (id, token, body) => call('POST', `/api/homes/${id}/review`, { token, body: { seen: store.home(id).updatedAt, ...body } });
const homeFor = async (token, extra) => ({
  title: 'Sunny flat near the park', city: 'Tashkent', district: 'Yunusabad', about: 'Two bright rooms, quiet yard, metro in five minutes.', phone: '+998 90 123 45 67',
  price: 450, kind: 'flat', roomCount: 3, amenities: ['wifi'], near: 'Next to the park', at: [41.36, 69.29], area: 64, floor: 3, floors: 9, furnished: true, pets: false, cover: await upload(token, jpeg(), 'image/jpeg'),
  rooms: [{ name: 'Living room', model: await upload(token, glb(), 'model/gltf-binary'), dims: { w: 4, l: 5, h: 2.7 }, coverage: 0.9, method: 'photos', photos: await Promise.all([1, 2, 3, 4].map(() => upload(token, jpeg(), 'image/jpeg'))), start: { x: 1, z: 1, yaw: 0 } }], ...extra,
});

test('a home is public only after an administrator approves it', async () => {
  const owner = await account('owner@x.uz'), other = await account('other@x.uz'), boss = await account('boss@x.uz', 'admin');
  const made = await call('POST', '/api/homes', { token: owner.token, body: await homeFor(owner.token) });
  assert.equal(made.status, 200); assert.equal(made.data.status, 'pending');
  const id = made.data.id;
  assert.equal((await call('GET', '/api/homes')).data.length, 0);
  assert.equal((await call('GET', `/api/homes/${id}`)).status, 404);
  assert.equal((await call('GET', `/api/homes/${id}`, { token: other.token })).status, 404);
  assert.equal((await call('GET', `/api/homes/${id}`, { token: owner.token })).status, 200);
  assert.equal((await call('GET', '/api/desk', { token: owner.token })).status, 403);
  for (const token of [owner.token, other.token]) assert.equal((await call('POST', `/api/homes/${id}/review`, { token, body: { approve: true } })).status, 403);
  assert.equal((await review(id, boss.token, { approve: false })).status, 422);
  const no = await review(id, boss.token, { approve: false, reason: 'Show the kitchen too.' });
  assert.equal(no.data.status, 'rejected');
  assert.equal((await call('GET', '/api/mine', { token: owner.token })).data[0].reason, 'Show the kitchen too.');
  await review(id, boss.token, { approve: true });
  const list = (await call('GET', '/api/homes')).data;
  assert.equal(list.length, 1);
  assert.ok(!JSON.stringify(list).includes('123 45 67'), 'phone must not be in the public list');
  assert.ok(!('phone' in (await call('GET', `/api/homes/${id}`)).data));
  assert.equal((await call('GET', `/api/homes/${id}/contact`)).status, 401);
  assert.equal((await call('GET', `/api/homes/${id}/contact`, { token: other.token })).data.phone, '+998 90 123 45 67');
  // An edit has to be approved again.
  assert.equal((await call('PUT', `/api/homes/${id}`, { token: other.token, body: await homeFor(other.token) })).status, 404);
  const edited = await call('PUT', `/api/homes/${id}`, { token: owner.token, body: await homeFor(owner.token, { price: 500 }) });
  assert.equal(edited.data.status, 'pending');
  assert.equal((await call('GET', '/api/homes')).data.length, 0);
  assert.equal((await call('DELETE', `/api/homes/${id}`, { token: other.token })).status, 404);
  assert.equal((await call('DELETE', `/api/homes/${id}`, { token: owner.token })).status, 200);
});

test('an administrator cannot approve a version they have not seen', async () => {
  const owner = await account('swap@x.uz'), boss = await account('boss2@x.uz', 'admin');
  const { data: first } = await call('POST', '/api/homes', { token: owner.token, body: await homeFor(owner.token) });
  await call('PUT', `/api/homes/${first.id}`, { token: owner.token, body: await homeFor(owner.token, { title: 'Something else entirely' }) });
  assert.equal((await call('POST', `/api/homes/${first.id}/review`, { token: boss.token, body: { approve: true, seen: first.updatedAt } })).status, 409);
  assert.equal((await call('POST', `/api/homes/${first.id}/review`, { token: boss.token, body: { approve: true } })).status, 409);
  assert.equal((await call('GET', `/api/homes/${first.id}`)).status, 404);
  await call('DELETE', `/api/homes/${first.id}`, { token: owner.token });
});

test('broken requests get an answer and never stop the server', async () => {
  const { connect } = await import('node:net');
  const raw = (text) => new Promise((r) => { const s = connect(app.address().port, '127.0.0.1', () => s.end(text)); let out = ''; s.on('data', (d) => { out += d; }).on('close', () => r(out)).on('error', () => r(out)); });
  assert.match(await raw('GET // HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n'), /^HTTP\/1.1 400/);
  assert.match(await raw('GET /%E0%A4%A HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n'), /^HTTP\/1.1 400/);
  for (const path of ['/api/register', '/api/sign-in']) for (const b of ['null', '[]', '1', '"x"', '{', '{"email":{"a":1},"password":[]}']) { const r = await call('POST', path, { raw: b }); assert.ok(r.status >= 400 && r.status < 500, `${path} ${b} -> ${r.status}`); }
  assert.equal((await call('GET', '/api/homes')).status, 200);
});

test('nobody can grant themselves the administrator role or skip the queue', async () => {
  const r = await call('POST', '/api/register', { body: { name: 'Sly One', email: 'sly@x.uz', password: 'long-enough', role: 'admin' } });
  assert.equal(r.data.user.role, 'user');
  const made = await call('POST', '/api/homes', { token: r.data.token, body: await homeFor(r.data.token, { status: 'approved', approvedAt: 1, ownerId: 'x' }) });
  assert.equal(made.data.status, 'pending'); assert.equal(made.data.ownerId, r.data.user.id);
});

test('a home cannot use files that belong to somebody else', async () => {
  const a = await account('fa@x.uz'), b = await account('fb@x.uz');
  const stolen = await homeFor(a.token);
  assert.equal((await call('POST', '/api/homes', { token: b.token, body: stolen })).status, 422);
});

test('accounts: duplicate email, wrong password, sign out', async () => {
  const a = await account('acc@x.uz');
  assert.equal((await call('POST', '/api/register', { body: { name: 'Again', email: 'ACC@x.uz', password: 'long-enough' } })).status, 409);
  assert.equal((await call('POST', '/api/sign-in', { body: { email: 'acc@x.uz', password: 'wrong-one' } })).status, 401);
  assert.equal((await call('POST', '/api/sign-in', { body: { email: 'nobody@x.uz', password: 'wrong-one' } })).data.error, 'The email or password is not right.');
  const ok = await call('POST', '/api/sign-in', { body: { email: 'acc@x.uz', password: 'long-enough' } });
  assert.equal((await call('GET', '/api/me', { token: ok.data.token })).data.user.email, 'acc@x.uz');
  assert.ok(!JSON.stringify(ok.data).includes('$'), 'no password hash in answers');
  await call('POST', '/api/sign-out', { token: ok.data.token });
  assert.equal((await call('GET', '/api/me', { token: ok.data.token })).data.user, null);
  assert.equal((await call('GET', '/api/me', { token: a.token })).data.user.email, 'acc@x.uz');
});

test('guessing a password is slowed down', async () => {
  await account('slow@x.uz');
  const codes = [];
  for (let i = 0; i < 12; i++) codes.push((await call('POST', '/api/sign-in', { body: { email: 'slow@x.uz', password: `guess-${i}` } })).status);
  assert.equal(codes.at(-1), 429);
});

test('guesses from one address do not lock the owner of the account out', async () => {
  const proxied = createApp({ store, rounds: 1000, trustProxy: true, site: dir });
  await new Promise((r) => proxied.listen(0, '127.0.0.1', r));
  const from = async (ip, password) => (await fetch(`http://127.0.0.1:${proxied.address().port}/api/sign-in`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': `9.9.9.9, ${ip}` }, body: JSON.stringify({ email: 'victim@x.uz', password }) })).status;
  await account('victim@x.uz');
  let last; for (let i = 0; i < 12; i++) last = await from('203.0.113.5', `guess ${i}`);
  assert.equal(last, 429);
  assert.equal(await from('198.51.100.7', 'long-enough'), 200);
  proxied.closeAllConnections(); proxied.close();
});

test('uploads: only real pictures and rooms, only when signed in', async () => {
  const a = await account('up@x.uz');
  assert.equal((await call('POST', '/api/files', { raw: jpeg(), type: 'image/jpeg' })).status, 401);
  assert.equal((await call('POST', '/api/files', { token: a.token, raw: Buffer.from('<script>alert(1)</script>'), type: 'text/html' })).status, 415);
  assert.equal((await call('POST', '/api/files', { token: a.token, raw: Buffer.from('<script>alert(1)</script>'), type: 'image/jpeg' })).status, 415);
  const id = await upload(a.token, jpeg(), 'image/jpeg');
  const f = await fetch(`${base}/files/${id}`);
  assert.equal(f.headers.get('content-type'), 'image/jpeg'); assert.equal(f.headers.get('x-content-type-options'), 'nosniff');
  assert.equal((await f.arrayBuffer()).byteLength, 204);
  const big = await fetch(`${base}/api/files`, { method: 'POST', headers: { authorization: `Bearer ${a.token}`, 'content-type': 'image/jpeg' }, body: Buffer.alloc(21 * 1024 * 1024) }).then((r) => r.status, () => 413);
  assert.equal(big, 413);
});

test('deleting a home deletes its files, and stray uploads are swept', async () => {
  const a = await account('del@x.uz');
  const before = (await readdir(join(dir, 'data/files'))).length;
  const h = (await call('POST', '/api/homes', { token: a.token, body: await homeFor(a.token) })).data;
  await upload(a.token, jpeg(), 'image/jpeg');
  await store.sweep(Date.now());
  assert.equal((await readdir(join(dir, 'data/files'))).length, before + 7, 'fresh uploads stay'); // cover, room, four photos and the stray one
  await call('DELETE', `/api/homes/${h.id}`, { token: a.token });
  assert.equal((await readdir(join(dir, 'data/files'))).length, before + 1);
  await store.sweep(Date.now() + 3 * 86400000);
  assert.ok((await readdir(join(dir, 'data/files'))).length <= before);
});

test('bad homes are refused with a hint per field', async () => {
  const a = await account('bad@x.uz');
  const r = await call('POST', '/api/homes', { token: a.token, body: await homeFor(a.token, { title: 'x', price: -5, floors: 1, floor: 4, rooms: [] }) });
  assert.equal(r.status, 422);
  assert.deepEqual(Object.keys(r.data.fields).sort(), ['floors', 'price', 'rooms', 'title']);
  assert.equal((await call('POST', '/api/homes', { token: a.token, raw: '{bad', type: 'application/json' })).status, 400);
});

test('a room needs its four walls, may have ten photos, and keeps its shape', async () => {
  const a = await account('shape@x.uz'), body = await homeFor(a.token), room = body.rooms[0], send = (change) => call('POST', '/api/homes', { token: a.token, body: { ...body, rooms: [{ ...room, ...change }] } });
  const three = await send({ photos: room.photos.slice(0, 3) }); assert.equal(three.status, 422); assert.match(three.data.fields.rooms, /four walls/);
  assert.equal((await send({ photos: [], method: 'panorama' })).status, 200, 'a 360° photo shows all walls by itself');
  assert.equal((await send({ photos: room.photos.slice(0, 3), method: 'lidar' })).status, 422, 'administrators check a scanned room by its photos too'); const scanned = await send({ method: 'lidar' }); assert.equal(scanned.status, 200); assert.equal(scanned.data.rooms?.[0].method ?? scanned.data.home?.rooms[0].method, 'lidar');
  const outline = [[0, 0], [2.5, 0], [2.5, 2], [4, 2], [4, 5.00004], [0, 5]], good = await send({ dims: { ...room.dims, outline }, photos: [...room.photos, ...room.photos, ...room.photos] }); assert.equal(good.status, 200);
  assert.deepEqual(good.data.rooms[0].dims.outline, [[0, 0], [2.5, 0], [2.5, 2], [4, 2], [4, 5], [0, 5]]); assert.equal(good.data.rooms[0].photos.length, 10);
  for (const bad of [[[0, 0], [4, 5], [4, 0], [0, 5]], [[0, 0], [9, 0], [9, 5], [0, 5]], 'x', [], [[0, 0], [4, 0], ['4', 5], [0, 5]], Array.from({ length: 60 }, (_, i) => [2 - 2 * Math.cos(i / 9.6), 2 - 2 * Math.sin(i / 9.6)])]) assert.equal((await send({ dims: { ...room.dims, outline: bad } })).status, 422, JSON.stringify(bad).slice(0, 60));
});

test('the site is served, files outside it are not', async () => {
  assert.equal((await call('GET', '/')).data, '<h1>site</h1>');
  for (const p of ['/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/files/..%2f3drieltor.db', '/files/../3drieltor.db']) assert.notEqual((await call('GET', p)).status, 200, p);
  assert.equal((await fetch(base + '/api/homes', { headers: { origin: 'https://good.example' } })).headers.get('access-control-allow-origin'), 'https://good.example');
  assert.equal((await fetch(base + '/api/homes', { headers: { origin: 'https://evil.example' } })).headers.get('access-control-allow-origin'), null);
});

test('one address cannot create accounts without end', async () => {
  let last;
  for (let i = 0; i < 41; i++) last = await call('POST', '/api/register', { body: { name: 'Robot', email: `robot${i}@x.uz`, password: 'long-enough' } });
  assert.equal(last.status, 429);
});
