// The floor plan as something to draw with: walls slide, corners move and snap to right angles, columns, niches, steps and
// cut-off corners are added with one press. Shapes that cannot be a room are never accepted.
import { soundOutline, insideRoom, wallsOf } from '../recon/room.js';
import { metres } from '../ui.js';

const NS = 'http://www.w3.org/2000/svg', SNAP = 0.07, KEY = 0.05, LEAST = 0.12;
const make = (name, attrs = {}) => { const e = document.createElementNS(NS, name); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };

export class Shaper {
  /** points: [[x, z]] in metres. cams: [{ x, z, yaw, name }]. onChange(points), onPick({ kind, i } | null), names: texts for screen readers. */
  constructor(el, { points, cams = [], onChange, onPick, names }) {
    Object.assign(this, { el, points: points.map((p) => [...p]), cams, onChange, onPick, names, sel: null });
    this.svg = make('svg', { class: 'shaper', role: 'group', 'aria-label': names.plan }); el.replaceChildren(this.svg);
    this.svg.addEventListener('pointerdown', (e) => { if (e.target === this.svg || e.target.classList.contains('room')) this.pick(null); });
    this.frame(); this.draw();
  }
  set(points) { this.points = points.map((p) => [...p]); this.sel = null; this.frame(); this.draw(); }
  // The window onto the plan stays still while something is dragged.
  frame() {
    const xs = this.points.map((p) => p[0]), zs = this.points.map((p) => p[1]), x = Math.min(...xs), z = Math.min(...zs), w = Math.max(...xs) - x, l = Math.max(...zs) - z, m = 0.2 * Math.max(w, l) + 0.5;
    this.unit = Math.max(w + 2 * m, l + 2 * m) / 440; this.svg.setAttribute('viewBox', `${x - m} ${z - m} ${w + 2 * m} ${l + 2 * m}`);
  }
  fine(p) { return soundOutline(p, LEAST) && this.cams.every((c) => insideRoom(c.x, c.z, { outline: p })) && p.every((q) => q.every((v) => Math.abs(v) < 40)); }
  /** Takes the new corners over if they make a room. */
  use(p, sel = this.sel) { if (!this.fine(p)) return false; this.points = p; this.sel = sel; this.draw(); this.onChange(p); return true; }
  pick(sel) { this.sel = sel; this.draw(); this.onPick?.(sel); }

  draw() {
    const { points: p, unit: u, svg, sel } = this, n = p.length, keep = document.activeElement?.dataset?.id; svg.replaceChildren();
    svg.append(make('polygon', { class: 'room', points: p.map((q) => q.join()).join(' ') }));
    for (const c of this.cams) { const g = make('g', { class: 'cam', transform: `translate(${c.x} ${c.z}) rotate(${(c.yaw * 180) / Math.PI}) scale(${u})` }); g.append(make('path', { d: 'M0 0L-13 -24L13 -24Z' }), make('circle', { r: 5 })); svg.append(g); }
    wallsOf({ outline: p }).forEach((e, i) => {
      const g = make('g', { class: `wall ${sel?.kind === 'wall' && sel.i === i ? 'on' : ''}`, tabindex: 0, role: 'button', 'data-id': `w${i}`, 'aria-label': this.names.wall(i + 1, metres(e.len)) }), at = { x1: e.x, y1: e.z, x2: e.x + e.dx, y2: e.z + e.dz };
      g.append(make('line', { ...at, class: 'grip', 'stroke-width': 26 * u }), make('line', { ...at, class: 'seen', 'stroke-width': 4 * u }));
      if (e.len > 0.45) { const t = make('text', { x: e.x + e.dx / 2 - e.nx * 17 * u, y: e.z + e.dz / 2 - e.nz * 17 * u, 'font-size': 14 * u }); t.textContent = metres(e.len); g.append(t); }
      this.hold(g, { kind: 'wall', i }); svg.append(g);
    });
    p.forEach(([x, z], i) => { const g = make('g', { class: `corner ${sel?.kind === 'corner' && sel.i === i ? 'on' : ''}`, tabindex: 0, role: 'button', 'data-id': `c${i}`, 'aria-label': this.names.corner(i + 1) }); g.append(make('circle', { cx: x, cy: z, r: 20 * u, class: 'grip' }), make('circle', { cx: x, cy: z, r: 7 * u, class: 'seen', 'stroke-width': 2.5 * u })); this.hold(g, { kind: 'corner', i }); svg.append(g); });
    if (keep) svg.querySelector(`[data-id="${keep}"]`)?.focus({ preventScroll: true });
    this.count = n;
  }
  at(e) { const m = this.svg.getScreenCTM().inverse(); return [e.clientX * m.a + m.e, e.clientY * m.d + m.f]; }
  hold(g, sel) {
    g.addEventListener('focus', () => { if (g.matches(':focus-visible') && (this.sel?.kind !== sel.kind || this.sel.i !== sel.i)) this.pick(sel); });
    g.addEventListener('keydown', (e) => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return; e.preventDefault(); this.move(sel, this.points, d[0] * KEY, d[1] * KEY, false); });
    g.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation(); this.pick(sel); this.svg.querySelector(`[data-id="${sel.kind[0]}${sel.i}"]`)?.focus({ preventScroll: true });
      const from = this.at(e), start = this.points.map((q) => [...q]), id = e.pointerId; this.svg.setPointerCapture(id); this.svg.classList.add('held');
      const move = (m) => { if (m.pointerId !== id) return; const [x, z] = this.at(m); this.move(sel, start, x - from[0], z - from[1], true); };
      const end = () => { this.svg.removeEventListener('pointermove', move); this.svg.removeEventListener('pointerup', end); this.svg.removeEventListener('pointercancel', end); this.svg.classList.remove('held'); this.settle(); };
      this.svg.addEventListener('pointermove', move); this.svg.addEventListener('pointerup', end); this.svg.addEventListener('pointercancel', end);
    });
  }
  // A wall slides at right angles to itself. A corner goes anywhere. Both stop where they line up with a neighbour.
  move(sel, start, dx, dz, snap) {
    const p = start.map((q) => [...q]), n = p.length, i = sel.i, near = (v, list) => { if (!snap) return v; const best = list.reduce((b, q) => (Math.abs(q - v) < Math.abs(b - v) ? q : b), Infinity); return Math.abs(best - v) < SNAP ? best : v; };
    if (sel.kind === 'corner') { const a = p[(i + n - 1) % n], b = p[(i + 1) % n]; p[i] = [near(p[i][0] + dx, [a[0], b[0]]), near(p[i][1] + dz, [a[1], b[1]])]; } else {
      const j = (i + 1) % n, e = wallsOf({ outline: start })[i], flat = Math.abs(e.nx) < 1e-6 ? 1 : Math.abs(e.nz) < 1e-6 ? 0 : -1; let d = dx * e.nx + dz * e.nz;
      if (flat >= 0) { const sign = flat ? e.nz : e.nx, others = p.filter((_, k) => k !== i && k !== j).map((q) => q[flat]); d = (near(p[i][flat] + d * sign, others) - p[i][flat]) * sign; }
      for (const k of [i, j]) p[k] = [p[k][0] + e.nx * d, p[k][1] + e.nz * d];
    }
    return this.use(p);
  }
  // Corners that ended up in the middle of a straight wall disappear.
  settle() {
    const p = this.points, n = p.length, left = p.filter((q, i) => { const a = p[(i + n - 1) % n], b = p[(i + 1) % n]; return Math.abs((q[0] - a[0]) * (b[1] - q[1]) - (q[1] - a[1]) * (b[0] - q[0])) > 1e-4; });
    if (left.length < n && this.use(left, null)) this.onPick?.(null); this.frame(); this.draw();
  }

  /** Adds something that stands out from wall i, or a niche if there is no space for that. */
  bump(i) {
    const p = this.points, e = wallsOf({ outline: p })[i]; if (!e || e.len < 0.7) return false; const d = [e.dx / e.len, e.dz / e.len], w = Math.min(1.2, e.len / 3), s = (e.len - w) / 2, at = (along, deep) => [e.x + d[0] * along + e.nx * deep, e.z + d[1] * along + e.nz * deep];
    return [0.4, 0.2, -0.4, -0.2].some((deep) => this.use([...p.slice(0, i + 1), at(s, 0), at(s, deep), at(s + w, deep), at(s + w, 0), ...p.slice(i + 1)], { kind: 'wall', i: i + 2 })) && this.after();
  }
  /** Turns corner i into a step, or cuts it off. */
  notch(i, slanting = false) {
    const p = this.points, n = p.length, [x, z] = p[i], a = p[(i + n - 1) % n], b = p[(i + 1) % n], la = Math.hypot(a[0] - x, a[1] - z), lb = Math.hypot(b[0] - x, b[1] - z), da = [(a[0] - x) / la, (a[1] - z) / la], db = [(b[0] - x) / lb, (b[1] - z) / lb];
    return [0.9, 0.6, 0.35, 0.2].some((s) => { const u = Math.min(s, la * 0.45), v = Math.min(s, lb * 0.45), one = [x + da[0] * u, z + da[1] * u], two = [x + db[0] * v, z + db[1] * v], mid = [x + da[0] * u + db[0] * v, z + da[1] * u + db[1] * v]; return this.use([...p.slice(0, i), one, ...(slanting ? [] : [mid]), two, ...p.slice(i + 1)], { kind: 'corner', i: slanting ? i : i + 1 }); }) && this.after();
  }
  remove(i) { return this.points.length > 4 && this.use(this.points.filter((_, k) => k !== i), null) && this.after(); }
  after() { this.settle(); this.onPick?.(this.sel); return true; }
}
