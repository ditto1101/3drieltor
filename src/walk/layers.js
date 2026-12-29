// Shows a room made of several photos. Every photo saw the furniture from its own place, and no two agree to the
// centimetre, so pieces of different photos are never mixed: the photo that suits the present view best is shown whole, the
// others only fill in what it could not see. As you walk and turn, one photo gives way to the next, and each thing comes and
// goes as a whole: half a chair is worse than none.
import { ShaderMaterial, WebGLRenderTarget, WebGLArrayRenderTarget, DataTexture, HalfFloatType, FloatType, RedFormat, RGBAFormat, NearestFilter, LinearFilter, DoubleSide, FrontSide, Matrix4, Vector3, Scene, Camera, Color, BufferAttribute, Mesh, PlaneGeometry } from 'three';
import { basis } from '../recon/views.js';
import { rayToRoom } from '../recon/room.js';

const DEPTH_W = 1024, DEPTH_H = 768, FADE = 0.35, LEAD = 1.12, STRETCH = 3.4, SMALL_W = 256, SMALL_H = 192, PART = 1.6, SOFT = 0.014;

// Room point -> [u, v, distance ahead] of a photo, as a matrix: u = x / w, v = y / w, distance = w.
function photoMatrix({ pos, yaw, pitch, roll, focal, aspect }) {
  const { f, r, u } = basis(yaw, pitch, roll), row = (v) => [...v, -(v[0] * pos[0] + v[1] * pos[1] + v[2] * pos[2])], F = row(f), R = row(r), U = row(u);
  const mix = (a, x, b, y) => a.map((v, i) => v * x + b[i] * y);
  return new Matrix4().set(...mix(R, focal, F, 0.5), ...mix(U, -focal * aspect, F, 0.5), 0, 0, 0, 0, ...F);
}

export class Layers {
  static fits = (info) => !!info.layered; // the file holds every photo whole (recon/build.js)

  constructor(group, info, renderer) {
    const shots = (this.shots = info.shots), n = (this.n = shots.length); this.dims = info.dims;
    this.rays = shots.map((s) => basis(s.yaw, s.pitch, s.roll));
    const all = []; group.traverse((o) => { if (o.isMesh) all.push(o); });
    const pieces = shots.map((_, k) => all.find((o) => o.name === `furniture_${k}`)), photos = pieces.map((p) => p?.material.map), walls = all.filter((o) => !/^(furniture|behind)/.test(o.name)), backs = shots.map((_, k) => all.find((o) => o.name === `behind_${k}`));
    this.over = Array.from({ length: n * n }, () => 0); // over[k * n + j]: how much photo k covers photo j, 0..1
    this.goal = [...this.over]; this.order = null;
    const shared = { over: { value: this.over } };
    shots.forEach((s, k) => { shared[`toPhoto${k}`] = { value: photoMatrix(s) }; shared[`photo${k}`] = { value: photos[k] ?? null }; });
    // What every photo saw: rendered once from its own camera, one layer per photo (graphics chips allow few separate pictures at a time).
    const kind = { type: HalfFloatType, format: RGBAFormat, minFilter: NearestFilter, magFilter: NearestFilter, generateMipmaps: false }, wide = (this.wide = new WebGLArrayRenderTarget(DEPTH_W, DEPTH_H, n, kind)); shared.depth = { value: wide.texture };
    const small = new WebGLRenderTarget(SMALL_W, SMALL_H, { minFilter: NearestFilter, magFilter: NearestFilter, generateMipmaps: false }), saw = [];
    const pack = new ShaderMaterial({ uniforms: { map: { value: null } }, vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: 'uniform sampler2D map;varying vec2 vUv;void main(){float v=min(texture2D(map,vUv).r/64.,.9999)*256.;gl_FragColor=vec4(floor(v)/255.,fract(v),0.,1.);}' });
    const [half, near] = [0, 1].map(() => new WebGLRenderTarget(SMALL_W, SMALL_H, { minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false }));
    const blur = new ShaderMaterial({ uniforms: { map: { value: null }, way: { value: new Vector3() } }, vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: 'uniform sampler2D map;uniform vec3 way;varying vec2 vUv;void main(){float s=0.,n=0.;for(int i=-8;i<=8;i++){float t=float(i)/4.,w=exp(-.5*t*t);vec4 c=texture2D(map,vUv+way.xy*t);s+=w*(way.z>.5?c.g:c.r);n+=w;}gl_FragColor=vec4(s/n,0.,0.,1.);}' });
    shots.forEach((s, k) => {
      const t = new WebGLRenderTarget(DEPTH_W, DEPTH_H, kind);
      const eye = (thing) => new ShaderMaterial({ side: DoubleSide, uniforms: { toPhoto: shared[`toPhoto${k}`], thing: { value: thing } },
        vertexShader: 'uniform mat4 toPhoto;varying float z;void main(){vec4 p=toPhoto*modelMatrix*vec4(position,1.);z=p.w;gl_Position=vec4(p.x*2.-p.w,p.y*2.-p.w,p.w*.99-.05,p.w);}',
        fragmentShader: 'uniform float thing;varying float z;void main(){gl_FragColor=vec4(z,thing,0.,1.);}' }), m = eye(0), thing = eye(1);
      const scene = new Scene(); scene.background = new Color(99, 0, 0); scene.matrixWorldAutoUpdate = false; group.updateWorldMatrix(true, true);
      const shown = all.map((o) => [o, o.visible, o.material, o.frustumCulled]); for (const [o] of shown) { o.visible = o === pieces[k] || walls.includes(o); o.material = o === pieces[k] ? thing : m; o.frustumCulled = false; }
      const parent = group.parent; scene.add(group); renderer.setRenderTarget(t); renderer.render(scene, new Camera()); renderer.setRenderTarget(null);
      scene.remove(group); parent?.add(group); for (const [o, v, mat, c] of shown) { o.visible = v; o.material = mat; o.frustumCulled = c; } m.dispose(); thing.dispose();
      // Outlines are widened once here, a little for walls (r) and more for the floor (g), so that no rim of a chair is printed on them.
      // How much furniture is around every point (b): walls fade out towards it, see `saw`.
      const grow = new ShaderMaterial({ uniforms: { map: { value: t.texture }, around: { value: near.texture }, shape: { value: s.aspect } }, vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
        fragmentShader: 'uniform sampler2D map,around;uniform float shape;varying vec2 vUv;void main(){float a=texture2D(map,vUv).r,b=a;for(int i=0;i<16;i++){float t=float(i)*.392699;vec2 d=vec2(cos(t),shape*sin(t));a=min(a,texture2D(map,vUv+d*.0025).r);b=min(b,min(texture2D(map,vUv+d*.004).r,texture2D(map,vUv+d*.0075).r));}gl_FragColor=vec4(a,b,texture2D(around,vUv).r,1.);}' });
      const sheet = new Mesh(new PlaneGeometry(2, 2), blur), flat = new Scene(); sheet.frustumCulled = false; flat.add(sheet);
      for (const [from, to, x, y, c] of [[t, half, SOFT, 0, 1], [half, near, 0, SOFT * s.aspect, 0]]) { blur.uniforms.map.value = from.texture; blur.uniforms.way.value.set(x, y, c); renderer.setRenderTarget(to); renderer.render(flat, new Camera()); }
      sheet.material = grow; renderer.setRenderTarget(wide, k); renderer.render(flat, new Camera());
      // A small copy for the processor, sixteen bits in two colours: every device can read that back.
      sheet.material = pack; pack.uniforms.map.value = t.texture; renderer.setRenderTarget(small); renderer.render(flat, new Camera()); const px = new Uint8Array(SMALL_W * SMALL_H * 4); renderer.readRenderTargetPixels(small, 0, 0, SMALL_W, SMALL_H, px); saw[k] = px;
      renderer.setRenderTarget(null); sheet.geometry.dispose(); grow.dispose(); t.dispose();
    });
    small.dispose(); pack.dispose(); half.dispose(); near.dispose(); blur.dispose();
    const each = (f) => shots.map((_, k) => f(k)).join('\n');
    const head = `precision highp float;uniform float over[${n * n}];varying vec2 vUv;varying vec3 at;${each((k) => `uniform mat4 toPhoto${k};uniform sampler2D photo${k};`)}
      precision highp sampler2DArray;uniform sampler2DArray depth;
      // x: how far inside the picture (0 at its rim), y: distance of this point / distance of what the photo saw there.
      uniform float wide;
      vec2 seen(mat4 m, int k, out vec2 uv){vec4 p=m*vec4(at,1.);uv=p.xy/max(p.w,1e-4);if(p.w<.05)return vec2(0.,9.);vec2 e=min(uv,1.-uv);float a=smoothstep(0.,.09,e.x)*smoothstep(0.,.07,e.y);if(a<=0.)return vec2(0.,9.);vec4 d=texture(depth,vec3(uv,k));return vec2(a,p.w/(wide>.5?d.g:d.r));}
      // The same with a soft outline: how much of this point the photo saw, blended between the four nearest places it looked at.
      // Away from where the photo was taken its furniture no longer hides the gap behind it. Then the wall fades out towards the gap
      // (soft 1), or people and chairs would be left on it like paper cut-outs.
      float saw(mat4 m,int k,float soft,out vec2 uv){vec4 p=m*vec4(at,1.);uv=p.xy/max(p.w,1e-4);if(p.w<.05)return 0.;vec2 e=min(uv,1.-uv);float a=smoothstep(0.,.09,e.x)*smoothstep(0.,.07,e.y);if(a<=0.)return 0.;
        vec2 size=vec2(textureSize(depth,0).xy),g=uv*size-.5,f=fract(g);g=floor(g)+.5;vec4 r;for(int i=0;i<4;i++){vec4 d=texture(depth,vec3((g+vec2(i&1,i>>1))/size,k));r[i]=(1.-smoothstep(1.03,1.06,p.w/(wide>.5?d.g:d.r)))*(1.-soft*smoothstep(.01,.5,d.b));}return a*mix(mix(r.x,r.y,f.x),mix(r.z,r.w,f.x),f.y);}

      float grain(){return fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));}`;
    const vertexShader = 'varying vec2 vUv;varying vec3 at;void main(){vUv=uv;vec4 p=modelMatrix*vec4(position,1.);at=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}', withBody = vertexShader.replace('void main(){', 'attribute float body;attribute vec3 face;flat varying float id;varying vec3 side;void main(){id=body;side=face;');
    // The things in each photo, and which other photos looked at the same places.
    this.things = pieces.map((o, j) => (o ? bodies(o.geometry, o.matrixWorld).map(({ at, points, faces }) => ({ at, points, faces, known: shots.map((_, k) => (k === j ? 0 : looked(points, shared[`toPhoto${k}`].value.elements, saw[k]))), fine: shots.map(() => true) })) : []));
    this.plans = this.things.map((list) => { const t = new DataTexture(new Float32Array((n + 1) * Math.max(1, list.length)), n + 1, Math.max(1, list.length), RedFormat, FloatType); t.needsUpdate = true; return t; });
    this.old = [];
    const wear = (o, material) => { this.old.push(o.material); o.material = material; };
    for (const o of walls) wear(o, new ShaderMaterial({ side: FrontSide, vertexShader, uniforms: { ...shared, map: { value: o.material.map }, wide: { value: o.name === 'floor' ? 1 : 0 } }, fragmentShader: `${head}uniform sampler2D map;
      void main(){vec3 c[${n}];float a[${n}];vec2 uv;float w,sum=0.;vec3 col=vec3(0.);
      ${each((k) => `a[${k}]=saw(toPhoto${k},${k},smoothstep(.1,.9,distance(cameraPosition,vec3(${shots[k].pos.map((v) => v.toFixed(4)).join()}))),uv);c[${k}]=texture2D(photo${k},uv).rgb;`)}
      float bare=1.;for(int k=0;k<${n};k++){w=a[k];for(int m=0;m<${n};m++)if(m!=k)w*=1.-a[m]*over[m*${n}+k];col+=c[k]*w;sum+=w;bare*=1.-a[k];}
      col=(col+texture2D(map,vUv).rgb*bare)/(sum+bare);gl_FragColor=vec4(col,1.);
      #include <colorspace_fragment>
      }` }));
    // What goes on behind the things of a photo belongs to the nearest of them, and comes and goes with it.
    backs.forEach((o, j) => o && follow(o, pieces[j]));
    [...pieces, ...backs].forEach((o, i) => { const j = i % n, own = i < n ? `photo${j}` : 'map'; if (o) wear(o, new ShaderMaterial({ side: DoubleSide, vertexShader: withBody, uniforms: { ...shared, plan: { value: this.plans[j] }, from: { value: new Vector3(...shots[j].pos) }, wide: { value: 0 }, ...(i >= n && { map: { value: o.material.map } }) }, fragmentShader: `${head}${i < n ? '' : 'uniform sampler2D map;'}precision highp sampler2D;uniform sampler2D plan;uniform vec3 from;flat varying float id;varying vec3 side;
      float say(int k){return texelFetch(plan,ivec2(k,int(id+.5)),0).r;}
      void main(){float hide=1.-say(${n}),w;if(hide>=1.)discard;vec2 uv,s;
      ${each((k) => (k === j ? '' : `w=say(${k});if(w>0.){s=seen(toPhoto${k},${k},uv);hide=max(hide,s.x*w);}`))}
      // What the photo saw almost edge-on is a few pixels drawn out into streaks when you look at it straight.
      vec3 g=normalize(side),a=normalize(at-from),b=normalize(at-cameraPosition);if(abs(dot(g,b))>${STRETCH}*max(.02,abs(dot(g,a))))discard;
      if(hide>.02+.96*grain())discard;
      gl_FragColor=vec4(texture2D(${own},vUv).rgb,1.);
      #include <colorspace_fragment>
      }` })); });
    this.pieces = [...pieces, ...backs].filter(Boolean);
  }

  // How well each photo can stand in for this view: it should see the same places, from nearly the same side.
  rank(camera) {
    camera.updateMatrixWorld();
    const { x, y, z } = camera.position, { w, l, h } = this.dims, v = new Vector3(), score = this.shots.map(() => 0);
    const from = [Math.min(w - 0.05, Math.max(0.05, x)), Math.min(h - 0.05, Math.max(0.05, y)), Math.min(l - 0.05, Math.max(0.05, z))];
    for (const sx of [-0.8, -0.4, 0, 0.4, 0.8]) for (const sy of [-0.6, 0, 0.5]) {
      v.set(sx, sy, 0.5).unproject(camera).sub(camera.position).normalize();
      const far = rayToRoom(from, [v.x, v.y, v.z], this.dims) * 0.75, p = [from[0] + v.x * far, from[1] + v.y * far, from[2] + v.z * far];
      this.shots.forEach((s, k) => {
        const { f, r, u } = this.rays[k], d = p.map((c, i) => c - s.pos[i]), n = Math.hypot(...d) || 1, fw = dot3(f, d); if (fw < 0.1) return;
        const a = 0.5 + (s.focal * dot3(r, d)) / fw, b = 0.5 - (s.focal * s.aspect * dot3(u, d)) / fw, rim = Math.min(a, 1 - a, b, 1 - b);
        const same = (v.x * d[0] + v.y * d[1] + v.z * d[2]) / n;
        score[k] += (rim > 0 ? Math.min(1, 0.35 + rim * 6) : 0) * Math.exp(-3.2 * Math.acos(Math.min(1, Math.max(-1, same)))) * (1 - 0.35 * Math.abs(sx));
      });
    }
    return score.map((v, k) => (k < 4 ? v : v * 0.85)); // the photos of the four walls come first, others help out
  }

  /** Call before drawing. dt 0 switches at once. Returns true while one photo is still fading into another. */
  update(camera, dt = 0) {
    const n = this.n, score = this.rank(camera);
    // A photo keeps its place until another one is clearly better, so standing still never flickers.
    if (this.order) this.order.forEach((k, i) => { score[k] *= LEAD ** ((n - 1 - i) / (n - 1)); });
    const order = score.map((_, k) => k).sort((a, b) => score[b] - score[a]);
    if (!this.order || order.some((k, i) => k !== this.order[i])) { this.order = order; order.forEach((k, i) => order.forEach((j, m) => { this.goal[k * n + j] = i < m ? 1 : 0; })); }
    let busy = false; const step = dt ? dt / FADE : 1;
    for (let i = 0; i < n * n; i++) { const d = this.goal[i] - this.over[i]; if (!d) continue; this.over[i] = Math.abs(d) <= step ? this.goal[i] : this.over[i] + Math.sign(d) * step; busy ||= this.over[i] !== this.goal[i]; }
    // Every thing is shown by the best photo that can still show it from here.
    const place = []; this.order.forEach((k, i) => { place[k] = i; }); const c = [camera.position.x, camera.position.y, camera.position.z];
    this.things.forEach((list, j) => {
      const data = this.plans[j].image.data; let moved = false; const ease = (i, to) => { const d = to - data[i]; if (!d) return; data[i] = Math.abs(d) <= step ? to : data[i] + Math.sign(d) * step; moved = true; busy ||= data[i] !== to; };
      list.forEach((q, m) => {
        let show = 1; for (let k = 0; k < n; k++) q.fine[k] = usable(q.at, this.shots[k].pos, c, (place[k] ? 0.7 : 0.95) * (q.fine[k] ? 1 : 0.85)); q.torn = torn(q, this.shots[j].pos, c) > (q.torn ? 0.24 : 0.32); if (!q.fine[j] || q.torn) show = 0;
        for (let k = 0; k < n; k++) { const leads = place[k] < place[j] && q.fine[k]; if (leads && q.known[k] > 0.5) show = 0; ease(m * (n + 1) + k, leads ? 1 : 0); }
        ease(m * (n + 1) + n, show);
      });
      if (moved) this.plans[j].needsUpdate = true;
    });
    return busy;
  }
  dispose() { this.wide.dispose(); this.plans.forEach((t) => t.dispose()); this.old.forEach((m) => { m.map?.dispose(); m.dispose(); }); }
}
// Can a photo taken from `from` still show a thing at `p` to someone at `eye`? Its depth is a little wrong, and the closer you
// are and the more from the side you look, the more that shows: seen from elsewhere things turn into scraps.
function usable(p, from, eye, limit) {
  const a = [p[0] - from[0], p[1] - from[1], p[2] - from[2]], b = [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]], d = Math.max(0.0025, dot3(b, b));
  return dot3(a, b) > 0 && Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]) < limit * d && dot3(a, a) < 9 * d;
}
// Which part of a thing would be nothing but streaks from here (the same rule as in the drawing).
function torn({ points, faces: way }, from, eye) {
  let n = 0; for (let i = 0; i < points.length; i++) { const p = points[i], g = way[i], ax = p[0] - from[0], ay = p[1] - from[1], az = p[2] - from[2], bx = p[0] - eye[0], by = p[1] - eye[1], bz = p[2] - eye[2]; if (Math.abs(g[0] * bx + g[1] * by + g[2] * bz) * Math.hypot(ax, ay, az) > STRETCH * Math.abs(g[0] * ax + g[1] * ay + g[2] * az) * Math.hypot(bx, by, bz)) n++; }
  return n / points.length;
}
// Which part of these points a photo looked at: it saw them, or saw that nothing is there.
function looked(points, m, px) {
  let n = 0; for (const [x, y, z] of points) {
    const w = m[3] * x + m[7] * y + m[11] * z + m[15], u = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w, v = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w; if (w < 0.05 || u < 0.03 || u > 0.97 || v < 0.03 || v > 0.97) continue;
    const i = (((v * SMALL_H) | 0) * SMALL_W + ((u * SMALL_W) | 0)) * 4; if (w < (px[i] + px[i + 1] / 255) * 0.25 * 1.06) n++;
  }
  return n / points.length;
}
// The separate things in one photo's furniture: its connected pieces, those longer than a person is tall in parts. Every
// point is told which one it belongs to. Returns the middle and some points of each.
function bodies(geometry, matrix) {
  const { position } = geometry.attributes, { array: tri } = geometry.index, n = position.count, up = new Int32Array(n).map((_, i) => i), find = (i) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
  for (let i = 0; i < tri.length; i += 3) { const a = find(tri[i]); up[find(tri[i + 1])] = a; up[find(tri[i + 2])] = a; }
  const p = new Vector3(), at = new Float32Array(n * 3), boxes = new Map();
  for (let i = 0; i < n; i++) { p.fromBufferAttribute(position, i).applyMatrix4(matrix).toArray(at, i * 3); const k = find(i), b = boxes.get(k) ?? boxes.set(k, [9e9, 9e9, 9e9, -9e9, -9e9, -9e9]).get(k); for (let c = 0; c < 3; c++) { b[c] = Math.min(b[c], at[i * 3 + c]); b[c + 3] = Math.max(b[c + 3], at[i * 3 + c]); } }
  const ids = new Map(), list = [], own = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const root = find(i), b = boxes.get(root); let key = root; for (let c = 0; c < 3; c++) { const size = b[c + 3] - b[c], parts = Math.max(1, Math.round(size / PART)); key = key * 32 + Math.min(parts - 1, Math.floor(((at[i * 3 + c] - b[c]) / (size || 1)) * parts)); }
    if (!ids.has(key)) { ids.set(key, list.length); list.push({ all: [] }); } own[i] = ids.get(key); list[own[i]].all.push(i);
  }
  geometry.setAttribute('body', new BufferAttribute(own, 1)); const face = faces(geometry, matrix); geometry.setAttribute('face', new BufferAttribute(face, 3));
  return list.map(({ all }) => { const mean = [0, 0, 0]; for (const i of all) for (let c = 0; c < 3; c++) mean[c] += at[i * 3 + c] / all.length; const every = Math.ceil(all.length / 60), some = all.filter((_, i) => i % every === 0); return { at: mean, points: some.map((i) => [at[i * 3], at[i * 3 + 1], at[i * 3 + 2]]), faces: some.map((i) => [face[i * 3], face[i * 3 + 1], face[i * 3 + 2]]) }; });
}
// Gives every point of `back` the thing that the nearest point of `front` belongs to.
function follow(back, front) {
  const SIZE = 0.12, p = new Vector3(), bins = new Map(), key = (x, y, z) => ((x + 512) * 1024 + y + 512) * 1024 + z + 512, { position, body } = front.geometry.attributes, at = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) { p.fromBufferAttribute(position, i).applyMatrix4(front.matrixWorld).toArray(at, i * 3); const k = key(Math.floor(p.x / SIZE), Math.floor(p.y / SIZE), Math.floor(p.z / SIZE)); (bins.get(k) ?? bins.set(k, []).get(k)).push(i); }
  const g = back.geometry, count = g.attributes.position.count, own = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    p.fromBufferAttribute(g.attributes.position, i).applyMatrix4(back.matrixWorld); const c = [p.x, p.y, p.z].map((v) => Math.floor(v / SIZE)); let best = Infinity;
    for (let R = 0; R < 6 && best > ((R - 1) * SIZE) ** 2; R++) for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) for (let d = -R; d <= R; d++) { if (Math.max(Math.abs(a), Math.abs(b), Math.abs(d)) !== R) continue; for (const j of bins.get(key(c[0] + a, c[1] + b, c[2] + d)) ?? []) { const far = (at[j * 3] - p.x) ** 2 + (at[j * 3 + 1] - p.y) ** 2 + (at[j * 3 + 2] - p.z) ** 2; if (far < best) { best = far; own[i] = body.array[j]; } } }
  }
  g.setAttribute('body', new BufferAttribute(own, 1)); g.setAttribute('face', new BufferAttribute(faces(g, back.matrixWorld), 3));
}
// Which way the surface faces around every point, calmed over its neighbours: depth from a photo is never quite smooth.
function faces(geometry, matrix) {
  const { position } = geometry.attributes, { array: tri } = geometry.index, n = position.count, p = new Float32Array(n * 3), v = new Vector3(); for (let i = 0; i < n; i++) v.fromBufferAttribute(position, i).applyMatrix4(matrix).toArray(p, i * 3);
  let out = new Float32Array(n * 3);
  for (let i = 0; i < tri.length; i += 3) { const [a, b, c] = [tri[i] * 3, tri[i + 1] * 3, tri[i + 2] * 3], u = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]], w = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]], m = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; for (const k of [a, b, c]) for (let e = 0; e < 3; e++) out[k + e] += m[e]; }
  for (let round = 0; round < 3; round++) { const next = Float32Array.from(out); for (let i = 0; i < tri.length; i += 3) for (let e = 0; e < 3; e++) { const s = out[tri[i] * 3 + e] + out[tri[i + 1] * 3 + e] + out[tri[i + 2] * 3 + e]; for (let k = 0; k < 3; k++) next[tri[i + k] * 3 + e] += s; } out = next; }
  for (let i = 0; i < n; i++) { const l = Math.hypot(out[i * 3], out[i * 3 + 1], out[i * 3 + 2]) || 1; for (let e = 0; e < 3; e++) out[i * 3 + e] /= l; }
  return out;
}
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
