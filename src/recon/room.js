// Room frame, in metres. Origin is the floor corner between wall D and wall A.
// x runs along wall A (0..w), z runs away from it (0..l), y is up (0..h).
// Standing inside and turning right you face A, B, C, D in that order.
export const WALLS = ['a', 'b', 'c', 'd'];
export const SURFACES = ['floor', 'ceiling', 'a', 'b', 'c', 'd'];

// Every surface is origin + s*S + t*T with s to the right and t downwards in its texture.
export function surface(name, { w, l, h }) {
  switch (name) {
    case 'a': return { o: [0, h, 0], s: [w, 0, 0], t: [0, -h, 0], n: [0, 0, 1], sw: w, sh: h };
    case 'b': return { o: [w, h, 0], s: [0, 0, l], t: [0, -h, 0], n: [-1, 0, 0], sw: l, sh: h };
    case 'c': return { o: [w, h, l], s: [-w, 0, 0], t: [0, -h, 0], n: [0, 0, -1], sw: w, sh: h };
    case 'd': return { o: [0, h, l], s: [0, 0, -l], t: [0, -h, 0], n: [1, 0, 0], sw: l, sh: h };
    case 'floor': return { o: [0, 0, 0], s: [w, 0, 0], t: [0, 0, l], n: [0, 1, 0], sw: w, sh: l };
    case 'ceiling': return { o: [0, h, l], s: [w, 0, 0], t: [0, 0, -l], n: [0, -1, 0], sw: w, sh: l };
  }
  throw new Error(`Unknown surface ${name}`);
}

export const pointOn = (f, s, t) => [0, 1, 2].map((i) => f.o[i] + f.s[i] * s + f.t[i] * t);

// Corners of a wall as seen from inside: top-left, top-right, bottom-right, bottom-left.
export function wallCorners(name, dims) {
  const f = surface(name, dims);
  return [pointOn(f, 0, 0), pointOn(f, 1, 0), pointOn(f, 1, 1), pointOn(f, 0, 1)];
}

// Distance along a ray (from a point inside the room) to the walls, floor or ceiling.
export function rayToBox(o, d, { w, l, h }) {
  const tx = d[0] > 1e-9 ? (w - o[0]) / d[0] : d[0] < -1e-9 ? -o[0] / d[0] : Infinity;
  const ty = d[1] > 1e-9 ? (h - o[1]) / d[1] : d[1] < -1e-9 ? -o[1] / d[1] : Infinity;
  const tz = d[2] > 1e-9 ? (l - o[2]) / d[2] : d[2] < -1e-9 ? -o[2] / d[2] : Infinity;
  return Math.min(tx, ty, tz);
}
