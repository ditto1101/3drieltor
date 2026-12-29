// The walkable room: loads a .glb made by src/recon and lets you move inside it.
import { WebGLRenderer, Scene, PerspectiveCamera, OrthographicCamera, Color, Raycaster, Plane, Vector3, Vector2, Mesh, RingGeometry, MeshBasicMaterial, Group, CircleGeometry, LineSegments, BufferGeometry, Float32BufferAttribute, LineBasicMaterial, DoubleSide, SRGBColorSpace, NoToneMapping, MathUtils, WebGLRenderTarget, ShaderMaterial } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer';
import { rayToRoom, insideRoom, toWalls } from '../recon/room.js';
import { Ground } from './ground.js';
import { Layers } from './layers.js';
import { Pace } from './pace.js';

const EYE = 1.6, SPEED = 1.7, YOU = 0xffc53d;
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

export async function loadRoom(url, onProgress) {
  const get = async () => {
    const g = await loader.loadAsync(url, (e) => e.total && onProgress?.(e.loaded / e.total));
    g.scene.traverse((o) => { if (o.isMesh && !o.material.map) throw new Error('A picture in the room file did not open.'); });
    return g;
  };
  // A connection that drops for a moment should not end in an error page: one quiet second try.
  const gltf = await get().catch(async () => { await new Promise((r) => { setTimeout(r, 700); }); return get(); });
  const info = gltf.parser.json.extras;
  if (!info?.dims) throw new Error('This file is not a 3drieltor room.');
  gltf.scene.traverse((o) => { if (o.isMesh) { o.material.map.anisotropy = 8; o.frustumCulled = o.name.length <= 7; } });
  return { group: gltf.scene, info };
}

export function disposeRoom(group) {
  group.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.map?.dispose(); o.material.dispose(); } });
}

export class Walk {
  constructor(canvas, { onMove, onMode, keysOnFocus = false } = {}) {
    this.canvas = canvas; this.keysOnFocus = keysOnFocus; this.onMove = onMove; this.onMode = onMode;
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = SRGBColorSpace; this.renderer.toneMapping = NoToneMapping;
    this.scene = new Scene(); this.scene.background = new Color(0x050e26);
    this.camera = new PerspectiveCamera(72, 1, 0.05, 80);
    this.me = { x: 1, z: 1, yaw: 0, pitch: 0 };
    this.keys = new Set(); this.stick = [0, 0]; this.velocity = [0, 0]; this.route = [];
    this.mode = 'walk'; this.orbit = { yaw: 0.6, pitch: 0.85, dist: 9 }; this.blend = 0;
    this.last = 0; this.pace = new Pace(); this.alive = true; this.raf = 0; this.frame = this.frame.bind(this);
    this.makeMarkers();
    this.listen();
  }

  makeMarkers() {
    this.ring = new Mesh(new RingGeometry(0.15, 0.19, 48), new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthTest: false }));
    this.ring.rotation.x = -Math.PI / 2; this.ring.visible = false; this.ring.renderOrder = 5;
    this.you = new Group();
    const dot = new Mesh(new CircleGeometry(0.16, 40), new MeshBasicMaterial({ color: YOU, depthTest: false }));
    const cone = new Mesh(new CircleGeometry(0.95, 32, Math.PI / 2 - 0.55, 1.1), new MeshBasicMaterial({ color: YOU, transparent: true, opacity: 0.35, depthTest: false, side: DoubleSide }));
    for (const m of [cone, dot]) { m.rotation.x = -Math.PI / 2; m.renderOrder = 6; }
    this.you.add(cone, dot); this.you.visible = false;
    this.scene.add(this.ring, this.you);
  }

  setRoom({ group, info }, start) {
    if (this.room) { this.scene.remove(this.room, this.grid); this.grid.geometry.dispose(); this.grid.material.dispose(); }
    this.room = group; this.info = info; this.dims = info.dims;
    this.scene.add(group);
    this.layers?.dispose(); this.layers = Layers.fits(info) ? new Layers(group, info, this.renderer) : null;
    this.ground = new Ground(info.dims, info.grid);
    const { w, l } = info.dims;
    const lines = [];
    for (let x = -4; x <= w + 4.01; x++) lines.push(x, -0.02, -4, x, -0.02, l + 4);
    for (let z = -4; z <= l + 4.01; z++) lines.push(-4, -0.02, z, w + 4, -0.02, z);
    const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(lines, 3));
    this.grid = new LineSegments(g, new LineBasicMaterial({ color: 0x2f5bd0, transparent: true, opacity: 0.35 }));
    this.scene.add(this.grid);
    const shot = info.shots?.[0]?.pos ?? [w / 2, 1.5, l / 2];
    const [x, z] = this.ground.nearestFree(start?.x ?? shot[0], start?.z ?? shot[2]);
    this.me = { x, z, yaw: start?.yaw ?? (this.layers ? info.shots[0].yaw : this.longestView(x, z)), pitch: -0.06 };
    this.route = []; this.velocity = [0, 0];
    this.orbit.dist = Math.max(w, l) * 1.75 + 1;
    this.plan = this.drawPlan();
    this.blend = this.mode === 'above' ? 1 : calm() ? 0 : 1;
    this.poster = null;
    this.wake();
    this.report();
  }

  // Without a chosen start, look where the room is deepest.
  longestView(x, z) {
    const d = Object.values(toWalls(x, z, this.dims));
    return d.indexOf(Math.max(...d)) * (Math.PI / 2);
  }

  // One look from straight above, ceiling and lamps cut away: the picture used for the floor plan.
  drawPlan() {
    const { w, l } = this.dims, k = 420 / Math.max(w, l), W = Math.round(w * k), H = Math.round(l * k);
    const cam = new OrthographicCamera(-w / 2, w / 2, l / 2, -l / 2, 0, 3);
    cam.position.set(w / 2, 2.05, l / 2); cam.up.set(0, 0, -1); cam.lookAt(w / 2, 0, l / 2);
    const target = new WebGLRenderTarget(W, H, { colorSpace: SRGBColorSpace });
    const hidden = [this.ring, this.you, this.grid, ...(this.layers?.pieces ?? [])].map((o) => [o, o.visible]); hidden.forEach(([o]) => { o.visible = false; });
    this.layers?.update(cam); this.renderer.setRenderTarget(target); this.renderer.render(this.scene, cam);
    const px = new Uint8Array(W * H * 4); this.renderer.readRenderTargetPixels(target, 0, 0, W, H, px);
    this.renderer.setRenderTarget(null); target.dispose(); hidden.forEach(([o, v]) => { o.visible = v; });
    const c = Object.assign(document.createElement('canvas'), { width: W, height: H }), ctx = c.getContext('2d'), im = ctx.createImageData(W, H);
    for (let y = 0; y < H; y++) im.data.set(px.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);
    ctx.putImageData(im, 0, 0);
    // Photos show furniture from the side only. Seen from above it would be scraps, so the plan shows the places it takes.
    if (this.layers && this.info.grid) {
      const { nx, nz, cells, cell } = this.info.grid, near = cells.map((_, i) => { let s = 0, n = 0; for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) { const x = (i % nx) + a, z = Math.floor(i / nx) + b, g = Math.exp(-(a * a + b * b) / 2.6); n += g; if (x >= 0 && z >= 0 && x < nx && z < nz) s += g * cells[z * nx + x]; } return s / n; });
      for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) {
        const u = Math.min(nx - 1.001, Math.max(0, x / k / cell - 0.5)), v = Math.min(nz - 1.001, Math.max(0, y / k / cell - 0.5)), a = u | 0, b = v | 0, p = u - a, q = v - b, j = b * nx + a;
        const d = (near[j] * (1 - p) + near[j + 1] * p) * (1 - q) + (near[j + nx] * (1 - p) + near[j + nx + 1] * p) * q, t = MathUtils.smoothstep(d, 0.3, 0.36) * (d < 0.42 ? 0.95 : 0.8);
        im.data[i] += ((d < 0.42 ? 120 : 24) - im.data[i]) * t; im.data[i + 1] += ((d < 0.42 ? 150 : 46) - im.data[i + 1]) * t; im.data[i + 2] += ((d < 0.42 ? 225 : 118) - im.data[i + 2]) * t;
      }
      ctx.putImageData(im, 0, 0);
    }
    return c;
  }

  listen() {
    const c = this.canvas, on = (t, e, f, o) => { t.addEventListener(e, f, o); this.off.push(() => t.removeEventListener(e, f, o)); };
    this.off = [];
    const pointers = new Map(); let moved = 0, pinch = 0;
    on(c, 'pointerdown', (e) => { c.setPointerCapture(e.pointerId); pointers.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; pinch = 0; c.focus({ preventScroll: true }); this.wake(); });
    on(c, 'pointermove', (e) => {
      const p = pointers.get(e.pointerId);
      if (!p) { if (e.pointerType === 'mouse') this.hover(e); return; }
      const dx = e.clientX - p[0], dy = e.clientY - p[1];
      pointers.set(e.pointerId, [e.clientX, e.clientY]);
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (pinch) this.zoom((pinch - d) * 3);
        pinch = d; moved = 99; return;
      }
      moved += Math.abs(dx) + Math.abs(dy);
      const k = this.camera.fov / c.clientHeight * (Math.PI / 180);
      if (this.mode === 'above') { this.orbit.yaw -= dx * 0.006; this.orbit.pitch = MathUtils.clamp(this.orbit.pitch + dy * 0.005, 0.25, 1.5); }
      else { this.me.yaw -= dx * k * 1.15; this.me.pitch = MathUtils.clamp(this.me.pitch + dy * k * 1.15, -1.25, 1.1); this.turnTo = null; }
      this.ring.visible = false; this.wake();
    });
    const up = (e) => { if (pointers.delete(e.pointerId) && moved < 7 && e.type === 'pointerup') this.tap(e); this.wake(); };
    on(c, 'pointerup', up); on(c, 'pointercancel', up);
    on(c, 'pointerleave', () => { this.ring.visible = false; this.wake(); });
    // The wheel belongs to the page; pinching a trackpad, or the wheel in full screen, moves you in the room.
    on(c, 'wheel', (e) => { if (!e.ctrlKey && !document.fullscreenElement) return; e.preventDefault(); this.zoom(e.deltaY * (e.ctrlKey ? 6 : 1)); }, { passive: false });
    const names = { ArrowUp: 'f', KeyW: 'f', ArrowDown: 'b', KeyS: 'b', KeyA: 'l', KeyD: 'r', ArrowLeft: 'tl', ArrowRight: 'tr', KeyQ: 'tl', KeyE: 'tr' };
    on(window, 'keydown', (e) => {
      if (e.target.closest?.('input,textarea,select,[contenteditable]') || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = names[e.code]; if (!k || (document.activeElement !== c && (this.keysOnFocus || c.getBoundingClientRect().bottom < innerHeight * 0.45))) return;
      e.preventDefault(); this.keys.add(k); this.route = []; this.wake();
    });
    on(window, 'keyup', (e) => { this.keys.delete(names[e.code]); });
    on(window, 'blur', () => this.keys.clear());
    this.sizer = new ResizeObserver(() => this.resize()); this.sizer.observe(c);
  }

  resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.renderer.setPixelRatio(this.sharpness(1)); this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Keep a comfortable horizontal view on tall phone screens.
    this.camera.fov = MathUtils.clamp(2 * Math.atan(Math.tan(0.72) / Math.max(this.camera.aspect, 0.62)) * (180 / Math.PI), 58, 88);
    this.camera.updateProjectionMatrix(); this.wake();
  }

  pickFloor(e) {
    const r = this.canvas.getBoundingClientRect(), ray = (this.ray ??= new Raycaster());
    ray.setFromCamera(new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.camera);
    const p = ray.ray.intersectPlane((this.floorPlane ??= new Plane(new Vector3(0, 1, 0), 0)), new Vector3());
    if (!p || !this.dims || !insideRoom(p.x, p.z, this.dims)) return null;
    return p;
  }
  // A wall was tapped: the place to stand is just in front of it.
  byTheWall() {
    const { origin: o, direction: d } = this.ray.ray, flat = Math.hypot(d.x, d.z); if (flat < 0.3) return null;
    const far = rayToRoom([o.x, this.dims.h / 2, o.z], [d.x / flat, 0, d.z / flat], this.dims), go = Math.max(0, far - 0.6);
    return { x: o.x + (d.x / flat) * go, z: o.z + (d.z / flat) * go };
  }
  hover(e) {
    const p = this.pickFloor(e);
    this.ring.visible = !!p;
    if (p) { this.ring.position.set(p.x, 0.01, p.z); this.ring.material.opacity = this.ground.free(p.x, p.z) ? 0.9 : 0.35; }
    this.canvas.style.cursor = p ? 'pointer' : 'grab';
    this.wake();
  }
  tap(e) {
    const p = this.pickFloor(e) ?? (this.mode === 'walk' ? this.byTheWall() : null);
    if (!p) return;
    if (this.mode === 'above') { this.setMode('walk'); this.placeAt(p.x, p.z); return; }
    this.walkTo(p.x, p.z);
  }
  zoom(delta) {
    if (this.mode === 'above') this.orbit.dist = MathUtils.clamp(this.orbit.dist * (1 + delta * 0.001), 3, 30);
    else { const s = MathUtils.clamp(-delta * 0.004, -0.5, 0.5); this.nudge = [(this.nudge?.[0] ?? 0) + Math.sin(this.me.yaw) * s, (this.nudge?.[1] ?? 0) - Math.cos(this.me.yaw) * s]; this.route = []; }
    this.wake();
  }

  walkTo(x, z) { if (!this.ground) return; this.route = this.ground.path(this.me.x, this.me.z, x, z); this.wake(); }
  placeAt(x, z) { [this.me.x, this.me.z] = this.ground.nearestFree(x, z); this.route = []; this.wake(); this.report(); }
  stand({ x, z, yaw }) { this.placeAt(x, z); this.me.yaw = yaw; this.me.pitch = -0.08; this.report(); this.wake(); }
  // Where would an estate agent stand? Part of the way into each corner, looking across the room;
  // of those views the one with the most to see wins.
  bestView() {
    const { w, l } = this.dims, me = { ...this.me }, blend = this.blend, cam = this.camera.clone(), size = [96, 64]; let best = null;
    const target = new WebGLRenderTarget(...size), px = new Uint8Array(size[0] * size[1] * 4); cam.aspect = 1.5; cam.fov = 62; cam.updateProjectionMatrix(); this.blend = 0;
    // A room of several photos looks best from where they were taken.
    const spots = this.layers ? this.info.shots.map((s) => [...this.ground.nearestFree(s.pos[0], s.pos[2]), s.yaw]) : [[0, 0], [w, 0], [w, l], [0, l]].map(([cx, cz]) => { const [x, z] = this.ground.nearestFree(me.x + (cx - me.x) * 0.55, me.z + (cz - me.z) * 0.55); return [x, z, Math.atan2(w - cx - x, -(l - cz - z))]; });
    for (const [x, z, yaw] of spots) {
      this.me = { x, z, yaw, pitch: -0.08 }; this.pose(); cam.position.copy(this.camera.position); cam.quaternion.copy(this.camera.quaternion);
      this.layers?.update(cam); this.renderer.setRenderTarget(target); this.renderer.render(this.scene, cam); this.renderer.readRenderTargetPixels(target, 0, 0, ...size, px);
      let detail = 0; for (let i = 0; i < px.length - 4 * size[0] - 4; i += 4) detail += Math.min(40, Math.abs(px[i + 1] - px[i + 5])) + Math.min(40, Math.abs(px[i + 1] - px[i + 1 + 4 * size[0]]));
      const reach = rayToRoom([x, 1, z], [Math.sin(yaw), 0, -Math.cos(yaw)], this.dims), score = detail * Math.sqrt(reach);
      if (!best || score > best.score) best = { x, z, yaw, score };
    }
    this.renderer.setRenderTarget(null); target.dispose(); this.me = me; this.blend = blend; this.wake();
    return best;
  }
  get where() { return { x: this.me.x, z: this.me.z, yaw: Math.atan2(Math.sin(this.me.yaw), Math.cos(this.me.yaw)) }; }
  lookAt(yaw) { this.turnTo = yaw; this.wake(); }
  setMode(mode) { if (mode === this.mode) return; this.mode = mode; this.ring.visible = false; this.canvas.style.cursor = 'grab'; if (calm()) this.blend = mode === 'above' ? 1 : 0; this.onMode?.(mode); this.wake(); }
  setStick(x, y) { this.stick = [x, y]; if (x || y) this.route = []; this.wake(); }
  wake() { if (this.alive && !this.raf) this.raf = requestAnimationFrame(this.frame); }

  step(dt) {
    const me = this.me, k = this.keys;
    const turn = (k.has('tr') ? 1 : 0) - (k.has('tl') ? 1 : 0);
    if (turn) { me.yaw += turn * dt * 1.7; this.turnTo = null; }
    let f = (k.has('f') ? 1 : 0) - (k.has('b') ? 1 : 0) - this.stick[1], s = (k.has('r') ? 1 : 0) - (k.has('l') ? 1 : 0) + this.stick[0];
    const n = Math.hypot(f, s); if (n > 1) { f /= n; s /= n; }
    let vx = (Math.sin(me.yaw) * f + Math.cos(me.yaw) * s) * SPEED, vz = (-Math.cos(me.yaw) * f + Math.sin(me.yaw) * s) * SPEED;
    if (this.route.length) {
      const [tx, tz] = this.route[0], dx = tx - me.x, dz = tz - me.z, d = Math.hypot(dx, dz);
      if (d < 0.06) this.route.shift();
      else { const v = Math.min(SPEED * 1.15, (this.route.length > 1 ? 9 : d * 4) + 0.15); vx = (dx / d) * v; vz = (dz / d) * v; }
    }
    const ease = 1 - Math.exp(-dt * 9);
    this.velocity[0] += (vx - this.velocity[0]) * ease; this.velocity[1] += (vz - this.velocity[1]) * ease;
    let mx = this.velocity[0] * dt, mz = this.velocity[1] * dt;
    if (this.nudge) { const e = 1 - Math.exp(-dt * 10); mx += this.nudge[0] * e; mz += this.nudge[1] * e; this.nudge = this.nudge.map((v) => v * (1 - e)); if (Math.hypot(...this.nudge) < 0.005) this.nudge = null; }
    let moving = Math.hypot(mx, mz) > 1e-4;
    if (moving) {
      const [x, z] = this.ground.slide(me.x, me.z, mx, mz);
      if (this.route.length && Math.hypot(x - me.x, z - me.z) < 1e-5) this.route = [];
      me.x = x; me.z = z;
    }
    if (this.turnTo != null) {
      const d = Math.atan2(Math.sin(this.turnTo - me.yaw), Math.cos(this.turnTo - me.yaw));
      me.yaw += d * (1 - Math.exp(-dt * 7)); me.pitch += (-0.05 - me.pitch) * (1 - Math.exp(-dt * 7));
      if (Math.abs(d) < 0.003) this.turnTo = null; else moving = true;
    }
    const goal = this.mode === 'above' ? 1 : 0;
    if (Math.abs(goal - this.blend) > 0.0005) { this.blend += (goal - this.blend) * (1 - Math.exp(-dt * 3.4)); moving = true; } else this.blend = goal;
    return moving || turn || this.route.length || this.nudge || n > 0;
  }

  // Close to where a photo was taken you look from the height it was taken from: there the room is exactly as it was.
  eyeAt(x, z) {
    let sum = EYE, all = 1;
    if (this.layers) for (const { pos } of this.info.shots) { const k = 6 * Math.exp(-((pos[0] - x) ** 2 + (pos[2] - z) ** 2) / 0.8); sum += k * MathUtils.clamp(pos[1], 1, 1.75); all += k; }
    return sum / all;
  }

  pose() {
    const { me, dims, orbit, camera } = this, t = this.blend * this.blend * (3 - 2 * this.blend);
    const eye = Math.min(this.eyeAt(me.x, me.z), dims.h - 0.25);
    const inside = new Vector3(me.x, eye, me.z);
    const dir = new Vector3(Math.sin(me.yaw) * Math.cos(me.pitch), Math.sin(me.pitch), -Math.cos(me.yaw) * Math.cos(me.pitch));
    if (t <= 0) { camera.position.copy(inside); camera.up.set(0, 1, 0); camera.lookAt(inside.clone().add(dir)); }
    else {
      const c = new Vector3(dims.w / 2, dims.h * 0.25, dims.l / 2);
      const o = c.clone().add(new Vector3(Math.sin(orbit.yaw) * Math.cos(orbit.pitch), Math.sin(orbit.pitch), Math.cos(orbit.yaw) * Math.cos(orbit.pitch)).multiplyScalar(orbit.dist * Math.max(1, 0.9 / camera.aspect)));
      camera.position.lerpVectors(inside, o, t); camera.up.set(0, 1, 0);
      camera.lookAt(inside.clone().add(dir.multiplyScalar(2)).lerp(c, Math.min(1, t * 1.6)));
    }
    this.you.visible = t > 0.25; this.you.position.set(me.x, 0.03, me.z); this.you.rotation.y = -me.yaw;
    this.you.scale.setScalar(MathUtils.smoothstep(t, 0.2, 0.7) || 0.001);
  }

  sharpness(scale) { return Math.min(devicePixelRatio, 2) * scale; }
  draw(scale) {
    const k = this.sharpness(scale); if (Math.abs(this.renderer.getPixelRatio() - k) > 1e-3) this.renderer.setPixelRatio(k);
    this.renderer.render(this.scene, this.camera);
  }

  frame(now) {
    this.raf = 0;
    if (!this.alive || !this.room) return;
    const dt = Math.min(0.05, (now - this.last) / 1000 || 0.016); this.last = now;
    const busy = this.step(dt);
    this.pose();
    const fading = this.layers?.update(this.camera, dt);
    this.pace.seen(now, this.going); this.draw(this.pace.scale);
    this.report(); clearTimeout(this.rest);
    this.going = !!(busy || fading); if (this.going) this.wake(); // nothing moves: stop completely, save the battery
    else if (this.pace.scale < 1) this.rest = setTimeout(() => { if (this.alive && this.room && !this.raf) this.draw(1); }, 140);
  }

  report() {
    const { me, dims } = this;
    if (dims) this.onMove?.({ x: me.x, z: me.z, yaw: Math.atan2(Math.sin(me.yaw), Math.cos(me.yaw)), dims, route: this.route, toWall: toWalls(me.x, me.z, dims) });
  }

  // The current view as a cover picture, plus its depth for the parallax effect on cards.
  async cover(w = 1200, h = 800) {
    const cam = this.camera.clone(), blend = this.blend; this.blend = 0; this.pose(); this.blend = blend;
    cam.position.copy(this.camera.position); cam.quaternion.copy(this.camera.quaternion); cam.aspect = w / h; cam.fov = 62; cam.updateProjectionMatrix();
    const shown = [this.ring, this.you].map((o) => [o, o.visible]); shown.forEach(([o]) => { o.visible = false; });
    const color = await this.shoot(cam, w, h, 'image/jpeg', 0.84);
    this.scene.overrideMaterial = new ShaderMaterial({
      uniforms: { far: { value: Math.hypot(this.dims.w, this.dims.l) } }, side: DoubleSide,
      vertexShader: 'varying float z;void main(){vec4 p=modelViewMatrix*vec4(position,1.);z=-p.z;gl_Position=projectionMatrix*p;}',
      fragmentShader: 'uniform float far;varying float z;void main(){float n=clamp((1./z-1./far)/(1./.9-1./far),0.,1.);gl_FragColor=vec4(vec3(pow(n,.6)),1.);}',
    });
    const depth = await this.shoot(cam, 300, Math.round((300 * h) / w), 'image/jpeg', 0.9);
    this.scene.overrideMaterial.dispose(); this.scene.overrideMaterial = null;
    shown.forEach(([o, v]) => { o.visible = v; }); this.wake();
    return { color, depth };
  }

  shoot(cam, w, h, type, quality) {
    const target = new WebGLRenderTarget(w, h, { samples: 4, colorSpace: this.scene.overrideMaterial ? '' : SRGBColorSpace });
    this.layers?.update(cam); this.renderer.setRenderTarget(target); this.renderer.render(this.scene, cam);
    const px = new Uint8Array(w * h * 4); this.renderer.readRenderTargetPixels(target, 0, 0, w, h, px);
    this.renderer.setRenderTarget(null); target.dispose();
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), ctx = c.getContext('2d'), im = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++) im.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
    for (let i = 3; i < im.data.length; i += 4) im.data[i] = 255;
    ctx.putImageData(im, 0, 0);
    return new Promise((r) => c.toBlob(r, type, quality));
  }

  destroy() {
    this.alive = false; cancelAnimationFrame(this.raf); this.off.forEach((f) => f()); this.sizer.disconnect();
    if (this.room) disposeRoom(this.room);
    this.renderer.dispose(); this.renderer.forceContextLoss();
  }
}
