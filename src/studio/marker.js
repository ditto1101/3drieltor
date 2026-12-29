// A photo with points you drag onto the corners of a wall, a magnifier, and the room drawn over it.
import { outlineOf, rayToRoom } from '../recon/room.js';
import { basis } from '../recon/views.js';

export class Marker {
  /** points: [{x, y, label, pair}] in photo fractions. A pair shares its x (the two ends of a vertical corner). */
  constructor(el, { canvas, points, padX = 0.26, padY = 0.25, maxHeight = () => innerHeight * 0.62, minWidth = 0, onChange, draw }) {
    // A corner may lie far outside the photo. The space around it grows until every point can be seen and held.
    const out = (k) => Math.min(2, Math.max(...points.map((p) => Math.max(-p[k], p[k] - 1))) + 0.06); if (padX) padX = Math.max(padX, out('x')); if (padY) padY = Math.max(padY, out('y'));
    Object.assign(this, { el, photo: canvas, points, padX, padY, maxHeight, minWidth, onChange, paint: draw });
    el.classList.add('marker');
    this.back = el.appendChild(document.createElement('canvas')); this.lines = el.appendChild(document.createElement('canvas'));
    this.loupe = Object.assign(document.createElement('canvas'), { className: 'loupe', width: 300, height: 300 });
    this.knobs = points.map((p, i) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', className: 'knob' }); b.setAttribute('aria-label', p.label); el.append(b);
      b.addEventListener('pointerdown', (e) => this.grab(e, i)); b.addEventListener('keydown', (e) => this.nudge(e, i));
      b.addEventListener('focus', () => { if (b.matches(':focus-visible')) this.magnify(i); }); b.addEventListener('blur', () => this.magnify(-1));
      return b;
    });
    el.append(this.loupe);
    this.sizer = new ResizeObserver(() => this.fit()); this.sizer.observe(el.parentElement); this.fit();
  }
  fit() {
    const room = this.el.parentElement.clientWidth, iw = this.photo.width, ih = this.photo.height; if (!room) return;
    this.s = Math.min(Math.max(room, this.minWidth) / (iw * (1 + 2 * this.padX)), this.maxHeight() / (ih * (1 + 2 * this.padY)));
    this.W = iw * (1 + 2 * this.padX) * this.s; this.H = ih * (1 + 2 * this.padY) * this.s;
    this.el.style.width = `${this.W}px`; this.el.style.height = `${this.H}px`;
    const d = Math.min(devicePixelRatio || 1, 2);
    for (const c of [this.back, this.lines]) { c.width = this.W * d; c.height = this.H * d; c.getContext('2d').setTransform(d, 0, 0, d, 0, 0); }
    const x = this.back.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(this.photo, this.padX * iw * this.s, this.padY * ih * this.s, iw * this.s, ih * this.s);
    this.draw();
  }
  toPx = ([u, v]) => [(u + this.padX) * this.photo.width * this.s, (v + this.padY) * this.photo.height * this.s];
  draw() {
    this.points.forEach((p, i) => { const [x, y] = this.toPx([p.x, p.y]); this.knobs[i].style.translate = `${x}px ${y}px`; });
    const c = this.lines.getContext('2d'); c.clearRect(0, 0, this.W, this.H); this.paint(c, this.toPx);
  }
  move(i, x, y) {
    const p = this.points[i], lim = (v, pad) => Math.min(1 + pad * 0.96, Math.max(-pad * 0.96, v));
    p.x = lim(x, this.padX); p.y = lim(y, this.padY); if (p.pair !== undefined) this.points[p.pair].x = p.x;
    if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.onChange(this.points); this.draw(); this.magnify(i); });
  }
  grab(e, i) {
    e.preventDefault(); const b = this.knobs[i], p = this.points[i], kx = this.photo.width * this.s, ky = this.photo.height * this.s;
    const from = [e.clientX, e.clientY, p.x, p.y]; b.setPointerCapture(e.pointerId); b.classList.add('held'); b.focus({ preventScroll: true }); this.magnify(i);
    const move = (m) => this.move(i, from[2] + (m.clientX - from[0]) / kx, from[3] + (m.clientY - from[1]) / ky);
    const end = () => { b.removeEventListener('pointermove', move); b.classList.remove('held'); this.magnify(-1); };
    b.addEventListener('pointermove', move); b.addEventListener('pointerup', end, { once: true }); b.addEventListener('pointercancel', end, { once: true });
  }
  nudge(e, i) {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return;
    e.preventDefault(); const k = e.shiftKey ? 12 : 1.5, p = this.points[i]; this.move(i, p.x + (d[0] * k) / (this.photo.width * this.s), p.y + (d[1] * k) / (this.photo.height * this.s));
  }
  magnify(i) {
    const L = this.loupe; L.classList.toggle('on', i >= 0); if (i < 0) return;
    const p = this.points[i], c = L.getContext('2d'), iw = this.photo.width, ih = this.photo.height, r = Math.max(24, 46 / this.s / 2);
    c.fillStyle = '#071233'; c.fillRect(0, 0, 300, 300); c.drawImage(this.photo, p.x * iw - r, p.y * ih - r, r * 2, r * 2, 0, 0, 300, 300);
    c.lineWidth = 5; c.strokeStyle = 'rgba(5,14,38,.6)'; for (const col of ['rgba(5,14,38,.6)', '#fff']) { c.strokeStyle = col; c.beginPath(); c.moveTo(150, 96); c.lineTo(150, 204); c.moveTo(96, 150); c.lineTo(204, 150); c.stroke(); c.lineWidth = 2; }
// Beside the point, on the side with more space, so neither the finger nor the corner is covered.
    // A wide photo scrolls sideways on phones: stay inside the part that is on screen.
    const [x, y] = this.toPx([p.x, p.y]), at = (v, size, from = 0) => from + Math.min(size - 160, Math.max(10, v - from + (v - from > size / 2 ? -190 : 40)));
    const host = this.el.parentElement; L.style.left = `${at(x, Math.min(this.W, host.clientWidth), host.scrollLeft)}px`; L.style.top = `${at(y, this.H)}px`;
  }
  destroy() { this.sizer.disconnect(); cancelAnimationFrame(this.raf); this.el.replaceChildren(); }
}

/**
 * A wall drawn exactly through the four points, and the room's edges running from them towards the viewer. Where those four
 * edges go is known from the direction of the camera alone: they all come from one point of the picture.
 */
export function drawFrame(c, corners, { turned, pitch, roll, focal, aspect }, toPx, { color = '#ffffff', width = 2 } = {}) {
  const { f, r, u } = basis(turned, pitch, roll), from = [0.5 - (focal * r[2]) / -f[2], 0.5 + (focal * aspect * u[2]) / -f[2]];
  c.save(); c.lineWidth = width; c.strokeStyle = color; c.lineJoin = 'round'; c.beginPath();
  corners.forEach((p, i) => (i ? c.lineTo(...toPx(p)) : c.moveTo(...toPx(p)))); c.closePath();
  for (const p of corners) { const d = [p[0] - from[0], p[1] - from[1]], n = Math.hypot(...d); if (n < 0.02) continue; c.moveTo(...toPx(p)); c.lineTo(...toPx([p[0] + (d[0] / n) * 3, p[1] + (d[1] / n) * 3])); }
  c.stroke(); c.restore();
}

// The edges of the room as a photo sees them, in parts of the photo: a list of lines, each [[u, v], ...]. Edges behind a
// corner of the room are left out. If these lines follow the real edges, the room is right.
export function roomLines(view, dims) {
  const p = outlineOf(dims), { h } = dims, pano = view.type === 'panorama', out = [], uv = [0, 0, 0], [ex, ey, ez] = view.pos, STEPS = 40;
  const edge = (a, b) => {
    let line = null, last = null;
    for (let k = 0; k <= STEPS; k++) {
      const q = [0, 1, 2].map((i) => a[i] + ((b[i] - a[i]) * k) / STEPS), hidden = dims.outline && rayToRoom([ex, h / 2, ez], [q[0] - ex, 0, q[2] - ez], dims) < 0.985;
      view.project(...q, uv);
      if (hidden || (!pano && (uv[2] < 0.03 * h || Math.abs(uv[0]) > 8 || Math.abs(uv[1]) > 8))) { line = null; continue; }
      if (!line || (pano && Math.abs(last - uv[0]) > 0.5)) out.push((line = [])); line.push([uv[0], uv[1]]); last = uv[0];
    }
  };
  p.forEach(([x, z], i) => { const [a, b] = p[(i + 1) % p.length]; edge([x, 0, z], [a, 0, b]); edge([x, h, z], [a, h, b]); edge([x, 0, z], [x, h, z]); });
  return out.filter((l) => l.length > 1);
}
export function drawRoom(c, view, dims, toPx, { color = '#ffffff', width = 2, dash = [] } = {}) {
  c.save(); c.lineWidth = width; c.strokeStyle = color; c.setLineDash(dash); c.lineJoin = 'round'; c.beginPath();
  for (const l of roomLines(view, dims)) l.forEach((q, i) => (i ? c.lineTo(...toPx(q)) : c.moveTo(...toPx(q))));
  c.stroke(); c.restore();
}
/** The same lines for an <svg viewBox="0 0 1 1"> laid over the photo. */
export const roomPath = (view, dims) => roomLines(view, dims).map((l) => `M${l.map(([u, v]) => `${u.toFixed(4)} ${v.toFixed(4)}`).join('L')}`).join('');
