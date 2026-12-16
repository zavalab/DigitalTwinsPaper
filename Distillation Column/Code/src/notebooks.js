// Jupyter notebooks exported from the Case studies page: the reduced column model in Pyomo (Python) and in JuMP (Julia),
// with the four case studies. The sources are in src/notebooks/ in "percent" format (# %% cells); this module turns them
// into .ipynb files and writes the parameter cell from the twin's own configuration, so that no value is typed twice.
import pySrc from './notebooks/distillation_pyomo.py?raw';
import jlSrc from './notebooks/distillation_jump.jl?raw';
import { Column } from './model/column.js';
import { cloneConfig } from './model/config.js';
import { Twin } from './twin/twin.js';
import * as thermo from './model/thermo.js';
import { COMP, NRTL, RHO20 } from './model/thermo.js';
import { LAMBDA, DTDP } from './twin/reduced.js';
import { PBOX, PSIG } from './twin/mhe.js';
import { BAND, RUN_MIN, PRE_MIN, SETTLE_H, STEPS, FEED_DROP, SEED, FD, FD_FILES, baselineTheta, seededNormals } from './casestudies.js';

// every value the notebooks need, read from the twin
export function notebookParams(ctx) {
  const col = new Column(cloneConfig(ctx.cfg)), twin = new Twin(col); col.twin = twin;
  Object.assign(twin.cfg, JSON.parse(JSON.stringify(ctx.twinCfg)));
  const m = twin.model, th = baselineTheta(ctx), sens = twin.sensors.filter((s) => s.use !== false);
  return {
    N: m.N, feed_tray: m.f, P_top_Pa: m.P, holdup_mol: Array.from(m.M), dT_K: Array.from(m.dT), F_mol_s: col.feedState().F, lambda_J_mol: LAMBDA,
    theta: { eta: th.eta, E: th.E, zF: th.zF },
    theta_source: 'eta, E, zF: MHE estimates at the twin baseline (8 h with the MPC in control)',
    antoine: COMP.map((c) => ({ ...c.antoine })), nrtl: { ...NRTL }, MW_kg_mol: COMP.map((c) => c.MW), rho20_table: RHO20, rho_ethanol: RHO20[RHO20.length - 1][1],
    sp: [...twin.cfg.sp], Ts: twin.cfg.Ts,
    mpc: { P: twin.mpc.p, w: [...twin.mpc.w], r: [...twin.mpc.r], umin: [...twin.mpc.umin], umax: [...twin.mpc.umax], dumax: [...twin.mpc.dumax], blocks: [...twin.mpc.blocks] },
    mhe: { H: twin.mhe.H, sigX: twin.mhe.sigX, psig: { ...PSIG }, pbox: JSON.parse(JSON.stringify(PBOX)) },
    sensors: sens.map((s) => ({ id: s.id, tag: s.tag, name: s.name, kind: s.kind, stage: s.stage ?? -1, period: s.period, delay: s.delay, noise: s.noise, sigma: s.sigma })),
    band: BAND, run_min: RUN_MIN, steps: [...STEPS], feed_drop: FEED_DROP, seed: SEED,
    noise: seededNormals(SEED + 99, RUN_MIN * 60 / twin.cfg.Ts + 1, sens.length),
    fd: { ...FD, files: { ...FD_FILES } },
    // the detailed plant model and the information-flow settings, as configured in the twin
    plant: cloneConfig(ctx.cfg), twin: JSON.parse(JSON.stringify(ctx.twinCfg)),
    comp: COMP.map((c) => ({ name: c.name, MW: c.MW, antoine: { ...c.antoine }, Tc: c.Tc, Tb: c.Tb, dHvapTb: c.dHvapTb, CpL: c.CpL, CpV: c.CpV })),
    R_gas: thermo.R, T_ref: thermo.T_REF, dTdP: DTDP, mhe_maxIt: twin.mhe.maxIt, mpc_maxIt: twin.mpc.maxIt, mpc_tol: twin.mpc.tol,
    settle_h: SETTLE_H, pre_min: PRE_MIN, case_seeds: { baseline: SEED, q1: STEPS.map((_, i) => SEED + 1000 * (11 + i)), q2: [SEED + 21000, SEED + 22000], q3: SEED + 31000 },
    // values computed by the twin's own property functions, used by the notebook to check its copy of them
    checks: [[0.05, 372.0], [0.3, 356.0], [0.7, 352.0]].map(([x, T]) => ({ x, T, P: 101325, bubbleT: thermo.bubbleT(x, 101325).T, ystar: thermo.bubbleT(x, 101325).y1, hLiq: thermo.hLiq(x, T), hVap: thermo.hVap(x, T), rhoL: thermo.rhoL(x, T), rhoV: thermo.rhoV(x, T, 101325), muL: thermo.muL(x, T), sigmaL: thermo.sigmaL(x, T), relVol: thermo.relVol(x, T), abv: thermo.abv(x) })),
  };
}
const jl = (v, ind = '') => {                       // a JavaScript value as a Julia literal
  if (v === null || v === undefined) return 'nothing';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(v);
  if (typeof v === 'string') return JSON.stringify(v).replace(/\$/g, '\\$');
  if (typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return v.length && Array.isArray(v[0]) ? `[\n${v.map((r) => `${ind}  ${jl(r)}`).join(',\n')}]` : `[${v.map((x) => jl(x)).join(', ')}]`;
  return `Dict{String,Any}(${Object.entries(v).map(([k, x]) => `\n${ind}  ${JSON.stringify(k)} => ${jl(x, ind + '  ')}`).join(',')})`;
};
// "percent" format -> notebook cells
function cells(src, comment) {
  const out = []; let cur = null;
  for (const line of src.split('\n')) {
    const mk = line.match(/^# %%(\s*\[markdown\])?\s*$/);
    if (mk) { cur = { md: !!mk[1], lines: [] }; out.push(cur); continue; }
    if (cur) cur.lines.push(cur.md ? line.replace(comment, '') : line);
  }
  return out.map((c) => { while (c.lines.length && !c.lines[c.lines.length - 1].trim()) c.lines.pop(); const source = c.lines.map((l, i) => (i < c.lines.length - 1 ? l + '\n' : l));
    return c.md ? { cell_type: 'markdown', metadata: {}, source } : { cell_type: 'code', execution_count: null, metadata: {}, outputs: [], source }; });
}
// the baseline must have been computed (ensureBaseline) before this is called
export function notebookFile(lang, ctx) {
  const P = notebookParams(ctx), py = lang === 'pyomo';
  const tokens = { '{{band}}': String(P.band), '{{feed_drop}}': String(P.feed_drop), '{{train_min}}': String(FD.trainMin), '{{conf}}': String(100 * FD.conf), '{{consecutive}}': String(FD.consecutive), '{{var}}': String(100 * FD.varExplained), '{{run_min}}': String(P.run_min), '{{nsens}}': String(P.sensors.length), '{{settle_h}}': String(P.settle_h), '{{pre_min}}': String(P.pre_min) };
  let src = py ? pySrc : jlSrc;
  for (const [k, v] of Object.entries(tokens)) src = src.split(k).join(v);
  src = src.split('__PARAMS_JSON__').join(JSON.stringify(P)).split('__PARAMS_JULIA__').join(jl(P));
  const nb = { cells: cells(src, /^# ?/), metadata: py
    ? { kernelspec: { display_name: 'Python 3', language: 'python', name: 'python3' }, language_info: { name: 'python' } }
    : { kernelspec: { display_name: 'Julia', language: 'julia', name: 'julia' }, language_info: { name: 'julia', file_extension: '.jl', mimetype: 'application/julia' } }, nbformat: 4, nbformat_minor: 5 };
  nb.cells.forEach((c, i) => { c.id = `c${String(i).padStart(3, '0')}`; });
  return { name: py ? 'distillation_twin_pyomo.ipynb' : 'distillation_twin_jump.ipynb', text: JSON.stringify(nb, null, 1) };
}
