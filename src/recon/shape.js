// Finds out where a room is not a plain box: steps, columns, niches, bays, an L-shape, cut-off corners. Starts from the
// box and all cameras (align.js) and asks for every change of the floor outline: do the photos agree with it better?
import { rayToRoom, raysToRoom, insideRoom, wallsOf } from './room.js';
import { spread, flatten, bareDepth } from './align.js';
import { basis } from './views.js';
import { smoothstep } from './depth.js';

const { max, min, abs, round } = Math, SIDES = ['a', 'b', 'c', 'd'];
const MIN_WIDTH = 0.075, MIN_STEP = 0.065; // of the room height: about 20 cm. Depth from photos is not good enough for less.

/**
 * changes: [{ side, from, to, depth, in0, in1 }] along a side of the box, from its left end as seen from inside. depth > 0:
 * something solid stands there from floor to ceiling; depth < 0: the room goes on behind that side. in0 and in1 make its ends
 * slant: its far edge is that much shorter at the left and right end. A cut-off corner is a solid that ends in a point.
 * Returns { w, l, h, outline, shift } or null if that is no room. `outline` is missing when it is a plain box.
 */
export function shapeRoom({ w, l, h }, changes) {
  const spot = { a: (s, d) => [s, d], b: (s, d) => [w - d, s], c: (s, d) => [w - s, l - d], d: (s, d) => [d, l - s] };
  const rects = changes.map(({ side, from, to, depth }) => { const [p, q] = [spot[side](from, 0), spot[side](to, depth)]; return { solid: depth > 0, x0: min(p[0], q[0]), x1: max(p[0], q[0]), z0: min(p[1], q[1]), z1: max(p[1], q[1]) }; });
  const lines = (vals) => [...vals].sort((a, b) => a - b).filter((v, i, s) => !i || v - s[i - 1] > 1e-6), xs = lines([0, w, ...rects.flatMap((r) => [r.x0, r.x1])]), zs = lines([0, l, ...rects.flatMap((r) => [r.z0, r.z1])]);
  const nx = xs.length - 1, nz = zs.length - 1, cells = new Uint8Array(nx * nz), open = (i, j) => i >= 0 && j >= 0 && i < nx && j < nz && cells[j * nx + i] === 1;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const x = (xs[i] + xs[i + 1]) / 2, z = (zs[j] + zs[j + 1]) / 2; let v = x > 0 && x < w && z > 0 && z < l; for (const r of rects) if (x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1) v = !r.solid; cells[j * nx + i] = v ? 1 : 0; }
  // Walk along the edge with the room on the right-hand side; every edge leads to exactly one other.
  const next = new Map(), key = (i, j) => i * 1000 + j; let edges = 0, clash = false; const put = (i, j, a, b) => { clash ||= next.has(key(i, j)); next.set(key(i, j), [a, b]); edges++; };
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { if (!open(i, j)) continue; if (!open(i, j - 1)) put(i, j, i + 1, j); if (!open(i + 1, j)) put(i + 1, j, i + 1, j + 1); if (!open(i, j + 1)) put(i + 1, j + 1, i, j + 1); if (!open(i - 1, j)) put(i, j + 1, i, j); }
  if (!edges || clash) return null;
  const start = next.values().next().value; let p = [], at = start; do { p.push([xs[at[0]], zs[at[1]]]); at = next.get(key(...at)); } while (at && (at[0] !== start[0] || at[1] !== start[1]) && p.length <= edges);
  if (p.length !== edges) return null; // in two parts, or with a hole
  const same = (q, r) => abs(q[0] - r[0]) < 1e-6 && abs(q[1] - r[1]) < 1e-6;
  for (const { side, from, to, depth, in0 = 0, in1 = 0 } of changes) for (const [s, move] of [[from, in0], [to, -in1]]) {
    if (!move) continue; const corner = spot[side](s, depth), goal = spot[side](s + move, depth), k = p.findIndex((q) => same(q, corner)); if (k < 0) return null; // something else took this corner
    // Points of other changes on the piece that disappears go with it.
    p = p.map((q, i) => (i === k ? goal : q)).filter((q, i) => i === k || !((q[0] - corner[0]) * (q[0] - goal[0]) + (q[1] - corner[1]) * (q[1] - goal[1]) < 1e-9 && abs((q[0] - corner[0]) * (goal[1] - corner[1]) - (q[1] - corner[1]) * (goal[0] - corner[0])) < 1e-9));
  }
  return roomFrom(p, h);
}

/**
 * A room from floor corners anywhere: moved so that it starts at 0, without corners that are none, in the usual order.
 * Returns { w, l, h, outline, shift } (what was added to every corner), or null.
 */
export function roomFrom(points, h) {
  const same = (q, r) => abs(q[0] - r[0]) < 1e-6 && abs(q[1] - r[1]) < 1e-6; let p = points.filter((q, i) => !same(q, points[(i + 1) % points.length]));
  p = p.filter((q, i) => { const a = p[(i + p.length - 1) % p.length], b = p[(i + 1) % p.length]; return abs((q[0] - a[0]) * (b[1] - q[1]) - (q[1] - a[1]) * (b[0] - q[0])) > 1e-7; });
  if (p.length < 4) return null;
  const x0 = min(...p.map((q) => q[0])), z0 = min(...p.map((q) => q[1])), W = max(...p.map((q) => q[0])) - x0, L = max(...p.map((q) => q[1])) - z0; p = p.map(([x, z]) => [x - x0, z - z0]);
  // The first corner is the left end of the wall that is farthest ahead, as in a plain room.
  const first = p.reduce((b, q, i) => (q[1] < p[b][1] - 1e-6 || (abs(q[1] - p[b][1]) < 1e-6 && q[0] < p[b][0]) ? i : b), 0); p = [...p.slice(first), ...p.slice(0, first)];
  const box = p.length === 4 && p.every((q, i) => same(q, [[0, 0], [W, 0], [W, L], [0, L]][i]));
  return { w: W, l: L, h, ...(!box && { outline: p }), shift: [-x0, -z0] };
}

// 1: what was seen lies on this wall. 0: something stands in front of it. Below 0: the photo looks right through the wall.
const agree = (seen, wall) => { const e = seen / wall - 1, s = 1 / (1 + (e / 0.045) ** 2) ** 2; return e > 0 ? s - smoothstep(0.05, 0.16, e) * 1.2 : s; };
const HIGH = 0.74; // above most furniture

/**
 * shots: [{ w, h, depth }], views: their cameras in the box `box` (height 1), maps: edge maps per photo (edges.js) or null.
 * Returns { room, views, changes, gain }, or null when the box is right.
 */
export function findShape(shots, views, box, maps = []) {
  const eyes = shots.map((s, i) => ({ v: views[i], ax: basis(views[i].yaw, views[i].pitch, views[i].roll), list: spread(s, round(Math.sqrt((3400 * s.w) / s.h))), map: maps[i] })); let total = 0;
  for (const e of eyes) { const { f, r, u } = e.ax, F = e.v.focal, G = F * e.v.aspect; total += e.list.length; e.rays = new Float64Array(e.list.length * 3); e.list.forEach(([x, y], m) => { const a = (x - 0.5) / F, b = (0.5 - y) / G; for (let k = 0; k < 3; k++) e.rays[m * 3 + k] = f[k] + r[k] * a + u[k] * b; }); }
  // How much better the photos must agree for each change. A change concerns the few photos that look there, however many there are.
  const NEED = 0.007 * min(1, 4 / shots.length);
  let now = shapeRoom(box, []); const most = max(...eyes.map((e) => e.list.length)), far = new Float64Array(most), met = new Uint8Array(most);
  // Scale and tilt of every photo's depth, measured against the best room known so far.
  const measure = (r) => { for (const e of eyes) { const wall = bareDepth({ ...e.v, pos: [e.v.pos[0] + r.shift[0], e.v.pos[1], e.v.pos[2] + r.shift[1]] }, e.list, r), f = flatten(e.list, wall, 0.035)?.f; e.seen = f ? Float64Array.from(e.list, ([x, y, d]) => 1 / max(0.02, (d - f[1] * (x - 0.5) - f[2] * (y - 0.5) - f[3]) / f[0])) : null; e.wall = Float64Array.from(wall, (q) => 1 / q); } };
  // Is there an upright line in the photo where this corner of the room should be? null: not in sight.
  const line = (e, o, x, z, r) => {
    const { f, r: right, u } = e.ax, F = e.v.focal, G = F * e.v.aspect, dx = x - o[0], dz = z - o[2]; let hit = 0, all = 0; if (!e.map || f[0] * dx + f[2] * dz < 0.05 || rayToRoom([o[0], 0.5, o[2]], [dx, 0, dz], r) < 0.98) return null;
    for (let i = 0; i < 16; i++) { const dy = (i + 0.5) / 16 - o[1], q = f[0] * dx + f[1] * dy + f[2] * dz, p = 0.5 + (F * (right[0] * dx + right[1] * dy + right[2] * dz)) / q, s = 0.5 - (G * (u[0] * dx + u[1] * dy + u[2] * dz)) / q; if (!(p >= 0 && p < 1 && s >= 0 && s < 1)) continue; all++; const g = e.map[1], v = g.data[((s * g.h) | 0) * g.w + ((p * g.w) | 0)]; hit += Math.exp(-((v / 0.006) ** 2) / 2); }
    return all > 5 ? hit / all : null;
  };
  /**
   * How well the photos agree with this room: { sum, room, sound } or null. New walls must be seen low and high, or a
   * wardrobe would become one; the sides of the box are walls anyway, whatever stands in front. `every`: each n-th point only.
   */
  function value(list, every = 1) {
    const r = shapeRoom(box, list); if (!r) return null; const walls = wallsOf(r); if (walls.some((e) => e.len < MIN_STEP)) return null;
    let sum = 0; const tally = walls.map(() => [0, 0, 0, 0]), o = [0, 0, 0], each = [];
    for (const e of eyes) {
      const before = sum; let corners = 0; o[0] = e.v.pos[0] + r.shift[0]; o[1] = e.v.pos[1]; o[2] = e.v.pos[2] + r.shift[1]; if (!insideRoom(o[0], o[2], r)) return null; if (!e.seen) continue;
      raysToRoom(o, e.rays, r, far, met, every);
      for (let m = 0; m < e.seen.length; m += every) { const t = far[m], k = met[m] - 2, y = o[1] + e.rays[m * 3 + 1] * t, a = agree(e.seen[m], t); sum += a * (k >= 0 && y > HIGH ? 1.7 : 0.7); if (k >= 0) { const q = tally[k], b = y > HIGH ? 0 : 2; q[b] += a; q[b + 1]++; } }
      for (const c of walls) corners += (line(e, o, c.x, c.z, r) ?? 0) * e.list.length * 0.005;
      each.push((sum - before) * every); sum += corners / every;
    }
    const old = ({ x, z, dx, dz }) => [[x, dx, r.shift[0]], [x, dx, r.shift[0] + box.w], [z, dz, r.shift[1]], [z, dz, r.shift[1] + box.l]].some(([q, dq, at]) => abs(q - at) + abs(dq) < 1e-6);
    return { sum: (sum * every) / total, each, room: r, sound: r.w > 0.5 && r.l > 0.5 && tally.every(([hi, nh, lo, nl], i) => old(walls[i]) || (nh * every < 10 || hi > nh * 0.15) && (nl * every < 14 || lo > nl * -0.1)) };
  }
  // Where the photos see surfaces that the walls so far do not explain. For every depth in front of (or behind) a side: which stretch of it?
  function ideas(side) {
    const across = side === 'a' || side === 'c', len = across ? box.w : box.l, deep = across ? box.l : box.w, BIN = 0.04, n = Math.ceil(len / BIN), out = [], steps = [-0.8, -0.5, -0.35, -0.25, -0.18, -0.12, -0.08, 0.07, 0.09, 0.12, 0.15, 0.19, 0.24, 0.3, 0.38, 0.47, 0.58, 0.72, 0.9, 1.1, 1.35, 1.65, 2, 2.4].filter((d) => d < deep * 0.75);
    for (const depth of steps) {
      const sums = Array.from({ length: 4 }, () => new Float64Array(n + 1)), [gh, gl, ch, cl] = sums;
      for (const e of eyes) {
        if (!e.seen) continue; const [ox, oy, oz] = e.v.pos, [away, along] = { a: [oz, ox], b: [box.w - ox, oz], c: [box.l - oz, box.w - ox], d: [ox, box.l - oz] }[side]; if (away < depth + 0.03) continue;
        for (let m = 0; m < e.seen.length; m++) {
          const dx = e.rays[m * 3], dz = e.rays[m * 3 + 2], into = side === 'a' ? -dz : side === 'b' ? dx : side === 'c' ? dz : -dx; if (into < 0.02) continue;
          const t = (away - depth) / into, s = along + (side === 'a' ? dx : side === 'b' ? dz : side === 'c' ? -dx : -dz) * t, y = oy + e.rays[m * 3 + 1] * t;
          if (s <= 0 || s >= len || y < 0 || y > 1 || (depth > 0 ? t >= e.wall[m] * 0.995 : e.wall[m] < (away / into) * 0.99)) continue;
          const k = ((s / BIN) | 0) + 1, g = agree(e.seen[m], t) - agree(e.seen[m], e.wall[m]); if (y > HIGH) { gh[k] += g * 1.7; ch[k]++; } else { gl[k] += g * 0.7; cl[k]++; }
        }
      }
      for (const g of sums) for (let i = 1; i <= n; i++) g[i] += g[i - 1];
      for (let i = 0; i < n; i++) for (let j = i + 2; j <= n; j++) { const hi = gh[j] - gh[i], lo = gl[j] - gl[i], many = ch[j] - ch[i], few = cl[j] - cl[i]; if (many < 12 || hi < many * 0.2 || lo < -0.1 * few || hi + lo < total * NEED * 0.7) continue; out.push({ g: hi + lo, side, from: i * BIN, to: j === n ? len : j * BIN, depth }); }
    }
    // The best few that are really different.
    out.sort((a, b) => b.g - a.g); const pick = []; for (const o of out) { if (pick.length >= 9) break; if (!pick.some((p) => abs(p.from - o.from) + abs(p.to - o.to) < 0.2 && abs(p.depth - o.depth) < abs(o.depth) * 0.35) && pick.filter((p) => alike(p, o)).length < 3) pick.push(o); } return pick.map(({ g, ...c }) => c);
  }
  // Two changes that mostly mean the same stretch of wall.
  const alike = (a, b) => a.side === b.side && a.depth > 0 === b.depth > 0 && min(a.to, b.to) - max(a.from, b.from) > 0.6 * (max(a.to, b.to) - min(a.from, b.from));
  const same = (a, b) => a.side === b.side && ['from', 'to', 'depth', 'in0', 'in1'].every((k) => abs((a[k] ?? 0) - (b[k] ?? 0)) < 0.031);
  // Depth is never perfect, and what one photo takes for a step another one may see to be flat. Then it is flat.
  // A small step needs a second witness, a slanting wall a stronger case: both are easily made up from bent depth.
  const undisputed = (a, b, c, strict = 1) => { const won = a.each.map((v, i) => v - b.each[i]).sort((x, y) => y - x), few = abs(c.depth) < 0.14 && won.length > 1; return won[0] > 0 && won.at(-1) > won[0] * -0.2 && (!few || won[1] > won[0] * 0.28) && a.sum - b.sum > strict * NEED * (c.in0 || c.in1 ? (c.depth > 0 ? 2 : 1.4) : 1); };
  const lengthOf = (c) => (c.side === 'a' || c.side === 'c' ? box.w : box.l);
  // A cut-off corner that is almost a straight wall is a camera a degree off, not a corner.
  const blunt = (c) => !((c.in0 ?? 0) + (c.in1 ?? 0) > c.to - c.from - 1e-9 && c.depth > 0) || min(c.to - c.from, c.depth) > 0.3 * max(c.to - c.from, c.depth);
  const allowed = (c) => blunt(c) && c.from >= 0 && c.to <= lengthOf(c) + 1e-9 && c.to - c.from >= MIN_WIDTH && abs(c.depth) >= MIN_STEP && (c.in0 ?? 0) >= 0 && (c.in1 ?? 0) >= 0 && (c.in0 ?? 0) + (c.in1 ?? 0) <= c.to - c.from + 1e-9;
  // Slides the edges of one change to where the photos agree best. An end at a corner of the box stays there.
  function tune(list, k, steps, every) {
    list = [...list]; let best = value(list, every); if (!best) return null; const c0 = list[k], keys = ['from', 'to', 'depth', ...(c0.in0 ? ['in0'] : []), ...(c0.in1 ? ['in1'] : [])].filter((q) => !(q === 'from' && c0.from === 0) && !(q === 'to' && c0.to === lengthOf(c0))), point = c0.in0 + c0.in1 === c0.to - c0.from;
    for (const step of steps) for (let go = true, n = 0; go && n < 8; n++) {
      go = false; for (const q of keys) for (const d of [-step, step]) {
        const c = { ...list[k], [q]: list[k][q] + d }; if (point) { if (q === 'in0' || q === 'in1') continue; if (c.in0) c.in0 = c.to - c.from; else c.in1 = c.to - c.from; } if (!allowed(c)) continue;
        const v = value(list.map((x, i) => (i === k ? c : x)), every); if (v && v.sum > best.sum + 1e-6) { best = v; list[k] = c; go = true; }
      }
    }
    return { ...best, list };
  }
  // The same change with straight ends, with slanting ones, and as a whole side that bulges out.
  const variants = (c) => { const len = lengthOf(c), out = [c]; if (c.depth < 0) for (const base of [c, { ...c, from: 0, to: len }]) for (const [p, q] of [[0.3, 0.3], [0.35, 0], [0, 0.35]]) out.push({ ...base, in0: p * (base.to - base.from), in1: q * (base.to - base.from) }); return out; };
  const corners = () => SIDES.flatMap((side) => { const c = { side, from: 0 }, len = lengthOf(c); return [0.2, 0.35, 0.55, 0.8, 1.1].flatMap((to) => [0.2, 0.35, 0.55, 0.8, 1.1].map((depth) => ({ ...c, to, depth, in0: 0, in1: to }))).filter((q) => q.to < len * 0.7 && blunt(q)); });
  measure(now); const plain = value([]); if (!plain) return null; let best = { ...plain, list: [] }; const steps = [];
  for (let round = 0; round < 8; round++) {
    const tries = [...SIDES.flatMap(ideas).flatMap(variants), ...corners()].map((c) => { const list = [...best.list, c], v = value(list, 3); return v && { v, list }; }).filter(Boolean).sort((a, b) => b.v.sum - a.v.sum), rough = value(best.list, 3), base = rough?.sum ?? 0, good = []; let top = null;
    // Different ones, or the many versions of one bad guess would leave no room for a good one.
    const differ = []; for (const [i, t] of tries.entries()) { if (differ.length >= 16 || t.v.sum <= base - NEED) break; const c = t.list.at(-1); if (t.v.sum !== tries[i - 1]?.v.sum && differ.filter((o) => alike(o.list.at(-1), c)).length < 3) differ.push(t); }
    const tuned = []; for (const t of differ) { const v = tune(t.list, t.list.length - 1, [0.06, 0.03], 3); if (v && !tuned.some((o) => same(o.list.at(-1), v.list.at(-1)))) tuned.push(v); }
    // A photo that looks straight at the wall in question took its scale from the wall where it was: it gets the scale that suits this room.
    for (const t of tuned.sort((a, b) => b.sum - a.sum).slice(0, 10)) { measure(t.room); const v = tune(t.list, t.list.length - 1, [0.06, 0.03], 3); if (v?.sound && undisputed(v, rough, v.list.at(-1), 0.8)) good.push(v); }
    // The best one that still holds when every point is looked at.
    for (const g of good.sort((a, b) => b.sum - a.sum).slice(0, 4)) { measure(g.room); const v = tune(g.list, g.list.length - 1, [0.015, 0.007], 1); if (v?.sound && v.sum > best.sum + NEED && undisputed(v, best, v.list.at(-1))) { top = v; break; } }
    if (!top) break;
    steps.push(top.sum - best.sum); best = top; now = top.room; measure(now);
    // What was found before may fit better now.
    for (let k = 0; k < best.list.length - 1; k++) { const v = tune(best.list, k, [0.02, 0.01], 1); if (v?.sound) best = v; } best = { ...value(best.list), list: best.list }; now = best.room; measure(now); best = { ...value(best.list), list: best.list };
  }
  if (!best.list.length) return null;
  // The ends of a bay often slant. Seen from the first guess, straight ends can look just as good.
  for (let k = 0; k < best.list.length; k++) {
    const c = best.list[k], wide = c.to - c.from; if (c.depth > 0 || (c.in0 && c.in1)) continue; let top = null;
    const rest = best.list.filter((x) => x !== c), without = shapeRoom(box, rest); if (!without) continue; measure(without); const bare = value(rest); if (!bare) continue;
    // Slanting ends, a little more depth and a narrow piece of wall beside them only make sense together.
    for (const [more, edge] of [[1, 0], [1.2, 0.07]]) for (const [p, q] of [[c.in0 || 0.2 * wide, c.in1 || 0.2 * wide], [c.in0 || 0.25 * wide, c.in1], [c.in0, c.in1 || 0.25 * wide]]) {
      const list = best.list.map((x, i) => (i === k ? { ...c, from: c.from || edge, depth: c.depth * more, in0: p, in1: q } : x)), r = shapeRoom(box, list); if (!r || !allowed(list[k])) continue; measure(r);
      const v = tune(list, k, [0.06, 0.03, 0.015], 3); if (!v) continue;
      v.list[k] = { ...v.list[k], ...((v.list[k].in0 ?? 0) < 0.045 && { in0: 0 }), ...((v.list[k].in1 ?? 0) < 0.045 && { in1: 0 }) }; const straight = shapeRoom(box, v.list), full = straight && (measure(straight), value(v.list)); if (full?.sound && full.sum > (top ?? best).sum + (top ? 0 : NEED * 0.4) && undisputed(full, bare, v.list[k])) top = { ...full, list: v.list };
    }
    if (top) best = top;
  }
  const { shift: s, ...room } = best.room; return { room, shift: s, views: views.map((v) => ({ ...v, pos: [v.pos[0] + s[0], v.pos[1], v.pos[2] + s[1]] })), changes: best.list, gains: steps };
}
