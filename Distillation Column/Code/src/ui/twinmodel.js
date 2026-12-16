// "Internal model" card shown on the MHE and MPC tabs: the reduced-order model each algorithm uses,
// its equations, the parameter values currently in use, and how it differs from the plant (layer 2).
import katex from 'katex';

const tex = (s) => katex.renderToString(s, { displayMode: false, throwOnError: false });
const f = (v, d = 2) => (v == null || !Number.isFinite(v) ? '–' : v.toFixed(d));

export function modelCard(kind, twin, col) {
  const m = twin.model, N = m.N, th = twin.est?.theta || {}, F = col.feedState().F;
  const isMHE = kind === 'mhe';
  const eqs = [
    ['Tray balance', `M\\,\\dot x_i = L_{i-1}x_{i-1} + V y_{i+1} - L_i x_i - V y_i \\;(+F z_F \\text{ at tray } ${m.f})`],
    ['Murphree', 'y_i = y_{i+1} + E\\,[\\,y^*(x_i) - y_{i+1}]'],
    ['Flows (CMO)', 'V = \\eta Q/\\lambda,\\; D = V/(R+1),\\; L = V - D,\\; B = F - D'],
    isMHE
      ? ['Measurements', 'T_i = T_{bub}(x_i) + \\Delta T_i,\\; \\text{GC} = \\text{ABV}(x_0),\\, \\text{ABV}(x_{N+1}),\\; \\text{FI} = L,\\,D']
      : ['Prediction', 'c(t) = c_0(t) + G\\,\\Delta u + d \\quad (G\\text{: step responses of this model at } \\hat\\theta)'],
  ];
  const rows = [
    ['States', `${N + 2} liquid compositions x<sub>0</sub>…x<sub>${N + 1}</sub>`, 'composition and holdup of every stage; T, P and flows algebraic'],
    ['Equilibrium', 'NRTL table at top pressure (801 points)', 'NRTL at each tray pressure'],
    ['Hydraulics', `constant holdups (tray ${f(m.M[1], 1)} mol, reboiler ${f(m.M[N + 1], 0)} mol)`, 'weir, downcomer, weeping, flooding'],
    ['Energy', `boil-up ${tex('V = \\eta Q/\\lambda')}, ${tex('\\lambda')} = 40 kJ/mol`, 'stage energy balances, heat losses'],
    ['Efficiency', `one Murphree ${tex('E')} for all trays`, 'O\'Connell, tray by tray'],
    ['Integrator', `explicit Euler, ${isMHE ? 2 : 4} s steps`, 'explicit Euler, 0.1 s steps'],
  ];
  const par = isMHE
    ? `Estimated by the MHE: η ${f(th.eta)}, E ${f(th.E)}, z<sub>F</sub> ${f(th.zF, 3)} · known input F ${f(F * 1000, 1)} mmol/s · decision variables ${N + 2} + 3`
    : `Fixed at the latest MHE estimate: η ${f(th.eta)}, E ${f(th.E)}, z<sub>F</sub> ${f(th.zF, 3)} · F ${f(F * 1000, 1)} mmol/s · bias d ${f(twin.bias[0], 2)} % ABV, ${f(twin.bias[1], 2)} decades`;
  return `<div class="mdl"><div class="mdl-h"><b>Internal model</b> reduced-order column model (<code>src/twin/reduced.js</code>), deliberately simpler than the plant. The gap between them is the plant-model mismatch that ${isMHE ? 'the parameter estimates must absorb' : 'the MHE parameters and the output bias d absorb'}.</div>
    <div class="mdl-g"><div class="mdl-eq">${eqs.map(([n, e]) => `<div><span>${n}</span>${tex(e)}</div>`).join('')}<div class="mdl-par">${par}</div></div>
    <table class="dt-t mdl-t"><thead><tr><th></th><th>${isMHE ? 'MHE' : 'MPC'} model</th><th>Plant (layer 2)</th></tr></thead><tbody>
      ${rows.map(([a, b, c]) => `<tr><td>${a}</td><td>${b}</td><td><small>${c}</small></td></tr>`).join('')}</tbody></table></div></div>`;
}
