// Case studies page: the list of questions, the Run buttons, the answers (sentence, tiles, charts, table, criterion),
// the downloads of the anomaly-detection data set and of the notebooks. The computations are in casestudies.js.
import { CASES, FILES, COL, LIM, fdFiles, fx, hm, mean, sg, configure } from './casestudies.js';
import { buildNotebook, notebookName } from './notebooks.js';

const $ = (id) => document.getElementById(id);
function saveText(name, text, type) { var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: type || 'text/plain' })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000); }

// ------------------------------------------------------------------ charts
function prep(cv) { var d = Math.min(2, window.devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight; cv.width = Math.round(w * d); cv.height = Math.round(h * d); var g = cv.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h); return { g: g, w: w, h: h }; }
const FONT = '"Red Hat Text", system-ui, sans-serif';
function nice(lo, hi, n) { var span = hi - lo || 1, raw = span / n, p = Math.pow(10, Math.floor(Math.log10(raw))), st = [1, 2, 2.5, 5, 10].map(function (m) { return m * p; }).find(function (v) { return v >= raw; }) || p * 10, out = []; for (var v = Math.ceil(lo / st) * st; v <= hi + 1e-9; v += st) out.push(+v.toFixed(10)); return out; }
// lines: series [{ name, color, t, y, dash }], horizontal marks [{ y, label, color }]
function lines(cv, o) {
  var c = prep(cv), g = c.g, w = c.w, h = c.h, L = 54, R = 12, Tp = 40, B = 30;
  var ys = [], tmax = 0; o.series.forEach(function (s) { s.y.forEach(function (v) { if (Number.isFinite(v)) ys.push(v); }); tmax = Math.max(tmax, s.t[s.t.length - 1] || 0); });
  (o.marks || []).forEach(function (m) { if (m.fit) ys.push(m.y); });
  tmax = o.tmax || tmax || 1; var lo = Math.min.apply(null, ys), hi = Math.max.apply(null, ys), pad = 0.06 * (hi - lo || Math.abs(hi) || 1); lo -= pad; hi += pad;
  var X = function (t) { return L + (w - L - R) * t / tmax; }, Y = function (v) { return h - B - (h - B - Tp) * (v - lo) / (hi - lo); };
  g.fillStyle = '#282728'; g.font = '600 12.5px ' + FONT; g.textAlign = 'left'; g.fillText(o.title, 10, 16);
  g.font = '11px ' + FONT; var x = 10; o.series.forEach(function (s) { if (!s.name) return; g.fillStyle = s.color; g.fillRect(x, 24, 12, 3); g.fillStyle = '#646569'; g.fillText(s.name, x + 16, 30); x += 28 + g.measureText(s.name).width; });
  g.strokeStyle = '#2827281f'; g.lineWidth = 1; g.fillStyle = '#646569'; g.font = '10.5px "Red Hat Mono", ui-monospace, monospace';
  nice(lo, hi, 5).forEach(function (v) { g.beginPath(); g.moveTo(L, Y(v) + .5); g.lineTo(w - R, Y(v) + .5); g.stroke(); g.textAlign = 'right'; g.fillText(String(+v.toPrecision(6)), L - 6, Y(v) + 3.5); });
  nice(0, tmax, 6).forEach(function (v) { g.textAlign = 'center'; g.fillText(String(v), X(v), h - B + 14); });
  g.textAlign = 'right'; g.font = '10.5px ' + FONT; g.fillText('plant time, h', w - R, h - 4); g.textAlign = 'left'; g.fillText(o.unit, 10, h - 4);
  (o.marks || []).forEach(function (m) { if (m.y < lo || m.y > hi) return; g.strokeStyle = m.color || '#646569'; g.setLineDash([5, 4]); g.beginPath(); g.moveTo(L, Y(m.y)); g.lineTo(w - R, Y(m.y)); g.stroke(); g.setLineDash([]); g.fillStyle = m.color || '#646569'; g.textAlign = 'right'; g.fillText(m.label, w - R - 2, Y(m.y) - 4); });
  (o.vlines || []).forEach(function (m) { g.strokeStyle = m.color || '#282728'; g.setLineDash([2, 3]); g.beginPath(); g.moveTo(X(m.t), Tp); g.lineTo(X(m.t), h - B); g.stroke(); g.setLineDash([]); g.fillStyle = m.color || '#282728'; g.textAlign = 'left'; g.font = '10.5px ' + FONT; g.fillText(m.label, X(m.t) + 4, Tp + 10); });
  o.series.forEach(function (s) { g.strokeStyle = s.color; g.lineWidth = s.w || 2; g.setLineDash(s.dash || []); g.beginPath(); var pen = false; for (var i = 0; i < s.y.length; i++) { if (!Number.isFinite(s.y[i])) { pen = false; continue; } var px = X(s.t[i]), py = Y(s.y[i]); pen ? g.lineTo(px, py) : g.moveTo(px, py); pen = true; } g.stroke(); g.setLineDash([]);
    if (s.end) { var k = s.y.length - 1; g.fillStyle = s.color; g.beginPath(); g.arc(X(s.t[k]), Y(s.y[k]), 4, 0, 7); g.fill(); g.font = '600 10.5px ' + FONT; g.textAlign = s.t[k] > 0.8 * tmax ? 'right' : 'left'; g.fillText(s.end, X(s.t[k]) + (s.t[k] > 0.8 * tmax ? -7 : 7), Y(s.y[k]) - 6); } });
}
// horizontal bars: rows [{ label, v, color, text }]
function bars(cv, o) {
  var c = prep(cv), g = c.g, w = c.w, h = c.h; g.fillStyle = '#282728'; g.font = '600 12.5px ' + FONT; g.textAlign = 'left'; g.fillText(o.title, 10, 16);
  g.font = '11px ' + FONT; var lw = Math.min(0.5 * w, Math.max.apply(null, o.rows.map(function (r) { return g.measureText(r.label).width; })) + 18), top = 28, pw = w - lw - 70, rh = (h - top - 22) / o.rows.length, bh = Math.min(15, rh - 4);
  var max = o.max || Math.max.apply(null, o.rows.map(function (r) { return r.v; })) || 1;
  o.rows.forEach(function (r, i) { var y = top + i * rh + (rh - bh) / 2, bw = Math.max(1, pw * Math.min(r.v, max) / max);
    g.fillStyle = '#282728'; g.textAlign = 'right'; g.font = '11px ' + FONT; g.fillText(r.label, lw - 8, y + bh - 3.5);
    g.fillStyle = r.color || COL[0]; g.beginPath(); g.roundRect(lw, y, bw, bh, [0, 3, 3, 0]); g.fill();
    g.fillStyle = '#282728'; g.textAlign = 'left'; g.font = '600 10.5px "Red Hat Mono", ui-monospace, monospace'; g.fillText(r.text, lw + bw + 5, y + bh - 3.5); });
  if (o.mark != null && o.mark <= max) { var mx = lw + pw * o.mark / max; g.strokeStyle = '#646569'; g.setLineDash([5, 4]); g.beginPath(); g.moveTo(mx, top); g.lineTo(mx, h - 20); g.stroke(); g.setLineDash([]); }
  g.strokeStyle = '#282728'; g.lineWidth = 1; g.beginPath(); g.moveTo(lw + .5, top); g.lineTo(lw + .5, h - 20); g.stroke();
  g.fillStyle = '#646569'; g.textAlign = 'left'; g.font = '10.5px ' + FONT; g.fillText(o.unit, lw, h - 6);
}
const tiles = function (l) { return '<div class="cs-tiles">' + l.map(function (x) { return '<div><b>' + x[0] + '</b><span>' + x[1] + '</span></div>'; }).join('') + '</div>'; };
const table = function (head, rows, cls) { return '<table class="eqtable"><tr>' + head.map(function (x, i) { return '<th' + (i < 2 ? ' class="l"' : '') + '>' + x + '</th>'; }).join('') + '</tr>' + rows.map(function (r, k) { return '<tr' + (cls && cls[k] ? ' class="' + cls[k] + '"' : '') + '>' + r.map(function (x, i) { return '<td' + (i < 2 ? ' class="l"' : '') + '>' + x + '</td>'; }).join('') + '</tr>'; }).join('') + '</table>'; };
const charts = function (n) { return '<div class="cs-grid">' + '<canvas></canvas>'.repeat(n) + '</div>'; };
const rel = function (tr) { return tr.t.map(function (v) { return v - tr.t[0]; }); };

const VIEWS = {
  q1: {
    html: function (r) {
      var trips = r.rows.filter(function (x) { return x.trip; }), run = r.rows.filter(function (x) { return !x.trip; }), over = run.filter(function (x) { return x.index >= 1; });
      var name = function (x) { return 'IDV(' + x.id + '), ' + (/^[A-Z][a-z]/.test(x.name) ? x.name.charAt(0).toLowerCase() + x.name.slice(1) : x.name); };
      var ans = trips.length ? (trips.length === 1 ? name(trips[0]) + ', shuts the plant down after ' + hm(trips[0].tTrip) + '.' : trips.length + ' disturbances shut the plant down: ' + trips.map(function (x) { return 'IDV(' + x.id + ') after ' + hm(x.tTrip); }).join(', ') + '.') : 'No disturbance shuts the plant down within ' + r.hours + ' h.';
      ans += run.length ? ' Of the others, the largest impact is that of ' + name(run[0]) + ': index ' + fx(run[0].index, 2) + ', through the ' + run[0].driver + '.' : '';
      var cost = run.slice().sort(function (a, b) { return Math.abs(b.dCost) - Math.abs(a.dCost); })[0], gq = run.slice().sort(function (a, b) { return b.dG - a.dG; })[0];
      return '<h3 class="cs-ans">' + ans + '</h3>' +
        tiles([[trips.length + ' of ' + r.rows.length, 'disturbances that shut the plant down'], [over.length + ' of ' + run.length, 'of the others exceed a limit (index ≥ 1)'],
          [cost ? sg(cost.dCost, 1) + ' $/h' : '–', cost ? 'largest change of operating cost: IDV(' + cost.id + ')' : ''], [gq ? fx(gq.dG, 2) + ' mol %' : '–', gq ? 'largest deviation of product G: IDV(' + gq.id + ')' : '']]) + charts(2) +
        table(['Rank', 'Disturbance', 'Type', 'Shutdown', 'Operating cost [$/h]', 'Cost change', 'Product G: largest deviation [mol %]', 'Reactor pressure: maximum [kPa]', 'Impact index'],
          r.rows.map(function (x, i) { return [i + 1, 'IDV(' + x.id + ') ' + x.name, x.type, x.trip ? 'after ' + hm(x.tTrip) + ': ' + x.trip : 'no', fx(r.cost0 + x.dCost, 1), sg(x.dCostPct, 1) + ' %', fx(x.dG, 2), fx(x.Pmax, 0), x.trip ? '–' : fx(x.index, 2)]; }),
          r.rows.map(function (x) { return x.trip ? 'trip' : ''; })) +
        '<p class="cs-note">Each disturbance is active alone from time zero for ' + r.hours + ' h (or until the shutdown), at the base case with the control structure and tunings of the base case, and measurement noise off. Operating cost is the mean over the run; the base case without disturbance costs ' + fx(r.cost0, 1) + ' $/h. ' +
        'Ranking: disturbances that shut the plant down come first, the earliest first. The others are ranked by an impact index, the largest of three ratios: change of the mean operating cost over ' + Math.round(100 * LIM.cost) + ' % of the base cost; largest deviation of product G over ' + LIM.G + ' mol % (its alarm band); largest rise of the reactor pressure over ' + fx(LIM.Palarm - r.Psp, 0) + ' kPa (the distance from the set-point to the high alarm at ' + LIM.Palarm + ' kPa). An index of 1 or more means that one of these limits is reached. ' +
        'The random disturbances, IDV(8) to IDV(12), and the drift IDV(13) follow one fixed sequence of random numbers; another sequence gives other values. The magnitudes of the disturbances are those chosen for this twin.</p>';
    },
    draw: function (r, cv) {
      var run = r.rows.filter(function (x) { return !x.trip; });
      bars(cv[0], { title: 'Impact index of the disturbances that do not shut the plant down', unit: 'index (1 = a limit is reached)', mark: 1, rows: run.map(function (x) { return { label: 'IDV(' + x.id + ') ' + x.name, v: x.index, text: fx(x.index, 2), color: x.index >= 1 ? COL[0] : '#9a9b9d' }; }) });
      var top = r.rows.slice(0, 4);
      lines(cv[1], { title: 'Reactor pressure for the four disturbances ranked first', unit: 'kPa', tmax: r.hours, marks: [{ y: LIM.Ptrip, label: 'shutdown 3000 kPa', color: COL[0], fit: top.some(function (x) { return x.trip; }) }, { y: LIM.Palarm, label: 'high alarm', color: COL[3] }],
        series: top.map(function (x, i) { return { name: 'IDV(' + x.id + ')', color: COL[i], t: rel(x.tr), y: x.tr.P, end: x.trip ? 'shutdown' : '' }; }).concat([{ name: 'no disturbance', color: '#9a9b9d', t: rel(r.ref), y: r.ref.P, dash: [3, 3] }]) });
    },
  },
  q2: {
    html: function (r) {
      var ok = r.rows.filter(function (x) { return !x.trip && x.tF != null; }), ts = ok.map(function (x) { return x.tF; }), bad = r.rows.filter(function (x) { return x.trip; }), slow = r.rows.filter(function (x) { return !x.trip && x.tF == null; });
      var ans = ok.length ? 'The product flow settles at the new rate in ' + (ok.length > 1 ? hm(Math.min.apply(null, ts)) + ' to ' + hm(Math.max.apply(null, ts)) : hm(ts[0])) + ' (steps of ' + ok.map(function (x) { return sg(x.step, 1); }).join(', ') + ' %).' : 'No step settles within ' + r.hours + ' h.';
      if (bad.length) ans += ' The step of ' + bad.map(function (x) { return sg(x.step, 1) + ' %'; }).join(' and ') + ' shuts the plant down.';
      if (slow.length) ans += ' The step of ' + slow.map(function (x) { return sg(x.step, 1) + ' %'; }).join(' and ') + ' does not settle within ' + r.hours + ' h.';
      var w = r.rows.slice().sort(function (a, b) { return b.dG - a.dG; })[0], pm = r.rows.slice().sort(function (a, b) { return b.Pmax - a.Pmax; })[0];
      var t90 = r.rows.filter(function (x) { return x.t90 != null; }).map(function (x) { return x.t90; });
      return '<h3 class="cs-ans">' + ans + '</h3>' +
        tiles([[ok.length ? hm(Math.max.apply(null, ts)) : '–', 'longest settling time of the product flow'], [t90.length ? hm(Math.max.apply(null, t90)) : '–', 'longest time to 90 % of the change'],
          [fx(w.dG, 2) + ' mol %', 'largest upset of product G (step ' + sg(w.step, 1) + ' %)'], [fx(pm.Pmax, 0) + ' kPa', 'highest reactor pressure (step ' + sg(pm.step, 1) + ' %)']]) + charts(2) +
        table(['Step of the set-point', 'Production [m³/h]', 'Time to 90 % of the change', 'Product flow settled after', 'Product G within ±0.5 mol % after', 'Reactor pressure within ±10 kPa after', 'Product G: largest deviation [mol %]', 'Reactor pressure: min – max [kPa]'],
          r.rows.map(function (x) { return [sg(x.step, 1) + ' %', fx(x.F0, 2) + ' → ' + fx(x.F1, 2), hm(x.t90), x.trip ? 'shutdown after ' + hm(x.tTrip) : x.tF == null ? 'not within ' + r.hours + ' h' : hm(x.tF), x.trip ? '–' : x.tG == null ? 'not within ' + r.hours + ' h' : hm(x.tG), x.trip ? '–' : x.tP == null ? 'not within ' + r.hours + ' h' : hm(x.tP), fx(x.dG, 2), fx(x.Pmin, 0) + ' – ' + fx(x.Pmax, 0)]; }),
          r.rows.map(function (x) { return x.trip ? 'trip' : ''; })) +
        '<p class="cs-note">The set-point of the production controller FC-111 (stripper product flow, stream 11) is stepped at time zero from the base case; the other set-points stay, so the product mix G/H is held by AC-140. Runs of ' + r.hours + ' h, base-case control structure and tunings, measurement noise off. ' +
        'Settled means: the product flow stays within ±2 % of the new set-point until the end of the run. The times for product G and reactor pressure are the times after which they stay within the stated band of their set-points. A time of 0 min means that the variable never left the band.</p>';
    },
    draw: function (r, cv) {
      lines(cv[0], { title: 'Product flow (stream 11) after the step of the set-point', unit: 'm³/h', tmax: r.hours, series: r.rows.map(function (x, i) { return { name: sg(x.step, 1) + ' %', color: COL[i], t: rel(x.tr), y: x.tr.F, end: x.trip ? 'shutdown' : '' }; }) });
      lines(cv[1], { title: 'Product G during the change', unit: 'mol %', tmax: r.hours, marks: [{ y: r.Gsp + 0.5, label: 'set-point ± 0.5', color: '#646569', fit: true }, { y: r.Gsp - 0.5, label: '', color: '#646569', fit: true }], series: r.rows.map(function (x, i) { return { name: sg(x.step, 1) + ' %', color: COL[i], t: rel(x.tr), y: x.tr.G }; }) });
    },
  },
  q3: {
    html: function (r) {
      var last = r.rows[r.rows.length - 1], b = r.rows[0];
      var why = function (x) { return x.trip ? 'the plant shuts down after ' + hm(x.tTrip) : x.Pmax >= LIM.Palarm ? 'the reactor pressure reaches the high alarm' : 'the temperature error is ' + fx(x.iaeT / Math.max(b.iaeT, 1e-9), 1) + ' times that without latency'; };
      var ans = r.tolerable === null ? 'The criterion fails even without latency: ' + why(b) + '.' : r.tolerable === last.delay ? 'A latency of up to ' + last.delay + ' s (the largest tested) is tolerable.' : 'A latency of up to ' + r.tolerable + ' s is tolerable; at ' + r.next.delay + ' s ' + why(r.next) + '.';
      var w = r.rows.slice().sort(function (a, b2) { return b2.dT - a.dT; })[0];
      return '<h3 class="cs-ans">' + ans + '</h3>' +
        tiles([[r.tolerable === null ? '–' : r.tolerable + ' s', 'largest tolerable latency tested'], [fx(b.dT, 2) + ' °C', 'largest temperature deviation, no latency'], [fx(w.dT, 2) + ' °C', 'largest temperature deviation (latency ' + w.delay + ' s)'], [r.rows.filter(function (x) { return x.trip; }).length + ' of ' + r.rows.length, 'runs that end in a shutdown']]) + charts(2) +
        table(['Latency [s]', 'Shutdown', 'Reactor temperature: integral of the absolute error [°C·h]', 'Relative to no latency', 'Reactor temperature: largest deviation [°C]', 'Reactor pressure: maximum [kPa]', 'Product G: largest deviation [mol %]', 'Operating cost [$/h]'],
          r.rows.map(function (x) { return [x.delay, x.trip ? 'after ' + hm(x.tTrip) + ': ' + x.trip : 'no', fx(x.iaeT, 3), '×' + fx(x.iaeT / Math.max(b.iaeT, 1e-9), 2), fx(x.dT, 2), fx(x.Pmax, 0), fx(x.dG, 2), fx(x.cost, 1)]; }),
          r.rows.map(function (x) { return x.trip ? 'trip' : ''; })) +
        '<p class="cs-note">Test: IDV(' + r.idv.id + '), a step of +5 °C in the ' + r.idv.name.charAt(0).toLowerCase() + r.idv.name.slice(1) + ', from time zero for ' + r.hours + ' h (or until the shutdown). Every measurement reaches the controllers and the alarms late by the latency; no packets are lost; the shutdown interlocks read the plant directly. Base-case control structure and tunings, measurement noise off. ' +
        'Tolerable means: no shutdown, reactor pressure below the high alarm (' + LIM.Palarm + ' kPa), and an integral of the absolute error of the reactor temperature of not more than twice that without latency. The integral for an interrupted run covers only the time until the shutdown. The answer holds for this disturbance and these tunings.</p>';
    },
    draw: function (r, cv) {
      var s = function (key) { return r.rows.map(function (x, i) { return { name: x.delay + ' s', color: COL[i], t: rel(x.tr), y: x.tr[key], end: x.trip ? 'shutdown' : '' }; }); };
      lines(cv[0], { title: 'Reactor temperature with latency in the network', unit: '°C', tmax: r.hours, marks: [{ y: r.Tsp, label: 'set-point', color: '#646569' }], series: s('TR') });
      lines(cv[1], { title: 'Reactor pressure with latency in the network', unit: 'kPa', tmax: r.hours, marks: [{ y: LIM.Palarm, label: 'high alarm', color: COL[3] }, { y: LIM.Ptrip, label: 'shutdown 3000 kPa', color: COL[0] }], series: s('P') });
    },
  },
  q4: {
    html: function (r) {
      var faults = r.test.filter(function (x) { return x.fault !== 'none'; }), missed = faults.filter(function (x) { return x.s.tDet === null; }), c = r.cfg;
      var ans = 'The PCA baseline detects ' + r.nDet + ' of ' + r.nFault + ' anomalies' + (r.nDet ? ', with a median delay of ' + hm(r.medianDelay) : '') + ', and flags ' + fx(100 * r.far, 1) + ' % of the samples of normal operation.' +
        (missed.length ? ' Not detected: ' + missed.map(function (x) { return x.fault; }).join(', ') + '.' : '');
      var sel = r.sel || (faults.filter(function (x) { return x.s.tDet !== null; }).sort(function (a, b) { return b.s.delay - a.s.delay; })[0] || r.test[0]).run;
      r.sel = sel;
      return '<h3 class="cs-ans">' + ans + '</h3>' +
        tiles([[r.nDet + ' of ' + r.nFault, 'anomalies detected (detection rate ' + fx(100 * r.rate, 0) + ' %)'], [hm(r.medianDelay) + ' · ' + hm(r.meanDelay), 'detection delay: median · mean'], [fx(100 * r.far, 2) + ' %', 'false-alarm rate (' + r.nNormal + ' samples of normal operation)'], [String(r.falseDet), 'test runs with an alarm during normal operation']]) +
        '<div class="cs-dl"><b>Data set</b> <button data-fd="' + FILES.train + '">Training data (normal)</button><button data-fd="' + FILES.blind + '">Test data (blind)</button><button data-fd="' + FILES.truth + '">Answers (ground truth)</button><button data-fd="' + FILES.hidden + '">Hidden states</button><button data-fd="' + FILES.labelled + '">Test data (labelled)</button><button data-fd="' + FILES.readme + '">Read me</button>' +
        '<span>The blind file contains the test runs without any label, so you can try to find the anomalies yourself. The answer file lists, for every run, the anomaly, its class, what was changed, its magnitude, its onset time and the random seed. The hidden-states file gives, for every sample of the test runs, what the control system does not see: the true catalyst activity and coil heat-transfer factor, the state of the network, and the value of every measured quantity without sensor fault and noise. The read-me file describes every column, the settings and the metrics.</span></div>' +
        table(['Class', 'Runs', 'Detected', 'Median detection delay', 'Not detected'], r.byClass.map(function (b) { return [b.kind, b.n, b.nDet + ' of ' + b.n, b.nDet ? hm(b.medianDelay) : '–', b.missed.join(', ') || '–']; })) +
        '<div class="cs-pick">Statistics of run <select id="fdRun">' + r.test.map(function (x) { return '<option value="' + x.run + '"' + (x.run === sel ? ' selected' : '') + '>' + x.run + ' · ' + (x.fault === 'none' ? 'normal operation' : x.fault + ' · ' + x.name) + '</option>'; }).join('') + '</select></div>' + charts(2) +
        table(['Run', 'Anomaly', 'Class', 'What was changed', 'Detected', 'Detection delay', 'Alarm during normal operation', 'Shutdown'],
          r.test.map(function (x) { return [x.run, x.fault === 'none' ? 'none' : x.fault + ' ' + x.name, x.kind, x.what, x.fault === 'none' ? '–' : x.s.tDet === null ? 'NO' : 'yes', x.s.delay === null ? '–' : hm(x.s.delay), x.s.tFalse === null ? 'no' : 'at ' + hm(x.s.tFalse), x.trip ? 'after ' + hm(x.end) : 'no']; }),
          r.test.map(function (x) { return x.fault !== 'none' && x.s.tDet === null ? 'trip' : ''; })) +
        '<p class="cs-note">Data set: one normal run of ' + c.trainHours + ' h for training (' + r.train[0].rows.length + ' samples) and ' + r.test.length + ' test runs of ' + c.testHours + ' h (' + Math.round(c.testHours * 3600 / c.sampleS) + ' samples each): ' + r.byClass.map(function (b) { return b.n + ' with ' + (b.kind === 'combination' ? 'a combination' : b.kind === 'equipment degradation' ? 'an equipment degradation' : 'a ' + b.kind); }).join(', ') + ', and ' + (r.test.length - r.nFault) + ' normal. An anomaly starts at ' + c.onset + ' h and stays; in a combination a second one is added at ' + c.onset2 + ' h. One sample every ' + c.sampleS / 60 + ' min of the 41 measurements as the control system receives them (with sensor noise, analyzer delays and, in the runs with a network fault, latency or packet loss) and the 12 controller outputs. Every run starts from normal operation with noise, not from the exact steady state (the read-me file says how). Random seed ' + c.seed + ': running the case study again gives the same data. ' +
        'Baseline: principal component analysis of the scaled training data (' + r.mdl.keep.length + ' variables that vary; ' + r.mdl.a + ' components explain ' + fx(100 * r.mdl.explained, 1) + ' % of the variance, the smallest number that reaches ' + Math.round(100 * c.varFrac) + ' %). Two statistics are monitored: Hotelling’s T² (distance inside the model) and SPE, also called Q (squared distance from the model). The limit of each is its ' + Math.round(100 * c.level) + ' % quantile over the training data (T² ' + fx(r.mdl.T2lim, 2) + ', SPE ' + fx(r.mdl.Qlim, 2) + '). A sample is flagged when either statistic is above its limit; an alarm is raised at the third of ' + c.consec + ' consecutive flagged samples, so the shortest possible detection delay is ' + c.consec * c.sampleS / 60 + ' min. ' +
        'Detection delay is the time of the first alarm after the onset minus the onset time. The false-alarm rate is the fraction of flagged samples during normal operation in the test runs (the normal runs and the time before each onset); with a ' + Math.round(100 * c.level) + ' % limit on each of two statistics a rate of about 1 to 2 % is expected if test and training data behave alike. ' +
        'An anomaly that hardly changes the measurements cannot be detected from them; this is reported as not detected. A network fault changes when the data arrive, not the plant: if the control loops still hold the plant, the samples look normal. ' +
        'The data come from the reduced-order model of this twin. They are not comparable number for number with the classical Tennessee Eastman data sets, which were generated with the original code of Downs &amp; Vogel (1993), and nothing here is an established benchmark.</p>';
    },
    draw: function (r, cv) {
      var x = r.test.find(function (t) { return t.run === r.sel; }) || r.test[0], t = x.s.t, lg = function (a, lim) { return a.map(function (v) { return Math.log10(Math.max(v, 1e-6) / lim); }); };
      var vl = x.fault === 'none' ? [] : x.onsets.map(function (o, m) { return { t: o, label: m ? 'second anomaly' : 'anomaly starts', color: '#282728' }; }); if (x.s.tDet !== null) vl.push({ t: x.s.tDet, label: 'alarm', color: COL[0] });
      lines(cv[0], { title: 'Run ' + x.run + ': Hotelling T² relative to its limit', unit: 'log₁₀ (T² / limit)', tmax: r.cfg.testHours, marks: [{ y: 0, label: 'limit', color: COL[0], fit: true }], vlines: vl, series: [{ name: 'T²', color: COL[1], t: t, y: lg(x.s.T2, r.mdl.T2lim), w: 1.5 }] });
      lines(cv[1], { title: 'Run ' + x.run + ': SPE (Q) relative to its limit', unit: 'log₁₀ (SPE / limit)', tmax: r.cfg.testHours, marks: [{ y: 0, label: 'limit', color: COL[0], fit: true }], vlines: vl, series: [{ name: 'SPE', color: COL[2], t: t, y: lg(x.s.Q, r.mdl.Qlim), w: 1.5 }] });
    },
  },
};


// ------------------------------------------------------------------ page
const cs = { active: null, busy: false, res: {} };
const EMPTY = '<p class="cs-empty">Choose a question and press Run. Each case study runs new simulations of the plant with its sensors, network and control system, on copies that start at the base-case steady state, and reports the answer with the numbers behind it. The plant that is running in the 3D view is not affected.</p>';
function list() {
  $('csList').innerHTML = CASES.map(function (c, i) { return '<div class="cs-card' + (c.id === cs.active ? ' on' : '') + '" data-case="' + c.id + '"><div class="cs-q"><b>Q' + (i + 1) + '</b> ' + c.q + '</div><div class="cs-how">' + c.how + '</div>' +
    '<div class="cs-btn"><button data-run="' + c.id + '"' + (cs.busy ? ' disabled' : '') + '>' + (cs.res[c.id] ? 'Run again' : 'Run') + '</button>' + (cs.res[c.id] ? '<span class="cs-done">answered</span>' : '') + '</div></div>'; }).join('') + NBHTML;
}
const NBHTML = '<div class="cs-nb"><b>The model as a notebook</b><p>The equations and parameter values of this twin and the four questions, as a Jupyter notebook that solves the balances with an optimization modeling tool. The values are copied from the twin when you press a button. Question 4 in the notebooks reads the data files that it offers for download. Both notebooks were run from start to end and compared with this page; the User Guide lists the differences, which come from the different integration method.</p><button data-nb="py">Pyomo (Python)</button><button data-nb="jl">JuMP (Julia)</button></div>';
function show(id) { var i = CASES.findIndex(function (c) { return c.id === id; }), el = $('csBody'); el.innerHTML = '<div class="cs-head"><b>Q' + (i + 1) + '</b> ' + CASES[i].q + '</div>' + VIEWS[id].html(cs.res[id]); VIEWS[id].draw(cs.res[id], [].slice.call(el.querySelectorAll('canvas'))); el.scrollTop = 0; }
async function runCase(id) {
  if (cs.busy) return;
  var c = CASES.find(function (x) { return x.id === id; }), n = CASES.indexOf(c) + 1;
  cs.busy = true; cs.active = id; list();
  $('csBody').innerHTML = '<div class="cs-head"><b>Q' + n + '</b> ' + c.q + '</div><p class="cs-empty">Running the simulations… <span id="csPct">0</span> %</p><div class="cs-bar"><i id="csBarI"></i></div>';
  await new Promise(function (r) { setTimeout(r, 30); });
  try {
    var t0 = performance.now();
    cs.res[id] = await c.run({ hours: c.hours }, function (f) { var p = $('csPct'); if (p) { p.textContent = Math.round(100 * f); $('csBarI').style.width = 100 * f + '%'; } });
    cs.res[id].wall = (performance.now() - t0) / 1000; if (id === 'q4') cs.files = null;
    show(id);
  } catch (err) { $('csBody').innerHTML = '<p class="cs-empty">The case study failed: ' + String(err && err.message || err) + '</p>'; console.error(err); }
  cs.busy = false; list();
}
function toggle(on) {
  var el = $('csPanel'); on = on === undefined ? el.hidden : on; el.hidden = !on; $('btnCase').classList.toggle('on', on);
  if (on) { ['guideClose', 'eqClose', 'labClose'].forEach(function (b) { var p = $(b).closest('[id$="Panel"]'); if (p && !p.hidden) $(b).click(); }); list(); if (cs.active && cs.res[cs.active] && !cs.busy) show(cs.active); else if (!cs.busy) $('csBody').innerHTML = EMPTY; }
}

let INIT = null, COST = null;
// init: the initial state of the plant (init.json); opCost and COST: the cost function and its coefficients (main.js)
export function initCases({ init, opCost, COST: c }) {
  INIT = init; COST = c; configure(init, opCost);
  $('btnCase').addEventListener('click', function () { toggle(); }); $('csClose').addEventListener('click', function () { toggle(false); });
  ['btnGuide', 'btnEq', 'btnLab', 'btnDT'].forEach(function (b) { $(b).addEventListener('click', function () { toggle(false); }, true); });
  $('csList').addEventListener('click', function (e) {
    var nb = e.target.closest('[data-nb]'), run = e.target.closest('[data-run]'), card = e.target.closest('[data-case]');
    if (nb) return saveText(notebookName(nb.dataset.nb), JSON.stringify(buildNotebook(nb.dataset.nb, INIT, COST), null, 1), 'application/x-ipynb+json');
    if (run) return runCase(run.dataset.run);
    if (card && !cs.busy && cs.res[card.dataset.case]) { cs.active = card.dataset.case; list(); show(cs.active); }
  });
  $('csBody').addEventListener('click', function (e) { var b = e.target.closest('[data-fd]'); if (!b || !cs.res.q4) return; cs.files = cs.files || fdFiles(cs.res.q4); saveText(b.dataset.fd, cs.files[b.dataset.fd], /csv$/.test(b.dataset.fd) ? 'text/csv' : 'text/plain'); });
  $('csBody').addEventListener('change', function (e) { if (e.target.id !== 'fdRun' || !cs.res.q4) return; cs.res.q4.sel = e.target.value; VIEWS.q4.draw(cs.res.q4, [].slice.call($('csBody').querySelectorAll('canvas'))); });
  window.addEventListener('resize', function () { if (!$('csPanel').hidden && cs.active && cs.res[cs.active] && !cs.busy) VIEWS[cs.active].draw(cs.res[cs.active], [].slice.call($('csBody').querySelectorAll('canvas'))); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('csPanel').hidden) { toggle(false); e.stopPropagation(); } }, true);
  return { CASES, run: runCase, state: cs, toggle, files: () => fdFiles(cs.res.q4), notebook: (kind) => buildNotebook(kind, INIT, COST) };
}
