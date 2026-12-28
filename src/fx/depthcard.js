// Cover pictures with real depth: near things move more than far ones as the pointer passes.
// One WebGL canvas is shared by all cards and moves to whichever card is active.
import { calm, fileUrl } from '../ui.js';

const VERT = 'attribute vec2 p;varying vec2 v;void main(){v=p*.5+.5;gl_Position=vec4(p,0.,1.);}';
// Walks from near to far along the shift and stops at the first surface it meets.
const FRAG = `precision mediump float;varying vec2 v;uniform sampler2D img,dep;uniform vec2 m,fit;uniform float on;
void main(){vec2 uv=(v-.5)*fit*(1.-.05*on)+.5,s=vec2(0.);
for(int i=0;i<18;i++){float k=1.-float(i)/17.;s=m*(k-.45);if(texture2D(dep,uv-s).r>=k-.03)break;}
gl_FragColor=vec4(texture2D(img,uv-s).rgb,1.);}`;

let gl, canvas, prog, loc, active = null, raf = 0;
const cache = new Map();

function setup() {
  canvas = document.createElement('canvas'); canvas.className = 'depth'; canvas.setAttribute('aria-hidden', 'true');
  gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' });
  if (!gl) return false;
  prog = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s); }
  gl.linkProgram(prog); if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.warn(gl.getProgramInfoLog(prog)); return false; }
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.bindAttribLocation(prog, 0, 'p'); gl.vertexAttribPointer(gl.getAttribLocation(prog, 'p'), 2, gl.FLOAT, false, 0, 0);
  loc = Object.fromEntries(['img', 'dep', 'm', 'fit', 'on'].map((n) => [n, gl.getUniformLocation(prog, n)]));
  gl.uniform1i(loc.img, 0); gl.uniform1i(loc.dep, 1); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  return true;
}
const picture = async (id) => { const im = new Image(); im.src = await fileUrl(id); await im.decode(); return im; };
function texture(im) {
  const x = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, x); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, im);
  for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  return x;
}
async function textures(cover, depth) {
  const key = `${cover}|${depth}`;
  if (!cache.has(key)) cache.set(key, Promise.all([picture(cover), picture(depth)]).then(([a, b]) => ({ img: texture(a), dep: texture(b), ratio: a.width / a.height })));
  return cache.get(key);
}

function frame() {
  raf = 0;
  const a = active; if (!a) return;
  a.on += ((a.leaving ? 0 : 1) - a.on) * .14; a.x += (a.tx - a.x) * .12; a.y += (a.ty - a.y) * .12;
  gl.uniform2f(loc.m, a.x * .045 * a.on, -a.y * .035 * a.on); gl.uniform1f(loc.on, a.on);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  if (a.leaving && a.on < .02) { canvas.remove(); active = null; return; }
  if (Math.abs(a.tx - a.x) + Math.abs(a.ty - a.y) > .002 || a.leaving || a.on < .98) raf = requestAnimationFrame(frame);
}
const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };

async function enter(box, tx, ty) {
  const { cover, depthSrc: depth } = box.dataset;
  if (!cover || !depth || (!gl && !setup())) return;
  if (active?.box === box) { active.leaving = false; active.tx = tx; active.ty = ty; kick(); return; }
  const mine = (active = { box, x: 0, y: 0, tx, ty, on: 0 });
  let tex; try { tex = await textures(cover, depth); } catch { return; }
  if (active !== mine) return;
  const r = box.getBoundingClientRect(), dpr = Math.min(devicePixelRatio, 2);
  canvas.width = r.width * dpr; canvas.height = r.height * dpr; gl.viewport(0, 0, canvas.width, canvas.height);
  const ratio = r.width / r.height;
  gl.uniform2f(loc.fit, Math.min(1, ratio / tex.ratio), Math.min(1, tex.ratio / ratio));
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex.img); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tex.dep);
  gl.uniform2f(loc.m, 0, 0); gl.uniform1f(loc.on, 0); gl.drawArrays(gl.TRIANGLES, 0, 3);
  box.append(canvas); kick();
}

// Pointer on desktop, scroll position on phones.
export function depthCards(root) {
  if (calm()) return () => {};
  const off = new AbortController(), o = { signal: off.signal, passive: true };
  root.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const box = e.target.closest?.('[data-depth]'); if (!box) return;
    const r = box.getBoundingClientRect(); enter(box, ((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1);
  }, o);
  root.addEventListener('pointerout', (e) => { if (active && !active.box.contains(e.relatedTarget)) { active.leaving = true; active.tx = active.ty = 0; kick(); } }, o);
  if (matchMedia('(hover: none)').matches) {
    const tick = () => {
      let best = null, bd = innerHeight * .4;
      for (const b of root.querySelectorAll('[data-depth]')) { const r = b.getBoundingClientRect(), d = Math.abs(r.top + r.height / 2 - innerHeight / 2); if (d < bd) { bd = d; best = [b, (r.top + r.height / 2 - innerHeight / 2) / (innerHeight / 2)]; } }
      if (best) enter(best[0], best[1] * .8, best[1] * 1.6);
    };
    addEventListener('scroll', tick, o); setTimeout(tick, 600);
  }
  return () => { off.abort(); if (active && root.contains(active.box)) { canvas?.remove(); active = null; } };
}
