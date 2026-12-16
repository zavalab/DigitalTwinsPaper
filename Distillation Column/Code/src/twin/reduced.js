// Layer 4/5 internal model: a reduced-order column model used by the estimator (MHE) and the controller (MPC).
//
// It is deliberately simpler than the plant (layer 2, the full MESH model with hydraulics and energy balances):
//   - constant molar overflow (CMO): V and L are constant within a section, set by the inputs
//   - constant tray holdups (taken from the plant at start-up)
//   - Murphree vapour efficiency E (one value for all trays), NRTL equilibrium at the top pressure
//   - boil-up from the reboiler duty: V = η Q / λ   (η lumps heat losses and subcooling)
// The difference between this model and the plant is the plant-model mismatch the MHE must cope with.
//
// States  x = [x_0 (reflux drum), x_1 .. x_N (trays), x_{N+1} (reboiler)]   liquid ethanol mole fraction
// Inputs  u = { R: reflux ratio, Q: reboiler duty [W] }
// Disturbances / parameters  p = { F: feed [mol/s], zF: feed composition, eta, E }
import { bubbleT, ATM, abv } from '../model/thermo.js';

const LAMBDA = 40000;          // J/mol, latent heat of the mixture (ethanol 38.6, water 40.7 kJ/mol)
const DTDP = 0.27e-3;          // K/Pa, bubble-point rise with pressure (≈ 0.27 K per kPa)

// Equilibrium tables at the top pressure: y*(x) and T_bub(x) on a fine grid (fast lookup inside the optimizers)
const NG = 801;
let TAB = null, TABP = 0;
function tables(P) {
  if (TAB && Math.abs(P - TABP) < 50) return TAB;
  const y = new Float64Array(NG), T = new Float64Array(NG);
  let Tg = 373;
  for (let k = 0; k < NG; k++) { const b = bubbleT(k / (NG - 1), P, Tg); y[k] = b.y1; T[k] = b.T; Tg = b.T; }
  TAB = { y, T }; TABP = P; return TAB;
}
const interp = (arr, x) => {
  const s = Math.min(Math.max(x, 0), 1) * (NG - 1), i = Math.min(NG - 2, Math.floor(s)), f = s - i;
  return arr[i] + f * (arr[i + 1] - arr[i]);
};
export const ystar = (x) => interp(TAB.y, x);
export const tbub = (x) => interp(TAB.T, x);

export class ReducedModel {
  // build from the plant's geometry and current holdups ("design data" known to the twin)
  constructor(col) {
    const op = col.cfg.operation, N = col.N;
    this.N = N; this.f = op.feedTray; this.P = op.topPressure;
    tables(this.P);
    const trayM = Array.from(col.M).slice(1, N + 1);
    this.M = new Float64Array(N + 2);
    this.M[0] = Math.max(0.5, col.M[0]);
    for (let i = 1; i <= N; i++) this.M[i] = trayM.reduce((a, b) => a + b, 0) / N;
    this.M[N + 1] = col.M[N + 1];
    // temperature offset per stage from the design pressure profile (ΔP across the trays)
    this.dT = Array.from(col.P).map((p) => DTDP * (p - col.P[0]));
  }
  flows(u, p) {
    const V = Math.max(1e-4, (p.eta * u.Q) / LAMBDA);
    const D = Math.min(V / (u.R + 1), 0.98 * Math.max(p.F, 1e-6));
    const L = V - D, Ls = L + p.F, B = Math.max(0, p.F - D);
    return { V, D, L, Ls, B };
  }
  // vapour compositions with Murphree efficiency, bottom-up
  vapour(x, E, y) {
    const N = this.N;
    y[N + 1] = ystar(x[N + 1]);
    for (let i = N; i >= 1; i--) y[i] = y[i + 1] + E * (ystar(x[i]) - y[i + 1]);
    return y;
  }
  // derivative dx/dt
  deriv(x, u, p, dx, y, fl = this.flows(u, p)) {
    const N = this.N, f = this.f, M = this.M, { V, L, Ls, B } = fl;
    this.vapour(x, p.E, y);
    dx[0] = (V * (y[1] - x[0])) / M[0];
    for (let i = 1; i <= N; i++) {
      const Lin = i <= f ? L : Ls, Lout = i < f ? L : Ls;
      let s = Lin * x[i - 1] + V * y[i + 1] - Lout * x[i] - V * y[i];
      if (i === f) s += p.F * p.zF;
      dx[i] = s / M[i];
    }
    dx[N + 1] = (Ls * x[N] - V * y[N + 1] - B * x[N + 1]) / M[N + 1];
    return dx;
  }
  // integrate from x over `seconds` with inputs held (explicit Euler, 2 s steps); returns a new array
  simulate(x0, u, p, seconds, h = 2) {
    const n = this.N + 2, x = Float64Array.from(x0), dx = new Float64Array(n), y = new Float64Array(n);
    const fl = this.flows(u, p);
    let t = 0;
    while (t < seconds - 1e-9) {
      const dt = Math.min(h, seconds - t);
      this.deriv(x, u, p, dx, y, fl);
      for (let i = 0; i < n; i++) x[i] = Math.min(1, Math.max(0, x[i] + dt * dx[i]));
      t += dt;
    }
    return x;
  }
  // measurement model: what each sensor would read for state x (model side of layer 3)
  temp(x, i) { return tbub(x[i]) + this.dT[i] - 273.15; }
  measure(x, u, p, sensors) {
    const fl = this.flows(u, p), out = {};
    for (const s of sensors) {
      if (s.kind === 'T') out[s.id] = this.temp(x, s.stage);
      else if (s.kind === 'abvD') out[s.id] = abv(x[0]);
      else if (s.kind === 'abvB') out[s.id] = abv(x[this.N + 1]);
      else if (s.kind === 'flowL') out[s.id] = fl.L;
      else if (s.kind === 'flowD') out[s.id] = fl.D;
    }
    return out;
  }
  // steady state for given inputs (long simulation), used to initialise the estimator
  steady(u, p, x0) { return this.simulate(x0, u, p, 4 * 3600, 2); }
}
export { LAMBDA, ATM, DTDP };
