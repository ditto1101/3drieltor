// HTTP server: the API, uploaded files and the built site. No framework, no dependencies.
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { join, extname, normalize, sep } from 'node:path';
import { createGzip } from 'node:zlib';
import { createService } from '../src/shared/service.js';
import { Problem, LIMITS, isFileId } from '../src/shared/rules.js';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm', '.mjs': 'text/javascript', '.ico': 'image/x-icon', '.txt': 'text/plain' };
const CSP = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self' blob: data: https://huggingface.co https://*.huggingface.co https://*.hf.co https://cdn.jsdelivr.net https://tiles.openfreemap.org; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

export function createApp({ store, site, origins = [], trustProxy = false, rounds, signUpsPerHour = 10 }) {
  const service = createService({ store, rounds });
  const hits = new Map();
  const limit = (key, max, windowMs) => {
    const now = Date.now(), list = (hits.get(key) ?? []).filter((t) => t > now - windowMs);
    if (list.length >= max) throw new Problem(429, 'Too many attempts. Wait a few minutes and try again.');
    list.push(now); hits.set(key, list);
    if (hits.size > 20000) hits.clear();
  };

  // Strict per address, loose per account: a stranger's guesses must not lock the owner of the account out.
  const signInLimits = (ip, email) => { limit(`s${ip}`, 20, 600e3); limit(`p${ip} ${email}`, 10, 600e3); limit(`e${email}`, 200, 600e3); };

  const routes = [
    ['POST', /^\/api\/register$/, async (c) => { limit(`r${c.ip}`, signUpsPerHour, 3600e3); return service.register(await c.json()); }],
    ['POST', /^\/api\/sign-in$/, async (c) => { const b = await c.json(); signInLimits(c.ip, String(b?.email).trim().toLowerCase().slice(0, 120)); return service.signIn(b ?? {}); }],
    ['POST', /^\/api\/sign-out$/, (c) => service.signOut(c.token)],
    ['GET', /^\/api\/me$/, (c) => ({ user: c.user })],
    ['GET', /^\/api\/homes$/, () => service.homes()],
    ['GET', /^\/api\/mine$/, (c) => service.mine(c.user)],
    ['GET', /^\/api\/desk$/, (c) => service.desk(c.user)],
    ['POST', /^\/api\/homes$/, async (c) => service.propose(c.user, await c.json())],
    ['GET', /^\/api\/homes\/(\w+)$/, (c, id) => service.home(c.user, id)],
    ['PUT', /^\/api\/homes\/(\w+)$/, async (c, id) => service.edit(c.user, id, await c.json())],
    ['DELETE', /^\/api\/homes\/(\w+)$/, (c, id) => service.remove(c.user, id)],
    ['GET', /^\/api\/homes\/(\w+)\/contact$/, (c, id) => { limit(`c${c.user?.id ?? c.ip}`, 60, 3600e3); return service.contact(c.user, id); }],
    ['POST', /^\/api\/homes\/(\w+)\/hide$/, async (c, id) => service.hide(c.user, id, !!(await c.json())?.hidden)],
    ['POST', /^\/api\/homes\/(\w+)\/review$/, async (c, id) => service.review(c.user, id, (await c.json()) ?? {})],
    ['POST', /^\/api\/files$/, async (c) => {
      if (!c.user) throw new Problem(401, 'Sign in to continue.');
      limit(`f${c.user.id}`, 200, 3600e3);
      return service.upload(c.user, { type: (c.req.headers['content-type'] ?? '').split(';')[0], data: await body(c.req, LIMITS.file) });
    }],
  ];

  return createServer(async (req, res) => {
    let url; try { url = new URL(req.url, 'http://x'); } catch { json(res, 400, { error: 'Bad address.' }); return; }
    const origin = req.headers.origin;
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'same-origin');
    if (origin && origins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type'); res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE'); res.setHeader('Access-Control-Max-Age', '86400');
    }
    try {
      if (req.method === 'OPTIONS') { res.writeHead(204).end(); return; }
      if (url.pathname.startsWith('/files/')) return await sendUpload(req, res, url.pathname.slice(7));
      if (!url.pathname.startsWith('/api/')) return await sendSite(req, res, url.pathname);
      const token = /^Bearer (\w{64})$/.exec(req.headers.authorization ?? '')?.[1];
      const ctx = { req, token, ip: (trustProxy && String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1).trim()) || req.socket.remoteAddress, json: async () => parse(await body(req, 256 * 1024)) ?? {} };
      for (const [method, pattern, run] of routes) {
        const m = pattern.exec(url.pathname);
        if (!m || method !== req.method) continue;
        ctx.user = await service.userFor(token);
        return json(res, 200, await run(ctx, ...m.slice(1)));
      }
      throw new Problem(404, 'There is nothing at this address.');
    } catch (e) {
      if (!(e instanceof Problem)) console.error(req.method, url.pathname, e);
      if (res.headersSent) { res.destroy(); return; }
      if (e.status === 413) res.setHeader('Connection', 'close');
      json(res, e instanceof Problem ? e.status : 500, { error: e instanceof Problem ? e.message : 'Something broke on our side. Try again.', fields: e.fields });
    }
  });

  async function sendUpload(req, res, id) {
    const meta = isFileId(id) && !id.includes('/') ? store.fileMeta(id) : null;
    if (!meta) throw new Problem(404, 'This file does not exist.');
    // File names are 128-bit random and never change content, so they can be cached for good.
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    await send(req, res, store.filePath(id), meta.type, 'public, max-age=31536000, immutable');
  }
  async function sendSite(req, res, path) {
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new Problem(405, 'Not allowed.');
    let clean; try { clean = normalize(decodeURIComponent(path)); } catch { throw new Problem(400, 'Bad address.'); }
    let file = join(site, clean.endsWith('/') ? `${clean}index.html` : clean);
    if (file !== site && !file.startsWith(site + sep)) throw new Problem(404, 'There is nothing at this address.');
    if (!(await stat(file).catch(() => null))?.isFile()) throw new Problem(404, 'There is nothing at this address.');
    const ext = extname(file);
    if (ext === '.html') { res.setHeader('Content-Security-Policy', CSP); res.setHeader('X-Frame-Options', 'DENY'); }
    await send(req, res, file, TYPES[ext] ?? 'application/octet-stream', clean.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
  }
}

async function send(req, res, file, type, cache) {
  const s = await stat(file).catch(() => null);
  if (!s) throw new Problem(404, 'This file does not exist.');
  const tag = `"${s.size.toString(36)}-${Math.round(s.mtimeMs).toString(36)}"`;
  res.setHeader('ETag', tag); res.setHeader('Cache-Control', cache); res.setHeader('Content-Type', type);
  if (req.headers['if-none-match'] === tag) { res.writeHead(304).end(); return; }
  const gzip = /text|javascript|json|svg|wasm/.test(type) && s.size > 900 && /gzip/.test(req.headers['accept-encoding'] ?? '');
  if (gzip) { res.setHeader('Content-Encoding', 'gzip'); res.setHeader('Vary', 'Accept-Encoding'); } else res.setHeader('Content-Length', s.size);
  if (req.method === 'HEAD') { res.end(); return; }
  const stream = createReadStream(file).on('error', () => res.destroy());
  (gzip ? stream.pipe(createGzip({ level: 6 })) : stream).pipe(res);
}
function json(res, status, value) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(value)); }
function parse(b) { try { return JSON.parse(b.toString('utf8')); } catch { throw new Problem(400, 'The request could not be read.'); } }
function body(req, max) {
  return new Promise((resolve, reject) => {
    if (+req.headers['content-length'] > max) { reject(new Problem(413, 'This file is too large. The limit is 20 MB.')); req.resume(); return; }
    const parts = []; let n = 0;
    req.on('data', (d) => { n += d.length; if (n > max) { reject(new Problem(413, 'This file is too large. The limit is 20 MB.')); req.removeAllListeners('data'); req.resume(); } else parts.push(d); });
    req.on('end', () => resolve(Buffer.concat(parts))); req.on('error', reject);
  });
}
