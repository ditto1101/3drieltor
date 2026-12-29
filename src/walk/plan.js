// The live floor plan: the room from above, you as a dot, and your distance to all four walls.
import { metres, t } from '../ui.js';
import { outlineOf, insideRoom } from '../recon/room.js';

const YOU = '#ffc53d';

export class Plan {
  constructor(canvas, { onPick } = {}) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d');
    if (onPick) canvas.addEventListener('click', (e) => { const p = this.at(e); if (p) onPick(p.x, p.z); });
  }
  at(e) {
    if (!this.dims) return null;
    const r = this.canvas.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width * this.w - this.pad) / this.k, z = ((e.clientY - r.top) / r.height * this.h - this.pad) / this.k;
    return insideRoom(x, z, this.dims) ? { x, z } : null;
  }
  setRoom(picture, dims, box = 220, openings = []) {
    this.picture = picture; this.dims = dims; this.openings = openings; this.pad = 26;
    this.k = (box - this.pad * 2) / Math.max(dims.w, dims.l * 0.82, 1);
    this.w = dims.w * this.k + this.pad * 2; this.h = dims.l * this.k + this.pad * 2;
    const d = Math.min(devicePixelRatio || 1, 3); this.canvas.width = this.w * d; this.canvas.height = this.h * d;
    this.canvas.style.width = `${this.w}px`; this.canvas.style.aspectRatio = `${this.w} / ${this.h}`; this.ctx.setTransform(d, 0, 0, d, 0, 0);
  }
  draw({ x, z, yaw, toWall, route = [] }) {
    const { ctx: c, k, pad, dims, w, h } = this; if (!dims) return;
    const X = pad + x * k, Z = pad + z * k, R = dims.w * k, B = dims.l * k;
    c.clearRect(0, 0, w, h);
    const room = new Path2D(); outlineOf(dims).forEach(([a, b], i) => room[i ? 'lineTo' : 'moveTo'](pad + a * k, pad + b * k)); room.closePath();
    c.save(); c.clip(room);
    c.fillStyle = '#10265f'; c.fillRect(pad, pad, R, B);
    if (this.picture) { c.globalAlpha = 0.92; c.drawImage(this.picture, pad, pad, R, B); c.globalAlpha = 0.34; c.fillStyle = '#0a1a44'; c.globalCompositeOperation = 'multiply'; c.fillRect(pad, pad, R, B); c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; }
    const g = c.createRadialGradient(X, Z, 0, X, Z, 62); g.addColorStop(0, 'rgba(255,197,61,.75)'); g.addColorStop(1, 'rgba(255,197,61,0)');
    c.fillStyle = g; c.beginPath(); c.moveTo(X, Z); c.arc(X, Z, 62, yaw - Math.PI / 2 - 0.62, yaw - Math.PI / 2 + 0.62); c.fill();
    c.restore();
    c.strokeStyle = '#f1f5ff'; c.lineWidth = 3; c.lineJoin = 'miter'; c.stroke(room);
    // Doors are gaps in the wall, windows a thin line: known when the room was measured with a scanner.
    for (const o of this.openings) { const line = (width, colour) => { c.strokeStyle = colour; c.lineWidth = width; c.beginPath(); c.moveTo(pad + o.a[0] * k, pad + o.a[1] * k); c.lineTo(pad + o.b[0] * k, pad + o.b[1] * k); c.stroke(); }; line(4.5, '#0a1a44'); if (o.kind === 'window') line(1.2, '#8fb0ff'); }
    // Dimension lines, the way a surveyor draws them.
    c.strokeStyle = 'rgba(143,176,255,.8)'; c.lineWidth = 1; c.setLineDash([3, 3]); c.beginPath();
    if (toWall) { c.moveTo(X, Z - toWall.a * k); c.lineTo(X, Z + toWall.c * k); c.moveTo(X - toWall.d * k, Z); c.lineTo(X + toWall.b * k, Z); c.stroke(); } c.setLineDash([]);
    if (route.length) { c.strokeStyle = '#fff'; c.lineWidth = 2; c.beginPath(); c.moveTo(X, Z); for (const [a, b] of route) c.lineTo(pad + a * k, pad + b * k); c.stroke(); }
    c.fillStyle = YOU; c.strokeStyle = '#050e26'; c.lineWidth = 2.5; c.beginPath(); c.arc(X, Z, 6.5, 0, 7); c.fill(); c.stroke();
    if (toWall) {
      c.fillStyle = '#bccbf2'; c.font = '600 11.5px "Golos Text Variable", system-ui, sans-serif'; c.textBaseline = 'middle'; c.textAlign = 'center';
      const cx = Math.min(w - 14, Math.max(14, X)); c.fillText(metres(toWall.a), cx, pad / 2 - 1); c.fillText(metres(toWall.c), cx, h - pad / 2 + 2);
      c.fillText(metres(toWall.d), pad / 2 - 1, Z); c.fillText(metres(toWall.b), w - pad / 2 + 1, Z);
    }
  }
}

export function whereText({ toWall }) {
  const names = { a: t('wall A'), b: t('wall B'), c: t('wall C'), d: t('wall D') };
  const [n, d] = Object.entries(toWall).sort((p, q) => p[1] - q[1])[0];
  return t('{d} m from {wall}', { d: metres(d), wall: names[n] });
}
export const facing = (yaw) => 'ABCD'[((Math.round(yaw / (Math.PI / 2)) % 4) + 4) % 4];
