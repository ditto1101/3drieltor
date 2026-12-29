// Shrinks furniture meshes about ten times: fewer triangles where the surface is flat, then meshopt coding.
import { MeshoptSimplifier, MeshoptEncoder } from 'meshoptimizer';

export const ready = Promise.all([MeshoptSimplifier.ready, MeshoptEncoder.ready]);

export function simplify({ positions, uvs, indices }, error = 0.006, hold = 2) {
  // UV weight (`hold`) keeps the photo from sliding over the surface while triangles are merged.
  const [idx] = MeshoptSimplifier.simplifyWithAttributes(indices, positions, 3, uvs, 2, [hold, hold], null, Math.min(3 * 400, indices.length), error, ['ErrorAbsolute']);
  const [remap, count] = MeshoptEncoder.reorderMesh(idx, true, true);
  const p = new Float32Array(count * 3), t = new Float32Array(count * 2);
  for (let i = 0; i < remap.length; i++) {
    const j = remap[i]; if (j === 0xffffffff) continue;
    p.set(positions.subarray(i * 3, i * 3 + 3), j * 3); t.set(uvs.subarray(i * 2, i * 2 + 2), j * 2);
  }
  return { positions: p, uvs: t, indices: idx };
}

export const encodeAttribute = (bytes, count, stride) => MeshoptEncoder.encodeGltfBuffer(bytes, count, stride, 'ATTRIBUTES', 0);
export const encodeTriangles = (indices) => MeshoptEncoder.encodeGltfBuffer(new Uint8Array(indices.buffer, indices.byteOffset, indices.byteLength), indices.length, indices.BYTES_PER_ELEMENT, 'TRIANGLES', 0);
