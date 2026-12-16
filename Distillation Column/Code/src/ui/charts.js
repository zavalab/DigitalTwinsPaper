// Lightweight canvas charts (no dependencies): profiles, McCabe-Thiele diagram, trends.
import { eqCurve, abv } from '../model/thermo.js';
// light theme (html.light): darker ink on white chart backgrounds
const LIGHT = typeof document !== 'undefined' && document.documentElement.classList.contains('light');
const K = (dark, light) => (LIGHT ? light : dark);

const PAL = { grid: K('rgba(255,255,255,0.07)', 'rgba(0,0,0,0.07)'), axis: K('rgba(255,255,255,0.35)', 'rgba(0,0,0,0.35)'), text: K('#9aa6b5', '#55606d'),
  a: K('#4ea1ff', '#1f6fd1'), b: K('#ffb84a', '#e08a00'), c: K('#7dffb0', '#1f9d55'), d: K('#ff6b8a', '#d6336c'), e: K('#c99bff', '#8a5cd6') };

function setup(cv) {
  const dpr = window.devicePixelRatio || 1;
  const w = cv.clientWidth, h = cv.clientHeight;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  g.font = '10px Inter, system-ui, sans-serif';
  return { g, w, h };
}

function frame(g, w, h, m, xr, yr, xl, yl, nx = 5, ny = 5, fmtx = (v) => v.toFixed(1), fmty = (v) => v.toFixed(1)) {
  const X = (v) => m.l + (v - xr[0]) / (xr[1] - xr[0]) * (w - m.l - m.r);
  const Y = (v) => h - m.b - (v - yr[0]) / (yr[1] - yr[0]) * (h - m.t - m.b);
  g.strokeStyle = PAL.grid; g.lineWidth = 1; g.fillStyle = PAL.text;
  for (let k = 0; k <= nx; k++) {
    const v = xr[0] + (xr[1] - xr[0]) * k / nx, x = X(v);
    g.beginPath(); g.moveTo(x, m.t); g.lineTo(x, h - m.b); g.stroke();
    g.textAlign = 'center'; g.fillText(fmtx(v), x, h - m.b + 12);
  }
  for (let k = 0; k <= ny; k++) {
    const v = yr[0] + (yr[1] - yr[0]) * k / ny, y = Y(v);
    g.beginPath(); g.moveTo(m.l, y); g.lineTo(w - m.r, y); g.stroke();
    g.textAlign = 'right'; g.fillText(fmty(v), m.l - 4, y + 3);
  }
  g.strokeStyle = PAL.axis; g.strokeRect(m.l, m.t, w - m.l - m.r, h - m.t - m.b);
  g.textAlign = 'center'; g.fillText(xl, (m.l + w - m.r) / 2, h - 2);
  g.save(); g.translate(10, (m.t + h - m.b) / 2); g.rotate(-Math.PI / 2); g.fillText(yl, 0, 0); g.restore();
  return { X, Y };
}

function line(g, pts, X, Y, color, width = 2, dash = []) {
  g.strokeStyle = color; g.lineWidth = width; g.setLineDash(dash);
  g.beginPath();
  let pen = false; // lift the pen across gaps (e.g. a setpoint that only exists while a loop is in auto)
  for (const [a, b] of pts) { if (!Number.isFinite(b)) { pen = false; continue; } if (pen) g.lineTo(X(a), Y(b)); else { g.moveTo(X(a), Y(b)); pen = true; } }
  g.stroke();
  g.setLineDash([]);
}
function dots(g, pts, X, Y, color, r = 3, hi = -1) {
  pts.forEach(([a, b], k) => { g.fillStyle = k === hi ? K('#fff', '#1d2733') : color; g.beginPath(); g.arc(X(a), Y(b), k === hi ? r + 2 : r, 0, 7); g.fill(); });
}
function legend(g, items, x, y) {
  items.forEach(([t, c], k) => { g.fillStyle = c; g.fillRect(x, y + k * 13 - 7, 10, 3); g.fillStyle = PAL.text; g.textAlign = 'left'; g.fillText(t, x + 14, y + k * 13 - 3); });
}

// Stage axis: 0 = condenser (top) ... N+1 = reboiler (bottom); plotted top-to-bottom
export function drawTemperatureProfile(cv, col, sel) {
  const { g, w, h } = setup(cv); const N = col.N;
  const T = [...col.T].map((t) => t - 273.15);
  const tmin = Math.floor(Math.min(...T) - 1), tmax = Math.ceil(Math.max(...T) + 1);
  const m = { l: 34, r: 10, t: 16, b: 26 };
  const { X, Y } = frame(g, w, h, m, [tmin, tmax], [N + 1, 0], 'Temperature [°C]', 'Stage', 4, Math.min(N + 1, 7), (v) => v.toFixed(0), (v) => v.toFixed(0));
  const pts = T.map((t, i) => [t, i]);
  line(g, pts, X, Y, PAL.d, 2);
  dots(g, pts, X, Y, PAL.d, 2.5, sel);
  g.fillStyle = PAL.text; g.textAlign = 'left'; g.fillText('T profile (0 = condenser, N+1 = reboiler)', m.l + 4, 11);
}

export function drawCompositionProfile(cv, col, sel, lab = null) {
  const { g, w, h } = setup(cv); const N = col.N;
  const m = { l: 34, r: 10, t: 16, b: 26 };
  const { X, Y } = frame(g, w, h, m, [0, 1], [N + 1, 0], 'Ethanol mole fraction', 'Stage', 5, Math.min(N + 1, 7), (v) => v.toFixed(1), (v) => v.toFixed(0));
  const xs = [...col.x].map((v, i) => [v, i]);
  const ys = [...col.y].map((v, i) => [v, i]).slice(1);
  line(g, xs, X, Y, PAL.a, 2); dots(g, xs, X, Y, PAL.a, 2.5, sel);
  line(g, ys, X, Y, PAL.b, 2); dots(g, ys, X, Y, PAL.b, 2.5, sel - 1);
  const items = [['liquid x (model)', PAL.a], ['vapour y (model)', PAL.b]];
  if (lab) {   // measured liquid compositions: open white rings at stage 0 (distillate), 1..N, N+1 (bottoms)
    const pts = [[lab.xD, 0], ...lab.x.map((v, i) => [v, i + 1]), [lab.xB, N + 1]].filter(([v]) => Number.isFinite(v));
    g.strokeStyle = K('#ffffff', '#1d2733'); g.lineWidth = 1.6;
    for (const [v, i] of pts) { g.beginPath(); g.arc(X(v), Y(i), 4.2, 0, 7); g.stroke(); }
    items.push([lab.label, K('#ffffff', '#1d2733')]);
  }
  legend(g, items, w - m.r - (lab ? 118 : 96), m.t + 16);
}

// Model vs. Data: measured vs predicted liquid mole fraction for every sampled stage of every run.
export function drawParity(cv, runs, fit) {
  const { g, w, h } = setup(cv);
  const m = { l: 52, r: 14, t: 40, b: 44 };
  const FONT = 'Inter, system-ui, sans-serif';
  g.fillStyle = K('#e6edf5', '#1d2733'); g.font = `600 13px ${FONT}`; g.textAlign = 'left'; g.fillText('Model vs. Data', 10, 16);
  g.fillStyle = PAL.text; g.font = `11px ${FONT}`; g.fillText('Liquid ethanol mole fraction, every sampled tray, 4 runs', 10, 30);
  const X = (v) => m.l + v * (w - m.l - m.r), Y = (v) => h - m.b - v * (h - m.t - m.b);
  g.strokeStyle = K('rgba(255,255,255,0.07)', 'rgba(0,0,0,0.07)'); g.fillStyle = K('#b4bfcc', '#55606d'); g.font = `12px ${FONT}`;
  for (let v = 0; v <= 1.0001; v += 0.2) {
    g.beginPath(); g.moveTo(X(v), m.t); g.lineTo(X(v), h - m.b); g.moveTo(m.l, Y(v)); g.lineTo(w - m.r, Y(v)); g.stroke();
    g.textAlign = 'center'; g.fillText(v.toFixed(1), X(v), h - m.b + 16); g.textAlign = 'right'; g.fillText(v.toFixed(1), m.l - 6, Y(v) + 4);
  }
  g.strokeStyle = K('rgba(255,255,255,0.45)', 'rgba(0,0,0,0.45)'); g.setLineDash([5, 4]); g.beginPath(); g.moveTo(X(0), Y(0)); g.lineTo(X(0.8), Y(0.8)); g.stroke(); g.setLineDash([]);
  g.fillStyle = K('#e6edf5', '#1d2733'); g.font = `600 13px ${FONT}`; g.textAlign = 'center'; g.fillText('Measured (lab)', (m.l + w - m.r) / 2, h - 6);
  g.save(); g.translate(16, (m.t + h - m.b) / 2); g.rotate(-Math.PI / 2); g.fillText('Model', 0, 0); g.restore();
  const cols = [PAL.b, PAL.d, PAL.c, PAL.a];
  runs.forEach((run, k) => {
    const r = fit.runs?.[run.name]; if (!r) return;
    const pairs = [[run.xD, r.model.xD], ...run.xTrays.slice(0, r.model.x.length).map((v, i) => [v, r.model.x[i]]), [run.xB, r.model.xB]];
    g.fillStyle = cols[k % cols.length];
    for (const [a, b] of pairs) if (Number.isFinite(a) && Number.isFinite(b)) { g.beginPath(); g.arc(X(a), Y(b), 3.6, 0, 7); g.fill(); }
  });
  g.font = `11px ${FONT}`; g.textAlign = 'left';
  runs.forEach((run, k) => { const r = fit.runs?.[run.name]; const y = m.t + 8 + k * 15; g.fillStyle = cols[k % cols.length]; g.beginPath(); g.arc(m.l + 12, y - 4, 4, 0, 7); g.fill();
    g.fillStyle = K('#c9d3df', '#38424e'); g.fillText(`${run.name} · ${run.label}${r ? ` · RMSE ${r.rmse.toFixed(3)}` : ''}`, m.l + 22, y); });
}

let EQ = null, EQP = 0;
export function drawMcCabeThiele(cv, col, sel) {
  const { g, w, h } = setup(cv); const N = col.N;
  const P = col.cfg.operation.topPressure;
  if (!EQ || Math.abs(EQP - P) > 50) { EQ = eqCurve(P, 80); EQP = P; }
  const m = { l: 34, r: 10, t: 16, b: 26 };
  const { X, Y } = frame(g, w, h, m, [0, 1], [0, 1], 'x (ethanol, liquid)', 'y (vapour)', 5, 5);
  line(g, [[0, 0], [1, 1]], X, Y, PAL.axis, 1);
  line(g, EQ.map(([x, y]) => [x, y]), X, Y, PAL.c, 2);
  // actual operating points (x_n, y_{n+1}) = passing streams, and Murphree stage steps
  // staircase: (x_{i-1}, y_i) -> (x_i, y_i) -> (x_i, y_{i+1}); with E_MV < 1 corners stop short of equilibrium
  const steps = [[col.x[0], col.y[1]]];
  for (let i = 1; i <= N + 1; i++) {
    steps.push([col.x[i], col.y[i]]);
    if (i <= N) steps.push([col.x[i], col.y[i + 1]]);
  }
  line(g, [[col.x[0], col.x[0]], [col.x[0], col.y[1]]], X, Y, PAL.b, 1.5);
  line(g, steps, X, Y, PAL.b, 1.5);
  // operating line points
  const op = []; for (let i = 0; i <= N; i++) op.push([col.x[i], col.y[i + 1]]);
  dots(g, op, X, Y, PAL.a, 2.5, sel);
  // q-line from the feed
  const f = col.feed;
  if (f) {
    const z = f.z, q = f.q;
    const x2 = Math.abs(q - 1) < 1e-3 ? z : z + 0.15 * (q > 1 ? 1 : -1);
    const y2 = Math.abs(q - 1) < 1e-3 ? z + 0.3 : q / (q - 1) * x2 - z / (q - 1);
    line(g, [[z, z], [x2, Math.min(1, y2)]], X, Y, PAL.e, 1.5, [4, 3]);
  }
  legend(g, [['equilibrium (NRTL)', PAL.c], ['stage steps (actual, Murphree)', PAL.b], ['q-line', PAL.e]], m.l + 6, m.t + 12);
}

const clk = (t) => { const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`; };

// Time trends against plant time, with a rolling window, a "now" marker and operator events
// Trend chart: title + one-line explanation, legend chips, light grid, operator events and latest values.
const TRENDS = {
  abv: { title: 'Product strength', desc: 'Distillate (top) and bottoms, % ABV at 20 °C', yl: 'Strength (% ABV)', fixed: [0, 100],
    lines: [['Distillate', PAL.b, (r) => abv(r.xD)], ['Bottoms', PAL.a, (r) => abv(r.xB)]] },
  comp: { title: 'Ethanol mole fraction', desc: 'Distillate and bottoms, mol/mol', yl: 'Mole fraction (mol/mol)', fixed: [0, 1],
    lines: [['Distillate x_D', PAL.b, (r) => r.xD], ['Bottoms x_B', PAL.a, (r) => r.xB]] },
  temp: { title: 'Column temperatures', desc: 'Top tray, feed tray and reboiler, °C', yl: 'Temperature (°C)', fixed: [75, 105],
    lines: [['Top tray', PAL.b, (r) => r.Ttop - 273.15], ['Feed tray', PAL.e, (r) => r.Tfeed - 273.15], ['Reboiler', PAL.d, (r) => r.Tbot - 273.15]] },
  flow: { title: 'Flows and duties', desc: 'Products in L/h, heat duties in kW', yl: 'Flow (L/h) · Duty (kW)', fixed: [0, 25],
    lines: [['Distillate L/h', PAL.b, (r) => r.Dlph ?? NaN], ['Bottoms L/h', PAL.a, (r) => r.Blph ?? NaN], ['Reboiler kW', PAL.d, (r) => r.Qr / 1000], ['Condenser kW', PAL.c, (r) => r.Qc / 1000]] },
  loops: { title: 'Control loops', desc: 'Tray temperature (solid) vs setpoint (dashed)', yl: 'Temperature (°C)', fixed: [75, 105],
    lines: [['Duty loop', PAL.d, (r) => (r.Ttc ?? NaN) - 273.15], ['SP', PAL.d, (r) => (r.SPtc ?? NaN) - 273.15, [5, 4]],
      ['Reflux loop', PAL.b, (r) => (r.Tic ?? NaN) - 273.15], ['SP', PAL.b, (r) => (r.SPic ?? NaN) - 273.15, [5, 4]]] },
  twinD: { title: 'Twin: distillate', desc: 'Plant (truth), MHE estimate and MPC set-point, % ABV', yl: 'Strength (% ABV)', fixed: [80, 95],
    lines: [['Plant', PAL.b, (r) => abv(r.xD)], ['Estimate', PAL.a, (r) => r.estD ?? NaN], ['Set-point', PAL.d, (r) => r.spD ?? NaN, [5, 4]]] },
  twinB: { title: 'Twin: bottoms', desc: 'Plant (truth), MHE estimate and MPC set-point, % ABV', yl: 'Strength (% ABV)', fixed: [0, 0.2],
    lines: [['Plant', PAL.a, (r) => abv(r.xB)], ['Estimate', PAL.e, (r) => r.estB ?? NaN], ['Set-point', PAL.d, (r) => r.spB ?? NaN, [5, 4]]] },
  mv: { title: 'Controller outputs', desc: 'Duty, reflux ratio and bottoms flow', yl: 'Output value', fixed: [0, 25],
    lines: [['Reboiler kW', PAL.d, (r) => r.Qr / 1000], ['Reflux ratio', PAL.b, (r) => r.R ?? NaN], ['Bottoms L/h', PAL.a, (r) => r.Blph ?? NaN]] },
};
const FONT = 'Inter, system-ui, sans-serif';
function niceStep(span, n) { const raw = span / n, p = 10 ** Math.floor(Math.log10(raw)), f = raw / p; return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p; }
export function drawTrends(cv, hist, key = 'abv', win = 7200, events = [], now = 0) {
  const { g, w, h } = setup(cv);
  const S = TRENDS[key] || TRENDS.abv;
  const compact = h < 260;
  // header: title, explanation, legend chips
  g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  g.fillStyle = K('#e6edf5', '#1d2733'); g.font = `600 ${compact ? 12 : 13}px ${FONT}`; g.fillText(S.title, 10, 16);
  const tw = g.measureText(S.title).width;
  g.fillStyle = PAL.text; g.font = `11px ${FONT}`;
  const descX = tw + 18; const showDescInline = descX + g.measureText(S.desc).width < w - 10;
  if (showDescInline) g.fillText(S.desc, descX, 16); else g.fillText(S.desc, 10, 30);
  let lx = 10, ly = showDescInline ? 32 : 45;
  g.font = `11px ${FONT}`;
  for (const [name, color, , dash] of S.lines) {
    if (dash) continue;                                   // setpoints share their loop's chip
    const cw = g.measureText(name).width + 22;
    if (lx + cw > w - 8) { lx = 10; ly += 14; }
    g.strokeStyle = color; g.lineWidth = 2.5; g.beginPath(); g.moveTo(lx, ly - 4); g.lineTo(lx + 12, ly - 4); g.stroke();
    g.fillStyle = K('#c9d3df', '#38424e'); g.fillText(name, lx + 16, ly); lx += cw + 6;
  }
  const m = { l: 58, r: 54, t: ly + 12, b: 44 };
  if (hist.length < 2) { g.fillStyle = PAL.text; g.textAlign = 'center'; g.fillText('Press ▶ to start — data appears here', w / 2, (m.t + h) / 2); return; }
  const tEnd = Math.max(now, hist[hist.length - 1].t);
  // fixed-width window: the axis spans `win` from the start, data fills it left to right,
  // and once plant time passes `win` the window scrolls with the run ("all" stretches instead)
  const tStart = win > 0 ? Math.max(0, tEnd - win) : hist[0].t;
  const span = win > 0 ? win : Math.max(60, tEnd - tStart);
  const tAxisEnd = tStart + span;
  const H = hist.filter((r) => r.t >= tStart - 5);
  let [lo, hi] = S.fixed || [Infinity, -Infinity];
  if (!S.fixed) {
    for (const r of H) for (const l of S.lines) { const v = l[2](r); if (Number.isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); } }
    if (!Number.isFinite(lo)) { lo = 0; hi = 1; }
    const pad = Math.max(0.5, (hi - lo) * 0.12); lo -= pad; hi += pad;
    if (S.floor0) lo = Math.max(0, lo);
  }
  const ystep = niceStep(hi - lo, compact ? 3 : 5); lo = Math.floor(lo / ystep) * ystep; hi = Math.ceil(hi / ystep) * ystep;
  const X = (t) => m.l + (t - tStart) / span * (w - m.l - m.r);
  const Y = (v) => h - m.b - (v - lo) / (hi - lo) * (h - m.t - m.b);
  // grid and axes
  g.font = `12px ${FONT}`; g.fillStyle = K('#b4bfcc', '#55606d'); g.strokeStyle = K('rgba(255,255,255,0.06)', 'rgba(0,0,0,0.06)'); g.lineWidth = 1;
  const dec = ystep < 0.01 ? 3 : ystep < 0.1 ? 2 : ystep < 1 ? 1 : 0;
  for (let v = lo; v <= hi + 1e-9; v += ystep) { const y = Math.round(Y(v)) + 0.5; g.beginPath(); g.moveTo(m.l, y); g.lineTo(w - m.r, y); g.stroke(); g.textAlign = 'right'; g.fillText(v.toFixed(dec), m.l - 7, y + 4); }
  // time axis: major ticks with labels (about every 55 px), minor ticks between, light vertical grid
  const nx = Math.max(3, Math.min(8, Math.floor((w - m.l - m.r) / 55)));
  const steps = [60, 120, 300, 600, 900, 1200, 1800, 3600, 7200, 10800, 14400, 21600];
  const xstep = steps.find((st) => span / st <= nx) || 28800;
  const minor = xstep / (xstep % 3600 === 0 || xstep === 1800 || xstep === 600 ? (xstep === 1800 ? 3 : 2) : 2);
  g.textAlign = 'center';
  for (let t = Math.ceil(tStart / minor) * minor; t <= tAxisEnd + 1e-6; t += minor) {
    const x = Math.round(X(t)) + 0.5, major = Math.abs(t / xstep - Math.round(t / xstep)) < 1e-6;
    g.strokeStyle = major ? K('rgba(255,255,255,0.55)', 'rgba(0,0,0,0.55)') : K('rgba(255,255,255,0.3)', 'rgba(0,0,0,0.3)'); g.lineWidth = 1;
    g.beginPath(); g.moveTo(x, h - m.b); g.lineTo(x, h - m.b + (major ? 6 : 3)); g.stroke();
    if (major) {
      g.strokeStyle = K('rgba(255,255,255,0.05)', 'rgba(0,0,0,0.05)'); g.beginPath(); g.moveTo(x, m.t); g.lineTo(x, h - m.b); g.stroke();
      g.fillStyle = K('#b4bfcc', '#55606d'); g.fillText(clk(t), x, h - m.b + 18);
    }
  }
  g.strokeStyle = K('rgba(255,255,255,0.22)', 'rgba(0,0,0,0.22)'); g.beginPath(); g.moveTo(m.l, h - m.b + 0.5); g.lineTo(w - m.r, h - m.b + 0.5); g.stroke();
  // axis titles
  g.fillStyle = K('#e6edf5', '#1d2733'); g.font = `600 13px ${FONT}`; g.textAlign = 'center';
  g.fillText('Plant time (h:mm)', (m.l + w - m.r) / 2, h - 6);
  g.save(); g.translate(16, (m.t + h - m.b) / 2); g.rotate(-Math.PI / 2); g.fillText(S.yl, 0, 0); g.restore();
  g.save(); g.beginPath(); g.rect(m.l, m.t - 2, w - m.l - m.r, h - m.t - m.b + 4); g.clip();
  // operator events: thin marker + short label
  let lastX = -1e9, row = 0;
  for (const e of events) {
    if (e.t < tStart || e.t > tAxisEnd) continue;
    const x = Math.round(X(e.t)) + 0.5;
    g.strokeStyle = K('rgba(201,155,255,0.55)', 'rgba(138,92,214,0.55)'); g.setLineDash([2, 3]); g.beginPath(); g.moveTo(x, m.t); g.lineTo(x, h - m.b); g.stroke(); g.setLineDash([]);
    row = x - lastX < 150 ? (row + 1) % 3 : 0; lastX = x;   // stack close events on up to three rows
    g.font = `10px ${FONT}`; const label = e.label.length > 22 ? e.label.slice(0, 21) + '…' : e.label;
    const lw = g.measureText(label).width + 8, ty = m.t + 2 + row * 14;
    const lx = x + 3 + lw > w - m.r ? x - 3 - lw : x + 3; // flip left near the right edge so labels are never cut
    g.fillStyle = K('rgba(32,22,52,0.85)', 'rgba(240,234,252,0.95)'); g.fillRect(lx, ty, lw, 12); g.fillStyle = K('#dcc8ff', '#5b3a9e'); g.textAlign = 'left'; g.fillText(label, lx + 4, ty + 9);
  }
  // series: soft fill under the first one, then lines
  const first = S.lines[0];
  g.beginPath(); let started = false;
  for (const r of H) { const v = first[2](r); if (!Number.isFinite(v)) continue; const x = X(r.t), y = Y(v); if (!started) { g.moveTo(x, h - m.b); started = true; } g.lineTo(x, y); }
  if (started) { g.lineTo(X(H[H.length - 1].t), h - m.b); g.closePath(); const gr = g.createLinearGradient(0, m.t, 0, h - m.b); gr.addColorStop(0, first[1] + '22'); gr.addColorStop(1, first[1] + '00'); g.fillStyle = gr; g.fill(); }
  g.lineJoin = 'round'; g.lineCap = 'round';
  for (const [, color, fn, dash] of S.lines) line(g, H.map((r) => [r.t, fn(r)]), X, Y, color, dash ? 1.5 : 2.2, dash || []);
  g.restore();
  // latest values on the right, spread so they never overlap
  const last = H[H.length - 1], xn = X(tEnd);
  const tags = S.lines.filter((l) => !l[3]).map(([, color, fn]) => ({ color, v: fn(last) })).filter((t) => Number.isFinite(t.v)).map((t) => ({ ...t, y: Y(t.v) })).sort((a, b) => a.y - b.y);
  for (let k = 1; k < tags.length; k++) if (tags[k].y - tags[k - 1].y < 14) tags[k].y = tags[k - 1].y + 14;
  g.font = `600 12px ${FONT}`; g.textAlign = 'left';
  for (const t of tags) {
    g.fillStyle = t.color; g.beginPath(); g.arc(xn, Y(t.v), 3, 0, 7); g.fill();
    const txt = Math.abs(t.v) < 1 ? t.v.toFixed(3) : Math.abs(t.v) < 10 ? t.v.toFixed(2) : t.v.toFixed(1);
    g.fillText(txt, xn + 7, Math.min(h - m.b, Math.max(m.t + 8, t.y + 3.5)));
  }
}

// Small multiple for the validation panel: one run, stage on y, liquid x on the x-axis.
// Model as a line, lab samples as rings, residual bars (model - lab) on the right margin.
export function drawRunProfile(cv, run, fr) {
  const { g, w, h } = setup(cv);
  const FONT = 'Inter, system-ui, sans-serif';
  const N = fr.model.x.length, m = { l: 34, r: 64, t: 42, b: 36 };
  const X = (v) => m.l + v * (w - m.l - m.r), Y = (i) => m.t + i / (N + 1) * (h - m.t - m.b);
  g.fillStyle = K('#e6edf5', '#1d2733'); g.font = `600 12.5px ${FONT}`; g.textAlign = 'left';
  g.fillText(`${run.name} · ${run.label}`, 8, 16);
  g.fillStyle = PAL.text; g.font = `11px ${FONT}`; g.textAlign = 'right'; g.fillText(`RMSE ${fr.rmse.toFixed(3)}`, w - 8, 16);
  g.strokeStyle = K('rgba(255,255,255,0.07)', 'rgba(0,0,0,0.07)'); g.fillStyle = K('#b4bfcc', '#55606d'); g.font = `11px ${FONT}`;
  for (let v = 0; v <= 1.0001; v += 0.2) { const x = X(v); g.beginPath(); g.moveTo(x, m.t); g.lineTo(x, h - m.b); g.stroke(); g.textAlign = 'center'; g.fillText(v.toFixed(1), x, h - m.b + 14); }
  for (const i of [0, 4, 8, 12, N + 1]) { g.textAlign = 'right'; g.fillText(i === 0 ? 'D' : i === N + 1 ? 'B' : String(i), m.l - 6, Y(i) + 4); }
  g.fillStyle = K('#c9d3df', '#38424e'); g.font = `600 11.5px ${FONT}`; g.textAlign = 'center'; g.fillText('Liquid ethanol mole fraction', (m.l + w - m.r) / 2, h - 6);
  g.save(); g.translate(11, (m.t + h - m.b) / 2); g.rotate(-Math.PI / 2); g.fillText('Stage', 0, 0); g.restore();
  const model = [fr.model.xD, ...fr.model.x, fr.model.xB], lab = [run.xD, ...run.xTrays.slice(0, N), run.xB];
  g.strokeStyle = PAL.a; g.lineWidth = 2; g.beginPath(); model.forEach((v, i) => (i ? g.lineTo(X(v), Y(i)) : g.moveTo(X(v), Y(i)))); g.stroke();
  g.strokeStyle = K('#fff', '#1d2733'); g.lineWidth = 1.5;
  lab.forEach((v, i) => { if (Number.isFinite(v)) { g.beginPath(); g.arc(X(v), Y(i), 3.6, 0, 7); g.stroke(); } });
  // residual bars: model - lab, scale +-0.15
  const cx = w - m.r + 34, sc = 26 / 0.15;
  g.strokeStyle = K('rgba(255,255,255,0.25)', 'rgba(0,0,0,0.25)'); g.beginPath(); g.moveTo(cx, m.t); g.lineTo(cx, h - m.b); g.stroke();
  lab.forEach((v, i) => { if (!Number.isFinite(v)) return; const r = model[i] - v, len = Math.max(-26, Math.min(26, r * sc));
    g.fillStyle = Math.abs(r) > 0.05 ? PAL.d : K('rgba(180,191,204,0.7)', 'rgba(90,100,112,0.6)'); g.fillRect(Math.min(cx, cx + len), Y(i) - 2.5, Math.abs(len), 5); });
  g.fillStyle = PAL.text; g.font = `10px ${FONT}`; g.textAlign = 'center'; g.fillText('model − lab', cx, m.t - 6); g.fillText('±0.15', cx, h - m.b + 14);
}
