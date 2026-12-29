// Shows a room made of several photos. Every photo saw the furniture from its own place, and no two agree to the
// centimetre, so pieces of different photos are never mixed: the photo that suits the present view best is shown whole, the
// others only fill in what it could not see. As you walk and turn, one photo gives way to the next.
import { ShaderMaterial, WebGLRenderTarget, HalfFloatType, RGBAFormat, NearestFilter, DoubleSide, FrontSide, Matrix4, Vector3, Scene, Camera, Color, BufferAttribute, Mesh, PlaneGeometry } from 'three';
import { basis } from '../recon/views.js';
import { rayToBox } from '../recon/room.js';

const DEPTH_W = 1024, FADE = 0.35, LEAD = 1.12;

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
    const pieces = shots.map((_, k) => all.find((o) => o.name === `furniture_${k}`)), photos = pieces.map((p) => p?.material.map), walls = all.filter((o) => !o.name.startsWith('furniture'));
    this.over = Array.from({ length: n * n }, () => 0); // over[k * n + j]: how much photo k covers photo j, 0..1
    this.goal = [...this.over]; this.order = null;
    const shared = { over: { value: this.over } };
    shots.forEach((s, k) => { shared[`toPhoto${k}`] = { value: photoMatrix(s) }; shared[`photo${k}`] = { value: photos[k] ?? null }; shared[`depth${k}`] = { value: null }; });
    // What every photo saw: rendered once from its own camera.
    this.targets = shots.map((s, k) => {
      const t = new WebGLRenderTarget(DEPTH_W, Math.round(DEPTH_W / s.aspect), { type: HalfFloatType, format: RGBAFormat, minFilter: NearestFilter, magFilter: NearestFilter, generateMipmaps: false });
      const m = new ShaderMaterial({ side: DoubleSide, uniforms: { toPhoto: shared[`toPhoto${k}`] },
        vertexShader: 'uniform mat4 toPhoto;varying float z;void main(){vec4 p=toPhoto*modelMatrix*vec4(position,1.);z=p.w;gl_Position=vec4(p.x*2.-p.w,p.y*2.-p.w,p.w*.99-.05,p.w);}',
        fragmentShader: 'varying float z;void main(){gl_FragColor=vec4(z,0.,0.,1.);}' });
      const scene = new Scene(); scene.background = new Color(99, 0, 0); scene.matrixWorldAutoUpdate = false; group.updateWorldMatrix(true, true);
      const shown = all.map((o) => [o, o.visible, o.material, o.frustumCulled]); for (const [o] of shown) { o.visible = o === pieces[k] || walls.includes(o); o.material = m; o.frustumCulled = false; }
      const parent = group.parent; scene.add(group); renderer.setRenderTarget(t); renderer.render(scene, new Camera()); renderer.setRenderTarget(null);
      scene.remove(group); parent?.add(group); for (const [o, v, mat, c] of shown) { o.visible = v; o.material = mat; o.frustumCulled = c; } m.dispose();
      // Outlines are widened once here, a little for walls (r) and more for the floor (g), so that no rim of a chair is printed on them.
      const wide = t.clone(), grow = new ShaderMaterial({ uniforms: { map: { value: t.texture }, shape: { value: s.aspect } }, vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
        fragmentShader: 'uniform sampler2D map;uniform float shape;varying vec2 vUv;void main(){float a=texture2D(map,vUv).r,b=a;for(int i=0;i<16;i++){float t=float(i)*.392699;vec2 d=vec2(cos(t),shape*sin(t));a=min(a,texture2D(map,vUv+d*.0025).r);b=min(b,min(texture2D(map,vUv+d*.004).r,texture2D(map,vUv+d*.0075).r));}gl_FragColor=vec4(a,b,0.,1.);}' });
      const sheet = new Mesh(new PlaneGeometry(2, 2), grow), flat = new Scene(); sheet.frustumCulled = false; flat.add(sheet); renderer.setRenderTarget(wide); renderer.render(flat, new Camera()); renderer.setRenderTarget(null); sheet.geometry.dispose(); grow.dispose(); t.dispose();
      shared[`depth${k}`].value = wide.texture; return wide;
    });
    const each = (f) => shots.map((_, k) => f(k)).join('\n');
    const head = `precision highp float;uniform float over[${n * n}];varying vec2 vUv;varying vec3 at;${each((k) => `uniform mat4 toPhoto${k};uniform sampler2D photo${k};uniform sampler2D depth${k};`)}
      // x: how far inside the picture (0 at its rim), y: distance of this point / distance of what the photo saw there.
      uniform float wide;
      vec2 seen(mat4 m, sampler2D depth, out vec2 uv){vec4 p=m*vec4(at,1.);uv=p.xy/max(p.w,1e-4);if(p.w<.05)return vec2(0.,9.);vec2 e=min(uv,1.-uv);float a=smoothstep(0.,.09,e.x)*smoothstep(0.,.07,e.y);if(a<=0.)return vec2(0.,9.);vec4 d=texture2D(depth,uv);return vec2(a,p.w/(wide>.5?d.g:d.r));}
      // The same with a soft outline: how much of this point the photo saw, blended between the four nearest places it looked at.
      float saw(mat4 m,sampler2D depth,out vec2 uv){vec4 p=m*vec4(at,1.);uv=p.xy/max(p.w,1e-4);if(p.w<.05)return 0.;vec2 e=min(uv,1.-uv);float a=smoothstep(0.,.09,e.x)*smoothstep(0.,.07,e.y);if(a<=0.)return 0.;
        vec2 size=vec2(textureSize(depth,0)),g=uv*size-.5,f=fract(g);g=floor(g)+.5;vec4 r;for(int i=0;i<4;i++){vec4 d=texture2D(depth,(g+vec2(i&1,i>>1))/size);r[i]=1.-smoothstep(1.03,1.06,p.w/(wide>.5?d.g:d.r));}return a*mix(mix(r.x,r.y,f.x),mix(r.z,r.w,f.x),f.y);}
      float grain(){return fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));}`;
    const vertexShader = 'varying vec2 vUv;varying vec3 at;void main(){vUv=uv;vec4 p=modelMatrix*vec4(position,1.);at=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}', withBody = vertexShader.replace('void main(){', 'attribute vec3 body;varying vec3 whole;void main(){whole=body;');
    pieces.forEach((o) => o && bodies(o.geometry, o.matrixWorld));
    this.old = [];
    const wear = (o, material) => { this.old.push(o.material); o.material = material; };
    for (const o of walls) wear(o, new ShaderMaterial({ side: FrontSide, vertexShader, uniforms: { ...shared, map: { value: o.material.map }, wide: { value: o.name === 'floor' ? 1 : 0 } }, fragmentShader: `${head}uniform sampler2D map;
      void main(){vec3 c[${n}];float a[${n}];vec2 uv;float w,sum=0.;vec3 col=vec3(0.);
      ${each((k) => `a[${k}]=saw(toPhoto${k},depth${k},uv);c[${k}]=texture2D(photo${k},uv).rgb;`)}
      float bare=1.;for(int k=0;k<${n};k++){w=a[k];for(int m=0;m<${n};m++)if(m!=k)w*=1.-a[m]*over[m*${n}+k];col+=c[k]*w;sum+=w;bare*=1.-a[k];}
      col=(col+texture2D(map,vUv).rgb*bare)/(sum+bare);gl_FragColor=vec4(col,1.);
      #include <colorspace_fragment>
      }` }));
    pieces.forEach((o, j) => o && wear(o, new ShaderMaterial({ side: DoubleSide, vertexShader: withBody, uniforms: { ...shared, from: { value: new Vector3(...shots[j].pos) }, wide: { value: 0 } }, fragmentShader: `${head}uniform vec3 from;varying vec3 whole;
      void main(){vec2 uv,s;float hide=0.;
      ${each((k) => (k === j ? '' : `s=seen(toPhoto${k},depth${k},uv);hide=max(hide,s.x*over[${k * n + j}]);`))}
      // A photo knows only the side of things it was taken from. Seen from elsewhere they turn into scraps, so they step back,
      // sooner when another photo leads, and each thing as a whole.
      vec3 e=normalize(whole-cameraPosition),q=normalize(whole-from);float lead=1.;${each((k) => (k === j ? '' : `lead=min(lead,over[${j * n + k}]);`))}
      hide=max(hide,1.-smoothstep(mix(.84,.64,lead),mix(.86,.66,lead),dot(e,q)));
      // The same for things you stand right next to: the photo saw them from too far away.
      hide=max(hide,smoothstep(2.9,3.1,distance(at,from)/max(.05,distance(at,cameraPosition))));
      if(hide>.02+.96*grain())discard;
      gl_FragColor=vec4(texture2D(photo${j},vUv).rgb,1.);
      #include <colorspace_fragment>
      }` })));
    this.pieces = pieces.filter(Boolean);
  }

  // How well each photo can stand in for this view: it should see the same places, from nearly the same side.
  rank(camera) {
    camera.updateMatrixWorld();
    const { x, y, z } = camera.position, { w, l, h } = this.dims, v = new Vector3(), score = this.shots.map(() => 0);
    const from = [Math.min(w - 0.05, Math.max(0.05, x)), Math.min(h - 0.05, Math.max(0.05, y)), Math.min(l - 0.05, Math.max(0.05, z))];
    for (const sx of [-0.8, -0.4, 0, 0.4, 0.8]) for (const sy of [-0.6, 0, 0.5]) {
      v.set(sx, sy, 0.5).unproject(camera).sub(camera.position).normalize();
      const far = rayToBox(from, [v.x, v.y, v.z], this.dims) * 0.75, p = [from[0] + v.x * far, from[1] + v.y * far, from[2] + v.z * far];
      this.shots.forEach((s, k) => {
        const { f, r, u } = this.rays[k], d = p.map((c, i) => c - s.pos[i]), n = Math.hypot(...d) || 1, fw = dot3(f, d); if (fw < 0.1) return;
        const a = 0.5 + (s.focal * dot3(r, d)) / fw, b = 0.5 - (s.focal * s.aspect * dot3(u, d)) / fw, rim = Math.min(a, 1 - a, b, 1 - b);
        const same = (v.x * d[0] + v.y * d[1] + v.z * d[2]) / n;
        score[k] += (rim > 0 ? Math.min(1, 0.35 + rim * 6) : 0) * Math.exp(-3.2 * Math.acos(Math.min(1, Math.max(-1, same)))) * (1 - 0.35 * Math.abs(sx));
      });
    }
    return score;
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
    return busy;
  }
  dispose() { this.targets.forEach((t) => t.dispose()); this.old.forEach((m) => { m.map?.dispose(); m.dispose(); }); }
}
// Every connected piece gets its middle written into all its points, so that a chair comes and goes as one. Pieces longer
// than a person is tall are treated part by part.
function bodies(geometry, matrix) {
  const { position } = geometry.attributes, { array: tri } = geometry.index, n = position.count, up = new Int32Array(n).map((_, i) => i), find = (i) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
  for (let i = 0; i < tri.length; i += 3) { const a = find(tri[i]); up[find(tri[i + 1])] = a; up[find(tri[i + 2])] = a; }
  const p = new Vector3(), at = new Float32Array(n * 3), boxes = new Map();
  for (let i = 0; i < n; i++) { p.fromBufferAttribute(position, i).applyMatrix4(matrix).toArray(at, i * 3); const k = find(i), b = boxes.get(k) ?? boxes.set(k, [9e9, 9e9, 9e9, -9e9, -9e9, -9e9]).get(k); for (let c = 0; c < 3; c++) { b[c] = Math.min(b[c], at[i * 3 + c]); b[c + 3] = Math.max(b[c + 3], at[i * 3 + c]); } }
  for (let i = 0; i < n; i++) { const b = boxes.get(find(i)); for (let c = 0; c < 3; c++) { const size = b[c + 3] - b[c], parts = Math.max(1, Math.round(size / 1.6)), part = Math.min(parts - 1, Math.floor(((at[i * 3 + c] - b[c]) / (size || 1)) * parts)); at[i * 3 + c] = b[c] + (size * (part + 0.5)) / parts; } }
  geometry.setAttribute('body', new BufferAttribute(at, 3));
}
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
