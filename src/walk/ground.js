// Where you can stand and how to get there. Works on the furniture grid stored in the room file.
import { insideRoom, toNearestWall } from '../recon/room.js';

const BODY = 0.2; // metres kept free around you

export class Ground {
  constructor(dims, grid) {
    this.dims = dims;
    this.cell = grid?.cell ?? 0.1;
    this.nx = grid?.nx ?? Math.ceil(dims.w / this.cell);
    this.nz = grid?.nz ?? Math.ceil(dims.l / this.cell);
    const src = grid?.cells ?? [];
    this.furniture = Uint8Array.from({ length: this.nx * this.nz }, (_, i) => src[i] ? 1 : 0);
    this.blocked = new Uint8Array(this.nx * this.nz);
    const r = Math.ceil(BODY / this.cell);
    for (let z = 0; z < this.nz; z++) for (let x = 0; x < this.nx; x++) {
      const cx = (x + 0.5) * this.cell, cz = (z + 0.5) * this.cell;
      let bad = !insideRoom(cx, cz, dims) || toNearestWall(cx, cz, dims) < BODY;
      for (let dz = -r; dz <= r && !bad; dz++) for (let dx = -r; dx <= r && !bad; dx++) {
        if (Math.hypot(dx, dz) * this.cell > BODY) continue;
        const X = x + dx, Z = z + dz;
        if (X >= 0 && Z >= 0 && X < this.nx && Z < this.nz && this.furniture[Z * this.nx + X] && insideRoom((X + 0.5) * this.cell, (Z + 0.5) * this.cell, dims)) bad = true;
      }
      this.blocked[z * this.nx + x] = bad ? 1 : 0;
    }
    this.keepLargestArea();
  }

  // Pockets behind furniture that cannot be reached are closed, so you can never get stuck in one.
  keepLargestArea() {
    const area = new Int32Array(this.blocked.length).fill(-1);
    let best = -1, bestSize = 0, id = 0;
    for (let s = 0; s < area.length; s++) {
      if (this.blocked[s] || area[s] >= 0) continue;
      const q = [s]; area[s] = id;
      for (let k = 0; k < q.length; k++) for (const j of this.around(q[k])) if (area[j] < 0 && !this.blocked[j]) { area[j] = id; q.push(j); }
      if (q.length > bestSize) { bestSize = q.length; best = id; }
      id++;
    }
    // A room so full that nothing is left free: ignore the furniture instead of trapping the visitor.
    if (bestSize < 12) { this.furniture.fill(0); this.blocked = this.blocked.map((_, i) => (insideRoom(...this.centre(i), this.dims) ? 0 : 1)); return; }
    for (let i = 0; i < area.length; i++) if (area[i] !== best) this.blocked[i] = 1;
  }

  around(i) {
    const x = i % this.nx, z = (i / this.nx) | 0, out = [];
    if (x) out.push(i - 1); if (x < this.nx - 1) out.push(i + 1);
    if (z) out.push(i - this.nx); if (z < this.nz - 1) out.push(i + this.nx);
    return out;
  }

  index(x, z) {
    return Math.min(this.nz - 1, Math.max(0, Math.floor(z / this.cell))) * this.nx + Math.min(this.nx - 1, Math.max(0, Math.floor(x / this.cell)));
  }
  centre(i) { return [((i % this.nx) + 0.5) * this.cell, (((i / this.nx) | 0) + 0.5) * this.cell]; }

  free(x, z) {
    if (this.blocked[this.index(x, z)]) return false;
    return insideRoom(x, z, this.dims) && toNearestWall(x, z, this.dims) >= BODY;
  }

  nearestFree(x, z) {
    if (this.free(x, z)) return [x, z];
    let best = null, bd = Infinity;
    for (let i = 0; i < this.blocked.length; i++) {
      if (this.blocked[i]) continue;
      const [cx, cz] = this.centre(i), d = (cx - x) ** 2 + (cz - z) ** 2;
      if (d < bd) { bd = d; best = [cx, cz]; }
    }
    return best ?? [this.dims.w / 2, this.dims.l / 2];
  }

  // Moves as far as possible and slides along whatever is in the way.
  slide(x, z, dx, dz) {
    if (this.free(x + dx, z + dz)) return [x + dx, z + dz];
    if (this.free(x + dx, z)) return [x + dx, z];
    if (this.free(x, z + dz)) return [x, z + dz];
    return [x, z];
  }

  clear(ax, az, bx, bz) {
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / (this.cell * 0.5));
    for (let i = 1; i <= n; i++) if (!this.free(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n)) return false;
    return true;
  }

  // Shortest walk around the furniture (A*), straightened so it does not look like a chess move.
  path(ax, az, bx, bz) {
    const [tx, tz] = this.nearestFree(bx, bz);
    if (this.clear(ax, az, tx, tz)) return [[tx, tz]];
    const [sx, sz] = this.nearestFree(ax, az);
    const start = this.index(sx, sz), goal = this.index(tx, tz);
    const g = new Float32Array(this.blocked.length).fill(Infinity), from = new Int32Array(this.blocked.length).fill(-1);
    const h = (i) => Math.hypot((i % this.nx) - (goal % this.nx), ((i / this.nx) | 0) - ((goal / this.nx) | 0));
    const open = new Set([start]); g[start] = 0;
    while (open.size) {
      let cur = -1, f = Infinity;
      for (const i of open) { const v = g[i] + h(i); if (v < f) { f = v; cur = i; } }
      if (cur === goal) break;
      open.delete(cur);
      const x = cur % this.nx, z = (cur / this.nx) | 0;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Z = z + dz, j = Z * this.nx + X;
        if ((!dx && !dz) || X < 0 || Z < 0 || X >= this.nx || Z >= this.nz || this.blocked[j]) continue;
        if (dx && dz && (this.blocked[z * this.nx + X] || this.blocked[Z * this.nx + x])) continue;
        const v = g[cur] + Math.hypot(dx, dz);
        if (v < g[j]) { g[j] = v; from[j] = cur; open.add(j); }
      }
    }
    if (from[goal] < 0) return [];
    const cells = []; for (let i = goal; i >= 0; i = from[i]) cells.push(this.centre(i));
    cells.reverse(); cells[cells.length - 1] = [tx, tz];
    const out = []; let at = [ax, az], k = 0;
    while (k < cells.length) {
      let far = k;
      for (let j = cells.length - 1; j > k; j--) if (this.clear(at[0], at[1], cells[j][0], cells[j][1])) { far = j; break; }
      out.push(cells[far]); at = cells[far]; k = far + 1;
    }
    return out;
  }
}
