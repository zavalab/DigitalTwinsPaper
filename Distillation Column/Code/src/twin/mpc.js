// Layer 5 — Decision-making: model predictive control (MPC) with operator set-points.
//
// Each cycle (successive linearisation, as in industrial nonlinear MPC):
//   1. start from the MHE estimate, propagated forward to when the move will actually reach the valves
//      (delay compensation — can be switched off to show what latency does)
//   2. simulate the reduced model with the inputs frozen (base trajectory) and with each future move
//      perturbed (finite-difference step responses) -> linear prediction  c = c0 + G Δu
//   3. solve a box-constrained QP over the move plan:
//        min Σ_t Σ_j w_j (c_j(t) + d_j − sp_j)²  +  Σ_k r_j (u_k − u_{k−1})²  +  λ_econ · price · Q
//        s.t. u_min ≤ u_k ≤ u_max,   |u_k − u_{k−1}| ≤ Δu_max  (rate limits as a penalty, then clipped)
//      with projected gradient iterations; "converged" means the projected-gradient norm fell below tol
//      within the iteration budget. Otherwise the solver reports non-convergence (as real solvers do).
//   d_j is the output bias (measured analyser − model) and w̄ a state disturbance added every sample (the drift the
//   estimator keeps correcting); together they make the model's free response flat when the plant is steady,
//   which is what gives offset-free control.
//
// Controlled variables (CVs): c1 = distillate strength [% ABV];  c2 = log10(bottoms strength [% ABV])
// Manipulated variables (MVs): reflux ratio R [-], reboiler duty Q [kW]
import { abv } from '../model/thermo.js';

export const CV = [
  { id: 'abvD', name: 'Distillate strength', unit: '% ABV', of: (m, x) => abv(x[0]) },
  { id: 'logB', name: 'Bottoms loss', unit: 'log10 % ABV', of: (m, x) => Math.log10(Math.max(abv(x[m.N + 1]), 1e-4)) },
];
export const MV = [
  { id: 'R', name: 'Reflux ratio', unit: '' },
  { id: 'Q', name: 'Reboiler duty', unit: 'kW' },
];

export class MPC {
  constructor(model, opts = {}) {
    this.m = model;
    this.Ts = opts.Ts ?? 120;                 // s, controller sample time
    this.p = opts.p ?? 40;                    // prediction horizon (samples)
    this.blocks = opts.blocks ?? [1, 1, 2, 4, 8];   // move blocking: samples each move is held
    this.w = opts.w ?? [1.0, 6.0];            // CV weights (per % ABV, per decade)
    this.r = opts.r ?? [0.2, 0.3];        // move suppression (per unit R, per kW); light, so set-point steps settle in ~1 h
    this.umin = opts.umin ?? [0.5, 8.5];   // min duty 8.5 kW: below ~8 kW the lower trays weep (hydraulic limit)
    this.umax = opts.umax ?? [20, 25];
    this.dumax = opts.dumax ?? [0.6, 1.0];    // max change per move
    this.maxIt = opts.maxIt ?? 3000;     // iteration budget (lower it to provoke non-convergence)
    this.tol = opts.tol ?? 1e-6;         // relative projected-gradient tolerance
    this.econ = 0;                            // weight on energy cost (price × Q)
    this.last = null;
  }

  // x0: state at the expected actuation time; u0: inputs currently applied ({R, Q in W});
  // p: { F, zF, eta, E }; sp: [abvD, abvB]; bias: [d1, d2]; price: $/kWh
  solve(x0, u0, p, sp, bias = [0, 0], price = 0, wd = null) {
    const t0 = performance.now();
    const m = this.m, nb = this.blocks.length, nz = 2 * nb, Ts = this.Ts, P = this.p;
    const spc = [sp[0], Math.log10(Math.max(sp[1], 1e-4))];
    const uPrev = [u0.R, u0.Q / 1000];
    // inputs per prediction sample from a move plan z (absolute values per block)
    const blockOf = []; { let k = 0; this.blocks.forEach((b, j) => { for (let s = 0; s < b; s++) blockOf[k++] = j; }); }
    const traj = (z) => {
      const out = [[], []]; let x = x0;
      for (let t = 0; t < P; t++) {
        const j = blockOf[Math.min(t, blockOf.length - 1)];
        x = m.simulate(x, { R: z[2 * j], Q: z[2 * j + 1] * 1000 }, p, Ts, 4);
        if (wd) for (let i = 0; i < x.length; i++) x[i] = Math.min(1, Math.max(0, x[i] + wd[i]));
        out[0].push(CV[0].of(m, x) + bias[0]); out[1].push(CV[1].of(m, x) + bias[1]);
      }
      return out;
    };
    const zBase = new Float64Array(nz); for (let j = 0; j < nb; j++) { zBase[2 * j] = uPrev[0]; zBase[2 * j + 1] = uPrev[1]; }
    const c0 = traj(zBase);
    // step responses G[c][t][z]
    const G = [[], []];
    const hstep = [0.2, 0.5];
    for (let c = 0; c < nz; c++) {
      const zp = Float64Array.from(zBase); zp[c] += hstep[c % 2];
      const cp = traj(zp);
      for (let k = 0; k < 2; k++) for (let t = 0; t < P; t++) { (G[k][t] ||= new Float64Array(nz))[c] = (cp[k][t] - c0[k][t]) / hstep[c % 2]; }
    }
    // quadratic objective in Δz = z - zBase:  ½ Δzᵀ H Δz + gᵀ Δz
    const H = Array.from({ length: nz }, () => new Float64Array(nz)), g = new Float64Array(nz);
    for (let k = 0; k < 2; k++) for (let t = 0; t < P; t++) {
      const e = c0[k][t] - spc[k], row = G[k][t], wk = this.w[k] / P;
      for (let a = 0; a < nz; a++) { g[a] += 2 * wk * row[a] * e; for (let b = 0; b < nz; b++) H[a][b] += 2 * wk * row[a] * row[b]; }
    }
    // move suppression and soft rate limits on successive moves: (z_j - z_{j-1}) with z_{-1} = uPrev
    for (let j = 0; j < nb; j++) for (let i = 0; i < 2; i++) {
      const a = 2 * j + i, b = j > 0 ? 2 * (j - 1) + i : -1, rw = 2 * this.r[i];
      H[a][a] += rw; if (b >= 0) { H[b][b] += rw; H[a][b] -= rw; H[b][a] -= rw; }
    }
    if (this.econ > 0) for (let j = 0; j < nb; j++) g[2 * j + 1] += this.econ * price * this.blocks[j] / nb;
    // projected gradient on the box, with rate limits handled by projection onto the moving box
    const lo = new Float64Array(nz), hi = new Float64Array(nz);
    for (let j = 0; j < nb; j++) for (let i = 0; i < 2; i++) { lo[2 * j + i] = this.umin[i] - zBase[2 * j + i]; hi[2 * j + i] = this.umax[i] - zBase[2 * j + i]; }
    let L = 0; for (let a = 0; a < nz; a++) { let s = 0; for (let b = 0; b < nz; b++) s += Math.abs(H[a][b]); L = Math.max(L, s); }
    const step = 1 / Math.max(L, 1e-9);
    let dz = new Float64Array(nz), yv = Float64Array.from(dz), tk = 1, it = 0, pgn = Infinity;
    const gScale = 1 + Math.sqrt(g.reduce((s, v) => s + v * v, 0));
    const grad = (v) => { const gr = Float64Array.from(g); for (let a = 0; a < nz; a++) for (let b = 0; b < nz; b++) gr[a] += H[a][b] * v[b]; return gr; };
    const project = (v) => {   // box, then rate limits move by move
      for (let a = 0; a < nz; a++) v[a] = Math.min(hi[a], Math.max(lo[a], v[a]));
      for (let j = 0; j < nb; j++) for (let i = 0; i < 2; i++) {
        const a = 2 * j + i, prev = j > 0 ? zBase[2 * (j - 1) + i] + v[2 * (j - 1) + i] : uPrev[i];
        const val = zBase[a] + v[a], c = Math.min(prev + this.dumax[i], Math.max(prev - this.dumax[i], val));
        v[a] = c - zBase[a];
      }
      return v;
    };
    for (; it < this.maxIt; it++) {   // FISTA
      const gr = grad(yv);
      const xn = project(yv.map((v, a) => v - step * gr[a]));
      const tn = (1 + Math.sqrt(1 + 4 * tk * tk)) / 2;
      yv = xn.map((v, a) => v + ((tk - 1) / tn) * (v - dz[a]));
      pgn = Math.sqrt(xn.reduce((s, v, a) => s + (v - dz[a]) ** 2, 0)) / step;
      dz = xn; tk = tn;
      if (it % 25 === 24) { tk = 1; yv = Float64Array.from(dz); }   // restart keeps FISTA monotone on ill-conditioned QPs
      if (pgn < this.tol * gScale) break;
    }
    const z = zBase.map((v, a) => v + dz[a]);
    const finite = Number.isFinite(pgn) && z.every(Number.isFinite);
    const converged = finite && pgn < this.tol * gScale * 10;
    const status = !finite ? 'fail' : converged ? 'ok' : 'nc';
    const why = !finite ? 'non-finite iterate (numerical failure)' : converged ? 'projected-gradient tolerance met' : `iteration limit (${this.maxIt}) reached, ‖PG‖ ${(pgn / (this.tol * gScale)).toExponential(1)} × tol`;
    const pred = [c0[0].map((v, t) => v + G[0][t].reduce((s, gv, a) => s + gv * dz[a], 0)), c0[1].map((v, t) => v + G[1][t].reduce((s, gv, a) => s + gv * dz[a], 0))];
    const plan = this.blocks.map((b, j) => ({ hold: b, R: z[2 * j], Q: z[2 * j + 1] * 1000 }));
    this.last = { ok: converged, status, why, iters: Math.min(it + 1, this.maxIt), pgn, pgRatio: pgn / (this.tol * gScale), plan, pred, spc, u: { R: z[0], Q: z[1] * 1000 }, ms: performance.now() - t0 };
    return this.last;
  }
}
