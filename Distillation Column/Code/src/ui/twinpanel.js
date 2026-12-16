// "Digital twin" panel: one tab per layer of the design protocol, plus the information flow between them.
//   Architecture · 3 Data & sensors · Information flow · 4 Inference (MHE) · 5 Decisions (MPC)
// (Layer 1 is the 3D view itself; layer 2 is the plant model, summarised on the Architecture tab.)
import { abv } from '../model/thermo.js';
import { FAULTS } from '../twin/twin.js';
import { networkSVG, logicSVG, pfdSVG } from './twindiagrams.js';
import { forecastView, mpcView } from './forecast.js';
import { renderEquations } from './equations.js';
import { texDOM, liftMath } from './tex.js';
import { tempUncView } from './tempunc.js';
import { modelCard } from './twinmodel.js';
import { formulationCard, lastSolve } from './twinformulation.js';

const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim() || '#888';
const fmtT = (t) => { const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = Math.floor(t % 60); return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`; };
const f = (v, d = 2) => (v == null || !Number.isFinite(v) ? '–' : v.toFixed(d));
function setupCanvas(cv) {
  const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
  g.font = '11px Inter, system-ui, sans-serif'; return { g, w, h };
}
const PAL = { a: '#4ea1ff', b: '#ffb84a', c: '#3ddc97', d: '#ff6b8a', e: '#c99bff', grey: '#8592a3' };

export function initTwinPanel({ twin, col, $, logEvent, onClose, stage }) {
  const state = { open: false, tab: 'arch' };
  const panel = $('dtPanel'), body = $('dtBody');

  // ------------------------------------------------------------------ tabs
  $('dtTabs').addEventListener('click', (e) => { const b = e.target.closest('button[data-t]'); if (!b) return; state.tab = b.dataset.t; markButtons(); render(true); });
  $('btnDT').addEventListener('click', () => { if (state.open && (state.tab === 'pfd' || state.tab === 'net')) { state.tab = 'arch'; markButtons(); render(true); } else { if (state.tab === 'pfd' || state.tab === 'net') state.tab = 'arch'; toggle(); } });
  const quick = (id, t) => $(id)?.addEventListener('click', () => { if (state.open && state.tab === t) toggle(false); else openTab(t); });
  quick('btnPFD', 'pfd'); quick('btnNet', 'net');
  $('dtClose').addEventListener('click', () => toggle(false));
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && state.open) toggle(false); });
  function toggle(on = !state.open) { state.open = on; panel.hidden = !on; markButtons(); if (on) render(true); else onClose?.(); }
  function markButtons() {
    const t = state.open ? state.tab : null;
    $('btnDT').classList.toggle('on', !!t && t !== 'pfd' && t !== 'net');
    $('btnPFD')?.classList.toggle('on', t === 'pfd'); $('btnNet')?.classList.toggle('on', t === 'net');
  }

  // ------------------------------------------------------------------ operator card (Control tab)
  function renderOperator() {
    const c = twin.cfg, last = twin.cycles.filter((x) => !x.skipped).slice(-1)[0];
    $('opTwin').innerHTML = `
      <div class="op-h"><b>Advanced control (MPC)</b><span class="seg" id="opMode">${['off', 'observe', 'auto'].map((m) => `<button data-m="${m}" class="${c.mode === m ? 'on' : ''}">${{ off: 'Off', observe: 'Observe', auto: 'MPC' }[m]}</button>`).join('')}</span></div>
      <div class="op-grid">
        <label><span>Distillate set-point [% ABV]</span><input type="number" id="opSpD" step="0.5" min="50" max="96" value="${c.sp[0]}"></label>
        <label><span>Bottoms set-point [% ABV]</span><input type="number" id="opSpB" step="0.01" min="0.001" max="2" value="${c.sp[1]}"></label>
      </div>
      <div class="op-st">${c.mode === 'off' ? 'Twin layers off: no sensing, estimation or MPC.' : c.mode === 'observe'
        ? 'Observe: sensors → MHE run every cycle; MPC computes advice but does not move the valves.'
        : 'MPC is driving reflux ratio and reboiler duty (temperature PI loops off).'}
        ${last ? `<br>Last cycle ${fmtT(last.t0)}: MHE <i class="st-${last.status.mhe}">${last.status.mhe ?? 'running'}</i> · MPC <i class="st-${last.status.mpc}">${last.status.mpc === 'nc' ? 'not converged' : (last.status.mpc ?? 'running')}</i> · ${last.status.cmd || ''}` : ''}</div>
      <button class="wide" id="opOpen">Open digital-twin layers</button>`;
  }
  $('opTwin').addEventListener('click', (e) => {
    const b = e.target.closest('#opMode button'); if (b) { twin.setMode(b.dataset.m); logEvent(`Twin mode → ${b.textContent}`); renderOperator(); render(true); return; }
    if (e.target.closest('#opOpen')) toggle(true);
  });
  $('opTwin').addEventListener('change', (e) => {
    if (e.target.id === 'opSpD') { twin.cfg.sp[0] = +e.target.value; logEvent(`MPC SP distillate → ${e.target.value} % ABV`); }
    if (e.target.id === 'opSpB') { twin.cfg.sp[1] = +e.target.value; logEvent(`MPC SP bottoms → ${e.target.value} % ABV`); }
  });

  // ------------------------------------------------------------------ content per tab
  function render(force = false) {
    renderOperator.lastT = renderOperator.lastT || 0;
    if (document.activeElement?.closest?.('#opTwin') == null) renderOperator();
    if (!state.open) return;
    $('dtTabs').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.t === state.tab));
    const focusInBody = document.activeElement && body.contains(document.activeElement) && /INPUT|SELECT/.test(document.activeElement.tagName);
    if (focusInBody && !force) { live(); return; }
    // read-only: people explore through the scenarios, so settings are shown but not edited
    setTimeout(() => body.querySelectorAll('input, select').forEach((el) => { el.disabled = true; }), 0);
    body.innerHTML = { arch, pfd, phys, sensors, net, flow, mhe, mpc, fc, logic }[state.tab]();
    texDOM(body); liftMath(body);
    live();
  }

  // ---- diagram pages
  function pfd() {
    return `<p class="dt-intro">Process flow diagram of the plant (layer 2) with live operating conditions: equipment, streams, instruments and who is moving each valve.</p><div class="dg-wrap">${pfdSVG(col, twin)}</div>`;
  }
  function phys() {
    return `<p class="dt-intro">The plant: a dynamic tray-by-tray MESH model with live values, shown for tray ${stage()}. Click a tray in the 3D view to see its numbers.</p><div id="eqBody">${renderEquations(col, stage())}</div>`;
  }
  function net() {
    return `<p class="dt-intro">Information-flow network: every element that gathers, moves, stores or generates data. Sensors and external sources feed the field network and the historian. The estimator and controller compute, and commands return through the command network to the actuators. Animated lines carry data. Status colours update live.</p><div class="dg-wrap">${networkSVG(twin, col)}</div>`;
  }
  function logic() {
    const v = state.logicView || 'flow';
    const seg = `<span class="seg dt-sub"><button data-lv="flow" class="${v === 'flow' ? 'on' : ''}">Flowchart</button><button data-lv="diag" class="${v === 'diag' ? 'on' : ''}">Solver diagnostics</button></span>`;
    if (v === 'flow') return `<div class="dt-head">${seg}<p class="dt-intro">Decision-making logic run every control cycle. Blue marks the path the last cycle took, amber a solver that stopped short of convergence, red a failure branch, and a pulsing outline the step running now.</p></div><div class="dg-wrap">${logicSVG(twin)}</div>`;
    return `<div class="dt-head">${seg}<p class="dt-intro">Solve time, iterations and outcome of every MHE and MPC problem. <b>Not converged</b> means the iteration limit was hit before the stopping test: the MHE estimate is still used (flagged), and the MPC falls back to <i>${twin.cfg.mpcFallback}</i>. <b>Failed</b> means a numerical failure or an injected fault, which triggers the fallback branch. Solve times are wall-clock on this computer. The plant-time budgets τ are set on the Timing tab.</p></div>
      <div class="dt-stats">${solverStats()}</div>
      <div class="dt-two eq"><canvas id="dtSolveT" class="dt-chart tall"></canvas><canvas id="dtSolveIt" class="dt-chart tall"></canvas></div>
      <div class="dt-scroll">${solverTable()}</div>`;
  }
  const pct = (a, q) => { if (!a.length) return null; const b = [...a].sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(q * b.length))]; };
  function solverStats(only) {
    const C = twin.cycles.filter((c2) => !c2.skipped && c2.status?.mhe);
    const row = (name, ms, it, ok, nc, fl, extra) => `<span><b>${name}</b></span><span>solves <b>${ms.length}</b></span><span>mean <b>${f(ms.reduce((a, b) => a + b, 0) / (ms.length || 1), 1)} ms</b></span><span>p95 <b>${f(pct(ms, 0.95), 1)} ms</b></span><span>max <b>${f(ms.length ? Math.max(...ms) : null, 1)} ms</b></span><span>mean iterations <b>${f(it.reduce((a, b) => a + b, 0) / (it.length || 1), 1)}</b></span><span class="st-ok">converged <b>${ok}</b></span><span class="st-nc">not converged <b>${nc}</b></span><span class="st-fail">failed <b>${fl}</b></span>${extra}`;
    const M = C.filter((c2) => c2.status.mhe !== 'fail' || c2.mheMs > 0);
    const P = C.filter((c2) => c2.status.mpc);
    const A = `<div class="sv-row">${row('MHE', M.map((c2) => c2.mheMs), M.map((c2) => c2.mheIters || 0), C.filter((c2) => c2.status.mhe === 'ok').length, C.filter((c2) => c2.status.mhe === 'nc').length, C.filter((c2) => c2.status.mhe === 'fail').length, `<span>iteration limit <b>${twin.mhe.maxIt}</b></span>`)}</div>`, B = `<div class="sv-row">${row('MPC', P.filter((c2) => c2.mpcMs > 0).map((c2) => c2.mpcMs), P.filter((c2) => c2.mpcMs > 0).map((c2) => c2.mpcIters || 0), P.filter((c2) => c2.status.mpc === 'ok').length, P.filter((c2) => c2.status.mpc === 'nc' && !c2.mpcFail).length, P.filter((c2) => c2.mpcFail).length, `<span>iteration limit <b>${twin.mpc.maxIt}</b></span>`)}</div>`;
    return only === 'mhe' ? A : only === 'mpc' ? B : A + B;
  }
  function solverTable() {
    const C = twin.cycles.slice(-9).reverse();
    const st = (k, why) => `<i class="st-${k}">${{ ok: 'converged', nc: 'not converged', fail: 'failed' }[k] ?? '–'}</i>${why && k !== 'ok' ? ` <small>${why}</small>` : ''}`;
    return `<table class="dt-t"><tr><th>Cycle</th><th>MHE ms</th><th>it</th><th>fit χ²/n</th><th>MHE outcome</th><th>MPC ms</th><th>it</th><th>MPC outcome</th><th>Action</th></tr>
      ${C.map((c2) => c2.skipped ? `<tr class="flt"><td>${fmtT(c2.t0)}</td><td colspan="8">skipped: previous cycle still running (overrun)</td></tr>` : `<tr class="${c2.status.mhe === 'fail' || c2.status.mpc === 'nc' ? 'flt' : c2.status.mhe === 'nc' ? 'stale' : ''}"><td>${fmtT(c2.t0)}</td><td>${f(c2.mheMs, 1)}</td><td>${c2.mheIters ?? '–'}</td><td>${f(c2.mheFit, 2)}</td><td>${st(c2.status.mhe, c2.mheWhy)}</td><td>${c2.status.mpc ? f(c2.mpcMs, 1) : '…'}</td><td>${c2.status.mpc ? c2.mpcIters : '…'}</td><td>${c2.status.mpc ? st(c2.mpcFail ? 'fail' : c2.status.mpc, c2.mpcWhy) : '<small>running</small>'}</td><td>${c2.status.fallback ? `fallback: ${c2.status.fallback} · ` : ''}${c2.status.cmd || '…'}</td></tr>`).join('')}</table>`;
  }
  function drawSolve(cv, kind) {
    const { g, w, h } = setupCanvas(cv);
    const C = twin.cycles.filter((c2) => !c2.skipped && c2.status?.mhe).slice(-120);
    const iters = kind === 'it', k = cv.dataset.k, sM = k !== 'mpc', sP = k !== 'mhe';
    title(g, iters ? 'Iterations used (% of limit)' : 'Solve time per cycle', iters ? `100 % = limit (MHE ${twin.mhe.maxIt}, MPC ${twin.mpc.maxIt}); at the limit = not converged` : 'wall-clock ms · ○ not converged · × failed');
    if (C.length < 2) { g.fillStyle = css('--muted'); g.fillText('Waiting for control cycles…', 10, 50); return; }
    const mhe = C.map((c2) => [c2.t0, iters ? 100 * (c2.mheIters || 0) / twin.mhe.maxIt : c2.mheMs]);
    const mpc = C.filter((c2) => c2.status.mpc && c2.mpcMs > 0).map((c2) => [c2.t0, iters ? 100 * c2.mpcIters / twin.mpc.maxIt : c2.mpcMs]);
    const hi = iters ? 110 : 30;   // fixed; slower solves are marked at the top
    const { X, Y } = axes(g, w, h, { l: 46, r: 12, t: 42, b: 32 }, [C[0].t0, C[C.length - 1].t0], [0, hi], 'Plant time (h:mm)', iters ? '% of limit' : 'ms', (v) => fmtT(v).slice(0, 5), (v) => v.toFixed(!iters && hi < 10 ? 1 : 0));
    if (iters) { g.strokeStyle = PAL.d; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(X(C[0].t0), Y(100)); g.lineTo(X(C[C.length - 1].t0), Y(100)); g.stroke(); g.setLineDash([]); }
    const top1 = (a) => a.map(([t, v]) => [t, Math.min(v, hi)]);
    if (sM) poly(g, top1(mhe), X, Y, PAL.a, 1.8); if (sP) poly(g, top1(mpc), X, Y, PAL.e, 1.8);
    for (const c2 of C) {
      const mark = (val, st2) => { const x = X(c2.t0), y = Y(Math.min(val, hi)); g.lineWidth = 2;
        if (st2 === 'nc') { g.strokeStyle = PAL.b; g.beginPath(); g.arc(x, y, 5, 0, 7); g.stroke(); }
        if (st2 === 'fail') { g.strokeStyle = PAL.d; g.beginPath(); g.moveTo(x - 5, y - 5); g.lineTo(x + 5, y + 5); g.moveTo(x + 5, y - 5); g.lineTo(x - 5, y + 5); g.stroke(); } };
      if (sM) mark(iters ? 100 * (c2.mheIters || 0) / twin.mhe.maxIt : c2.mheMs, c2.status.mhe);
      if (sP && c2.status.mpc) mark(iters ? 100 * c2.mpcIters / twin.mpc.maxIt : c2.mpcMs, c2.mpcFail ? 'fail' : c2.status.mpc);
    }
    legend(g, [...(sM ? [['MHE', PAL.a]] : []), ...(sP ? [['MPC', PAL.e]] : [])], w - 90, 18);
  }

  // ---- Architecture: the five layers and the flow between them
  function arch() {
    const c = twin.cfg, last = twin.cycles.filter((x) => !x.skipped).slice(-1)[0] || {};
    const okS = twin.sensors.filter((s) => s.fault === 'ok').length;
    const e2e = last.act ? last.act - last.t0 : last.mpcEnd ? last.mpcEnd - last.t0 : null;
    const L = (n, title, role, lines, tab) => `<div class="ly"><div class="ly-n">${n}</div><div class="ly-b"><b>${title}</b><span class="ly-r">${role}</span><div class="ly-l">${lines}</div></div>${tab ? `<button class="ly-go" data-t="${tab}">Open →</button>` : ''}</div>`;
    return `<p class="dt-intro">Five layers, connected by an information-flow model. Data moves up (sensors → historian → estimator), decisions move down (controller → network → valves); every hop takes time and can fail.</p>
    <div class="layers">
      ${L(5, 'Decision-making', 'Model predictive control toward operator set-points', `Mode <b>${{ off: 'off', observe: 'observe (advisory)', auto: 'MPC in control' }[c.mode]}</b> · SP ${c.sp[0]} % ABV top, ${c.sp[1]} % ABV bottoms · last solve ${f(last.mpcMs, 1)} ms, ${last.mpcIters ?? '–'} iterations, <i class="st-${last.status?.mpc}">${last.status?.mpc ?? '–'}</i>`, 'mpc')}
      <div class="ly-arrow">▲ estimate x̂, θ̂ &nbsp; · &nbsp; ▼ moves R, Q (after τ<sub>MPC</sub> ${c.tauMPC} s + network ${c.cmdLatency} s)</div>
      ${L(4, 'Inference', 'Moving horizon estimation of states and parameters', `Window ${twin.mhe.H} × ${c.Ts} s · last solve ${f(last.mheMs, 1)} ms on ${last.nMeas ?? '–'} measurements · θ̂: η ${f(twin.est?.theta.eta)}, E ${f(twin.est?.theta.E)}, z<sub>F</sub> ${f(twin.est?.theta.zF, 3)} · <i class="st-${last.status?.mhe}">${last.status?.mhe ?? '–'}</i>`, 'mhe')}
      <div class="ly-arrow">▲ time-stamped samples in the historian (sensor delay + network ${c.netLatency} ± ${c.jitter} s, loss ${Math.round(c.loss * 100)} %)</div>
      ${L(3, 'Data, sensors & information flow', 'Sensors, analysers, external data and the network between layers', `${twin.sensors.length} sensors (${okS} healthy) · weather ${f(twin.ext.amb, 1)} °C · energy $${f(twin.ext.price, 3)}/kWh · cycle ${c.Ts} s · last end-to-end delay ${e2e != null ? f(e2e, 0) + ' s' : '–'} · overruns ${twin.stats.overruns}`, 'sensors')}
      <div class="ly-arrow">▲ physical quantities sampled from the plant &nbsp; · &nbsp; ▼ valve positions applied (steam valve lag ${c.valveTau} s)</div>
      ${L(2, 'Physical model', 'The plant: full dynamic MESH column (stands in for the real column)', `${col.N} trays · NRTL VLE · tray hydraulics · plant time ${fmtT(col.t)} · true distillate ${f(abv(col.x[0]), 1)} % ABV, bottoms ${f(abv(col.x[col.N + 1]), 3)} % ABV`, 'phys')}
      ${L(1, '3D rendering', 'Geometry of the column and lab for orientation', 'Sensor tags, alarms and flows drawn on the 3D model', null)}
    </div>
    <h5>Information flow — last cycles <small>(bars: MHE, MPC, network; dashed line: next cycle due)</small></h5>
    <canvas id="dtGantt" class="dt-gantt"></canvas>`;
  }

  // ---- Data & sensors
  function sensors() {
    const c = twin.cfg, now = col.t;
    const rows = twin.sensors.map((s) => {
      const tru = twin.truth(s), age = s.lastT != null ? now - s.lastT : null;
      const stale = age == null || age > Math.max(3 * s.period, s.delay + 3 * s.period);
      const d = s.kind === 'flowL' || s.kind === 'flowD' ? 4 : s.kind === 'abvB' ? 3 : 2;
      return `<tr class="${s.fault !== 'ok' ? 'flt' : stale ? 'stale' : ''}"><td><b>${s.tag}</b><br><small>${s.name}</small></td><td>${s.period} s</td><td>${s.delay} s</td><td>±${s.noise}</td>
        <td>${f(s.last, d)}</td><td>${f(tru, d)}</td><td>${age == null ? '–' : f(age, 0) + ' s'}</td><td>${s.sent}/${s.lost}</td>
        <td><label class="chk"><input type="checkbox" data-use="${s.id}" ${s.use !== false ? 'checked' : ''}></label></td>
        <td><select data-fault="${s.id}">${FAULTS.map((x) => `<option ${x === s.fault ? 'selected' : ''}>${x}</option>`).join('')}</select></td></tr>`;
    }).join('');
    return `<p class="dt-intro">Every measurement is a sample: taken on its own schedule, delayed inside the instrument (analysers), noisy, and sent over the network. The MHE only sees what has <b>arrived</b>. Inject faults per sensor; untick “MHE” to hide a sensor from the estimator.</p>
      <div class="dt-scroll"><table class="dt-t"><thead><tr><th>Sensor</th><th>Period</th><th>Delay</th><th>Noise</th><th>Last received</th><th>True now</th><th>Age</th><th>Sent/lost</th><th>MHE</th><th>Fault</th></tr></thead><tbody>${rows}</tbody></table></div>
      <h5>External factors</h5>
      <div class="dt-ext">
        <label class="row"><input type="checkbox" data-cfg="weather" ${c.weather ? 'checked' : ''}> Weather → ambient ${f(twin.ext.amb, 1)} °C, cooling water ${f(twin.ext.cw, 1)} °C</label>
        <label class="row"><input type="checkbox" data-cfg="market" ${c.market ? 'checked' : ''}> Energy market → $${f(twin.ext.price, 3)} per kWh (evening peak) · duty cost $${f(col.Qr / 1000 * twin.ext.price, 2)}/h</label>
        <label class="row"><input type="checkbox" data-cfg="feedDrift" ${c.feedDrift ? 'checked' : ''}> Upstream fermenter → feed composition drifts (true z<sub>F</sub> ${f(col.cfg.operation.feedX, 3)}, not measured)</label>
      </div>
      <canvas id="dtExt" class="dt-chart"></canvas>`;
  }

  // ---- Information flow
  function flow() {
    const c = twin.cfg, st = twin.stats, done = twin.cycles.filter((x) => !x.skipped && x.act);
    const e2e = done.length ? done.reduce((a, x) => a + (x.act - x.t0), 0) / done.length : null;
    const num = (k, label, step, min, max, unit) => `<label><span>${label}</span><input type="number" data-num="${k}" step="${step}" min="${min}" max="${max}" value="${k === 'loss' ? c[k] * 100 : c[k]}"><em>${unit}</em></label>`;
    return `<p class="dt-intro">Timing and reliability of every hop. When the solvers are slower than the cycle (τ<sub>MHE</sub> + τ<sub>MPC</sub> &gt; T<sub>s</sub>), cycles are skipped. Scenario 4 does this.</p>
      <div class="dt-form">
        ${num('Ts', 'Control cycle T<sub>s</sub>', 10, 20, 900, 's')}${num('netLatency', 'Sensor network latency', 1, 0, 300, 's')}${num('jitter', 'Network jitter', 1, 0, 120, 's')}
        ${num('loss', 'Packet loss', 1, 0, 90, '%')}${num('tauMHE', 'MHE compute time τ<sub>MHE</sub>', 5, 0, 900, 's')}${num('tauMPC', 'MPC compute time τ<sub>MPC</sub>', 5, 0, 900, 's')}
        ${num('cmdLatency', 'Controller → valve latency', 1, 0, 300, 's')}${num('valveTau', 'Steam valve lag', 5, 0, 600, 's')}
        ${num('mheFailP', 'MHE failure probability', 0.05, 0, 1, '')}${num('mpcFailP', 'MPC non-convergence probability', 0.05, 0, 1, '')}
        <label><span>MPC iteration budget</span><input type="number" data-mpcit step="50" min="5" max="5000" value="${twin.mpc.maxIt}"><em></em></label>
        <label><span>If MPC fails</span><select data-sel="mpcFallback"><option value="hold" ${c.mpcFallback === 'hold' ? 'selected' : ''}>hold last input</option><option value="shift" ${c.mpcFallback === 'shift' ? 'selected' : ''}>use previous plan</option></select><em></em></label>
      </div>
      <div class="dt-btns"><label class="row"><input type="checkbox" data-cfg="delayComp" ${c.delayComp ? 'checked' : ''}> Delay compensation (MPC predicts the state at actuation time)</label>
        <button data-fail="mhe">Fail next MHE</button><button data-fail="mpc">Fail next MPC</button></div>
      <div class="dt-stats"><span>Cycles <b>${st.cycles}</b></span><span>Overruns <b>${st.overruns}</b></span><span>MHE failures <b>${st.mheFail}</b></span><span>MHE not converged <b>${st.mheNC || 0}</b></span><span>MPC not converged <b>${st.mpcNC}</b></span><span>Lost packets <b>${st.lostPkts}</b></span><span>Lost commands <b>${st.lostCmd}</b></span><span>Mean cycle start to valve move <b>${e2e != null ? f(e2e, 0) + ' s' : '–'}</b></span></div>
      <canvas id="dtGantt" class="dt-gantt big"></canvas>`;
  }

  // ---- Inference (MHE)
  // MHE and MPC tabs share three views
  function algTab(kind, results) {
    const v = state.algView === 'temp' && kind !== 'mhe' ? 'res' : state.algView || 'res', K = kind.toUpperCase();
    const seg = `<span class="seg dt-sub">${[['res', 'Results'], ...(kind === 'mhe' ? [['temp', 'Temperature uncertainty']] : []), ['form', 'Formulation and solver'], ['model', 'Model']].map(([k, n]) => `<button data-av="${k}" class="${v === k ? 'on' : ''}">${n}</button>`).join('')}</span>`;
    if (v === 'temp' && kind === 'mhe') return seg + tempUncView(twin, col, Math.max(420, body.clientWidth - 600), Math.max(220, window.innerHeight - 450));
    if (v === 'model') return seg + modelCard(kind, twin, col);
    if (v === 'form') return `${seg}${formulationCard(kind, twin)}<div class="dt-stats">${solverStats(kind)}</div><p class="dt-note">${lastSolve(kind, twin)}</p><div class="dt-two eq"><canvas id="dtSolveT" data-k="${kind}" class="dt-chart"></canvas><canvas id="dtSolveIt" data-k="${kind}" class="dt-chart"></canvas></div>`;
    return seg + results;
  }
  const fc = () => forecastView(twin, col, state, Math.max(200, (body.clientWidth - 420) / 2), Math.max(90, (window.innerHeight - 300) / 3 - 22));
  const mhe = () => algTab('mhe', mheRes());
  const mpc = () => algTab('mpc', mpcRes());
  function mheRes() {
    const e = twin.est, tt = twin.truthTheta(), last = twin.mhe.last;
    const row = (k, name, d) => `<tr><td>${name}</td><td><b>${f(e?.theta[k], d)}</b></td><td>${f(tt[k], d)}</td></tr>`;
    return `<p class="dt-intro">The MHE fits the reduced model to the last ${twin.mhe.H} cycles of arrived data, estimating the hidden state (all tray compositions) and three parameters. The plant's true values are shown for comparison — only a simulator can do that.</p>
      <div class="dt-two"><div><table class="dt-t"><thead><tr><th>Parameter</th><th>Estimate</th><th>Plant (truth)</th></tr></thead><tbody>
        ${row('E', 'Tray efficiency E<sub>MV</sub>', 2)}${row('eta', 'Boil-up factor η', 2)}${row('zF', 'Feed composition z<sub>F</sub>', 3)}</tbody></table>
        <p class="dt-note">Last solve: ${last ? `${f(last.ms, 1)} ms, ${last.iters} Gauss–Newton steps, cost ${f(last.cost0, 1)} → ${f(last.cost, 1)}, ${last.nMeas} measurements` : '–'}${e && !e.ok ? ' · <b class="st-fail">failed → open-loop prediction</b>' : ''}</p>
        <label class="row">Horizon <input type="number" id="dtH" min="3" max="30" step="1" value="${twin.mhe.H}"> samples</label></div>
        <canvas id="dtProf" class="dt-chart mid"></canvas></div>
      <canvas id="dtTheta" class="dt-chart"></canvas>`;
  }

  // ---- Decisions (MPC)
  function mpcRes() { return mpcView(twin, col, Math.max(200, (body.clientWidth - 440) / 2), Math.max(90, (window.innerHeight - 270) / 3 - 24)); }

  // ------------------------------------------------------------------ live canvases
  function live() {
    const g = $('dtGantt'); if (g) drawGantt(g);
    const p = $('dtProf'); if (p) drawProfile(p);
    const th = $('dtTheta'); if (th) drawTheta(th);
    const pr = $('dtPred'); if (pr) drawPred(pr);
    const ex = $('dtExt'); if (ex) drawExt(ex);
    const sv = $('dtSolveT'); if (sv) drawSolve(sv, 'ms');
    const si = $('dtSolveIt'); if (si) drawSolve(si, 'it');
  }
  function drawGantt(cv) {
    // one row per cycle, time measured from the cycle start, so durations and the deadline (next cycle) line up
    const { g, w, h } = setupCanvas(cv), Ts = twin.cfg.Ts, now = col.t;
    const cyc = twin.cycles.slice(-12);
    if (!cyc.length) { g.fillStyle = css('--muted'); g.fillText('Waiting for the first control cycle…', 12, 20); return; }
    const span = Math.max(Ts * 1.25, ...cyc.map((c2) => (c2.act ?? c2.mpcEnd ?? c2.t0) - c2.t0 + 10));
    const m = { l: 70, r: 16, t: 26, b: 30 }, X = (d) => m.l + d / span * (w - m.l - m.r);
    const rowH = Math.min(20, (h - m.t - m.b) / cyc.length);
    [['MHE', PAL.a], ['MPC', PAL.e], ['network → valve', PAL.grey], ['failed / skipped', PAL.d]].forEach(([n, c2], i) => { g.fillStyle = c2; g.fillRect(m.l + i * 130, 7, 10, 9); g.fillStyle = css('--text'); g.textAlign = 'left'; g.fillText(n, m.l + i * 130 + 14, 15); });
    // deadline = next cycle
    g.strokeStyle = PAL.d; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(X(Ts), m.t - 4); g.lineTo(X(Ts), h - m.b); g.stroke(); g.setLineDash([]);
    g.fillStyle = PAL.d; g.textAlign = 'center'; g.fillText(`next cycle (${Ts} s)`, X(Ts), h - m.b + 26);
    g.fillStyle = css('--muted');
    for (let k = 0; k <= 4; k++) { const d = span * k / 4; g.textAlign = 'center'; g.fillText(`${d.toFixed(0)} s`, X(d), h - m.b + 13); }
    cyc.forEach((c2, i) => {
      const y = m.t + i * rowH;
      g.fillStyle = css('--muted'); g.textAlign = 'right'; g.fillText(fmtT(c2.t0), m.l - 6, y + rowH * 0.7);
      if (c2.skipped) { g.fillStyle = PAL.d; g.fillRect(X(0), y + 3, X(Ts) - X(0), rowH - 6); g.fillStyle = '#fff'; g.textAlign = 'left'; g.fillText('skipped: previous cycle still running', X(0) + 6, y + rowH * 0.7); return; }
      const bar = (a, b2, col2) => { if (a == null || b2 == null) return; const e = Math.min(b2, now); if (e <= a) return; g.fillStyle = col2; g.fillRect(X(a - c2.t0), y + 3, Math.max(2, X(e - c2.t0) - X(a - c2.t0)), rowH - 6); };
      bar(c2.t0, c2.mheEnd, c2.status.mhe === 'fail' ? PAL.d : c2.status.mhe === 'nc' ? PAL.b : PAL.a);
      bar(c2.mheEnd, c2.mpcEnd, c2.status.mpc === 'nc' ? PAL.d : PAL.e);
      bar(c2.mpcEnd, c2.act, c2.status.cmd === 'lost' ? PAL.d : PAL.grey);
      if (c2.status.cmd && c2.mpcEnd <= now) { g.fillStyle = css('--muted'); g.textAlign = 'left'; g.fillText(c2.status.cmd + (c2.status.fallback ? ` (${c2.status.fallback})` : ''), X((c2.act ?? c2.mpcEnd) - c2.t0) + 6, y + rowH * 0.7); }
    });
  }
  function axes(g, w, h, m, xr, yr, xl, yl, fx = (v) => v.toFixed(1), fy = (v) => v.toFixed(2)) {
    const X = (v) => m.l + (v - xr[0]) / (xr[1] - xr[0] || 1) * (w - m.l - m.r), Y = (v) => h - m.b - (v - yr[0]) / (yr[1] - yr[0] || 1) * (h - m.t - m.b);
    g.strokeStyle = css('--line'); g.fillStyle = css('--muted'); g.lineWidth = 1;
    for (let k = 0; k <= 4; k++) { const v = yr[0] + (yr[1] - yr[0]) * k / 4, y = Y(v); g.beginPath(); g.moveTo(m.l, y); g.lineTo(w - m.r, y); g.stroke(); g.textAlign = 'right'; g.fillText(fy(v), m.l - 5, y + 4); }
    for (let k = 0; k <= 4; k++) { const v = xr[0] + (xr[1] - xr[0]) * k / 4; g.textAlign = 'center'; g.fillText(fx(v), X(v), h - m.b + 14); }
    g.fillStyle = css('--text'); g.font = '600 11.5px Inter, system-ui, sans-serif'; g.fillText(xl, (m.l + w - m.r) / 2, h - 4);
    g.save(); g.translate(12, (m.t + h - m.b) / 2); g.rotate(-Math.PI / 2); g.fillText(yl, 0, 0); g.restore(); g.font = '11px Inter, system-ui, sans-serif';
    return { X, Y };
  }
  const poly = (g, pts, X, Y, c2, wd = 2, dash = []) => { g.strokeStyle = c2; g.lineWidth = wd; g.setLineDash(dash); g.beginPath(); let pen = false; for (const [a, b] of pts) { if (!Number.isFinite(b)) { pen = false; continue; } if (pen) g.lineTo(X(a), Y(b)); else { g.moveTo(X(a), Y(b)); pen = true; } } g.stroke(); g.setLineDash([]); };
  const legend = (g, items, x, y) => items.forEach(([n, c2, dash], i) => { g.strokeStyle = c2; g.lineWidth = 2.5; g.setLineDash(dash || []); g.beginPath(); g.moveTo(x, y + i * 15 - 4); g.lineTo(x + 16, y + i * 15 - 4); g.stroke(); g.setLineDash([]); g.fillStyle = css('--text'); g.textAlign = 'left'; g.fillText(n, x + 22, y + i * 15); });
  function title(g, t, s) { g.fillStyle = css('--text'); g.font = '600 12.5px Inter, system-ui, sans-serif'; g.textAlign = 'left'; g.fillText(t, 10, 16); g.font = '11px Inter, system-ui, sans-serif'; g.fillStyle = css('--muted'); if (s) g.fillText(s, 10, 30); }
  function drawProfile(cv) {
    const { g, w, h } = setupCanvas(cv), e = twin.est; if (!e) return;
    title(g, 'Composition profile: estimate vs plant', 'liquid ethanol mole fraction by stage (0 = reflux drum)');
    const n = e.x.length, { X, Y } = axes(g, w, h, { l: 44, r: 12, t: 40, b: 30 }, [0, n - 1], [0, 1], 'Stage', 'x', (v) => v.toFixed(0), (v) => v.toFixed(2));
    poly(g, Array.from(col.x).map((v, i) => [i, v]), X, Y, PAL.b, 2.5);
    poly(g, Array.from(e.x).map((v, i) => [i, v]), X, Y, PAL.a, 2, [5, 4]);
    legend(g, [['plant (truth)', PAL.b], [`MHE estimate${e.open ? ' (open-loop)' : ''}`, PAL.a, [5, 4]]], w - 170, 52);
  }
  function drawTheta(cv) {
    const { g, w, h } = setupCanvas(cv), L = twin.estLog.slice(-120); if (L.length < 2) return;
    title(g, 'Parameter estimates over time', 'solid: MHE estimate · dashed: plant truth');
    const xr = [L[0].t, L[L.length - 1].t], third = (w - 20) / 3;
    [['E', 'Tray efficiency', PAL.a], ['eta', 'Boil-up factor', PAL.c], ['zF', 'Feed composition', PAL.e]].forEach(([k, name, c2], i) => {
      g.save(); g.translate(10 + i * third, 0);
      const vals = L.flatMap((r) => [r.theta[k], r.truthTheta[k]]), [lo, hi] = { E: [0.3, 0.6], eta: [0.8, 1.1], zF: [0.04, 0.14] }[k], pad = 0, cl = (v) => Math.min(hi, Math.max(lo, v)), oos = vals.some((v) => v < lo || v > hi);
      const { X, Y } = axes(g, third - 10, h, { l: 44, r: 8, t: 40, b: 30 }, xr, [lo - pad, hi + pad], name, '', (v) => fmtT(v).slice(0, 5), (v) => v.toFixed(k === 'zF' ? 3 : 2));
      if (oos) { g.fillStyle = PAL.d; g.textAlign = 'left'; g.fillText('off scale', 50, 52); }
      poly(g, L.map((r) => [r.t, cl(r.theta[k])]), X, Y, c2, 2); poly(g, L.map((r) => [r.t, cl(r.truthTheta[k])]), X, Y, c2, 1.5, [5, 4]);
      g.restore();
    });
  }
  function drawPred(cv) {
    const { g, w, h } = setupCanvas(cv), last = twin.mpc.last, Ts = twin.cfg.Ts;
    title(g, 'Distillate strength: past and MPC prediction', 'plant · estimate · prediction over the horizon · set-point');
    const H = col.history.filter((r) => r.t > col.t - 3 * 3600);
    const t0 = H.length ? H[0].t : col.t, tEnd = col.t + (last ? last.pred[0].length * Ts : 0);
    const vals = [...H.map((r) => abv(r.xD)), ...(last ? last.pred[0] : []), twin.cfg.sp[0]].filter(Number.isFinite);
    const lo = Math.floor(Math.min(...vals) - 1), hi = Math.ceil(Math.max(...vals) + 1);
    const { X, Y } = axes(g, w, h, { l: 44, r: 12, t: 40, b: 30 }, [t0, tEnd], [lo, hi], 'Plant time (h:mm)', '% ABV', (v) => fmtT(v).slice(0, 5), (v) => v.toFixed(1));
    poly(g, H.map((r) => [r.t, abv(r.xD)]), X, Y, PAL.b, 2.5);
    poly(g, H.map((r) => [r.t, r.estD]), X, Y, PAL.a, 1.5);
    if (last) poly(g, last.pred[0].map((v, i) => [twin.planT + (i + 1) * Ts, v]), X, Y, PAL.e, 2, [5, 4]);
    if (twin.cfg.mode !== 'off') poly(g, [[t0, twin.cfg.sp[0]], [tEnd, twin.cfg.sp[0]]], X, Y, PAL.d, 1.5, [2, 3]);
    g.strokeStyle = css('--muted'); g.beginPath(); g.moveTo(X(col.t), 40); g.lineTo(X(col.t), h - 30); g.stroke();
    legend(g, [['plant', PAL.b], ['MHE estimate', PAL.a], ['MPC prediction', PAL.e, [5, 4]], ['set-point', PAL.d, [2, 3]]], w - 150, 52);
  }
  function drawExt(cv) {
    const { g, w, h } = setupCanvas(cv), H = col.history.filter((r) => r.t > col.t - 24 * 3600 && r.price != null);
    title(g, 'External factors', 'ambient temperature (°C) and energy price (¢/kWh)');
    if (H.length < 2) return;
    const lo = 0, hi = 30;
    const { X, Y } = axes(g, w, h, { l: 44, r: 12, t: 40, b: 30 }, [H[0].t, H[H.length - 1].t], [lo, hi], 'Plant time (h:mm)', '°C · ¢/kWh', (v) => fmtT(v).slice(0, 5), (v) => v.toFixed(0));
    poly(g, H.map((r) => [r.t, r.amb]), X, Y, PAL.c, 2); poly(g, H.map((r) => [r.t, r.price * 100]), X, Y, PAL.b, 2);
    legend(g, [['ambient °C', PAL.c], ['energy ¢/kWh', PAL.b]], w - 140, 52);
  }

  // ------------------------------------------------------------------ inputs inside the panel
  body.addEventListener('change', (e) => {
    const el = e.target, c = twin.cfg;
    if (el.dataset.fault) { twin.setFault(el.dataset.fault, el.value); logEvent(`Fault: ${twin.sensors.find((s) => s.id === el.dataset.fault).tag} → ${el.value}`); }
    else if (el.dataset.use) { twin.sensors.find((s) => s.id === el.dataset.use).use = el.checked; }
    else if (el.dataset.cfg) { c[el.dataset.cfg] = el.checked; logEvent(`Twin: ${el.dataset.cfg} ${el.checked ? 'on' : 'off'}`); }
    else if (el.dataset.num) { const k = el.dataset.num; c[k] = k === 'loss' ? +el.value / 100 : +el.value; if (k === 'Ts') twin.mpc.Ts = c.Ts; logEvent(`Twin: ${k} → ${el.value}`); }
    else if (el.dataset.sel) c[el.dataset.sel] = el.value;
    else if (el.hasAttribute('data-mpcit')) twin.mpc.maxIt = +el.value;
    else if (el.dataset.mpc) twin.mpc[el.dataset.mpc][+el.dataset.i] = +el.value;
    else if (el.id === 'dtH') twin.mhe.H = Math.max(3, +el.value);
    else if (el.id === 'dtEcon') twin.mpc.econ = +el.value;
    render(true);
  });
  body.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.fail) { twin.forceFail[b.dataset.fail] = true; logEvent(`Forced failure: next ${b.dataset.fail.toUpperCase()} will fail`); }
    if (b.dataset.t) { state.tab = b.dataset.t; markButtons(); render(true); }
    if (b.dataset.fc) { const n = twin.fcLog.length - 1; state.fcBack = b.dataset.fc === 'live' ? null : b.dataset.fc === 'back' ? Math.min(n, (state.fcBack ?? 0) + 5) : Math.max(0, (state.fcBack ?? 0) - 5) || null; render(true); }
    if (b.dataset.av) { state.algView = b.dataset.av; render(true); }
    if (b.dataset.lv) { state.logicView = b.dataset.lv; render(true); }
  });
  function openTab(t, view) { state.tab = t; if (t === 'logic') state.logicView = view || 'flow'; if ((t === 'mhe' || t === 'mpc') && view) state.algView = view; toggle(true); markButtons(); render(true); }
  return { render, toggle, openTab, isOpen: () => state.open, tab: () => state.tab };
}
