// Generates the anomaly-detection data set of the Case studies page (question 4) without a browser and writes its files.
// Usage: node scripts/make_dataset.mjs [output folder]     (default: dataset/)
// The scenarios, seeds, PCA baseline and file formats are those of src/casestudies.js; the read-me file that is written describes them.
import fs from 'fs';
import path from 'path';
import { configure, CASES, fdFiles } from '../src/casestudies.js';

const out = process.argv[2] || 'dataset';
const init = JSON.parse(fs.readFileSync(new URL('../src/init.json', import.meta.url)));
configure(init, () => ({ total: 0 }));                     // the cost function is not used by question 4
const r = await CASES.find((c) => c.id === 'q4').run({}, (f) => process.stdout.write(`\rsimulating ${(100 * f).toFixed(0)} %`));
fs.mkdirSync(out, { recursive: true });
for (const [name, text] of Object.entries(fdFiles(r))) fs.writeFileSync(path.join(out, name), text);
console.log(`\n${r.test.length} test runs written to ${out}/`);
console.log(`PCA baseline: ${r.nDet} of ${r.nFault} anomalies detected, false-alarm rate ${(100 * r.far).toFixed(2)} %`);
for (const b of r.byClass) console.log(`  ${b.kind}: ${b.nDet} of ${b.n}${b.missed.length ? ' (not detected: ' + b.missed.join(', ') + ')' : ''}`);
