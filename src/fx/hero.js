// The opening scene. Flat photos of a room fold up into the room, furniture lifts out of the
// photos, and the camera steps inside. Scroll drives it, the pointer adds a little parallax.
import { WebGLRenderer, Scene, PerspectiveCamera, Group, Vector3, LineSegments, LineLoop, BufferGeometry, Float32BufferAttribute, LineBasicMaterial, SRGBColorSpace, MathUtils, CatmullRomCurve3, CubeCamera, WebGLCubeRenderTarget, HalfFloatType } from 'three';
import { loadRoom, disposeRoom } from '../walk/viewer.js';
import { surface, pointOn, rayToRoom } from '../recon/room.js';

const { smoothstep: ss, lerp } = MathUtils;
const HALF = Math.PI / 2;

export class Hero {
  constructor(canvas, onStep) {
    this.canvas = canvas; this.onStep = onStep;
    this.p = 0; this.shown = 0; this.mouse = [0, 0]; this.look = [0, 0]; this.visible = true; this.intro = 0;
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.scene = new Scene(); this.camera = new PerspectiveCamera(42, 1, 0.05, 120);
    this.sizer = new ResizeObserver(() => this.resize()); this.sizer.observe(canvas);
    this.onMouse = (e) => { if (e.pointerType === 'mouse') { this.mouse = [(e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1]; this.touched = performance.now(); this.wake(); } };
    addEventListener('pointermove', this.onMouse, { passive: true });
    this.frame = this.frame.bind(this); this.raf = 0;
  }

  async load(url, onProgress) {
    const { group, info } = await loadRoom(url, onProgress);
    if (this.dead) { disposeRoom(group); return; }
    this.info = info; this.build(group, info); this.t0 = performance.now(); this.wake();
  }

  build(group, info) {
    const { w, l, h } = info.dims, shot = info.shots[0].pos;
    this.dims = info.dims; this.source = group;
    // One look around from where the camera stood: this is the photo each wall carries before it is folded.
    this.photo = new WebGLCubeRenderTarget(1024, { type: HalfFloatType, generateMipmaps: true });
    this.fade = { value: 1 };
    const eyeCam = new CubeCamera(0.05, 50, this.photo), stand = new Scene(); eyeCam.position.set(...shot); stand.add(group, eyeCam); eyeCam.update(this.renderer, stand); stand.remove(group);
    for (const name of ['floor', 'ceiling', 'a', 'b', 'c', 'd']) this.carryPhoto(group.children.find((o) => o.name === name), shot);
    const room = (this.room = new Group()); this.scene.add(room);
    const part = (name) => group.children.find((o) => o.name === name);
    // Each wall turns around its floor edge; the ceiling hangs on the top edge of wall C.
    const hinge = (name, at, axis, sign, parent = room) => {
      const g = new Group(); g.position.set(...at); g.userData = { axis, sign };
      const mesh = part(name); mesh.position.sub(g.position).sub(parent === room ? new Vector3() : parent.position); g.add(mesh);
      g.add(this.outline(name, g.position.clone().add(parent === room ? new Vector3() : parent.position))); parent.add(g); return g;
    };
    this.hinges = { a: hinge('a', [0, 0, 0], 'x', -1), b: hinge('b', [w, 0, 0], 'z', -1), c: hinge('c', [0, 0, l], 'x', 1), d: hinge('d', [0, 0, 0], 'z', 1) };
    this.hinges.ceiling = hinge('ceiling', [0, h, 0], 'x', 1, this.hinges.c);
    room.add(part('floor'), this.outline('floor', new Vector3()));
    this.furniture = group.children.filter((o) => o.name.startsWith('furniture'));
    for (const f of this.furniture) { this.flatten(f, shot); room.add(f); }
    this.floorGrid(w, l);
    // The walk: in over the wall, down to eye level, then through the room.
    const eye = 1.55, start = info.start ?? { x: w * 0.36, z: l * 0.68 };
    this.path = new CatmullRomCurve3([new Vector3(start.x, eye, start.z + 0.35), new Vector3(w * 0.42, eye, l * 0.6), new Vector3(w * 0.36, eye, l * 0.44)]);
    this.gaze = new CatmullRomCurve3([new Vector3(w * 0.62, 1.05, 0), new Vector3(w * 0.8, 1.05, l * 0.14), new Vector3(w, 1.15, l * 0.3)]);
  }

  outline(name, offset) {
    const f = surface(name, this.info.dims), g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute([[0, 0], [1, 0], [1, 1], [0, 1]].flatMap(([s, t]) => pointOn(f, s, t).map((v, i) => v - offset.getComponent(i))), 3));
    const line = new LineLoop(g, (this.lineMaterial ??= new LineBasicMaterial({ color: 0xaac4ff, transparent: true })));
    return line;
  }

  floorGrid(w, l) {
    const pts = [], R = 16;
    for (let i = -R; i <= R; i++) { pts.push(w / 2 + i, -0.03, l / 2 - R, w / 2 + i, -0.03, l / 2 + R, w / 2 - R, -0.03, l / 2 + i, w / 2 + R, -0.03, l / 2 + i); }
    const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(pts, 3));
    this.grid = new LineSegments(g, new LineBasicMaterial({ color: 0x2f5bd0, transparent: true, opacity: 0.22 })); this.scene.add(this.grid);
  }

  carryPhoto(mesh, shot) {
    mesh.updateMatrixWorld(true);
    const pos = mesh.geometry.attributes.position, v = new Vector3(), ray = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld); ray.set([v.x - shot[0], v.y - shot[1], v.z - shot[2]], i * 3); }
    mesh.geometry.setAttribute('ray', new Float32BufferAttribute(ray, 3));
    mesh.material.onBeforeCompile = (s) => {
      s.uniforms.photo = { value: this.photo.texture }; s.uniforms.fade_ = this.fade;
      s.vertexShader = `attribute vec3 ray;varying vec3 vRay;\n${s.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRay=ray;');
      s.fragmentShader = `uniform samplerCube photo;uniform float fade_;varying vec3 vRay;\n${s.fragmentShader}`.replace('#include <map_fragment>', '#include <map_fragment>\nif(fade_>0.)diffuseColor.rgb=mix(diffuseColor.rgb,textureCube(photo,vRay).rgb,fade_);');
    };
    mesh.material.needsUpdate = true;
  }

  // Remembers where every furniture point lay in the flat photo, so it can rise out of it.
  flatten(mesh, shot) {
    mesh.updateMatrixWorld(true);
    const pos = mesh.geometry.attributes.position, n = pos.count, v = new Vector3(), shift = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      const d = [v.x - shot[0], v.y - shot[1], v.z - shot[2]], len = Math.hypot(...d) || 1, u = d.map((x) => x / len);
      const far = Math.max(0, rayToRoom(shot, u, this.dims) - len - 0.015);
      for (let k = 0; k < 3; k++) shift[i * 3 + k] = u[k] * far;
    }
    mesh.geometry.setAttribute('shift', new Float32BufferAttribute(shift, 3));
    const uniforms = { flat: { value: 1 } }; mesh.userData.uniforms = uniforms;
    mesh.material.transparent = true;
    mesh.material.onBeforeCompile = (s) => {
      s.uniforms.flat_ = uniforms.flat;
      s.vertexShader = `attribute vec3 shift;uniform float flat_;\n${s.vertexShader}`.replace('#include <project_vertex>', 'vec4 mvPosition=viewMatrix*(modelMatrix*vec4(transformed,1.)+vec4(shift*flat_,0.));gl_Position=projectionMatrix*mvPosition;');
    };
  }

  resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight; if (!w || !h) return;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.wake();
  }

  set(p) { this.p = p; this.touched = performance.now(); this.wake(); }
  show(v) { this.visible = v; if (v) this.wake(); }
  wake() { if (!this.raf && this.visible && !this.dead) this.raf = requestAnimationFrame(this.frame); }

  frame(now) {
    this.raf = 0;
    if (!this.room || this.dead) return;
    this.shown += (this.p - this.shown) * 0.12; if (Math.abs(this.p - this.shown) < 0.0004) this.shown = this.p;
    for (let k = 0; k < 2; k++) this.look[k] += (this.mouse[k] - this.look[k]) * 0.05;
    const intro = ss((now - this.t0) / 1500, 0, 1);
    // The flat photos float a little, then settle when nobody is doing anything, so an open tab costs nothing.
    this.drift = this.still ? 0 : 1 - ss(now - Math.max(this.touched ?? 0, this.t0), 7000, 9500);
    this.draw(this.shown, intro, now / 1000);
    const still = this.shown === this.p && intro >= 1 && Math.abs(this.mouse[0] - this.look[0]) + Math.abs(this.mouse[1] - this.look[1]) < 0.002;
    if (!still || (this.shown < 0.3 && this.drift > 0)) this.wake();
  }

  draw(p, intro, time) {
    const { w, l, h } = this.dims, { camera, room, hinges } = this;
    const portrait = camera.aspect < 0.95, inside = ss(p, 0.5, 0.74);
    // 1. Fold. Walls start one after another, as if lifted by hand.
    ['d', 'a', 'b', 'c'].forEach((n, i) => {
      const t = ss(p, 0.05 + i * 0.045, 0.27 + i * 0.045), open = 1 - t;
      const g = hinges[n]; g.rotation[g.userData.axis] = g.userData.sign * HALF * open;
      g.position.y = Math.sin(time * 0.9 + i * 1.7) * 0.05 * open * this.drift + (1 - intro) * -(1.2 + i * 0.6);
    });
    hinges.ceiling.rotation.x = HALF * (1 - ss(p, 0.22, 0.42));
    // 2. Furniture appears as part of the photo, then rises out of it.
    for (const f of this.furniture) { const o = ss(p, 0.36, 0.39); f.visible = o > 0.001; f.material.opacity = o; f.userData.uniforms.flat.value = this.still ? 0 : 1 - ss(p, 0.41, 0.58); }
    this.fade.value = 1 - ss(p, 0.385, 0.43);
    this.lineMaterial.opacity = lerp(0.9, 0, ss(p, 0.52, 0.66)) * intro; this.grid.material.opacity = 0.24 * (1 - inside) * intro;
    this.renderer.domElement.style.opacity = intro;
    // 3. Camera: above and to the side, then over the wall and in.
    const c = new Vector3(w / 2, h * 0.32 * ss(p, 0.1, 0.4), l / 2), size = Math.max(w, l) + h * 2;
    const turn = 0.62 - ss(p, 0, 0.5) * 0.75 + this.look[0] * 0.09, lift = lerp(0.98, 0.72, ss(p, 0.1, 0.5)) - this.look[1] * 0.05;
    const dist = lerp(size * (portrait ? 2.5 : 1.62), size * (portrait ? 1.75 : 1.36), ss(p, 0.02, 0.48));
    const out = new Vector3(Math.sin(turn) * Math.cos(lift), Math.sin(lift), Math.cos(turn) * Math.cos(lift)).multiplyScalar(dist).add(c);
    const walk = ss(p, 0.7, 1), at = this.path.getPoint(walk), to = this.gaze.getPoint(walk);
    to.x += this.look[0] * 0.5; to.y -= this.look[1] * 0.3;
    camera.position.lerpVectors(out, at, inside); camera.position.y += Math.sin(inside * Math.PI) * h * 0.35;
    const aim = c.clone().lerp(to, ss(p, 0.44, 0.7)); camera.lookAt(aim);
    camera.fov = lerp(portrait ? 40 : 36, portrait ? 78 : 64, inside);
    // The headline sits on the left (below on phones): push the scene to the other side until we are inside.
    const away = 1 - ss(p, 0.42, 0.66), W = this.canvas.clientWidth, H = this.canvas.clientHeight;
    camera.setViewOffset(W, H, portrait ? 0 : -W * 0.2 * away, portrait ? -H * (0.265 - 0.065 * ss(p, 0.04, 0.2)) * away : -H * 0.02 * away, W, H); camera.updateProjectionMatrix();
    this.renderer.render(this.scene, camera);
    this.onStep?.({ p, x: at.x / w, z: at.z / l, yaw: Math.atan2(to.x - at.x, -(to.z - at.z)), inside });
  }

  destroy() {
    this.dead = true; cancelAnimationFrame(this.raf); removeEventListener('pointermove', this.onMouse); this.sizer.disconnect();
    if (this.room) disposeRoom(this.room); this.photo?.dispose();
    this.renderer.dispose(); this.renderer.forceContextLoss();
  }
}
