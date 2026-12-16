// Case studies: questions about the plant that are answered by running the model. Every run is a new copy of the plant
// (Plant from sim.js) started at the base-case steady state, with its sensors, network and control system; the live plant
// is not touched. This file has no browser dependencies. To add a question: add an entry to CASES with run(ctx, progress)
// and a view in casepage.js.
import { Plant, IDV, MEAS, XMV, NOISE, mulberry } from './sim.js';

let INIT = null, cost = null;                                          // set by configure(): the initial state (init.json) and the cost function of main.js
export function configure(init, opCost) { INIT = init; cost = opCost; }

const tick = function () { return new Promise(function (r) { setTimeout(r, 0); }); };
const mean = function (a) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i]; return s / Math.max(1, a.length); };
const fx = function (v, d) { return Number.isFinite(v) ? v.toFixed(d == null ? 1 : d) : '–'; };
const sg = function (v, d) { return Number.isFinite(v) ? (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(d == null ? 1 : d) : '–'; };
const hm = function (h) { if (!Number.isFinite(h)) return '–'; var m = Math.round(h * 60); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0') + ' min'; };
const COL = ['#c5050c', '#1763b8', '#197a41', '#b26a00', '#6a3fc0', '#646569'];
const LIM = { G: 4, Palarm: 2895, Ptrip: 3000, cost: 0.10 };          // product-G alarm band [mol %], pressure alarm and trip [kPa], cost band [fraction of the base cost]
const REC = 1 / 60;                                                    // results are recorded every minute of plant time [h]

// a new plant at the base-case steady state; measurement noise off, so a run can be repeated exactly
function fresh() { var p = new Plant(INIT); p.noiseOff = true; return p; }
// one closed-loop run of `hours`; returns trajectories of the true plant variables (one point per minute)
async function simulate(p, hours, progress) {
  var tr = { t: [], P: [], G: [], F: [], cost: [], TR: [] };
  var rec = function () { tr.t.push(p.t); tr.P.push(p.c.PR); tr.G.push(p.c.prodG); tr.F.push(p.c.Q11); tr.cost.push(cost(p).total); tr.TR.push(p.TR); };
  rec();
  var n = Math.round(hours / REC);
  for (var k = 0; k < n && !p.tripped; k++) {
    p.advance(60); if (!p.tripped) rec();
    if (k % 20 === 19) { progress && progress((k + 1) / n); await tick(); }
  }
  progress && progress(1);
  return { tr: tr, trip: p.tripped || null, tTrip: p.tripped ? p.t : null, hours: hours };
}
const part = function (progress, i, n) { return function (f) { progress((i + f) / n); }; };
const maxAbs = function (a, ref) { var m = 0; for (var i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - ref)); return m; };
// time after which y stays within ±band of target until the end of the run (null: not settled in the run)
function settle(t, y, target, band, t0) {
  var last = -1; for (var i = 0; i < y.length; i++) if (Math.abs(y[i] - target) > band) last = i;
  if (last === y.length - 1) return null;
  return Math.max(0, t[last + 1] - (t0 || 0));
}

// ------------------------------------------------------------------ Q1: most impactful disturbances
async function q1(ctx, progress) {
  var n = IDV.length + 1;
  var ref = await simulate(fresh(), ctx.hours, part(progress, 0, n));
  var c0 = mean(ref.tr.cost), Gsp = fresh().ctrl[8].sp, Psp = fresh().ctrl[1].sp, rows = [];
  for (var i = 0; i < IDV.length; i++) {
    var d = IDV[i], p = fresh(); p.idv[d.id] = true;
    var r = await simulate(p, ctx.hours, part(progress, i + 1, n));
    var dCost = mean(r.tr.cost) - c0, dG = maxAbs(r.tr.G, Gsp), Pmax = Math.max.apply(null, r.tr.P), dP = maxAbs(r.tr.P, Psp);
    var parts = [Math.abs(dCost) / (LIM.cost * c0), dG / LIM.G, Math.max(0, Pmax - Psp) / (LIM.Palarm - Psp)];
    rows.push({ id: d.id, name: d.name, type: d.type, trip: r.trip, tTrip: r.tTrip, dCost: dCost, dCostPct: 100 * dCost / c0, dG: dG, Pmax: Pmax, dP: dP,
      index: Math.max.apply(null, parts), driver: ['operating cost', 'product G', 'reactor pressure'][parts.indexOf(Math.max.apply(null, parts))], tr: r.tr });
  }
  rows.sort(function (a, b) { if (!!a.trip !== !!b.trip) return a.trip ? -1 : 1; if (a.trip) return a.tTrip - b.tTrip; return b.index - a.index; });
  return { hours: ctx.hours, cost0: c0, Gsp: Gsp, Psp: Psp, rows: rows, ref: ref.tr };
}

// ------------------------------------------------------------------ Q2: how long does a production-rate change take
const STEPS = [-15, -7.5, 8];                                        // change of the production set-point (FC-111) [%]
async function q2(ctx, progress) {
  var rows = [];
  for (var i = 0; i < STEPS.length; i++) {
    var p = fresh(), F0 = p.ctrl[7].sp, Gsp = p.ctrl[8].sp, Psp = p.ctrl[1].sp, F1 = F0 * (1 + STEPS[i] / 100);
    p.ctrl[7].sp = F1;
    var r = await simulate(p, ctx.hours, part(progress, i, STEPS.length)), band = 0.02 * F1;
    var t90 = null; for (var k = 0; k < r.tr.F.length; k++) if ((r.tr.F[k] - F0) / (F1 - F0) >= 0.9) { t90 = r.tr.t[k]; break; }
    rows.push({ step: STEPS[i], F0: F0, F1: F1, band: band, trip: r.trip, tTrip: r.tTrip, t90: t90,
      tF: r.trip ? null : settle(r.tr.t, r.tr.F, F1, band), tG: r.trip ? null : settle(r.tr.t, r.tr.G, Gsp, 0.5), tP: r.trip ? null : settle(r.tr.t, r.tr.P, Psp, 10),
      dG: maxAbs(r.tr.G, Gsp), Pmax: Math.max.apply(null, r.tr.P), Pmin: Math.min.apply(null, r.tr.P), Fend: r.tr.F[r.tr.F.length - 1], tr: r.tr });
  }
  return { hours: ctx.hours, rows: rows, Gsp: rows.length ? fresh().ctrl[8].sp : NaN, Psp: fresh().ctrl[1].sp };
}

// ------------------------------------------------------------------ Q3: how much network latency can the control system tolerate
const DELAYS = [0, 30, 60, 120, 300];                                   // latency between the field and the control system [s]
const Q3_IDV = 4;                                                       // disturbance used as the test: step in the reactor cooling-water inlet temperature
async function q3(ctx, progress) {
  var rows = [];
  for (var i = 0; i < DELAYS.length; i++) {
    var p = fresh(); p.setNet(DELAYS[i], 0); p.idv[Q3_IDV] = true;
    var Tsp = p.ctrl[0].sp, Psp = p.ctrl[1].sp, Gsp = p.ctrl[8].sp;
    var r = await simulate(p, ctx.hours, part(progress, i, DELAYS.length));
    var iaeT = 0, iaeP = 0; for (var k = 1; k < r.tr.t.length; k++) { iaeT += Math.abs(r.tr.TR[k] - Tsp) * REC; iaeP += Math.abs(r.tr.P[k] - Psp) * REC; }
    rows.push({ delay: DELAYS[i], trip: r.trip, tTrip: r.tTrip, iaeT: iaeT, iaeP: iaeP, dT: maxAbs(r.tr.TR, Tsp), Pmax: Math.max.apply(null, r.tr.P), dG: maxAbs(r.tr.G, Gsp), cost: mean(r.tr.cost), tr: r.tr });
  }
  var ok = function (x) { return !x.trip && x.Pmax < LIM.Palarm && x.iaeT <= 2 * Math.max(rows[0].iaeT, 1e-9); };
  var tol = null; for (var j = 0; j < rows.length; j++) { if (ok(rows[j])) tol = rows[j].delay; else break; }
  var next = null; for (var m = 0; m < rows.length; m++) if (tol !== null && rows[m].delay > tol) { next = rows[m]; break; }
  return { hours: ctx.hours, rows: rows, tolerable: tol, next: next, idv: IDV[Q3_IDV - 1], Tsp: fresh().ctrl[0].sp, Psp: fresh().ctrl[1].sp };
}

// ------------------------------------------------------------------ Q4: can anomalies be detected from the data (data set + PCA baseline)
const FD = { seed: 2026, sampleS: 180, warmHours: 24, trainHours: 120, gapHours: 2, testHours: 10, onset: 2, onset2: 4, level: 0.99, consec: 3, varFrac: 0.90 };
const SENSOR_FAULTS = [                                                   // [index of the measurement (0-based), type, magnitude]
  [8, 'bias', 0.5], [6, 'drift', 5], [11, 'stuck', 0], [18, 'zero', 0], [39, 'bias', 1], [20, 'drift', 0.2] ];
const NET_FAULTS = [[60, 0], [120, 0], [0, 0.3], [0, 0.7]];              // [latency in s, fraction of packets lost] between the transmitters and the control system
const DEGRADATIONS = [['cat', 1], ['foul', 2]];                           // hidden state that degrades and its rate [% of the initial value per hour]
const COMBINATIONS = [                                                    // the first part starts at FD.onset, the second at FD.onset2
  [{ idv: 4 }, { sensor: 8, type: 'bias', smag: 0.5 }], [{ idv: 8 }, { sensor: 18, type: 'zero', smag: 0 }], [{ idv: 4 }, { net: [60, 0] }], [{ idv: 11 }, { net: [0, 0.3] }] ];
const IDV_WHAT = { 1: ['Stream 4 composition: A 0.485 → 0.455, C 0.510 → 0.540 (mole fraction)', '0.03', 'mole fraction'], 2: ['Stream 4 composition: B 0.005 → 0.009 (A and C −0.002 each)', '0.004', 'mole fraction'],
  3: ['D feed temperature 45 → 50 °C', '5', '°C'], 4: ['Reactor cooling-water inlet temperature 35 → 40 °C', '5', '°C'], 5: ['Condenser cooling-water inlet temperature 40 → 45 °C', '5', '°C'],
  6: ['A feed (stream 1) lost: flow to zero', '100', '% of flow'], 7: ['Stream 4 limited to 80 % of its maximum flow (not limiting at the base case)', '80', '% of maximum flow'],
  8: ['Stream 4 composition varies at random: A (standard deviation 0.02) and B (0.004), correlation time 0.5 h', '0.02', 'mole fraction (s.d.)'], 9: ['D feed temperature varies at random, correlation time 0.5 h', '3', '°C (s.d.)'],
  10: ['Stream 4 temperature varies at random, correlation time 0.5 h', '4', '°C (s.d.)'], 11: ['Reactor cooling-water inlet temperature varies at random, correlation time 0.5 h', '3', '°C (s.d.)'], 12: ['Condenser cooling-water inlet temperature varies at random, correlation time 0.5 h', '3', '°C (s.d.)'],
  13: ['Rate factor of reactions 1 and 2: sine of amplitude 0.04 and period 6 h plus random variation (s.d. 0.02)', '0.04', 'fraction of the rate'], 14: ['Reactor cooling-water valve sticks: it moves only when the command differs by more than 2.5 %', '2.5', '% of valve travel'], 15: ['Condenser cooling-water valve sticks: it moves only when the command differs by more than 2.5 %', '2.5', '% of valve travel'] };
const FTYPE = { bias: 'Sensor bias', drift: 'Sensor drift', stuck: 'Sensor stuck at its last value', zero: 'Sensor failed (reads 0)' };
function columns() { var c = MEAS.map(function (s, i) { return { tag: s[0], name: s[1], unit: s[2], kind: i < 22 ? 'continuous measurement' : 'analyzer' }; }); XMV.forEach(function (v) { c.push({ tag: v.tag, name: v.name + ' (controller output to the valve)', unit: '%', kind: 'manipulated variable' }); }); return c; }
// one anomaly as an entry of the scenario list; `part` is what record() applies to the plant
function anomaly(part) {
  if (part.idv) { var d = IDV[part.idv - 1], w = IDV_WHAT[d.id]; return { fault: 'IDV' + d.id, name: d.name, kind: 'process disturbance', type: d.type, what: w[0], mag: w[1], unit: w[2], parts: [part] }; }
  if (part.sensor != null) { var s = MEAS[part.sensor], ty = part.type, k = SENSOR_FAULTS.findIndex(function (f) { return f[0] === part.sensor && f[1] === ty; });
    return { fault: 'SF' + (k + 1), name: FTYPE[ty] + ': ' + s[0] + ' ' + s[1], kind: 'sensor fault', type: ty, parts: [part],
      what: s[0] + ' ' + s[1] + (ty === 'bias' ? ' reads ' + part.smag + ' ' + s[2] + ' too high' : ty === 'drift' ? ' reading drifts by ' + part.smag + ' ' + s[2] + ' per hour' : ty === 'stuck' ? ' reading stays at its last value' : ' reads 0'), mag: ty === 'bias' || ty === 'drift' ? String(part.smag) : '', unit: ty === 'bias' ? s[2] : ty === 'drift' ? s[2] + '/h' : '' }; }
  if (part.net) { var n = NET_FAULTS.findIndex(function (f) { return f[0] === part.net[0] && f[1] === part.net[1]; }), lat = part.net[0] > 0;
    return { fault: 'NF' + (n + 1), name: lat ? 'Network latency ' + part.net[0] + ' s' : 'Packet loss ' + 100 * part.net[1] + ' %', kind: 'network fault', type: lat ? 'latency' : 'packet loss', parts: [part],
      what: lat ? 'Every measurement reaches the control system ' + part.net[0] + ' s late' : 100 * part.net[1] + ' % of the measurement packets (one every 0.5 s) are lost; the control system holds the last values received', mag: String(lat ? part.net[0] : 100 * part.net[1]), unit: lat ? 's' : '% of packets' }; }
  var cat = part.deg === 'cat', g = DEGRADATIONS.findIndex(function (f) { return f[0] === part.deg; });
  return { fault: 'DG' + (g + 1), name: cat ? 'Catalyst deactivation' : 'Fouling of the reactor cooling coil', kind: 'equipment degradation', type: 'ramp', parts: [part],
    what: (cat ? 'Catalyst activity (factor on the rates of all reactions)' : 'Heat-transfer coefficient of the reactor cooling coil (factor on UA)') + ' decreases by ' + part.rate + ' % of its initial value per hour', mag: String(part.rate), unit: '%/h' };
}
function scenarios() {
  var list = IDV.map(function (d) { return anomaly({ idv: d.id }); });
  SENSOR_FAULTS.forEach(function (f) { list.push(anomaly({ sensor: f[0], type: f[1], smag: f[2] })); });
  NET_FAULTS.forEach(function (f) { list.push(anomaly({ net: f })); });
  DEGRADATIONS.forEach(function (f) { list.push(anomaly({ deg: f[0], rate: f[1] })); });
  COMBINATIONS.forEach(function (c) { var x = anomaly(c[0]), y = anomaly(c[1]);
    list.push({ fault: x.fault + '+' + y.fault, name: x.name + ', then ' + y.name, kind: 'combination', type: x.kind + ' + ' + y.kind, what: x.what + '; from ' + FD.onset2 + ' h also: ' + y.what, mag: [x.mag || '-', y.mag || '-'].join('; '), unit: [x.unit || '-', y.unit || '-'].join('; '), parts: [c[0], c[1]] }); });
  for (var n = 1; n <= 4; n++) list.push({ fault: 'none', name: 'Normal operation', kind: 'normal', type: 'none', what: 'none', mag: '', unit: '', parts: [] });
  var rng = mulberry(FD.seed); for (var i = list.length - 1; i > 0; i--) { var j = Math.floor(rng() * (i + 1)), tmp = list[i]; list[i] = list[j]; list[j] = tmp; }   // fixed shuffle, so that the run number does not reveal the anomaly
  list.forEach(function (s, k) { s.run = 'T' + String(k + 1).padStart(2, '0'); s.seed = FD.seed + 1000 + k; s.onsets = s.parts.map(function (_, m) { return m ? FD.onset2 : FD.onset; }); });
  return list;
}
function applyPart(p, part) {
  if (part.idv) p.idv[part.idv] = true;
  else if (part.sensor != null) p.setSensorFault(part.sensor, part.type, part.smag);
  else if (part.net) p.setNet(part.net[0], part.net[1]);
  else if (part.deg === 'cat') p.deg.catRate = part.rate; else p.deg.foulRate = part.rate;
}
// what the transmitters would send without sensor faults and without noise (the plant itself is not changed)
function trueValues(p) { var m = p.meas, f = p.sfault; p.sfault = {}; var v = p.measure(true); p.meas = m; p.sfault = f; return v; }
// records `hours` of plant p with measurement noise; one row every FD.sampleS seconds: time since the start of the record,
// the 41 measurements as the control system receives them, the 12 controller outputs. hid: the hidden states at the same times
// (catalyst activity, coil factor, network latency, loss and age of the data in use, the 41 true values)
async function record(p, hours, sc, progress) {
  var t0 = p.t, rows = [], hid = [], n = Math.round(hours * 3600 / FD.sampleS), on = 0;
  for (var k = 0; k < n && !p.tripped; k++) {
    while (sc && on < sc.parts.length && p.t - t0 >= sc.onsets[on] - 1e-9) { applyPart(p, sc.parts[on]); on++; }
    p.advance(FD.sampleS); if (p.tripped) break;
    rows.push([p.t - t0].concat(p.rx, p.cmd));
    if (sc) hid.push([p.t - t0, p.deg.cat, p.deg.foul, p.net.delay, p.net.loss, p.net.age].concat(trueValues(p)));
    if (k % 20 === 19) { progress && progress((k + 1) / n); await tick(); }
  }
  return { rows: rows, hid: hid, trip: p.tripped || null, end: p.t - t0 };
}
// symmetric eigenvalue problem by cyclic Jacobi rotations; returns eigenvalues (descending) and eigenvectors (columns)
function eigSym(A) {
  var n = A.length, a = A.map(function (r) { return r.slice(); }), v = []; for (var i = 0; i < n; i++) { v.push(new Array(n).fill(0)); v[i][i] = 1; }
  for (var sweep = 0; sweep < 60; sweep++) {
    var off = 0; for (var p = 0; p < n; p++) for (var q = p + 1; q < n; q++) off += a[p][q] * a[p][q];
    if (off < 1e-22) break;
    for (p = 0; p < n; p++) for (q = p + 1; q < n; q++) {
      if (Math.abs(a[p][q]) < 1e-300) continue;
      var th = (a[q][q] - a[p][p]) / (2 * a[p][q]), t = (th >= 0 ? 1 : -1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (var k = 0; k < n; k++) { var akp = a[k][p], akq = a[k][q]; a[k][p] = c * akp - s * akq; a[k][q] = s * akp + c * akq; }
      for (k = 0; k < n; k++) { var apk = a[p][k], aqk = a[q][k]; a[p][k] = c * apk - s * aqk; a[q][k] = s * apk + c * aqk; }
      for (k = 0; k < n; k++) { var vkp = v[k][p], vkq = v[k][q]; v[k][p] = c * vkp - s * vkq; v[k][q] = s * vkp + c * vkq; }
    }
  }
  var idx = a.map(function (_, i2) { return i2; }).sort(function (x, y) { return a[y][y] - a[x][x]; });
  return { val: idx.map(function (i2) { return a[i2][i2]; }), vec: idx.map(function (i2) { return v.map(function (r) { return r[i2]; }); }) };   // vec[j] = j-th eigenvector
}
const quantile = function (a, q) { var s = a.slice().sort(function (x, y) { return x - y; }); return s[Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1))]; };
// PCA monitoring model from normal data X (rows = samples, without the time column)
function pcaFit(X) {
  var n = X.length, m = X[0].length, mu = new Array(m).fill(0), sd = new Array(m).fill(0), i, j;
  for (i = 0; i < n; i++) for (j = 0; j < m; j++) mu[j] += X[i][j] / n;
  for (i = 0; i < n; i++) for (j = 0; j < m; j++) sd[j] += Math.pow(X[i][j] - mu[j], 2) / (n - 1);
  sd = sd.map(Math.sqrt);
  var keep = []; for (j = 0; j < m; j++) if (sd[j] > 1e-9 * Math.max(1, Math.abs(mu[j]))) keep.push(j);
  var Z = X.map(function (r) { return keep.map(function (c) { return (r[c] - mu[c]) / sd[c]; }); }), k = keep.length, C = [];
  for (i = 0; i < k; i++) { C.push(new Array(k).fill(0)); }
  for (var r = 0; r < n; r++) for (i = 0; i < k; i++) for (j = i; j < k; j++) C[i][j] += Z[r][i] * Z[r][j] / (n - 1);
  for (i = 0; i < k; i++) for (j = 0; j < i; j++) C[i][j] = C[j][i];
  var e = eigSym(C), tot = e.val.reduce(function (s, v) { return s + v; }, 0), cum = 0, a = 0;
  while (a < k && cum / tot < FD.varFrac) { cum += e.val[a]; a++; }
  var mdl = { mu: mu, sd: sd, keep: keep, val: e.val, vec: e.vec, a: a, explained: cum / tot, n: n };
  var st = pcaStats(mdl, X); mdl.T2lim = quantile(st.T2, FD.level); mdl.Qlim = quantile(st.Q, FD.level);
  return mdl;
}
function pcaStats(mdl, X) {
  var T2 = [], Q = [];
  X.forEach(function (row) { var z = mdl.keep.map(function (c) { return (row[c] - mdl.mu[c]) / mdl.sd[c]; }), t2 = 0, zz = 0, ss = 0, i; for (i = 0; i < z.length; i++) zz += z[i] * z[i];
    for (var j = 0; j < mdl.a; j++) { var sc = 0, v = mdl.vec[j]; for (i = 0; i < z.length; i++) sc += v[i] * z[i]; t2 += sc * sc / mdl.val[j]; ss += sc * sc; }
    T2.push(t2); Q.push(Math.max(0, zz - ss)); });
  return { T2: T2, Q: Q };
}
// the metrics: alarm = FD.consec consecutive samples with T2 or Q above its limit
function score(mdl, run, onset) {
  var st = pcaStats(mdl, run.rows.map(function (r) { return r.slice(1); })), t = run.rows.map(function (r) { return r[0]; });
  var flag = st.T2.map(function (v, i) { return v > mdl.T2lim || st.Q[i] > mdl.Qlim; }), streak = 0, tDet = null, tFalse = null, nNormal = 0, nFlagNormal = 0;
  for (var i = 0; i < flag.length; i++) {
    var normal = onset == null || t[i] <= onset + 1e-9;
    if (normal) { nNormal++; if (flag[i]) nFlagNormal++; }
    streak = flag[i] ? streak + 1 : 0;
    if (streak >= FD.consec) { if (normal) { if (tFalse === null) tFalse = t[i]; } else if (tDet === null) tDet = t[i]; }
  }
  return { t: t, T2: st.T2, Q: st.Q, tDet: tDet, delay: tDet === null ? null : tDet - onset, tFalse: tFalse, nNormal: nNormal, nFlagNormal: nFlagNormal };
}
async function q4(ctx, progress) {
  // one long run of normal operation: a warm-up that is not recorded, then the training data; it then continues, and every test run
  // starts from the state that this run has reached (a copy), with its own random numbers
  var sc = scenarios(), nTot = FD.warmHours + FD.trainHours + sc.length * (FD.gapHours + FD.testHours), done = 0, train = [], test = [], k, r;
  var base = new Plant(INIT); base.rng = mulberry(FD.seed);
  for (k = 0; k < FD.warmHours; k++) { base.advance(3600); done++; progress(done / nTot); await tick(); }
  r = await record(base, FD.trainHours, null, function (f) { progress((done + f * FD.trainHours) / nTot); }); done += FD.trainHours;
  train.push({ run: 'N01', seed: FD.seed, rows: r.rows, trip: r.trip });
  for (k = 0; k < sc.length; k++) {
    base.advance(FD.gapHours * 3600); done += FD.gapHours;
    var p = base.clone(); p.rng = mulberry(sc[k].seed); p.netRng = mulberry(sc[k].seed + 500000); p.tripped = null;
    r = await record(p, FD.testHours, sc[k], function (f) { progress((done + f * FD.testHours) / nTot); }); done += FD.testHours;
    test.push(Object.assign({}, sc[k], { rows: r.rows, hid: r.hid, trip: r.trip, end: r.end }));
  }
  var X = []; train.forEach(function (tr) { tr.rows.forEach(function (row) { X.push(row.slice(1)); }); });
  var mdl = pcaFit(X), nN = 0, nF = 0;
  test.forEach(function (run) { run.s = score(mdl, run, run.fault === 'none' ? null : FD.onset); nN += run.s.nNormal; nF += run.s.nFlagNormal; });
  var faults = test.filter(function (x) { return x.fault !== 'none'; }), det = faults.filter(function (x) { return x.s.tDet !== null; });
  var CLASSES = ['process disturbance', 'sensor fault', 'network fault', 'equipment degradation', 'combination'];
  var byClass = CLASSES.map(function (c) { var all = faults.filter(function (x) { return x.kind === c; }), d = all.filter(function (x) { return x.s.tDet !== null; });
    return { kind: c, n: all.length, nDet: d.length, medianDelay: d.length ? quantile(d.map(function (x) { return x.s.delay; }), 0.5) : NaN, missed: all.filter(function (x) { return x.s.tDet === null; }).map(function (x) { return x.fault; }) }; });
  return { cfg: FD, cols: columns(), train: train, test: test, mdl: mdl, byClass: byClass, far: nF / nN, nNormal: nN, falseDet: test.filter(function (x) { return x.s.tFalse !== null; }).length,
    rate: det.length / faults.length, nFault: faults.length, nDet: det.length, meanDelay: det.length ? mean(det.map(function (x) { return x.s.delay; })) : NaN, medianDelay: det.length ? quantile(det.map(function (x) { return x.s.delay; }), 0.5) : NaN };
}
// ---- files of the data set
const num = function (v) { return String(+v.toPrecision(10)); };
const FILES = { train: 'tep_twin_ad_train_normal.csv', blind: 'tep_twin_ad_test_blind.csv', truth: 'tep_twin_ad_ground_truth.csv', hidden: 'tep_twin_ad_hidden_states.csv', labelled: 'tep_twin_ad_test_LABELLED.csv', readme: 'tep_twin_ad_readme.txt' };
function fdFiles(r) {
  var head = 'run_id,time_h,' + r.cols.map(function (c) { return c.tag; }).join(','), line = function (id, row) { return id + ',' + row.map(num).join(','); };
  var trainCsv = [head], blind = [head], lab = [head + ',anomaly_id,anomaly_active'], truth = ['run_id,anomaly_id,anomaly_name,class,type,what_was_changed,magnitude,units,onset_h,onset2_h,end_h,shutdown,random_seed'];
  var hidden = ['run_id,time_h,anomaly_id,anomaly_active,catalyst_activity,coil_UA_factor,network_latency_s,packet_loss_fraction,data_age_s,' + r.cols.slice(0, 41).map(function (c) { return 'TRUE_' + c.tag; }).join(',')];
  var q = function (s) { return '"' + String(s).replace(/"/g, '""') + '"'; }, act = function (t, time) { return t.fault !== 'none' && time > r.cfg.onset + 1e-9 ? 1 : 0; };
  r.train.forEach(function (t) { t.rows.forEach(function (row) { trainCsv.push(line(t.run, row)); }); });
  r.test.forEach(function (t) { t.rows.forEach(function (row) { blind.push(line(t.run, row)); lab.push(line(t.run, row) + ',' + t.fault + ',' + act(t, row[0])); });
    t.hid.forEach(function (h) { hidden.push(t.run + ',' + num(h[0]) + ',' + t.fault + ',' + act(t, h[0]) + ',' + h.slice(1).map(num).join(',')); });
    truth.push([t.run, t.fault, q(t.name), t.kind, q(t.type), q(t.what), q(t.mag), q(t.unit), t.fault === 'none' ? '' : t.onsets[0], t.onsets.length > 1 ? t.onsets[1] : '', num(t.rows.length ? t.rows[t.rows.length - 1][0] : 0), q(t.trip || 'no'), t.seed].join(',')); });
  var c = r.cfg, nNorm = r.test.length - r.nFault, cls = function (k) { return r.byClass.find(function (b) { return b.kind === k; }); }, nS = Math.round(c.testHours * 3600 / c.sampleS), readme = [
    'Tennessee Eastman digital twin: data set for anomaly detection', '',
    'Purpose: a fixed, reproducible data set for trying anomaly-detection algorithms, with a simple baseline. The data come from the reduced-order',
    'model of this twin. They are not comparable number for number with the classical Tennessee Eastman data sets, which were generated with the',
    'original code of Downs and Vogel. Nothing here is an established benchmark.', '',
    'FILES',
    '  ' + FILES.train + '      normal operation, for training: run N01 (' + c.trainHours + ' h, ' + r.train[0].rows.length + ' samples)',
    '  ' + FILES.blind + '        test runs ' + r.test[0].run + ' to ' + r.test[r.test.length - 1].run + ' (' + c.testHours + ' h, ' + nS + ' samples each), without labels: some are normal, some contain an anomaly',
    '  ' + FILES.truth + '      the answers, one row per test run: the anomaly, its class, what was changed, magnitude, onset time(s), random seed',
    '  ' + FILES.hidden + '     the hidden states behind the test data, one row per sample: see HIDDEN STATES below. Not for blind tests.',
    '  ' + FILES.labelled + '     the test runs again with two more columns, anomaly_id and anomaly_active (0/1). Not for blind tests.',
    '  ' + FILES.readme + '            this file', '',
    'RUNS',
    '  The plant operates at the base case (Mode 1 of Downs & Vogel, 1993) under the control system of the twin: control structure A, 11 PI loops',
    '  with the base-case tunings and set-points, no set-point changes. One long run of normal operation is simulated with sensor noise: its first',
    '  ' + c.warmHours + ' h are a warm-up and are not recorded; the next ' + c.trainHours + ' h are the training run N01. The long run then continues, and every ' + c.gapHours + ' h a test',
    '  run starts from a copy of the plant in the state that the long run has reached, with its own random numbers. So every run starts from normal',
    '  operation, not from the exact steady state. A test run is either normal or has an anomaly that starts at ' + c.onset + ' h (time_h of that run) and stays',
    '  until the end. In a combination, a second anomaly is added at ' + c.onset2 + ' h. A run that ends early ended in an emergency shutdown (see end_h and',
    '  shutdown in the ground-truth file).',
    '  The ' + r.test.length + ' test runs, in shuffled order:',
    '    ' + cls('process disturbance').n + ' process disturbances   IDV(1) to IDV(15) of the twin, one per run, with the magnitudes chosen for this twin',
    '    ' + cls('sensor fault').n + ' sensor faults           bias, drift, stuck at the last value, failed (reads 0). A sensor fault changes the reading that the',
    '                              control system receives; if the sensor is used by a controller, the plant reacts to it.',
    '    ' + cls('network fault').n + ' network faults          latency (' + NET_FAULTS.filter(function (f) { return f[0]; }).map(function (f) { return f[0] + ' s'; }).join(', ') + ') or packet loss (' + NET_FAULTS.filter(function (f) { return f[1]; }).map(function (f) { return 100 * f[1] + ' %'; }).join(', ') + ') between the transmitters and the control system.',
    '                              The plant and the sensors are healthy; the control system acts on late or missing data.',
    '    ' + cls('equipment degradation').n + ' equipment degradations  catalyst activity or heat-transfer coefficient of the reactor cooling coil decreases slowly',
    '    ' + cls('combination').n + ' combinations            a disturbance, then a sensor fault or a network fault',
    '    ' + nNorm + ' normal runs', '',
    'SAMPLING, NOISE AND NETWORK',
    '  One row every ' + c.sampleS + ' s of plant time (time_h is plant time in hours since the start of the run). The plant is integrated with a step of 0.5 s.',
    '  The columns XMEAS and XMV are what the control system has at that time: the measurements as received (so with a network fault they are',
    '  late or held) and its outputs to the valves.',
    '  XMEAS1 to XMEAS22 are continuous measurements with Gaussian noise (standard deviation = half the value listed below per sensor).',
    '  XMEAS23 to XMEAS36 (reactor feed and purge analyzers) are sampled every 0.1 h, XMEAS37 to XMEAS41 (product analyzer) every 0.25 h;',
    '  each analyzer value is held between samples and is reported one sample late. Analyzer values carry no noise.',
    '  XMV1 to XMV12 are the controller outputs sent to the valves, in % (XMV5 and XMV12 are not used by a controller and stay constant).',
    '  Network between the transmitters and the control system: no latency and no packet loss, except in the runs with a network fault.', '',
    'RANDOM NUMBERS',
    '  Generator: mulberry32, as in the twin. Seed of the data set and of the long run: ' + c.seed + '; it also fixes the order of the test runs. The seed of each',
    '  test run is in the ground-truth file (packet loss uses that seed + 500000). Running the case study again with the same version of the twin',
    '  produces the same files.', '',
    'COLUMNS OF THE DATA FILES', '  run_id    identifier of the run', '  time_h    plant time since the start of the run [h]'].concat(
    r.cols.map(function (col, i) { return '  ' + (col.tag + '        ').slice(0, 9) + ' ' + col.name + ' [' + col.unit + '], ' + col.kind + (i < 22 ? ', noise parameter ' + NOISE[i] : ''); }), [
    '  anomaly_id, anomaly_active   only in the labelled file: the identifier from the ground-truth file; 1 after the (first) onset, else 0', '',
    'COLUMNS OF THE GROUND-TRUTH FILE',
    '  run_id, anomaly_id (none for a normal run; two identifiers joined by + for a combination), anomaly_name,',
    '  class (process disturbance, sensor fault, network fault, equipment degradation, combination, normal), type, what_was_changed,',
    '  magnitude and units (two values separated by ; for a combination), onset_h, onset2_h (second anomaly of a combination),',
    '  end_h (time of the last sample), shutdown (no, or the reason of the emergency shutdown), random_seed', '',
    'HIDDEN STATES (' + FILES.hidden + ')',
    '  Quantities of the simulated plant that the control system does not see, at the same times as the rows of the test file:',
    '  run_id, time_h, anomaly_id, anomaly_active',
    '  catalyst_activity       factor on the rates of all reactions; 1 at the start of the long run',
    '  coil_UA_factor          factor on the heat-transfer coefficient (UA) of the reactor cooling coil; 1 = clean',
    '  network_latency_s       latency between the transmitters and the control system [s]',
    '  packet_loss_fraction    fraction of the measurement packets that are lost',
    '  data_age_s              age of the measurements that the control system is using at that time [s]',
    '  TRUE_XMEAS1 to TRUE_XMEAS41   the value of each measured quantity at that time without sensor fault and without noise: for XMEAS1 to 22',
    '                          the true plant variable, for the analyzers the value held by the healthy analyzer. Compare with the XMEAS',
    '                          columns of the test file to see what a faulty sensor or the network hides.',
    '  Other disturbance states (for example the random variations of IDV(8) to IDV(13)) are not in the file.', '',
    'METRICS',
    '  A sample is flagged when the detector raises its alarm condition at that sample. For the built-in baseline, a sample is flagged when T2 or SPE',
    '  is above its limit, and an alarm is raised at the ' + c.consec + 'rd of ' + c.consec + ' consecutive flagged samples.',
    '  Detection rate        number of anomalous runs with an alarm after the onset / number of anomalous runs',
    '  Detection delay       time of the first alarm after the (first) onset minus the onset time [h], for each detected anomaly',
    '  False-alarm rate      flagged samples / all samples, counted over normal operation in the test file: the normal runs and the part of the',
    '                        anomalous runs up to and including the onset time',
    '  False detections      number of test runs in which an alarm is raised during normal operation', '',
    'BASELINE: PCA MONITORING',
    '  Variables: all columns except run_id and time_h; columns that are constant in the training data are left out. Scaling: mean and standard',
    '  deviation of the training data. Principal components of the correlation matrix; the number kept is the smallest that explains at least',
    '  ' + Math.round(100 * c.varFrac) + ' % of the variance. T2 = sum of (score^2 / eigenvalue) over the components kept; SPE (also called Q) = squared norm of the residual.',
    '  Limits: the ' + Math.round(100 * c.level) + ' % quantile of each statistic over the training data (empirical; the k-th smallest of n values with k = ceil(' + c.level + ' n)).',
    '  Result of the baseline for this data set: ' + r.mdl.a + ' components of ' + r.mdl.keep.length + ' variables (' + (100 * r.mdl.explained).toFixed(1) + ' % of the variance), T2 limit ' + num(r.mdl.T2lim) + ', SPE limit ' + num(r.mdl.Qlim) + ';',
    '  detection rate ' + r.nDet + ' of ' + r.nFault + ', median detection delay ' + (60 * r.medianDelay).toFixed(0) + ' min, mean ' + (60 * r.meanDelay).toFixed(0) + ' min, false-alarm rate ' + (100 * r.far).toFixed(2) + ' %, false detections ' + r.falseDet + '.'],
    r.byClass.map(function (b) { return '    ' + (b.kind + ':                      ').slice(0, 24) + b.nDet + ' of ' + b.n + ' detected' + (b.missed.length ? '; not detected: ' + b.missed.join(', ') : ''); }), ['',
    'Reference for the process and its disturbances: J. J. Downs and E. F. Vogel (1993), A plant-wide industrial process control problem,',
    'Computers & Chemical Engineering 17(3), 245-255.', '']).join('\n');
  var out = {}; out[FILES.train] = trainCsv.join('\n') + '\n'; out[FILES.blind] = blind.join('\n') + '\n'; out[FILES.truth] = truth.join('\n') + '\n'; out[FILES.hidden] = hidden.join('\n') + '\n'; out[FILES.labelled] = lab.join('\n') + '\n'; out[FILES.readme] = readme;
  return out;
}

const CASES = [
  { id: 'q1', q: 'What are the most impactful disturbances?', run: q1, hours: 8,
    how: 'Each of the 15 disturbances of the Tennessee Eastman problem, IDV(1) to IDV(15), is switched on alone at the base case and the plant runs under its control system for 8 h. They are ranked by shutdown, operating cost, product quality and reactor pressure.' },
  { id: 'q2', q: 'How long does it take to change the production rate?', run: q2, hours: 24,
    how: 'The production set-point (FC-111) is stepped by −15, −7.5 and +8 %. The time for the product flow to settle is measured, with the upset of product quality and reactor pressure.' },
  { id: 'q3', q: 'How much network latency can the control system tolerate?', run: q3, hours: 4,
    how: 'A step in the reactor cooling-water temperature, IDV(4), is rejected with a latency of 0 to 300 s between the transmitters and the control system.' },
  { id: 'q4', q: 'Can anomalies be detected from the data?', run: q4, hours: 0,
    how: 'The twin generates a data set with sensor noise: normal operation for training and 35 test runs of 10 h (15 disturbances, 6 sensor faults, 4 network faults, 2 equipment degradations, 4 combinations, 4 normal). PCA monitoring is the baseline. The data can be downloaded, without labels, to test other algorithms. Takes about 40 s.' },
];


export const CFG = { seed: 12345, steps: STEPS, delays: DELAYS, q3idv: Q3_IDV, lim: LIM, fd: FD, hours: { q1: 8, q2: 24, q3: 4 } };   // what the notebooks need; seed: that of the plant's random numbers (sim.js)
export { FILES, CASES, COL, LIM, fdFiles, fx, hm, mean, sg };
