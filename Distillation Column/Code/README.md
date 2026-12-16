# Distillation Column: Digital Twin (source code)

This folder has the source of the browser-based digital twin of the distillation column. The build bundles it into one self-contained HTML page, `../Distillation_Column_Digital_Twin.html`. To use the twin, see the guide in [`../README.md`](../README.md). Developed by Victor M. Zavala, Department of Chemical and Biological Engineering, University of Wisconsin–Madison.

An interactive digital twin of an ethanol–water distillation column, built to demonstrate a five-layer design protocol:

1. 3D rendering
2. Physical model (the simulated plant)
3. Data and sensors, with an information-flow model (delays, packet loss, compute time, failures)
4. Moving horizon estimation (MHE)
5. Model predictive control (MPC) toward operator set-points

The plant is simulated; the MHE and MPC use a simpler internal model, so plant-model mismatch is part of the demonstration.

## Run it

Needs [Node.js](https://nodejs.org) 22.12 or newer.

```bash
npm install
```

```bash
npm run dev
```

Open the address it prints (usually http://localhost:5173). Pick a scenario on the left and press **Run scenario**.
Other commands: `npm test` checks the physics, `npm run build` makes a static site in `dist/`, and `npm run build:single` writes the single-file page `../Distillation_Column_Digital_Twin.html` (public version: default column, no laboratory data). With the dependency versions in `package-lock.json`, a clean install and `npm run build:single` reproduced the published page byte for byte.

## Where things are

| Folder | Contents |
|---|---|
| [`docs/DESIGN_PROTOCOL.md`](docs/DESIGN_PROTOCOL.md) | The design protocol: steps, acceptance checks, decisions, lessons, checklist. **Start here.** |
| [`docs/DIGITAL_TWIN.md`](docs/DIGITAL_TWIN.md) | Implementation reference: how the protocol maps to the code |
| `src/model/` | Plant: thermodynamics and the dynamic column |
| `src/twin/` | `twin.js` (sensors, network, control cycle), `reduced.js` (internal model), `mhe.js`, `mpc.js` |
| `src/scene/` | 3D plant, sensor markers, computer vision, thermal vision |
| `src/ui/` | Panels, diagrams, plots, scenarios |
| `src/casestudies.js`, `src/ui/casepage.js` | Case studies: questions answered by fresh closed-loop runs, and the anomaly-detection data set |
| `src/notebooks.js`, `src/notebooks/` | Export of the Pyomo and JuMP notebooks |
| `tests/`, `twin-tests/` | Physics checks and closed-loop experiments |
| `build-single.mjs` | Single-file build |
| `src/model/calibration.js` | Used only by the calibrated build (`VITE_CAL=1`), which needs lab data not included here |

## Experiments without the browser

```bash
node twin-tests/closed-loop.mjs spD=89.5 tauMHE=60 tauMPC=90
```

Any setting in `Twin.cfg` can be given this way. To add a scenario, edit `src/ui/scenarios.js`.

## Model summary (`src/model/`)

* **Thermo** (`thermo.js`): NRTL activity model with Aspen VLE-IG parameters, plus Antoine vapour pressures.
  It reproduces the azeotrope at x = 0.897, 78.2 °C. Liquid enthalpy includes the NRTL excess enthalpy, and the
  vapour enthalpy uses Watson-corrected ΔH<sub>vap</sub>. Liquid density, viscosity and surface tension are modelled for hydraulics.
* **Column** (`column.js`): a dynamic MESH model.
  * The states are the molar holdup and ethanol holdup on each stage.
  * Vapour flows come from the stage energy balances, including the holdup and wall heat-loss terms.
  * Tray behaviour uses Murphree efficiency (O'Connell or fixed, with Colburn entrainment and weeping corrections).
  * Liquid outflow uses the Francis weir.
  * Tray pressure drop is the sum of the dry orifice, liquid head and surface-tension terms, which gives a pressure profile down the column.
  * Operating limits: Fair jet flooding, Sinnott weep point, Bennett froth height and downcomer backup.
  * Reboiler: bottoms level is held by a PI controller.
  * Condenser: ε-NTU model, so it vents when cooling is insufficient. Reflux comes from a lab-style swinging-funnel splitter.
* **Configuration** (`config.js`): all geometry and operating parameters live here. Defaults are 12 trays,
  150 mm ID (~6" glass sections, estimated from a lab photo), 200 mm spacing, 25 mm weirs, 2 mm holes at 4 % open area,
  18 L/h feed at 10 mol % ethanol, 10 kW reboiler (20 L) and R = 6.

The **2 · Physical model** tab lists every equation the code solves, then evaluates it for the selected tray.

## Next step: calibration with lab data

These parameters were chosen without plant data. Fit them to your measurements, roughly in order of impact:

1. Tray geometry (`config.js → geometry`) from the drawings.
2. Murphree efficiency: use a fixed value or apply a multiplier to O'Connell. Fit it to the TI-101…112 temperature profile.
3. Wall heat-transfer coefficients (`heatLoss`). Fit them to the steady-state energy balance (Q<sub>R</sub> − Q<sub>C</sub> − preheat).
4. Condenser UA. Fit it to the cooling-water ΔT.
5. Downcomer and flooding correlation factors. Check them against observed flooding or ΔP.

`window.col` (plant), `window.twin2` (digital twin) and `window.twin` (scene) expose the model in the browser console for scripted experiments.
