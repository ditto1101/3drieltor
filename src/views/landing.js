import '../styles/landing.css';
import { html, render, t, icon, calm } from '../ui.js';
import { api, DEMO } from '../data/api.js';
import { street, driveStreet } from '../fx/street.js';
import { depthCards } from '../fx/depthcard.js';
import { reveal } from '../fx/reveal.js';
import { homeCard } from './card.js';

const ROOM = 'demo/lythwood_room.glb';

// The demo has this room as a listing. On a real server it is only an illustration, so the button leads to the live plan below.
const enter = (text) => (DEMO ? html`<a class="btn" href="#/home/sample1">${icon('walk')}${text}</a>`
  : html`<button class="btn" @click=${() => document.getElementById('s-where').scrollIntoView({ behavior: calm() ? 'auto' : 'smooth' })}>${icon('walk')}${text}</button>`);

export async function mount(root) {
  document.title = t('3drieltor: walk through homes for rent');
  const off = [];
  render(html`
    <section class="hero" id="s-room" aria-label=${t('How photos become a room')}>
      <div class="stage">
        <canvas aria-hidden="true"></canvas>
        <div class="cap first on"><h1>${t('Walk through the home before you visit it')}</h1><p>${t('Owners photograph the walls. The photos fold into a room you can walk around in, and a floor plan always shows where you are standing.')}</p>
          <div class="row">${enter(t('Walk this room'))}<a class="btn ghost" href="#/homes">${t('See homes')}</a></div></div>
        <div class="cap" data-at=".24"><h2>${t('Photos become walls')}</h2><p>${t('Each photo is placed by the corners of the wall in it, so the room keeps its real size.')}</p></div>
        <div class="cap" data-at=".47"><h2>${t('Furniture comes out of the picture')}</h2><p>${t('Depth is measured in every photo. Beds, tables and wardrobes stand where they really are.')}</p></div>
        <div class="cap low" data-at=".84"><h2>${t('And you are inside')}</h2><p>${t('Move with the arrow keys, by touch, or by clicking the floor.')}</p><div class="row">${enter(t('Take over from here'))}</div></div>
        <div class="loading" role="status"><i></i><span>${t('Loading the room')}</span></div>
        <div class="scroll-cue" aria-hidden="true"><span></span></div>
      </div>
    </section>

    <section class="homes-strip" id="s-homes">
      <div class="head"><h2 class="fade-up">${t('Homes you can walk through today')}</h2><a class="btn ghost" href="#/homes">${t('All homes')}</a></div>
      <div class="cards lead" aria-busy="true"></div>
    </section>

    <section class="where" id="s-where">
      <div class="text"><h2 class="fade-up">${t('You always know where you are')}</h2>
        <p class="fade-up" style="--n:1">${t('Click a spot on the plan. The view beside it is what you would see standing there, and the numbers are your distance to each wall in metres.')}</p>
        <canvas class="big-plan" role="img" aria-label=${t('Floor plan')}></canvas><p class="readout num" aria-live="off"></p></div>
      <div class="view-box"><canvas tabindex="0" aria-label=${t('The room from where you stand. Arrow keys move you.')}></canvas></div>
    </section>

    <section class="owners" id="s-owners">
      <div class="inner"><h2 class="fade-up">${t('Renting out a home? Four photos are enough')}</h2>
        <ol>
          <li class="fade-up"><h3>${t('Photograph each wall')}</h3><p>${t('Stand with your back to the opposite wall and take one photo per wall. A few more make the room sharper. A single 360° photo works too.')}</p></li>
          <li class="fade-up" style="--n:1"><h3>${t('Mark the corners')}</h3><p>${t('Drag four points onto the corners of each wall. The room is built in your browser in about a minute.')}</p></li>
          <li class="fade-up" style="--n:2"><h3>${t('Send it for review')}</h3><p>${t('An administrator walks through the room and checks the details. After approval the home appears on the site.')}</p></li>
        </ol>
        <a class="btn fade-up" href="#/propose">${t('Propose a home')}</a></div>
      ${street()}
    </section>
    <footer><p>3drieltor</p><p>${t('Sample rooms are made from photographs by Poly Haven (CC0). Sample listings are invented.')}</p></footer>

    <nav class="page-plan" aria-label=${t('Sections of this page')}>
      <svg viewBox="0 0 176 36" aria-hidden="true"><path d="M2 2h172v32H2zM66 2v10M66 24v10M106 2v10M106 24v10M140 2v10M140 24v10" /></svg><i class="dot"></i>
      <ul>${[['s-room', t('The room')], ['s-homes', t('Homes')], ['s-where', t('Where you are')], ['s-owners', t('For owners')]].map(([id, name]) => html`<li><button data-to=${id}><span>${name}</span></button></li>`)}</ul>
    </nav>`, root);

  off.push(reveal(root));
  hero(root, off); strip(root, off); where(root, off); off.push(driveStreet(root.querySelector('.owners'))); pagePlan(root, off);
  return () => off.forEach((f) => f());
}

function hero(root, off) {
  const box = root.querySelector('.hero'), canvas = box.querySelector('canvas'), caps = [...box.querySelectorAll('.cap')], load = box.querySelector('.loading');
  let scene, dead = false;
  const still = calm();
  if (still) box.classList.add('still');
  const captions = (p) => {
    const at = caps.map((c) => +(c.dataset.at ?? 0)); let on = 0;
    at.forEach((a, i) => { if (p >= a - (i === 3 ? 0.06 : 0.09)) on = i; });
    const gap = [0.115, 0.37, 0.66, 2][on]; caps.forEach((c, i) => c.classList.toggle('on', i === on && p < gap)); box.classList.toggle('begun', p > 0.02);
  };
  // How far the pinned scene has been scrolled, 0 to 1.
  const progress = () => { const r = box.getBoundingClientRect(); return Math.min(1, Math.max(0, -r.top / Math.max(1, r.height - innerHeight))); };
  let raf = 0; const tick = () => { raf ||= requestAnimationFrame(() => { raf = 0; const p = progress(); scene?.set(p); captions(p); }); };
  if (!still) { addEventListener('scroll', tick, { passive: true }); addEventListener('resize', tick); }
  import('../fx/hero.js').then(async ({ Hero }) => {
    if (dead) return;
    scene = new Hero(canvas);
    scene.still = still; await scene.load(ROOM);
    load.classList.add('done'); scene.set(still ? 0.5 : progress());
    if (still) { scene.shown = 0.5; scene.t0 = -1e6; }
  }).catch((e) => { if (dead) return; console.error(e); load.classList.add('done'); box.classList.add('failed'); });
  const io = new IntersectionObserver(([e]) => scene?.show(e.isIntersecting)); io.observe(box);
  off.push(() => { dead = true; removeEventListener('scroll', tick); removeEventListener('resize', tick); cancelAnimationFrame(raf); io.disconnect(); scene?.destroy(); });
}

async function strip(root, off) {
  const box = root.querySelector('.cards.lead');
  try { const homes = await api.homes(); render(homes.length ? homes.slice(0, 5).map((h, i) => homeCard(h, i)) : html`<p class="muted none">${t('No homes have been approved yet. Yours can be the first.')} <a href="#/propose">${t('Propose a home')}</a></p>`, box); } catch { render(html`<p class="muted">${t('Homes did not load. Reload the page to try again.')}</p>`, box); }
  box.removeAttribute('aria-busy'); off.push(depthCards(box), reveal(box));
}

// The plan and the view beside it. Starts only when it scrolls into sight.
function where(root, off) {
  const box = root.querySelector('.where'), read = box.querySelector('.readout'); let walk, dead = false;
  const io = new IntersectionObserver(async ([e]) => {
    if (!e.isIntersecting) return;
    io.disconnect();
    const [{ Walk, loadRoom }, { Plan, whereText, facing }] = await Promise.all([import('../walk/viewer.js'), import('../walk/plan.js')]);
    if (dead) return;
    const plan = new Plan(box.querySelector('.big-plan'), { onPick: (x, z) => walk.walkTo(x, z) });
    walk = new Walk(box.querySelector('.view-box canvas'), { onMove: (m) => { plan.draw(m); read.textContent = `${whereText(m)} · ${t('looking at wall {w}', { w: facing(m.yaw) })}`; }, keysOnFocus: true });
    const room = await loadRoom(ROOM); if (dead) return;
    walk.mode = 'above'; walk.setRoom(room, { x: 1.75, z: 4.1, yaw: 0.42 }); walk.blend = 1;
    const size = () => { plan.setRoom(walk.plan, room.info.dims, Math.min(430, box.querySelector('.text').clientWidth), room.info.openings); walk.report(); };
    size(); addEventListener('resize', size); off.push(() => removeEventListener('resize', size));
    walk.setMode('walk'); box.classList.add('live');
  }, { rootMargin: '25%' });
  io.observe(box);
  off.push(() => { dead = true; io.disconnect(); walk?.destroy(); });
}

// The page itself has a floor plan: each section is a room, the dot is you.
function pagePlan(root, off) {
  const nav = root.querySelector('.page-plan'), dot = nav.querySelector('.dot');
const rooms = { 's-room': [10, 66], 's-homes': [66, 106], 's-where': [106, 140], 's-owners': [140, 166] };
  const list = Object.keys(rooms).map((id) => root.querySelector(`#${id}`)); let raf = 0;
  const draw = () => {
    raf = 0; const mid = innerHeight * 0.5; let cur = list[0];
    for (const s of list) if (s.getBoundingClientRect().top <= mid) cur = s;
    const r = cur.getBoundingClientRect(), k = Math.min(1, Math.max(0, (mid - r.top) / r.height)), [x0, x1] = rooms[cur.id];
    dot.style.setProperty('--x', (x0 + (x1 - x0) * k).toFixed(1));
    for (const b of nav.querySelectorAll('button')) b.toggleAttribute('data-on', b.dataset.to === cur.id);
  };
  const tick = () => { if (!raf) raf = requestAnimationFrame(draw); };
  addEventListener('scroll', tick, { passive: true }); addEventListener('resize', tick); draw();
  nav.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) root.querySelector(`#${b.dataset.to}`).scrollIntoView({ behavior: calm() ? 'auto' : 'smooth' }); });
  off.push(() => { removeEventListener('scroll', tick); removeEventListener('resize', tick); cancelAnimationFrame(raf); });
}
