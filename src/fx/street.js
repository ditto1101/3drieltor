// A night street in three depths. Far away: the TV tower and tiled domes. In the middle: nine-storey
// blocks. In front: courtyard houses and poplars. Windows light up as the section comes in.
import { svg } from 'lit-html';
import { rng } from '../recon/solve.js';

const W = 1600, H = 420;
const box = (x, y, w, h) => `M${x} ${y}h${w}V${H}h${-w}z`;

function far(r) {
  let d = '';
  for (let x = -20; x < W; x += 60 + r() * 50) { const h = 60 + r() * 90; d += box(x, H - h - 60, 46 + r() * 40, h); }
  const tower = `M1176 ${H}l30-190 6-110 4-60 3-60 3 60 4 60 6 110 30 190zM1198 196h42l-7 17h-28zM1205 150h28l-5 12h-18z`;
const dome = (x, s) => `M${x} ${H}v${-128 * s}h${10 * s}c${-16 * s} ${-46 * s} ${8 * s} ${-92 * s} ${52 * s} ${-108 * s}c${44 * s} ${16 * s} ${68 * s} ${62 * s} ${52 * s} ${108 * s}h${10 * s}v${128 * s}zM${x - 44 * s} ${H}v${-158 * s}h${-3 * s}v${-9 * s}h${22 * s}v${9 * s}h${-3 * s}v${158 * s}zM${x + 152 * s} ${H}v${-158 * s}h${-3 * s}v${-9 * s}h${22 * s}v${9 * s}h${-3 * s}v${158 * s}z`;
  return { d: d + tower + dome(250, 1.75) + dome(760, 1.15), lights: [] };
}
function middle(r) {
  let d = ''; const lights = [];
  for (let x = -40; x < W; ) {
    const cols = 5 + Math.floor(r() * 6), floors = 3 + Math.floor(r() * 5), w = cols * 19 + 14, y = H - floors * 23 - 26;
    d += box(x, y, w, floors * 23 + 30) + box(x + w * 0.3, y - 10, 18, 12);
    for (let f = 0; f < floors; f++) for (let c = 0; c < cols; c++) if (r() < 0.42) lights.push([x + 10 + c * 19, y + 10 + f * 23, 10, 12, r()]);
    x += w + 34 + r() * 130;
  }
  return { d, lights };
}
function near(r) {
  let d = ''; const lights = [];
  for (let x = -60; x < W + 40; ) {
    if (r() < 0.42) { // poplar
      const h = 150 + r() * 110, w = 26 + r() * 14; d += `M${x + w / 2} ${H - h}c${w * 0.9} ${h * 0.35} ${w * 0.55} ${h * 0.75} ${w * 0.1} ${h * 0.85}V${H}h-5v${-h * 0.15}c${-w * 0.65} ${-h * 0.1} ${-w * 0.8} ${-h * 0.5} ${5 - w * 0.1} ${-h * 0.85}z`; x += w + 14 + r() * 26; continue;
    }
    const w = 120 + r() * 120, h = 62 + r() * 34, roof = 26 + r() * 22; // house with a pitched roof and a gate wall
    d += `M${x} ${H}V${H - h}h-9l${w * 0.32} ${-roof}h${w * 0.36 + 18}l${w * 0.32} ${roof}h-9V${H - 44}h58V${H}z`;
    const n = Math.max(2, Math.floor(w / 42)); for (let i = 0; i < n; i++) if (r() < 0.8) lights.push([x + 14 + i * ((w - 28) / n), H - h + 15, 19, 24, r()]);
    x += w + 70 + r() * 30;
  }
  return { d, lights };
}

export function street(seed = 11) {
  const layers = [[far, 'far', 0.05], [middle, 'mid', 0.12], [near, 'near', 0.24]].map(([make, name, k]) => ({ ...make(rng(seed + k * 100)), name }));
  return svg`<svg class="street" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMax slice" aria-hidden="true">${layers.map((l) => svg`
    <g class=${`layer ${l.name}`}><path d=${l.d} />${l.lights.map(([x, y, w, h, o]) => svg`<rect x=${x.toFixed(1)} y=${y.toFixed(1)} width=${w} height=${h} style=${`--o:${o.toFixed(2)}`} />`)}</g>`)}</svg>`;
}

// Sets --s (scroll through the element, 0..1) and --mx (pointer, -1..1); the CSS moves the layers.
export function driveStreet(el) {
  const off = new AbortController(); let raf = 0, mx = 0, seen = false;
  const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) tick(); }, { rootMargin: '10%' }); io.observe(el);
  const draw = () => { raf = 0; const r = el.getBoundingClientRect(); el.style.setProperty('--s', Math.min(1, Math.max(0, (innerHeight - r.top) / (innerHeight + r.height))).toFixed(4)); el.style.setProperty('--mx', mx.toFixed(3)); };
  const tick = () => { if (seen && !raf) raf = requestAnimationFrame(draw); };
  addEventListener('scroll', tick, { passive: true, signal: off.signal });
  addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') { mx = (e.clientX / innerWidth) * 2 - 1; tick(); } }, { passive: true, signal: off.signal });
  return () => { off.abort(); io.disconnect(); cancelAnimationFrame(raf); };
}
