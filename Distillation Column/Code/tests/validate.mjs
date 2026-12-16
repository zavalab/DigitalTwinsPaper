// Physics validation: thermodynamics vs literature, then dynamic model run to steady state with
// mass / component / energy balance closure checks.   Run:  npm test
import * as th from '../src/model/thermo.js';
import { Column } from '../src/model/column.js';
import { DEFAULT_CONFIG } from '../src/model/config.js';

let fails = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${detail}`); if (!ok) fails++; };

// --- 1. Thermodynamics vs literature (1 atm; Perry's / DECHEMA data)
const lit = [ // x, y, T(C)
  [0.019, 0.170, 95.5], [0.0721, 0.3891, 89.0], [0.0966, 0.4375, 86.7], [0.2337, 0.5445, 82.7],
  [0.3273, 0.5826, 81.5], [0.5079, 0.6564, 79.8], [0.5732, 0.6841, 79.3], [0.7472, 0.7815, 78.4],
];
let maxDy = 0, maxDT = 0;
for (const [x, y, T] of lit) {
  const b = th.bubbleT(x, th.ATM);
  maxDy = Math.max(maxDy, Math.abs(b.y1 - y));
  maxDT = Math.max(maxDT, Math.abs(b.T - 273.15 - T));
}
check('VLE y vs literature', maxDy < 0.025, `max|dy|=${maxDy.toFixed(4)}`);
check('VLE T vs literature', maxDT < 1.0, `max|dT|=${maxDT.toFixed(2)} K`);
const az = th.azeotrope();
check('azeotrope composition', Math.abs(az.x - 0.894) < 0.01, `x=${az.x.toFixed(4)} T=${(az.T - 273.15).toFixed(2)} C`);

// ABV (distillery units): azeotrope ~95.6 wt% = ~97.2 % ABV; 10 mol% = ~27 % ABV
const abvAz = th.abv(az.x), abv10 = th.abv(0.10);
check('ABV conversion', Math.abs(abvAz - 97.2) < 0.6 && Math.abs(abv10 - 27.0) < 0.8, `azeotrope ${abvAz.toFixed(1)} % ABV, x=0.10 -> ${abv10.toFixed(1)} % ABV`);

// --- 2. Dynamic model to steady state
const col = new Column(DEFAULT_CONFIG);
const t0 = Date.now();
let prev = null;
for (let k = 0; k < 10 * 60; k++) {   // 10 h of simulated time in 1-min chunks
  col.advance(60, 0.1);
  if (k % 60 === 59) {
    const N = col.N;
    console.log(`t=${(col.t / 3600).toFixed(1)} h  xD=${col.x[0].toFixed(4)} xB=${col.x[N + 1].toFixed(5)} ` +
      `Ttop=${(col.T[1] - 273.15).toFixed(2)} Tbot=${(col.T[N + 1] - 273.15).toFixed(2)} D=${col.D.toFixed(5)} B=${col.B.toFixed(4)} V1=${col.V[1].toFixed(4)}`);
  }
  prev = prev;
}
console.log(`  (simulated 10 h in ${((Date.now() - t0) / 1000).toFixed(1)} s wall time)`);
const b = col.balances();
check('overall mass balance closure', Math.abs(b.massIn - b.massOut) / b.massIn < 0.005, `in=${(b.massIn * 3600).toFixed(3)} kg/h out=${(b.massOut * 3600).toFixed(3)} kg/h`);
check('ethanol balance closure', Math.abs(b.ethIn - b.ethOut) / b.ethIn < 0.01, `in=${b.ethIn.toExponential(4)} out=${b.ethOut.toExponential(4)} mol/s`);
check('energy balance closure', Math.abs(b.energyIn - b.energyOut) / b.energyIn < 0.01, `in=${b.energyIn.toFixed(1)} W out=${b.energyOut.toFixed(1)} W`);
check('distillate below azeotrope', col.x[0] < az.x + 1e-3, `xD=${col.x[0].toFixed(4)} (${th.abv(col.x[0]).toFixed(1)} % ABV)`);
check('T increases down the column', [...col.T].slice(1).every((T, i, a) => i === 0 || T >= a[i - 1] - 0.05));

console.log('\nStage profile:');
console.log(' stg   T[C]    P[kPa]   x       y      L[mol/s]  V[mol/s]  E_MV  flood%  weep  dP[Pa]');
for (let i = 0; i <= col.N + 1; i++) {
  const hy = col.hyd[i] || {};
  console.log(`${String(i).padStart(4)} ${(col.T[i] - 273.15).toFixed(2).padStart(7)} ${(col.P[i] / 1000).toFixed(2).padStart(8)} ` +
    `${col.x[i].toFixed(4)} ${col.y[i].toFixed(4)} ${col.L[i].toFixed(4).padStart(9)} ${col.V[i].toFixed(4).padStart(9)} ` +
    `${(col.E[i] || 0).toFixed(2)} ${hy.flood !== undefined ? (hy.flood * 100).toFixed(1).padStart(6) : '     -'} ` +
    `${hy.weep !== undefined ? hy.weep.toFixed(2) : '   -'} ${hy.dP !== undefined ? hy.dP.toFixed(0).padStart(6) : ''}`);
}
console.log(`\nQr=${b.Qr} W  Qc=${b.Qc.toFixed(0)} W  Qloss=${b.Qloss.toFixed(0)} W  q=${col.feed.q.toFixed(3)}  ` +
  `D=${col.toLph(col.D, col.x[0], 298).toFixed(2)} L/h  B=${col.toLph(col.B, col.x[col.N + 1], 298).toFixed(2)} L/h  recovery=${(b.ethRecovery * 100).toFixed(1)}%`);
process.exit(fails ? 1 : 0);
