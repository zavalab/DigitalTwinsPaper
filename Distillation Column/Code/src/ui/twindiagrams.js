// Live diagrams for the digital-twin panel (SVG strings, rebuilt on every panel refresh):
//   networkSVG — the information-flow network: every element that gathers, moves, stores or generates data
//   logicSVG   — the decision-making logic executed every control cycle, with the path the last cycle took
// Flow animation uses a negative animation-delay tied to the wall clock, so it stays continuous across rebuilds.
import { abv } from '../model/thermo.js';
import katex from 'katex';
import { svgT, mt } from './tex.js';
import { progress, bar, span } from './progress.js';
import { sensorText } from '../scene/sensors.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const f = (v, d = 2) => (v == null || !Number.isFinite(v) ? '–' : v.toFixed(d));
const phase = () => `style="animation-delay:-${((performance.now() / 1000) % 1.2).toFixed(2)}s"`;

// text block: first line bold title, rest small; centred in a box
function lines(x, y, w, arr, { align = 'middle', size = 12, gap = 15 } = {}) {
  const tx = align === 'middle' ? x + w / 2 : x + 8;
  return arr.map((l, i) => svgT(tx, y + i * gap, l, i === 0 ? 'tt' : 'ts', align, i === 0 ? `font-size="${size}"` : '', i === 0 ? size : 0)).join('');
}
function box(x, y, w, h, arr, cls = '', opt = {}) {
  const top = y + h / 2 - ((arr.length - 1) * (opt.gap ?? 15)) / 2 + 4;
  return `<g class="n ${cls}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${opt.rx ?? 8}"/>${lines(x, top, w, arr, opt)}</g>`;
}
function edge(pts, cls = '', label = '', lx, ly, anchor = 'middle') {
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0]},${p[1]}`).join(' ');
  return `<path d="${d}" class="e ${cls}" marker-end="url(#ah)" ${cls.includes('flow') ? phase() : ''}/>${label ? svgT(lx, ly, label, 'el', anchor) : ''}`;
}
const DEFS = `<defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" class="ahd"/></marker></defs>`;

function sensorState(s, t) {
  if (s.fault && s.fault !== 'ok') return 'bad';
  if (s.use === false) return 'off';
  if (s.lastArr == null || t - s.lastArr > 2 * s.period + s.delay + 30) return 'warn';
  return 'ok';
}

// ------------------------------------------------------------------ information-flow network
export function networkSVG(twin, col) {
  const c = twin.cfg, t = col.t, N = col.N, op = col.cfg.operation, e = twin.ext, P = progress(twin, t);
  const last = twin.cycles.filter((x) => !x.skipped && x.status?.mhe).slice(-1)[0], on = c.mode !== 'off', cmdOn = c.mode === 'auto', fl = on ? 'flow' : '';
  const res = (k, st) => (P[k].st === 'run' ? 'running' : P[k].st === 'wait' ? 'waiting' : st === 'nc' ? 'not converged' : st || '–');
  let s = `<g><text x="16" y="24" class="tt">Legend</text>` + [['ok', 'sensor OK'], ['bad', 'fault injected'], ['warn', 'no data or stale'], ['off', 'excluded from MHE']].map(([k, n], i) => `<circle cx="22" cy="${42 + i * 20}" r="5" class="d-${k}"/><text x="34" y="${46 + i * 20}" class="ts">${n}</text>`).join('')
    + `<path d="M16,124 h24" class="e flow" ${phase()}/><text x="46" y="128" class="ts">data, commands</text><path d="M16,144 h24" class="e phys"/><text x="46" y="148" class="ts">physical effect</text></g>`;
  s += box(16, 200, 150, 150, ['DC-100 column', 'physical plant (layer 2)', `distillate ${f(abv(col.x[0]), 1)} % ABV`, `bottoms ${f(abv(col.x[N + 1]), 3)} % ABV`, `$R$ = ${f(op.refluxRatio)}, $Q$ = ${f(op.reboilerDuty / 1000, 1)} kW`], 'plant', { gap: 19 });
  // sensors: one line each
  const S = twin.sensors, y0 = 36, rh = 27, ym = (i) => y0 + i * rh + 11.5;
  s += `<text x="220" y="24" class="tt">Sensors</text><text x="502" y="24" class="ts" text-anchor="end">reading, period (+ analyser delay)</text>`;
  S.forEach((q, i) => {
    const st = sensorState(q, t), y = ym(i) + 4;
    s += `<g class="n sen ${st}"><rect x="220" y="${ym(i) - 11.5}" width="290" height="23" rx="6"/><circle cx="233" cy="${ym(i)}" r="5" class="d-${st}"/><text x="245" y="${y}" class="tt">${q.tag}</text><text x="296" y="${y}" class="ts">${esc(q.name.replace(' temperature', ' T').replace(' (GC)', '').replace('analyser', 'GC'))}</text><text x="502" y="${y}" class="ts" text-anchor="end">${sensorText(q)}, ${q.period} s${q.delay ? ` + ${q.delay} s` : ''}</text></g>`;
    s += `<path d="M200,${ym(i)} H219" class="e"/><path d="M511,${ym(i)} H530" class="e ${fl}" ${phase()}/>`;
  });
  s += `<path d="M200,${ym(0)} V${ym(S.length - 1)}" class="e"/><path d="M530,${ym(0)} V${ym(S.length - 1)}" class="e ${fl}" ${phase()}/>` + edge([[166, 275], [199, 275]], 'phys') + edge([[530, 185], [558, 185]], fl);
  // external factors
  [['Weather service', `ambient ${f(e.amb, 1)} °C, cooling water ${f(e.cw, 1)} °C`, c.weather], ['Energy market', `electricity ${f(e.price * 100, 1)} ¢/kWh`, c.market], ['Upstream feed', `$z_F$ = ${f(op.feedX, 3)}, not measured`, true]]
    .forEach(([n, v, a], i) => { s += box(220, 378 + i * 54, 290, 42, [n, v], a ? '' : 'dim', { gap: 16 }); });
  s += edge([[220, 399], [128, 399], [128, 352]], 'phys', 'cooling water', 174, 391) + edge([[220, 507], [92, 507], [92, 352]], 'phys', 'feed', 160, 499);
  s += edge([[510, 399], [645, 399], [645, 253]], fl, 'every 60 s', 655, 330, 'start') + `<path d="M510,453 H645 V399" class="e ${fl}" ${phase()}/>`;
  s += box(560, 115, 170, 136, ['Field network', `latency ${c.netLatency} ± ${c.jitter} s`, `packet loss ${f(c.loss * 100, 0)} %`, `in flight ${twin.inflight.length}`, `lost ${twin.stats.lostPkts}`], 'net', { gap: 19 });
  const nRec = Object.values(twin.hist).reduce((a, h) => a + h.length, 0), ad = S.find((x) => x.id === 'AD');
  s += edge([[730, 185], [778, 185]], fl) + box(780, 115, 170, 136, ['Historian', 'sample and arrival times', `${nRec} records`, 'latest GC sample', ad?.lastT == null ? '–' : `${((t - ad.lastT) / 60).toFixed(0)} min old`], 'hist', { gap: 19 });
  // estimator, controller
  s += box(1000, 16, 224, 146, ['4 · MHE estimator', `window $H$ = ${twin.mhe.H} × ${c.Ts} s, ${last?.nMeas ?? '–'} data`, `compute time $\\tau_{\\mathrm{MHE}}$ = ${c.tauMHE} s`, `this cycle: ${span(P.mhe)}`, `result: ${res('mhe', last?.status.mhe)}`, ''], `cmp ${P.mhe.st === 'run' ? 'busy' : ''}`, { gap: 20 }) + bar('mhe', 1016, 142, 192, P, 9);
  s += box(1000, 238, 224, 160, ['5 · MPC controller', `horizon $P$ = ${twin.mpc.p} × ${twin.mpc.Ts} s`, `compute time $\\tau_{\\mathrm{MPC}}$ = ${c.tauMPC} s`, `this cycle: ${span(P.mpc)}`, `result: ${res('mpc', last?.mpcFail ? 'failed' : last?.status.mpc)}`, ''], `cmp ${P.mpc.st === 'run' ? 'busy' : ''}`, { gap: 21 }) + bar('mpc', 1016, 377, 192, P, 9);
  s += edge([[950, 150], [975, 150], [975, 90], [998, 90]], fl, 'data arrived by $t_k$', 962, 104, 'end');
  s += edge([[865, 251], [865, 300], [998, 300]], fl, 'bias $d$, price', 930, 292);
  s += edge([[1112, 162], [1112, 236]], P.mpc.st === 'run' ? 'flow' : '', '$\\hat x,\\ \\hat\\theta$', 1122, 204, 'start');
  s += box(1000, 478, 224, 84, ['Operator', `mode ${{ off: 'Off', observe: 'Observe', auto: 'MPC' }[c.mode]}`, `$c^{sp}$ = ${c.sp[0]} / ${c.sp[1]} % ABV`], 'opr', { gap: 20 });
  s += edge([[1150, 478], [1150, 400]], '', 'set-points', 1158, 444, 'start') + edge([[1070, 398], [1070, 476]], c.mode === 'observe' ? 'flow' : '', 'advice', 1062, 444, 'end');
  // commands and actuators
  s += box(780, 408, 170, 92, ['Command network', `latency $\\tau_{\\mathrm{net}}$ = ${c.cmdLatency} s`, cmdOn ? span(P.cmd) : 'advice only', ''], `net ${cmdOn ? '' : 'dim'} ${P.cmd.st === 'run' ? 'busy' : ''}`, { gap: 19 }) + bar('cmd', 796, 482, 138, P, 8);
  s += edge([[1000, 360], [865, 360], [865, 406]], cmdOn ? 'flow' : 'dim', 'moves $R, Q$', 930, 352);
  s += box(560, 548, 390, 52, ['Actuators', `splitter $R$ = ${f(op.refluxRatio)} (immediate), steam $Q$ = ${f(op.reboilerDuty / 1000, 2)} kW (lag ${c.valveTau} s)`], cmdOn ? '' : 'dim', { gap: 18 });
  s += edge([[865, 500], [865, 546]], cmdOn ? 'flow' : 'dim') + edge([[560, 574], [56, 574], [56, 352]], 'phys', 'valves move the plant', 380, 566);
  return `<svg class="dg netd" viewBox="0 0 1240 612" xmlns="http://www.w3.org/2000/svg">${DEFS}${s}</svg>`;
}

// ------------------------------------------------------------------ decision-making logic
// Boxes only: process steps are plain boxes, decisions are boxes with a "?" tag. Text is HTML inside
// foreignObject so equations render with KaTeX ($…$ segments).
const rich = (s) => String(s).split(/(\$[^$]+\$)/g).map((p) => (p.startsWith('$') ? katex.renderToString(p.slice(1, -1), { throwOnError: false, output: 'html' }) : esc(p).replace(/\n/g, '<br/>'))).join('');
function fbox(x, y, w, h, title, sub, cls = '', tag = '') {
  return `<g class="n ${cls}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6"/>${tag ? `<rect x="${x}" y="${y}" width="22" height="${h}" rx="6" class="qtag"/><text x="${x + 11}" y="${y + h / 2 + 5}" text-anchor="middle" class="qtxt">?</text>` : ''}
    <foreignObject x="${x + (tag ? 22 : 0)}" y="${y}" width="${w - (tag ? 22 : 0)}" height="${h}"><div xmlns="http://www.w3.org/1999/xhtml" class="fo"><b>${rich(title)}</b>${sub ? `<span>${rich(sub)}</span>` : ''}</div></foreignObject></g>`;
}
export function logicSVG(twin) {
  const c = twin.cfg, stage = twin.busy?.stage;
  const lastAny = twin.cycles.slice(-1)[0];
  const last = twin.cycles.filter((x) => !x.skipped && x.status?.cmd).slice(-1)[0];
  const hot = new Set(), bad = new Set(), hotE = new Set();
  if (lastAny?.skipped) { hot.add('start'); hot.add('busy'); bad.add('skip'); hotE.add('busy-skip'); }
  else if (last) {
    const S = last.status;
    ['start', 'busy', 'win', 'mhe', 'qmhe'].forEach((k) => hot.add(k)); hotE.add('busy-win');
    if (S.mhe === 'fail') { bad.add('olp'); hotE.add('qmhe-olp'); } else hotE.add('qmhe-pub');
    ['pub', 'mpc', 'qqp'].forEach((k) => hot.add(k)); if (c.delayComp) hot.add('dc');
    if (S.mpc === 'nc') { bad.add('fb'); hotE.add('qqp-fb'); } else hotE.add('qqp-mode');
    if (!(S.mpc === 'nc' && S.fallback !== 'shift')) {
      hot.add('qmode');
      if (S.cmd === 'advisory') { hot.add('adv'); hotE.add('qmode-adv'); }
      else { hot.add('qcmd'); hotE.add('qmode-cmd'); if (S.cmd === 'lost') { bad.add('lost'); hotE.add('qcmd-lost'); } else if (S.cmd === 'applied' || S.cmd === 'sent') { hot.add('act'); hotE.add('qcmd-act'); } }
    }
  }
  const busyNode = { mhe: 'mhe', mpc: 'mpc', net: 'qcmd' }[stage];
  const warnN = new Set(last?.status.mhe === 'nc' ? ['mhe', 'qmhe'] : []);
  const k = (id) => `${hot.has(id) ? 'hot' : ''} ${bad.has(id) ? 'bad' : ''} ${warnN.has(id) ? 'warnN' : ''} ${busyNode === id ? 'busy' : ''}`;
  const X = 230, W = 380, CX = X + W / 2, BX = 660, BW = 310, dy = 52, H = 40;
  const Y = (i) => 12 + i * dy;
  const lm = last || {}, T = c.tauMPC + c.cmdLatency;
  let s = '';
  const proc = (id, i, t, sub, extra = '') => { s += fbox(X, Y(i), W, H, t, sub, `${k(id)} ${extra}`); };
  const dec = (id, i, t, sub = '') => { s += fbox(X, Y(i), W, H, t, sub, `dec ${k(id)}`, '?'); };
  const side = (id, i, t, sub) => { s += fbox(BX, Y(i), BW, H, t, sub, `side ${k(id)}`); };
  const vline = (i, cls, lbl) => { s += edge([[CX, Y(i) + H], [CX, Y(i + 1) - 3]], cls, lbl || '', CX + 8, Y(i) + H + 9, 'start'); };
  const right = (i, id, lbl, badE = false) => { s += edge([[X + W, Y(i) + H / 2], [BX - 2, Y(i) + H / 2]], hotE.has(id) ? (badE ? 'badE' : 'hot') : '', lbl, (X + W + BX) / 2, Y(i) + H / 2 - 6); };

  s += fbox(X, Y(0), W, H, 'Cycle $k$ starts at $t_k = k\\,T_s$', `every $T_s = ${c.Ts}$ s of plant time`, `start ${k('start')}`);
  vline(0, hot.has('busy') ? 'hot' : '');
  dec('busy', 1, 'Previous cycle still running?', 'compute from cycle $k-1$ not finished');
  side('skip', 1, 'Skip cycle $k$ (overrun)', 'wait for $t_{k+1}$, keep current inputs $u_{k-1}$');
  right(1, 'busy-skip', 'yes', true);
  vline(1, hotE.has('busy-win') ? 'hot' : '', 'no');
  proc('win', 2, 'Build MHE window', `last $H = ${twin.mhe.H}$ samples, only data with $t_a \\le t_k$`);
  vline(2, hot.has('mhe') ? 'hot' : '');
  proc('mhe', 3, 'Solve MHE for $\\hat x_k,\\ \\hat\\theta = (\\eta, E, z_F)$', `$\\tau_{MHE} = ${c.tauMHE}$ s · last ${f(lm.mheMs, 1)} ms, ${lm.mheIters ?? '–'}/${twin.mhe.maxIt} iterations`);
  vline(3, hot.has('qmhe') ? 'hot' : '');
  dec('qmhe', 4, 'MHE solved?', last?.status.mhe === 'nc' ? 'iteration limit hit: estimate used, flagged' : 'stopping test met, finite cost');
  side('olp', 4, 'Fallback estimate (MHE failed)', '$\\hat x_k = f(\\hat x_{k-1}, u_{k-1})$, open loop');
  right(4, 'qmhe-olp', 'no', true);
  s += edge([[BX + BW / 2, Y(4) + H], [BX + BW / 2, Y(5) + H / 2], [X + W + 2, Y(5) + H / 2]], hotE.has('qmhe-olp') ? 'badE' : '');
  vline(4, hotE.has('qmhe-pub') ? 'hot' : '', 'yes');
  proc('pub', 5, 'Publish $\\hat x_k, \\hat\\theta$ and update bias $d = y_{GC} - h(\\hat x)$', 'output bias gives offset-free control');
  vline(5, hot.has('dc') || hot.has('mpc') ? 'hot' : '');
  proc('dc', 6, 'Delay compensation', c.delayComp ? `predict $\\hat x(t_k + \\tau_{MPC} + \\tau_{net})$, i.e. +${T} s` : 'OFF: MPC starts from the stale estimate', c.delayComp ? '' : 'dim');
  vline(6, hot.has('mpc') ? 'hot' : '');
  proc('mpc', 7, 'Solve MPC: $\\min_{\\Delta u} \\sum w\\,(c + d - c^{sp})^2 + r\\,\\Delta u^2$', `$\\tau_{MPC} = ${c.tauMPC}$ s · last ${f(lm.mpcMs, 1)} ms, ${lm.mpcIters ?? '–'}/${twin.mpc.maxIt} iterations`);
  vline(7, hot.has('qqp') ? 'hot' : '');
  dec('qqp', 8, 'QP converged?', '$\\|\\nabla_P\\| \\le \\epsilon$ within the iteration limit');
  side('fb', 8, 'Fallback', c.mpcFallback === 'shift' ? 'shift: apply the next move of the previous plan' : 'hold: keep $u_{k-1}$ (cycle ends)');
  right(8, 'qqp-fb', 'no', true);
  if (c.mpcFallback === 'shift') s += edge([[BX + BW / 2, Y(8) + H], [BX + BW / 2, Y(9) + 6], [X + W + 2, Y(9) + 6]], hotE.has('qqp-fb') ? 'badE' : '');
  vline(8, hotE.has('qqp-mode') ? 'hot' : '', 'yes');
  dec('qmode', 9, 'Mode = MPC (closed loop)?');
  side('adv', 9, 'Advisory (Observe mode)', 'show $u_k$ to the operator, valves unchanged');
  right(9, 'qmode-adv', 'no');
  vline(9, hotE.has('qmode-cmd') ? 'hot' : '', 'yes');
  dec('qcmd', 10, 'Command delivered over the network?', `latency $\\tau_{net} = ${c.cmdLatency}$ s, loss ${f(c.loss * 100, 0)} %`);
  side('lost', 10, 'Command lost', 'valves keep $u_{k-1}$');
  right(10, 'qcmd-lost', 'no', true);
  vline(10, hotE.has('qcmd-act') ? 'hot' : '', 'yes');
  proc('act', 11, 'Actuate $u_k = (R, Q)$', `reflux splitter now, steam valve with lag $\\tau_v = ${c.valveTau}$ s`);
  const PG = progress(twin, twin.col.t);
  [['mhe', 3], ['mpc', 7], ['cmd', 10]].forEach(([kk, i]) => { s += bar(kk, X + 30, Y(i) + H - 4, W - 60, PG, 3); });
  s += edge([[X, Y(11) + H / 2], [X - 34, Y(11) + H / 2], [X - 34, Y(0) + H / 2], [X - 2, Y(0) + H / 2]], '', 'next cycle', X - 40, Y(6), 'end');
  s += fbox(10, Y(7) - 22, 180, 84, 'Operator (HMI)', `mode ${{ off: 'Off', observe: 'Observe', auto: 'MPC' }[c.mode]}\nset-points $c^{sp}$: ${c.sp[0]} / ${c.sp[1]} % ABV\nweights, limits`, 'opr');
  s += edge([[190, Y(7) + H / 2], [X - 2, Y(7) + H / 2]], '');
  const L1 = last ? `Last completed cycle ${new Date(last.t0 * 1000).toISOString().slice(11, 19)}` : 'Waiting for the first completed cycle…';
  const L2 = last ? `MHE ${last.status.mhe} · MPC ${last.mpcFail ? 'failed' : last.status.mpc === 'nc' ? 'not converged' : last.status.mpc}${last.status.fallback ? ` (${last.status.fallback})` : ''} · command ${last.status.cmd}` : '';
  s += `<text x="${BX}" y="${Y(11) + 14}" class="tt" font-size="11.5">${esc(L1)}</text><text x="${BX}" y="${Y(11) + 29}" class="ts" font-size="11">${esc(L2)}</text>`;
  s += `<g transform="translate(${BX},${Y(11) + 40})"><rect width="14" height="10" rx="2" class="lg-hot"/><text x="20" y="9" class="ts">path taken</text><rect x="100" width="14" height="10" rx="2" class="lg-bad"/><text x="120" y="9" class="ts">failure branch</text><rect x="225" width="14" height="10" rx="2" class="lg-busy"/><text x="245" y="9" class="ts">running now</text></g>`;
  if (c.mode === 'off') s += `<text x="${BX}" y="${Y(0) + 24}" class="el warnt">Mode Off: logic idle, PI loops run the plant</text>`;
  return `<svg class="dg ${c.mode === 'off' ? 'off' : ''}" viewBox="0 0 980 ${Y(11) + 56}" xmlns="http://www.w3.org/2000/svg">${DEFS}${s}</svg>`;
}

// ------------------------------------------------------------------ process flow diagram with live operating conditions
export function pfdSVG(col, twin) {
  const op = col.cfg.operation, N = col.N, fd = col.feedState(), C = (K) => K - 273.15, ft = op.feedTray;
  const ctl = col.ctlCfg(), auto = twin.cfg.mode === 'auto';
  const lph = (m, x, T) => col.toLph(m, x, T ?? 298.15);
  const Dl = lph(col.D, col.x[0]), Bl = lph(col.B, col.x[N + 1]), Ll = lph(col.L[0], col.x[0]);
  let s = '';
  const sl = (pts, cls = 'pr') => `<path d="${pts.map((p, i) => `${i ? 'L' : 'M'}${p[0]},${p[1]}`).join(' ')}" class="e ${cls}" marker-end="url(#ah)"/>`;
  const sig = (pts) => `<path d="${pts.map((p, i) => `${i ? 'L' : 'M'}${p[0]},${p[1]}`).join(' ')}" class="e sig"/>`;
  const bub = (x, y, l1, l2, cls = '') => `<g class="n ib ${cls}"><circle cx="${x}" cy="${y}" r="19"/><text x="${x}" y="${y - 2}" text-anchor="middle" class="tt" font-size="9.5">${l1}</text><text x="${x}" y="${y + 9}" text-anchor="middle" class="ts" font-size="9">${l2}</text></g>`;
  const tag = (x, y, arr, anchor = 'start') => arr.map((l, i) => svgT(x, y + i * 13, l, i ? 'ts' : 'tt', anchor, `font-size="${i ? 10.5 : 11}"`, i ? 10.5 : 11)).join('');
  // column shell and trays
  const top = 130, ty = (i) => top + 22 + (i - 1) * 30;
  s += `<g class="n eq"><rect x="470" y="${top}" width="90" height="${ty(N) - top + 28}" rx="38"/></g>`;
  for (let i = 1; i <= N; i++) {
    const y = ty(i), left = i % 2 === 1;
    s += `<path d="M${left ? 476 : 492},${y} H${left ? 538 : 554}" class="tray"/><path d="M${left ? 538 : 492},${y} V${y + 13}" class="tray"/>`;
    s += `<text x="566" y="${y + 4}" class="ts" font-size="10"><tspan class="tt" font-size="10">${i}</tspan>  ${f(C(col.T[i]), 1)} °C · ${f(abv(col.x[i]), 1)} % ABV</text>`;
    const ts = twin.sensors.find((q) => q.kind === 'T' && q.stage === i);
    if (ts) s += `<g class="n"><circle cx="554" cy="${y - 8}" r="4.5" class="d-${sensorState(ts, col.t)}"/></g><text x="685" y="${y + 4}" class="tsen">${ts.tag} ${sensorText(ts)}</text>`;
  }
  s += `<text x="486" y="${top - 6}" text-anchor="end" class="tt" font-size="11">C-100</text>`;
  s += `<text x="462" y="${ty(N) + 20}" text-anchor="end" class="ts" font-size="10">${N} sieve trays</text>`;
  s += tag(566, top - 22, ['Tray · $T$ · liquid strength', `top ${f(col.P[1] / 1000, 1)} kPa · $\\Delta P$ ${f((col.P[N + 1] - col.P[1]) / 1000, 2)} kPa`]);
  // reboiler
  const rbY = ty(N) + 52;
  s += sl([[515, ty(N) + 28], [515, rbY - 2]]);
  s += `<g class="n eq"><rect x="460" y="${rbY}" width="110" height="56" rx="10"/></g>` + tag(515, rbY + 16, ['E-103 reboiler', `$Q_r$ = ${f(col.Qr / 1000, 2)} kW`, `${f(C(col.T[N + 1]), 1)} °C · level ${f(col.reboilerLevel * 100, 0)} %`], 'middle');
  s += `<path d="M515,${rbY + 74} V${rbY + 58}" class="e heat" marker-end="url(#ah)"/><text x="522" y="${rbY + 74}" class="ts" font-size="10">electric heat</text>`;
  // bottoms
  const bY = rbY + 40;
  s += sl([[570, bY], [1075, bY]]);
  s += `<path d="M700,${bY - 7} L712,${bY} L700,${bY + 7} Z M724,${bY - 7} L712,${bY} L724,${bY + 7} Z" class="valve"/><text x="712" y="${bY + 20}" text-anchor="middle" class="ts" font-size="9.5">FV-102</text>`;
  s += tag(790, bY - 24, ['Bottoms (stillage)', `${f(Bl, 1)} L/h · ${f(abv(col.x[N + 1]), 3)} % ABV · ${f(C(col.T[N + 1]), 0)} °C`]);
  s += bub(660, rbY - 4, 'LIC', '101', ctl.level.mode === 'auto' ? 'auto' : 'man') + sig([[641, rbY - 4], [572, rbY + 10]]) + sig([[676, rbY + 6], [710, bY - 8]]);
  s += bub(1010, bY - 30, 'AI', '302', 'an') + sig([[1010, bY - 11], [1010, bY]]);
  // condenser, drum, reflux, distillate
  s += sl([[515, top], [515, 60], [628, 60]]);
  s += svgT(522, 94, `$V_1$ ${f(col.V[1] * 1000, 0)} mmol/s · ${f(C(col.T[1]), 1)} °C`, 'ts', 'start', '', 10);
  s += `<g class="n eq"><rect x="630" y="40" width="116" height="40" rx="18"/></g>` + tag(688, 57, ['E-102 condenser', `$Q_c$ = ${f(col.Qc / 1000, 2)} kW`], 'middle');
  s += `<path d="M666,14 V38" class="e cw" marker-end="url(#ah)"/><path d="M710,40 V16" class="e cw" marker-end="url(#ah)"/>`;
  s += tag(746, 22, [`Cooling water ${f(op.coolingWaterLpm, 1)} L/min`, `in ${f(C(op.coolingWaterT), 1)} °C → out ${f(C(col.cwOutT ?? op.coolingWaterT), 1)} °C${col.vent > 1e-6 ? ' · VENTING' : ''}`]);
  s += sl([[746, 60], [830, 60], [830, 140]]);
  s += `<g class="n eq"><rect x="782" y="142" width="114" height="44" rx="20"/></g>` + tag(839, 160, ['D-101 splitter', `$R = L/D$ = ${f(op.refluxRatio, 2)}`], 'middle');
  s += sl([[782, 172], [777, 172], [777, top + 12], [562, top + 12]]);
  s += tag(800, 214, ['Reflux', `${f(Ll, 1)} L/h · ${f(C(col.TreflActual ?? col.Trefl ?? col.T[0]), 1)} °C`]);
  const dY = 164;
  s += sl([[896, dY], [1075, dY]]);
  s += tag(905, dY - 30, ['Distillate', `${f(Dl, 2)} L/h · ${f(abv(col.x[0]), 1)} % ABV`]);
  s += bub(1010, dY + 34, 'AI', '301', 'an') + sig([[1010, dY + 15], [1010, dY]]);
  // flow meters, reboiler temperature, sensor readings
  const sid = (k) => twin.sensors.find((q) => q.id === k), rd = (k, x, y) => `<text x="${x}" y="${y}" text-anchor="middle" class="tsen">${sensorText(sid(k))}</text>`;
  s += bub(732, 108, 'FI', '201', 'an') + sig([[732, 127], [732, 142]]) + rd('FL', 790, 112) + bub(948, dY + 34, 'FI', '202', 'an') + sig([[948, dY + 15], [948, dY]]) + rd('FD', 944, dY + 66) + rd('AD', 1014, dY + 66);
  s += bub(425, rbY + 28, 'TI', String(100 + N + 1), 'an') + sig([[444, rbY + 28], [460, rbY + 28]]) + rd(`T${N + 1}`, 425, rbY + 60) + rd('AB', 1060, bY - 26);
  s += `<g class="n"><circle cx="30" cy="100" r="4.5" class="d-ok"/></g><text x="40" y="104" class="ts">temperature sensor (odd trays)</text>`;
  // feed train
  const fY = ty(ft);
  s += `<g class="n eq"><rect x="24" y="${fY + 120}" width="96" height="74" rx="6"/></g>` + tag(72, fY + 140, ['TK-100 feed', `${f(abv(op.feedX), 1)} % ABV`, `${f(C(op.ambientT), 1)} °C`], 'middle');
  s += sl([[120, fY + 170], [150, fY + 170]]);
  s += `<g class="n eq"><circle cx="166" cy="${fY + 170}" r="15"/></g><text x="166" y="${fY + 200}" text-anchor="middle" class="ts" font-size="10">P-101</text>`;
  s += sl([[181, fY + 170], [218, fY + 170]]);
  s += `<g class="n eq"><rect x="220" y="${fY + 150}" width="110" height="40" rx="8"/></g>` + tag(275, fY + 167, ['E-101 preheater', `$Q_F$ = ${f(fd.Qpre / 1000, 2)} kW`], 'middle');
  s += sl([[330, fY + 170], [384, fY + 170], [384, fY], [468, fY]]);
  s += tag(262, fY - 36, ['Feed', `${f(op.feedFlowLph, 1)} L/h · ${f(C(fd.Tf), 1)} °C`, `$q$ = ${f(fd.q, 2)} → tray ${ft}`]);
  // controllers
  const trayL = ctl.tray, topL = ctl.top;
  const mT = auto ? 'MPC' : trayL.mode === 'auto' ? 'auto' : 'man', mR = auto ? 'MPC' : topL.mode === 'auto' ? 'auto' : 'man';
  s += bub(420, ty(topL.tray) - 40, 'TIC', String(100 + topL.tray), mR === 'man' ? 'man' : 'auto') + sig([[439, ty(topL.tray) - 36], [474, ty(topL.tray)]]);
  s += bub(420, ty(trayL.tray) + 30, 'TIC', String(100 + trayL.tray), mT === 'man' ? 'man' : 'auto') + sig([[439, ty(trayL.tray) + 26], [474, ty(trayL.tray)]]);
  s += tag(230, ty(topL.tray) - 48, [`TIC-${100 + topL.tray} → reflux ratio`, mR === 'MPC' ? 'off: MPC sets $R$' : `${mR}${topL.sp ? ` · SP ${f(topL.sp - 273.15, 1)} °C` : ''}`]);
  s += tag(230, ty(trayL.tray) + 30, [`TIC-${100 + trayL.tray} → reboiler duty`, mT === 'MPC' ? 'off: MPC sets $Q$' : `${mT}${trayL.sp ? ` · SP ${f(trayL.sp - 273.15, 1)} °C` : ''}`]);
  if (auto) s += box(24, 20, 200, 56, ['MPC (twin layer 5)', `$R$ = ${f(op.refluxRatio, 2)}, $Q$ = ${f(op.reboilerDuty / 1000, 2)} kW`, `$c^{sp}$ = ${twin.cfg.sp[0]} / ${twin.cfg.sp[1]} % ABV`], 'cmp', { size: 11, gap: 14 });
  // stream table
  const rows = [
    ['Feed', op.feedFlowLph, fd.F, abv(op.feedX), C(fd.Tf)],
    ['Reflux', Ll, col.L[0], abv(col.x[0]), C(col.TreflActual ?? col.T[0])],
    ['Distillate', Dl, col.D, abv(col.x[0]), C(col.TreflActual ?? col.T[0])],
    ['Bottoms', Bl, col.B, abv(col.x[N + 1]), C(col.T[N + 1])],
  ];
  const sx = 24, sy = rbY - 10;
  s += `<text x="${sx}" y="${sy}" class="tt" font-size="11">Stream table</text>`;
  ['Stream', 'L/h', 'mmol/s', '% ABV', '°C'].forEach((h, j) => { s += `<text x="${sx + [0, 120, 180, 250, 320][j] + (j ? 40 : 0)}" y="${sy + 17}" class="ts" font-size="10" text-anchor="${j ? 'end' : 'start'}">${h}</text>`; });
  rows.forEach((r, i) => {
    const y = sy + 33 + i * 15;
    s += `<text x="${sx}" y="${y}" class="tt" font-size="10.5">${r[0]}</text>`;
    [f(r[1], 2), f(r[2] * 1000, 1), f(r[3], r[3] < 1 ? 3 : 1), f(r[4], 1)].forEach((v, j) => { s += `<text x="${sx + [120, 180, 250, 320][j] + 40}" y="${y}" class="ts" font-size="10.5" text-anchor="end">${v}</text>`; });
  });
  return `<svg class="dg pfd" viewBox="0 0 1090 ${rbY + 82}" xmlns="http://www.w3.org/2000/svg">${DEFS}${s}</svg>`;
}
