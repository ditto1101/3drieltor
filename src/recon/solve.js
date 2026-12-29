// Levenberg-Marquardt with a numeric Jacobian, up to some 80 parameters.
export function levenbergMarquardt(residuals, start, { iterations = 80, step = 1e-5 } = {}) {
  let p = [...start];
  let r = residuals(p);
  let cost = sum2(r);
  let lambda = 1e-2;
  for (let it = 0; it < iterations; it++) {
    const n = p.length;
    // With many cameras most numbers touch only a few of the errors: zeros are left out.
    const rows = [], J = p.map((v, j) => {
      const q = [...p]; q[j] = v + step;
      const rj = residuals(q), row = new Float64Array(r.length), at = new Int32Array(r.length); let k = 0;
      for (let i = 0; i < row.length; i++) { const d = (rj[i] - r[i]) / step; if (d) { row[i] = d; at[k++] = i; } }
      rows.push(at.subarray(0, k)); return row;
    });
    const A = J.map(() => new Array(n));
    for (let a = 0; a < n; a++) for (let b = a; b < n; b++) { const at = rows[a].length < rows[b].length ? rows[a] : rows[b], x = J[a], y = J[b]; let s = 0; for (let k = 0; k < at.length; k++) { const i = at[k]; s += x[i] * y[i]; } A[a][b] = A[b][a] = s; }
    const g = J.map((row) => -dot(row, r));
    let improved = false;
    for (let tries = 0; tries < 8; tries++) {
      const M = A.map((row, i) => row.map((v, k) => (i === k ? v * (1 + lambda) + 1e-12 : v)));
      const d = solveLinear(M, g);
      const q = d && p.map((v, i) => v + d[i]);
      const rq = q && residuals(q);
      const cq = rq ? sum2(rq) : Infinity;
      if (cq < cost) {
        const gain = cost - cq;
        p = q; r = rq; cost = cq; lambda = Math.max(lambda / 4, 1e-9); improved = true;
        if (gain < 1e-14) return { p, cost };
        break;
      }
      lambda *= 6;
    }
    if (!improved) break;
  }
  return { p, cost };
}

export function solveLinear(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let i = c + 1; i < n; i++) if (Math.abs(M[i][c]) > Math.abs(M[piv][c])) piv = i;
    if (Math.abs(M[piv][c]) < 1e-14) return null;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let i = 0; i < n; i++) {
      if (i === c) continue;
      const k = M[i][c] / M[c][c];
      if (k) for (let j = c; j <= n; j++) M[i][j] -= k * M[c][j];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

export const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
const sum2 = (r) => dot(r, r);

// Small deterministic generator, so the same photos always give the same model.
export function rng(seed = 1) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
