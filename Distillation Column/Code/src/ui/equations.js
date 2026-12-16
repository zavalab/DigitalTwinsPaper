// "Equations" view: every equation the twin solves, rendered with KaTeX, followed by the same equation
// evaluated with the live numbers of the selected stage. Keeps the model transparent for teaching.
import katex from 'katex';
import 'katex/dist/katex.min.css';
import * as th from '../model/thermo.js';

const tex = (s, display = true) => katex.renderToString(s, { displayMode: display, throwOnError: false });
const n = (v, d = 4) => {
  if (!Number.isFinite(v)) return '\\text{–}';
  if (v !== 0 && (Math.abs(v) < 1e-3 || Math.abs(v) >= 1e5)) {
    const [m, e] = v.toExponential(2).split('e');
    return `${m}\\times10^{${+e}}`;
  }
  return v.toFixed(d);
};

function block(title, ref, general, live, note = '') {
  return `<div class="eqblock">
    <div class="eqhead"><span>${title}</span>${ref ? `<em>${ref}</em>` : ''}</div>
    ${general.map((g) => tex(g)).join('')}
    ${live ? `<div class="live"><span class="livetag">LIVE</span>${live.map((g) => tex(g)).join('')}</div>` : ''}
    ${note ? `<div class="eqnote">${note}</div>` : ''}
  </div>`;
}

export function renderEquations(col, stage) {
  const N = col.N, op = col.cfg.operation, G = col.cfg.geometry;
  const i = Math.min(N, Math.max(1, stage || op.feedTray));
  const hy = col.hyd[i], f = col.feed;
  const T = col.T[i], P = col.P[i], x = col.x[i];
  const [g1, g2] = th.gammas(x, T);
  const p1 = th.psat(0, T), p2 = th.psat(1, T);
  const { a12, a21, b12, b21, alpha } = th.NRTL;
  const t12 = a12 + b12 / T, t21 = a21 + b21 / T;
  const Fi = i === op.feedTray ? f.F : 0;
  const L = col.L, V = col.V, h = col.h, H = col.H, y = col.y;
  const hE = th.hExcess(x, T);
  const cp = x * th.COMP[0].CpL + (1 - x) * th.COMP[1].CpL;
  const dHv1 = th.dHvap(0, T), dHv2 = th.dHvap(1, T);
  const ccw = op.coolingWaterLpm / 60 * 4180;
  const eps = ccw > 0 ? 1 - Math.exp(-op.condenserUA / ccw) : 0;
  const R = op.refluxRatio;
  const reb = N + 1;
  const hw = op.insulated ? col.cfg.heatLoss.hInsulated : col.cfg.heatLoss.hBare;

  const s = [];
  s.push(`<div class="eqintro">Stage <b>${i}</b> is shown with live values${i === op.feedTray ? ' (feed tray)' : ''}. Click another tray to change it.
    Stages: 0 = condenser/splitter, 1…${N} = trays (top → bottom), ${reb} = reboiler. Units: SI (mol, J, W, Pa, K, m).</div>`);

  s.push('<h5>1 · Stage balances (MESH, dynamic)</h5>');
  s.push(block('Total mole balance', '',
    ['\\frac{dM_i}{dt} = L_{i-1} + V_{i+1} + F_i - L_i - V_i'],
    [`\\frac{dM_{${i}}}{dt} = ${n(L[i - 1])} + ${n(V[i + 1])} + ${n(Fi)} - ${n(L[i])} - ${n(V[i])} = ${n(L[i - 1] + V[i + 1] + Fi - L[i] - V[i], 6)}\\ \\text{mol/s}`]));
  s.push(block('Component (ethanol) balance', '',
    ['\\frac{d(M_i x_i)}{dt} = L_{i-1}x_{i-1} + V_{i+1}y_{i+1} + F_i z_F - L_i x_i - V_i y_i'],
    [`= ${n(L[i - 1])}(${n(col.x[i - 1])}) + ${n(V[i + 1])}(${n(y[i + 1])}) + ${n(Fi)}(${n(f.z, 3)}) - ${n(L[i])}(${n(x)}) - ${n(V[i])}(${n(y[i])})`,
      `= ${n(L[i - 1] * col.x[i - 1] + V[i + 1] * y[i + 1] + Fi * f.z - L[i] * x - V[i] * y[i], 7)}\\ \\text{mol/s}`]));
  const num = V[i + 1] * (H[i + 1] - h[i]) + L[i - 1] * (h[i - 1] - h[i]) + Fi * (f.hF - h[i]) - col.Qloss[i] - col.M[i] * col.dhdt[i];
  s.push(block('Energy balance → vapour flow', '',
    ['\\frac{d(M_i h_i)}{dt} = L_{i-1}h_{i-1} + V_{i+1}H_{i+1} + F_i h_F - L_i h_i - V_i H_i - Q_{loss,i}',
      'V_i\\,(H_i - h_i) = V_{i+1}(H_{i+1}-h_i) + L_{i-1}(h_{i-1}-h_i) + F_i(h_F-h_i) - Q_{loss,i} - M_i \\frac{\\partial h^{sat}}{\\partial x}\\frac{dx_i}{dt}'],
    [`V_{${i}} = \\frac{${n(V[i + 1])}(${n(H[i + 1], 0)}-${n(h[i], 0)}) + ${n(L[i - 1])}(${n(h[i - 1], 0)}-${n(h[i], 0)}) + ${n(Fi)}(${n(f.hF, 0)}-${n(h[i], 0)}) - ${n(col.Qloss[i], 2)} - ${n(col.M[i] * col.dhdt[i], 3)}}{${n(H[i], 0)} - ${n(h[i], 0)}} = ${n(num / (H[i] - h[i]))}\\ \\text{mol/s}`],
    'Vapour holdup is neglected; liquid on the tray is at its bubble point. The holdup term uses the slope of the saturated-liquid enthalpy so that fast pressure changes do not feed back algebraically.'));

  s.push('<h5>2 · Phase equilibrium (modified Raoult + NRTL)</h5>');
  s.push(block('Bubble-point temperature', 'solved by Newton iteration for T<sub>i</sub>',
    ['y_k^{*}P = x_k\\,\\gamma_k(x,T)\\,P_k^{sat}(T),\\qquad \\sum_k x_k\\gamma_k P_k^{sat}(T_i) = P_i'],
    [`${n(x)}(${n(g1, 3)})(${n(p1 / 1000, 3)}\\,\\text{kPa}) + ${n(1 - x)}(${n(g2, 3)})(${n(p2 / 1000, 3)}\\,\\text{kPa}) = ${n((x * g1 * p1 + (1 - x) * g2 * p2) / 1000, 3)}\\,\\text{kPa} \\;\\approx\\; P_{${i}} = ${n(P / 1000, 3)}\\,\\text{kPa}`,
      `\\Rightarrow\\; T_{${i}} = ${n(T - 273.15, 2)}\\,^{\\circ}\\text{C},\\qquad y^{*}_{${i}} = \\frac{x\\gamma_1P_1^{sat}}{P} = ${n(col.ystar[i])}`]));
  s.push(block('Antoine vapour pressure', 'P in mmHg, T in °C',
    ['\\log_{10} P_k^{sat} = A_k - \\frac{B_k}{T + C_k}\\qquad \\text{EtOH: } 8.20417,\\,1642.89,\\,230.300\\quad \\text{H}_2\\text{O: } 8.07131,\\,1730.63,\\,233.426']));
  s.push(block('NRTL activity coefficients', 'Aspen VLE-IG binary parameters',
    ['\\ln\\gamma_1 = x_2^2\\left[\\tau_{21}\\left(\\frac{G_{21}}{x_1+x_2G_{21}}\\right)^2 + \\frac{\\tau_{12}G_{12}}{(x_2+x_1G_{12})^2}\\right]',
      '\\ln\\gamma_2 = x_1^2\\left[\\tau_{12}\\left(\\frac{G_{12}}{x_2+x_1G_{12}}\\right)^2 + \\frac{\\tau_{21}G_{21}}{(x_1+x_2G_{21})^2}\\right]',
      `\\tau_{ij} = a_{ij} + \\frac{b_{ij}}{T},\\quad G_{ij} = e^{-\\alpha\\tau_{ij}},\\quad a_{12}=${a12},\\ a_{21}=${a21},\\ b_{12}=${b12},\\ b_{21}=${b21},\\ \\alpha=${alpha}`],
    [`\\tau_{12} = ${n(t12, 4)},\\ \\tau_{21} = ${n(t21, 4)}\\ \\Rightarrow\\ \\gamma_1 = ${n(g1, 4)},\\ \\gamma_2 = ${n(g2, 4)},\\quad \\alpha_{12} = \\frac{\\gamma_1P_1^{sat}}{\\gamma_2P_2^{sat}} = ${n(hy.alpha, 3)}`]));

  s.push('<h5>3 · Tray efficiency</h5>');
  s.push(block('Murphree vapour efficiency', '',
    ['y_i = y_{i+1} + E_{MV,i}\\,(y_i^{*} - y_{i+1})'],
    [`y_{${i}} = ${n(y[i + 1])} + ${n(col.E[i], 3)}(${n(col.ystar[i])} - ${n(y[i + 1])}) = ${n(y[i])}`]));
  s.push(block("O'Connell correlation, entrainment & weeping corrections", "O'Connell (1946); Colburn (1936)",
    ['E_0 = 0.492\\,(\\alpha\\,\\mu_L[\\text{cP}])^{-0.245}', 'E_a = \\frac{E_0}{1 + E_0\\,\\psi/(1-\\psi)},\\qquad E_{MV} = E_a\\,(1 - 0.85\\,W)'],
    [`E_0 = 0.492(${n(hy.alpha, 3)}\\times${n(hy.mu, 3)})^{-0.245} = ${n(hy.E0, 3)}${op.efficiencyMode === 'fixed' ? '\\ (\\text{fixed mode: user value})' : ''}`,
      `\\psi = ${n(hy.psi, 4)},\\ W = ${n(hy.weep, 3)}\\ \\Rightarrow\\ E_{MV} = ${n(col.E[i], 3)}`],
    'W is the weeping fraction (section 6). Above 100 % flood the efficiency is further reduced as the tray loses separation.'));

  s.push('<h5>4 · Enthalpies</h5>');
  s.push(block('Liquid and vapour enthalpy', 'reference: pure liquids at 298.15 K',
    ['h_L = \\left(\\textstyle\\sum_k x_k C_{p,k}^{L}\\right)(T - T_{ref}) + h^{E},\\qquad h^{E} = -RT^2\\,\\frac{\\partial (g^E/RT)}{\\partial T}',
      'H_V = \\sum_k y_k\\left[C_{p,k}^{L}(T-T_{ref}) + \\Delta H_{vap,k}(T)\\right],\\qquad \\Delta H_{vap,k}(T) = \\Delta H_{vap,k}(T_b)\\left(\\frac{T_c-T}{T_c-T_b}\\right)^{0.38}'],
    [`h_{${i}} = ${n(cp, 2)}(${n(T - 298.15, 2)}) + (${n(hE, 1)}) = ${n(h[i], 1)}\\ \\text{J/mol}`,
      `\\Delta H_{vap,EtOH} = ${n(dHv1, 0)},\\ \\Delta H_{vap,H_2O} = ${n(dHv2, 0)}\\ \\Rightarrow\\ H_{${i}} = ${n(H[i], 0)}\\ \\text{J/mol}`]));

  s.push('<h5>5 · Tray hydraulics</h5>');
  s.push(block('Liquid holdup and weir overflow', 'Francis weir formula',
    ['h_{cl} = \\frac{M_i\\,\\overline{MW}}{\\rho_L A_a},\\qquad h_{ow} = h_{cl} - h_w,\\qquad Q_L = 1.84\\,l_w\\,h_{ow}^{1.5},\\qquad L_i = \\frac{Q_L\\rho_L}{\\overline{MW}}'],
    [`h_{cl} = \\frac{${n(col.M[i], 3)}\\times${n(hy.MWL, 5)}}{${n(hy.rhoL, 1)}\\times${n(col.geo.Aa, 6)}} = ${n(hy.hcl * 1000, 2)}\\,\\text{mm},\\quad h_{ow} = ${n(hy.how * 1000, 3)}\\,\\text{mm}`,
      `Q_L = 1.84(${n(col.geo.lw, 4)})(${n(hy.how, 6)})^{1.5} = ${n(hy.QL)}\\,\\text{m}^3/\\text{s}\\ \\Rightarrow\\ L_{${i}} = ${n(L[i])}\\,\\text{mol/s}`]));
  s.push(block('Tray pressure drop', 'orifice + liquid head + surface tension',
    ['h_d = \\frac{u_h^2}{2g}\\,\\frac{\\rho_V}{\\rho_L}\\,\\frac{1}{C_o^2},\\qquad h_\\sigma = \\frac{4\\sigma}{\\rho_L g d_h},\\qquad \\Delta P_i = \\rho_L g\\,(h_d + h_{cl} + h_\\sigma),\\qquad P_{i+1} = P_i + \\Delta P_i'],
    [`u_h = ${n(hy.uh, 3)}\\,\\text{m/s} \\Rightarrow h_d = ${n(hy.hd * 1000, 2)}\\,\\text{mm},\\ h_\\sigma = ${n(hy.hsig * 1000, 2)}\\,\\text{mm}`,
      `\\Delta P_{${i}} = ${n(hy.rhoL, 1)}(9.807)(${n(hy.hd, 5)} + ${n(hy.hcl, 5)} + ${n(hy.hsig, 5)}) = ${n(hy.dP, 1)}\\,\\text{Pa}`]));

  s.push('<h5>6 · Operating limits</h5>');
  s.push(block('Jet flooding', 'Fair (1961), Lygeros & Magoulas (1986) fit',
    ['F_{LV} = \\frac{L\\,MW_L}{V\\,MW_V}\\sqrt{\\frac{\\rho_V}{\\rho_L}},\\qquad C_{sb} = 0.0105 + 0.1496\\,S^{0.755}\\,e^{-1.463F_{LV}^{0.842}}',
      'u_f = C_{sb}\\,f_{hole}\\left(\\frac{\\sigma}{0.020}\\right)^{0.2}\\sqrt{\\frac{\\rho_L-\\rho_V}{\\rho_V}},\\qquad \\%\\text{flood} = \\frac{u_N}{u_f}'],
    [`F_{LV} = ${n(hy.FLV)},\\ C_{sb} = ${n(hy.Csb)}\\,\\text{m/s},\\ u_f = ${n(hy.uFlood, 3)}\\,\\text{m/s},\\ u_N = ${n(hy.uN, 3)}\\,\\text{m/s} \\Rightarrow ${n(hy.flood * 100, 1)}\\,\\%`]));
  s.push(block('Weeping', 'Eduljee / Sinnott weep-point correlation',
    ['u_{h,min} = \\frac{K_2 - 0.90\\,(25.4 - d_h[\\text{mm}])}{\\sqrt{\\rho_V}},\\qquad W = \\max\\!\\left(0,\\ \\frac{u_{h,min}-u_h}{u_{h,min}}\\right)'],
    [`u_{h,min} = ${n(hy.uhMin, 2)}\\,\\text{m/s},\\ u_h = ${n(hy.uh, 2)}\\,\\text{m/s} \\Rightarrow W = ${n(hy.weep, 3)}`]));
  s.push(block('Froth height & downcomer backup', 'Bennett et al. (1983)',
    ['\\phi_e = \\exp\\!\\left(-12.55\\,K_s^{0.91}\\right),\\ K_s = u_N\\sqrt{\\frac{\\rho_V}{\\rho_L-\\rho_V}},\\qquad h_f = \\frac{h_{cl}}{\\phi_e}',
      'h_{db} = h_{cl} + h_t + h_{da},\\qquad \\%\\,\\text{DC flood} = \\frac{h_{db}/0.5}{S + h_w}'],
    [`h_f = ${n(hy.froth * 1000, 1)}\\,\\text{mm},\\quad h_{db} = ${n(hy.hdb * 1000, 1)}\\,\\text{mm} \\Rightarrow ${n(hy.dcFlood * 100, 1)}\\,\\%`]));

  s.push('<h5>7 · Reboiler, condenser, feed, heat loss</h5>');
  s.push(block('Reboiler (equilibrium stage) and level control', 'PI controller on bottoms',
    ['V_B(H_B - h_B) = L_N(h_N - h_B) + Q_R - Q_{loss,B} - M_B\\frac{dh_B}{dt}',
      'B = K_c\\left(e + \\frac{1}{\\tau_I}\\int e\\,dt\\right) + B_0,\\quad e = \\ell - \\ell_{sp},\\ K_c = 0.5,\\ \\tau_I = 300\\,\\text{s}'],
    [`V_B = \\frac{${n(L[N])}(${n(h[N], 0)} - ${n(h[reb], 0)}) + ${n(col.Qr, 0)} - ${n(col.Qloss[reb], 1)}}{${n(H[reb], 0)} - ${n(h[reb], 0)}} = ${n(V[reb])}\\,\\text{mol/s}`,
      `\\ell = ${n(col.reboilerLevel, 3)},\\ \\ell_{sp} = ${n(op.reboilerLevelSP, 2)} \\Rightarrow B = ${n(col.B)}\\,\\text{mol/s}`]));
  s.push(block('Total condenser (ε-NTU) and reflux splitter', '',
    ['\\varepsilon = 1 - e^{-UA/(\\dot m c_p)_{cw}},\\qquad Q_{avail} = \\varepsilon(\\dot m c_p)_{cw}(T_{dew} - T_{cw,in})',
      'Q_C = V_1\\left[H_1 - h_L(y_1, T_{reflux})\\right]\\ \\ (\\text{if } Q_C > Q_{avail}\\text{: vapour is vented})',
      'L_0 = \\frac{R}{R+1}\\,\\frac{M_0}{\\tau},\\qquad D = \\frac{1}{R+1}\\,\\frac{M_0}{\\tau},\\qquad \\tau = 15\\,\\text{s}'],
    [`\\varepsilon = ${n(eps, 3)},\\ Q_{avail} = ${n(col.condenserCapacity, 0)}\\,\\text{W},\\ Q_C = ${n(col.Qc, 0)}\\,\\text{W},\\ T_{cw,out} = ${n(col.cwOutT - 273.15, 2)}\\,^{\\circ}\\text{C}`,
      `R = ${n(R, 2)}:\\ L_0 = ${n(L[0])},\\ D = ${n(col.D, 5)}\\,\\text{mol/s}`]));
  s.push(block('Feed thermal condition', '',
    ['q = \\frac{H_V^{dew} - h_F}{H_V^{dew} - h_L^{bub}}'],
    [`q = ${n(f.q, 4)}\\ \\ (T_F = ${n(f.Tf - 273.15, 1)}\\,^{\\circ}\\text{C},\\ T_{bub} = ${n(f.Tbub - 273.15, 2)}\\,^{\\circ}\\text{C})`]));
  s.push(block('Wall heat loss', op.insulated ? 'insulated jacket' : 'bare glass',
    ['Q_{loss,i} = h_{wall}\\,\\pi D S\\,(T_i - T_{amb})'],
    [`Q_{loss,${i}} = ${hw}\\times\\pi(${G.diameter})(${G.traySpacing})(${n(T - op.ambientT, 2)}) = ${n(col.Qloss[i], 2)}\\,\\text{W}`]));
  s.push('<div class="eqnote">Integration: explicit Euler, Δt = 0.1 s, on the states M<sub>i</sub>, M<sub>i</sub>x<sub>i</sub>; all other quantities are algebraic and recomputed every step. Source: <code>src/model/column.js</code>, <code>src/model/thermo.js</code>.</div>');
  return s.join('');
}
