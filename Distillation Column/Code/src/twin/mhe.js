// Layer 4 — Inference: moving horizon estimation (MHE) of states and parameters.
//
// At control cycle k the MHE takes the measurements that have ARRIVED in the historian over the last
// H samples (each tagged with the time it was taken, not the time it arrived), the inputs that were
// actually applied, and solves
//
//   min  ||x_s - x̄_s||²_Px + ||θ - θ̄||²_Pθ  +  Σ_j Σ_m ((y_m(t_j) - h_m(x(t_j), θ)) / σ_m)²
//  x_s,θ
//   s.t. x(t) from the reduced model started at x_s (window start), θ = [η, E, z_F]
//
// (single shooting, no process noise; Gauss–Newton with Levenberg–Marquardt damping and box bounds).
// Missing samples (sensor dropout, packet loss, late analyser results) simply drop out of the sum —
// that is how data quality and the information flow reach the estimator.
// The arrival cost x̄_s, θ̄ comes from the previous solution, so the estimator has memory beyond the window.

const PAR = ['eta', 'E', 'zF'];
const PBOX = { eta: [0.5, 1.4], E: [0.15, 1.0], zF: [0.01, 0.45] };
const PSIG = { eta: 0.05, E: 0.08, zF: 0.02 };   // arrival-cost spreads for the parameters

export { PAR, PBOX, PSIG };   // read by the notebook export
export class MHE {
  constructor(model, opts = {}) {
    this.m = model;
    this.H = opts.horizon ?? 10;          // samples in the window
    this.sigX = opts.sigX ?? 0.03;        // arrival-cost spread on the window-start state
    this.maxIt = opts.maxIt ?? 15;
    this.prior = null;                     // { x, theta }
    this.last = null;                      // last solution
  }
  reset() { this.prior = null; this.last = null; }
  init(x, theta) { this.prior = { x: Float64Array.from(x), theta: { ...theta } }; }

  // window: { times[], u[] (applied inputs per interval), meas[] (per time: {id: value} only for valid data),
  //          sensors (model-side definitions with sigma), F (feed flow) }
  solve(win) {
    const t0 = performance.now();
    const m = this.m, n = m.N + 2, nt = win.times.length;
    if (!this.prior || nt < 2) return { ok: false, reason: 'no prior / data' };
    const nv = n + PAR.length;
    // decision vector z = [x_s (n), η, E, zF]
    let z = new Float64Array(nv);
    z.set(this.prior.x); PAR.forEach((k, i) => (z[n + i] = this.prior.theta[k]));
    const zPrior = Float64Array.from(z);
    const sens = win.sensors;
    const sig = Object.fromEntries(sens.map((s) => [s.id, s.sigma]));
    const resid = (zz) => {
      const theta = { eta: zz[n], E: zz[n + 1], zF: zz[n + 2] };
      const p = { F: win.F, ...theta };
      const r = [];
      for (let i = 0; i < n; i++) r.push((zz[i] - zPrior[i]) / this.sigX);
      PAR.forEach((k, i) => r.push((zz[n + i] - zPrior[n + i]) / PSIG[k]));
      let x = zz.subarray(0, n);
      for (let j = 0; j < nt; j++) {
        if (j > 0) x = m.simulate(x, win.u[j - 1], p, win.times[j] - win.times[j - 1]);
        const yk = m.measure(x, win.u[Math.min(j, nt - 2)], p, sens);
        const mj = win.meas[j];
        for (const s of sens) r.push(mj[s.id] == null ? 0 : (mj[s.id] - yk[s.id]) / sig[s.id]);
      }
      return { r, xEnd: x, theta };
    };
    const clampZ = (zz) => {
      for (let i = 0; i < n; i++) zz[i] = Math.min(1, Math.max(0, zz[i]));
      PAR.forEach((k, i) => (zz[n + i] = Math.min(PBOX[k][1], Math.max(PBOX[k][0], zz[n + i]))));
      return zz;
    };
    let cur = resid(z), f = cur.r.reduce((a, b) => a + b * b, 0), lam = 1e-2, it = 0, ok = true;
    const f0 = f;
    // convergence bookkeeping: 'ok' = met a stopping test, 'nc' = iteration limit hit first, 'fail' = numerical failure
    let conv = false, why = `iteration limit (${this.maxIt}) reached`;
    for (; it < this.maxIt && !conv; it++) {
      // finite-difference Jacobian
      const nr = cur.r.length, J = Array.from({ length: nv }, () => new Float64Array(nr));
      for (let c = 0; c < nv; c++) {
        const h = c < n ? 1e-4 : 1e-3, zp = Float64Array.from(z); zp[c] += h;
        const rp = resid(zp).r;
        for (let k = 0; k < nr; k++) J[c][k] = (rp[k] - cur.r[k]) / h;
      }
      // normal equations (JᵀJ + λ diag) δ = -Jᵀr
      const A = Array.from({ length: nv }, () => new Float64Array(nv)), g = new Float64Array(nv);
      for (let a = 0; a < nv; a++) {
        let ga = 0; for (let k = 0; k < nr; k++) ga += J[a][k] * cur.r[k]; g[a] = ga;
        for (let b = a; b < nv; b++) { let s = 0; for (let k = 0; k < nr; k++) s += J[a][k] * J[b][k]; A[a][b] = A[b][a] = s; }
      }
      let improved = false;
      for (let tries = 0; tries < 6 && !improved; tries++) {
        const Ad = A.map((row, a) => { const r2 = Float64Array.from(row); r2[a] += lam * (row[a] + 1e-9); return r2; });
        const d = solveSym(Ad, g.map((v) => -v));
        if (!d) { lam *= 10; continue; }
        const zn = clampZ(z.map((v, i) => v + d[i]));
        const nw = resid(zn), fn = nw.r.reduce((a, b) => a + b * b, 0);
        if (fn < f) { z = zn; cur = nw; const df = f - fn; f = fn; lam = Math.max(1e-6, lam / 5); improved = true; if (df < 1e-6 * f0) { conv = true; why = 'cost change below tolerance'; } }
        else lam *= 10;
      }
      if (!improved) { conv = true; why = 'no further descent (stationary point)'; it++; break; }
    }
    if (!Number.isFinite(f) || !cur.r.every(Number.isFinite)) { ok = false; why = 'non-finite cost (numerical failure)'; }
    const nMeasW = win.meas.reduce((a, mj) => a + Object.keys(mj).length, 0);
    const status = !ok ? 'fail' : conv ? 'ok' : 'nc';
    const theta = cur.theta, xEnd = Float64Array.from(cur.xEnd);
    // arrival cost for the next window: shift the window start one sample forward along the solution
    if (ok) {
      const p = { F: win.F, ...theta };
      const xs2 = nt > 1 ? m.simulate(z.subarray(0, n), win.u[0], p, win.times[1] - win.times[0]) : z.subarray(0, n);
      this.prior = { x: Float64Array.from(xs2), theta: { ...theta } };
    }
    // fit = cost per measurement (≈ 1 when residuals match the assumed noise; ≫ 1 flags sensor faults or model mismatch)
    const ms = performance.now() - t0;
    const ens = ok ? this.ensemble(z, cur, resid, clampZ, win, n) : [], tunc = ok ? this.tunc : null;
    this.last = { ens, tunc, ok, status, why, x: xEnd, theta, cost: f, cost0: f0, iters: it, ms, nMeas: nMeasW, fit: f / Math.max(1, nMeasW) };
    return this.last;
  }

  // Uncertainty: the Gaussian approximation of the posterior at the solution has information matrix JᵀJ
  // (measurement terms + arrival cost). Draw z = ẑ + L⁻ᵀξ with JᵀJ = LLᵀ and carry each draw to the end of the window.
  ensemble(z, cur, resid, clampZ, win, n, Ns = 40) {
    const nv = z.length, nr = cur.r.length, J = [], G = [], m = this.m, T = (x) => Array.from({ length: n }, (_, i) => m.temp(x, i)), T0 = T(cur.xEnd);
    this.tunc = null;
    for (let c = 0; c < nv; c++) { const h = c < n ? 1e-4 : 1e-3, zp = Float64Array.from(z); zp[c] += h; const q = resid(zp), r = q.r; J.push(r.map((v, k) => (v - cur.r[k]) / h)); G.push(T(q.xEnd).map((v, i) => (v - T0[i]) / h)); }
    const L = Array.from({ length: nv }, () => new Float64Array(nv));
    for (let a = 0; a < nv; a++) for (let b = 0; b <= a; b++) {
      let s = a === b ? 1e-9 : 0; for (let k = 0; k < nr; k++) s += J[a][k] * J[b][k];
      for (let k = 0; k < b; k++) s -= L[a][k] * L[b][k];
      if (a === b) { if (!(s > 0)) return []; L[a][a] = Math.sqrt(s); } else L[a][b] = s / L[b][b];
    }
    // temperature uncertainty at the current time, linearised: prior (arrival cost only) and posterior (with data)
    //   Var_prior = G S Gᵀ,  Var_post = G (JᵀJ)⁻¹ Gᵀ,  G = ∂T_i(t_k)/∂z.  support = 1 − Var_post/Var_prior
    const S = Array.from({ length: nv }, (_, c) => (c < n ? this.sigX : PSIG[PAR[c - n]]));
    this.tunc = T0.map((t, i) => {
      let vp = 0; for (let c = 0; c < nv; c++) vp += (G[c][i] * S[c]) ** 2;
      const w = new Float64Array(nv); let v = 0;
      for (let a = 0; a < nv; a++) { let q = G[a][i]; for (let k = 0; k < a; k++) q -= L[a][k] * w[k]; w[a] = q / L[a][a]; v += w[a] * w[a]; }
      return { T: t, sd: Math.sqrt(v), prior: Math.sqrt(vp), support: vp > 1e-12 ? Math.max(0, 1 - v / vp) : 0 };
    });
    const out = [];
    for (let q = 0; q < Ns; q++) {
      const d = new Float64Array(nv);
      for (let i = nv - 1; i >= 0; i--) { let s = gauss(); for (let k = i + 1; k < nv; k++) s -= L[k][i] * d[k]; d[i] = s / L[i][i]; }
      const r = resid(clampZ(z.map((v, i) => v + d[i])));
      out.push({ x: Float64Array.from(r.xEnd), theta: r.theta });
    }
    return out;
  }
}
const gauss = () => { let u = 0; while (u === 0) u = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random()); };

// symmetric positive-definite solve (Cholesky); returns null if not SPD
export function solveSym(A, b) {
  const n = b.length, L = Array.from({ length: n }, () => new Float64Array(n));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = A[i][j]; for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      if (i === j) { if (s <= 0) return null; L[i][i] = Math.sqrt(s); } else L[i][j] = s / L[j][j];
    }
  }
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) { let s = b[i]; for (let k = 0; k < i; k++) s -= L[i][k] * y[k]; y[i] = s / L[i][i]; }
  const x = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) { let s = y[i]; for (let k = i + 1; k < n; k++) s -= L[k][i] * x[k]; x[i] = s / L[i][i]; }
  return x;
}
