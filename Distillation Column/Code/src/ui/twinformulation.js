// "Formulation & solver" view on the MHE and MPC tabs: the problem solved, how it is solved, and what the solver did.
import katex from 'katex';
const tex = (s, d = true) => katex.renderToString(s, { displayMode: d, throwOnError: false });
const f = (v, d = 2) => (v == null || !Number.isFinite(v) ? '–' : v.toFixed(d));
const block = (t, b) => `<div class="fm"><h6>${t}</h6>${b}</div>`;
const list = (a) => `<ul>${a.map((x) => `<li>${x}</li>`).join('')}</ul>`;

export function formulationCard(kind, twin) {
  const n = twin.model.N + 2, c = twin.cfg, H = twin.mhe.H, ny = twin.sensors.filter((s) => s.use !== false).length;
  if (kind === 'mhe') {
    return `<div class="fm-g">${block('Problem', tex(`\\begin{aligned}\\min_{x_s,\\,\\theta}& \\frac{\\|x_s-\\bar x_s\\|^2}{\\sigma_x^2}+\\sum_{p}\\frac{(\\theta_p-\\bar\\theta_p)^2}{\\sigma_p^2}+\\sum_{j=0}^{H}\\sum_{m\\in\\mathcal A_j}\\frac{\\left(y_{m,j}-h_m(x_j,u_j,\\theta)\\right)^2}{\\sigma_m^2}\\\\ \\text{s.t. }& x_{j+1}=\\Phi(x_j,u_j,\\theta),\\quad x_0=x_s\\\\ & 0\\le x_s\\le 1,\\quad \\theta^{lo}\\le\\theta\\le\\theta^{hi}\\end{aligned}`)
      + list([`${tex('\\theta=(\\eta,E,z_F)', false)}, with ${tex('0.5\\le\\eta\\le1.4', false)}, ${tex('0.15\\le E\\le1', false)}, ${tex('0.01\\le z_F\\le0.45', false)}`, `${tex('\\mathcal A_j', false)}: measurements at sample ${tex('j', false)} that have arrived by ${tex('t_k', false)}; missing data drop out`, `${tex('\\bar x_s,\\bar\\theta', false)}: last solution moved one sample forward (arrival cost, fixed weights); no process noise inside the window`]))}
    ${block('How it is solved', list([`Single shooting: the model ${tex('\\Phi', false)} (explicit Euler, 2 s) is simulated across the window, so only ${tex('x_s,\\theta', false)} are unknown`, `${n + 3} unknowns, up to ${n + 3 + (H + 1) * ny} residuals (${H + 1} samples × ${ny} sensors + ${n + 3} prior terms)`, 'Gauss–Newton with Levenberg–Marquardt damping', `Jacobian by forward finite differences: ${n + 3} window simulations per iteration`, 'Dense Cholesky solve of the normal equations; bounds enforced by clipping each step', `Stops when the cost falls by less than 10⁻⁶ of its starting value, or when no damping gives descent. Limit ${twin.mhe.maxIt} iterations`]))}</div>`;
  }
  const m = twin.mpc, nb = m.blocks.length;
  return `<div class="fm-g">${block('Problem', tex(`\\begin{aligned}\\min_{u_0,\\dots,u_{${nb - 1}}}& \\sum_{i}\\frac{w_i}{P}\\sum_{t=1}^{P}\\left(c_i(t)-c_i^{sp}\\right)^2+\\sum_{k}\\|u_k-u_{k-1}\\|_r^2${m.econ > 0 ? '+\\lambda\\,\\pi\\,Q' : ''}\\\\ \\text{s.t. }& c(t)=c^{0}(t)+d+G(t)\\,(u-u_{-1})\\\\ & u^{min}\\le u_k\\le u^{max},\\quad |u_k-u_{k-1}|\\le\\Delta u^{max}\\end{aligned}`)
      + list([`${tex('c=(\\text{distillate ABV},\\ \\log_{10}\\text{bottoms ABV})', false)}, ${tex('u=(R,Q)', false)}`, `${tex('P', false)} = ${m.p} samples of ${c.Ts} s (${(m.p * c.Ts / 60).toFixed(0)} min); moves held ${m.blocks.join(', ')} samples`, `${tex('w', false)} = ${m.w.join(', ')}; ${tex('r', false)} = ${m.r.join(', ')}; ${tex('\\Delta u^{max}', false)} = ${m.dumax.join(', ')} kW`, `${tex(`${m.umin[0]}\\le R\\le${m.umax[0]}`, false)}, ${tex(`${m.umin[1]}\\le Q\\le${m.umax[1]}`, false)} kW (weeping, flooding)`, `${tex('d', false)}: filtered analyser bias`].map((x, i) => (i === 2 ? x.replace(' kW', '') + ' (R, kW)' : x))))}
    ${block('How it is solved', list(['Successive linearisation: one QP per cycle about the current inputs', `${tex('c^0', false)} and ${tex('G', false)} come from ${2 * nb + 1} simulations of the reduced model (explicit Euler, 4 s), started from the estimate${c.delayComp ? ' predicted to actuation time' : ''}`, `Dense QP: ${2 * nb} unknowns, ${4 * nb} box and ${4 * nb} rate limits`, 'Accelerated projected gradient (FISTA), restarted every 25 iterations', 'Projection clips to the box, then to the rate limits move by move (approximate where the two interact)', `Converged when the projected-gradient norm is below 10 × tol, tol = ${m.tol} relative to the gradient. Limit ${m.maxIt} iterations`, `Only ${tex('u_0', false)} is sent; if it does not converge: ${c.mpcFallback === 'shift' ? 'next move of the previous plan' : 'hold the last inputs'}`]))}</div>`;
}

export function lastSolve(kind, twin) {
  if (kind === 'mhe') {
    const l = twin.mhe.last; if (!l) return 'No solve yet';
    return `<b>Last solve:</b> ${l.status === 'ok' ? 'converged' : l.status === 'nc' ? 'not converged' : 'failed'} (${l.why}) · ${f(l.ms, 1)} ms · ${l.iters} iterations · cost ${f(l.cost0, 1)} → ${f(l.cost, 1)} · ${l.nMeas} measurements · χ²/n ${f(l.fit)}`;
  }
  const l = twin.mpc.last, m = twin.mpc; if (!l) return 'No solve yet';
  const act = []; l.plan.forEach((p, j) => { const z = [p.R, p.Q / 1000], prev = j ? [l.plan[j - 1].R, l.plan[j - 1].Q / 1000] : null;
    ['R', 'Q'].forEach((nm, i) => { if (z[i] <= m.umin[i] + 1e-4) act.push(`${nm}${j} min`); else if (z[i] >= m.umax[i] - 1e-4) act.push(`${nm}${j} max`); if (prev && Math.abs(Math.abs(z[i] - prev[i]) - m.dumax[i]) < 1e-4) act.push(`Δ${nm}${j}`); }); });
  return `<b>Last solve:</b> ${l.status === 'ok' ? 'converged' : l.status === 'nc' ? 'not converged' : 'failed'} (${l.why}) · ${f(l.ms, 1)} ms · ${l.iters} iterations · active limits: ${act.length ? act.join(', ') : 'none'}`;
}
