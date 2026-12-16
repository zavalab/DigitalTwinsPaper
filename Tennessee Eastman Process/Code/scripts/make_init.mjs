import { Plant } from '../src/sim.js';
import fs from 'fs';
const p = new Plant(JSON.parse(fs.readFileSync(process.argv[2] || 'src/init.json'))); p.advance(3600*24);
const s = p.snapshot(); fs.writeFileSync('src/init.json', JSON.stringify(s));
const q = new Plant(s); q.advance(3600*2); console.log(q.meas.slice(0,22).map(x=>x.toFixed(2)).join(' '));
