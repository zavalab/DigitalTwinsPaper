// Runs the ten verification checks of the twin (src/verify.js) in Node, without the browser.
// These are the same checks as "Run all checks" in the Equations panel. Exit code 1 if any check fails.
import fs from 'fs';
import { Plant } from '../src/sim.js';
import { runChecks } from '../src/verify.js';

const init = JSON.parse(fs.readFileSync(new URL('../src/init.json', import.meta.url)));
const t0 = Date.now();
const res = await runChecks(Plant, init);
for (const r of res) console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name}: ${r.value}${r.note ? '  (' + r.note + ')' : ''}`);
const nFail = res.filter((r) => !r.pass).length;
console.log(`\n${res.length - nFail}/${res.length} checks passed in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
process.exit(nFail ? 1 : 0);
