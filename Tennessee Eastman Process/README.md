# Tennessee Eastman Process: Digital Twin (source code)

This folder has the full source of the browser-based digital twin of the Tennessee Eastman (TE) process (Downs and Vogel, 1993). The build bundles it into one self-contained HTML page, `Tennessee_Eastman_Digital_Twin.html`. Developed by Angan Mukherjee, Department of Chemical and Biological Engineering, University of Wisconsin–Madison.


- **Using the twin** (controls, labs, verification, course material): see [`USER_GUIDE.md`](USER_GUIDE.md).
- **Changing the twin:** read on.

## Quick start

Requires Node.js 18 or later.

```bash
npm install        # three.js, KaTeX, esbuild
npm test           # runs the ten verification checks in Node (about 5 s)
npm run build      # writes ../Tennessee_Eastman_Digital_Twin.html (the published page)
```

Open the built page in Chrome, Edge, Firefox or Safari. Use the dependency versions in `package-lock.json` (`npm ci`) to reproduce the published page.

The published page `Tennessee_Eastman_Digital_Twin.html` is the output of this build: `npm run build` writes it one level above `Code/`, next to `USER_GUIDE.md`. A clean rebuild (`npm ci`, then `npm run build`) was compared with the published page with `cmp` and gives the same bytes.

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
│   ├── main.js       app entry: renderer and camera, top bar, UI panels, charts, Equations panel
│   ├── views.js      Computer vision and X-ray views (how the frame is rendered), view notes,
│   │                 colour bar of the Thermal vision view
│   ├── labs.js       Labs workspace: step test and identification, loop tuning,
│   │                 control structures and RGA, design and optimization, hybrid twin
│   ├── casestudies.js  Case studies: the four questions as runs on copies of the plant, the
│   │                 fault-detection data set (seeded scenarios, PCA baseline, metrics, files);
│   │                 no browser dependencies
│   ├── casepage.js   Case studies page: list, Run buttons, answers, charts, downloads
│   ├── notebooks.js  export of the model and the case studies as Jupyter notebooks
│   │                 (Pyomo and JuMP); values are read from the model at export time
│   ├── notebooks.json  the cells of the two notebooks
│   ├── guide.js      in-app Guide (About, Five elements, Design & verification,
│   │                 Courses & problems, References)
│   ├── body.html     page markup
│   ├── style.css     styles (imports KaTeX CSS)
│   └── init.json     initial plant state: the settled base case
├── tests/
│   └── run_checks.mjs   runs src/verify.js headless; exit code 1 on any failure
├── scripts/
│   └── make_init.mjs    regenerates src/init.json (24 h settle from a given state)
├── build.mjs         esbuild bundle → single HTML (inlines JS, CSS, KaTeX fonts), written to
│                     ../Tennessee_Eastman_Digital_Twin.html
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
- **Case studies and notebooks.** The results of the case studies are seeded and repeat exactly. The two exported notebooks were run from start to end and compared with the Case studies page (see `USER_GUIDE.md`). After a change to the model, to `casestudies.js` or to `notebooks.json`, the exported notebooks change: run both again before publishing.
- **After any change**, run `npm run build` and commit the rebuilt page along with the source.

## Reference

J. J. Downs and E. F. Vogel, "A plant-wide industrial process control problem," *Computers & Chemical Engineering* 17(3), 245–255, 1993.
