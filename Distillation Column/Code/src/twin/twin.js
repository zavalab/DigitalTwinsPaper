// The digital twin: ties the five layers together and simulates the information flow between them.
//
//   1  3D rendering ............ (src/scene) shows the plant; this module only reports status to it
//   2  Physical model .......... the plant = full MESH column (src/model/column.js), the "real" system
//   3  Data & sensors .......... sensors with sample period, internal delay, noise and faults;
//                                external factors (weather, energy market, upstream feed);
//                                information-flow model: network latency, jitter, packet loss
//   4  Inference ............... moving horizon estimation (mhe.js) on a reduced model (reduced.js)
//   5  Decision-making ......... model predictive control (mpc.js) toward operator set-points
//
// Everything runs in PLANT time, driven by the plant integrator (onStep after every 0.1 s step):
// a control cycle starts every Ts; the MHE result is published τ_MHE later, the MPC result τ_MPC after
// that, and the command reaches the valves after the network latency. If the pipeline is still busy
// when the next cycle is due, that cycle is skipped (an overrun) — long compute times effectively
// lengthen the sample time, which is how latency destabilises feedback.
import { ReducedModel, LAMBDA } from './reduced.js';
import { MHE } from './mhe.js';
import { MPC } from './mpc.js';
import { abv } from '../model/thermo.js';

const gauss = () => { let u = 0, v = 0; while (u === 0) u = Math.random(); while (v === 0) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };

export const FAULTS = ['ok', 'dropout', 'frozen', 'bias', 'drift', 'noisy'];

export class Twin {
  constructor(col) {
    this.col = col;
    this.cfg = {
      mode: 'observe',            // 'off' | 'observe' (sense + estimate + advise) | 'auto' (MPC closed loop)
      Ts: 120,                    // s, control/estimation cycle
      netLatency: 2, jitter: 1, loss: 0,   // s, s, fraction — sensor network to historian
      cmdLatency: 2,              // s, controller to actuators
      tauMHE: 15, tauMPC: 25,     // s of plant time to solve each problem (nominal)
      computeJitter: 0.2,         // ± fraction
      mheFailP: 0, mpcFailP: 0,   // random failure probability per cycle
      mpcFallback: 'hold',        // 'hold' last input | 'shift' to the next move of the previous plan
      delayComp: true,            // MPC predicts the state at the time its move will act
      valveTau: 30,               // s, steam valve first-order lag
      sp: [90.0, 0.05],             // operator set-points: distillate % ABV, bottoms % ABV
      weather: true, market: true, feedDrift: false,
    };
    this.cfg0 = JSON.parse(JSON.stringify(this.cfg));   // defaults, restored when a scenario starts or stops
    this.timeline = [];                                    // scheduled scenario events [{t, fn}] in plant time
    this.reset();
  }
  schedule(t, fn) { this.timeline.push({ t, fn }); this.timeline.sort((a, b) => a.t - b.t); }

  reset() {
    const col = this.col, N = col.N;
    this.timeline = []; this.scenario = null;            // a plant reset cancels any running scenario
    this.model = new ReducedModel(col);
    this.mhe = new MHE(this.model, { horizon: 10 });
    this.mpc = new MPC(this.model, { Ts: this.cfg.Ts });
    this.sensors = this.buildSensors(N);
    this.hist = {};                       // historian: id -> [{ts, v, ta}]
    this.inflight = [];                   // packets on the network
    this.uLog = [];                       // applied inputs on the Ts grid
    this.cycles = [];                     // timeline of control cycles
    this.est = null;                      // published estimate {t, x, theta}
    this.estLog = [];
    this.plan = null; this.planT = 0;
    this.fcLog = [];                      // forecasts made by the MPC, with uncertainty bands and the action taken
    this.busy = null;                     // current pipeline {k, stage, ...}
    this.uCmd = { R: col.cfg.operation.refluxRatio, Q: col.cfg.operation.reboilerDuty };
    this.bias = [0, 0];
    this.wd = null;                       // state disturbance per Ts: mean correction the MHE applies to the model's prediction
    this.forceFail = { mhe: false, mpc: false };
    this.stats = { cycles: 0, overruns: 0, mheFail: 0, mheNC: 0, mpcNC: 0, lostCmd: 0, lostPkts: 0 };
    this.ext = { amb: 21, cw: 13, price: 0.06, zF: col.cfg.operation.feedX, z0: col.cfg.operation.feedX };
    this.nextCycle = Math.ceil((col.t + 1) / this.cfg.Ts) * this.cfg.Ts;
    this.nextExt = col.t;
    this.nextT = col.t;
    // MHE prior: model steady state at the current inputs with nominal parameters (the twin does not know the truth)
    const u = { R: this.uCmd.R, Q: this.uCmd.Q };
    const p = { F: col.feedState().F, zF: col.cfg.operation.feedX, eta: 0.95, E: 0.5 };
    const xs = this.model.steady(u, p, Array.from(col.x).map(() => 0.05));
    this.mhe.init(xs, { eta: p.eta, E: p.E, zF: p.zF });
    this.est = { t: col.t, x: xs, theta: { eta: p.eta, E: p.E, zF: p.zF }, ok: true, open: true };
  }

  buildSensors(N) {
    const s = [];
    const trays = []; for (let i = 1; i <= N; i += 2) trays.push(i);
    for (const i of trays) s.push({ id: `T${i}`, tag: `TI-${100 + i}`, name: `Tray ${i} temperature`, kind: 'T', stage: i, unit: '°C', period: 5, delay: 0, noise: 0.1, sigma: 0.4 });
    s.push({ id: `T${N + 1}`, tag: `TI-${100 + N + 1}`, name: 'Reboiler temperature', kind: 'T', stage: N + 1, unit: '°C', period: 5, delay: 0, noise: 0.1, sigma: 0.4 });
    s.push({ id: 'FL', tag: 'FI-201', name: 'Reflux flow', kind: 'flowL', unit: 'mol/s', period: 5, delay: 0, noise: 0.004, sigma: 0.01 });
    s.push({ id: 'FD', tag: 'FI-202', name: 'Distillate flow', kind: 'flowD', unit: 'mol/s', period: 5, delay: 0, noise: 0.0008, sigma: 0.002 });
    s.push({ id: 'AD', tag: 'AI-301', name: 'Distillate analyser (GC)', kind: 'abvD', unit: '% ABV', period: 300, delay: 240, noise: 0.3, sigma: 0.6 });
    s.push({ id: 'AB', tag: 'AI-302', name: 'Bottoms analyser (GC)', kind: 'abvB', unit: '% ABV', period: 600, delay: 420, noise: 0.003, sigma: 0.02 });
    for (const x of s) Object.assign(x, { fault: 'ok', faultT: 0, frozenV: null, biasV: 0, driftRate: 0, next: 0, last: null, lastT: null, sent: 0, lost: 0 });
    return s;
  }
  truth(s) {
    const c = this.col, N = c.N;
    if (s.kind === 'T') return c.T[s.stage] - 273.15;
    if (s.kind === 'flowL') return c.L[0];
    if (s.kind === 'flowD') return c.D;
    if (s.kind === 'abvD') return abv(c.x[0]);
    if (s.kind === 'abvB') return abv(c.x[N + 1]);
    return NaN;
  }
  setFault(id, fault, value) {
    const s = this.sensors.find((x) => x.id === id); if (!s) return;
    s.fault = fault; s.faultT = this.col.t; s.frozenV = this.truth(s);
    s.biasV = fault === 'bias' ? (value ?? (s.kind === 'T' ? 2 : s.kind === 'abvD' ? 3 : s.kind === 'abvB' ? 0.05 : 0.02)) : 0;
    s.driftRate = fault === 'drift' ? (value ?? (s.kind === 'T' ? 2 / 3600 : 2 / 3600)) : 0;
  }

  // ---------------------------------------------------------------- called after every plant step
  onStep() {
    const c = this.col, t = c.t, op = c.cfg.operation;
    while (this.timeline.length && this.timeline[0].t <= t + 1e-9) this.timeline.shift().fn();
    // actuator dynamics (steam valve lag) while the twin drives the plant
    if (this.cfg.mode === 'auto') {
      const dt = 0.1, a = Math.min(1, dt / this.cfg.valveTau);
      op.reboilerDuty += a * (this.uCmd.Q - op.reboilerDuty);
    }
    if (this.cfg.mode === 'off' || t < this.nextT) return;
    // external factors (layer 3): weather, market, upstream feed
    if (t >= this.nextExt) this.updateExternal(t);
    // sensor sampling -> packets on the network
    for (const s of this.sensors) {
      if (t < s.next) continue;
      s.next = t + s.period;
      if (s.fault === 'dropout') { s.lost++; continue; }
      let v = this.truth(s);
      if (s.fault === 'frozen') v = s.frozenV;
      v += s.noise * (s.fault === 'noisy' ? 6 : 1) * gauss() + s.biasV + s.driftRate * (t - s.faultT);
      if (s.kind === 'abvB') v = Math.max(0, v);
      s.sent++;
      if (Math.random() < this.cfg.loss) { s.lost++; this.stats.lostPkts++; continue; }
      const ta = t + s.delay + this.cfg.netLatency + this.cfg.jitter * Math.random();
      this.inflight.push({ id: s.id, ts: t, v, ta });
    }
    // deliveries to the historian
    if (this.inflight.length) {
      const keep = [];
      for (const pk of this.inflight) {
        if (pk.ta <= t) { (this.hist[pk.id] ||= []).push(pk); const s = this.sensors.find((x) => x.id === pk.id); s.last = pk.v; s.lastT = pk.ts; s.lastArr = pk.ta; }
        else keep.push(pk);
      }
      this.inflight = keep;
      for (const id in this.hist) { const h = this.hist[id]; while (h.length && h[0].ts < t - 4 * 3600) h.shift(); }
    }
    // applied-input log on the control grid
    if (!this.uLog.length || t - this.uLog[this.uLog.length - 1].t >= this.cfg.Ts - 1e-6) this.uLog.push({ t, R: op.refluxRatio, Q: op.reboilerDuty });
    if (this.uLog.length > 400) this.uLog.shift();
    // pipeline stages
    if (this.busy) this.advancePipeline(t);
    if (t >= this.nextCycle) {
      if (this.busy) { this.stats.overruns++; this.cycles.push({ k: Math.round(this.nextCycle / this.cfg.Ts), t0: this.nextCycle, skipped: true }); }
      else this.startCycle(t);
      this.nextCycle += this.cfg.Ts;
    }
    if (this.cycles.length > 60) this.cycles.splice(0, this.cycles.length - 60);
    this.nextT = t + 1;   // event resolution 1 s of plant time
  }

  updateExternal(t) {
    const op = this.col.cfg.operation, e = this.ext, hour = (t / 3600) % 24;
    this.nextExt = t + 60;
    if (this.cfg.weather) {
      e.amb = 21 + 5 * Math.sin(2 * Math.PI * (hour - 9) / 24) + 0.3 * gauss();
      e.cw = 13 + 0.35 * (e.amb - 21);
      op.ambientT = e.amb + 273.15; op.coolingWaterT = e.cw + 273.15;
    }
    if (this.cfg.market) e.price = 0.045 + 0.05 * Math.exp(-(((hour - 17) / 2.5) ** 2)) + 0.004 * gauss();
    if (this.cfg.feedDrift) {
      e.zF += (-(e.zF - e.z0) / 7200) * 60 + 0.0035 * Math.sqrt(60 / 3600) * gauss();
      e.zF = Math.min(0.2, Math.max(0.04, e.zF)); op.feedX = e.zF;
    }
  }

  // ---------------------------------------------------------------- control cycle
  jit(tau) { return Math.max(0, tau * (1 + this.cfg.computeJitter * (2 * Math.random() - 1))); }
  startCycle(t) {
    const k = Math.round(t / this.cfg.Ts);
    const cyc = { k, t0: t, status: {} };
    this.stats.cycles++;
    // ---- layer 4: MHE on the data that has arrived by now
    const win = this.window(t);
    const forced = this.forceFail.mhe, rand = !forced && Math.random() < this.cfg.mheFailP;
    let res = null, fail = forced || rand;
    if (!fail) { res = this.mhe.solve(win); if (!res.ok) fail = true; }
    this.forceFail.mhe = false;
    cyc.mheMs = res?.ms ?? 0; cyc.mheIters = res?.iters ?? 0; cyc.mheFit = res?.fit; cyc.nMeas = win.nMeas; cyc.dataAge = win.dataAge;
    cyc.status.mhe = fail ? 'fail' : res.status;          // ok | nc (estimate used, flagged) | fail (fallback)
    cyc.mheWhy = forced ? 'failure injected by operator' : rand ? 'random failure (probability setting)' : res.why;
    if (!fail && res.status === 'nc') this.stats.mheNC = (this.stats.mheNC || 0) + 1;
    cyc.mheEnd = t + this.jit(this.cfg.tauMHE);
    this.busy = { cyc, stage: 'mhe', res, fail, truthX: Array.from(this.col.x), truthTheta: this.truthTheta() };
    this.cycles.push(cyc);
  }
  advancePipeline(t) {
    const b = this.busy, cyc = b.cyc;
    if (b.stage === 'mhe' && t >= cyc.mheEnd) {
      // publish the estimate (or fall back to the open-loop prediction of the last one)
      const F = this.col.feedState().F;
      if (!b.fail) this.updateDrift(b.res.x, cyc.t0, F);
      if (!b.fail) this.est = { t: cyc.t0, x: b.res.x, theta: b.res.theta, ok: true, open: false, ens: b.res.ens, tunc: b.res.tunc };
      else if (this.est) {
        const u = this.uAt(cyc.t0);
        const x = this.model.simulate(this.est.x, u, { F, ...this.est.theta }, Math.max(0, cyc.t0 - this.est.t));
        this.est = { t: cyc.t0, x, theta: this.est.theta, ok: false, open: true,
          ens: (this.est.ens || []).map((s) => ({ theta: s.theta, x: this.model.simulate(s.x, u, { F, ...s.theta }, Math.max(0, cyc.t0 - this.est.t)) })) };
        // no new data: spread of the propagated draws, zero data support
        this.est.tunc = x.length && this.est.ens.length > 1 ? Array.from(x, (_, i) => { const v = this.est.ens.map((s) => this.model.temp(s.x, i)), m = v.reduce((a, b) => a + b, 0) / v.length, sd = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1)); return { T: this.model.temp(x, i), sd, prior: sd, support: 0 }; }) : null;
        this.stats.mheFail++;
      }
      this.estLog.push({ t: cyc.t0, x: Array.from(this.est.x), theta: { ...this.est.theta }, truthX: b.truthX, truthTheta: b.truthTheta, ok: this.est.ok });
      if (this.estLog.length > 400) this.estLog.shift();
      this.updateBias();
      // ---- layer 5: MPC, started when the estimate is available
      const tAct = cyc.mheEnd + this.cfg.tauMPC + this.cfg.cmdLatency;
      const uNow = { R: this.col.cfg.operation.refluxRatio, Q: this.col.cfg.operation.reboilerDuty };
      const p = { F, ...this.est.theta };
      const x0 = this.cfg.delayComp ? this.addDrift(this.model.simulate(this.est.x, uNow, p, Math.max(0, tAct - cyc.t0)), (tAct - cyc.t0) / this.cfg.Ts) : this.est.x;
      const mForced = this.forceFail.mpc, mRand = !mForced && Math.random() < this.cfg.mpcFailP;
      let mres = null, nc = mForced || mRand;
      this.forceFail.mpc = false;
      if (!nc) { mres = this.mpc.solve(x0, this.cfg.mode === 'auto' ? this.uCmd : uNow, p, this.cfg.sp, this.bias, this.ext.price, this.wd); if (!mres.ok) nc = true; }
      else mres = { ok: false, status: 'nc', iters: 0, ms: 0, why: mForced ? 'failure injected by operator' : 'random failure (probability setting)' };
      cyc.mpcMs = mres?.ms ?? 0; cyc.mpcIters = mres?.iters ?? 0; cyc.mpcPg = mres?.pgRatio;
      cyc.status.mpc = nc ? 'nc' : 'ok';
      cyc.mpcFail = mres.status === 'fail' || mForced || mRand;   // failed (numerical or injected) vs merely not converged
      cyc.mpcWhy = mres.why;
      cyc.fc = mres.plan ? this.forecast(cyc, mres, uNow, F, tAct) : null;
      cyc.mpcEnd = cyc.mheEnd + this.jit(this.cfg.tauMPC);
      b.stage = 'mpc'; b.mres = mres; b.nc = nc;
    }
    if (b.stage === 'mpc' && t >= cyc.mpcEnd) {
      let cmd = null;
      if (!b.nc) { cmd = b.mres.u; this.plan = b.mres; this.planT = cyc.mpcEnd; }
      else {
        this.stats.mpcNC++;
        if (this.cfg.mpcFallback === 'shift' && this.plan) {
          const el = cyc.mpcEnd - this.planT; let acc = 0, mv = this.plan.plan[this.plan.plan.length - 1];
          for (const pl of this.plan.plan) { acc += pl.hold * this.cfg.Ts; if (el < acc) { mv = pl; break; } }
          cmd = { R: mv.R, Q: mv.Q }; cyc.status.fallback = 'shift';
        } else cyc.status.fallback = 'hold';
      }
      if (cmd && this.cfg.mode === 'auto') {
        if (Math.random() < this.cfg.loss) { this.stats.lostCmd++; cyc.status.cmd = 'lost'; if (cyc.fc) cyc.fc.result = 'command lost, valves held'; }
        else { b.cmd = cmd; cyc.act = cyc.mpcEnd + this.cfg.cmdLatency; cyc.status.cmd = 'sent'; b.stage = 'net'; return; }
      } else cyc.status.cmd = this.cfg.mode === 'auto' ? 'held' : 'advisory';
      if (cyc.fc && !cyc.fc.result) cyc.fc.result = b.nc ? `not converged, fallback: ${cyc.status.fallback}` : this.cfg.mode === 'auto' ? 'held' : 'advice only, valves unchanged';
      if (cyc.fc && b.nc && cmd) cyc.fc.result += ' move sent';
      this.advice = cmd || this.advice;
      this.busy = null;
    }
    if (b.stage === 'net' && t >= cyc.act) {
      this.uCmd = { R: b.cmd.R, Q: b.cmd.Q };
      this.col.cfg.operation.refluxRatio = b.cmd.R;      // reflux splitter acts at once; steam valve lags (onStep)
      cyc.status.cmd = 'applied'; if (cyc.fc) cyc.fc.result = 'applied';
      this.busy = null;
    }
  }
  // Forecast under the plan: every posterior sample (state, parameters) and a draw of the analyser bias is simulated
  // through the reduced model from the estimate to actuation and over the MPC horizon; bands are 5-95 % quantiles.
  forecast(cyc, mres, uNow, F, tAct) {
    const N = this.model.N, P = this.mpc.p, Ts = this.mpc.Ts, ens = this.est.ens?.length ? this.est.ens : [{ x: this.est.x, theta: this.est.theta }];
    const us = []; for (const m of mres.plan) for (let k = 0; k < m.hold; k++) us.push({ R: m.R, Q: m.Q }); while (us.length < P) us.push(us[us.length - 1]);
    const sdB = [0.3 * 0.42, 0.011];   // analyser noise after the 0.3 bias filter: [% ABV, decades]
    const run = (x0, th, d) => { let x = this.addDrift(this.model.simulate(x0, uNow, { F, ...th }, Math.max(0, tAct - cyc.t0)), (tAct - cyc.t0) / Ts); const D = [], B = [];
      for (let k = 0; k < P; k++) { x = this.addDrift(this.model.simulate(x, us[k], { F, ...th }, Ts, 4), 1); D.push(abv(x[0]) + d[0]); B.push(10 ** (Math.log10(Math.max(abv(x[N + 1]), 1e-4)) + d[1])); } return { D, B }; };
    const all = ens.map((s) => run(s.x, s.theta, [this.bias[0] + sdB[0] * gauss(), this.bias[1] + sdB[1] * gauss()]));
    const mid = run(this.est.x, this.est.theta, this.bias), t = us.map((_, k) => tAct + (k + 1) * Ts);
    const q = (key) => { const lo = [], hi = [], q25 = [], q75 = []; for (let k = 0; k < P; k++) { const v = all.map((r) => r[key][k]).sort((a, b) => a - b), at = (p) => v[Math.min(v.length - 1, Math.max(0, Math.round(p * (v.length - 1))))]; lo.push(at(0.05)); hi.push(at(0.95)); q25.push(at(0.25)); q75.push(at(0.75)); } return { lo, hi, q25, q75, mid: mid[key], smp: all.slice(0, 6).map((r) => r[key]) }; };
    const sd = (k) => { const v = ens.map((s) => s.theta[k]), m = v.reduce((a, b) => a + b, 0) / v.length; return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, v.length - 1)); };
    const fc = { t0: cyc.t0, tAct, t, D: q('D'), B: q('B'), us, plan: mres.plan, sp: [...this.cfg.sp], u0: { R: uNow.R, Q: this.cfg.mode === 'auto' ? this.uCmd.Q : uNow.Q }, theta: { ...this.est.theta },
      sd: { eta: sd('eta'), E: sd('E'), zF: sd('zF') }, conv: mres.status, result: null };
    this.fcLog.push(fc); if (this.fcLog.length > 240) this.fcLog.shift();
    return fc;
  }
  // hindsight: compare past forecasts with the analyser samples taken later (band widened by analyser noise)
  skill(key) {
    const id = key === 'D' ? 'AD' : 'AB', noise = (this.sensors.find((s) => s.id === id)?.noise ?? 0) * 1.645, h = this.hist[id] || [];
    return [600, 1800, 3600].map((lead) => {
      let n = 0, se = 0, inn = 0, w = 0;
      for (const fc of this.fcLog) {
        const k = Math.round(lead / this.mpc.Ts) - 1, tt = fc.t[k]; if (tt == null || tt > this.col.t) continue;
        const m = h.find((p) => Math.abs(p.ts - tt) <= 150); if (!m) continue;
        const c = fc[key], a = c.lo[k], b = c.hi[k], half = Math.hypot((b - a) / 2, noise), mid = (a + b) / 2;
        n++; se += (m.v - c.mid[k]) ** 2; if (Math.abs(m.v - mid) <= half) inn++; w += (b - a) / 2;
      }
      return { lead, n, rmse: n ? Math.sqrt(se / n) : null, cover: n ? inn / n : null, half: n ? w / n : null };
    });
  }
  // Temperature reliability by stage, from quantities a real twin has (no plant truth):
  //   sd    MHE posterior standard deviation (ignores structural model error)
  //   mis   mean measured − inferred over the last 30 min at stages with a live sensor, interpolated in between
  //   total √(sd² + mis²)
  tempReliability() {
    const q = this.est?.tunc; if (!q) return null;
    const n = q.length, t = this.col.t, log = this.estLog.filter((e) => e.t > t - 1800), live = new Array(n).fill(null), meas = new Array(n).fill(null);
    for (const s of this.sensors) {
      const h = this.hist[s.id]; if (s.kind !== 'T' || s.use === false || !h?.length || t - h[h.length - 1].ta > 60) continue;
      let k = h.length - 1, sum = 0, c = 0; meas[s.stage] = h[k].v;
      for (let j = log.length - 1; j >= 0; j--) { while (k > 0 && h[k].ts > log[j].t) k--; if (Math.abs(h[k].ts - log[j].t) > 15) continue; sum += h[k].v - this.model.temp(log[j].x, s.stage); c++; }
      if (c >= 3) live[s.stage] = sum / c;
    }
    const ix = live.map((v, i) => (v == null ? -1 : i)).filter((i) => i >= 0);
    return q.map((e, i) => {
      let mis = null;
      if (ix.length) { const a = [...ix].reverse().find((k) => k <= i) ?? ix[0], b = ix.find((k) => k >= i) ?? ix[ix.length - 1]; mis = a === b ? live[a] : live[a] + (live[b] - live[a]) * (i - a) / (b - a); }
      return { ...e, i, meas: meas[i], sensed: live[i] != null, mis, total: Math.hypot(e.sd, mis ?? 0) };
    });
  }
  uAt(t) { let u = this.uLog[0] || { R: 4, Q: 1e4 }; for (const e of this.uLog) { if (e.t <= t + 1e-6) u = e; else break; } return { R: u.R, Q: u.Q }; }
  // measurement window for the MHE: Ts grid over H samples ending now; data must have ARRIVED by now
  window(t) {
    const H = this.mhe.H, Ts = this.cfg.Ts, times = [], u = [], meas = [];
    for (let j = H; j >= 0; j--) times.push(t - j * Ts);
    let nMeas = 0, ageMax = 0;
    for (const tj of times) {
      const mj = {};
      for (const s of this.sensors) {
        if (s.use === false) continue;            // hidden from the estimator by the user
        const h = this.hist[s.id]; if (!h) continue;
        const tolr = Math.max(s.period / 2 + 1, s.kind.startsWith('abv') ? Ts / 2 : 3);
        let best = null;
        for (let i = h.length - 1; i >= 0; i--) { const pk = h[i]; if (pk.ta > t) continue; if (Math.abs(pk.ts - tj) <= tolr) { if (!best || Math.abs(pk.ts - tj) < Math.abs(best.ts - tj)) best = pk; } if (pk.ts < tj - tolr) break; }
        if (best) { mj[s.id] = best.v; nMeas++; ageMax = Math.max(ageMax, t - best.ts); }
      }
      meas.push(mj);
    }
    for (let j = 0; j < times.length - 1; j++) u.push(this.uAt(times[j]));
    return { times, u, meas, sensors: this.sensors.filter((s) => s.use !== false), F: this.col.feedState().F, nMeas, dataAge: ageMax };
  }
  // state disturbance for offset-free MPC: the MHE (single shooting, no process noise) fits a steady plant with a model
  // state that is not at the model's equilibrium, then pulls it back every cycle. The mean pull-back per Ts is the
  // disturbance the prediction must include, or the MPC expects a drift toward the set-point that never comes.
  updateDrift(xNew, t, F) {
    const e = this.est; if (!e || e.open || !(t > e.t)) return;
    const dt = t - e.t; if (dt > 3 * this.cfg.Ts) return;
    const xp = this.model.simulate(e.x, this.uAt(e.t), { F, ...e.theta }, dt);
    const n = xNew.length, s = this.cfg.Ts / dt;
    if (!this.wd) this.wd = new Float64Array(n);
    for (let i = 0; i < n; i++) this.wd[i] += 0.1 * ((xNew[i] - xp[i]) * s - this.wd[i]);
  }
  addDrift(x, frac) { if (this.wd && frac > 0) for (let i = 0; i < x.length; i++) x[i] = Math.min(1, Math.max(0, x[i] + frac * this.wd[i])); return x; }
  // output bias for offset-free MPC: latest analyser result minus the estimate at that sample time
  updateBias() {
    const pairs = [['AD', 0, (x) => abv(x[0])], ['AB', 1, (x) => Math.log10(Math.max(abv(x[this.model.N + 1]), 1e-4))]];
    for (const [id, j, f] of pairs) {
      const h = this.hist[id]; if (!h || !h.length) continue;
      const pk = h[h.length - 1];
      let e = null; for (const r of this.estLog) if (Math.abs(r.t - pk.ts) <= this.cfg.Ts) e = r;
      if (!e) continue;
      const meas = j === 0 ? pk.v : Math.log10(Math.max(pk.v, 1e-4));
      const d = meas - f(e.x);
      this.bias[j] += 0.3 * (Math.max(-15, Math.min(15, d)) - this.bias[j]);
    }
  }
  truthTheta() {
    const c = this.col, N = c.N, Es = Array.from(c.E).slice(1, N + 1);
    return { eta: c.Qr > 0 ? c.V[N + 1] * LAMBDA / c.Qr : 0, E: Es.reduce((a, b) => a + b, 0) / N, zF: c.cfg.operation.feedX };
  }
  setMode(mode) {
    const op = this.col.cfg.operation;
    this.cfg.mode = mode;
    if (mode === 'auto') {
      this.uCmd = { R: op.refluxRatio, Q: op.reboilerDuty };
      const cc = this.col.ctlCfg(); cc.tray.mode = 'manual'; cc.top.mode = 'manual';   // MPC replaces the temperature loops
    }
    if (mode !== 'off') { this.nextT = this.col.t; this.nextCycle = Math.ceil((this.col.t + 1) / this.cfg.Ts) * this.cfg.Ts; }
  }
  // values the trend charts record
  recordExtra() {
    const e = this.est, N = this.model.N;
    return { estDc: e ? abv(e.x[0]) + this.bias[0] : null, estBc: e ? Math.max(abv(e.x[N + 1]), 1e-4) * 10 ** this.bias[1] : null, estD: e ? abv(e.x[0]) : null, estB: e ? abv(e.x[N + 1]) : null, spD: this.cfg.mode !== 'off' ? this.cfg.sp[0] : null, spB: this.cfg.mode !== 'off' ? this.cfg.sp[1] : null,
      price: this.ext.price, amb: this.ext.amb, zFtrue: this.col.cfg.operation.feedX, zFest: e ? e.theta.zF : null };
  }
}
