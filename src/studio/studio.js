// The room studio: photos in, corners marked, a walkable room out. Resolves with the room or null.
import '../styles/studio.css';
import { html, render, nothing, t, icon, metres, toast, confirmBox } from '../ui.js';
import { svg } from 'lit-html';
import { solvePhoto, solvePanorama, wallProportion, rebuildView } from '../recon/views.js';
import { floorArea, outlineOf } from '../recon/room.js';
import { openPhoto } from './photo.js';
import { focalFrom, lensMm } from './lens.js';
import { Marker, drawRoom, drawFrame, roomPath } from './marker.js';
import { Shaper } from './shaper.js';
import { WALLS, MORE, arrange, inMetres } from './assemble.js';
import { mountStage } from '../walk/stage.js';
import { DEMO } from '../data/api.js';
import { LIMITS } from '../shared/rules.js';
import { lang } from '../i18n.js';
import { canScan } from '../scan/can.js';
import { takeScan, hasScan, forgetScan } from '../scan/phone.js';

const PIXELS = 26e6, small = matchMedia('(max-width: 700px), (pointer: coarse)');
const START = [[0.12, 0.12], [0.88, 0.12], [0.88, 0.86], [0.12, 0.86]];
// A phone short of memory closes the whole page. If that happened during a scan, the next visit marks by hand instead of falling again.
const risk = { key: 'scan-running', set() { try { localStorage.setItem(this.key, Date.now()); } catch { /* private window */ } }, clear() { try { localStorage.removeItem(this.key); } catch { /* same */ } }, get fell() { try { return Date.now() - (+localStorage.getItem(this.key) || 0) < 864e5; } catch { return false; } } };
addEventListener('pagehide', () => risk.clear());
const mean = (v) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function openStudio({ name = '', taken = [] } = {}) {
  const S = { screen: 'setup', method: canScan() ? 'lidar' : 'photos', walk: null, height: 2.7, w: null, l: null, photos: {}, extras: [], shape: null, pano: null, wall: null, error: '', name, step: null, result: null, start: null, cover: null, scan: null, found: null };
  const fell = risk.fell; risk.clear();
  const box = Object.assign(document.createElement('dialog'), { className: 'studio' });
  box.setAttribute('aria-label', t('Room studio')); document.body.append(box);
  let marker, shaper, serial = 0, worker, scout, stage, finish, closed = false, opening = 0, late = false, scans = 0, walks = 0; const result = new Promise((r) => { finish = r; });

  // ---- measuring ------------------------------------------------------------------------------
  const proportion = (k) => { const p = S.photos[k]; return p && (p.marked || (S.screen === 'mark' && k === S.wall)) ? wallProportion({ corners: p.corners, aspect: p.aspect, focal: lensOf(p) }) : null; };
  const lensOf = (p) => p.focal ?? p.exif ?? p.facing?.focal ?? null;
  function measure() {
    if (S.method === 'lidar') return S.walk?.dims ?? null;
    if (S.method === 'pano') {
      if (!S.pano) return null;
      const one = solvePanorama({ corners: S.pano.corners, cameraHeight: 1 }), k = S.height / one.dims.h;
      const r = solvePanorama({ corners: S.pano.corners, cameraHeight: k });
      return { ...r.dims, view: r.view, error: r.error };
    }
    // Corners set by hand decide; without them the size found in all photos together.
    const size = (key, ...walls) => { const own = walls.filter((k) => S.photos[k] && !S.photos[k].auto).map(proportion).filter(Boolean), v = own.length ? mean(own) : S.found?.[key] ?? mean(walls.map(proportion).filter(Boolean)); return v && clamp(v * S.height, 0.8, 30); };
    return { w: S.w ?? size('w', 'a', 'c'), l: S.l ?? size('l', 'b', 'd'), h: S.height };
  }
  function pose(k) {
    const p = S.photos[k], m = measure(), dims = { w: m.w ?? m.l ?? 4, l: m.l ?? m.w ?? 4, h: m.h };
    return { dims, ...solvePhoto({ wall: k, corners: p.corners, dims, aspect: p.aspect, focal: lensOf(p) }) };
  }
  // The room itself: the plain box, or its real shape inside and around that box.
  function room() { const m = measure(); if (S.method === 'lidar') return m && { dims: m, shift: [0, 0] }; return valid(m) ? inMetres({ w: m.w, l: m.l, h: m.h }, S.shape?.points) : null; }
  // Where a photo was taken, in the plain box. The scan knows it best, as long as nobody has corrected corners or sizes.
  function viewOf(p, k) {
    const m = measure(), f = S.found, same = f && p.view && Math.abs(m.w / f.w / m.h - 1) < 1e-3 && Math.abs(m.l / f.l / m.h - 1) < 1e-3;
    if (k && !(same && p.auto && !p.focal)) return pose(k).view;
    return p.view && f ? rebuildView({ ...p.view, pos: [(p.view.pos[0] * m.w) / f.w, p.view.pos[1] * m.h, (p.view.pos[2] * m.l) / f.l] }) : null;
  }
  const moved = (view, [x, z]) => rebuildView({ ...view, pos: [view.pos[0] + x, view.pos[1], view.pos[2] + z] });
  // Every photo that has its place: walls first, then the others.
  function shotsOf() {
    if (S.method === 'lidar') return S.walk.shots.map((s) => ({ p: s, view: s.view }));
    if (S.method === 'pano') return [{ p: S.pano, view: measure().view, name: t('360° photo') }];
    return [...WALLS.filter((k) => S.photos[k]).map((k) => ({ p: S.photos[k], k, view: viewOf(S.photos[k], k), name: t('Wall {w}', { w: k.toUpperCase() }) })), ...S.extras.map((p, i) => ({ p, view: viewOf(p), name: t('Extra photo {n}', { n: i + 1 }) }))].filter((s) => s.view);
  }
  // Fit: how far the marked corners are from where the measured room puts them.
  const grade = (e) => (e < 0.006 ? 'good' : e < 0.018 ? 'fair' : 'poor');
  const fitText = { good: () => t('The lines fit the room.'), fair: () => t('Close. Move the points until the white lines run along the edges of the room.'), poor: () => t('The lines do not fit yet. Check the corners, then the room size.') };
  const valid = (m) => m && m.w >= 0.8 && m.l >= 0.8 && m.h >= 1.6 && m.w <= 30 && m.l <= 30 && m.h <= 12;

  // ---- setup ----------------------------------------------------------------------------------
  async function add(files, at) {
    if (S.error) { S.error = ''; draw(); }
    const method = S.method, free = WALLS.filter((w) => !S.photos[w]).length + MORE - S.extras.length, list = [...files].slice(0, method === 'pano' ? 1 : Math.max(at && WALLS.includes(at) ? 1 : 0, free)); let slot = at, first = null;
    opening += list.length; const slow = setTimeout(() => { late = true; if (!closed) draw(); }, 250); // most photos open sooner than this and need no notice
    // A computer opens the next photos while this one is still opening. A phone has no memory to spare for that.
    const ahead = small.matches ? 1 : (navigator.deviceMemory ?? 4) >= 8 ? 3 : 2, opens = [], start = (i) => { if (list[i] && !opens[i]) { opens[i] = openPhoto(list[i], method === 'pano' ? (small.matches ? 4096 : 6144) : small.matches && S.extras.length + list.length > 4 ? 2000 : 2800); opens[i].catch(() => {}); } return opens[i]; };
    for (const i of list.keys()) {
      try {
        for (let k = 0; k < ahead; k++) start(i + k); const p = await start(i); opens[i] = true; if (closed) return;
        if (method === 'pano') {
          if (p.aspect < 1.9 || p.aspect > 2.1) throw new Error(t('A 360° photo is exactly twice as wide as it is tall. This one is not. Use the four-photo way instead.'));
          S.pano = { canvas: p.canvas, corners: [0.14, 0.38, 0.62, 0.86].map((u) => ({ u, top: 0.34, bottom: 0.64 })), marked: false }; first = 'pano';
        } else {
          if (p.aspect > 1.9 && p.aspect < 2.1) throw new Error(t('This looks like a 360° photo. Switch to “One 360° photo” above.'));
          slot ??= WALLS.find((w) => !S.photos[w]) ?? 'more'; const photo = { key: ++serial, canvas: p.canvas, aspect: p.aspect, exif: p.focal, focal: null, corners: START.map((c) => [...c]), marked: false, touched: false, auto: false };
          if (slot === 'more') S.extras.push(photo); else S.photos[slot] = photo;
          first ??= slot; slot = undefined;
        }
      } catch (e) { S.error = e.message; }
      opening--; if (opening && late) draw();
    }
    clearTimeout(slow); if (closed) return; if (!opening) late = false;
    if (method === 'photos' && files.length > list.length) S.error = t('A room takes up to {n} photos. The others were left out.', { n: 4 + MORE });
    // Someone who moved on while a photo was opening is not pulled away from what they are doing.
    if (method === 'photos' && first) scan();
    if (first === 'pano' && S.screen === 'setup' && S.method === method) mark(first); else draw();
  }

  // ---- finding the corners ----------------------------------------------------------------------
  // All photos are looked at together, so that every new photo helps the others. The owner may already be marking meanwhile.
  function scan() {
    const photos = [...WALLS.filter((k) => S.photos[k]).map((k) => S.photos[k]), ...S.extras];
    if (S.scan && S.scan.photos.length === photos.length && photos.every((p) => S.scan.photos.includes(p)) && S.scan.state !== 'failed') return S.scan.done;
    const before = S.scan?.state === 'busy' ? S.scan : null; before?.end();
    if (!photos.length) { scout?.terminate(); scout = null; S.scan = S.found = null; if (!S.shape?.own) S.shape = null; return undefined; }
    const job = { photos, id: ++scans, state: 'busy', step: before?.step ?? 'model', part: before?.part ?? 0, size: before?.size }; job.done = new Promise((r) => { job.end = () => { if (S.scan === job) risk.clear(); r(); }; }); S.scan = job;
    const fail = (why) => { if (S.scan !== job) return job.end(); console.warn('scan:', why); scout?.terminate(); scout = null; job.state = 'failed'; if (!closed) draw(); return job.end(); };
    job.fail = fail; if (fell) { job.state = 'failed'; job.end(); return job.done; }
    risk.set();
    (async () => {
      const send = await Promise.all(photos.map(async (p) => { const k = Math.min(1, 1400 / p.canvas.width); return { bitmap: await createImageBitmap(p.canvas, { resizeWidth: Math.round(p.canvas.width * k), resizeHeight: Math.round(p.canvas.height * k), resizeQuality: 'high' }), focal: p.exif, key: p.key }; }));
      if (S.scan !== job || closed) return;
      scout ??= new Worker(new URL('../recon/worker.js', import.meta.url), { type: 'module' });
      scout.onerror = (e) => S.scan?.fail?.(e.message);
      scout.onmessage = ({ data }) => {
        if (S.scan?.id !== data.id || S.scan.state !== 'busy') return; // about photos that are no longer there
        const job = S.scan;
        if (data.step) { Object.assign(job, data); if (S.screen === 'build') { S.step = data; drawStep(); } else sayScan(); return; }
        if (!data.scanned) return job.fail(data.why);
        settle(job, data.scanned); job.end();
      };
      scout.postMessage({ photos: send, id: job.id, careful: small.matches }, send.map((s) => s.bitmap));
    })().catch(fail);
    return job.done;
  }
  function settle(job, scan) {
    job.photos.forEach((p, i) => { p.seen = scan.photos[i].seen; p.facing = scan.photos[i].facing ?? null; p.look = scan.photos[i].look; p.view = null; });
    job.state = scan.dims ? 'done' : 'none'; S.found = null; if (!S.shape?.own) S.shape = null;
    if (scan.dims) {
      const r = arrange(job.photos, { walls: S.photos, extras: S.extras }, scan, (p) => p.touched);
      S.photos = r.walls; S.extras = r.extras; S.found = r.found; job.twins = r.twins; job.shaped = !!r.points; if (!S.shape?.own) S.shape = r.points && { points: r.points };
      // Photos the owner has put on walls themselves stay there; what was found is used as far as both agree.
      job.photos.forEach((p, i) => { p.view = r.views[i] ?? null; if (!p.touched && r.right[i] && scan.photos[i].corners) Object.assign(p, { corners: scan.photos[i].corners, marked: true, auto: true }); });
    }
    if (S.screen === 'mark' && S.wall !== 'pano') { const p = S.photos[S.wall]; if (!p) S.screen = 'setup'; if (!p?.touched) shown = null; }
    if (!closed && S.screen !== 'build') draw();
  }
  const scanText = () => {
    const s = S.scan, w = (k) => k.toUpperCase();
    if (s.state === 'busy') return s.step === 'model' ? (s.part ? `${t('Getting the depth model')}: ${Math.round(s.part * 100)}%${s.size ? ` ${t('of {n} MB', { n: Math.round(s.size / 1e6) })}` : ''}` : t('Getting the depth model')) : t('Looking for the corners of the walls');
    if (s.twins) return t('Photos {a} show the same wall. Take one photo of every wall.', { a: s.twins.map(w).join(', ') });
    if (s.state === 'done' && s.shaped) return t('The corners were found, and the room is not a plain rectangle. Check its shape.');
    return { done: t('The corners were found. Open a photo to check them.'), none: t('The corners could not be found in these photos. Mark them yourself.'), failed: t('The corners could not be looked for on this device. Mark them yourself.') }[s.state];
  };
  let said = ''; const sayScan = () => { const now = scanText(); if (now !== said && S.screen === 'setup') { said = now; draw(); } };
  async function sample() {
    S.error = '';
    try {
      const spec = await fetch('demo/photos/photos.json').then((r) => r.json()); S.height = spec.height;
      const get = async (f) => openPhoto(await fetch(`demo/photos/${f}`).then((r) => { if (!r.ok) throw new Error(); return r.blob(); }), 6144);
      if (S.method === 'pano') { const p = await get('360.jpg'); S.pano = { canvas: p.canvas, corners: spec.pano.map(([u, top, bottom]) => ({ u, top, bottom })), marked: true }; } else {
        S.w = S.l = S.shape = null; S.extras = [];
        await Promise.all(WALLS.map(async (k) => { const p = await get(`${k}.jpg`); S.photos[k] = { key: ++serial, canvas: p.canvas, aspect: p.aspect, exif: p.focal, focal: null, corners: spec.corners[k], marked: true, touched: true, auto: false }; }));
        scan();
      }
    } catch { S.error = t('The sample photos did not load. Try again.'); }
    draw();
  }
  const drop = (at) => ({ over: (e) => { e.preventDefault(); e.currentTarget.classList.add('over'); }, out: (e) => e.currentTarget.classList.remove('over'), drop: (e) => { e.preventDefault(); e.currentTarget.classList.remove('over'); add(e.dataTransfer.files, at); } });
  const picker = (at, many) => html`<input type="file" accept="image/*,.heic,.heif" ?multiple=${many} @change=${(e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) add(f, at); }} />`;
  const thumb = (p) => { p.thumb ??= (() => { const c = document.createElement('canvas'), s = 480 / p.canvas.width; c.width = 480; c.height = Math.round(p.canvas.height * s); c.getContext('2d').drawImage(p.canvas, 0, 0, c.width, c.height); return c; })(); return p.thumb; };

  function slot(k) {
    const p = S.photos[k], d = drop(k), name = t('Wall {w}', { w: k.toUpperCase() });
    if (!p) return html`<label class="slot empty" style="grid-area:${k}" @dragover=${d.over} @dragleave=${d.out} @drop=${d.drop}>${picker(k, false)}${icon('photo')}<b>${name}</b><span>${{ a: t('Any wall you like'), b: t('Turn right'), c: t('Turn right again'), d: t('And once more') }[k]}</span></label>`;
    const g = p.marked && !p.auto ? grade(pose(k).error) : null, wait = !p.marked && S.scan?.state === 'busy', lines = p.auto && p.view ? overlay(p, k) : null;
    return html`<div class="slot" style="grid-area:${k}" @dragover=${d.over} @dragleave=${d.out} @drop=${d.drop}>
      <button class="pic" @click=${() => mark(k)} aria-label="${name}: ${t('adjust the corners')}">${thumb(p)}<svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true"><polygon class=${lines ? 'soft' : ''} points=${p.corners.map((c) => c.join()).join(' ')} vector-effect="non-scaling-stroke" />${lines}</svg></button>
      <p><b>${name}</b><span class="fit" data-g=${g ?? (p.auto ? 'good' : wait ? 'wait' : 'none')}>${g ? { good: t('Fits'), fair: t('Nearly fits'), poor: t('Does not fit') }[g] : p.auto ? t('Corners found') : wait ? t('Looking…') : t('Mark the corners')}</span>
        <button class="x" aria-label="${t('Remove the photo of wall {w}', { w: k.toUpperCase() })}" @click=${() => { delete S.photos[k]; if (S.extras.length) S.photos[k] = S.extras.shift(); scan(); draw(); }}>${icon('trash')}</button></p></div>`;
  }
  const overlay = (p, k) => { const r = room(), v = r && viewOf(p, k); return v ? svg`<path d=${roomPath(moved(v, r.shift), r.dims)} vector-effect="non-scaling-stroke" />` : null; };
  // Photos beyond the four walls.
  function more() {
    const full = S.extras.length >= MORE, busy = S.scan?.state === 'busy', d = drop('more');
    return html`<section class="more"><h3>${t('More photos, better quality')} <small class="num">${S.extras.length} / ${MORE}</small></h3><p>${t('Take them from the corners and from the middle, towards what the four photos do not show. They sharpen the shape and fill in what furniture hides.')}</p>
      <div class="strip">${S.extras.map((p, i) => { const name = t('Extra photo {n}', { n: i + 1 }), g = p.view ? 'good' : busy ? 'wait' : 'poor'; return html`<div class="slot"><div class="pic" style="aspect-ratio:${p.aspect}">${thumb(p)}<svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">${p.view ? overlay(p) : nothing}</svg></div>
        <p><span class="fit" data-g=${g}>${{ good: t('In use'), wait: t('Looking…'), poor: S.scan?.state === 'done' ? t('Not used, its place was not found') : t('Not used') }[g]}</span><button class="x" aria-label="${t('Remove')}: ${name}" @click=${() => { S.extras.splice(i, 1); scan(); draw(); }}>${icon('trash')}</button></p></div>`; })}
        ${full ? nothing : html`<label class="slot empty" @dragover=${d.over} @dragleave=${d.out} @drop=${d.drop}>${picker('more', true)}${icon('plus')}<b>${t('Add photos')}</b></label>`}</div></section>`;
  }
  function size(key, label, m, note) {
    const own = S[key] != null, v = m?.[key];
    return html`<label class="size"><span>${label}</span><span class="with"><input inputmode="decimal" .value=${v ? v.toFixed(2) : ''} placeholder="—" @change=${(e) => { const n = parseFloat(e.target.value.replace(',', '.')); if (key === 'height') S.height = n >= 1.6 && n <= 12 ? n : S.height; else S[key] = n >= 0.8 && n <= 30 ? n : null; draw(); }} />${t('m')}</span><small>${note ?? (own ? t('Typed by you') : v ? t('Measured from the photos') : t('Appears after you mark a wall'))}</small></label>`;
  }
  // Only in the iPhone app, on a phone with LiDAR.
  const pick = (method, name, sign) => html`<button aria-pressed=${S.method === method} @click=${() => { S.method = method; S.error = ''; draw(); }}>${icon(sign)}${name}</button>`;
  const lookForScan = () => canScan() && hasScan().then((yes) => { if (!closed && yes !== S.left) { S.left = yes; if (S.screen === 'setup') draw(); } });
  async function walkRound(again = false) {
    S.error = ''; const mine = ++walks;
    try {
      const walk = await takeScan({ lang, again, most: LIMITS.shots, onStep: (part) => { if (closed || mine !== walks) return; S.step = { step: 'walk', part }; if (S.screen !== 'build') { S.screen = 'build'; draw(); } else drawStep(); } });
      if (closed || mine !== walks || !walk) return; S.walk = walk; await build();
    } catch (e) { console.error(e); if (closed || mine !== walks) return; S.screen = 'setup'; S.error = t(e.message); draw(); } finally { lookForScan(); }
  }
  function scanning() {
    return html`<div class="s-body setup lidar"><div class="side"><h2>${t('Scan the room')}</h2>
      <div class="seg-big three" role="group" aria-label=${t('Kind of photos')}>${pick('lidar', t('Scan'), 'cube')}${pick('photos', t('Photos'), 'photo')}${pick('pano', '360°', 'pano')}</div>
      <p>${t('Walk around the room with your phone. It measures the walls and furniture with its laser and takes the photos by itself.')}</p>
      <ul class="tips"><li>${t('Turn on the lights and open the curtains.')}</li><li>${t('One or two minutes are enough for a room.')}</li><li>${t('Mirrors and glass confuse the laser: show it their frames.')}</li></ul>
      ${S.error ? html`<p class="note bad" role="alert">${icon('close')}<span>${S.error}</span></p>` : nothing}</div></div>
      <footer>${S.left ? html`<button class="btn ghost" @click=${() => walkRound(true)}>${t('Use the last scan')}</button>` : nothing}<span class="grow"></span><button class="btn" @click=${() => walkRound()}>${icon('cube')}${t('Start the scan')}</button></footer>`;
  }
  function setup() {
    if (S.method === 'lidar') return scanning();
    const m = measure(), r = room(), missing = WALLS.filter((k) => !S.photos[k]), n = 4 - missing.length, open = WALLS.filter((k) => S.photos[k] && !S.photos[k].marked);
    const ready = S.method === 'pano' ? S.pano?.marked && valid(m) : !missing.length && !open.length && valid(m);
    const d = r?.dims ?? { w: m?.w ?? 4, l: m?.l ?? 4.6, h: 1 }, k = 118 / Math.max(d.w, d.l), plan = outlineOf(d).map(([x, z]) => `${((x - d.w / 2) * k).toFixed(1)},${((z - d.l / 2) * k).toFixed(1)}`).join(' ');
    const shaping = ready && r ? html`<button class="btn ghost small" @click=${() => { S.screen = 'shape'; draw(); }}>${icon('edit')}${t('Shape of the room')}</button>` : nothing;
    return html`
      <div class="s-body setup">
        <div class="side">
          <h2>${t('Add photos of the room')}</h2>
          <div class="seg-big ${canScan() ? 'three' : ''}" role="group" aria-label=${t('Kind of photos')}>${canScan() ? html`${pick('lidar', t('Scan'), 'cube')}${pick('photos', t('Photos'), 'photo')}${pick('pano', '360°', 'pano')}` : html`${pick('photos', t('Photos of the walls'), 'photo')}${pick('pano', t('One 360° photo'), 'pano')}`}</div>
          ${S.method === 'photos' ? html`<ul class="tips"><li>${t('Stand with your back to the opposite wall, so the whole wall fits in the picture.')}</li><li>${t('Use the wide lens (0.5×) if the corners do not fit.')}</li><li>${t('Turn on the lights and open the curtains.')}</li><li>${t('HEIC photos from an iPhone work as they are.')}</li></ul>`
          : html`<ul class="tips"><li>${t('Take it from the middle of the room with a 360° camera or a phone app that makes full spheres.')}</li><li>${t('The room is measured from this one photo.')}</li></ul>`}
          <div class="sizes">${size('height', t('Ceiling height'), { height: S.height }, t('The only thing you need to measure'))}${S.method === 'photos' ? html`${size('w', t('Width, walls A and C'), m)}${size('l', t('Length, walls B and D'), m)}` : nothing}</div>
          ${S.error ? html`<p class="note bad" role="alert">${icon('close')}<span>${S.error}</span></p>` : nothing}
          ${S.method === 'photos' && S.scan ? html`<p class="note scan ${S.scan.twins || ['none', 'failed'].includes(S.scan.state) ? 'bad' : S.scan.state === 'busy' ? 'busy' : ''}" role="status">${icon(S.scan.state === 'busy' ? 'spin' : S.scan.state === 'done' && !S.scan.twins ? 'check' : 'photo')}<span>${scanText()}</span></p>` : nothing}
          ${S.method === 'photos' && n && missing.length ? html`<p class="note">${icon('photo')}<span>${t('Every wall needs its own photo. Still missing: {a}.', { a: missing.map((k) => k.toUpperCase()).join(', ') })}</span></p>` : nothing}
        </div>
        ${S.method === 'photos' ? html`<div class="sheets"><div class="net">${WALLS.map(slot)}
          <div class="mid"><svg viewBox="-75 -75 150 150" role="img" aria-label=${t('Floor plan')}><polygon points=${plan} /></svg><p class="num">${r ? `${metres(d.w)} × ${metres(d.l)} ${t('m')}, ${metres(floorArea(d))} ${t('m²')}` : t('Your room')}</p>${shaping}
            ${n < 4 ? html`<label class="btn small many">${picker(undefined, true)}${n ? t('Add more photos') : t('Choose photos')}</label>` : nothing}</div></div>${n ? more() : nothing}</div>`
        : html`<div class="pano-slot">${S.pano ? html`<button class="pic" @click=${() => mark('pano')} aria-label=${t('adjust the corners')}>${panoThumb()}</button><p><b class="num">${valid(m) ? `${metres(m.w)} × ${metres(m.l)} × ${metres(m.h)} ${t('m')}` : t('Mark the corners')}</b><button class="btn ghost small" @click=${() => mark('pano')}>${t('Adjust the corners')}</button>${shaping}<label class="btn ghost small">${picker(undefined, false)}${t('Another photo')}</label></p>`
          : html`<label class="slot empty" @dragover=${drop().over} @dragleave=${drop().out} @drop=${drop().drop}>${picker(undefined, false)}${icon('pano')}<b>${t('Choose a 360° photo')}</b><span>${t('or drop it here')}</span></label>`}</div>`}
      </div>
      <footer>${late ? html`<p class="opening" role="status">${icon('spin')}${t('Photos being opened: {n}', { n: opening })}</p>` : DEMO ? html`<button class="btn ghost" @click=${sample}>${t('Try with sample photos')}</button>` : nothing}<span class="grow"></span>
        ${late ? nothing : open.length ? html`<button class="btn" @click=${() => mark(open[0])}>${t('Mark wall {w}', { w: open[0].toUpperCase() })}</button>` : html`<button class="btn" ?disabled=${!ready} @click=${build}>${icon('cube')}${t('Build the room')}</button>`}</footer>`;
  }
  const panoThumb = () => { S.pano.thumb ??= (() => { const c = document.createElement('canvas'); c.width = 1400; c.height = 700; c.getContext('2d').drawImage(S.pano.canvas, 0, 0, 1400, 700); return c; })(); return S.pano.thumb; };

  // ---- marking --------------------------------------------------------------------------------
  function mark(k) { S.wall = k; S.screen = 'mark'; draw(); }
  function marking() {
    const k = S.wall, pano = k === 'pano', p = pano ? S.pano : S.photos[k];
    const rest = pano ? [] : WALLS.filter((w) => w !== k && S.photos[w] && !S.photos[w].marked);
    const done = () => { p.marked = true; if (rest.length) mark(rest[0]); else { S.screen = 'setup'; draw(); } };
    return html`<div class="s-body mark">
        <div class="head"><h2>${pano ? t('Drag the points onto the four corners of the room') : t('Drag the points onto the corners of wall {w}', { w: k.toUpperCase() })}</h2><p>${pano ? t('Each line is one corner of the room: top point at the ceiling, bottom point at the floor. Start with the left edge of any wall.') : t('Top points where the wall meets the ceiling, bottom points where it meets the floor. A corner may lie outside the picture.')}</p></div>
        <div class="canvas-host ${pano ? 'wide' : ''}"><div></div></div>
        <div class="under"><p class="fit-line" role="status"></p>
          ${pano ? nothing : html`<label class="lens"><span>${t('Lens')}</span><input type="range" min="10" max="60" step="0.5" @input=${(e) => { p.focal = focalFrom(+e.target.value, p.aspect); p.touched = true; p.auto = false; marker.draw(); }} /><output class="num"></output><button class="text" type="button" @click=${() => { p.focal = null; marker.draw(); }}>${t('Automatic')}</button></label>`}</div>
      </div>
      <footer><button class="btn ghost" @click=${() => { S.screen = 'setup'; draw(); }}>${icon('back')}${t('All photos')}</button><span class="grow"></span><button class="btn" @click=${done}>${icon('check')}${rest.length ? t('Next: wall {w}', { w: rest[0].toUpperCase() }) : t('Done')}</button></footer>`;
  }
  function startMarker() {
    const host = box.querySelector('.canvas-host > div'), k = S.wall, line = box.querySelector('.fit-line');
    const say = (g, extra) => { line.dataset.g = g; line.textContent = [fitText[g](), extra].filter(Boolean).join(' '); };
    if (k === 'pano') {
      const p = S.pano, pts = p.corners.flatMap((c, i) => [{ x: c.u, y: c.top, pair: i * 2 + 1, label: t('Corner {n}, ceiling', { n: i + 1 }) }, { x: c.u, y: c.bottom, pair: i * 2, label: t('Corner {n}, floor', { n: i + 1 }) }]);
      pts.forEach((q) => { q.x = ((q.x % 1) + 1) % 1; });
      marker = new Marker(host, { canvas: p.canvas, points: pts, padX: 0, padY: 0, minWidth: Math.min(720, innerHeight * 0.76), onChange: () => { p.corners = [0, 1, 2, 3].map((i) => ({ u: pts[i * 2].x, top: pts[i * 2].y, bottom: pts[i * 2 + 1].y })); p.thumb = null; }, draw: (c, px) => {
        // The order is left to right, wherever the first wall begins.
        const sorted = unwrap(p.corners); let m = null; try { m = { ...measureAs(sorted) }; } catch { /* points on top of each other */ }
        c.lineWidth = 1.5; c.strokeStyle = 'rgba(255,255,255,.65)'; for (const q of p.corners) { c.beginPath(); c.moveTo(...px([q.u, q.top])); c.lineTo(...px([q.u, q.bottom])); c.stroke(); }
        if (valid(m)) { drawRoom(c, m.view, m, px, { color: 'rgba(5,14,38,.55)', width: 5 }); drawRoom(c, m.view, m, px, { width: 2 }); say(grade(m.error * 0.4), `${metres(m.w)} × ${metres(m.l)} × ${metres(m.h)} ${t('m')}`); } else say('poor');
      } });
      return;
    }
    const p = S.photos[k], pts = p.corners.map(([x, y], i) => ({ x, y, label: [t('Top left corner'), t('Top right corner'), t('Bottom right corner'), t('Bottom left corner')][i] }));
    const range = box.querySelector('.lens input'), out = box.querySelector('.lens output');
    marker = new Marker(host, { canvas: p.canvas, points: pts, onChange: () => { p.corners = pts.map((q) => [q.x, q.y]); p.touched = true; p.auto = false; }, draw: (c, px) => {
      const s = pose(k), ok = s.dims.w && convex(p.corners);
      c.fillStyle = 'rgba(47,91,208,.2)'; c.beginPath(); p.corners.forEach((q, i) => (i ? c.lineTo(...px(q)) : c.moveTo(...px(q)))); c.closePath(); c.fill();
      if (ok) {
        // The lines always start in the points. Their direction comes from the straight edges of the photo, if those were found.
        const own = p.facing && !p.focal && p.look !== undefined, look = own ? { ...p.facing, turned: p.facing.yaw - (p.look * Math.PI) / 2 } : { ...s.view, turned: s.view.yaw - (WALLS.indexOf(k) * Math.PI) / 2 };
        drawFrame(c, p.corners, { ...look, aspect: p.aspect }, px, { color: 'rgba(5,14,38,.55)', width: 5 }); drawFrame(c, p.corners, { ...look, aspect: p.aspect }, px, { width: 2 }); say(grade(s.error)); } else { line.dataset.g = 'poor'; line.textContent = t('The points are crossed. Put each one on its own corner.'); }
      const mm = lensMm(lensOf(p) ?? s.focal, p.aspect); range.value = mm; out.textContent = `${Math.round(mm)} mm${p.focal ? '' : p.exif ? `, ${t('from the photo')}` : `, ${t('estimated')}`}`;
    } });
  }
  const measureAs = (corners) => { const keep = S.pano.corners; S.pano.corners = corners; try { return measure(); } finally { S.pano.corners = keep; } };

  // ---- shape ------------------------------------------------------------------------------------
  function shaping() {
    const shots = shotsOf(), sel = S.sel, pts = shaper?.points ?? [];
    const act = (f) => () => { if (!f()) toast(t('There is no space for that here.'), 'bad'); };
    return html`<div class="s-body shape">
        <div class="head"><h2>${t('Shape of the room')}</h2><p>${t('Slide walls and corners until the lines follow the edges in your photos. Add columns, niches and steps where the room has them.')}</p></div>
        <div class="desk-2"><div class="plan-side"><div class="shaper-host"></div>
          <div class="tools-row">${sel?.kind === 'wall' ? html`<button class="btn small" @click=${act(() => shaper.bump(sel.i))}>${icon('plus')}${t('Column or niche in this wall')}</button>`
          : sel?.kind === 'corner' ? html`<button class="btn small" @click=${act(() => shaper.notch(sel.i))}>${icon('plus')}${t('Step in this corner')}</button><button class="btn ghost small" @click=${act(() => shaper.notch(sel.i, true))}>${t('Cut it off')}</button>${pts.length > 4 ? html`<button class="btn ghost small" @click=${act(() => shaper.remove(sel.i))}>${icon('trash')}${t('Remove')}</button>` : nothing}`
          : html`<p class="muted">${t('Choose a wall or a corner.')}</p>`}</div>
          <p class="num size-line"></p></div>
          <div class="views">${shots.map(({ p, name }) => html`<figure><div class="pic" style="aspect-ratio:${(p.canvas.width / p.canvas.height).toFixed(4)}">${copyOf(p)}<svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true"><path class="under" vector-effect="non-scaling-stroke" /><path vector-effect="non-scaling-stroke" /></svg></div><figcaption>${name}</figcaption></figure>`)}</div></div>
      </div>
      <footer><button class="btn ghost" @click=${() => { S.shape = S.before; S.screen = 'setup'; draw(); }}>${t('Cancel')}</button><button class="btn ghost" @click=${() => { S.shape = { points: [[0, 0], [1, 0], [1, 1], [0, 1]], own: true }; S.sel = null; shaper.set(startShape()); shaped(); draw(); }}>${t('Plain rectangle')}</button><span class="grow"></span><button class="btn" @click=${() => { S.screen = 'setup'; draw(); }}>${icon('check')}${t('Done')}</button></footer>`;
  }
  // The strip needs its own copies: a canvas can only be in one place.
  const copyOf = (p) => { p.copy ??= (() => { const c = document.createElement('canvas'), k = Math.min(1, 900 / p.canvas.width); c.width = Math.round(p.canvas.width * k); c.height = Math.round(p.canvas.height * k); const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(p.canvas, 0, 0, c.width, c.height); return c; })(); return p.copy; };
  const startShape = () => { const m = measure(); return (S.shape?.points ?? [[0, 0], [1, 0], [1, 1], [0, 1]]).map(([x, z]) => [x * m.w, z * m.l]); };
  // The lines over the photos and the sizes follow every movement.
  function shaped() {
    const r = room(); if (!r) return; const shots = shotsOf();
    box.querySelectorAll('.views svg').forEach((s, i) => { const d = shots[i] ? roomPath(moved(shots[i].view, r.shift), r.dims) : ''; for (const q of s.children) q.setAttribute('d', d); });
    box.querySelector('.size-line').textContent = `${metres(r.dims.w)} × ${metres(r.dims.l)} × ${metres(r.dims.h)} ${t('m')}, ${metres(floorArea(r.dims))} ${t('m²')}`;
  }
  function startShaper() {
    const m = measure(); S.before = S.shape; S.sel = null;
    shaper = new Shaper(box.querySelector('.shaper-host'), {
      points: startShape(), cams: shotsOf().map(({ view, name }) => ({ x: view.pos[0], z: view.pos[2], yaw: view.yaw ?? 0, name })),
      names: { plan: t('Floor plan'), wall: (n, d) => t('Wall {n}, {d} m. Arrow keys slide it.', { n, d }), corner: (n) => t('Corner {n}. Arrow keys move it.', { n }) },
      onChange: (p) => { S.shape = { points: p.map(([x, z]) => [x / m.w, z / m.l]), own: true }; shaped(); }, onPick: (sel) => { S.sel = sel; draw(); },
    }); shaped();
  }

  // ---- building -------------------------------------------------------------------------------
  const steps = () => (S.method === 'lidar' ? ['walk', 'surfaces', 'furniture', 'packing'] : ['model', 'depth', 'surfaces', 'furniture', 'packing']);
  async function build() {
    if (S.method === 'photos') {
      S.screen = 'build'; S.step = { step: S.scan?.step ?? 'model', part: S.scan?.part ?? 0 }; S.error = ''; draw();
      await scan(); if (closed || S.screen !== 'build') return; // stopped meanwhile
      scout?.terminate(); scout = null; // its memory is needed now
    }
    if (S.method === 'photos' && WALLS.some((k) => !S.photos[k]?.marked)) { S.screen = 'setup'; draw(); return; } // the search has just found out that two photos show the same wall
    if (S.method === 'pano') S.pano.corners = unwrap(S.pano.corners);
    const { dims, shift } = room(), shots = shotsOf().map(({ p, view }) => ({ canvas: p.canvas, view: moved(view, shift), seen: p.seen, extra: p.extra }));
    // More photos, but not more memory: all of them together keep to one size.
    const scale = Math.min(1, Math.sqrt(PIXELS / shots.reduce((n, s) => n + s.canvas.width * s.canvas.height, 0)));
    const blind = S.method === 'photos' && !shots.some((s) => s.seen);
    S.screen = 'build'; S.step = { step: S.method === 'pano' ? 'model' : 'surfaces', part: 0 }; S.error = ''; draw();
    const send = await Promise.all(shots.map(async ({ canvas, view, seen, extra }) => ({ extra, bitmap: await (scale < 1 && S.method !== 'pano' && !extra ? createImageBitmap(canvas, { resizeWidth: Math.round(canvas.width * scale), resizeHeight: Math.round(canvas.height * scale), resizeQuality: 'high' }) : createImageBitmap(canvas)), view: JSON.parse(JSON.stringify(view)), seen })));
    worker?.terminate(); worker = new Worker(new URL('../recon/worker.js', import.meta.url), { type: 'module' });
    const fail = (why) => { console.error(why); worker?.terminate(); worker = null; S.screen = 'setup'; S.error = t('The room could not be built on this device. Close other tabs and try again, or use smaller photos.'); draw(); };
    worker.onerror = (e) => fail(e.message);
    worker.onmessage = ({ data }) => {
      if (data.error) return fail(data.error);
      if (data.step) { S.step = data; drawStep(); return; }
      const { glb, extras, plain } = data.done; worker.terminate(); worker = null;
      S.result = { blob: new Blob([glb], { type: 'model/gltf-binary' }), extras, plain: plain || blind, dims: extras.dims }; S.start = S.cover = null; S.screen = 'result'; draw();
    };
    worker.postMessage({ shots: send, dims, furniture: S.method === 'pano', openings: S.method === 'lidar' ? S.walk.openings : undefined }, send.map((s) => s.bitmap));
  }
  const cancel = () => { walks++; worker?.terminate(); worker = null; S.screen = 'setup'; draw(); };
  function building() {
    const names = { walk: t('Taking over the scan'), model: t('Getting the depth model'), depth: t('Measuring depth in the photos'), surfaces: t('Painting walls, floor and ceiling'), furniture: t('Putting furniture in place'), packing: t('Packing the room') };
    const pic = (i) => (S.method === 'lidar' ? html`<i></i>` : S.method === 'pano' ? html`<i style="background-image:url(${S.panoUrl ??= panoThumb().toDataURL('image/jpeg', 0.7)});background-size:400% 100%;background-position:${(i / 3) * 100}% 0"></i>` : S.photos[WALLS[i]] ? html`<i style="background-image:url(${S.photos[WALLS[i]].url ??= thumb(S.photos[WALLS[i]]).toDataURL('image/jpeg', 0.7)})"></i>` : html`<i></i>`);
    return html`<div class="s-body building"><div class="fold" aria-hidden="true"><div>${[0, 1, 2, 3].map(pic)}</div></div>
      <div><h2>${t('Building your room')}</h2><p class="muted">${t('Everything happens on this device. The photos are not sent anywhere yet.')}</p>
      <ol class="steps">${steps().map((s) => html`<li data-step=${s}><span>${names[s]}</span><em class="num"></em></li>`)}</ol></div></div>
      <footer><button class="btn ghost" @click=${cancel}>${t('Stop')}</button></footer>`;
  }
  function drawStep() {
    const STEPS = steps(), { step, part, size } = S.step, at = STEPS.indexOf(step);
    for (const li of box.querySelectorAll('.steps li')) { const i = STEPS.indexOf(li.dataset.step); li.dataset.s = i < at ? 'done' : i === at ? 'now' : ''; li.querySelector('em').textContent = i === at && part ? `${Math.round(part * 100)}%${size ? ` ${t('of {n} MB', { n: Math.round(size / 1e6) })}` : ''}` : ''; }
    box.querySelector('.fold')?.style.setProperty('--f', Math.min(1, (at + (part || 0)) / STEPS.length + 0.12).toFixed(3));
  }

  // ---- result ---------------------------------------------------------------------------------
  function done() {
    const r = S.result;
    const keep = async () => {
      if (S.name.trim().length < 2) { S.nameError = t('Name every room, for example Living room.'); draw(); box.querySelector('[name=room]').focus(); return; }
      if (!S.cover) { if (!stage.walk.room) { toast(t('Opening the room')); return; } await shoot(false); }
      const photos = await Promise.all(shotsOf().filter((s) => !s.p.extra).map((s) => s.p.canvas).map(shrink));
      if (S.method === 'lidar') forgetScan();
      close({ name: S.name.trim(), method: S.method === 'pano' ? 'panorama' : S.method, glb: r.blob, dims: r.dims, coverage: r.extras.coverage, start: S.start, cover: S.cover, photos });
    };
    return html`<div class="s-body result"><div class="host"></div>
      <div class="side"><h2>${t('Walk around and check it')}</h2>
        ${r.plain ? html`<p class="note">${icon('cube')}<span>${t('The depth model could not run here, so this room has walls but no separate furniture. You can keep it or try again later on another device.')}</span></p>` : nothing}
        <p class="muted num">${metres(r.dims.w)} × ${metres(r.dims.l)} × ${metres(r.dims.h)} ${t('m')}, ${metres(floorArea(r.dims))} ${t('m²')}, ${t('{n}% seen in photos', { n: Math.round(r.extras.coverage * 100) })}</p>
        <label class="field ${S.nameError ? 'bad' : ''}"><span>${t('Name of the room')}</span><input name="room" maxlength="40" list="room-names" .value=${S.name} @input=${(e) => { S.name = e.target.value; S.nameError = ''; }} placeholder=${t('Living room')} /><datalist id="room-names">${['Living room', 'Bedroom', 'Kitchen', 'Children’s room', 'Hall', 'Bathroom'].map((n) => t(n)).filter((n) => !taken.includes(n)).map((n) => html`<option value=${n}></option>`)}</datalist><small class="err">${S.nameError ?? ''}</small></label>
        <div class="two"><button class="btn ghost small" @click=${() => { S.start = here(); toast(t('Visitors will start here.')); draw(); }}>${icon('start')}${t('Start here')}</button><button class="btn ghost small" @click=${() => shoot(true)}>${icon('photo')}${t('Take the cover picture')}</button></div>
        <figure class="shot">${S.coverUrl ? html`<img src=${S.coverUrl} alt=${t('Cover picture')} />` : nothing}</figure>
      </div></div>
      <footer><button class="btn ghost" @click=${() => { S.screen = 'setup'; draw(); }}>${icon('back')}${S.method === 'lidar' ? t('Scan again') : t('Change the photos')}</button><span class="grow"></span><button class="btn" @click=${keep}>${icon('check')}${t('Keep this room')}</button></footer>`;
  }
  const here = () => { const p = stage.walk.where; return { x: p.x, z: p.z, yaw: p.yaw }; };
  async function shoot(loud) {
    S.cover = await stage.walk.cover(); S.start ??= here(); if (S.coverUrl) URL.revokeObjectURL(S.coverUrl); S.coverUrl = URL.createObjectURL(S.cover.color);
    if (loud) toast(t('Cover picture taken.')); if (S.screen === 'result') draw();
  }

  // ---- shell ----------------------------------------------------------------------------------
  let shown = null;
  function draw() {
    const fresh = shown !== S.screen + S.wall; shown = S.screen + S.wall;
    if (fresh) { marker?.destroy(); marker = shaper = null; if (S.screen !== 'result') { stage?.destroy(); stage = null; } render(nothing, box); }
    const at = { setup: 0, mark: 0, shape: 0, build: 1, result: 2 }[S.screen];
    render(html`<header><p class="crumbs">${[t('Photos'), t('Build'), t('Check')].map((n, i) => html`<span aria-current=${i === at ? 'step' : nothing}>${n}</span>`)}</p><button class="btn ghost small square" aria-label=${t('Close')} @click=${ask}>${icon('close')}</button></header>
      ${{ setup, mark: marking, shape: shaping, build: building, result: done }[S.screen]()}`, box);
    if (!fresh) return;
    if (S.screen === 'mark') startMarker();
    if (S.screen === 'shape') startShaper();
    if (S.screen === 'build') drawStep();
    if (S.screen === 'result') {
      stage = mountStage(box.querySelector('.host'), { rooms: [{ name: S.name || t('Your room'), blob: S.result.blob, dims: S.result.dims, start: S.start }], wide: false, onReady: () => { if (S.start) return; const w = stage.walk; w.stand(w.bestView()); shoot(false); } });
    }
    box.querySelector('h2')?.setAttribute('tabindex', '-1'); box.querySelector('h2')?.focus({ preventScroll: true }); box.scrollTop = 0;
  }
  async function ask() {
    if ((Object.keys(S.photos).length || S.extras.length || S.pano || S.walk) && !(await confirmBox({ title: t('Close the studio?'), text: t('The photos and corners of this room will be lost.'), yes: t('Close'), no: t('Keep working') }))) return;
    close(null);
  }
  function close(value) {
    closed = true; risk.clear(); marker?.destroy(); worker?.terminate(); scout?.terminate(); stage?.destroy(); if (S.coverUrl) URL.revokeObjectURL(S.coverUrl);
    box.close(); box.remove(); document.documentElement.style.overflow = ''; finish(value);
  }
  box.addEventListener('cancel', (e) => { e.preventDefault(); ask(); });
  document.documentElement.style.overflow = 'hidden'; box.showModal(); draw(); lookForScan();
  return result;
}

// Corners left to right starting from the one marked first: later ones may cross the seam of the picture.
export function unwrap(corners) {
  const first = corners[0], turn = (u) => (((u - first.u) % 1) + 1) % 1;
  return [first, ...corners.slice(1).sort((a, b) => turn(a.u) - turn(b.u))].map((c) => ({ ...c }));
}
export function convex(p) {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const [a, b, c] = [p[i], p[(i + 1) % 4], p[(i + 2) % 4]], z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(z) < 1e-5 || (sign && Math.sign(z) !== sign)) return false;
    sign = Math.sign(z);
  }
  return sign > 0;
}
async function shrink(canvas) {
  const k = Math.min(1, (canvas.width > canvas.height * 1.9 ? 2400 : 1600) / canvas.width), c = Object.assign(document.createElement('canvas'), { width: Math.round(canvas.width * k), height: Math.round(canvas.height * k) });
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(canvas, 0, 0, c.width, c.height);
  return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.82));
}
