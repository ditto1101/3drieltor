// Binary glTF writer for rooms: textured, unlit meshes, quantised and meshopt-coded.
import { surface, pointOn, outlineOf, floorTriangles } from './room.js';
import { encodeAttribute, encodeTriangles } from './compact.js';

const MESHOPT = 'EXT_meshopt_compression', WEBP = 'EXT_texture_webp';

export function writeGlb({ meshes, extras, dims }) {
  const chunks = [], bufferViews = [], accessors = [];
  let offset = 0, virtual = 0;
  const store = (bytes) => {
    const at = offset, pad = (4 - (bytes.byteLength % 4)) % 4;
    chunks.push(bytes, new Uint8Array(pad)); offset += bytes.byteLength + pad;
    return at;
  };
  // Buffer 0 is the file; buffer 1 is the size of the data after decoding and holds no bytes itself.
  const coded = (bytes, count, stride, mode, target) => {
    const size = count * stride, byteOffset = store(bytes);
    bufferViews.push({ buffer: 1, byteOffset: virtual, byteLength: size, target, ...(mode === 'ATTRIBUTES' && { byteStride: stride }), extensions: { [MESHOPT]: { buffer: 0, byteOffset, byteLength: bytes.byteLength, byteStride: stride, mode, count } } });
    virtual += (size + 3) & ~3;
    return bufferViews.length - 1;
  };
  const add = (a) => accessors.push(a) - 1;
  const used = ['KHR_materials_unlit', 'KHR_mesh_quantization', MESHOPT];
  const json = {
    asset: { version: '2.0', generator: '3drieltor' }, extensionsUsed: used, extensionsRequired: used.slice(1),
    scene: 0, scenes: [{ nodes: meshes.map((_, i) => i) }], nodes: [], meshes: [], materials: [], textures: [], images: [],
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }], extras,
  };
  // Positions are stored as 16-bit steps of one common scale: about 0.1 mm in a 7 m room.
  const span = Math.max(dims.w, dims.h, dims.l) + 0.2, STEPS = 65535;
  const q = (v) => Math.min(STEPS, Math.max(0, Math.round(((v + 0.1) / span) * STEPS)));
  meshes.forEach((m, i) => {
    const n = m.positions.length / 3;
    const pos = new Uint16Array(n * 4), uv = new Uint16Array(n * 2), lo = [STEPS, STEPS, STEPS], hi = [0, 0, 0];
    for (let v = 0; v < n; v++) {
      for (let k = 0; k < 3; k++) { const x = q(m.positions[v * 3 + k]); pos[v * 4 + k] = x; lo[k] = Math.min(lo[k], x); hi[k] = Math.max(hi[k], x); }
      for (let k = 0; k < 2; k++) uv[v * 2 + k] = Math.round(Math.min(1, Math.max(0, m.uvs[v * 2 + k])) * 65535);
    }
    const idx = n < 65536 ? Uint16Array.from(m.indices) : m.indices;
    json.nodes.push({ name: m.name, mesh: i, translation: [-0.1, -0.1, -0.1], scale: [span, span, span] });
    json.meshes.push({ name: m.name, primitives: [{
      attributes: {
        POSITION: add({ bufferView: coded(encodeAttribute(new Uint8Array(pos.buffer), n, 8), n, 8, 'ATTRIBUTES', 34962), componentType: 5123, normalized: true, count: n, type: 'VEC3', min: lo, max: hi }),
        TEXCOORD_0: add({ bufferView: coded(encodeAttribute(new Uint8Array(uv.buffer), n, 4), n, 4, 'ATTRIBUTES', 34962), componentType: 5123, normalized: true, count: n, type: 'VEC2' }),
      },
      indices: add({ bufferView: coded(encodeTriangles(idx), idx.length, idx.BYTES_PER_ELEMENT, 'TRIANGLES', 34963), componentType: n < 65536 ? 5123 : 5125, count: idx.length, type: 'SCALAR' }),
      material: i,
    }] });
    json.materials.push({ name: m.name, doubleSided: !!m.doubleSided, extensions: { KHR_materials_unlit: {} }, pbrMetallicRoughness: { baseColorTexture: { index: i }, metallicFactor: 0, roughnessFactor: 1 } });
    const byteOffset = store(m.picture);
    bufferViews.push({ buffer: 0, byteOffset, byteLength: m.picture.byteLength });
    const webp = m.picture[0] === 0x52 && m.picture[8] === 0x57; // RIFF....WEBP
    json.images.push({ bufferView: bufferViews.length - 1, mimeType: webp ? 'image/webp' : 'image/jpeg' });
    json.textures.push(webp ? { sampler: 0, extensions: { [WEBP]: { source: i } } } : { source: i, sampler: 0 });
    if (webp && !used.includes(WEBP)) { used.push(WEBP); json.extensionsRequired.push(WEBP); }
  });
  Object.assign(json, { bufferViews, accessors, buffers: [{ byteLength: offset }, { byteLength: virtual, extensions: { [MESHOPT]: { fallback: true } } }] });
  let head = new TextEncoder().encode(JSON.stringify(json));
  if (head.length % 4) { const p = new Uint8Array(head.length + 4 - (head.length % 4)).fill(32); p.set(head); head = p; }
  const out = new Uint8Array(12 + 8 + head.length + 8 + offset), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true);
  dv.setUint32(12, head.length, true); dv.setUint32(16, 0x4e4f534a, true); out.set(head, 20);
  let at = 20 + head.length;
  dv.setUint32(at, offset, true); dv.setUint32(at + 4, 0x004e4942, true); at += 8;
  for (const c of chunks) { out.set(c, at); at += c.byteLength; }
  return out;
}

export function surfaceMesh(name, dims) {
  const f = surface(name, dims);
  if (dims.outline && (name === 'floor' || name === 'ceiling')) {
    const c = outlineOf(dims), up = name === 'floor', uv = c.map(([x, z]) => [x / dims.w, up ? z / dims.l : 1 - z / dims.l]);
    return { positions: new Float32Array(c.flatMap(([x, z]) => [x, f.o[1], z])), uvs: new Float32Array(uv.flat()), indices: new Uint32Array(floorTriangles(c).flatMap(([p, q, r]) => (up ? [p, r, q] : [p, q, r]))) };
  }
  const p = [pointOn(f, 0, 0), pointOn(f, 1, 0), pointOn(f, 1, 1), pointOn(f, 0, 1)];
  return { positions: new Float32Array(p.flat()), uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), indices: new Uint32Array([0, 3, 1, 1, 3, 2]) };
}

