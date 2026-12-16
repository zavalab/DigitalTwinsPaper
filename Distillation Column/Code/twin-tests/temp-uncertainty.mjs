// Inferred temperature uncertainty by stage, checked against the plant.
//   node twin-tests/temp-uncertainty.mjs            all sensors
//   node twin-tests/temp-uncertainty.mjs T5 T7      with these sensors lost
import { Column } from '../src/model/column.js';
import { DEFAULT_CONFIG, cloneConfig } from '../src/model/config.js';
import { Twin } from '../src/twin/twin.js';
const col = new Column(cloneConfig(DEFAULT_CONFIG)), tw = new Twin(col); col.twin = tw; tw.setMode('auto');
col.advance(8 * 3600, 0.1);
for (const id of process.argv.slice(2)) tw.setFault(id, 'dropout');
col.advance(1800, 0.1);
const N = col.N, acc = Array.from({ length: N + 2 }, () => ({ sd: 0, pr: 0, su: 0, e: 0, e2: 0, in2: 0, tot: 0, inT: 0, n: 0 }));
let last = null;
for (let k = 0; k < 240; k++) {
  col.advance(60, 0.1); const e = tw.est; if (!e.tunc || e === last) continue; last = e;
  // compare with the plant at the estimate's own time (nearest record is close at quasi-steady state)
  const rel = tw.tempReliability();
  e.tunc.forEach((q, i) => { const er = q.T - (col.T[i] - 273.15), a = acc[i]; a.sd += q.sd; a.pr += q.prior; a.su += q.support; a.e += er; a.e2 += er * er; a.in2 += Math.abs(er) <= 2 * q.sd; a.tot += rel[i].total; a.inT += Math.abs(er) <= 2 * rel[i].total; a.n++; });
}
console.log('stage sensor  sd[K]  prior  support  ensemble_sd  bias[K]  rms[K]  within2sd  total[K]  within2total');
acc.forEach((a, i) => { const v = tw.est.ens.map((s) => tw.model.temp(s.x, i)), m = v.reduce((p, q) => p + q, 0) / v.length, es = Math.sqrt(v.reduce((p, q) => p + (q - m) ** 2, 0) / (v.length - 1));
  const s = tw.sensors.find((q) => q.kind === 'T' && q.stage === i); console.log(String(i).padStart(3), (s ? s.tag + (s.fault === 'ok' ? '' : '*') : '-').padEnd(9), [a.sd, a.pr, a.su].map((x) => (x / a.n).toFixed(3)).join('  '), es.toFixed(3), (a.e / a.n).toFixed(3), Math.sqrt(a.e2 / a.n).toFixed(3), (a.in2 / a.n).toFixed(2), (a.tot / a.n).toFixed(3), (a.inT / a.n).toFixed(2)); });
