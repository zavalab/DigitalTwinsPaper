# Distillation digital twin: implementation reference

This document maps the five layers and the information-flow model onto the code. The protocol behind them is in [DESIGN_PROTOCOL.md](DESIGN_PROTOCOL.md). In the app, click **Digital twin** in the top bar.

```
            ┌──────────────────── 1 · 3D rendering (src/scene) ────────────────────┐
            │                                                                       │
 external   │   2 · Physical model (plant)            the "real" column             │
 factors ──►│   src/model/column.js  (MESH, NRTL, hydraulics, PI loops)             │
 weather,   │        │ true states                       ▲ valve positions          │
 price,     │        ▼                                   │ (steam lag τ_v)          │
 feed       │   3 · Data & sensors  ─── network ───►  historian       actuators     │
            │   period, delay, noise, faults   latency, jitter, loss    ▲           │
            │                                        │                 │ cmd latency│
            │                                        ▼                 │            │
            │   4 · Inference: MHE (τ_MHE) ──► estimate ──► 5 · Decision: MPC (τ_MPC)│
            │        src/twin/mhe.js                          src/twin/mpc.js       │
            │                                                     ▲                 │
            │                                         operator set-points           │
            └───────────────────────────────────────────────────────────────────────┘
```

## Main page

- **Centre**: 3D column only (no room, structure or control panel). Every sensor has a marker, tag, live reading and status colour at its location (`src/scene/sensors.js`). **Computer vision** draws the view in green on black with a heads-up display (`src/scene/vision.js`). **Thermal vision** colours equipment by the plant model's temperatures, 10–105 °C (`src/scene/thermal.js`); unmodelled equipment is at ambient, and it is not a simulated infrared camera.
- **Left**: five scenarios, and the condensed information-flow diagram with progress bars.
- **Right**: key-variable plots (controlled outputs with set-points beside manipulated inputs, with the MPC forecast), and the condensed process-flow diagram (`src/ui/monitor.js`). **Expand** opens the full pages; clicking equipment shows its details here.

The twin starts with the MPC in control. Variables are typeset with KaTeX (`src/ui/tex.js`). Visitors change the plant only through scenarios; settings in the twin pages are read-only.

## Scenarios (`src/ui/scenarios.js`)

Each run resets the plant, settles it for 8 h under MPC at 90.0 / 0.05 % ABV, then plays its events. Measurement noise is random, so runs differ slightly.

| # | Scenario | Events | Observed (plant values) |
|---|---|---|---|
| 1 | Stronger distillate | set-point 90.0 → 91.0 % | 90.8 % after 150 min, bottoms about 0.05 %, no solver problems |
| 2 | Analyser reads high | AI-301 +2 % for 60 min | product 90.1 → 89.7 %, back to 90.1 % |
| 3 | Weaker feed | feed 10 → 7 mol % | MHE estimates about 6.4 mol %; product dips to 89.6 %, then recovers |
| 4 | Slow computer, lossy network | τ 60 + 90 s, 20 % loss, 80 MPC iterations, set-point 91.0 % | 36 of 75 cycles skipped, 36 of 39 MPC solves not converged; ends 90.2 %, target not reached |
| 5 | Cooling-water outage | 15 min without cooling water | vapour vents, distillate lost; about an hour to return, MHE not converged in about 20 cycles (23 in the run recorded) |

## Prediction uncertainty and the Forecast page

- After each MHE solve, the posterior is approximated as Gaussian with information matrix JᵀJ (19 unknowns). 40 draws of (x, θ) are carried to the current time.
- After each MPC solve, every draw plus a draw of the analyser bias is simulated under the plan (`Twin.forecast`), giving 50 % and 90 % bands over 80 min.
- `Twin.skill` compares past forecasts with later analyser samples. In three 4 h tests (steady, set-point step, feed step) 78–100 % of samples fell inside the 90 % band (distillate 78–94 %, bottoms 88–100 %).
- Not included: future disturbances, and model error the bias cannot absorb. η and z_F carry mismatch bias, so their bands need not contain the plant value.
- The layout follows Figs. 10–11 of Kumar et al., arXiv:2002.10065. `src/ui/forecast.js`.

## Temperature uncertainty (3D **Uncertainty** view; 4 · MHE → Temperature uncertainty)

- **MHE only:** posterior s.d. of each stage temperature, `diag(G (JᵀJ)⁻¹ Gᵀ)^½` with `G = ∂T/∂(x_s, θ)` at the current time (`src/twin/mhe.js`). It assumes the internal model is right.
- **With mismatch:** adds, in quadrature, the mean measured − inferred over 30 min at live sensors, interpolated between them (`Twin.tempReliability`). It uses no plant truth. It lags fast transients by up to 30 min.
- Scale: log, fixed at 0.01–3 K. Grey equipment has no inferred temperature.
- If the MHE fails, the spread of the propagated draws is shown.
- Check (`twin-tests/temp-uncertainty.mjs`, quasi-steady, 4 h): with all sensors the plant lies within 2 s.d. of the combined measure 76–100 % of the time at every stage, against 0–100 % for MHE only (0 % at the distillate, trays 13–14 and the reboiler). With TI-105, 107 and 109 lost, trays 8–9 are covered only 29–39 % of the time: the model error there is not visible to the remaining sensors.

Progress bars for the MHE, MPC and command follow plant time (`src/ui/progress.js`).

The **5 · MPC** results page shows both outputs and both inputs with the current plan, earlier plans and implemented moves (`mpcView` in `src/ui/forecast.js`). KaTeX in diagrams is drawn on an HTML layer (`liftMath` in `src/ui/tex.js`) because WebKit misplaces it inside SVG.

## Panel pages

| Page | Shows |
|---|---|
| Architecture | The five layer cards with live status, plus the cycle timeline |
| PFD | Live process flow diagram. Shows the equipment (TK-100, P-101, E-101, C-100, E-102, D-101, E-103), every tray's temperature and strength, the stream table, the instruments (TIC-104/107, LIC-101, AI-301/302), and who sets each valve (PI loop or MPC). |
| 2 · Physical model | Every plant equation with live values for the selected tray |
| 3 · Sensors | The sensor table with fault status (read-only), plus the external factors |
| Network | Information-flow network diagram: sensors, external sources, field network, historian, MHE, MPC, operator, command network, actuators. Data paths are animated, sensor status is colour-coded, and the active compute step pulses. |
| Timing | Latency, packet-loss, compute-time and failure settings, shown read-only, plus a per-cycle Gantt chart against the T_s deadline |
| 4 · MHE / 5 · MPC | Results, formulation and solution method with solver statistics, and the internal model |
| Decision logic | Flowchart of the logic run each cycle, drawn with boxes only (decisions carry a ? tag) and equations in LaTeX (KaTeX): overrun check, MHE window, MHE success, delay compensation, MPC solve, convergence, fallback, mode, command delivery, actuation. It highlights the path the last cycle took and the step running now. |
| Decision logic → Solver diagnostics | Solve time (wall-clock ms) and iterations (% of limit) per cycle for the MHE and the MPC, with summary statistics (mean, p95, max) and a per-cycle table. Each solve is classified as **converged**, **not converged** (iteration limit hit before the stopping test: the MHE estimate is still used but flagged, and the MPC triggers the fallback) or **failed** (non-finite result or an injected fault, which triggers the fallback). For the MHE the table also shows the fit χ²/n (≈ 1 when residuals match the assumed sensor noise; values ≫ 1 point to a sensor fault or model mismatch). |

Diagram code: `src/ui/twindiagrams.js` (`pfdSVG`, `networkSVG`, `logicSVG`).

## Layers

| # | Layer | Role | Code | In the app |
|---|---|---|---|---|
| 1 | 3D rendering & visualization | Draws the plant's geometry in a realistic setting. It does no computation. | `src/scene/*` | Main 3D view |
| 2 | Physical model | The plant. In this twin, the full dynamic MESH column stands in for the real column: 14 sieve trays, NRTL VLE, tray hydraulics (weeping/flooding), energy balances, PI loops. | `src/model/column.js`, `thermo.js` | *2 · Physical model* tab |
| 3 | Data & sensors | Sensors sample the plant. External factors (weather, energy price, upstream feed) act on it. The **information-flow model** carries the data and commands (below). | `src/twin/twin.js` (`buildSensors`, `onStep`, `updateExternal`) | *Sensors*, *Network*, *Timing* tabs |
| 4 | Inference | Moving horizon estimation (MHE) of the states (16 compositions) and the parameters θ = [η heat-to-boil-up efficiency, E Murphree efficiency, z_F feed composition]. | `src/twin/mhe.js`, `reduced.js` | *4 · MHE* tab |
| 5 | Decision-making | Model predictive control (MPC). It manipulates reflux ratio R and reboiler duty Q to track the **operator's** set-points for distillate and bottoms strength. | `src/twin/mpc.js` | *5 · MPC* tab |

`src/twin/twin.js` (class `Twin`) ties the layers together. It runs inside the plant integrator: `Column.advance` calls `twin.onStep()` after every 0.1 s step. All timing is therefore in **plant time**, and the twin behaves the same at any speed-up.

### Plant vs internal model
The MHE and MPC never see the plant equations. They use a **reduced model** (`reduced.js`) with these simplifications:
- constant molar overflow
- constant holdups
- a single Murphree efficiency
- boil-up V = ηQ/λ
- an equilibrium table at the top pressure

The plant–model mismatch is deliberate. It is what the parameter estimates and the MPC output bias have to absorb.

## Layer 3 in detail — sensors and external factors

| Tag | Measures | Period | Internal delay | Noise (1σ) |
|---|---|---|---|---|
| TI-101 … TI-113, TI-115 | Tray temperatures (odd trays) and reboiler temperature | 5 s | 0 | 0.1 K |
| FI-201 / FI-202 | Reflux and distillate flows | 5 s | 0 | small |
| AI-301 | Distillate GC analyser (% ABV) | 300 s | 240 s | 0.3 % ABV |
| AI-302 | Bottoms GC analyser (% ABV) | 600 s | 420 s | 0.003 % ABV |

- **Sensor faults** (per sensor, shown on the *Sensors* tab):
  - `dropout`: no data.
  - `frozen`: the last value repeats.
  - `bias`: a constant offset.
  - `drift`: a ramp.
  - `noisy`: 6× noise.
  - Each sensor's `use` flag removes it from the estimator, the way an operator would disable a bad instrument.
- **External factors** (each has a `Twin.cfg` flag):
  - **Weather**: diurnal ambient temperature. Cooling water is T_cw = 13 + 0.35·(T_amb − 21) °C, and it reaches the condenser.
  - **Energy market**: electricity price with an evening peak. It enters the MPC's optional economic term.
  - **Upstream feed**: composition drift (Ornstein–Uhlenbeck), off by default. The MHE has to track it as the parameter z_F.

## Information-flow model

Every hop between the layers takes time and can fail:

```
sample (t_s) ─ sensor delay ─ network latency + jitter ─► historian (arrival t_a)
cycle k at t_k = k·T_s:
  MHE uses data with t_a ≤ t_k  ──τ_MHE──►  estimate published
  MPC starts from it            ──τ_MPC──►  move computed
  command                       ──latency──► valve (steam valve first-order lag τ_v; reflux immediate)
```

| Mechanism | Effect | Setting (`Twin.cfg`, shown on the *Timing* tab) |
|---|---|---|
| Sample period, sensor delay | Analysers report about 4–7 min old composition | per sensor (code) |
| Network latency / jitter | Data arrives late | `netLatency`, `jitter` |
| Packet loss | Measurements (and commands) go missing; they simply drop out of the MHE objective | `loss` |
| Compute time τ_MHE, τ_MPC (± jitter) | Dead time between sensing and actuation | `tauMHE`, `tauMPC`, `computeJitter` |
| **Overrun** | If τ_MHE + τ_MPC + latency > T_s, the next cycle is **skipped**. The effective sample time grows, and the loop can lose stability. | follows from the settings above |
| MHE failure | The estimate is propagated open loop from the last good one | `mheFailP`, `forceFail.mhe` |
| MPC non-convergence | Fallback: **hold** the last input, or **shift** to the next move of the previous plan | `mpcFailP`, MPC iteration budget, `mpcFallback`, `forceFail.mpc` |
| Delay compensation | The MPC predicts the state at the time its move will act. Switch it off to see what dead time does. | `delayComp` |

The Gantt chart in the *Timing* tab draws each control cycle from its own start. Bars show MHE, MPC and network → valve. The dashed line marks the deadline (the next cycle). Failed and skipped cycles are drawn in red.

## Layer 4 — MHE formulation

At cycle k, over a window of H = 10 samples (T_s grid):

min over x_s, θ of
‖x_s − x̄_s‖²/σ_x² + Σ_i (θ_i − θ̄_i)²/σ_θi² + Σ_j Σ_m ((y_m(t_j) − h_m(x(t_j), θ)) / σ_m)²

- x(t) comes from the reduced model, starting at x_s and driven by the **applied** inputs.
- The fit uses only measurements that had **arrived** by t_k, each placed at its **sample** time.
- The solver is single shooting with Levenberg–Marquardt Gauss–Newton under box bounds on θ.
- The arrival cost (x̄_s, θ̄) is the previous solution, shifted forward by one sample.

## Layer 5 — MPC formulation

The MPC uses successive linearisation about the estimate, propagated to the time of actuation:

min over u of Σ_t Σ_j w_j (c_j(t) + d_j − sp_j)² + Σ_k r·Δu_k² + λ_econ·price·Q

- The constraints are box limits on R and Q, and rate limits |Δu| ≤ Δu_max.
- **CVs:**
  - c₁ = distillate % ABV
  - c₂ = log₁₀(bottoms % ABV)
- **MVs:** R and Q.
- **Prediction:**
  - Horizon 40 × 120 s.
  - Move blocking [1, 1, 2, 4, 8].
- d_j is the analyser-based output bias (offset-free control).
- The QP is solved by projected FISTA with restarts. "Not converged" means the iteration budget ran out before the projected-gradient tolerance was met.
- **Operating limits**: Q ≥ 8.5 kW. Below about 8 kW the lower trays weep (`twin-tests/weep.mjs`). Q ≤ 25 kW (flooding margin). Both are set in `src/twin/mpc.js`.
- **Modes**:
  - *Off*: the PI loops run the plant.
  - *Observe*: sense and estimate; the MPC gives advice only.
  - *MPC*: closed loop. The temperature PI loops go to manual, and the MPC writes R and the steam valve.

## Verification scripts (`twin-tests/`)

```bash
node twin-tests/reduced-check.mjs                 # reduced model vs plant steady state
```
```bash
node twin-tests/closed-loop.mjs spD=91.0 spB=0.05   # 10 h closed loop, prints plant/estimate/inputs
```
```bash
node twin-tests/closed-loop.mjs tauMHE=60 tauMPC=90                 # overruns (skipped cycles)
```
```bash
node twin-tests/closed-loop.mjs loss=0.2 mpcFailP=0.3 mpcFallback=shift   # lossy network, failing solver
```
```bash
node twin-tests/weep.mjs                          # weeping vs reboiler duty → MPC duty floor
```

Reference results (nominal settings): MHE estimates E within about 3 %, z_F 4–7 % low and η 5–8 % low against the plant, in about 4–8 ms per solve. The bias is model mismatch. An earlier set-point of 87 % ABV could not be reached at the 8.5 kW duty floor.
