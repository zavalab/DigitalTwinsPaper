// Main-page side panels: condensed process-flow diagram, condensed information-flow network, key variables.
import { fcOut, fcIn } from './forecast.js';
import { progress, bar, span } from './progress.js';
import { svgT, mt } from './tex.js';
import { abv } from '../model/thermo.js';
import { sensorState } from '../scene/sensors.js';
import { compositionColor } from '../scene/plant.js';

const f = (v, d = 2) => (v == null || !Number.isFinite(v) ? '–' : v.toFixed(d));
const C = (K) => K - 273.15;
const T = (x, y, s, cls = 'ts', a = 'start') => svgT(x, y, s, cls, a);
const arrow = (d, cls) => `<path d="${d}" class="e ${cls}" marker-end="url(#mah)"/>`;
const DEFS = '<defs><marker id="mah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path d="M0,0 L10,5 L0,10 z" class="ahd"/></marker></defs>';

export function miniPFD(col, twin) {
  const op = col.cfg.operation, N = col.N, ctl = twin.cfg.mode === 'auto' ? 'MPC' : 'manual / PI';
  const y0 = 62, h = 176, dy = h / N;
  let s = `<rect x="168" y="${y0 - 10}" width="54" height="${h + 20}" rx="22" class="sh"/>`;
  for (let i = 1; i <= N; i++) s += `<rect x="172" y="${y0 + (i - 1) * dy + 1}" width="46" height="${dy - 2.5}" rx="2" fill="#${compositionColor(col.x[i]).getHexString()}"/>`;
  const yF = y0 + (op.feedTray - 0.5) * dy, yB = y0 + h + 32;
  s += arrow(`M195,${y0 - 10} V24 H252`, 'pr') + `<rect x="254" y="10" width="74" height="28" rx="14" class="eqp"/>` + T(291, 28, 'condenser', 'tt', 'middle');
  s += arrow(`M291,38 V60`, 'pr') + `<rect x="248" y="62" width="86" height="26" rx="6" class="eqp"/>` + T(291, 79, `$R$ = ${f(op.refluxRatio)}`, 'tt', 'middle');
  s += arrow(`M248,75 H224`, 'pr') + arrow(`M334,75 H394`, 'pr');
  s += T(394, 64, `${f(col.toLph(col.D, col.x[0], 298.15), 2)} L/h`, 'ts', 'end') + T(394, 93, 'distillate', 'ts', 'end') + T(394, 108, `${f(abv(col.x[0]), 1)} % ABV`, 'tb', 'end');
  s += T(340, 22, `${f(col.Qc / 1000, 1)} kW`) + T(340, 36, col.vent > 1e-6 ? 'VENTING' : `CW ${f(C(op.coolingWaterT), 0)} °C`, col.vent > 1e-6 ? 'tbad' : 'ts');
  s += arrow(`M6,${yF} H166`, 'pr') + T(6, yF - 26, 'feed', 'tt') + T(6, yF - 11, `${f(op.feedFlowLph, 1)} L/h · ${f(abv(op.feedX), 1)} % ABV`);
  s += T(6, yF + 20, `tray ${op.feedTray} · ${f(C(col.T[op.feedTray]), 1)} °C`);
  s += T(237, y0 + 60, `top ${f(C(col.T[1]), 1)} °C`) + T(237, y0 + 78, `tray 7 ${f(C(col.T[Math.min(7, N)]), 1)} °C`) + T(237, y0 + h - 12, `$\\Delta P$ ${f((col.P[N + 1] - col.P[1]) / 1000, 2)} kPa`);
  s += arrow(`M195,${y0 + h + 10} V${yB - 2}`, 'pr') + `<rect x="140" y="${yB}" width="110" height="34" rx="8" class="eqp"/>` + T(195, yB + 14, 'reboiler', 'tt', 'middle') + T(195, yB + 28, `${f(col.Qr / 1000, 2)} kW · ${f(col.reboilerLevel * 100, 0)} %`, 'ts', 'middle');
  s += arrow(`M250,${yB + 17} H394`, 'pr') + T(394, yB + 9, `${f(col.toLph(col.B, col.x[N + 1], 298.15), 1)} L/h`, 'ts', 'end') + T(262, yB + 9, 'bottoms') + T(394, yB + 35, `${f(abv(col.x[N + 1]), 3)} % ABV`, 'tb', 'end');
  s += T(6, 20, '$R, Q$ set by', 'ts') + T(6, 35, ctl, 'tb');
  const dot = (id, x, y) => { const q = twin.sensors.find((z) => z.id === id); return q ? `<circle cx="${x}" cy="${y}" r="4.2" class="sd d-${sensorState(q, col.t)}"><title>${q.tag} ${q.name}</title></circle>` : ''; };
  for (const q of twin.sensors) if (q.kind === 'T' && q.stage <= N) s += dot(q.id, 222, y0 + (q.stage - 0.5) * dy);
  s += dot(`T${N + 1}`, 140, yB + 17) + dot('FL', 236, 75) + dot('FD', 350, 75) + dot('AD', 372, 75) + dot('AB', 340, yB + 17);
  s += `<circle cx="10" cy="${yB + 14}" r="4.2" class="sd d-ok"/>` + T(19, yB + 18, 'sensor');
  return `<svg class="dg mini" viewBox="0 0 400 ${yB + 44}">${DEFS}${s}</svg>`;
}

export function miniNet(twin, col) {
  const c = twin.cfg, on = c.mode !== 'off', auto = c.mode === 'auto', st = twin.busy?.stage;
  const last = twin.cycles.filter((x) => !x.skipped && x.status?.mhe).slice(-1)[0], skipped = twin.cycles.slice(-1)[0]?.skipped;
  const bad = twin.sensors.filter((s) => s.fault !== 'ok').length;
  const W = 86, H = 84, xs = [2, 105, 209, 312], y1 = 4, y2 = 190, ad = twin.sensors.find((q) => q.id === 'AD'), P = progress(twin, col.t), live = (k, st) => (P[k].st === 'run' ? 'running' : P[k].st === 'wait' ? 'waiting' : st);
  const b = (x, y, t, l, cls = '', w = W, h = H) => `<g class="nb ${cls}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="7"/>${T(x + w / 2, y + 17, t, 'tt', 'middle')}${l.map((v, i) => T(x + w / 2, y + 31 + i * 13, v, 'ts', 'middle')).join('')}</g>`;
  const fl = (d, act = on) => arrow(d, act ? 'flow' : 'dim');
  const w4 = { ok: 'ok', nc: 'not conv.', fail: 'failed' };
  let s = b(xs[0], y1, 'sensors', [`${twin.sensors.length - bad} of ${twin.sensors.length} ok`, bad ? `${bad} faulty` : 'no faults', 'every 5 s', 'GC 5, 10 min'], bad ? 'bad' : 'ok')
    + b(xs[1], y1, 'network', [`${c.netLatency} s delay`, `± ${c.jitter} s jitter`, `loss ${f(c.loss * 100, 0)} %`, `${twin.stats.lostPkts} lost`], c.loss > 0.05 ? 'warn' : 'ok')
    + b(xs[2], y1, 'historian', [`${twin.inflight.length} in flight`, 'by sample time', 'latest GC', ad?.lastT == null ? '–' : `${f((col.t - ad.lastT) / 60, 0)} min old`])
    + b(xs[3], y1, 'MHE', [span(P.mhe), live('mhe', w4[last?.status.mhe] || '–'), `${last?.nMeas ?? '–'} data`], `${last?.status.mhe === 'fail' ? 'bad' : last?.status.mhe === 'nc' ? 'warn' : 'ok'} ${st === 'mhe' ? 'busy' : ''}`)
    + b(xs[3], y2, 'MPC', [span(P.mpc), live('mpc', last?.mpcFail ? 'failed' : w4[last?.status.mpc] || '–'), `${last?.mpcIters ?? '–'} iterations`], `${last?.mpcFail ? 'bad' : last?.status.mpc === 'nc' ? 'warn' : 'ok'} ${st === 'mpc' ? 'busy' : ''}`)
    + b(xs[2], y2, 'commands', [`${c.cmdLatency} s delay`, auto ? last?.status.cmd || '–' : 'advice only', `${twin.stats.lostCmd} lost`], `${auto ? 'ok' : ''} ${st === 'net' ? 'busy' : ''}`)
    + b(xs[1], y2, 'actuators', [`$R$ = ${f(col.cfg.operation.refluxRatio)}`, `$Q$ = ${f(col.cfg.operation.reboilerDuty / 1000, 2)} kW`, `steam lag ${c.valveTau} s`])
    + b(xs[0], y2, 'plant', ['column C-100', 'MESH model', `${f(abv(col.x[0]), 1)} % top`, `${f(abv(col.x[col.N + 1]), 3)} % bot.`])
    + b(88, 116, 'external', [`ambient ${f(twin.ext.amb, 0)} °C`, `${f(twin.ext.price * 100, 1)} ¢/kWh, feed`], '', 112, 50) + b(226, 116, 'operator', ['$c^{sp}$ =', `${c.sp[0]} / ${c.sp[1]} %`], '', 92, 50)
    + bar('mhe', xs[3] + 7, y1 + H - 10, W - 14, P, 6) + bar('mpc', xs[3] + 7, y2 + H - 10, W - 14, P, 6) + bar('cmd', xs[2] + 7, y2 + H - 10, W - 14, P, 6);
  const m1 = y1 + H / 2, m2 = y2 + H / 2;
  s += fl(`M88,${m1} H103`) + fl(`M191,${m1} H207`) + fl(`M295,${m1} H310`) + fl(`M372,${y1 + H} V${y2 - 2}`)
    + fl(`M312,${m2} H297`, auto) + fl(`M209,${m2} H193`, auto) + fl(`M105,${m2} H90`, auto) + fl(`M43,${y2} V${y1 + H + 2}`)
    + arrow(`M318,141 H334 V${y2 - 2}`, '') + arrow(`M88,141 H70 V${y2 - 2}`, 'phys');
  const la = twin.cycles.filter((x) => x.status?.cmd === 'applied').slice(-1)[0], e2e = la ? la.act - la.t0 : null;   // last move that reached the valves
  s += T(2, 296, `cycle ${c.Ts} s`) + T(112, 296, `cycle start to valve move ${e2e == null ? '–' : f(e2e, 0) + ' s'}`) + T(398, 296, skipped ? 'OVERRUN: cycle skipped' : `overruns ${twin.stats.overruns}`, skipped ? 'tbad' : 'ts', 'end');
  return `<svg class="dg mini" viewBox="0 0 400 302">${DEFS}${s}</svg>`;
}

// ------------------------------------------------------------------ key variables: controlled outputs | manipulated inputs
const WIN = 2 * 3600;
const hm = (t) => `${String(Math.floor(t / 3600)).padStart(2, '0')}:${String(Math.floor(t / 60) % 60).padStart(2, '0')}`;

// one time plot: lines [{get, cls}] over history rows, optional measured points, limits and event marks
// fixed y-axis ranges, so plots never rescale while the run evolves (data beyond a range is drawn at its edge and flagged)
export const YR = { D: [86, 92], B: [0, 0.15], R: [4, 10], Q: [8, 14], L: [50, 70], Bf: [8, 18], zF: [0.04, 0.14], eta: [0.8, 1.1] };
export function plot(o, col, rows, W, H) {
  const m = { l: 44, r: 8, t: 6, b: 16 }, t1 = o.t1 ?? col.t, t0 = o.t0 ?? Math.max(0, t1 - WIN), bands = o.bands || [], fut = (o.fut || []).map((l) => ({ ...l, p: l.t.map((t, i) => [t, l.v[i]]).filter((q) => q[0] >= t0 && q[0] <= t1 && Number.isFinite(q[1])) }));
  const pts = (o.points || []).filter((p) => p.ts >= t0);
  const vals = [...rows.flatMap((r) => o.lines.map((l) => l.get(r))), ...pts.map((p) => p.v), ...bands.flatMap((b) => [...b.lo, ...b.hi]), ...fut.flatMap((l) => l.p.map((q) => q[1])), o.spF].filter(Number.isFinite);
  let g = '';
  if (vals.length) {
    const [lo, hi] = o.yr;
    const X = (t) => m.l + (t - t0) / Math.max(1, t1 - t0) * (W - m.l - m.r), Y = (v) => H - m.b - (Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo) * (H - m.t - m.b);
    for (let k = 0; k <= 2; k++) { const v = lo + (hi - lo) * k / 2; g += `<path d="M${m.l},${Y(v).toFixed(1)} H${W - m.r}" class="gr"/><text x="${m.l - 4}" y="${(Y(v) + 3.5).toFixed(1)}" text-anchor="end">${v.toFixed(o.d)}</text>`; }
    for (let k = 0; k <= 2; k++) { const t = t0 + (t1 - t0) * k / 2; g += `<text x="${X(t).toFixed(1)}" y="${H - 4}" text-anchor="${['start', 'middle', 'end'][k]}">${hm(t)}</text>`; }
    for (const b of bands) g += `<path d="M${b.t.map((t, i) => `${X(t).toFixed(1)},${Y(b.hi[i]).toFixed(1)}`).join('L')}L${b.t.map((t, i) => `${X(t).toFixed(1)},${Y(b.lo[i]).toFixed(1)}`).reverse().join('L')}Z" class="${b.cls}"/>`;
    for (const l of fut) if (l.p.length) g += `<path d="${l.p.map((q, i) => (i ? (l.step ? `H${X(q[0]).toFixed(1)}V${Y(q[1]).toFixed(1)}` : `L${X(q[0]).toFixed(1)},${Y(q[1]).toFixed(1)}`) : `M${X(q[0]).toFixed(1)},${Y(q[1]).toFixed(1)}`)).join('')}" class="${l.cls}"/>`;
    if (o.now != null) { g += `<path d="M${X(o.now).toFixed(1)},${m.t} V${H - m.b}" class="nw"/>`; if (Number.isFinite(o.spF)) g += `<path d="M${X(o.now).toFixed(1)},${Y(o.spF).toFixed(1)} H${W - m.r}" class="sp"/>${o.spT ? `<text x="${W - m.r}" y="${(Y(o.spF) < m.t + 14 ? Y(o.spF) + 11 : Y(o.spF) - 4).toFixed(1)}" text-anchor="end" class="spt">set-point ${o.spT}</text>` : ''}`; }
    for (const e of col.events) if (e.t >= t0 && /^Scenario \d+: /.test(e.label)) g += `<path d="M${X(e.t).toFixed(1)},${m.t} V${H - m.b}" class="ev"><title>${e.label}</title></path>`;
    for (const [v, n] of o.limits || []) if (v > lo && v < hi) g += `<path d="M${m.l},${Y(v).toFixed(1)} H${W - m.r}" class="lm"/><text x="${W - m.r}" y="${(Y(v) - 3).toFixed(1)}" text-anchor="end">${n}</text>`;
    for (const p of pts) g += `<circle cx="${X(p.ts).toFixed(1)}" cy="${Y(p.v).toFixed(1)}" r="1.9" class="ms"/>`;
    for (const l of o.lines) {
      let d = '', pen = false, last = null;
      for (const r of rows) { const v = l.get(r); if (!Number.isFinite(v)) { pen = false; continue; }
        const x = X(r.t).toFixed(1), y = Y(v).toFixed(1); d += pen ? (l.step ? `H${x}V${y}` : `L${x},${y}`) : `M${x},${y}`; pen = true; last = y; }
      if (d) g += `<path d="${d}" class="${l.cls}"/>`; void last;
    }
  }
  if (vals.length) {
    const [lo, hi] = o.yr, main = [...rows.flatMap((r) => o.lines.map((l) => l.get(r))), ...fut.filter((l) => l.cls === 'fm' || l.cls === 'es').flatMap((l) => l.p.map((q) => q[1])), ...pts.map((p) => p.v)].filter(Number.isFinite), e = (hi - lo) * 1e-6;
    if (main.some((v) => v > hi + e)) g += `<text x="${m.l + 3}" y="${m.t + 9}" class="oos">off scale, above</text>`;
    if (main.some((v) => v < lo - e)) g += `<text x="${m.l + 3}" y="${H - m.b - 4}" class="oos">off scale, below</text>`;
  }
  return `<svg class="kp" viewBox="0 0 ${W} ${H}">${g}</svg>`;
}

export function keyVars(twin, col, W = 290, H = 110) {
  const op = col.cfg.operation, S = (id) => twin.sensors.find((s) => s.id === id), e = twin.est, N = col.N, auto = twin.cfg.mode === 'auto', m = twin.mpc;
  const all = col.history, t0 = col.t - WIN; let k = all.length; while (k > 0 && all[k - 1].t >= t0) k--;
  const h = all.slice(k), step = Math.max(1, Math.floor(h.length / 180)), rows = h.filter((_, i) => i % step === 0 || i === h.length - 1);
  const sp = twin.cfg.mode !== 'off' ? twin.cfg.sp : [null, null];
  const fc = twin.fcLog.slice(-1)[0], T = { t0: Math.max(0, col.t - WIN), t1: fc ? Math.max(fc.t[fc.t.length - 1], col.t + 60) : col.t + 4800, now: col.t };
  const FD = { ...(fc ? fcOut(fc, 'D') : {}), spF: sp[0] ?? undefined, spT: f(sp[0], 1) }, FB = { ...(fc ? fcOut(fc, 'B') : {}), spF: sp[1] ?? undefined, spT: f(sp[1], 3) }, FR = fc ? fcIn(fc, 'R', 1) : {}, FQ = fc ? fcIn(fc, 'Q', 1e-3) : {};
  const num = (n, v) => (v === '–' || v === '' ? '' : `<span>${n} <b>${v}</b></span>`);
  const card = (title, nums, o, warn) => `<div class="kc ${warn ? 'off' : ''}"><div class="kc-h"><b>${mt(title)}</b><div>${nums.join('')}</div></div>${plot({ ...T, ...o }, col, rows, W, H)}</div>`;
  const level = card('Reboiler level, %', [num('SP', f(op.reboilerLevelSP * 100, 0)), num('now', f(col.reboilerLevel * 100, 1))],
    { d: 0, yr: YR.L, spF: op.reboilerLevelSP * 100, spT: f(op.reboilerLevelSP * 100, 0), lines: [{ get: () => op.reboilerLevelSP * 100, cls: 'sp' }, { get: (r) => r.level * 100, cls: 'es' }] });
  const at = (v, i, tol = 0.02) => (auto && v <= m.umin[i] + tol ? ' (at minimum)' : auto && v >= m.umax[i] - tol ? ' (at maximum)' : '');
  const R = op.refluxRatio, Q = op.reboilerDuty / 1000, flow = (r) => r.Blph;
  const dev = (v, s, tol) => auto && Number.isFinite(v) && Math.abs(v - s) > tol;
  const xd = e && abv(e.x[0]) + twin.bias[0], xb = e && abv(e.x[N + 1]) * 10 ** twin.bias[1];   // with analyser bias, as the MPC uses it
  return `<div class="kh kl"><i class="l-sp"></i>set-point <i class="l-es"></i>estimate <i class="l-ms"></i>measured <i class="l-fm"></i>forecast, plan <i class="l-mv"></i>applied <i class="l-lm"></i>limit</div><div class="kg"><div class="kh"><b>Controlled outputs</b></div><div class="kh"><b>Manipulated inputs</b></div>
    ${card('Distillate, %ABV', [num('SP', f(sp[0], 1)), num('est', f(xd, 1)), num('meas', f(S('AD')?.last, 1))],
    { ...FD, d: 0, yr: YR.D, points: twin.hist.AD, lines: [{ get: (r) => r.spD ?? NaN, cls: 'sp', step: true }, { get: (r) => r.estDc ?? NaN, cls: 'es' }] }, dev(xd, sp[0], 1))}
    ${card('Reflux ratio $R$', [num('now', f(R, 2) + at(R, 0))], { ...FR, d: 0, yr: YR.R, limits: [[m.umin[0], 'min'], [m.umax[0], 'max']], lines: [{ get: (r) => r.R, cls: 'mv', step: true }] })}
    ${card('Bottoms, %ABV', [num('SP', f(sp[1], 3)), num('est', f(xb, 3)), num('meas', f(S('AB')?.last, 3))],
    { ...FB, d: 3, yr: YR.B, points: twin.hist.AB, lines: [{ get: (r) => r.spB ?? NaN, cls: 'sp', step: true }, { get: (r) => r.estBc ?? NaN, cls: 'es' }] }, auto && xb > 2 * sp[1])}
    ${card('Duty $Q$, kW', [num('now', f(Q, 2) + at(Q, 1))], { ...FQ, d: 0, yr: YR.Q, limits: [[m.umin[1], ''], [m.umax[1], '']], lines: [{ get: (r) => r.Qr / 1000, cls: 'mv' }] })}
    ${level}
    ${card('Bottoms flow $B$, L/h', [num('now', f(col.toLph(col.B, col.x[N + 1], 298.15), 1))], { d: 0, yr: YR.Bf, lines: [{ get: flow, cls: 'mv' }] })}
    </div><div class="ko"><b>Also watched</b>${num(`tray ${Math.min(7, N)}`, f(S('T7')?.last, 1) + ' °C')}${num(mt('feed $\\hat z_F$'), f(e?.theta.zF, 3))}${num(mt('column $\\Delta P$'), f((col.P[N + 1] - col.P[1]) / 1000, 2) + ' kPa')}${num('distillate flow', f(S('FD')?.last * 1000, 1) + ' mmol/s')}</div>`;
}
