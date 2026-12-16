import { Column } from '../src/model/column.js';
import { DEFAULT_CONFIG, cloneConfig } from '../src/model/config.js';
import { Twin } from '../src/twin/twin.js';
import { abv } from '../src/model/thermo.js';
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')));
const col = new Column(cloneConfig(DEFAULT_CONFIG)); col.advance(6 * 3600, 0.1);
const tw = new Twin(col); col.twin = tw;
Object.assign(tw.cfg, { weather: false, market: false });
for (const [k, v] of Object.entries(args)) if (k in tw.cfg) tw.cfg[k] = isNaN(+v) ? v : +v;
const N = col.N, fmt = (v, d = 2) => (v == null ? '  -  ' : v.toFixed(d));
const line = (tag) => {
  const e = tw.est, tt = tw.truthTheta(), xerr = Math.sqrt(e.x.reduce((s, v, i) => s + (v - col.x[i]) ** 2, 0) / e.x.length);
  const last = tw.cycles.filter((c) => !c.skipped).slice(-1)[0] || {};
  console.log(`${tag} t=${(col.t / 3600).toFixed(2)}h D ${fmt(abv(col.x[0]), 1)}/${fmt(abv(e.x[0]), 1)} B ${fmt(abv(col.x[N + 1]), 3)}/${fmt(abv(e.x[N + 1]), 3)} xRMS ${fmt(xerr, 3)} ` +
    `η ${fmt(e.theta.eta)}(${fmt(tt.eta)}) E ${fmt(e.theta.E)}(${fmt(tt.E)}) zF ${fmt(e.theta.zF, 3)}(${fmt(tt.zF, 3)}) R ${fmt(col.cfg.operation.refluxRatio)} Q ${fmt(col.cfg.operation.reboilerDuty / 1000)} ` +
    `mhe ${fmt(last.mheMs, 0)}ms mpc ${fmt(last.mpcMs, 0)}ms ${JSON.stringify(last.status || {})} bias ${tw.bias.map((b) => b.toFixed(2))} ovr ${tw.stats.overruns}`);
};
const t0 = Date.now();
for (let k = 0; k < 6; k++) { col.advance(600, 0.1); line('OBS'); }
tw.setMode('auto'); tw.cfg.sp = [+(args.spD || 90), +(args.spB || 0.02)];
for (let k = 0; k < 18; k++) { col.advance(600, 0.1); line('MPC'); }
console.log('wall s', ((Date.now() - t0) / 1000).toFixed(1), 'stats', JSON.stringify(tw.stats));
