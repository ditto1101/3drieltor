// The complete walkthrough: 3D view, floor plan, distances, controls. Used on the home page,
// in the studio and on the review desk.
import '../styles/stage.css';
import { html, render, t, icon, nothing, metres, fileUrl } from '../ui.js';
import { Walk, loadRoom, disposeRoom } from './viewer.js';
import { Plan, whereText, facing } from './plan.js';

/**
 * rooms: [{ name, model | blob, dims, start }]. poster: file id shown while loading.
 * Returns { walk, destroy, open(i) }.
 */
export function mountStage(el, { rooms, poster, wide = true, extra = nothing, onRoom, onReady }) {
  let now = 0, walk, plan, dead = false, token = 0, mode = 'walk';
  const touch = matchMedia('(pointer: coarse)').matches;
  let planOpen = true;
  const draw = () => render(html`
    <div class="stage-3d ${wide ? 'wide' : ''}" data-mode=${mode}>
      <canvas class="scene" tabindex="0" aria-label=${t('3D view of {room}. Arrow keys or W A S D move you, Q and E turn. The floor plan shows your position.', { room: rooms[now].name })}></canvas>
      <img class="poster" alt="" hidden />
      <div class="wait" role="status"><i></i><span>${t('Opening the room')}</span></div>
      <div class="fail" hidden role="alert"><p>${t('The room did not open.')}</p><button class="btn small" @click=${() => open(now)}>${t('Try again')}</button></div>
      ${rooms.length > 1 ? html`<div class="tabs" role="tablist" aria-label=${t('Rooms')}>${rooms.map((r, i) => html`<button role="tab" aria-selected=${i === now} @click=${() => open(i)}>${r.name}</button>`)}</div>` : nothing}
      <div class="plan-box ${planOpen ? '' : 'shut'}">
        <canvas class="plan" role="img" aria-label=${t('Floor plan with your position')}></canvas>
        <p class="spot num"></p>
        <button class="fold" aria-expanded=${planOpen} aria-label=${planOpen ? t('Hide the plan') : t('Show the plan')} @click=${() => { planOpen = !planOpen; draw(); }}>${icon(planOpen ? 'close' : 'start')}</button>
      </div>
      <div class="tools"><div class="seg" role="group" aria-label=${t('View')}><button aria-pressed=${mode === 'walk'} @click=${() => walk?.setMode('walk')}>${icon('walk')}${t('Walk')}</button><button aria-pressed=${mode === 'above'} @click=${() => walk?.setMode('above')}>${icon('cube')}${t('From above')}</button></div>
        ${document.fullscreenEnabled ? html`<button class="tool" aria-label=${t('Full screen')} title=${t('Full screen')} @click=${full}>${icon('full')}</button>` : nothing}${extra}</div>
      ${touch ? html`<div class="stick" aria-hidden="true"><i></i></div>` : nothing}
      <p class="hint">${touch ? t('Drag to look around, tap the floor to walk there') : t('Drag to look around, click the floor to walk there, or use the arrow keys')}</p>
    </div>`, el);
  const $ = (s) => el.querySelector(s);
  const full = () => (document.fullscreenElement ? document.exitFullscreen() : $('.stage-3d').requestFullscreen()).catch(() => {});

  async function open(i) {
    now = i; const mine = ++token, r = rooms[i];
    draw(); onRoom?.(i);
    $('.fail').hidden = true; $('.wait').hidden = false;
    let url, made;
    try {
      url = r.blob ? (made = URL.createObjectURL(r.blob)) : await fileUrl(r.model);
      const room = await loadRoom(url, (p) => { const s = $('.wait span'); if (s && mine === token) s.textContent = `${t('Opening the room')} ${Math.round(p * 100)}%`; });
      if (dead || mine !== token) { disposeRoom(room.group); return; }
      const old = walk.room; walk.setRoom(room, r.start); if (old) disposeRoom(old);
      plan.setRoom(walk.plan, room.info.dims, innerWidth < 700 ? 150 : 230, room.info.openings); walk.report();
      $('.wait').hidden = true; const p = $('.poster'); p.classList.add('gone'); setTimeout(() => { p.hidden = true; }, 700); onReady?.();
    } catch (e) { if (!dead && mine === token) { console.error(e); $('.wait').hidden = true; $('.fail').hidden = false; } } finally { if (made) URL.revokeObjectURL(made); }
  }

  draw();
  if (poster) fileUrl(poster).then((u) => { const p = $('.poster'); if (u && !dead && !walk?.room) { p.src = u; p.hidden = false; } });
  let last = '';
  walk = new Walk($(".scene"), {
    keysOnFocus: !wide,
    onMode: (m) => { mode = m; draw(); },
    onMove: (m) => { plan.draw(m); const s = `${t('Wall {w} ahead', { w: facing(m.yaw) })}, ${whereText(m)}`; if (s !== last) $('.spot').textContent = last = s; $('.spot').dataset.at = `${m.x.toFixed(2)},${m.z.toFixed(2)},${m.yaw.toFixed(2)}`; if (m.route.length || walk.keys.size) $('.hint')?.classList.add('gone'); },
  });
  plan = new Plan($('.plan'), { onPick: (x, z) => { walk.setMode('walk'); walk.walkTo(x, z); } });
  if (touch) stick($('.stick'), (x, y) => walk.setStick(x, y));
  open(0);
  return { get walk() { return walk; }, open, get index() { return now; }, destroy() { dead = true; walk.destroy(); render(nothing, el); } };
}

function stick(el, move) {
  const knob = el.firstElementChild; let id = null;
  const at = (e) => { const r = el.getBoundingClientRect(); let x = (e.clientX - r.left) / r.width * 2 - 1, y = (e.clientY - r.top) / r.height * 2 - 1; const n = Math.hypot(x, y); if (n > 1) { x /= n; y /= n; } knob.style.translate = `${x * 28}px ${y * 28}px`; move(x, y); };
  el.addEventListener('pointerdown', (e) => { id = e.pointerId; el.setPointerCapture(id); at(e); e.preventDefault(); });
  el.addEventListener('pointermove', (e) => { if (e.pointerId === id) at(e); });
  for (const n of ['pointerup', 'pointercancel']) el.addEventListener(n, (e) => { if (e.pointerId === id) { id = null; knob.style.translate = ''; move(0, 0); } });
}
