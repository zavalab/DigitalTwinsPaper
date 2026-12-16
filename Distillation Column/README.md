# Distillation Column — Digital Twin

An interactive, browser-based digital twin of a **pilot-scale ethanol–water distillation column** for teaching separations, process dynamics, state estimation and model-based control. It is a 3D column with a live dynamic tray-by-tray simulator underneath, sensors and analysers that report over a modelled network, a **moving horizon estimator (MHE)**, a **model predictive controller (MPC)**, and five scripted scenarios.

The twin contains the five elements of a digital twin: **data** (twelve noisy, sampled and delayed sensors, and external data), **physics** (a dynamic MESH model of the column with tray hydraulics), **decisions** (an MPC that moves reflux ratio and reboiler duty towards operator set-points, above a PI level loop), **visualization** (a 3D column drawn from the model geometry, with standard, computer-vision, thermal, X-ray and uncertainty views) and **inference** (an MHE that estimates every tray composition and three parameters, with their uncertainty). Section 9 explains how it was built and verified.

**Developed by:** Victor M. Zavala, Department of Chemical and Biological Engineering, University of Wisconsin–Madison. **Open the twin:** <https://zavalab.github.io/DigitalTwins/distillation-column/>

**Audience:** senior undergraduate and graduate students in separations, process control, state estimation and process data analytics, and practitioners and researchers who want a compact example of how the layers of a digital twin exchange information.

**Off-line twin:** it is not connected to a real column. The "plant" is itself a model (the detailed one), and the estimator and the controller use a deliberately simpler model of it, so plant–model mismatch is part of what the twin shows.

The twin is a single self-contained HTML page. Open it in any modern desktop browser (Chrome, Edge, Firefox or Safari). There is nothing to install and no server. It was generated with a large language model under the direction of its developer and verified by him (section 9).

> **Teaching tool, not a design or operating tool.** This public version uses a default column configuration with parameters from the literature and engineering judgment. It is not calibrated with laboratory data (section 9).

---

## Contents

1. [Quick start (5 minutes)](#1-quick-start-5-minutes)
2. [The process in one page](#2-the-process-in-one-page)
3. [Screen layout](#3-screen-layout)
4. [Navigating the 3D column and its five views](#4-navigating-the-3d-column-and-its-five-views)
5. [Left panel: simulated scenarios](#5-left-panel-simulated-scenarios)
6. [Side panels: key variables, process flow, information flow, inspector](#6-side-panels-key-variables-process-flow-information-flow-inspector)
7. [Top bar: clock, speed, alarms, pages](#7-top-bar-clock-speed-alarms-pages)
8. [The Digital twin pages](#8-the-digital-twin-pages)
9. [How the twin was built and verified](#9-how-the-twin-was-built-and-verified)
10. [What is under the hood](#10-what-is-under-the-hood)
11. [Suggested class exercises](#11-suggested-class-exercises)
12. [Keyboard shortcuts](#12-keyboard-shortcuts)
13. [Tag and variable reference](#13-tag-and-variable-reference)
14. [Limitations and good practice](#14-limitations-and-good-practice)
15. [References](#15-references)
16. [Authors and citation](#16-authors-and-citation)

---

## 1. Quick start (5 minutes)

1. **Open the page.** It starts **paused** at plant time 00:00:00 on the default column (14 sieve trays, 150 mm in diameter), with a reflux ratio of 6 and a reboiler duty of 10 kW.
2. **Read the User Guide.** The red **User Guide** button at top right (marked "Start here") opens five short steps.
3. **Press ▶** (or Space). The clock runs at **10×** by default; the speed list goes up to 1200× (1 s = 20 min).
4. **Look around.** Drag to rotate, scroll to zoom, right-drag to pan. The **View** bar under the column (Column, Top, Feed, Bottom) flies the camera to a section.
5. **Click a tray.** The right panel shows its state, hydraulics, operating limits and geometry, with a live close-up.
6. **Change what the 3D view shows** with the switch above the column: **Standard**, **Computer vision**, **Thermal vision**, **X-ray** and **Uncertainty**.
7. **Run a scenario.** On the left, open one of the five **Simulated Scenarios** and press **Run scenario**. The plant is reset and integrated for 8 h under MPC (a message shows the progress); then the scripted events play. Raise the speed to 300× or 1200×, and use the scenario's **Watch** buttons to jump to the relevant page.
8. **Open the layers** with **Digital twin** in the top bar (section 8).

---

## 2. The process in one page

The column separates a dilute **ethanol–water** feed into a distillate rich in ethanol and a bottoms stream that is nearly water. Ethanol and water form a minimum-boiling azeotrope (the twin's thermodynamic model places it at an ethanol mole fraction of about 0.90 and 78.2 °C at 1 atm), which bounds the distillate strength from above.

```
                               cooling water
                                    │
                    ┌──────────► CONDENSER (total, vented)
                    │               │ condensate
                    │           REFLUX SPLITTER (reflux ratio R = L/D)
                    │            │            │
                    │   reflux L │            └──► distillate D ──► receiver
                    │            ▼
              ┌───────────┐
              │  tray 1   │  top
              │    ...    │
 feed tank ─► pump ─► preheater ─► tray 5 (feed tray)
              │    ...    │
              │  tray 14  │  bottom
              └───────────┘
                    │  ▲
              liquid│  │vapour (boil-up)
                    ▼  │
                 REBOILER (heat duty Q) ──► bottoms B (level control) ──► receiver
```

The published file uses the default configuration:

| Item | Value in the twin |
|---|---|
| Trays | 14 sieve trays, numbered 1 (top) to 14 (bottom); stage 0 is the condenser and reflux splitter, stage 15 the reboiler |
| Diameter, tray spacing, weir height | 150 mm, 200 mm, 25 mm |
| Feed tray | 5 |
| Tray holes | 2 mm, 4 % open area |
| Reboiler volume | 20 L |
| Feed at the start | 18 L/h at 10 mol % ethanol (about 27 % ABV), 70 °C |
| Reflux ratio and duty at the start | R = 6 and Q = 10 kW |
| Top pressure, cooling water | 1 atm; 6 L/min at 20 °C |

Strengths are shown in **% ABV** (alcohol by volume at 20 °C) and as mole fractions.

---

## 3. Screen layout

| Area | What it is |
|---|---|
| **Top bar** | ▶ play/pause, plant clock, speed-up, **+6 h**, **Reset**, **Digital twin**, **Process flow**, **Information flow**, **Trends**, **Case studies**, live alarm chips, **User Guide** |
| **Left panel** | **Simulated Scenarios**: five scripted runs |
| **Lower left** | **Information flow**: a live miniature of the data network |
| **Centre** | The 3D column with its instrument tags; the view-mode switch above it and the camera **View** bar below it |
| **Upper right** | **Key variables**: controlled outputs and manipulated inputs over the past 2 h, with the MPC forecast and its 50 % and 90 % bands |
| **Lower right** | **Process flow**: a live miniature of the process flow diagram |
| **Overlays** | User Guide, Digital twin (ten pages), Trends (with the plant overview and the event log), Dynamic Trends, Case studies |

When you click a piece of equipment, the two right-hand panels are replaced by its **inspector** and a live close-up camera; ✕ brings them back. On a phone the panels are stacked under the 3D view.

---

## 4. Navigating the 3D column and its five views

| Action | Effect |
|---|---|
| Left-drag | Rotate |
| Scroll / pinch | Zoom |
| Right-drag | Pan |
| Click a tray, the reboiler, the condenser, the feed system or a receiver (or its label) | Select it: the inspector shows its details and a live close-up camera |
| Double-click | Fly the camera to it |
| **View** bar: Column, Top, Feed, Bottom | Fly to the whole column or to a section |
| Click a sensor tag | Open the **3 · Sensors** page |
| **Esc** | Deselect and return to the overview panels |

**The rendering is consistent with the model.** The equipment that is drawn is the equipment that is modelled:

- The column has one glass section and one tray per model tray (14), at the model's diameter and tray spacing, with the feed line entering at the model's feed tray.
- On each tray the clear liquid, the froth, the downcomer liquid, the bubbles and any weeping drops follow the tray's hydraulic variables. Liquid is coloured by its ethanol content, and particles show the vapour and liquid traffic.
- The reflux splitter is a swinging funnel that spends the fraction R/(R+1) of each cycle returning liquid to the column, and a plume at the condenser vent appears when the condenser cannot condense all the vapour.
- The feed tank and the product receivers are displays filled from the integrated flows, not part of the column model. The room and the support structure are not drawn.

**Sensor markers.** Each of the twelve sensors has a tap point, a leader line and a tag at its location, showing the last value that *arrived* in the historian. The marker is green when healthy, red when a fault is injected, amber when no recent data has arrived, and grey when the sensor is excluded from the estimator. Tray-temperature tags of the plant model appear only when you zoom in.

**Five views of the same state** (switch above the column):

| View | What it shows |
|---|---|
| **Standard** | Equipment, liquid inventories, animated flows, sensor tags |
| **Computer vision** | The frame reduced to edges, in green on black, with a heads-up display of the state estimate, the control mode, inputs and set-points, and the last solve time and status of the MHE and the MPC |
| **Thermal vision** | Every part coloured by its temperature in the plant model on a fixed 10–105 °C scale. It is not a simulated infrared camera; equipment without a modelled temperature is drawn at ambient |
| **X-ray** | Every surface translucent, so shell, trays, liquid and internals show through one another |
| **Uncertainty** | Each stage coloured by how reliably the MHE infers its temperature, on a fixed logarithmic scale from 0.01 K to 3 K, with the inferred temperature ± 2 standard deviations per stage. A switch chooses **With mismatch** (the MHE standard deviation combined with the recent measured-minus-inferred difference at live sensors) or **MHE only** |

The Uncertainty view uses only quantities that a real twin would have: it does not use the plant's true temperatures.

---

## 5. Left panel: simulated scenarios

The left panel lists five scripted runs. In this published file the operator does not move sliders: set-points, faults and network settings change **only through the scenarios**, and the settings shown on the Digital twin pages are read-only.

Every scenario starts the same way: the plant is reset; the MPC is put in control with set-points of **90.0 % ABV** for the distillate and **0.05 % ABV** for the bottoms, no faults and the default information-flow settings; and the plant is integrated for **8 h** to settle. The distillate set-point is 90.0 % ABV because the 14-tray column makes more than 88.5 % ABV at the lowest reboiler duty that the MPC may use (8.5 kW), so a lower set-point could not be held together with the bottoms set-point. Then the events play at fixed times. A progress bar shows the elapsed time; **Stop** resets the plant to the baseline and **Restart** runs the scenario again. Each event is written to the event log and marked on the key-variable plots. Measurement noise is random, so runs differ slightly.

| # | Kind and title | Scripted events (time after the start) | Length | Watch buttons |
|---|---|---|---|---|
| 1 | Set-point change: *Stronger distillate* | +5 min: distillate set-point 90.0 → 91.0 % ABV | 150 min | Distillate trend, MPC plan, Decision logic |
| 2 | Sensor fault: *Distillate analyser reads high* | +5 min: AI-301 gets a +2 % ABV offset; +65 min: it is recalibrated | 150 min | Distillate trend, Sensors, Solver fit χ²/n |
| 3 | Disturbance: *Weaker feed from upstream* | +5 min: feed ethanol set to 7 mol %, unmeasured | 180 min | Feed estimate, Bottoms trend, Process flow |
| 4 | Information flow: *Slow computer, lossy network* | +5 min: MHE takes 60 s and MPC 90 s (more than the 120 s cycle), 20 % of packets are lost, MPC limited to 80 iterations; +15 min: distillate set-point 90.0 → 91.0 % ABV | 150 min | Timing, Solver diagnostics, Information flow |
| 5 | Equipment fault: *Cooling-water outage* | +5 min: cooling water fails; +20 min: it is restored | 240 min | Process flow, Distillate trend, Decision logic |

The scenarios are meant to show, in order: how an MPC paces moves with analysers that report late; how an estimator limits the damage of a biased analyser; how an unmeasured feed composition is inferred; what late and missing information does (skipped cycles, valves held); and what happens when the plant leaves the range of the internal model, which has no condenser.

> **Check of the published file.** Scenario 1 was run three times on the published file for this README, in a headless browser: the scenario was started with its button, and the plant was then advanced with the page's own integrator. It behaved as its summary says. The 8 h of settling ended in normal operation (no alarm) with R ≈ 5.1 to 5.5 and Q ≈ 8.5 to 8.8 kW, at or just above the lower duty limit of 8.5 kW. Three hours after the set-point change the distillate analyser read 91.0 to 91.2 % ABV while the true distillate was 90.8 to 90.9 % ABV, the bottoms analyser read 0.05 % ABV, and the inputs had moved to R ≈ 9.0 to 9.4 and Q ≈ 13.2 to 13.6 kW: the target is approached slowly and the true value was still 0.1 to 0.2 % ABV below it. Over the 332 control cycles of each run there were no overruns and no failures; 25 to 28 MHE solves and 1 to 6 MPC solves were flagged "not converged", all but one of them during the 8 h of settling. Your numbers will differ slightly because of the random noise.

---

## 6. Side panels: key variables, process flow, information flow, inspector

### Key variables (upper right)

Six small plots over the past 2 h, continued into the future with the latest MPC forecast: the two **controlled outputs** (distillate and bottoms strength, each with set-point, estimate, analyser samples and the forecast with 50 % and 90 % bands), the two **manipulated inputs** (reflux ratio and duty, each with the applied value, the planned moves and its limits), and the reboiler level with the bottoms flow of its PI loop.

A line under the plots lists what is **also watched**: the tray 7 temperature, the estimated feed composition, the column pressure drop and the distillate flow. The y-axes are fixed so that the plots do not rescale during a run; a value beyond a range is drawn at the edge and flagged "off scale". **Expand** opens the Forecast page.

### Process flow (lower right) and Information flow (lower left)

- **Process flow** is a miniature flow diagram: the column coloured tray by tray by composition, the streams, the duties (or **VENTING**), a dot per sensor, and who is setting R and Q. **Expand** opens the PFD page.
- **Information flow** is a miniature of the data network: boxes from sensors to actuators with their live status, progress bars for the current cycle, and the number of overruns. **Expand** opens the Network page.

### Inspector (after clicking equipment)

- **Tray**, in four sub-tabs: *State* (efficiency, temperature, pressure, compositions, relative volatility, flows, holdup), *Hydraulics* (liquid and froth heights, velocities, pressure drop), *Limits* (gauges for jet flooding, downcomer backup and weeping) and *Geometry*. A button opens the model equations evaluated for that tray.
- **Reboiler**, **condenser and reflux splitter** (with a gauge of condenser load against its capacity and the uncondensed vent), **feed system** (with the thermal condition q) and **product receivers**: their states, flows and duties.

With nothing selected, the same inspector shows the **plant overview** on the Trends page (section 7).

---

## 7. Top bar: clock, speed, alarms, pages

- **▶ / ❚❚** (Space) and the **plant clock** (hh:mm:ss of plant time). The twin starts paused.
- **Speed-up:** 1×, 10× (default), 60×, 300× or 1200×. Use 300–1200× to follow a scenario.
- **+6 h** integrates six hours of plant time immediately; the twin layers keep running during the jump.
- **Reset** restarts the plant at time zero with the current operating conditions and cancels a running scenario.
- **Digital twin** opens the ten pages of section 8. **Process flow** and **Information flow** open two of them directly.
- **Trends** opens a page with the **plant overview** (sub-tabs *Summary*, *Streams*, *Energy* and *Balances*, the last with mass, ethanol and energy in against out), the **trend charts** (product strength, mole fractions, temperatures, flows and duties, control loops, controller outputs, and plant truth against MHE estimate and MPC set-point for both products, over 10 min to 8 h or the whole run), and the **Events** log. **Dynamic Trends** opens six charts side by side.
- **Case studies** opens a page of questions that are answered by running the twin (see *Case studies* below).
- **Alarms.** Chips for flooding and near-flood on a tray (above 100 % and 85 % of flood), downcomer flood, weeping and heavy weeping (above 10 % and 40 %), condenser overloaded and venting, heater tripped, cooling water lost, reboiler level low (below 15 %) or high (above 95 %), and no vapour reaching the top. With no alarm the chip reads **Normal operation**.

There are no interlocks: the twin raises alarms but never trips the plant.

### Case studies

The **Case studies** page lists four questions. **Run** answers a question with new closed-loop simulations (plant, sensors, network, MHE and MPC) on copies of the column, so the twin on screen is not disturbed. The answer is given in words with the numbers behind it, a table and charts, and the page states the criterion and the assumptions. Nothing is stored in the file: every number is computed when you press Run. A run takes about 10 to 45 s.

Every run starts from the same baseline: the default column, settled for 8 h with the MPC in control at set-points of 90.0 and 0.05 % ABV. Sensor noise, weather and network jitter use seeded random numbers (the seed is shown on the page), so a run gives the same numbers every time in the same browser.

| # | Question | What is run | Criterion |
|---|---|---|---|
| 1 | How long does it take to make a set-point change in the distillate purity? | Three steps of the distillate set-point (+0.5, +1.0 and −1.0 % ABV) with the MPC in control, 180 min each | Time after which the true distillate stays within ±0.25 % ABV of the new set-point |
| 2 | What happens when the feed gets weaker and nobody measures it? | Feed ethanol drops by 3 mol %; one run with the MHE and MPC in control and one with reflux ratio and duty held fixed | Largest deviation of the distillate, time outside ±0.25 % ABV, value at the end |
| 3 | How well does the twin know the tray compositions that no sensor measures? | A set-point step; the MHE estimate of every stage is compared with the plant model at every cycle | Root-mean-square error per stage, and how often the 90 % band of the estimate contains the true value |
| 4 | Can we detect anomalies from the data? | One normal training run (360 min), one normal test run and six test runs with one fault each (120 min, fault at 30 min) | Detection rate, detection delay and false-alarm rate, at limits set on the training run |

**Anomaly detection and its data set (question 4).** The six faults are a thermometer that reads high, one that drifts and one that is stuck, a distillate analyser that reads high, a weaker feed that is not measured, and a loss of tray efficiency. Two detectors are run by default: **PCA monitoring** (Hotelling T² and SPE on the twelve sensors as delivered to the control system and the two commanded inputs) and the **MHE fit statistic** χ²/n. Both use limits at the 99 % quantile of the training run and raise an alarm after three consecutive rows above a limit. The page reports, for each fault, whether it was detected and after how long, the false-alarm rate on fault-free rows, and a chart of each statistic against its limit with the onset marked. Missed detections are reported as such.

The same runs can be downloaded, so that you can test your own detector on them:

| File | Content |
|---|---|
| `distillation_fd_train_normal.csv` | The training run: normal operation, one row per minute |
| `distillation_fd_test_BLIND.csv` | The seven test runs **without labels**. The run numbers are shuffled, so they say nothing about the fault |
| `distillation_fd_ground_truth.json` | The answers: for every run the fault, what was changed physically, its type, magnitude and units, and the onset time. Also the data dictionary (every column with its description, units, sampling period, delay and noise), the network settings, the definition of the metrics, the scores of the two detectors of the page, the configuration of the twin and the random seed |
| `distillation_fd_test_LABELLED.csv` | The same test runs **with** labels (fault number, type, active flag, onset), for convenience |
| `distillation_fd_readme.txt` | A short description of the files, the columns and the metrics |

To try blind detection, use only the training file and the BLIND file, and then score your alarms against the ground-truth file with the metrics defined there. The data are simulated by the twin. The data set is meant for comparing fault-detection algorithms on the same runs; it is not an established benchmark.

**Notebooks.** Two buttons at the top of the page download a Jupyter notebook each: **Notebook · Pyomo** (Python) and **Notebook · JuMP** (Julia). Each contains, with the parameter values written by the twin at the time of export and with the equations stated before the code:

- the **plant model** of the twin (stage balances, NRTL equilibrium, tray efficiency, enthalpies, tray hydraulics, operating limits, reboiler, condenser, feed and heat loss);
- the **reduced model**, the **MHE**, the **MPC** and the **information flow** of the twin (sensors with their noise and delays, the network, the timing of the control cycle);
- one section per question.

Questions 1 to 3 run the same closed loop as the page: the plant is the detailed model, the estimator and the controller are the twin's MHE and MPC on the reduced model, with the same sampling and the same seeded random numbers. This part is plain Python or plain Julia, written line by line as in the twin. Each of these questions is followed by a *reference* computed with the reduced model written in Pyomo or JuMP and solved with Ipopt (optimal control with a perfect model; estimation with data from the reduced model); the reference numbers are not those of the page, and each notebook says what differs. Question 4 loads the downloaded files, runs the PCA detector with plain linear algebra and scores it against the ground-truth file. The Pyomo notebook takes about 7 min to run and the JuMP notebook about 4 min; they need Ipopt and the packages named in their first section.

> **Check of the notebooks.** Both notebooks, as downloaded from the published file together with the data-set files, were executed from the first cell to the last without errors (Pyomo notebook: 412 s; JuMP notebook: 201 s). For questions 1 to 3, the 111 quantities that the page reports (settling times, times to 90 % of the change, inputs, product strengths, deviations, estimation error and coverage of the 90 % band for every stage, parameter estimates) were compared between the case-study code of the twin, run in Node.js to keep all digits, and the two notebooks. All times, counts and coverages are identical. The other numbers agree to a relative difference of at most 6 × 10⁻⁵ (four significant digits or better): for example, with fixed inputs the distillate ends at 81.96967 % ABV in the twin, 81.96969 in the Pyomo notebook and 81.96957 in the JuMP notebook. The agreement is not exact to the last digit because exp, log and powers round differently in JavaScript, Python and Julia, and the closed loop carries these differences forward; the twin itself differs by a similar amount between JavaScript engines (Node.js and Chrome). The numbers displayed by the page in Chrome equal those of the notebooks at the displayed precision. For question 4 the notebooks reproduced the detection rates, the mean detection delays and the false-alarm rates of the page exactly. The reference parts of the two notebooks agree with each other to at least ten significant digits.

---

## 8. The Digital twin pages

**Digital twin** opens an overlay with ten pages. Their settings are displayed but cannot be edited in the published file; the exceptions are the **Fail next MHE** and **Fail next MPC** buttons on the Timing page.

### Architecture, PFD, Network

- **Architecture.** The five layers, each with its live status and an **Open →** button, what moves up and down between them and how long each hop takes, and a timing chart with one row per control cycle (bars for the MHE, the MPC and the network against the start of the next cycle).
- **PFD.** The process flow diagram with live conditions: temperature and strength on every tray, the instruments, a stream table (feed, reflux, distillate, bottoms), duties, and who is moving each valve.
- **Network.** Every element that gathers, moves, stores or generates data, from the sensors and external sources through the historian, the estimator and the controller to the actuators, with live status colours.

### 2 · Physical model

Every equation the plant model solves, in seven numbered blocks, each followed by the same equation evaluated with the **live values** of one tray (the tray selected in 3D, or the feed tray): stage balances; phase equilibrium; tray efficiency; enthalpies; tray hydraulics; operating limits; and the reboiler, condenser, feed condition and wall heat loss.

### 3 · Sensors

A table of the twelve sensors: period, internal delay, noise, last value received, true value now (which only a simulator can show), age of the data, packets sent and lost, whether the MHE uses the sensor, and its fault state.

| Tag | Measurement | Period | Delay | Noise (s.d.) |
|---|---|---|---|---|
| TI-101, 103, 105, 107, 109, 111, 113 | Temperature of the odd trays | 5 s | 0 | 0.1 °C |
| TI-115 | Reboiler temperature | 5 s | 0 | 0.1 °C |
| FI-201 | Reflux flow | 5 s | 0 | 0.004 mol/s |
| FI-202 | Distillate flow | 5 s | 0 | 0.0008 mol/s |
| AI-301 | Distillate analyser (GC) | 300 s | 240 s | 0.3 % ABV |
| AI-302 | Bottoms analyser (GC) | 600 s | 420 s | 0.003 % ABV |

The fault types in the model are dropout, frozen, bias, drift and noisy; in the published file only scenario 2 injects one. Below the table are three **external factors**: weather (ambient and cooling-water temperature, with a daily cycle), the energy market (an electricity price with an evening peak) and the upstream feed.

### Timing: the information-flow model

Everything in the twin layers runs in **plant time**:

- Each sensor samples on its own period. A sample is delayed inside the instrument (the analysers), then by the network latency plus a random jitter, and may be lost. It is stored in the **historian** with its sample time and its arrival time.
- A **control cycle** starts every T<sub>s</sub> = 120 s. The MHE uses only the data that has *arrived* by then. Its result is published τ<sub>MHE</sub> later, the MPC result τ<sub>MPC</sub> after that, and the command reaches the valves after the command latency. The reflux splitter acts at once; the heat input follows through a first-order valve lag.
- If the previous cycle is still computing when the next one is due, the new cycle is **skipped** (an overrun). Long compute times therefore lengthen the effective sample time.
- A command can also be lost on the network; the valves then keep their last values.

| Setting | Default |
|---|---|
| Control cycle T<sub>s</sub> | 120 s |
| Sensor network latency, jitter, packet loss | 2 s, up to 1 s, 0 % |
| Compute times τ<sub>MHE</sub>, τ<sub>MPC</sub> | 15 s, 25 s (each varied by ± 20 % at random) |
| Controller-to-valve latency | 2 s |
| Steam valve lag | 30 s |
| If the MPC fails | hold the last input (the alternative in the model is the next move of the previous plan) |
| Delay compensation | on: the MPC starts from the state predicted at the time its move will act |

The compute times τ are budgets in plant time, separate from the real solve times on your computer, which the diagnostics report in milliseconds. The page also counts cycles, overruns, failures, lost packets and lost commands. **Fail next MHE** and **Fail next MPC** force one failure so that you can watch the fallback branch.

### 4 · MHE

Four views: **Results** (the three estimated parameters against the plant's true values, the estimated composition profile against the plant's, the last solve, and the estimates over time), **Temperature uncertainty** (the inferred temperature profile with its two bands, the sensor readings, and a table of reliability by stage), **Formulation and solver**, and **Model** (the reduced model side by side with the plant model).

The estimator, as coded:

- **Unknowns:** the composition of every stage at the start of the window (16 values for this column) and three parameters: the boil-up factor η, the tray efficiency E and the feed composition z<sub>F</sub>, bounded by 0.5 ≤ η ≤ 1.4, 0.15 ≤ E ≤ 1 and 0.01 ≤ z<sub>F</sub> ≤ 0.45.
- **Window:** the last 10 cycles (20 min). Measurements are matched by the time they were *taken*; missing samples (dropout, packet loss, late analyser results) drop out of the sum.
- **Objective:** weighted least squares of measurement residuals, plus an arrival cost that ties the window-start state and the parameters to the previous solution moved one sample forward. There is no process noise inside the window.
- **Solution:** single shooting (the reduced model is simulated across the window), Gauss–Newton with Levenberg–Marquardt damping, a Jacobian by forward finite differences, a dense Cholesky solve of the normal equations, bounds enforced by clipping each step, at most 15 iterations.
- **Outcomes:** *converged*, *not converged* (iteration limit reached; the estimate is still used, and flagged) or *failed* (the estimate is replaced by an open-loop prediction from the last one).
- **Fit statistic:** the cost per measurement, χ²/n, is about 1 when the residuals match the assumed noise and much larger under a sensor fault or model mismatch.
- **Uncertainty:** the posterior is approximated as Gaussian with information matrix JᵀJ at the solution; 40 draws of states and parameters are carried to the end of the window.

### 5 · MPC

Three views: **Results** (both outputs with set-point, estimate, analyser samples, prediction and bands; both inputs with the current plan, earlier plans and the implemented moves; tables of the current plan and of what was implemented), **Formulation and solver**, and **Model**.

The controller, as coded:

- **Controlled outputs:** distillate strength in % ABV and the base-10 logarithm of the bottoms strength in % ABV. **Manipulated inputs:** reflux ratio R and reboiler duty Q.
- **Horizon:** 40 samples of 120 s (80 min), with five moves held for 1, 1, 2, 4 and 8 samples.
- **Objective:** weighted squared deviation from the set-points (weights 1 and 6) plus a penalty on input moves (0.2 and 0.3). An energy-cost term exists in the code but its weight is zero, so the electricity price is displayed and not used.
- **Limits:** 0.5 ≤ R ≤ 20, 8.5 ≤ Q ≤ 25 kW, and a maximum change per move of 0.6 in R and 1.0 kW in Q.
- **Solution:** successive linearization. Each cycle the reduced model is simulated with the inputs frozen and with each future move perturbed, which gives a linear prediction; the resulting quadratic program is solved by an accelerated projected-gradient method (restarted every 25 iterations), projecting onto the bounds and then onto the rate limits. Only the first move is sent.
- **Offset-free action:** a filtered output bias (analyser minus estimate) and a state disturbance (the mean correction the MHE keeps applying to the model's prediction) are added to the prediction.
- **Outcomes:** *converged*, *not converged* (iteration limit reached; the fallback is applied) or *failed*.

### Forecast

For the latest MPC solution (or an earlier one, with **Earlier**, **Later** and **Live**): the realized history, the forecast of both outputs with nested 50 % and 90 % bands, the implemented and planned inputs, and tables of the action taken, what the MPC expects 10, 30 and 60 min ahead, and **whether past bands were right** (later analyser samples against earlier forecasts). The bands come from the 40 posterior draws and a draw of the analyser bias. They leave out future disturbances and the model error that the bias cannot absorb.

### Decision logic

- **Flowchart.** The logic run every cycle: skip if the previous cycle is still running, build the window, solve the MHE (or fall back to an open-loop estimate), update the bias, compensate the delay, solve the MPC (or fall back), send the command (or lose it), actuate. Colours mark the path the last cycle took, a solver that stopped short of convergence, a failure branch and the step running now.
- **Solver diagnostics.** Solve time, iterations and outcome of every MHE and MPC problem: statistics, two charts, and a table of the last cycles with the fit χ²/n and the action taken.

---

## 9. How the twin was built and verified

The twin is organized around the five elements of a digital twin (physics, data, inference, decisions, visualization), which its own pages call layers. It is verified with balances and with literature values. Its developer directed the large language model that generated it and checked the equations, the parameters and the results listed below.

### The five elements and their depth

The elements are those defined in the paper (data, physics, decisions, visualization, inference); the second column gives the definition of each element in the paper.

| Element | What it is | In this twin | Depth |
|---|---|---|---|
| **Data** | Measurements and external signals that inform the twin | Eleven sensors with sampling period, delay, noise and fault state; external data; a network with latency, jitter and packet loss; a historian | Synthetic sensors with realistic sampling, delays and failures; no data from a real column |
| **Physics** | A model that predicts how the system responds | Dynamic MESH model on 16 stages with NRTL equilibrium, Murphree efficiency, tray hydraulics and limits, a condenser that vents when overloaded, wall heat losses | High: 32 differential states, real time in a browser |
| **Decisions** | Actions taken on the system | MPC of two outputs with two inputs, limits, delay compensation, offset-free correction and a fallback; a PI level loop | High |
| **Visualization** | A realistic 3D rendering of the system | 3D column at the model geometry, driven by the model; five views; sensor markers; live PFD, network and logic diagrams; equations with live values | High |
| **Inference** | Estimation of the unobserved state from observable data | Moving horizon estimation of 16 compositions and 3 parameters on a reduced model; posterior draws; temperature reliability by stage; forecast bands with a running check of their coverage; a fit statistic (χ²/n) that flags sensor faults and model mismatch | High |

### Equations, parameters and sources

Every equation of the plant model is shown on the **2 · Physical model** page in the code's symbols and SI units, with live values. The reduced model and the two optimization problems are shown on the **Model** and **Formulation and solver** views of the MHE and MPC pages.

### Calibration

This public version of the twin uses the default configuration, with parameters taken from the literature and from engineering judgment. **It is not calibrated with laboratory data.** The geometry, the operating conditions, the tray-efficiency and hydraulic correlations, the heat-loss coefficients, the sensor noise and delays, and the network settings are plausible values for a pilot-scale column, not measurements of a particular one.

A calibration of the plant model against runs of a laboratory column is described in the accompanying paper. It is not part of this file: the page has no laboratory measurements and no fitted parameter values.

What the file does let you check is listed under *Verification checks* below: the thermodynamic model against literature data, the closure of the balances, and the estimator and the forecast against the plant model.

### Verification checks

**Physics checks** (a script in the twin's source; it runs the model on the default configuration, the one in the published file):

| Check | Pass criterion |
|---|---|
| Vapour composition against eight literature points at 1 atm (Perry's / DECHEMA data) | largest difference below 0.025 in mole fraction |
| Bubble temperature against the same points | largest difference below 1.0 K |
| Azeotrope composition | within 0.01 of an ethanol mole fraction of 0.894 |
| % ABV conversion | azeotrope near 97.2 % ABV; 10 mol % near 27 % ABV |
| Mass, ethanol and energy balances after 10 h of simulated time | in and out agree within 0.5 %, 1 % and 1 % |
| Distillate composition | below the azeotrope |
| Temperature profile | increases down the column |

**Live checks in the published file:** the *Balances* sub-tab (mass, ethanol and energy in against out), the MHE estimates against the plant truth, the count of analyser samples inside earlier 90 % bands on the Forecast page.

**Closed-loop checks.** The source also has scripts that compare the reduced model with the plant, run the closed loop for 10 h under nominal and degraded information flow, and test the coverage of the temperature-uncertainty measure. They run on the default column, the one in the published file.

Passing these checks shows that the code solves its equations consistently. They do not show that the model describes a particular real column (section 9).

### What is assumed or not verified

- **No plant data.** No laboratory data are used in this file. Holdups, the reboiler volume and the valve lag are assumed, so time constants are plausible, not measured.
- **Tray decks and efficiency.** Hole size and open area are assumed, and flooding and weeping predictions depend on them. The tray efficiency comes from a correlation, not from measurements.
- **Sensors, estimator and controller.** Noise levels, analyser delays and network settings are assumed; the analysers, the MHE and the MPC are a design study, not a copy of an existing installation.

---

## 10. What is under the hood

All numerical code (the plant model, the thermodynamics, the reduced model, the estimator, the controller and their linear algebra) is JavaScript written for this twin. It runs in the browser, with no external solver and no server. The only libraries are **three.js** (3D), **KaTeX** (equations) and **Vite** (build). The published file is a single-file build of the default configuration of the source.

| Layer | Implementation |
|---|---|
| **Plant model** | Dynamic MESH model of a sieve-tray column. States: molar holdup and ethanol holdup on each of the 16 stages. Vapour flows from the stage energy balances, including the holdup term and wall heat loss. Explicit Euler with Δt = 0.1 s; everything else is algebraic and recomputed every step |
| **Thermodynamics and trays** | NRTL activity coefficients and Antoine vapour pressures; bubble and dew points by Newton iteration; enthalpies with excess enthalpy; Murphree efficiency from the O'Connell correlation with an entrainment correction; Francis weir, tray pressure drop, flooding, weeping, downcomer backup |
| **Reduced model** | Used by both the MHE and the MPC: constant molar overflow, constant tray holdups, one Murphree efficiency for all trays, equilibrium tabulated at the top pressure, boil-up V = ηQ/λ with λ = 40 kJ/mol. States: 16 liquid compositions. Explicit Euler with steps of 2 s (MHE) and 4 s (MPC) |
| **Estimator** | Moving horizon estimation by single shooting, Gauss–Newton with Levenberg–Marquardt damping, finite-difference Jacobian, dense Cholesky; 19 unknowns; posterior draws from the Cholesky factor of JᵀJ |
| **Controller** | MPC by successive linearization (finite-difference step responses of the reduced model) and a projected-gradient quadratic program with 10 unknowns, bounds and rate limits; output bias and state disturbance for offset-free control; delay compensation; fallback |
| **Graphics and UI** | three.js scene with a live close-up camera; custom shaders for the computer-vision, thermal, uncertainty and X-ray views; HTML labels, SVG diagrams, canvas charts and KaTeX equations |

---

## 11. Suggested class exercises

The exercises use only what the published file offers: the 3D column and inspector, the pages, and the five scenarios. Statements only.

### Separations and thermodynamics

- **Equilibrium on a tray.** On **2 · Physical model**, click three trays (top, middle, bottom) and compare the activity coefficients, the relative volatility and the gap between the vapour leaving and the equilibrium vapour. Relate the gap to the Murphree efficiency.
- **Efficiency along the column.** On the same page, compare the tray efficiency of the three trays. Which properties in the correlation make it change from tray to tray?
- **Balances.** On Trends, open the *Balances* sub-tab shortly after a scenario event and again once the plant has settled. Why do in and out differ during the transient?

### Process dynamics and control

- **Time scales.** Start from time zero, open Trends and estimate the time constants of a tray temperature and of the distillate strength. Why do they differ?
- **Constraints.** Run scenario 1 and read the Key variables panel. How close are the inputs to their limits after the settling period and after the set-point change? Why does the MPC move both inputs to change one product?

### State estimation and digital twins

- **Estimate against truth.** On the MHE Results view, compare the three estimated parameters with the plant values over time. Which simplifications of the reduced model (Model view) could explain the differences?
- **A biased analyser.** Run scenario 2 and follow the fit χ²/n on the Solver diagnostics. How would you use it to detect the fault automatically?
- **Late and missing information.** Run scenario 4. On the Timing page and the flowchart, count the skipped cycles and the fallback branches, and explain from the compute times why cycles are skipped.

---

## 12. Keyboard shortcuts

| Key | Action |
|---|---|
| **Space** | Play / pause |
| **Esc** | Close the open page (Digital twin, Trends, Dynamic Trends, Case studies), or deselect the equipment and return to the overview panels |

---

## 13. Tag and variable reference

### Equipment (as labelled on the PFD page)

| Tag | Equipment | Tag | Equipment |
|---|---|---|---|
| C-100 | Column, 14 sieve trays | E-102 | Condenser |
| TK-100 | Feed tank | D-101 | Reflux splitter |
| P-101 | Feed pump | E-103 | Reboiler |
| E-101 | Feed preheater | FV-102 | Bottoms valve |

The sensor tags are listed in section 8 (3 · Sensors).

### Controllers

- **MPC**: distillate and bottoms strength → reflux ratio R and reboiler duty Q.
- **LIC-101**: reboiler level → bottoms flow (PI, set-point 60 %).
- **TIC-104, TIC-107**: tray-temperature PI loops to reflux ratio and to reboiler duty; drawn on the PFD and off while the MPC is in control.

---

## 14. Limitations and good practice

- **Not calibrated.** The file uses a default configuration with parameters from the literature and engineering judgment (section 9). Do not read its numbers as those of a real column.
- **Plant–model mismatch is deliberate.** The estimator and the controller use a simpler model than the plant, so the estimated parameters differ somewhat from the plant values, and a few solves are flagged "not converged" (section 5).
- **Explore through scenarios.** Set-points, faults, network settings and tuning cannot be edited in the published file.
- **Performance.** A scenario first integrates 8 h of plant time, which takes several seconds to a few tens of seconds. Software-only graphics (no GPU) are much slower.
- **No persistence.** Reloading the page restarts the twin.
- **Not for safety or operating decisions.** This is an educational simulator. It has alarms and no interlocks.

---

## 15. References

These are the sources named in the twin's own equations page, model code and tests, as they appear there.

- O'Connell (1946): tray efficiency correlation.
- Colburn (1936): entrainment correction of the tray efficiency.
- Fair (1961), with the Lygeros & Magoulas (1986) curve fit: jet flooding.
- Bennett et al. (1983): effective froth density and froth height.
- Francis weir formula: liquid flow over the weir.
- Eduljee / Sinnott weep-point correlation: weeping.
- Aspen Plus VLE-IG binary parameters: NRTL model for ethanol–water.
- Perry's / DECHEMA vapour–liquid equilibrium data at 1 atm: check of the thermodynamic model.
- CRC Handbook / OIML tables: density of ethanol–water mixtures at 20 °C, used for % ABV.
- Kumar et al., "Stochastic MPC for central HVAC plants", arXiv:2002.10065 (Figs. 10–11): layout of the forecast display.

---

## 16. Authors and citation

This twin was developed by **Victor M. Zavala** (Department of Chemical and Biological Engineering, University of Wisconsin–Madison).

It is one of the case studies of the paper:

> V. M. Zavala, A. Mukherjee, and J. C. Flory. *Digital Twins for Chemical Engineering Research, Education, and Outreach.* (2026).

If you use the twin in a course, a talk or a publication, please cite the paper.

- Published twin: <https://zavalab.github.io/DigitalTwins/distillation-column/>
- Code and this guide: <https://github.com/zavalab/DigitalTwinsPaper/tree/main/Distillation%20Column>
- All digital twins of the group: <https://zavalab.github.io/DigitalTwins/>
