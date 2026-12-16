// Export of the model and the case studies as Jupyter notebooks: one in Pyomo (Python), one in JuMP (Julia).
// The cells are in notebooks.json ([type, source] per cell and language). The parameter values, the base-case state, the
// controller settings and the settings of the case studies are read from the model when the notebook is exported, so the
// notebooks cannot drift from the twin. After a change here or in the model, run both notebooks again before publishing.
import NB from './notebooks.json';
import { Plant, IDV, K, GEO, MW, VM, ANT, RG, KSCMH, CPG, CPL, X1, X2, X3, X4, NOISE, PARAMS, SRC } from './sim.js';
import { CFG } from './casestudies.js';

const META = {
  py: { file: 'tep_twin_pyomo.ipynb', kernelspec: { display_name: 'Python 3', language: 'python', name: 'python3' }, language_info: { name: 'python' } },
  jl: { file: 'tep_twin_jump.ipynb', kernelspec: { display_name: 'Julia', language: 'julia', name: 'julia' }, language_info: { name: 'julia', file_extension: '.jl', mimetype: 'application/julia' } },
};
export const notebookName = (kind) => META[kind].file;

// everything that the notebooks take from the twin; init: initial state (init.json), COST: cost coefficients (main.js)
function twinData(init, COST) {
  const p = new Plant(init), nn = (v) => (v === undefined ? null : v);
  const par = { K, V: GEO, M: MW, vL: VM, antoine: ANT, R: RG, kscmh: KSCMH, cpG: CPG, cpL: CPL, x4: X4, xA: X1, xD: X2, xE: X3, price: COST, noise: NOISE };
  return { par: JSON.parse(JSON.stringify(par)), seed: CFG.seed,
    state: { ng: p.ng.slice(), nl: p.nl.slice(), sg: p.sg.slice(), sl: p.sl.slice(), cl: p.cl.slice(), TR: p.TR, TS: p.TS, TC: p.TC, valve: p.valve.slice() },
    loops: p.ctrl.map((c) => ({ tag: c.tag, name: c.name, pv: c.pv, mv: nn(c.mv), casc: nn(c.casc), kc: c.kc, ti: c.ti, dir: c.dir, olo: nn(c.olo), ohi: nn(c.ohi), sp: c.sp, out: c.out })),
    idv: IDV.map((d) => ({ id: d.id, name: d.name, type: d.type })),
    cases: { steps: CFG.steps, delays: CFG.delays, q3idv: CFG.q3idv, lim: CFG.lim, hours: CFG.hours, dt12: 60, dt3: 10,     // dt12, dt3: time steps of the notebooks [s]
      fd: { level: CFG.fd.level, consec: CFG.fd.consec, varFrac: CFG.fd.varFrac, onset: CFG.fd.onset, seed: CFG.fd.seed } } };
}
// a JSON value as a Julia literal (objects become named tuples)
function toJulia(v) {
  if (v === null || v === undefined) return 'nothing';
  if (Array.isArray(v)) return '[' + v.map(toJulia).join(', ') + ']';
  if (typeof v === 'object') { const k = Object.keys(v); return '(' + k.map((n) => n + ' = ' + toJulia(v[n])).join(', ') + (k.length === 1 ? ',' : '') + ')'; }
  if (typeof v === 'string') return JSON.stringify(v).replace(/\$/g, '\\$');
  return String(v);
}
// the parameter table of the Equations panel (PARAMS with their sources) as markdown
function parTable() {
  const txt = (s) => String(s).replace(/<[^>]*>/g, '').replace(/\|/g, '/').replace(/\s+/g, ' ').trim();
  const rows = PARAMS.map((r) => '| ' + txt(r[0]) + ' | $' + r[1].replace(/\|/g, '\\vert ') + '$ ' + txt(r[2]) + ' | ' + txt(r[3]()) + ' | ' + txt(r[4]) + ' | ' + txt(r[5]) + ' |');
  return '| Group | Parameter | Value | Unit | Source |\n|---|---|---|---|---|\n' + rows.join('\n') + '\n\nSources: ' + Object.keys(SRC).map((k) => '**' + k + '** ' + txt(SRC[k])).join('; ') + '.';
}
// the notebook (nbformat 4) of kind 'py' or 'jl'
export function buildNotebook(kind, init, COST) {
  const d = twinData(init, COST), c = d.cases;
  const sub = { '{DT1}': c.dt12, '{DT3}': c.dt3, '{H1}': c.hours.q1, '{H2}': c.hours.q2, '{H3}': c.hours.q3, '{LC}': 100 * c.lim.cost, '{LG}': c.lim.G, '{LP}': c.lim.Palarm,
    '{STEPS}': c.steps.map((s) => (s > 0 ? '+' : '') + s).join(', '), '{DELAYS}': c.delays.join(', '), '{VF}': Math.round(100 * c.fd.varFrac), '{LV}': Math.round(100 * c.fd.level), '{LVF}': c.fd.level, '{NC}': c.fd.consec, '{PARTABLE}': parTable() };
  const cells = NB[kind].map((cell, i) => {
    let src = cell[1];
    if (cell[0] === 'markdown') Object.keys(sub).forEach((k) => { src = src.split(k).join(String(sub[k])); });
    else src = src.replace('__TWIN_JSON__', () => JSON.stringify(d)).replace('__TWIN_JL__', () => toJulia(d));
    const lines = src.split('\n').map((l, j, a) => (j < a.length - 1 ? l + '\n' : l));
    return cell[0] === 'markdown' ? { cell_type: 'markdown', id: 'cell-' + i, metadata: {}, source: lines } : { cell_type: 'code', execution_count: null, id: 'cell-' + i, metadata: {}, outputs: [], source: lines };
  });
  return { cells, metadata: { kernelspec: META[kind].kernelspec, language_info: META[kind].language_info }, nbformat: 4, nbformat_minor: 5 };
}
