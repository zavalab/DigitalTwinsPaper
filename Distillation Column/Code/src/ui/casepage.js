// Case studies page: turns the numbers of casestudies.js into an answer in words, a table and charts.
import { CASES, BAND, SETTLE_H, RUN_MIN, SEED, FD_FILES } from '../casestudies.js';

const FONT = 'Inter, system-ui, sans-serif', INK = '#111820', MUTED = '#5d6875', GRID = '#e3e8ee';
const COL = ['#c5050c', '#1f6fd1', '#1f8a4c', '#b26a00', '#6a3fc0'];
const f = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '–'), sign = (v, d = 1) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(d);
const mins = (v) => (v === null || v === undefined ? 'not within the run' : v === 0 ? 'stays inside' : `${Math.round(v)} min`);

export function listHTML(active, done, busy) {
  return CASES.map((c, i) => `<div class="cs-card${c.id === active ? ' on' : ''}" data-case="${c.id}">
    <div class="cs-q"><b>Q${i + 1}</b> ${c.q}</div><div class="cs-how">${c.how}</div>
    <div class="cs-btn"><button data-run="${c.id}" ${busy ? 'disabled' : ''}>${done.has(c.id) ? 'Run again' : 'Run'}</button>
      ${done.has(c.id) ? '<span class="cs-done">answered</span>' : ''}</div></div>`).join('');
}

// line chart: series [{ name, color, pts: [[x, y]], dash, width }], optional hband [lo, hi] and vline x
function lines(cv, { title, unit, series, hband, vline = 0, xlab = 'minutes after the change', ymin, ymax, log, small }) {
  const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
  const tr = (v) => (log ? Math.log10(Math.max(v, 1e-6)) : v);
  const all = series.flatMap((s) => s.pts), xs = all.map((p) => p[0]), ys = all.map((p) => tr(p[1])).filter(Number.isFinite);
  if (hband) ys.push(tr(hband[0]), tr(hband[1]));
  let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = ymin ?? Math.min(...ys), y1 = ymax ?? Math.max(...ys);
  if (!(y1 > y0)) { y0 -= 0.5; y1 += 0.5; } const pad = 0.08 * (y1 - y0); if (ymin === undefined) y0 -= pad; if (ymax === undefined) y1 += pad;
  const L = 52, Rm = 12, T = small ? 40 : 44, B = 30, X = (v) => L + (w - L - Rm) * (v - x0) / (x1 - x0), Y = (v) => T + (h - T - B) * (1 - (tr(v) - y0) / (y1 - y0));
  g.textBaseline = 'alphabetic'; g.textAlign = 'left'; g.fillStyle = INK; g.font = `600 12.5px ${FONT}`; g.fillText(title, 10, 17);
  g.font = `11px ${FONT}`; let lx = 10;
  for (const s of series) { if (!s.name) continue; g.strokeStyle = s.color; g.lineWidth = 2; g.setLineDash(s.dash || []); g.beginPath(); g.moveTo(lx, 31); g.lineTo(lx + 16, 31); g.stroke(); g.setLineDash([]); g.fillStyle = MUTED; g.fillText(s.name, lx + 20, 35); lx += 32 + g.measureText(s.name).width; }
  g.strokeStyle = GRID; g.lineWidth = 1; g.fillStyle = MUTED; g.font = `10.5px ${FONT}`;
  for (let k = 0; k <= 4; k++) { const v = y0 + (y1 - y0) * k / 4, y = T + (h - T - B) * (1 - k / 4); g.beginPath(); g.moveTo(L, y + 0.5); g.lineTo(w - Rm, y + 0.5); g.stroke(); g.textAlign = 'right'; const val = log ? 10 ** v : v; g.fillText(Math.abs(val) < 1 ? val.toPrecision(2) : val.toFixed(Math.abs(y1 - y0) < 5 ? 2 : 1), L - 6, y + 3.5); }
  const stepX = (x1 - x0) > 120 ? 30 : (x1 - x0) > 20 ? 10 : 1;
  g.textAlign = 'center'; for (let v = Math.ceil(x0 / stepX) * stepX; v <= x1 + 1e-9; v += stepX) g.fillText(String(v), X(v), h - B + 14);
  g.textAlign = 'left'; g.fillText(xlab, L, h - 4); g.textAlign = 'right'; g.fillText(unit, w - Rm, T - 6);
  if (hband) { g.fillStyle = 'rgba(31,138,76,0.10)'; g.fillRect(L, Y(hband[1]), w - L - Rm, Y(hband[0]) - Y(hband[1])); }
  if (vline !== null && vline >= x0 && vline <= x1) { g.strokeStyle = '#9aa5b1'; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(X(vline), T); g.lineTo(X(vline), h - B); g.stroke(); g.setLineDash([]); }
  g.save(); g.beginPath(); g.rect(L, T - 2, w - L - Rm, h - T - B + 4); g.clip();
  for (const s of series) { g.strokeStyle = s.color; g.lineWidth = s.width || 1.8; g.setLineDash(s.dash || []); g.beginPath(); let on = false; for (const [x, y] of s.pts) { if (!Number.isFinite(y)) { on = false; continue; } if (on) g.lineTo(X(x), Y(y)); else { g.moveTo(X(x), Y(y)); on = true; } } g.stroke(); if (s.dots) { g.fillStyle = s.color; for (const [x, y] of s.pts) { g.beginPath(); g.arc(X(x), Y(y), 2.6, 0, 6.3); g.fill(); } } }
  g.restore(); g.setLineDash([]);
}
// horizontal bars: rows [{ label, v, color }]
function bars(cv, { title, unit, rows, digits = 2 }) {
  const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
  g.textBaseline = 'alphabetic'; g.textAlign = 'left'; g.fillStyle = INK; g.font = `600 12.5px ${FONT}`; g.fillText(title, 10, 17);
  g.font = `11px ${FONT}`;
  const top = 28, lw = Math.max(...rows.map((r) => g.measureText(r.label).width)) + 18, max = Math.max(...rows.map((r) => r.v)) || 1, pw = w - lw - 60, rh = (h - top - 20) / rows.length, bh = Math.min(14, rh - 4);
  rows.forEach((r, i) => {
    const y = top + i * rh + (rh - bh) / 2, bw = Math.max(1, pw * r.v / max);
    g.fillStyle = MUTED; g.textAlign = 'right'; g.font = `11px ${FONT}`; g.fillText(r.label, lw - 8, y + bh - 3);
    g.fillStyle = r.color; g.beginPath(); g.roundRect(lw, y, bw, bh, [0, 3, 3, 0]); g.fill();
    g.fillStyle = INK; g.textAlign = 'left'; g.font = '600 10.5px ui-monospace, Menlo, monospace'; g.fillText(r.v.toFixed(digits), lw + bw + 5, y + bh - 3);
  });
  g.fillStyle = MUTED; g.textAlign = 'left'; g.font = `10.5px ${FONT}`; g.fillText(unit, lw, h - 5);
}

const tiles = (list) => `<div class="cs-tiles">${list.map(([v, l]) => `<div><b>${v}</b><span>${l}</span></div>`).join('')}</div>`;
const table = (head, rows) => `<table class="cs-t"><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>`;
const charts = (n, cls = 'c2') => `<div class="cs-grid ${cls}">${'<canvas></canvas>'.repeat(n)}</div>`;
const note = (t) => `<p class="cs-note">${t}</p>`;
const SETUP = `Every run starts from the same baseline: the column on screen at its default operating point with the default sensors and information flow, settled for ${SETTLE_H} h with the MPC in control. The change is made 5 min into the run and ${RUN_MIN} min are simulated after it. All values are true plant values (not sensor readings) unless stated. Sensor noise, weather and network jitter use seeded random numbers (seed ${SEED}), so a run gives the same numbers every time in the same browser.`;

const VIEWS = {
  q1: {
    html: (r) => {
      const up = r.rows.filter((x) => x.step > 0 && x.settle !== null), main = r.rows.find((x) => x.step === 1) || r.rows[0], stuck = r.rows.filter((x) => x.settle === null);
      const head = up.length ? `About ${up.map((x) => `${Math.round(x.settle)} min for ${sign(x.step)} % ABV`).join(' and ')}.` : 'The new set-points were not reached within the run.';
      const why = stuck.map((x) => `The step of ${sign(x.step)} % ABV was not completed in ${RUN_MIN} min: the distillate ended at ${f(x.Dend, 2)} % ABV for a set-point of ${f(x.sp, 1)}. ${x.Q1 <= r.qmin + 0.05 ? `The reboiler duty ended at ${f(x.Q1, 2)} kW, which is the lower limit of the MPC (${f(r.qmin, 1)} kW), so the controller could not go further.` : x.Q1 >= r.qmax - 0.05 ? `The reboiler duty ended at its upper limit (${f(r.qmax, 1)} kW).` : ''}`).join(' ');
      return `<h3 class="cs-ans">${head}</h3>
      ${tiles(r.rows.map((x) => [mins(x.settle), `to stay within ±${r.band} % ABV after a step of ${sign(x.step)} % ABV`]).concat([[`${f(main.R0, 2)} → ${f(main.R1, 2)}`, `reflux ratio for the step of ${sign(main.step)} % ABV`], [`${f(main.Q0, 2)} → ${f(main.Q1, 2)} kW`, `reboiler duty for the step of ${sign(main.step)} % ABV`]]).slice(0, 5))}
      <p class="cs-p">${why} The time is set by the column itself (the reboiler holds most of the liquid), by the analysers, which report every 5 to 10 min and several minutes late, and by the limits on how far the MPC moves reflux and steam per cycle. Raising the purity takes more reflux and more steam; the bottoms composition moves while the column adjusts.</p>
      ${charts(4)}
      ${table(['Step, % ABV', 'Set-point', 'Start', 'Time to reach 90 % of the step', `Time to stay within ±${r.band}`, 'End (last 30 min)', 'Reflux ratio', 'Duty, kW', 'Bottoms, % ABV (start → end, peak)'],
        r.rows.map((x) => [sign(x.step), f(x.sp, 1), f(x.D0, 2), x.t90 === null ? 'not reached' : `${Math.round(x.t90)} min`, mins(x.settle), f(x.Dend, 2), `${f(x.R0, 2)} → ${f(x.R1, 2)}`, `${f(x.Q0, 2)} → ${f(x.Q1, 2)}`, `${f(x.B0, 3)} → ${f(x.B1, 3)}, ${f(x.Bmax, 3)}`]))}
      ${note(`Criterion: the time after which the true distillate strength stays within ±${r.band} % ABV of the new set-point until the end of the run. ${SETUP}`)}`;
    },
    draw: (r, cv) => {
      const main = r.rows.find((x) => x.step === 1) || r.rows[0];
      lines(cv[0], { title: 'Distillate strength, true plant value', unit: '% ABV', series: r.rows.flatMap((x, i) => [{ name: `${sign(x.step)} % ABV`, color: COL[i], pts: x.rec.map((p) => [p.t, p.D]) }, { color: COL[i], dash: [5, 4], width: 1, pts: x.rec.map((p) => [p.t, p.spD]) }]) });
      lines(cv[1], { title: `Step of ${sign(main.step)} % ABV: plant, set-point and what the twin sees`, unit: '% ABV', hband: [main.sp - r.band, main.sp + r.band], series: [{ name: 'true plant', color: COL[0], pts: main.rec.map((p) => [p.t, p.D]) }, { name: 'twin estimate', color: COL[1], pts: main.rec.map((p) => [p.t, p.estD]) }, { name: 'set-point', color: '#6b7682', dash: [5, 4], width: 1.2, pts: main.rec.map((p) => [p.t, p.spD]) }] });
      lines(cv[2], { title: 'Reflux ratio chosen by the MPC', unit: '–', series: r.rows.map((x, i) => ({ name: `${sign(x.step)} % ABV`, color: COL[i], pts: x.rec.map((p) => [p.t, p.R]) })) });
      lines(cv[3], { title: 'Reboiler duty (after the steam-valve lag)', unit: 'kW', series: r.rows.map((x, i) => ({ name: `${sign(x.step)} % ABV`, color: COL[i], pts: x.rec.map((p) => [p.t, p.Q]) })) });
    },
  },
  q2: {
    html: (r) => {
      const m = r.rows[0], o = r.rows[1];
      return `<h3 class="cs-ans">With the twin in control the distillate moves by at most ${f(m.devMax, 2)} % ABV and ${m.settle === null ? 'is still outside the band at the end of the run' : m.settle === 0 ? 'never leaves the band' : `is back within ±${r.band} % ABV after ${Math.round(m.settle)} min`}. With fixed inputs it ends ${f(Math.abs(o.Dend - r.sp[0]), 1)} % ABV ${o.Dend < r.sp[0] ? 'below' : 'above'} the set-point.</h3>
      ${tiles([[`${f(m.devMax, 2)} · ${f(o.devMax, 2)}`, 'largest distillate deviation, % ABV: MPC · fixed inputs'], [`${f(m.outMin, 0)} · ${f(o.outMin, 0)} min`, `time outside ±${r.band} % ABV: MPC · fixed inputs`],
        [`${f(m.R0, 2)} → ${f(m.R1, 2)}`, 'reflux ratio with the MPC'], [`${f(100 * m.zEnd, 1)} mol %`, `feed ethanol inferred by the MHE at the end (true value ${f(100 * r.z1, 1)})`]])}
      <p class="cs-p">The feed ethanol drops from ${f(100 * r.z0, 0)} to ${f(100 * r.z1, 0)} mol % and no sensor measures it. The MHE infers the change from tray temperatures, flows and the two analysers, and the MPC changes reflux ratio and reboiler duty to hold the distillate. With reflux ratio and duty held at their earlier values, less ethanol reaches the top and the distillate weakens.</p>
      ${charts(4)}
      ${table(['Run', 'Distillate start', 'Distillate end (last 30 min)', 'Largest deviation', `Time outside ±${r.band}`, 'Bottoms, % ABV (start → end)', 'Reflux ratio', 'Duty, kW', 'Inferred feed at the end, mol %'],
        r.rows.map((x) => [x.name, f(x.D0, 2), f(x.Dend, 2), f(x.devMax, 2), `${f(x.outMin, 0)} min`, `${f(x.B0, 3)} → ${f(x.Bend, 3)}`, `${f(x.R0, 2)} → ${f(x.R1, 2)}`, `${f(x.Q0, 2)} → ${f(x.Q1, 2)}`, f(100 * x.zEnd, 2)]))}
      ${note(`Set-points: distillate ${f(r.sp[0], 1)} % ABV, bottoms ${f(r.sp[1], 2)} % ABV. In the run with fixed inputs the sensors and the MHE keep working but the valves are not moved. ${SETUP}`)}`;
    },
    draw: (r, cv) => {
      const [m, o] = r.rows, S = (k) => [{ name: 'MPC in control', color: COL[0], pts: m.rec.map((p) => [p.t, p[k]]) }, { name: 'inputs held fixed', color: COL[1], pts: o.rec.map((p) => [p.t, p[k]]) }];
      lines(cv[0], { title: 'Distillate strength, true plant value', unit: '% ABV', hband: [r.sp[0] - r.band, r.sp[0] + r.band], series: S('D') });
      lines(cv[1], { title: 'Bottoms strength, true plant value (log scale)', unit: '% ABV', log: true, series: S('B').concat([{ name: 'set-point', color: '#6b7682', dash: [5, 4], width: 1.2, pts: m.rec.map((p) => [p.t, p.spB]) }]) });
      lines(cv[2], { title: 'Feed ethanol: true value and MHE estimate', unit: 'mole fraction', series: [{ name: 'true', color: '#6b7682', dash: [5, 4], pts: m.rec.map((p) => [p.t, p.zF]) }, { name: 'estimate, MPC run', color: COL[0], pts: m.rec.map((p) => [p.t, p.zFest]) }, { name: 'estimate, fixed inputs', color: COL[1], pts: o.rec.map((p) => [p.t, p.zFest]) }] });
      lines(cv[3], { title: 'Inputs in the MPC run', unit: 'R (–) and Q (kW)', series: [{ name: 'reflux ratio', color: COL[2], pts: m.rec.map((p) => [p.t, p.R]) }, { name: 'reboiler duty, kW', color: COL[3], pts: m.rec.map((p) => [p.t, p.Q]) }] });
    },
  },
  q3: {
    html: (r) => {
      const worst = r.stages.filter((s) => s.i > 0 && s.i < r.stages.length - 1).slice().sort((a, b) => b.rmse - a.rmse)[0], P = Object.fromEntries(r.pars.map((p) => [p.k, p]));
      return `<h3 class="cs-ans">To about ${f(r.unsensed.rmse, 1)} mol % ethanol on the trays without a sensor (${f(r.sensed.rmse, 1)} mol % on the trays with a thermometer). The 90 % band of the estimate contains the true value ${f(100 * r.all.cover, 0)} % of the time, so the band is ${r.all.cover < 0.8 ? 'too narrow' : r.all.cover > 0.97 ? 'wider than needed' : 'about right'}.</h3>
      ${tiles([[`${f(r.unsensed.rmse, 2)} mol %`, `RMS error, ${r.unsensed.n} trays without a sensor`], [`${f(r.sensed.rmse, 2)} mol %`, `RMS error, ${r.sensed.n} trays with a thermometer`], [`${f(100 * r.all.cover, 0)} %`, 'of true values inside the 90 % band (all stages)'], [`${worst.name}: ${f(worst.rmse, 2)} mol %`, 'largest RMS error on a tray']])}
      <p class="cs-p">The MHE estimates the ethanol mole fraction on every stage with a reduced model (constant molar overflow, one tray efficiency, constant holdups) and the sensors that exist: a thermometer on every second tray and in the reboiler, two flow meters and two analysers. The comparison uses ${r.cycles} estimation cycles during a set-point change of +1.0 % ABV. ${r.all.cover < 0.8 ? 'The band comes from the sensor noise and the arrival cost only. It does not include the difference between the reduced model and the plant, which is why it contains the truth less often than 90 %.' : ''} The MHE also estimates three parameters: boil-up efficiency η ${f(P.eta.est, 3)} (value computed from the plant ${f(P.eta.truth, 3)}), tray efficiency E ${f(P.E.est, 3)} (${f(P.E.truth, 3)}) and feed ethanol z<sub>F</sub> ${f(P.zF.est, 3)} (${f(P.zF.truth, 3)}).</p>
      ${charts(3, 'c3')}
      ${table(['Stage', 'Sensor', 'RMS error, mol % ethanol', 'Half-width of the 90 % band, mol %', 'True value inside the band'], r.stages.map((s) => [s.name, s.sensor, f(s.rmse, 3), f(s.half, 3), `${f(100 * s.cover, 0)} %`]))}
      ${table(['Parameter', 'Mean estimate', 'Mean value in the plant', 'RMS error', 'True value inside the 90 % band'], r.pars.map((p) => [{ eta: 'Boil-up efficiency η', E: 'Murphree tray efficiency E', zF: 'Feed ethanol z<sub>F</sub>' }[p.k], f(p.est, 4), f(p.truth, 4), f(p.rmse, 4), `${f(100 * p.cover, 0)} %`]))}
      ${note(`Criterion: root-mean-square difference between the MHE estimate and the true plant composition at the start of each estimation cycle, and the share of cycles in which the true value lies between the 5 % and 95 % quantiles of the 40 posterior draws. The plant values of η and E are computed from the detailed model (boil-up per unit duty, mean tray efficiency). ${SETUP}`)}`;
    },
    draw: (r, cv) => {
      const n = r.stages.length;
      bars(cv[0], { title: 'RMS error of the estimated composition', unit: 'mol % ethanol', rows: r.stages.map((s) => ({ label: s.name, v: s.rmse, color: s.sensor === 'none' ? COL[0] : COL[1] })), digits: 2 });
      if (r.profile) lines(cv[1], { title: 'Composition profile at the last cycle', unit: 'mol % ethanol', xlab: 'stage (0 = distillate, ' + (n - 1) + ' = reboiler)', vline: null,
        series: [{ name: 'true plant', color: '#111820', pts: r.profile.truth.map((v, i) => [i, 100 * v]), dots: true }, { name: 'MHE estimate', color: COL[0], pts: r.profile.est.map((v, i) => [i, 100 * v]) },
          { name: '90 % band', color: COL[0], dash: [3, 3], width: 1, pts: r.profile.lo.map((v, i) => [i, 100 * v]) }, { color: COL[0], dash: [3, 3], width: 1, pts: r.profile.hi.map((v, i) => [i, 100 * v]) }] });
      lines(cv[2], { title: 'Estimated parameters (solid) and plant values (dashed)', unit: '–', series: [{ name: 'η', color: COL[1], pts: r.trace.map((p) => [p.t, p.eta]) }, { color: COL[1], dash: [5, 4], width: 1, pts: r.trace.map((p) => [p.t, p.etaT]) },
        { name: 'E', color: COL[2], pts: r.trace.map((p) => [p.t, p.E]) }, { color: COL[2], dash: [5, 4], width: 1, pts: r.trace.map((p) => [p.t, p.ET]) }, { name: '10 × z_F', color: COL[3], pts: r.trace.map((p) => [p.t, 10 * p.zF]) }, { color: COL[3], dash: [5, 4], width: 1, pts: r.trace.map((p) => [p.t, 10 * p.zFT]) }] });
    },
  },
  q4: {
    html: (r) => {
      const P = r.summary.pca, M = r.summary.mhe, flt = r.runs.filter((x) => x.fault).sort((a, b) => a.fault.id - b.fault.id), nF = flt.length, cnt = (k) => flt.filter((x) => x[k].detected).length;
      const missed = (k) => flt.filter((x) => !x[k].detected).map((x) => x.fault.name.toLowerCase());
      const d = (x) => (x.detected ? `yes, after ${Math.round(x.delay)} min` : '<b>no</b>');
      return `<h3 class="cs-ans">PCA monitoring detects ${cnt('pca')} of the ${nF} faults (mean delay ${f(P.delay, 0)} min) with false alarms in ${f(100 * P.far, 1)} % of the fault-free rows. The MHE fit statistic detects ${cnt('mhe')} of ${nF} (${Number.isFinite(M.delay) ? `mean delay ${f(M.delay, 0)} min` : 'no detections'}) with ${f(100 * M.far, 1)} % false alarms.</h3>
      ${tiles([[`${cnt('pca')} / ${nF} · ${cnt('mhe')} / ${nF}`, 'faults detected: PCA · MHE fit statistic'], [`${f(P.delay, 0)} · ${f(M.delay, 0)} min`, 'mean detection delay: PCA · MHE fit statistic'], [`${f(100 * P.far, 1)} % · ${f(100 * M.far, 1)} %`, `false-alarm rate on ${P.nNormal} fault-free test rows`], [`${r.model.k} of ${r.model.m}`, `principal components kept (${f(100 * r.model.explained, 1)} % of the variance)`]])}
      <p class="cs-p">${missed('pca').length ? `PCA misses: ${missed('pca').join('; ')}. ` : ''}${missed('mhe').length ? `The MHE fit statistic misses: ${missed('mhe').join('; ')}. ` : ''}Both detectors are trained on ${r.fd.trainMin} min of normal operation and use limits at the ${100 * r.fd.conf} % quantile of the training values; an alarm needs ${r.fd.consecutive} consecutive rows above a limit. A false-alarm rate above ${f(100 * (1 - r.fd.conf), 0)} % means that the normal test data differ from the training data more than the limit allows for, for example because the weather and the controller moves are not the same. The MPC is in control in every run, so it compensates for part of each fault and the sensors show less of it.</p>
      <div class="cs-dl"><b>Data set</b>
        <button data-dl="train">Training data, normal (CSV)</button><button data-dl="blind">Test runs, blind (CSV)</button><button data-dl="truth">Ground truth and metadata (JSON)</button><button data-dl="labelled">Test runs, labelled (CSV)</button><button data-dl="readme">Readme</button>
        <span>The blind file has the ${nF + 1} test runs without labels, so you can try to find the faults yourself; the ground-truth file has the answers (fault, what was changed, magnitude, onset), the data dictionary, the settings and the seed. The data set is meant for comparing algorithms; it is simulated and is not an established benchmark.</span></div>
      ${table(['Test run', 'Fault', 'Type', 'What was changed', `PCA (T² or SPE)`, 'MHE fit statistic'], r.runs.map((x) => [x.run, x.fault ? x.fault.name : 'none (normal operation)', x.fault ? x.fault.type : '–', x.fault ? x.fault.what : '–',
        x.fault ? d(x.pca) : x.pca.detected ? 'false alarm' : 'no alarm', x.fault ? d(x.mhe) : x.mhe.detected ? 'false alarm' : 'no alarm']))}
      ${charts(r.runs.length + 1, 'c4 fd')}
      ${note(`Detector 1, PCA monitoring: the ${r.model.m} columns (${r.model.m - 2} sensors as delivered to the control system and the two commanded inputs) are standardised with the training mean and standard deviation; the first ${r.model.k} principal components are kept (the smallest number that explains at least ${100 * r.fd.varExplained} % of the variance); Hotelling T² measures the distance inside the model plane and SPE (Q) the distance from it. Limits from this run: T² ${f(r.lim.t2, 2)}, SPE ${f(r.lim.spe, 2)}. Detector 2: the cost per measurement of the MHE solution (χ²/n), limit ${f(r.lim.fit, 3)}. Metrics: detection rate (alarm after the onset and before the end of the run), detection delay (onset to first alarm), false-alarm rate (share of fault-free test rows in alarm: the normal test run and the rows up to each onset). Faults start ${r.fd.onsetMin} min into a ${r.fd.testMin} min run and stay until its end. Rows are one minute apart. Every run starts from the baseline: the column at its default operating point, settled ${SETTLE_H} h with the MPC in control. Random numbers are seeded (seed ${r.seed}).`)}`;
    },
    draw: (r, cv) => {
      const S = (t, o) => [{ name: 'T² / limit', color: COL[1], pts: t.map((x, i) => [x, o.t2[i] / r.lim.t2]) }, { name: 'SPE / limit', color: COL[0], pts: t.map((x, i) => [x, o.spe[i] / r.lim.spe]) }, { name: 'MHE fit / limit', color: COL[2], pts: t.map((x, i) => [x, o.fit[i] / r.lim.fit]) },
        { color: '#111820', dash: [5, 4], width: 1, pts: [[t[0], 1], [t[t.length - 1], 1]] }];
      lines(cv[0], { title: 'Training run (normal)', unit: '', log: true, small: true, vline: null, xlab: 'minutes', ymin: -1.5, ymax: 2, series: S(r.trainStats.t, r.trainStats) });
      r.runs.forEach((x, i) => lines(cv[i + 1], { title: `Run ${x.run}: ${x.fault ? x.fault.name : 'normal'}`, unit: 'statistic / limit, log', log: true, small: true, vline: x.fault ? r.fd.onsetMin : null, xlab: 'minutes', ymin: -1.5, ymax: 2, series: S(x.t, x).map((q) => ({ ...q, name: undefined })) }));
    },
  },
};

export function showResult(id, res, el) {
  const c = CASES.find((x) => x.id === id), n = CASES.indexOf(c) + 1;
  el.innerHTML = `<div class="cs-head"><b>Q${n}</b> ${c.q}</div>${VIEWS[id].html(res)}`;
  redraw(id, res, el);
}
export { FD_FILES };
export function redraw(id, res, el) { const cv = el.querySelectorAll('canvas'); if (cv.length && cv[0].clientWidth) VIEWS[id].draw(res, cv); }
