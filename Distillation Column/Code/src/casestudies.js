// Case studies: questions about the column that are answered by running the twin.
// Every case runs new closed-loop simulations (plant + sensors + network + MHE + MPC) on COPIES of a baseline
// plant, so the twin on screen is not disturbed. All numbers are computed here; visualization is in ui/casepage.js.
// To add a question: add an entry to CASES with a run(ctx, progress) function.
import { Column } from './model/column.js';
import { cloneConfig } from './model/config.js';
import { Twin } from './twin/twin.js';
import { abv } from './model/thermo.js';

const MIN = 60;
export const BAND = 0.25;        // % ABV: the distillate is "at the set-point" when the true value is within ±BAND
export const SETTLE_H = 8;       // h under MPC before every experiment (same start as the simulated scenarios)
export const RUN_MIN = 180;      // min simulated after each change
export const PRE_MIN = 5;        // min at the baseline before the change
export const SEED = 2026;        // seed of the random numbers (sensor noise, weather, network jitter, posterior draws)
const tick = () => new Promise((r) => setTimeout(r, 0));
// The twin draws its random numbers from Math.random. Each simulation here runs with a seeded generator (mulberry32)
// swapped in for the duration of the synchronous integration, so a case study gives the same numbers every time.
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function seeded(gen, fn) { const real = Math.random; Math.random = gen; try { return fn(); } finally { Math.random = real; } }
const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN);
const part = (progress, i, n) => (f) => progress((i + f) / n);

// deep copy of a plant + twin pair: keeps prototypes and typed arrays, shares functions
function deepClone(v, seen = new Map()) {
  if (v === null || typeof v !== 'object') return v;
  if (seen.has(v)) return seen.get(v);
  if (ArrayBuffer.isView(v)) { const c = v.slice(); seen.set(v, c); return c; }
  if (Array.isArray(v)) { const c = []; seen.set(v, c); for (let i = 0; i < v.length; i++) c[i] = deepClone(v[i], seen); return c; }
  const c = Object.create(Object.getPrototypeOf(v)); seen.set(v, c);
  for (const k of Object.keys(v)) c[k] = deepClone(v[k], seen);
  return c;
}

// ------------------------------------------------------------------ baseline, computed once and reused
// The baseline is the configuration of the column on screen at its default operating point, with the twin's default
// settings (MPC in control at the default set-points, default sensors and information flow), settled for SETTLE_H hours.
let BASE = null;
export function clearBaseline() { BASE = null; }
// MHE parameter estimates at the baseline, if it has been computed for this configuration (used by the notebook export)
export function baselineTheta(ctx) { if (!(BASE && BASE.key === JSON.stringify([ctx.cfg, ctx.twinCfg]))) throw new Error('baseline not computed'); return { ...BASE.twin.est.theta }; }
export async function ensureBaseline(ctx, progress = () => {}) { await baseline(ctx, progress); }
// rows x cols standard normal numbers from the seeded generator (measurement noise for the notebooks)
export function seededNormals(seed, rows, cols) { const g = rng(seed), n = () => { let u = 0; while (u === 0) u = g(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * g()); }; return Array.from({ length: rows }, () => Array.from({ length: cols }, () => +n().toFixed(6))); }
async function baseline(ctx, progress) {
  const key = JSON.stringify([ctx.cfg, ctx.twinCfg]);
  if (BASE && BASE.key === key) { progress?.(1); return BASE; }
  const col = new Column(cloneConfig(ctx.cfg));
  const twin = new Twin(col); col.twin = twin;
  Object.assign(twin.cfg, JSON.parse(JSON.stringify(ctx.twinCfg))); twin.cfg0 = JSON.parse(JSON.stringify(ctx.twinCfg));
  const total = SETTLE_H * 3600, gen = rng(SEED);
  seeded(gen, () => { col.reset(); twin.setMode('auto'); });
  for (let s = 0; s < total; s += 600) { seeded(gen, () => col.advance(600, 0.1)); if (progress) { progress((s + 600) / total); await tick(); } }
  col.history = []; col.events = [];
  BASE = { key, col, twin };
  return BASE;
}
const branch = (b) => { const c = deepClone({ col: b.col, twin: b.twin }); return c; };

// one experiment: PRE_MIN at the baseline, then `change`, then RUN_MIN more. Records the true plant and the twin every 30 s.
async function experiment(base, { change, setup, minutes = RUN_MIN, onCycle, onSample, seed = 1 }, progress) {
  const gen = rng(SEED + 1000 * seed);
  const { col, twin } = branch(base), N = col.N, op = col.cfg.operation, t0 = col.t, rec = [];
  setup?.({ col, twin });
  const total = (PRE_MIN + minutes) * MIN; let changed = false, nEst = twin.estLog.length ? twin.estLog[twin.estLog.length - 1].t : -1;
  for (let s = 0; s < total; s += 30) {
    if (!changed && s >= PRE_MIN * MIN) { change?.({ col, twin }); changed = true; }
    seeded(gen, () => col.advance(30, 0.1));
    const e = twin.est, last = twin.estLog[twin.estLog.length - 1];
    rec.push({ t: (s + 30 - PRE_MIN * MIN) / MIN, D: abv(col.x[0]), B: abv(col.x[N + 1]), R: op.refluxRatio, Q: col.Qr / 1000, Dflow: col.Dlph ?? col.toLph(col.D, col.x[0], 298.15),
      spD: twin.cfg.sp[0], spB: twin.cfg.sp[1], estD: e ? abv(e.x[0]) + twin.bias[0] : NaN, zF: op.feedX, zFest: e ? e.theta.zF : NaN });
    onSample?.({ col, twin, tMin: (s + 30) / MIN - PRE_MIN });
    if (last && last.t !== nEst) { nEst = last.t; onCycle?.({ col, twin, log: last, tMin: (last.t - t0) / MIN - PRE_MIN }); }
    if (progress && s % 600 === 0) { progress((s + 30) / total); await tick(); }
  }
  progress?.(1);
  return { rec, stats: { ...twin.stats }, col, twin };
}
const win = (rec, a, b) => rec.filter((r) => r.t > a && r.t <= b);
// minutes after the change at which the value enters the band around the target and stays there until the end of the run
export function settleTime(rec, key, target, band) {
  const after = rec.filter((r) => r.t > 0); let lastOut = null;
  for (const r of after) if (Math.abs(r[key] - target) > band) lastOut = r.t;
  if (lastOut === null) return 0;
  if (lastOut >= after[after.length - 1].t - 1e-9) return null;       // still outside at the end
  return lastOut + 0.5;
}

// ------------------------------------------------------------------ Q1  set-point change in the distillate
export const STEPS = [0.5, 1.0, -1.0];           // % ABV
async function q1(ctx, progress) {
  const base = await baseline(ctx, part(progress, 0, STEPS.length + 1)), sp0 = base.twin.cfg.sp[0], rows = [];
  for (let i = 0; i < STEPS.length; i++) {
    const sp = sp0 + STEPS[i];
    const r = await experiment(base, { seed: 11 + i, change: ({ twin }) => { twin.cfg.sp = [sp, twin.cfg.sp[1]]; } }, part(progress, i + 1, STEPS.length + 1));
    const pre = win(r.rec, -PRE_MIN, 0), end = win(r.rec, RUN_MIN - 30, RUN_MIN), D0 = mean(pre.map((x) => x.D));
    let t90 = null; for (const x of r.rec) if (x.t > 0 && (x.D - D0) / (sp - D0) >= 0.9) { t90 = x.t; break; }
    rows.push({ step: STEPS[i], sp, D0, settle: settleTime(r.rec, 'D', sp, BAND), t90, Dend: mean(end.map((x) => x.D)),
      R0: mean(pre.map((x) => x.R)), R1: mean(end.map((x) => x.R)), Q0: mean(pre.map((x) => x.Q)), Q1: mean(end.map((x) => x.Q)),
      B0: mean(pre.map((x) => x.B)), B1: mean(end.map((x) => x.B)), Bmax: Math.max(...r.rec.filter((x) => x.t > 0).map((x) => x.B)),
      overruns: r.stats.overruns - base.twin.stats.overruns, rec: r.rec });
  }
  return { sp0, spB: base.twin.cfg.sp[1], band: BAND, rows, qmin: base.twin.mpc.umin[1], qmax: base.twin.mpc.umax[1] };
}

// ------------------------------------------------------------------ Q2  unmeasured feed disturbance: with the twin in control and with fixed inputs
export const FEED_DROP = 0.03;                    // mole fraction of ethanol
async function q2(ctx, progress) {
  const base = await baseline(ctx, part(progress, 0, 3)), sp = base.twin.cfg.sp.slice();
  const z0 = base.col.cfg.operation.feedX, z1 = Math.max(0.02, z0 - FEED_DROP);
  const change = ({ col }) => { col.cfg.operation.feedX = z1; };
  const runs = [['MPC in control', undefined], ['Inputs held fixed', ({ twin }) => { twin.cfg.mode = 'observe'; }]], rows = [];
  for (let i = 0; i < runs.length; i++) {
    const r = await experiment(base, { seed: 21 + i, change, setup: runs[i][1] }, part(progress, i + 1, 3));
    const pre = win(r.rec, -PRE_MIN, 0), end = win(r.rec, RUN_MIN - 30, RUN_MIN), after = r.rec.filter((x) => x.t > 0);
    rows.push({ name: runs[i][0], D0: mean(pre.map((x) => x.D)), Dend: mean(end.map((x) => x.D)), devMax: Math.max(...after.map((x) => Math.abs(x.D - sp[0]))),
      outMin: 0.5 * after.filter((x) => Math.abs(x.D - sp[0]) > BAND).length, settle: settleTime(r.rec, 'D', sp[0], BAND),
      B0: mean(pre.map((x) => x.B)), Bend: mean(end.map((x) => x.B)), R1: mean(end.map((x) => x.R)), Q1: mean(end.map((x) => x.Q)), R0: mean(pre.map((x) => x.R)), Q0: mean(pre.map((x) => x.Q)),
      zEnd: mean(end.map((x) => x.zFest)), rec: r.rec });
  }
  return { sp, z0, z1, band: BAND, rows };
}

// ------------------------------------------------------------------ Q3  how well the MHE knows what is not measured
async function q3(ctx, progress) {
  const base = await baseline(ctx, part(progress, 0, 2)), N = base.col.N, n = N + 2, sp = base.twin.cfg.sp[0] + 1;
  const se = new Float64Array(n), inside = new Float64Array(n), sdSum = new Float64Array(n); let cycles = 0, withBand = 0;
  const par = { eta: [], E: [], zF: [] }, parIn = { eta: 0, E: 0, zF: 0 }, trace = [];
  let lastProfile = null;
  const r = await experiment(base, { seed: 31, change: ({ twin }) => { twin.cfg.sp = [sp, twin.cfg.sp[1]]; },
    onCycle: ({ twin, log, tMin }) => {
      if (!log.ok) return;
      cycles++;
      const ens = twin.est && twin.est.t === log.t ? twin.est.ens || [] : [];
      const q = (v, p) => { const s = v.slice().sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))]; };
      const lo = [], hi = [];
      for (let i = 0; i < n; i++) {
        se[i] += (log.x[i] - log.truthX[i]) ** 2;
        if (ens.length > 5) { const v = ens.map((s) => s.x[i]); lo[i] = q(v, 0.05); hi[i] = q(v, 0.95); if (log.truthX[i] >= lo[i] && log.truthX[i] <= hi[i]) inside[i]++; sdSum[i] += (hi[i] - lo[i]) / 2; }
      }
      if (ens.length > 5) { withBand++; for (const k of ['eta', 'E', 'zF']) { const v = ens.map((s) => s.theta[k]); if (log.truthTheta[k] >= q(v, 0.05) && log.truthTheta[k] <= q(v, 0.95)) parIn[k]++; } }
      for (const k of ['eta', 'E', 'zF']) par[k].push({ est: log.theta[k], truth: log.truthTheta[k] });
      trace.push({ t: tMin, eta: log.theta.eta, etaT: log.truthTheta.eta, E: log.theta.E, ET: log.truthTheta.E, zF: log.theta.zF, zFT: log.truthTheta.zF });
      lastProfile = { est: Array.from(log.x), truth: Array.from(log.truthX), lo: lo.slice(), hi: hi.slice() };
    } }, part(progress, 1, 2));
  const measured = new Set([0, n - 1]); for (const s of base.twin.sensors) if (s.kind === 'T' && s.use !== false) measured.add(s.stage);
  const stages = Array.from({ length: n }, (_, i) => ({ i, name: i === 0 ? 'Distillate' : i === n - 1 ? 'Reboiler' : `Tray ${i}`, sensor: i === 0 || i === n - 1 ? (i === 0 ? 'analyser' : 'analyser + temperature') : measured.has(i) ? 'temperature' : 'none',
    rmse: 100 * Math.sqrt(se[i] / Math.max(1, cycles)), cover: withBand ? inside[i] / withBand : NaN, half: withBand ? 100 * sdSum[i] / withBand : NaN }));
  const grp = (f) => { const g = stages.filter(f); return { n: g.length, rmse: Math.sqrt(mean(g.map((s) => s.rmse ** 2))), cover: mean(g.map((s) => s.cover)), half: mean(g.map((s) => s.half)) }; };
  const trays = (s) => s.i > 0 && s.i < n - 1;
  const pars = ['eta', 'E', 'zF'].map((k) => ({ k, est: mean(par[k].map((p) => p.est)), truth: mean(par[k].map((p) => p.truth)), rmse: Math.sqrt(mean(par[k].map((p) => (p.est - p.truth) ** 2))), cover: withBand ? parIn[k] / withBand : NaN }));
  return { cycles, withBand, stages, all: grp(() => true), sensed: grp((s) => trays(s) && s.sensor !== 'none'), unsensed: grp((s) => trays(s) && s.sensor === 'none'), pars, trace, profile: lastProfile, sp, rec: r.rec };
}

// ------------------------------------------------------------------ Q4  anomaly detection from the data, with a data set to compare algorithms
// A fixed set of runs: normal operation for training, and test runs (one normal, one per fault with a known onset).
// Each row is what the control system sees once a minute: the latest value delivered by every sensor, and the inputs.
export const FD = { trainMin: 360, testMin: 120, onsetMin: 30, sampleMin: 1, conf: 0.99, consecutive: 3, varExplained: 0.9 };
export const FAULTS = [
  { id: 1, name: 'Tray 7 thermometer reads high', type: 'bias', target: 'sensor TI-107 (tray 7 temperature)', magnitude: 2, units: '°C', what: 'TI-107 (tray 7 thermometer) reads 2 °C high', apply: ({ twin }) => twin.setFault('T7', 'bias', 2) },
  { id: 2, name: 'Tray 5 thermometer drifts', type: 'drift', target: 'sensor TI-105 (tray 5 temperature)', magnitude: 4, units: '°C/h', what: 'TI-105 (tray 5 thermometer) drifts upwards at 4 °C/h', apply: ({ twin }) => twin.setFault('T5', 'drift', 4 / 3600) },
  { id: 3, name: 'Tray 9 thermometer stuck', type: 'stuck', target: 'sensor TI-109 (tray 9 temperature)', magnitude: null, units: 'holds the value at the onset', what: 'TI-109 (tray 9 thermometer) stuck at its last value', apply: ({ twin }) => twin.setFault('T9', 'frozen') },
  { id: 4, name: 'Distillate analyser reads high', type: 'bias', target: 'sensor AI-301 (distillate analyser)', magnitude: 2, units: '% ABV', what: 'AI-301 (distillate analyser) reads 2 % ABV high', apply: ({ twin }) => twin.setFault('AD', 'bias', 2) },
  { id: 5, name: 'Weaker feed', type: 'disturbance', target: 'process: feed ethanol mole fraction (not measured)', magnitude: -0.03, units: 'mole fraction (10 to 7 mol %)', what: 'Feed ethanol drops from 10 to 7 mol % (not measured)', apply: ({ col }) => { col.cfg.operation.feedX = Math.max(0.02, col.cfg.operation.feedX - 0.03); } },
  { id: 6, name: 'Tray efficiency loss', type: 'process fault', target: 'process: Murphree efficiency of trays 5 to 8 (fouled or damaged trays)', magnitude: -40, units: '% of the efficiency', what: 'Trays 5 to 8 lose 40 % of their efficiency (fouled or damaged trays)', apply: ({ col }) => { for (let i = 5; i <= Math.min(8, col.N); i++) col.effMult[i] = 0.6; } },
];
// numpy-style quantile (linear interpolation between order statistics)
export function quantile(v, p) { const s = Array.from(v).sort((a, b) => a - b), h = (s.length - 1) * p, k = Math.floor(h); return s[k] + (h - k) * ((s[Math.min(k + 1, s.length - 1)]) - s[k]); }
// eigen-decomposition of a symmetric matrix (cyclic Jacobi); returns eigenvalues (descending) and eigenvectors as columns
function eigSym(A) {
  const n = A.length, a = A.map((r) => Float64Array.from(r)), V = Array.from({ length: n }, (_, i) => { const r = new Float64Array(n); r[i] = 1; return r; });
  for (let sweep = 0; sweep < 100; sweep++) {
    let off = 0; for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += a[p][q] ** 2;
    if (off < 1e-22) break;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
      if (Math.abs(a[p][q]) < 1e-300) continue;
      const th = (a[q][q] - a[p][p]) / (2 * a[p][q]), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), sn = t * c;
      for (let k = 0; k < n; k++) { const akp = a[k][p], akq = a[k][q]; a[k][p] = c * akp - sn * akq; a[k][q] = sn * akp + c * akq; }
      for (let k = 0; k < n; k++) { const apk = a[p][k], aqk = a[q][k]; a[p][k] = c * apk - sn * aqk; a[q][k] = sn * apk + c * aqk; }
      for (let k = 0; k < n; k++) { const vkp = V[k][p], vkq = V[k][q]; V[k][p] = c * vkp - sn * vkq; V[k][q] = sn * vkp + c * vkq; }
    }
  }
  const idx = Array.from({ length: n }, (_, i) => i).sort((i, j) => a[j][j] - a[i][i]);
  return { val: idx.map((i) => a[i][i]), vec: V.map((r) => idx.map((i) => r[i])) };
}
// PCA monitoring model from training rows X (array of arrays)
export function pcaFit(X, varExplained) {
  const n = X.length, m = X[0].length, mu = new Float64Array(m), sd = new Float64Array(m);
  for (const r of X) for (let j = 0; j < m; j++) mu[j] += r[j] / n;
  for (const r of X) for (let j = 0; j < m; j++) sd[j] += (r[j] - mu[j]) ** 2 / (n - 1);
  for (let j = 0; j < m; j++) sd[j] = Math.sqrt(sd[j]) || 1;
  const Z = X.map((r) => r.map((v, j) => (v - mu[j]) / sd[j])), C = Array.from({ length: m }, () => new Float64Array(m));
  for (const z of Z) for (let a = 0; a < m; a++) for (let b = 0; b < m; b++) C[a][b] += z[a] * z[b] / (n - 1);
  const { val, vec } = eigSym(C), tot = val.reduce((s, v) => s + v, 0);
  let k = 0, acc = 0; while (k < m && acc / tot < varExplained) acc += val[k++];
  return { mu, sd, val, vec, k, explained: acc / tot };
}
export function pcaStats(model, row) {
  const { mu, sd, val, vec, k } = model, m = row.length, z = row.map((v, j) => (v - mu[j]) / sd[j]);
  let t2 = 0; const rec = new Float64Array(m);
  for (let c = 0; c < k; c++) { let t = 0; for (let j = 0; j < m; j++) t += vec[j][c] * z[j]; t2 += t * t / val[c]; for (let j = 0; j < m; j++) rec[j] += vec[j][c] * t; }
  let spe = 0; for (let j = 0; j < m; j++) spe += (z[j] - rec[j]) ** 2;
  return { t2, spe };
}
// alarm at row i when the statistic has been above its limit for `consecutive` rows in a row
const alarms = (over, n) => over.map((_, i) => { for (let j = 0; j < n; j++) if (i - j < 0 || !over[i - j]) return false; return true; });

async function q4(ctx, progress) {
  // test runs get their numbers from a seeded shuffle, so the run number says nothing about the fault
  const order = [null, ...FAULTS], gen = rng(SEED + 7), ids = order.map((_, i) => i + 1);
  for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(gen() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
  const runs = [{ run: 0, split: 'train', minutes: FD.trainMin, fault: null }, ...order.map((fl, i) => ({ run: ids[i], split: 'test', minutes: FD.testMin, fault: fl })).sort((a, b) => a.run - b.run)];
  const totalMin = runs.reduce((s, r) => s + r.minutes, 0); let doneMin = 0;
  const base = await baseline(ctx, (f) => progress(0.15 * f));
  const tags = base.twin.sensors.filter((s) => s.use !== false).map((s) => ({ id: s.id, tag: s.tag, name: s.name, unit: s.unit }));
  const vars = [...tags.map((t) => t.tag), 'R_cmd', 'Q_cmd_kW'], data = [];
  for (const r of runs) {
    const rows = []; let k = 0;
    await experiment(base, { seed: 100 + (r.fault ? r.fault.id : r.split === 'train' ? 50 : 0), minutes: r.minutes - PRE_MIN,
      setup: () => {}, change: undefined,
      onSample: ({ col, twin, tMin }) => {
        const t = tMin + PRE_MIN;                                        // minutes since the start of the run
        if (r.fault && !r.done && t >= FD.onsetMin - 1e-9) { r.fault.apply({ col, twin }); r.done = true; }
        if (++k % 2) return;                                             // one row per minute
        const cyc = twin.cycles.filter((c) => !c.skipped).slice(-1)[0];
        rows.push({ t, x: [...tags.map((g) => twin.sensors.find((s) => s.id === g.id).last), twin.uCmd.R, twin.uCmd.Q / 1000], fit: cyc?.mheFit ?? NaN, active: r.fault && t > FD.onsetMin ? 1 : 0 });
      } }, (f) => progress(0.15 + 0.85 * (doneMin + f * r.minutes) / totalMin));
    doneMin += r.minutes; data.push({ ...r, rows });
  }
  // ---- detectors, trained on the training run
  const train = data[0].rows, model = pcaFit(train.map((r) => r.x), FD.varExplained);
  const st = (rows) => rows.map((r) => ({ ...pcaStats(model, r.x), fit: r.fit }));
  const trS = st(train), lim = { t2: quantile(trS.map((s) => s.t2), FD.conf), spe: quantile(trS.map((s) => s.spe), FD.conf), fit: quantile(trS.map((s) => s.fit), FD.conf) };
  const det = { pca: (s) => s.t2 > lim.t2 || s.spe > lim.spe, mhe: (s) => s.fit > lim.fit };
  const out = [], far = { pca: [0, 0], mhe: [0, 0] };
  for (const d of data.slice(1)) {
    const S = st(d.rows), res = { run: d.run, fault: d.fault ? { id: d.fault.id, name: d.fault.name, type: d.fault.type, what: d.fault.what } : null, t: d.rows.map((r) => r.t), t2: S.map((s) => s.t2), spe: S.map((s) => s.spe), fit: S.map((s) => s.fit) };
    for (const k of ['pca', 'mhe']) {
      const al = alarms(S.map(det[k]), FD.consecutive); let first = null;
      d.rows.forEach((r, i) => { if (!r.active) { far[k][1]++; if (al[i]) far[k][0]++; } else if (al[i] && first === null) first = r.t; });
      res[k] = { detected: first !== null, delay: first === null ? null : first - FD.onsetMin };
    }
    out.push(res);
  }
  const flt = out.filter((o) => o.fault), sum = (k) => ({ rate: flt.filter((o) => o[k].detected).length / flt.length, delay: mean(flt.filter((o) => o[k].detected).map((o) => o[k].delay)), far: far[k][0] / far[k][1], nNormal: far[k][1] });
  return { fd: FD, seed: SEED, vars, tags, model: { k: model.k, explained: model.explained, m: vars.length, nTrain: train.length }, lim, runs: out, summary: { pca: sum('pca'), mhe: sum('mhe') },
    sensors: base.twin.sensors.filter((s) => s.use !== false).map((s) => ({ tag: s.tag, name: s.name, unit: s.unit, period_s: s.period, delay_s: s.delay, noise_sd: s.noise })), net: { latency_s: base.twin.cfg.netLatency, jitter_s: base.twin.cfg.jitter, loss: base.twin.cfg.loss, cycle_s: base.twin.cfg.Ts },
    trainStats: { t: train.map((r) => r.t), t2: trS.map((s) => s.t2), spe: trS.map((s) => s.spe), fit: trS.map((s) => s.fit) }, data, config: { column: ctx.cfg, twin: ctx.twinCfg } };
}
// The data set as files. The test series carry no labels (blind); the answers are in the ground-truth file.
export const FD_FILES = { train: 'distillation_fd_train_normal.csv', blind: 'distillation_fd_test_BLIND.csv', truth: 'distillation_fd_ground_truth.json', labelled: 'distillation_fd_test_LABELLED.csv', readme: 'distillation_fd_readme.txt' };
export function datasetFiles(res) {
  const num = (v) => (Number.isFinite(v) ? String(+v.toPrecision(8)) : '');
  const head = ['run', 'time_min', ...res.vars, 'mhe_fit'];
  const csv = (sel, labels) => [(labels ? [...head, 'fault_id', 'fault_type', 'fault_active', 'onset_min'] : head).join(',')].concat(res.data.filter(sel).flatMap((d) => d.rows.map((r) =>
    [d.run, num(r.t), ...r.x.map(num), num(r.fit), ...(labels ? [d.fault ? d.fault.id : 0, d.fault ? d.fault.type : 'none', r.active, d.fault ? res.fd.onsetMin : ''] : [])].join(',')))).join('\n') + '\n';
  const columns = [{ column: 'run', description: 'run number (0 = training run; test runs are numbered in shuffled order)', units: '' }, { column: 'time_min', description: 'time since the start of the run', units: 'min' },
    ...res.sensors.map((s) => ({ column: s.tag, description: `${s.name}: latest value delivered to the control system`, units: s.unit, sample_period_s: s.period_s, sensor_delay_s: s.delay_s, noise_sd: s.noise_sd })),
    { column: 'R_cmd', description: 'reflux ratio commanded by the MPC', units: 'dimensionless' }, { column: 'Q_cmd_kW', description: 'reboiler duty commanded by the MPC', units: 'kW' },
    { column: 'mhe_fit', description: 'fit statistic of the latest MHE solution: cost per measurement (chi-square / n)', units: 'dimensionless' }];
  const metrics = { detection_rate: 'share of the faults for which an alarm is raised after the onset and before the end of the run', detection_delay_min: 'minutes from the onset to the first alarm',
    false_alarm_rate: 'share of fault-free test rows (the normal test run and the rows up to each onset) that are in alarm', alarm_rule: `statistic above its limit in ${res.fd.consecutive} consecutive rows`,
    limit: `${100 * res.fd.conf} % quantile of the statistic on the training run (linear interpolation between order statistics)` };
  const truth = { title: 'Distillation column digital twin: ground truth of the anomaly-detection data set', simulated: true, seed: res.seed, generator: 'mulberry32',
    start: `baseline settled ${SETTLE_H} h with the MPC in control; every run starts from that state`, sampling_interval_min: res.fd.sampleMin,
    runs: res.data.map((d) => ({ run: d.run, split: d.split, duration_min: d.minutes, fault_id: d.fault ? d.fault.id : 0, fault_name: d.fault ? d.fault.name : 'none', type: d.fault ? d.fault.type : 'none', changed: d.fault ? d.fault.target : 'none',
      magnitude: d.fault ? d.fault.magnitude : null, units: d.fault ? d.fault.units : null, onset_min: d.fault ? res.fd.onsetMin : null, end_min: d.fault ? 'end of the run (the fault stays)' : null })),
    columns, network: res.net, metrics,
    baseline: { detector: `PCA monitoring: ${res.model.k} of ${res.model.m} components (${(100 * res.model.explained).toFixed(1)} % of the variance), alarm if T2 or SPE is above its limit`, limits: res.lim,
      pca: res.summary.pca, mhe_fit: res.summary.mhe, per_run: res.runs.map((r) => ({ run: r.run, pca: r.pca, mhe_fit: r.mhe })) },
    twin_configuration: res.config };
  const nF = res.runs.filter((r) => r.fault).length;
  const readme = `Distillation column digital twin: data set for comparing anomaly-detection algorithms
=====================================================================================
Generated by the Case studies page of the twin (question 4). The data are SIMULATED: a detailed dynamic model of an
ethanol-water tray column plays the plant, with sensors, a network, a moving horizon estimator (MHE) and a model
predictive controller (MPC) in closed loop. No data from a real column are included.
The data set is meant for comparing anomaly-detection algorithms on the same runs. It is not an established benchmark.

Files
  ${FD_FILES.train}     run 0: ${res.fd.trainMin} min of normal operation, for training
  ${FD_FILES.blind}       ${nF + 1} test runs of ${res.fd.testMin} min each, WITHOUT labels: ${nF} contain one fault each and 1 is normal
  ${FD_FILES.truth}   the answers: for every run the fault, what was changed, type, magnitude and onset time;
                                         also the data dictionary, sensor and network settings, the metrics, the scores of
                                         the two detectors on the page, the configuration of the twin and the random seed
  ${FD_FILES.labelled}    the same test runs WITH labels (fault_id, fault_type, fault_active, onset_min), for convenience
To try blind detection, use only the training file and the BLIND file, then score against the ground-truth file.

Random seed: ${res.seed} (mulberry32). With the same seed and configuration the twin regenerates the same files (same browser engine).
Sampling: one row per minute. Each sensor column holds the latest value that had been DELIVERED to the control system
at that time (after the sensor's own sampling period and delay, and the network), so analyser columns change in steps.

Columns
${columns.map((c) => `  ${c.column.padEnd(12)} ${c.description}${c.units ? ', ' + c.units : ''}${c.sample_period_s ? ` (sampled every ${c.sample_period_s} s, delay ${c.sensor_delay_s} s, noise sd ${c.noise_sd})` : ''}`).join('\n')}

Metrics used on the Case studies page (report the same ones to compare)
${Object.entries(metrics).map(([k, v]) => `  ${k.padEnd(20)} ${v}`).join('\n')}
`;
  return { [FD_FILES.train]: csv((d) => d.split === 'train', false), [FD_FILES.blind]: csv((d) => d.split === 'test', false), [FD_FILES.truth]: JSON.stringify(truth, null, 1), [FD_FILES.labelled]: csv((d) => d.split === 'test', true), [FD_FILES.readme]: readme };
}

export const CASES = [
  { id: 'q1', q: 'How long does it take to make a set-point change in the distillate purity?',
    how: `Three set-point steps (+0.5, +1.0 and −1.0 % ABV) with the MPC in control. Time until the true distillate stays within ±${BAND} % ABV of the new set-point.`, run: q1 },
  { id: 'q2', q: 'What happens when the feed gets weaker and nobody measures it?',
    how: 'Feed ethanol drops by 3 mol %. One run with the MHE and MPC in control, one with reflux ratio and reboiler duty held fixed.', run: q2 },
  { id: 'q3', q: 'How well does the twin know the tray compositions that no sensor measures?',
    how: 'Estimates of the MHE compared with the true plant on every tray during a set-point change, and how often the 90 % band of the estimate contains the truth.', run: q3 },
  { id: 'q4', q: 'Can we detect anomalies from the data?',
    how: `Six faults with a known onset and normal runs, sampled once a minute as the control system sees them. PCA monitoring (T² and SPE) and the MHE fit statistic, with limits from normal data. The data set can be downloaded to compare other algorithms.`, run: q4 },
];
