// Which photo stands for which wall, and the room they all describe. No page and no pictures in here, only the reasoning.
import { roomFrom } from '../recon/shape.js';
import { outlineOf } from '../recon/room.js';

export const WALLS = ['a', 'b', 'c', 'd'], MORE = 6; // four walls, and up to so many photos besides
const QUARTER = Math.PI / 2;

/** The same room after a quarter turn to the right, `n` times: what was wall A becomes wall B. */
export function turned({ w, l, points, views }, n) {
  let r = { w, l, points, views };
  for (let k = 0; k < ((n % 4) + 4) % 4; k++) { const L = r.l, spin = ([x, z]) => [L - z, x]; r = { w: r.l, l: r.w, points: r.points?.map(spin) ?? null, views: r.views.map((v) => { if (!v) return v; const [x, z] = spin([v.pos[0], v.pos[2]]); return { ...v, pos: [x, v.pos[1], z], yaw: v.yaw + QUARTER }; }) }; }
  return r;
}

/**
 * photos: the photos that were scanned, walls = { a: photo, ... }, extras = [photo]; scan: what scanRoom returned for them.
 * pinned(photo): the owner has put this one on its wall and it stays. Returns the new { walls, extras }, the plain room
 * `found` = { w, l } in room heights, its corners `points` as parts of that room (null: just a box), the cameras in it, and
 * `twins`: walls whose photos show the same one.
 */
export function arrange(photos, { walls, extras }, scan, pinned = () => false) {
  const slot = (p) => WALLS.find((k) => walls[k] === p), looks = scan.photos.map((q) => (q.view ? q.look : -1)), [sx, sz] = scan.shift;
  let views = scan.photos.map((q) => q.view && { ...q.view, pos: [q.view.pos[0] - sx, q.view.pos[1], q.view.pos[2] - sz] }), turn = 0, twins = null;
  if (!photos.some(pinned) && [0, 1, 2, 3].every((q) => looks.includes(q))) {
    const best = [0, 1, 2, 3].map((q) => { const all = photos.map((_, i) => i).filter((i) => looks[i] === q); return all.find((i) => scan.photos[i].main) ?? all[0]; });
    walls = Object.fromEntries(best.map((i, q) => [WALLS[q], photos[i]])); extras = photos.filter((_, i) => !best.includes(i));
  } else {
    // Photos stay on their walls. The room is turned so that most of them are right.
    const votes = [0, 0, 0, 0]; photos.forEach((p, i) => { const k = WALLS.indexOf(slot(p)); if (k >= 0 && looks[i] >= 0) votes[(k - looks[i] + 4) % 4] += pinned(p) ? 1.5 : 1; }); turn = votes.indexOf(Math.max(...votes));
    const on = photos.map((p, i) => [slot(p), looks[i]]).filter(([k, q]) => k && q >= 0), same = on.filter(([k, q]) => on.some(([m, r]) => m !== k && r === q)).map(([k]) => k).sort(); if (same.length) twins = same;
  }
  const { w, l } = scan.box, r = turned({ w, l, points: scan.dims.outline ? outlineOf(scan.dims).map(([x, z]) => [x - sx, z - sz]) : null, views }, turn);
  const right = photos.map((p, i) => WALLS[(looks[i] + turn) % 4] === WALLS.find((k) => walls[k] === p) && looks[i] >= 0);
  return { walls, extras, twins, right, found: { w: r.w, l: r.l }, points: r.points?.map(([x, z]) => [x / r.w, z / r.l]) ?? null, views: r.views };
}

/** The room in metres from the plain box and its corners as parts of it: { dims, shift }. */
export function inMetres({ w, l, h }, points) {
  const r = points && roomFrom(points.map(([x, z]) => [x * w, z * l]), h); if (!r) return { dims: { w, l, h }, shift: [0, 0] };
  const { shift, ...dims } = r; return { dims, shift };
}
