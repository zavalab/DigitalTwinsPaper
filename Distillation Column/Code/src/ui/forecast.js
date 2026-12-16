// MPC forecast view: realized history (blue), "now" (red), forecast mean (black) with nested uncertainty bands and
// sample scenarios (grey), implemented inputs (red) over the planned ones. Layout follows the closed-loop snapshots in
// Kumar et al., "Stochastic MPC for central HVAC plants", arXiv:2002.10065 (Figs. 10-11).
import { mt } from './tex.js';
import { plot, YR } from './monitor.js';
const f = (v, d = 2) => (v == null || !Number.isFinite(v) ? '–' : v.toFixed(d));
const hms = (t) => [Math.floor(t / 3600), Math.floor(t / 60) % 60, Math.floor(t % 60)].map((v) => String(v).padStart(2, '0')).join(':');

// forecast pieces for a plot: key 'D' | 'B'
export const fcOut = (fc, key) => ({ bands: [{ t: fc.t, lo: fc[key].lo, hi: fc[key].hi, cls: 'b90' }, { t: fc.t, lo: fc[key].q25, hi: fc[key].q75, cls: 'b50' }],
  fut: [...fc[key].smp.map((v) => ({ t: fc.t, v, cls: 'smp' })), { t: fc.t, v: fc[key].mid, cls: 'fm' }] });
export const fcIn = (fc, k, sc) => ({ fut: [{ t: [fc.tAct, ...fc.t], v: [fc.us[0][k] * sc, ...fc.us.map((u) => u[k] * sc)], cls: 'fm', step: true }] });

export function forecastView(twin, col, st, W, H) {
  const L = twin.fcLog; if (!L.length) return '<p class="dt-intro">Waiting for the first MPC solution.</p>';
  const live = st.fcBack == null, i = live ? L.length - 1 : Math.max(0, L.length - 1 - st.fcBack), fc = L[i];
  const t1 = fc.t[fc.t.length - 1], t0 = Math.max(0, fc.tAct - 2 * 3600), all = col.history;
  const R0 = all.filter((r) => r.t >= t0 && r.t <= Math.min(t1, col.t)), step = Math.max(1, Math.floor(R0.length / 220)), rows = R0.filter((_, k) => k % step === 0 || k === R0.length - 1);
  const pts = (id) => (twin.hist[id] || []).filter((p) => p.ts >= t0 && p.ts <= t1);
  // what earlier forecasts said 10 min ahead (thin black under the realized history)
  const k10 = Math.max(0, Math.round(600 / twin.mpc.Ts) - 1), old = L.slice(0, i + 1);
  const back = (key) => ({ t: old.map((q) => q.t[k10]).filter((x) => x <= fc.tAct), v: old.map((q) => q[key].mid[k10]), cls: 'fb' });
  const est = twin.estLog.filter((e) => e.t >= t0 && e.t <= t1);
  const par = (k) => { const q = est.map((e) => e.theta[k]); return { t: est.map((e) => e.t), v: q }; };
  const o = { t0, t1, now: fc.tAct };
  const P = (title, opt) => `<div class="kc"><div class="kc-h"><b>${mt(title)}</b></div>${plot({ ...o, ...opt }, col, rows, W, H)}</div>`;
  const out = (key, est1, sp, id) => { const q = fcOut(fc, key); return { points: pts(id), bands: q.bands, fut: [...q.fut, back(key)], lines: [{ get: (r) => r[sp] ?? NaN, cls: 'sp', step: true }, { get: (r) => r[est1] ?? NaN, cls: 'es' }], spF: key === 'D' ? fc.sp[0] : fc.sp[1] }; };
  const inp = (k, get, sc) => ({ lines: [{ get, cls: 'imp', step: k === 'R' }], ...fcIn(fc, k, sc) });
  const pband = (k, d, span1) => { const q = par(k); return { d, yr: YR[k], lines: [], bands: [{ t: [fc.t0, t1], lo: [fc.theta[k] - 1.645 * fc.sd[k], fc.theta[k] - 1.645 * fc.sd[k]], hi: [fc.theta[k] + 1.645 * fc.sd[k], fc.theta[k] + 1.645 * fc.sd[k]], cls: 'b90' }], fut: [{ t: q.t, v: q.v, cls: 'es' }, { t: [fc.t0, t1], v: [fc.theta[k], fc.theta[k]], cls: 'fm' }] }; };
  const a = fc.us[0], dR = a.R - fc.u0.R, dQ = (a.Q - fc.u0.Q) / 1000, sg = (v, d) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(d);
  const lead = [[10, 0], [30, 0], [60, 0]].map(([m]) => Math.min(fc.t.length - 1, Math.round(m * 60 / twin.mpc.Ts) - 1));
  const cell = (key, k, d) => `<b>${f(fc[key].mid[k], d)}</b> <small>${f(fc[key].lo[k], d)} to ${f(fc[key].hi[k], d)}</small>`;
  const sk = { D: twin.skill('D'), B: twin.skill('B') };
  const skr = (key, d) => sk[key].map((s) => `<tr><td>${key === 'D' ? 'Distillate' : 'Bottoms'}</td><td>${s.lead / 60} min</td><td>${s.n}</td><td>${f(s.rmse, d)}</td><td>${s.cover == null ? '–' : (100 * s.cover).toFixed(0) + ' %'}</td></tr>`).join('');
  return `<div class="fc-top"><span class="seg dt-sub"><button data-fc="back">Earlier</button><button data-fc="fwd">Later</button><button data-fc="live" class="${live ? 'on' : ''}">Live</button></span>
    <span>Forecast made at <b>${hms(fc.t0)}</b>, acting at <b>${hms(fc.tAct)}</b></span>
    <span class="kh fc-l"><i class="l-es"></i>estimate <i class="l-ms"></i>measured <i class="l-sp"></i>set-point <i class="l-fm"></i>forecast <i class="l-b5"></i>50 % <i class="l-b9"></i>90 % <i class="l-imp"></i>implemented <i class="l-fb"></i>10 min ahead</span></div>
  <div class="fc-g"><div class="fc-p">
    ${P('Distillate, % ABV', { d: 0, yr: YR.D, ...out('D', 'estDc', 'spD', 'AD') })}${P('Reflux ratio $R$', { d: 0, yr: YR.R, ...inp('R', (r) => r.R, 1) })}
    ${P('Bottoms, % ABV', { d: 3, yr: YR.B, ...out('B', 'estBc', 'spB', 'AB') })}${P('Reboiler duty $Q$, kW', { d: 0, yr: YR.Q, limits: [[twin.mpc.umin[1], 'minimum']], ...inp('Q', (r) => r.Qr / 1000, 1e-3) })}
    ${P('Feed composition $\\hat z_F$', pband('zF', 3, 0.02))}${P('Boil-up factor $\\hat\\eta$', pband('eta', 2, 0.1))}
  </div><div class="fc-r">
    <div class="fm"><h6>Action taken</h6><table class="dt-t"><tr><th></th><th>before</th><th>move</th><th>after</th></tr>
      <tr><td>${mt('$R$')}</td><td>${f(fc.u0.R, 2)}</td><td><b>${sg(dR, 3)}</b></td><td>${f(a.R, 2)}</td></tr><tr><td>${mt('$Q$')}, kW</td><td>${f(fc.u0.Q / 1000, 2)}</td><td><b>${sg(dQ, 3)}</b></td><td>${f(a.Q / 1000, 2)}</td></tr></table>
      <p class="dt-note">Solver: ${{ ok: 'converged', nc: 'not converged', fail: 'failed' }[fc.conv]}. Result: <b>${fc.result || 'pending'}</b>.</p></div>
    <div class="fm"><h6>What the MPC expects</h6><table class="dt-t"><tr><th>in</th><th>distillate, % ABV</th><th>bottoms, % ABV</th></tr>${lead.map((k, j) => `<tr><td>${[10, 30, 60][j]} min</td><td>${cell('D', k, 1)}</td><td>${cell('B', k, 3)}</td></tr>`).join('')}</table><p class="dt-note">Small print: 90 % band. Targets ${fc.sp[0]} and ${fc.sp[1]}.</p></div>
    <div class="fm"><h6>Were past bands right?</h6><table class="dt-t"><tr><th></th><th>ahead</th><th>n</th><th>RMSE</th><th>inside 90 %</th></tr>${skr('D', 2)}${skr('B', 4)}</table><p class="dt-note">Later analyser samples against earlier forecasts. Includes analyser noise and any re-planning since. Estimates are shown with the analyser bias the MPC uses.</p></div>
    <div class="fm"><h6>Parameters, ± 1 s.d.</h6><p class="dt-note">${mt('$\\hat\\eta$')} = ${f(fc.theta.eta, 3)} ± ${f(fc.sd.eta, 3)}, ${mt('$\\hat E$')} = ${f(fc.theta.E, 3)} ± ${f(fc.sd.E, 3)}, ${mt('$\\hat z_F$')} = ${f(fc.theta.zF, 4)} ± ${f(fc.sd.zF, 4)}. Bands come from 40 draws of the MHE posterior and the analyser bias. They leave out future disturbances and model error the bias cannot absorb.</p></div>
  </div></div>`;
}

// MPC tab: every controlled output and input, the current plan, the moves planned earlier, and what was implemented
export function mpcView(twin, col, W, H) {
  const L = twin.fcLog; if (!L.length) return '<p class="dt-intro">Waiting for the first MPC solution.</p>';
  const fc = L[L.length - 1], m = twin.mpc, op = col.cfg.operation, N = col.N, sc = [1, 1e-3], key = ['R', 'Q'];
  const t1 = fc.t[fc.t.length - 1], t0 = Math.max(0, fc.tAct - (twin.cfg.pastWin ?? 2 * 3600)), R0 = col.history.filter((r) => r.t >= t0), step = Math.max(1, Math.floor(R0.length / 220)), rows = R0.filter((_, k) => k % step === 0 || k === R0.length - 1);
  const pts = (id) => (twin.hist[id] || []).filter((p) => p.ts >= t0), past = L.filter((q) => q.tAct >= t0 && q !== fc);
  const P = (title, opt) => `<div class="kc"><div class="kc-h"><b>${mt(title)}</b></div>${plot({ t0, t1, now: fc.tAct, ...opt }, col, rows, W, H)}</div>`;
  const out = (k, est, sp, id, j) => { const q = fcOut(fc, k); return { points: pts(id), bands: q.bands, fut: q.fut, spF: fc.sp[j], lines: [{ get: (r) => r[sp] ?? NaN, cls: 'sp', step: true }, { get: (r) => r[est] ?? NaN, cls: 'es' }] }; };
  // grey: the 20 min of plan made every sixth cycle; red: implemented; black: current plan
  const inp = (i, get) => { const k = key[i], old = past.filter((_, n) => (past.length - n) % 6 === 0).map((q) => ({ t: [q.tAct, ...q.t.slice(0, 10)], v: [q.us[0][k], ...q.us.slice(0, 10).map((u) => u[k])].map((v) => v * sc[i]), cls: 'smp', step: true }));
    return { limits: [[m.umin[i], 'minimum'], [m.umax[i], 'maximum']], lines: [{ get, cls: 'imp', step: i === 0 }], fut: [...old, ...fcIn(fc, k, sc[i]).fut] }; };
  const plan = fc.plan.map((p, j) => { const a = j ? fc.plan[j - 1] : fc.u0, t = fc.plan.slice(0, j).reduce((s, q) => s + q.hold, 0) * m.Ts;
    return `<tr><td>${hms(fc.tAct + t)}</td><td>${p.hold * m.Ts / 60} min</td><td>${f(p.R, 2)}</td><td>${f(p.R - a.R, 3)}</td><td>${f(p.Q / 1000, 2)}</td><td>${f((p.Q - a.Q) / 1000, 3)}</td></tr>`; }).join('');
  const hist = L.slice(-8).reverse().map((q) => `<tr class="${/lost|fallback|held/.test(q.result || '') ? 'flt' : ''}"><td>${hms(q.tAct)}</td><td>${f(q.u0.R, 2)} → ${f(q.us[0].R, 2)}</td><td>${f(q.u0.Q / 1000, 2)} → ${f(q.us[0].Q / 1000, 2)}</td><td>${q.result || 'pending'}</td></tr>`).join('');
  return `<div class="fc-top"><span class="kh fc-l"><i class="l-sp"></i>set-point <i class="l-es"></i>estimate <i class="l-ms"></i>measured <i class="l-fm"></i>prediction, current plan <i class="l-b5"></i>50 % <i class="l-b9"></i>90 % <i class="l-imp"></i>implemented <i class="l-gp"></i>earlier plans</span></div>
  <div class="fc-g mpcg"><div class="fc-p"><div class="kh"><b>Controlled outputs</b></div><div class="kh"><b>Manipulated inputs</b></div>
    ${P('Distillate, % ABV', { d: 0, yr: YR.D, ...out('D', 'estDc', 'spD', 'AD', 0), spT: f(fc.sp[0], 1) })}${P('Reflux ratio $R$', { d: 0, yr: YR.R, ...inp(0, (r) => r.R) })}
    ${P('Bottoms, % ABV', { d: 3, yr: YR.B, ...out('B', 'estBc', 'spB', 'AB', 1), spT: f(fc.sp[1], 3) })}${P('Reboiler duty $Q$, kW', { d: 0, yr: YR.Q, ...inp(1, (r) => r.Qr / 1000) })}
    ${P('Reboiler level, % (PI loop, not MPC)', { d: 0, yr: YR.L, spF: op.reboilerLevelSP * 100, spT: f(op.reboilerLevelSP * 100, 0), lines: [{ get: () => op.reboilerLevelSP * 100, cls: 'sp' }, { get: (r) => r.level * 100, cls: 'es' }] })}${P('Bottoms flow $B$, L/h (PI loop, not MPC)', { d: 0, yr: YR.Bf, lines: [{ get: (r) => r.Blph, cls: 'imp' }] })}
  </div><div class="fc-r">
    <div class="fm"><h6>Current plan</h6><table class="dt-t"><tr><th>from</th><th>hold</th><th>${mt('$R$')}</th><th>${mt('$\\Delta R$')}</th><th>${mt('$Q$')}, kW</th><th>${mt('$\\Delta Q$')}</th></tr>${plan}</table><p class="dt-note">Only the first row is sent; the plan is recomputed every ${m.Ts} s.</p></div>
    <div class="fm"><h6>Implementation</h6><table class="dt-t"><tr><th>acting at</th><th>${mt('$R$')}</th><th>${mt('$Q$')}, kW</th><th>result</th></tr>${hist}</table></div>
  </div></div>`;
}
