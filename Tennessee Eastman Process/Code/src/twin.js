// Digital-twin layer: online estimation of hidden equipment health and a
// soft sensor for product G with mechanistic, data-driven and hybrid models.
import { K, KSCMH, GEO } from './sim.js';

const NF = 8; // feature count (incl. bias)
const FEAT_NAMES = ['bias', 'D feed', 'E feed', 'A&C feed', 'Reactor T', 'Reactor P', 'Separator T', 'Reactor level'];

// ---------- recursive least squares with forgetting ----------
class RLS {
  constructor(n, lam = 0.99) { this.n = n; this.lam = lam; this.reset(); }
  reset() { this.th = new Array(this.n).fill(0); this.P = Array.from({ length: this.n }, (_, i) => Array.from({ length: this.n }, (_, j) => (i === j ? 50 : 0))); this.N = 0; }
  predict(x) { let s = 0; for (let i = 0; i < this.n; i++) s += this.th[i] * x[i]; return s; }
  update(x, y) {
    const n = this.n, P = this.P, Px = new Array(n).fill(0);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) Px[i] += P[i][j] * x[j];
    let den = this.lam; for (let i = 0; i < n; i++) den += x[i] * Px[i];
    const k = Px.map((v) => v / den), e = y - this.predict(x);
    for (let i = 0; i < n; i++) this.th[i] += k[i] * e;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) P[i][j] = (P[i][j] - k[i] * Px[j]) / this.lam;
    // covariance wind-up guard
    for (let i = 0; i < n; i++) if (P[i][i] > 1e4) for (let j = 0; j < n; j++) { P[i][j] *= 1e4 / P[i][i]; }
    this.N++;
  }
}

// ---------- tiny MLP (tanh hidden layer) trained with Adam on a replay buffer ----------
class MLP {
  constructor(nin, nh = 8, lr = 0.01) { this.nin = nin; this.nh = nh; this.lr = lr; this.reset(); }
  reset() {
    let s = 7; const r = () => { s = (s * 16807) % 2147483647; return (s / 2147483647 - 0.5) * 0.6; };
    this.W1 = Array.from({ length: this.nh }, () => Array.from({ length: this.nin }, r)); this.b1 = new Array(this.nh).fill(0);
    this.W2 = Array.from({ length: this.nh }, r); this.b2 = 0;
    this.m = null; this.v = null; this.t = 0; this.buf = []; this.N = 0; this.loss = NaN;
  }
  fwd(x) { const h = this.W1.map((w, i) => Math.tanh(w.reduce((s, wj, j) => s + wj * x[j], this.b1[i]))); return { h, y: h.reduce((s, hi, i) => s + hi * this.W2[i], this.b2) }; }
  predict(x) { return this.fwd(x).y; }
  params() { return [...this.W1.flat(), ...this.b1, ...this.W2, this.b2]; }
  setParams(p) { let k = 0; for (const w of this.W1) for (let j = 0; j < this.nin; j++) w[j] = p[k++]; for (let i = 0; i < this.nh; i++) this.b1[i] = p[k++]; for (let i = 0; i < this.nh; i++) this.W2[i] = p[k++]; this.b2 = p[k++]; }
  update(x, y, epochs = 25) {
    this.buf.push([x, y]); if (this.buf.length > 240) this.buf.shift(); this.N++;
    let p = this.params(); if (!this.m) { this.m = p.map(() => 0); this.v = p.map(() => 0); }
    let L = 0;
    for (let ep = 0; ep < epochs; ep++) {
      const g = p.map(() => 0); L = 0;
      const B = this.buf.length < 32 ? this.buf : Array.from({ length: 32 }, () => this.buf[(Math.random() * this.buf.length) | 0]);
      for (const [xx, yy] of B) {
        const { h, y: yh } = this.fwd(xx); const e = yh - yy; L += e * e;
        let k = 0;
        for (let i = 0; i < this.nh; i++) { const dh = e * this.W2[i] * (1 - h[i] * h[i]); for (let j = 0; j < this.nin; j++) g[k++] += dh * xx[j]; }
        for (let i = 0; i < this.nh; i++) g[k++] += e * this.W2[i] * (1 - h[i] * h[i]);
        for (let i = 0; i < this.nh; i++) g[k++] += e * h[i];
        g[k++] += e;
      }
      this.t++;
      for (let i = 0; i < p.length; i++) {
        const gi = g[i] / B.length + 1e-4 * p[i];
        this.m[i] = 0.9 * this.m[i] + 0.1 * gi; this.v[i] = 0.999 * this.v[i] + 0.001 * gi * gi;
        const mh = this.m[i] / (1 - 0.9 ** this.t), vh = this.v[i] / (1 - 0.999 ** this.t);
        p[i] -= this.lr * mh / (Math.sqrt(vh) + 1e-8);
      }
      this.setParams(p);
    }
    this.loss = L / Math.max(1, this.buf.length < 32 ? this.buf.length : 32);
  }
}

export class Twin {
  constructor(plant) {
    this.opts = { model: 'rls', lam: 0.99, train: true, inferential: 'off', TcwAssumed: 35 };
    this.calibrate(plant);
    this.reset();
  }
  // nominal constants taken from the base-case steady state (what a twin is commissioned with)
  calibrate(p) {
    const c = p.c, m = p.meas;
    this.base = { FD: m[1] / 32, FE: m[2] / 46, FAC: m[3], TR: m[8], PR: m[6], TS: m[10], LR: m[7], G: c.prodAn[3] };
    this.etaE = c.r[1] / c.F3;                       // fraction of E feed converted to H
    this.gScale = c.prodAn[3] / (100 * this.base.FD / (this.base.FD + this.etaE * this.base.FE));
    // partial-pressure correction: reactor vapour vs purge analyzer (flash enrichment), for the kinetics estimator
    this.corr = [0, 2, 3].map((i) => c.pp[i] / (c.yS[i] * c.PR));
    this.alphaRef = 1; this.alphaRef = this.alphaRaw(p) || 1;
  }
  reset() {
    this.rls = new RLS(NF, this.opts.lam); this.rlsR = new RLS(NF, this.opts.lam);
    this.mlp = new MLP(NF - 1); this.mlpR = new MLP(NF - 1);
    this.lag = { m1: this.base.G, m2: this.base.G, f: null };
    this.buf = []; this.hist = []; this.lastAn = null; this.acc = 0; this.histT = -1;
    this.alpha = 1; this.ua = 1; this.est = { mech: this.base.G, dd: this.base.G, hyb: this.base.G, smech: 1, sdd: 1, shyb: 1 };
    this.alVar = 0; this.uaVar = 0; this.sAlpha = 0; this.sUa = 0; this.uaSens = NaN;
    this.res2 = { mech: 1, dd: 1, hyb: 1 };   // running mean-square residual against the analyzer (prior: 1 mol %²)
    this.samples = [];
  }
  setModel(kind) { this.opts.model = kind; }
  features(p) {
    const m = p.rx || p.meas, b = this.base;
    return [1, (m[1] / 32) / b.FD - 1, (m[2] / 46) / b.FE - 1, m[3] / b.FAC - 1, (m[8] - b.TR) / 2, (m[6] - b.PR) / 50, (m[10] - b.TS) / 3, (m[7] - b.LR) / 10];
  }
  // instantaneous material-balance estimate of G (mol %, D–H basis)
  mechSS(p) {
    const m = p.rx || p.meas, FD = m[1] / 32, FE = m[2] / 46;
    return this.gScale * 100 * FD / Math.max(1e-6, FD + this.etaE * FE);
  }
  alphaRaw(p) {
    // r1 from D balance vs r1 predicted by nominal kinetics from measured T, P, level and purge analysis
    const m = p.rx || p.meas, an = p.anPurge, PR = m[6], TK = m[8] + 273.15;
    const VLR = GEO.VLRmin + m[7] / 100 * (GEO.VLRmax - GEO.VLRmin), vf = (GEO.VR - VLR) / K.Vv0;
    const pA = an[0] / 100 * PR * this.corr[0], pC = an[2] / 100 * PR * this.corr[1], pD = an[3] / 100 * PR * this.corr[2];
    const r1m = K.r1 * vf * Math.exp(-K.E1 * (1 / TK - 1 / K.T0)) * Math.pow(pA / K.pA0, 1.08) * Math.pow(pC / K.pC0, 0.311) * Math.pow(Math.max(pD, 0.01) / K.pD0, 0.874);
    const r1 = m[1] / 32 - m[9] * KSCMH * an[3] / 100;
    return (r1 / r1m) / (this.alphaRef || 1);
  }
  uaRaw(p) {
    const m = p.rx || p.meas, TR = m[8], To = m[20], Ti = this.opts.TcwAssumed;
    const mcp = K.FcwR * 1000 * 4.18e-3 * p.valve[9] / 100;
    const r = (TR - To) / (TR - Ti); if (!(r > 0.001 && r < 0.999) || mcp < 1) return NaN;
    const agit = Math.max(p.valve[11] / 50, 0.05) ** 0.3;
    this.uaSens = 100 / ((TR - Ti) * Math.log(r));   // % change of the estimate per °C of error in the assumed CW inlet
    return mcp * -Math.log(r) / (K.UAR * agit);
  }
  // called from Plant.step
  step(p, dt) {
    this.acc += dt; if (this.acc < 1 / 120) return; const h = this.acc; this.acc = 0;   // every 30 s
    // ---- health estimators (first-order filters) ----
    // each filter also tracks the scatter of its raw input; for white scatter the filtered estimate has variance ≈ var·h/(2τ)
    const ua = this.uaRaw(p); if (Number.isFinite(ua)) { const w = Math.min(1, h / 0.15); this.uaVar += ((ua - this.ua) ** 2 - this.uaVar) * w; this.ua += (ua - this.ua) * w; this.sUa = Math.sqrt(this.uaVar * h / (2 * 0.15)); }
    const al = this.alphaRaw(p); if (Number.isFinite(al) && al > 0) { const w = Math.min(1, h / 0.6), a = Math.min(2, al); this.alVar += ((a - this.alpha) ** 2 - this.alVar) * w; this.alpha += (a - this.alpha) * w; this.sAlpha = Math.sqrt(this.alVar * h / (2 * 0.6)); }
    // ---- mechanistic soft sensor: steady material balance + inventory lags (from measured holdups / flows) ----
    const m = p.rx || p.meas;
    const VLS = GEO.VLSmin + m[11] / 100 * (GEO.VLSmax - GEO.VLSmin), VLC = GEO.VLCmin + m[14] / 100 * (GEO.VLCmax - GEO.VLCmin);
    const t1 = Math.max(0.05, VLS / Math.max(1, m[13])), t2 = Math.max(0.05, VLC / Math.max(1, m[16])), t0 = 0.6;
    const ss = this.mechSS(p);
    this.lag.m0 = this.lag.m0 ?? ss;
    this.lag.m0 += (ss - this.lag.m0) * Math.min(1, h / t0);   // reactor / recycle-loop lag
    this.lag.m1 += (this.lag.m0 - this.lag.m1) * Math.min(1, h / t1);
    this.lag.m2 += (this.lag.m1 - this.lag.m2) * Math.min(1, h / t2);
    const mech = this.lag.m2;
    // ---- data-driven features: generic 0.5 h filter of raw measurements ----
    const x = this.features(p);
    if (!this.lag.f) this.lag.f = x.slice();
    for (let i = 1; i < NF; i++) this.lag.f[i] += (x[i] - this.lag.f[i]) * Math.min(1, h / 0.5);
    const f = this.lag.f;
    this.buf.push({ t: p.t, f: f.slice(), mech, dd: this.est.dd, hyb: this.est.hyb }); while (this.buf.length && this.buf[0].t < p.t - 1) this.buf.shift();
    // ---- train on each new analyzer sample (aligned with its 15-min dead time) ----
    if (this.lastAn !== p.anProd) {
      const first = this.lastAn === null; this.lastAn = p.anProd;
      if (!first) {
        const yA = p.anProd[3], tS = p.t - 0.25;
        let rec = this.buf[0]; for (const r of this.buf) if (r.t <= tS) rec = r;
        if (rec) for (const k of ['mech', 'dd', 'hyb']) this.res2[k] += ((yA - rec[k]) ** 2 - this.res2[k]) * 0.12;   // ≈ last 8 samples
        if (rec && this.opts.train) {
          const yn = (yA - this.base.G) / 5, rn = (yA - rec.mech) / 5;
          this.rls.update(rec.f, yn); this.rlsR.update(rec.f, rn);
          this.mlp.update(rec.f.slice(1), yn); this.mlpR.update(rec.f.slice(1), rn);
        }
        this.samples.push({ t: p.t - 0.25, y: p.anProd[3] }); if (this.samples.length > 400) this.samples.shift();
      }
    }
    const useMLP = this.opts.model === 'mlp';
    const dd = this.base.G + 5 * (useMLP ? this.mlp.predict(f.slice(1)) : this.rls.predict(f));
    const hyb = mech + 5 * (useMLP ? this.mlpR.predict(f.slice(1)) : this.rlsR.predict(f));
    // ±1σ: residual scatter against the analyzer, widened by the parameter uncertainty of the linear learner (φᵀPφ)
    const qf = useMLP ? 0 : Math.min(25, f.reduce((s, fi, i) => s + fi * this.rls.P[i].reduce((t, Pij, j) => t + Pij * f[j], 0), 0));
    const qr = useMLP ? 0 : Math.min(25, f.reduce((s, fi, i) => s + fi * this.rlsR.P[i].reduce((t, Pij, j) => t + Pij * f[j], 0), 0));
    this.est = { mech, dd, hyb, truth: p.c.prodAn[3], an: p.anProd[3], smech: Math.sqrt(this.res2.mech), sdd: Math.sqrt(this.res2.dd * (1 + qf / 50)), shyb: Math.sqrt(this.res2.hyb * (1 + qr / 50)) };
    p.softPV = this.opts.inferential === 'off' ? NaN : this.est[this.opts.inferential];
    if (p.t - this.histT >= 1 / 60) {
      this.histT = p.t;
      this.hist.push({ t: p.t, ...this.est, alpha: this.alpha, alphaT: p.deg.cat, ua: this.ua, uaT: p.deg.foul, sAlpha: this.sAlpha, sUa: this.sUa });
      if (this.hist.length > 3000) this.hist.splice(0, 300);
    }
  }
  rmse(key, hours = 8, ref = 'truth') {
    const t0 = (this.hist.at(-1)?.t ?? 0) - hours; let s = 0, n = 0;
    for (const h of this.hist) if (h.t >= t0) { s += (h[key] - h[ref]) ** 2; n++; }
    return n ? Math.sqrt(s / n) : NaN;
  }
  coeffs() { const r = this.opts.model === 'mlp' ? null : this.rlsR; return r ? FEAT_NAMES.map((n, i) => [n, r.th[i] * 5, this.rls.th[i] * 5]) : null; }
}
export { FEAT_NAMES };
