// Operating scenarios: scripted events in plant time that replace manual slider changes.
// Every scenario starts from the same baseline (MPC in control at 90.0 / 0.05 % ABV, no faults, default
// information-flow settings), then applies its events at fixed times after the start (plant reset and settled for 8 h each run).

import { texDOM } from './tex.js';
const MIN = 60;
// baseline: default feed, no faults, default information flow, MPC in control
const base = ({ twin, col }) => {
  const op = col.cfg.operation;
  twin.op0 ||= { ...op };
  Object.assign(op, twin.op0);
  Object.assign(twin.cfg, JSON.parse(JSON.stringify(twin.cfg0)));
  Object.assign(col.faults, { coolingWaterFail: false, heaterTrip: false, foaming: false });
  col.reset(); col.effMult.fill(1);
  twin.mpc.maxIt = 3000; twin.mpc.Ts = twin.cfg.Ts;
  twin.setMode('auto');
};

export const SCENARIOS = [
  {
    id: 'sp', kind: 'Set-point change', title: 'Stronger distillate',
    summary: 'The operator raises the distillate target. The MPC raises reflux and steam together in small moves, paced by the move penalties and by analysers that report minutes late. Bottoms loses a little more ethanol while it moves.',
    duration: 150 * MIN,
    steps: [
      [0, 'MPC in control at 90.0 / 0.05 % ABV'],
      [5 * MIN, 'Operator: distillate set-point 90.0 → 91.0 % ABV', ({ twin }) => { twin.cfg.sp = [91.0, twin.cfg.sp[1]]; }],
    ],
    watch: [['Distillate trend', 'trend:twinD'], ['MPC plan', 'tab:mpc'], ['Decision logic', 'tab:logic']],
  },
  {
    id: 'gc', kind: 'Sensor fault', title: 'Distillate analyser reads high',
    summary: 'AI-301 develops a +2 % ABV offset. The MPC reacts by cutting reflux, but the MHE weighs the analyser against tray temperatures and flows, so the real product drops only a few tenths of a percent. After 60 min the analyser is recalibrated.',
    duration: 150 * MIN,
    steps: [
      [0, 'MPC in control at 90.0 / 0.05 % ABV'],
      [5 * MIN, 'AI-301 fault: +2 % ABV offset', ({ twin }) => twin.setFault('AD', 'bias', 2)],
      [65 * MIN, 'Technician recalibrates AI-301', ({ twin }) => twin.setFault('AD', 'ok')],
    ],
    watch: [['Distillate trend', 'trend:twinD'], ['Sensors', 'tab:sensors'], ['Solver fit χ²/n', 'tab:logic:diag']],
  },
  {
    id: 'feed', kind: 'Disturbance', title: 'Weaker feed from upstream',
    summary: 'Feed ethanol drops from 10 to 7 mol %. Nothing measures it. The MHE infers z_F from the other sensors, and the MPC raises reflux to hold both products near target.',
    duration: 180 * MIN,
    steps: [
      [0, 'MPC in control, feed 10 mol % ethanol'],
      [5 * MIN, 'Feed strength 10 → 7 mol % (unmeasured)', ({ col }) => { col.cfg.operation.feedX = 0.07; }],
    ],
    watch: [['Feed estimate', 'tab:mhe'], ['Bottoms trend', 'trend:twinB'], ['Process flow', 'tab:pfd']],
  },
  {
    id: 'it', kind: 'Information flow', title: 'Slow computer, lossy network',
    summary: 'Solves take longer than the cycle (MHE 60 s + MPC 90 s), 20 % of packets are lost and the MPC gets only 80 iterations. Every second cycle is skipped, most MPC solves do not converge, and the valves hold. The new target is not reached.',
    duration: 150 * MIN,
    steps: [
      [0, 'MPC in control, nominal information flow'],
      [5 * MIN, 'τ_MHE 60 s, τ_MPC 90 s, 20 % packet loss, MPC budget 80 iterations', ({ twin }) => { Object.assign(twin.cfg, { tauMHE: 60, tauMPC: 90, loss: 0.2 }); twin.mpc.maxIt = 80; }],
      [15 * MIN, 'Operator: distillate set-point 90.0 → 91.0 % ABV', ({ twin }) => { twin.cfg.sp = [91.0, twin.cfg.sp[1]]; }],
    ],
    watch: [['Timing', 'tab:flow'], ['Solver diagnostics', 'tab:logic:diag'], ['Information flow', 'tab:net']],
  },
  {
    id: 'cw', kind: 'Equipment fault', title: 'Cooling-water outage',
    summary: 'Cooling water fails for 15 min. The condenser stops condensing, ethanol vapour vents (a safety hazard) and distillate is lost. Neither the MHE nor the MPC model includes the condenser, so the estimate is misled. Product is back near target after about an hour, and reflux and steam return to their baseline values over the following hour.',
    duration: 240 * MIN,
    steps: [
      [0, 'MPC in control at 90.0 / 0.05 % ABV'],
      [5 * MIN, 'Cooling water fails', ({ col }) => { col.faults.coolingWaterFail = true; }],
      [20 * MIN, 'Cooling water restored', ({ col }) => { col.faults.coolingWaterFail = false; }],
    ],
    watch: [['Process flow', 'tab:pfd'], ['Distillate trend', 'trend:twinD'], ['Decision logic', 'tab:logic']],
  },
];

// ------------------------------------------------------------------ list + runner (left panel, Scenarios tab)
export function initScenarios({ twin, col, $, logEvent, openTab, showTrend, fastForward, onChange }) {
  const st = { sel: SCENARIOS[0].id };
  const el = $('scnList');
  const fmtM = (s) => `${Math.round(s / 60)} min`;

  function start(sc) {
    // same start for every run: reset the plant, then let it settle for 8 h under MPC
    base({ twin, col });
    fastForward(8, () => {
      const t0 = col.t, n = SCENARIOS.indexOf(sc) + 1;
      twin.timeline = [];
      twin.scenario = { id: sc.id, t0, end: t0 + sc.duration };
      sc.steps.forEach(([dt, label, fn]) => twin.schedule(t0 + dt, () => { fn?.({ twin, col }); logEvent(`Scenario ${n}: ${label}`); }));
      twin.schedule(t0 + sc.duration, () => { if (twin.scenario?.id === sc.id) { twin.scenario.finished = true; logEvent(`Scenario ${n} complete`); } });
      onChange?.(); render();
    });
  }
  function stop() { twin.timeline = []; twin.scenario = null; base({ twin, col }); logEvent('Plant reset to the baseline'); onChange?.(); render(); }
  function watch(code) {
    const [k, a, b] = code.split(':');
    if (k === 'trend') showTrend(a); else openTab(a, b);
  }
  function render() {
    const run = twin.scenario, t = col.t;
    el.innerHTML = `<div class="mp-h"><h3>Simulated Scenarios</h3></div>` +
      SCENARIOS.map((sc, i) => {
        const open = st.sel === sc.id, active = run?.id === sc.id;
        let body = '';
        if (open) {
          const el2 = active ? t - run.t0 : null;
          body = `<p class="scn-s">${sc.summary}</p>
            <ol class="scn-steps">${sc.steps.map(([dt, label], j) => `<li class="${active && el2 >= dt ? 'done' : ''}"><span>+${fmtM(dt)}</span>${label}</li>`).join('')}<li class="${active && run.finished ? 'done' : ''}"><span>+${fmtM(sc.duration)}</span>end</li></ol>
            <div class="scn-w"><span>Watch</span>${sc.watch.map(([n, c]) => `<button class="small" data-w="${c}">${n}</button>`).join('')}</div>
            ${active ? `<div class="scn-prog"><i style="width:${Math.min(100, 100 * el2 / sc.duration).toFixed(1)}%"></i></div>
              <div class="scn-act"><span>${run.finished ? 'Complete' : `Running · ${fmtM(el2)} of ${fmtM(sc.duration)}`}</span><button class="small" data-stop>${run.finished ? "Restore baseline" : "Stop"}</button><button class="small" data-run="${sc.id}">Restart</button></div>`
              : `<button class="wide scn-run" data-run="${sc.id}">Run scenario</button>`}`;
        }
        return `<div class="scn ${open ? '' : 'mini1'} ${open ? 'on' : ''} ${active ? 'act' : ''}" data-s="${sc.id}">
          <div class="scn-h"><span class="scn-n">${i + 1}</span><div><span class="scn-k">${sc.kind}</span><b>${sc.title}</b></div>${active && !open ? '<span class="scn-live">running</span>' : ''}</div>${body}</div>`;
      }).join('');
    texDOM(el);
  }
  el.addEventListener('click', (e) => {
    const r = e.target.closest('[data-run]'); if (r) { start(SCENARIOS.find((s) => s.id === r.dataset.run)); return; }
    if (e.target.closest('[data-stop]')) { stop(); return; }
    const w = e.target.closest('[data-w]'); if (w) { watch(w.dataset.w); return; }
    const h = e.target.closest('.scn'); if (h && !e.target.closest('.scn-w, .scn-act')) { st.sel = st.sel === h.dataset.s && !twin.scenario ? null : h.dataset.s; render(); }
  });
  render();
  return { render };
}
