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
│   │                 anomaly-detection data set (seeded scenarios, PCA baseline, metrics, files);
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
│   ├── make_init.mjs    regenerates src/init.json (24 h settle from a given state)
│   └── make_dataset.mjs writes the anomaly-detection data set of the Case studies page (npm run dataset)
├── build.mjs         esbuild bundle → single HTML (inlines JS, CSS, KaTeX fonts), written to
│                     ../Tennessee_Eastman_Digital_Twin.html
├── package.json, package-lock.json
└── USER_GUIDE.md
```

The model (`sim.js`, `twin.js`, `verify.js`) and the case studies (`casestudies.js`) have no browser dependencies, so they can be imported in Node for scripted runs.

## Generating data for your own research

**The data set of the Case studies page.** Question 4 ("Can anomalies be detected from the data?") generates a fixed data set and offers it as six files: training data (120 h of normal operation), 35 test runs of 10 h without labels, the ground truth (one row per run: anomaly, class, what was changed, magnitude, onset times, random seed), the hidden states behind the test data (true catalyst activity, coil heat-transfer factor, network state, and the value of every measured quantity without sensor fault and noise), a labelled copy of the test runs, and a read-me file that documents every column. One sample every 3 min; the test runs are 15 process disturbances, 6 sensor faults, 4 network faults, 2 equipment degradations, 4 combinations and 4 normal runs. `USER_GUIDE.md` describes the files and the PCA baseline.

- *In the browser:* open **Case studies**, run question 4, and press the six download buttons.
- *In Node:* `npm run dataset` writes the six files to `dataset/` (or `node scripts/make_dataset.mjs <folder>`); it takes about 40 s.

*Reproducibility.* All random numbers come from the seeded generator `mulberry` in `sim.js`. The seed of the data set (2026, `FD.seed` in `casestudies.js`) fixes the training run and the order of the test runs; each test run has its own seed, listed in the ground-truth file. Repeating the run in the same JavaScript engine gives the same files byte for byte (checked: two runs in Chrome). Node and Chrome do not give the same bytes: with Node 24 and Chrome 159 the ground-truth file is identical and the PCA baseline gives the same detections and delays, but some values in the data files differ in their last digits (largest relative difference found: 8 × 10⁻⁷), because the two engines round some mathematical functions differently and the closed-loop simulation carries the difference forward. For a comparison that must be exact, share the files, not the recipe.

*Other scenarios.* The scenario list is data at the top of the question-4 section of `casestudies.js`: `SENSOR_FAULTS`, `NET_FAULTS`, `DEGRADATIONS`, `COMBINATIONS`, and the settings in `FD` (seed, sampling interval, run lengths, onset times, confidence level of the limits). Edit them and run `npm run dataset` (and `npm run build` for the page). The data set, the baseline results and the text of the read-me file follow; the numbers quoted in `USER_GUIDE.md` do not, so update them.

**A single run of your own.** Drive the plant directly:

```js
import fs from 'fs';
import { Plant, mulberry } from './src/sim.js';
const p = new Plant(JSON.parse(fs.readFileSync('src/init.json')));
p.rng = mulberry(1);              // seed of the sensor noise and of the random disturbances
p.advance(2 * 3600);              // 2 h at the base case (seconds of plant time)
p.setIDV(1, true);                // a disturbance: IDV(1) to IDV(15)
p.setSensorFault(8, 'bias', 0.5); // a sensor fault: index of the measurement (0-based), 'bias' | 'drift' | 'stuck' | 'zero', magnitude
p.setNet(60, 0);                  // a network fault: latency [s], fraction of packets lost
p.deg.catRate = 1;                // catalyst deactivation [%/h]; p.deg.foulRate: fouling of the reactor coil [%/h]
p.advance(4 * 3600);
console.log(p.t, p.rx, p.cmd);    // time [h]; XMEAS 1–41 as received by the control system; XMV 1–12
console.log(p.meas, p.deg, p.tripped);   // readings at the transmitters; true activity and fouling; shutdown reason or null
```

Record `p.rx` and `p.cmd` every few minutes of plant time to obtain rows in the format of the data set (see `record()` in `casestudies.js`).

The data come from a reduced-order model. They are not comparable number for number with the classical Tennessee Eastman data sets, which were generated with the original code of Downs and Vogel, and nothing here is an established benchmark.

## Making changes

- **Parameters** are in `K` and `PARAMS` in `sim.js`. Each entry in `PARAMS` records its source: the problem statement (DV), the original code (TE), the base case (BC), a value fitted to the base case (FIT), or an assumption (ASM). Keep the source labels up to date, because the Equations panel and the Guide display them.
- **After a change to the model**, run `npm test`. If the steady state has moved, run `npm run init` to re-settle `src/init.json`, then run `npm test` again and compare the base case with `PUB` in the Equations panel.
- **Case studies and notebooks.** The results of the case studies are seeded and repeat exactly. The two exported notebooks were run from start to end and compared with the Case studies page (see `USER_GUIDE.md`). After a change to the model, to `casestudies.js` or to `notebooks.json`, the exported notebooks change: run both again before publishing.
- **After any change**, run `npm run build` and commit the rebuilt page along with the source.

## Reference

J. J. Downs and E. F. Vogel, "A plant-wide industrial process control problem," *Computers & Chemical Engineering* 17(3), 245–255, 1993.
