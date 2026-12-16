# Tennessee Eastman Process: Digital Twin (source code)

This folder has the full source of the browser-based digital twin of the Tennessee Eastman (TE) process (Downs and Vogel, 1993). The build bundles it into one self-contained HTML page, `Tennessee_Eastman_Digital_Twin.html`. Developed by Angan Mukherjee, Department of Chemical and Biological Engineering, University of Wisconsin–Madison.


- **Using the twin** (controls, labs, verification, course material): see [`USER_GUIDE.md`](USER_GUIDE.md).
- **Changing the twin:** read on.

## Quick start

Requires Node.js 18 or later.

```bash
npm install        # three.js, KaTeX, esbuild
npm test           # runs the ten verification checks in Node (about 5 s)
npm run build      # writes Tennessee_Eastman_Digital_Twin.html
```

Open the built page in Chrome, Edge, Firefox or Safari. With the dependency versions in `package-lock.json`, the build reproduces the published page byte for byte.

> **Note.** The published page `Tennessee_Eastman_Digital_Twin.html` also contains additions that are not yet in this source: the top bar in the format of the distillation twin, the five elements in the order of the paper, a wider opening view, the Case studies page with its fault-detection data set and notebook export, and the Computer vision and X-ray views. Until they are ported, a build from this source does not reproduce the published page, and it should not replace it.

## Layout

```
TEP_Digital_Twin/
├── src/
│   ├── sim.js        process model: constants, parameters with sources, XMV/IDV/XMEAS tables,
│   │                 flash and Kremser, the Plant class (dynamics, sensors, network, faults,
│   │                 controllers, interlocks, alarms, mass audit, cost)
│   ├── twin.js       inference layer: catalyst-activity and coil-fouling estimators,
│   │                 soft sensors (mechanistic, RLS, neural net, hybrid) with ±1σ, forecast
│   ├── verify.js     the ten verification checks (also run from the Equations panel)
│   ├── scene.js      three.js plant: vessels at the modeled volumes, piping, trays,
│   │                 instruments, labels, thermal and information views
│   ├── main.js       app entry: renderer and camera, UI panels, charts, Equations panel
│   ├── labs.js       Labs workspace: step test and identification, loop tuning,
│   │                 control structures and RGA, design and optimization, hybrid twin
│   ├── guide.js      in-app Guide (About, Five elements, Design & verification,
│   │                 Courses & problems, References)
│   ├── body.html     page markup
│   ├── style.css     styles (imports KaTeX CSS)
│   └── init.json     initial plant state: the settled base case
├── tests/
│   └── run_checks.mjs   runs src/verify.js headless; exit code 1 on any failure
├── scripts/
│   └── make_init.mjs    regenerates src/init.json (24 h settle from a given state)
├── build.mjs         esbuild bundle → single HTML (inlines JS, CSS, KaTeX fonts)
├── package.json, package-lock.json
└── USER_GUIDE.md
```

The model (`sim.js`, `twin.js`, `verify.js`) has no browser dependencies. You can import it in Node for scripted runs, for example to generate labeled data for anomaly-detection benchmarks:

```js
import fs from 'fs';
import { Plant } from './src/sim.js';
const p = new Plant(JSON.parse(fs.readFileSync('src/init.json')));
p.advance(2 * 3600);          // 2 h at base case
p.setIDV(1, true);            // switch on IDV(1)
p.advance(4 * 3600);
console.log(p.t, p.meas);     // time [s] and XMEAS 1–41 (as measured, with noise)
```

## Making changes

- **Parameters** are in `K` and `PARAMS` in `sim.js`. Each entry in `PARAMS` records its source: the problem statement (DV), the original code (TE), the base case (BC), a value fitted to the base case (FIT), or an assumption (ASM). Keep the source labels up to date, because the Equations panel and the Guide display them.
- **After a change to the model**, run `npm test`. If the steady state has moved, run `npm run init` to re-settle `src/init.json`, then run `npm test` again and compare the base case with `PUB` in the Equations panel.
- **After any change**, run `npm run build` and commit the rebuilt page along with the source.

## Reference

J. J. Downs and E. F. Vogel, "A plant-wide industrial process control problem," *Computers & Chemical Engineering* 17(3), 245–255, 1993.
