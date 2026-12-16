# Tennessee Eastman Process — Digital Twin

An interactive, browser-based digital twin of the **Tennessee Eastman (TE) challenge process** (Downs & Vogel, 1993) for teaching process control, process design, dynamic modelling and hybrid (physics + data) modelling. It is a 3D plant with a live dynamic simulator underneath, a plant-wide control system, the 15 standard TE disturbances, sensor and network faults, safety interlocks, and a **Labs** workspace for classroom experiments.

The twin contains the five elements of a digital twin: **data** (noisy sensors and delayed analyzers that reach the control system over a modeled network), **physics** (a reduced-order dynamic model), **decisions** (eleven PI loops, two control structures, tuning, design and optimization), **visualization** (a 3D plant drawn at the modeled volumes, with standard, thermal and information views) and **inference** (estimates of catalyst activity, coil fouling and product composition, each with its uncertainty). Section 9 explains how it was built and verified.

**Developed by:** Angan Mukherjee, Department of Chemical and Biological Engineering, University of Wisconsin–Madison. **Open the twin:** <https://zavalab.github.io/DigitalTwins/tennessee-eastman/>

**Audience:** senior undergraduate and graduate students in process control, plant-wide control and process design, and practitioners and researchers who use TE as a test bed.

**Off-line twin:** it is not connected to any plant. The "plant" is itself the model of the twin, and the estimators use deliberately simpler models of it, so plant–model mismatch is part of what the twin shows.

The twin is a single self-contained HTML page. Open it in any modern desktop browser (Chrome, Edge, Firefox or Safari). There is nothing to install and no server.

> **Teaching tool, not an established benchmark.** The simulator is a *reduced-order mechanistic model* written for this twin. Its parameters are tuned so the closed-loop steady state reproduces the published Mode 1 base case (reactor at 2705 kPa, 120.4 °C and 75 % level, about 22.9 m³/h of product at roughly 54/45 mol % G/H). It is **not** the original Downs & Vogel Fortran code. Responses are realistic in direction and size but will not match the original code number for number. Data generated with this twin, including the anomaly-detection data set of the Case studies page, are therefore not comparable number for number with the classical Tennessee Eastman data sets generated with the original Downs & Vogel code, and nothing here is an established benchmark.

---

## Contents

1. [Quick start (5 minutes)](#1-quick-start-5-minutes)
2. [The process in one page](#2-the-process-in-one-page)
3. [Screen layout](#3-screen-layout)
4. [Navigating the 3D plant](#4-navigating-the-3d-plant)
5. [Left panel: Operate, Loops, Faults, View](#5-left-panel-operate-loops-faults-view)
6. [Right panel: inspector, trends, analyzers, valves, events](#6-right-panel-inspector-trends-analyzers-valves-events)
7. [Top bar: clock, speed, alarms, guide, equations](#7-top-bar-clock-speed-alarms-guide-equations)
8. [Labs workspace](#8-labs-workspace)
9. [How the twin was built and verified](#9-how-the-twin-was-built-and-verified)
10. [What is under the hood](#10-what-is-under-the-hood)
11. [Courses and suggested class exercises](#11-courses-and-suggested-class-exercises)
12. [Keyboard shortcuts](#12-keyboard-shortcuts)
13. [Tag and variable reference](#13-tag-and-variable-reference)
14. [Limitations and good practice](#14-limitations-and-good-practice)
15. [References](#15-references)
16. [Authors and citation](#16-authors-and-citation)

---

## 1. Quick start (5 minutes)

1. **Open the page.** The plant starts at the Mode 1 base-case steady state with every control loop in AUTO. The plant clock runs at **60×**, so one second on screen is one minute of plant time.
2. **Look around.** Drag to orbit, scroll to zoom, and right-drag to pan. Use the **View** bar at the bottom (Plant, Feeds, Reactor, Condenser, Separator, Compressor, Stripper, Flare) to fly to a unit.
3. **Click the reactor.** The right panel shows its pressure, level and temperature gauges, live reaction rates, cooling duty, the twin's health estimates and composition bars. A small live close-up camera appears above it.
4. **Make a change.** In **Operate**, move the *Product G* set-point from 53.7 to 60 mol %. Set the speed to **1200×** and watch the trends: the D feed rises, product G climbs towards 60 and the reactor level moves while the control system re-balances.
5. **Break something.** In **Faults**, tick **IDV(6) A feed loss**. Alarms appear in the top bar. Within about 3–4 h of plant time the reactor pressure reaches 3000 kPa and the **Emergency shutdown** dialog appears. Click **Restart plant**.
6. **Change what the 3D view shows** with the **3D view** switch at the top of the plant: **Computer vision** reduces the rendered image to brightness and edges; **Thermal vision** colours the vessels and streams by their modeled temperatures; **X-ray** draws the plant translucent so that the internals show through the walls; **Information** shows each control loop as data travelling from its transmitter to the control room and from there to its valve.
7. **Degrade the data, not the plant.** In **Faults → Sensors & network**, add 120 s of network latency and 20 % packet loss, then step the TC-101 set-point: the process is unchanged, but control is worse because information arrives late or not at all.
8. **Open the Labs** (**Labs** button, or press **L**) for structured experiments: step testing, tuning, control-structure comparison, RGA, design optimization and hybrid modelling.
9. **Open the Guide** (red **User Guide** button, or press **G**) for the purpose, audience and elements of the twin, how it was verified, the links to courses and a set of problems; open **Equations** for the numbered model, the source of every parameter, the calibration against the published base case and the verification checks.

---

## 2. The process in one page

The TE process makes two liquid products, **G** and **H**, from four gaseous reactants, **A, C, D, E**, with an inert **B** and a by-product **F**:

| Reaction | Notes |
|---|---|
| A(g) + C(g) + D(g) → G(liq) | product; high activation energy, so it is favoured by higher temperature |
| A(g) + C(g) + E(g) → H(liq) | product |
| A(g) + E(g) → F(liq) | by-product |
| 3 D(g) → 2 F(liq) | by-product |

**Flowsheet (streams numbered as in Downs & Vogel):**

```
 A feed (1) ┐
 D feed (2) ├─► reactor feed header (6) ─► R-101 REACTOR ─(7)─► E-101 CONDENSER ─► V-101 SEPARATOR
 E feed (3) ┘          ▲          ▲         (cooling coil,                         │ vapour        │ liquid (10)
                       │          │          agitator)                              ▼               ▼
                       │          └──── recycle (8) ◄─── K-101 COMPRESSOR ◄─────────┤          P-102 pump
                       │                (recycle bypass valve XMV5)                 │               │
                       │                                                            └► purge (9) ─► FLARE
                       │                                                                            ▼
                       └────── stripper overhead (5) ◄───────── C-101 STRIPPER ◄── A & C feed (4) (stripping gas)
                                                                     │ steam reboiler
                                                                     ▼
                                                    product (11) ─► P-101 ─► T-201 product tank
```

The features that make TE a classic control problem are all present in the model:

- a **large gas recycle**, so units interact strongly
- an **exothermic reactor** whose temperature control is critical
- **integrating inventories**: reactor level, pressure and inert build-up
- **sampled, delayed analyzers**
- **tight shutdown limits**

---

## 3. Screen layout

| Area | What it is |
|---|---|
| **Top bar** | Play/pause, plant clock, speed, +1 h, Reset, Digital twin, Information flow, Case studies, Equations, Labs, live alarm chips, **User Guide** |
| **3D view switch** (top of the plant) | Standard, Computer vision, Thermal vision, X-ray or Information view |
| **Left panel** | Tabs: **Operate** (set-points and scenarios), **Loops** (controller faceplates), **Faults** (IDV 1–15, sensor faults, network), **View** (view mode, display options and stream-colour legend) |
| **Centre** | The 3D plant. Equipment labels can be clicked; instrument tags (e.g. `PI-7 2705 kPa`) and valve positions (e.g. `XMV10 41 %`) are live. |
| **Bottom** | View switcher: camera fly-to presets |
| **Right panel** | Inspector for the selected unit (with a live close-up), then charts: **Trends**, **Analyzers**, **Valves**, **Events** |
| **Overlays** | Guide, model panel (equations, sources, calibration, verification), Labs workspace, emergency-shutdown dialog |

---

## 4. Navigating the 3D plant

| Action | Effect |
|---|---|
| Left-drag | Orbit |
| Scroll / pinch | Zoom |
| Right-drag (or two-finger drag) | Pan |
| Click a unit or its label | Select it: the inspector shows its details and a live close-up camera |
| Double-click a unit | Fly the camera to it |
| Bottom **View** bar | Fly to Plant, Feeds, Reactor, Condenser, Separator, Compressor, Stripper or Flare |
| **Esc** | Deselect and return to the plant overview |

**The rendering is consistent with the model.** The equipment that is drawn is the equipment that is modeled:

- The reactor (36.8 m³) and the separator (99.1 m³) are drawn at the volumes of the model (cylinder plus 2:1 heads).
- Liquid surfaces sit where the modeled liquid volumes put them in that geometry. The separator normally holds about 6.5 m³ of liquid, which stays in its bottom head; the reactor holds about 18 m³.
- The stripper shows one tray per ideal stage *N* of its Kremser model (4 in the base design) above a base that holds the modeled base volume; changing *N* in the design lab changes the number of trays.
- Parts that are not modeled say so: the product tank T-201 (a receiver that fills with stream 11 and is shown emptied every 60 m³) and the cooling tower (the model supplies cooling water at a fixed inlet temperature).
- The layout is plausible, not surveyed: the real TE plant was disguised by its authors and no drawing of it exists.

**Five views of the same state** (switch at the top of the plant, or in **View**):

| View | What it shows |
|---|---|
| **Standard** | Equipment, liquid inventories, animated flows, valves, tags |
| **Computer vision** | The rendered image reduced to brightness and edges (a Sobel filter applied to every frame), drawn in green on black. Nothing is detected or measured from the image: the tags show the measurements of the model |
| **Thermal vision** | Vessels, liquids and streams coloured by their modeled temperatures (20–180 °C scale, repeated as a colour bar on the stage); parts with no temperature in the model (steam, product receiver) stay grey |
| **X-ray** | Every surface drawn translucent on a dark background, brighter where it is seen edge-on, so that the stripper trays, the liquids at the modeled holdups, the cooling coil and the agitator show through the walls. It is a rendering style, not a simulated radiograph: brightness does not represent density |
| **Information** | Each control loop as data: red chevrons carry the measurement from its transmitter to the control room, dark chevrons carry the command to its valve. Network latency slows them, packet loss fades them, a faulty sensor turns its line amber, and a loop in MAN goes pale |

**Twin estimates in the scene.** Labels on the reactor and the product analyzer show what the twin infers and what no sensor measures: catalyst activity and coil fouling with ±1σ, and product G now (hybrid soft sensor, ±1σ) next to the analyzer value that is 15–30 min old. They can be hidden in **View**.

**What else the 3D view shows live:**

- **Cut-away vessels.** The reactor, separator, stripper, condenser and product tank are opened so you can see inside. The reactor shows its cooling coil, its gas sparger with rising bubbles, and an agitator that turns at the XMV12 speed. The stripper shows its sieve trays and rising vapour, and the condenser its tube bundle and dripping condensate.
- **Animated stream flows.** Chevrons move along each pipe at a speed proportional to the actual flow. Colours: process gas (red), fresh feeds (pink), liquid (dark red), purge (orange), cooling water (slate), steam (grey).
- **Valves.** The actuator stem and indicator move with the valve opening.
- **Rotating equipment.** The compressor, pumps and cooling-tower fan spin at speeds tied to the process.
- **Flare.** Flame size follows the purge rate.
- **Instrument bubbles.** ISA-style tags (FI, PI, LI, TI, JI and AI analyzers) show live values. To limit clutter, minor tags hide when you zoom out; the key tags stay visible.

Tags, valve labels, equipment names, flow animation, cut-aways and a slow auto-orbit can be switched on or off in **View**.

---

## 5. Left panel: Operate, Loops, Faults, View

### Operate

- **Set-point sliders** for the plant-wide control system:
  - production rate (FC-111)
  - product G mol % (AC-140)
  - reactor pressure (PC-101), level (LC-101) and temperature (TC-101)
  - separator level (LC-102)
  - stripper level (LC-103) and temperature (TC-103)
  - reactor-feed A (AC-123)
  - purge B (AC-130)

  Each slider shows its live process value (PV). Changes are applied when you release the slider, logged in **Events**, and marked on the trends with a dashed line.
- **Hand-set valves:** the compressor recycle valve (XMV5) and agitator speed (XMV12).
- **Scenarios:** one-click presets — *Base case*, *Production −15 %*, *Production +8 %*, *G/H 60/40*, *G/H 40/60*, *Pressure −100 kPa*.

### Loops

One faceplate per PI controller showing:

- PV, SP and output, with an output bar and the valve or cascade target it drives
- an **AUTO/MAN** toggle; in MAN, a slider drives the valve directly
- editable **Kc** and **τI** (hours), which take effect immediately and are logged
- a running **IAE** (integral of absolute error)
- a note when the loop is unused in the current control structure, or when it is reading a soft sensor instead of the analyzer

### Faults

The 15 classic Tennessee Eastman disturbances, each with its type (step, random, slow drift or sticking):

| IDV | Disturbance | IDV | Disturbance |
|---|---|---|---|
| 1 | A/C feed ratio, B constant (step) | 9 | D feed temperature (random) |
| 2 | B composition, A/C ratio constant (step) | 10 | C feed temperature (random) |
| 3 | D feed temperature (step) | 11 | Reactor CW inlet temperature (random) |
| 4 | Reactor CW inlet temperature (step) | 12 | Condenser CW inlet temperature (random) |
| 5 | Condenser CW inlet temperature (step) | 13 | Reaction kinetics (slow drift) |
| 6 | A feed loss (step) | 14 | Reactor CW valve sticking |
| 7 | C header pressure loss (step) | 15 | Condenser CW valve sticking |
| 8 | A, B, C feed composition (random) | | |

**Clear all disturbances** switches every IDV off.

**Sensors & network.** The data flows of the plant can fail while the process stays the same:

- **Sensor faults** on any of XMEAS 1–22 or on the analyzer signals used by the control system (reactor-feed A, purge B, product G): *bias* (a fixed offset), *drift* (an offset that grows per hour), *stuck* (frozen at its last value) or *failed* (reads 0). The 3D tags, the inspector and the control system see the faulty value; the plant does not change.
- **Network latency** (0–300 s) and **packet loss** (0–60 %) between the field and the control system. Every 0.5 s a packet of measurements is sent; it arrives after the latency or is lost, and the control system holds the last packet that arrived. The age of the data and the fraction lost are shown.
- The controllers, the alarms and the twin's estimators act on the data that have arrived. The shutdown interlocks read the plant directly, as an independent protection layer.

### View

The view mode (Standard, Computer vision, Thermal vision, X-ray, Information) with its legend, the twin estimates in the scene, display toggles, the stream-colour legend and navigation hints.

---

## 6. Right panel: inspector, trends, analyzers, valves, events

### Inspector

With **nothing selected**, it shows the **Plant overview**:

- production in m³/h and t/h
- product G/H
- **operating cost in $/h and $/t**, using the Downs & Vogel cost function: purge losses + D, E, F lost in product + compressor power + steam
- reactor state
- gauges showing pressure and liquid inventories against their **trip limits**

With **a unit selected**, it shows unit-specific detail:

- **Reactor:**
  - pressure, level and temperature gauges with the set-point marked
  - all four reaction rates and the heat released
  - cooling-coil flow, inlet/outlet temperatures and duty
  - **twin estimates of catalyst activity and coil fouling**, with ±1σ and the shift that a 1 °C error in the assumed cooling-water inlet would cause
  - vapour and liquid composition bars against the base case
- **Condenser:** process and cooling-water duty, condensed flow, vapour fraction
- **Separator:** state, flows, vapour and liquid compositions
- **Compressor:** work, suction flow, recycle bypass, head
- **Stripper:** state, fraction of each component stripped overhead, flows, product composition
- **Flare/purge:** purge flow, value lost, purge analyzer
- **Product:** flow, mass rate, G : H mass ratio, product analyzer
- **Feeds:** flow, valve, base value, and which loop adjusts it
- **Cooling tower** summary (not modeled; supplies water at the model's inlet temperatures) and **control room** summary (network latency, packets lost, age of the data, faulty sensors, loop modes)

### Charts

- **Trends.** Pick a group:
  - Reactor
  - Separator & stripper
  - Product
  - Feeds
  - Gas loop & purge
  - Key valves
  - Economics (cost and reaction rates)

  Pick a window of 1, 4, 12 or 48 h. Each group is drawn as stacked strips with the set-point dashed, event markers, and current, minimum and maximum values. **Forecast 2 h** runs a copy of the plant ahead from now and draws the predicted trajectory in a shaded band, with a warning if it predicts a trip.
- **Analyzers.** Latest reactor-feed, purge and product analyses against the base case. Feed and purge are sampled every 6 min, product every 15 min, each reported one sample late, as in TE.
- **Valves.** All 12 manipulated variables (XMVs) against their base-case positions, flagged MAN when hand-set.
- **Events.** A timestamped log of set-point and tuning changes, disturbances, alarms raised and cleared, structure and design changes, and trips.

---

## 7. Top bar: clock, speed, alarms, guide, equations

- **Play/pause** (Space) and the **plant clock** (hh:mm:ss of plant time).
- **Speed:** 1×, 10×, 60×, 300× or 1200× (1 s = 20 min). Reactor-temperature dynamics take minutes, while composition and inventory responses take hours, so use 300–1200× for composition and economic studies.
- **+1 h** integrates one hour of plant time immediately.
- **Reset** restarts from the base-case steady state and clears disturbances.
- **Digital twin** opens the Guide on its *Five elements* page: data, physics, decisions, visualization and inference in this twin, and the depth of each.
- **Information flow** switches the 3D view between the Standard and the Information view (sensors, network, control system, actuators).
- **Case studies** opens a page of questions that the twin answers by running its model. Each question has a **Run** button; the runs use copies of the plant at the base case, so the live plant is not disturbed. Every answer is computed when you press Run and is shown as a sentence, a table and charts, with the criterion stated below them:
  1. **What are the most impactful disturbances?** Each of the 15 disturbances IDV(1)–IDV(15) is switched on alone for 8 h. A disturbance that shuts the plant down ranks first; the others are ranked by an impact index, the largest of three ratios (change of mean operating cost / 10 % of the reference cost; largest deviation of product G / 4 mol %; rise of reactor pressure / distance to the high alarm at 2895 kPa).
  2. **How long does it take to change the production rate?** The production set-point (FC-111) is stepped by −15, −7.5 and +8 % and the plant runs for 24 h. Reported: the time to cover 90 % of the step, and the settling times of the product flow (within ±2 % of the new set-point) and of product G (within ±0.5 mol %).
  3. **How much network latency can the control system tolerate?** A step in the reactor cooling-water temperature, IDV(4), is rejected with a latency of 0 to 300 s between the transmitters and the control system. A latency is tolerable if there is no shutdown, no high-pressure alarm, and the integral absolute error of the reactor temperature is at most twice that without latency.
  4. **Can anomalies be detected from the data?** The twin generates a data set with sensor noise: one run of 120 h of normal operation for training (2400 samples) and 35 test runs of 10 h (200 samples each), with one sample every 3 min of the 41 measurements as the control system receives them and the 12 controller outputs (51 of the 53 variables vary). The test runs are 15 process disturbances (IDV(1)–IDV(15), one per run), 6 sensor faults (bias, drift, stuck, failed), 4 network faults (latency of 60 s and 120 s, packet loss of 30 % and 70 %), 2 equipment degradations (catalyst deactivation at 1 %/h, fouling of the reactor cooling coil at 2 %/h), 4 combinations (a disturbance, then a sensor fault or a network fault) and 4 normal runs, in shuffled order. An anomaly starts 2 h into its run and stays; in a combination the second one is added at 4 h. A PCA monitoring model (Hotelling's T² and SPE, each with the 99 % quantile of the training data as its limit; alarm at the third consecutive flagged sample) is the baseline. The page reports the detection rate, the detection delay and the false-alarm rate, in total and per class, lists the anomalies that are not detected, and plots both statistics against their limits with the onset marked. With the current model the baseline keeps 25 components, detects 28 of the 31 anomalies (14 of 15 disturbances, 6 of 6 sensor faults, 2 of 4 network faults, 2 of 2 degradations, 4 of 4 combinations) with a median delay of 9 min, which is the shortest delay that the alarm rule allows, and flags 0.88 % of the samples of normal operation. Not detected: IDV(7), which does not limit the feed at the base case, the latency of 60 s and the packet loss of 30 %. A network fault changes when the data arrive, not the plant, so while the control loops hold the plant the samples look normal; this is a result, not a defect of the data.

  **Data set for anomaly detection.** Next to the baseline, question 4 offers six files:

  | File | Content |
  |---|---|
  | `tep_twin_ad_train_normal.csv` | Normal operation, for training (run `N01`) |
  | `tep_twin_ad_test_blind.csv` | The 35 test runs **without labels** (only a run identifier, `T01`–`T35`), for blind tests |
  | `tep_twin_ad_ground_truth.csv` | The answers, one row per test run: `anomaly_id` (`none` for normal runs; two identifiers joined by `+` for a combination), name, class, type, what was changed physically, magnitude and units, the onset time (and the second onset of a combination), the end time, whether the run ended in a shutdown, and the random seed of the run |
  | `tep_twin_ad_hidden_states.csv` | The hidden states behind the test data, one row per sample: the true catalyst activity and the true heat-transfer factor of the cooling coil, the network latency, packet loss and age of the data that the control system is using, and `TRUE_XMEAS1`–`TRUE_XMEAS41`, the value of every measured quantity without sensor fault and without noise. Not for blind tests |
  | `tep_twin_ad_test_LABELLED.csv` | The test runs again with the columns `anomaly_id` and `anomaly_active` (1 after the first onset), for convenience; not for blind tests |
  | `tep_twin_ad_readme.txt` | Data dictionary: every column of every file with tag, description and unit; the list of runs; the sampling interval (3 min; analyzers every 0.1 h or 0.25 h, one sample late); noise, network and control settings; the random seeds; the definition of the metrics and of the baseline, with its result |

  The file format is plain CSV with one header row; the columns of the data files are `run_id`, `time_h` (plant time since the start of the run), `XMEAS1`–`XMEAS41` and `XMV1`–`XMV12`. The data set is fixed: the random seed (2026) is stated in the files, every test run has its own seed, and running the case study again in the same browser produces the same files, so different algorithms can be tried on the same data with the same metrics. To generate the data without a browser, or to define other scenarios, see the `README.md` of the source. The data come from the reduced-order model of this twin. They are **not comparable number for number** with the classical Tennessee Eastman data sets, which were generated with the original code of Downs and Vogel, and nothing here is an established benchmark.

  **The model as a notebook.** Two buttons export a Jupyter notebook with the equations of the twin, numbered as in the Equations panel, the parameter values (copied from the running twin, with their sources) and the four questions: one in **Pyomo (Python)** and one in **JuMP (Julia)**. In the notebooks each time step is one implicit-Euler step solved with Ipopt, so the results agree with the twin closely but not digit by digit; question 4 is linear algebra (NumPy, Julia's LinearAlgebra) on the data files above. Both notebooks, as exported by the twin, were run from start to end (Pyomo 6.9 with Ipopt 3.13 in Python 3.9; JuMP with Ipopt in Julia 1.13) and compared with the Case studies page. They give the same shutdowns, the same order of the five most impactful disturbances and the same tolerable latency (60 s); shutdown, rise and settling times agree within one minute; the changes of operating cost, product G and reactor pressure of those five disturbances agree within 6 %, and the integral errors of question 3 within about 10 %; for question 4 the limits agree to five significant digits and the detections, delays and false-alarm rate are the same. Disturbances with almost no effect (impact index below 0.04) are ranked in a slightly different order. The two notebooks agree with each other to the printed digits. Running time on a laptop: about 20 min for the Pyomo notebook, which calls the Ipopt executable once per time step, and about 6 min for the JuMP notebook.
- **User Guide** (G): what the twin is and who it is for, its five elements and their depth, how it was designed and verified, links to courses with a set of problems (statements only), and references.
- **Equations** (E) opens the model panel. Every equation that the code solves is **numbered** and shown with **live values**:
  - kinetics (Arrhenius with partial-pressure power laws)
  - reactor vapour and liquid balances with interphase transfer
  - Antoine vapour pressures
  - reactor energy balance and ε-NTU cooling coil
  - pressure-driven flows
  - Rachford–Rice flash
  - Kremser stripping
  - velocity-form PI law and the loop table
  - the cost function
  - the digital-twin estimators and the recursive least squares (RLS) update, with their uncertainty

  It then lists the **numerical method, assumptions and limits of validity**; **every parameter with its source** (Downs & Vogel's problem statement, the original TE code, the base case, tuned, or assumed); the **sensors** with location, noise, sampling and dead time; the **calibration** against the 41 published base-case measurements; and the **verification checks**, which run on copies of the plant at the press of a button (section 9).
- **Alarms.** Chips for high reactor pressure, temperature out of range, abnormal levels, A-feed loss, a saturated cooling-water valve, product G off its set-point, and **PLANT TRIPPED**. Alarms have hysteresis so they do not chatter.

**Interlocks (emergency shutdown):**

- reactor pressure above 3000 kPa
- reactor liquid below 2 or above 24 m³
- reactor temperature above 175 °C
- separator liquid below 1 or above 12 m³
- stripper liquid below 1 or above 8 m³

On a trip the simulation stops. Choose **Restart plant**, or **Inspect first** to study the trends that led to it.

---

## 8. Labs workspace

Open **Labs** (or press L). **Every experiment runs on copies of the live plant**, so the main simulation keeps running and nothing you try in a lab affects it until you press an *Apply…* button. Long runs show their progress and can be read while they compute.

### 8.1 Step test & identification

**Purpose:** open-loop identification and model-based PI tuning.

1. Choose a **manipulated variable** (any XMV) and a **measured response** (any of XMEAS 1–22, the product-G analyzer, or the true product-G composition).
2. Set the step size (±15 %) and the recording time (0.5–10 h). By default the loop that controls the response is also opened, so you see the open-loop process.
3. **Run step test.** The lab records the response every 30 s and fits:
   - a **first-order-plus-dead-time model** *K e^(−θs)/(τs+1)*: gain K, time constant τ, dead time θ, and R²; or
   - an **integrator plus dead time** (slope k′, θ) when the response does not settle, as for levels and pressure.
4. It works out PI settings by **SIMC (Skogestad)** with an adjustable τc/θ, **IMC-PI**, **Ziegler–Nichols (reaction curve)** and **Cohen–Coon**. It also states the controller action implied by the sign of the gain.
5. If an existing loop pairs that input and output, **To tuning lab** sends the chosen settings to Loop tuning.

*Example:* a 5 % step in D feed gives a product-G response with K ≈ 0.66 mol %/%, τ ≈ 86 min, θ ≈ 14 min and R² ≈ 0.999.

### 8.2 Loop tuning

**Purpose:** closed-loop comparison of the current and candidate PI settings.

- Choose a loop and a test: a **set-point step** of adjustable size, or **any IDV disturbance**.
- Enter a candidate Kc and τI (or receive them from identification) and click **Compare**. Two identical plant copies run side by side.
- **Outputs:** PV with the set-point, the controller-output trajectories, and a table of **IAE**, **overshoot**, **settling time (±5 %)**, **total valve travel** and trip status.
- **Apply candidate to the live loop** writes the new tuning to the plant. It is logged and marked on the trends.

### 8.3 Control structure & RGA

**Purpose:** plant-wide control-structure design.

**Two control structures:**

| | Structure A, plant-wide (default) | Structure B, P&ID pairing |
|---|---|---|
| Reactor level | → separator-temperature set-point (cascade through the condenser) | → E feed |
| Reactor pressure | → A & C feed | → purge valve |
| Production rate | → E feed | → A & C feed |
| Purge | → purge B composition (AC-130) | used for pressure |

- **Apply selected structure** switches the live plant. Switching is bumpless and logged.
- **Compare A vs B (8 h)** runs both structures under the same upset: production +8 % or −15 %, G/H 60/40, IDV(1), IDV(8) or IDV(13). It plots reactor pressure and level, marks trips, and reports total IAE and cost. In testing, **structure B trips on high pressure within about 1.5–6 h in every scenario, while A rides through.** This is a striking lesson in why pressure should be paired with the large A & C feed rather than the small purge stream.

**Relative gain array (RGA):**

- Choose three outputs and three inputs and a horizon. The lab steps each input by +2 % on a plant copy, with the loops being paired opened, and builds the **gain matrix G**, the **RGA Λ = G ∘ (G⁻¹)ᵀ** (as a colour-coded heat map), the **suggested pairing** (relative gains closest to 1, none negative) and the **Niederlinski index**.
- With the defaults (production, product G, reactor pressure × E, D, A & C feeds), the RGA recommends production–E, G–D and pressure–A & C: the structure-A pairing.
- Gains are taken at a finite horizon because pressure and level are integrating when their loops are open. This is a good discussion point in itself.

### 8.4 Design & optimization

**Purpose:** steady-state economics and design trade-offs.

**Equipment design sliders:** stripper equilibrium stages *N*, reactor cooling-coil area ×, condenser area × and compressor capacity ×. The panel shows an **annualised capital-cost proxy** next to the live operating cost.

> The capital-cost scaling is a rough illustrative formula, not a real costing method. Use it to show the shape of capital-versus-operating trade-offs, not to quote numbers.

- **Apply to live plant** changes the design while the plant runs; **Reset design** restores the base design.

**Steady-state sweep:**

1. Choose a **decision variable**:
   - set-points: reactor pressure, temperature or level; purge B; stripper temperature; reactor-feed A
   - valves: compressor recycle valve, agitator speed
   - design: stripper stages, coil area, condenser area
2. Set the range, number of points and settling time per point.
3. Choose the **objective**: operating cost ($/h), operating + capital ($/h), or cost per tonne ($/t).

For each point the lab settles a plant copy with every loop in AUTO and averages the last hour. It reports cost, production, pressure and G %, and marks points that are **infeasible**: a trip, pressure at or above the 2895 kPa alarm, or a saturated valve. The best feasible point is highlighted and **Apply best point to the live plant** implements it.

*Example:* sweeping the reactor-pressure set-point from 2600 to 2900 kPa gives a minimum operating cost of about **$177/h near 2800 kPa**, against about $179/h at the base case, just inside the alarm limit. Pushing economics against a constraint like this is the classic TE optimization result.

### 8.5 Hybrid twin & soft sensor

**Purpose:** digital-twin calibration, soft sensing, and hybrid (physics + machine-learning) modelling.

**Plant truth, hidden from the twin:**

- **Catalyst deactivation** (%/h) and **reactor-coil fouling** (%/h) degrade the plant without telling the twin.
- **Regenerate catalyst** and **Clean coil** restore them.

**Online estimation (twin calibration):**

- **Catalyst activity α̂.** The D consumed (D feed minus D purged) is compared with the rate predicted by nominal kinetics. The kinetics use the measured temperature, pressure and level and partial pressures from the purge analyzer.
- **Coil UA ratio.** Estimated from the cooling-water ε-NTU relation using measured temperatures and valve position. It relies on an **assumed** CW inlet temperature, which you can change. Turn on **IDV(4)** to see how a wrong assumption biases the estimate.
- A health chart compares the estimates with the hidden truth. In testing both stay within about 2 % of the truth. If deactivation is left running, the reactor eventually trips on pressure, which shows why a twin's health estimate matters.

**Soft sensor for product G.** Three estimators run side by side against the 15-minute-delayed analyzer and the (normally unmeasurable) true composition:

| Model | How it works |
|---|---|
| **Mechanistic** | D/E material balance *G ≈ c₀·100·F_D/(F_D + η·F_E)* passed through first-order lags whose time constants come from **measured holdups ÷ measured flows** |
| **Data-driven** | **Recursive least squares** (linear, adjustable forgetting factor λ) *or* a **neural net** (8 tanh units, trained by Adam on a replay buffer). Inputs are 7 filtered measurements plus a bias, trained online on each analyzer sample aligned with its 15-minute dead time. |
| **Hybrid** | Mechanistic estimate plus a **learned residual** (RLS or neural net) trained on *analyzer − mechanistic* |

**Controls:**

- learner type, λ, *learn online* (switch it off to freeze the models), and *reset models*
- **Inferential control:** AC-140 can use the analyzer, or the mechanistic, data-driven or hybrid soft sensor as its measurement
- quick actions: G/H → 60/40, G/H → 48/52, toggle IDV(8), toggle IDV(4)

**Outputs:**

- a live chart of truth, analyzer samples, mechanistic, data-driven and hybrid estimates against the AC-140 set-point, with a ±1σ band on the hybrid estimate (recent residuals against the analyzer, widened by the parameter uncertainty φᵀPφ of the learner; it omits extrapolation error)
- a health chart of the catalyst estimate with its ±1σ band against the hidden truth: the band covers the scatter of the filter, not its lag during a drift, which the chart makes visible
- a root-mean-square error (RMSE) table, against the truth and against the analyzer
- the learned residual coefficients (or the neural-net training loss)

*Typical result:* after a G/H set-point step, RMSE against the truth was about **0.10 mol % for the hybrid**, 0.5 for the mechanistic model and 0.85 for the data-driven model. Freezing learning and moving the set-point out of the training range shows the data-driven model failing to extrapolate. Catalyst deactivation shows the mechanistic model drifting while the hybrid adapts.

---

## 9. How the twin was built and verified

The twin follows a six-step design (system, physical model, 3D rendering consistent with the model, data, inference, decisions) and is verified with real data where they exist and with balances, limiting cases and engineering judgment where they do not.

### The five elements and their depth

The elements are those defined in the paper (data, physics, decisions, visualization, inference); the second column gives the definition of each element in the paper.

| Element | What it is | In this twin | Depth |
|---|---|---|---|
| **Data** | Measurements and external signals that inform the twin | 22 continuous measurements with noise; 19 analyzer values sampled every 6 or 15 min with one sample of dead time; a field-to-control-system network with latency and packet loss; sensor faults. External data set: the published base case | Synthetic, with realistic sampling, delays and failures |
| **Physics** | A model that predicts how the system responds | Reduced-order dynamic model: component balances of 8 species in reactor vapour and liquid, separator and stripper; Arrhenius kinetics; Antoine vapour pressures; Rachford–Rice flash; Kremser stripping; three energy balances; ε-NTU coolers; pressure-driven flows; compressor curve | High: about 45 states, real time in a browser |
| **Decisions** | Actions taken on the system | 11 PI loops and a cascade; structures A and B; live retuning; tuning, RGA, design and optimization labs; inferential control | High |
| **Visualization** | A realistic 3D rendering of the system | 3D plant at the modeled volumes; liquid at the modeled holdups; trays equal to stages; standard, thermal and information views; estimates on the equipment; trends with a forecast band | High |
| **Inference** | Estimation of the unobserved state from observable data | Catalyst activity (D balance against nominal kinetics), coil fouling (ε-NTU), product-G soft sensors (mechanistic, data-driven, hybrid), each with ±1σ and a statement of what it omits; 2-hour forecast; step-test identification | Medium–high |

### Rendering consistent with the model

See section 4: vessel volumes, liquid surfaces and the number of trays come from the model; flows, valve stems, the agitator, the compressor and the flare follow model variables; parts that are not modeled are labelled so.

### Equations, parameters and sources

Every equation that the code solves is numbered in the model panel, in the code's symbols and units, with live values. The parameter table gives every parameter group a source label:

| Label | Meaning | Groups |
|---|---|---|
| DV | Downs & Vogel (1993): molecular weights, liquid densities, Antoine constants, feed compositions, valve ranges and base positions, analyzer sampling, shutdown limits, cost coefficients | 10 |
| TE | the original TE simulation code: reaction orders and activation energies, reactor and separator volumes, cooling-water inlet temperatures | 7 |
| BC | computed from the base case: reference state of the kinetics, ranges of XMV7–9 | 2 |
| FIT | tuned so that the twin reproduces the base case: reference rates, interphase transfer, coil and condenser conductances, flow coefficients, compressor curve | 7 |
| ASM | assumed for this twin: heats of reaction, heat capacities, latent heats, level spans, stripper stages and base volume, actuator lag, measurement noise, controller tunings, IDV magnitudes | 15 |

### Calibration against the published base case

No plant data are available, so the tuned parameters were adjusted until the closed-loop steady state of the twin (noise off) matched the Mode 1 base case of Downs & Vogel. Over the 41 measurements the median absolute deviation is **1.4 %**; 23 are within 2 % and 31 within 5 %. The larger deviations are reported in the twin rather than hidden:

| Measurement | Published | Twin | Deviation |
|---|---|---|---|
| Separator underflow (stream 10), m³/h | 25.16 | 29.05 | +15.5 % |
| Stripper steam flow, kg/h | 230.3 | 199.9 | −13.2 % |
| Condenser CW outlet temperature, °C | 77.3 | 66.4 | −14.0 % |
| Reactor feed F, mol % | 1.66 | 1.25 | −24.6 % |
| Purge F, mol % | 2.26 | 1.71 | −24.3 % |
| Product E, mol % | 0.836 | 1.26 | +50.7 % |
| Product F, mol % | 0.099 | 0.120 | +21.8 % |
| Product D, mol % | 0.018 | 0.000 | −99 % |

They come from the lumped stripper and condenser balances and the single heat capacity and latent heat (section 14), and they show where the twin is weakest.

### Verification checks

Ten checks run on copies of the plant (Equations → section 12, a few seconds). All pass:

| Check | Result |
|---|---|
| Whole-plant mass balance, 4 h after G/H 60/40, production 24.5 m³/h and IDV(8) | accumulation equals in − out to about 10⁻¹⁵ of the mass fed (the four reactions conserve mass) |
| Limiting case: closed plant (all feeds, purge and product shut, interlocks bypassed) | mass inside constant to about 10⁻¹⁵ |
| Limiting case: no catalyst | r₁ … r₄ = 0 |
| Limiting case: Kremser stripping | φ → 0 for S → 0, φ = N/(N+1) at S = 1, φ → 1 for S → ∞ |
| Limiting case: Rachford–Rice flash | β = 1 with only A, B, C; β = 0 with only G, H at 50 °C |
| Steady state of the base case, 2 h, noise off | largest change of 8 key measurements about 0.2 % |
| Time-step convergence, Δt = 0.5 s vs 0.25 s | largest relative difference about 0.0002 % |
| Known answer: r₁/r₂ for a reactor 2 K hotter with the same contents | equals the value from the activation energies and reaction orders |
| Sign: D feed valve +5 % with AC-140 in manual | product G rises (53.7 → 55.6 mol % in 4 h) |
| Sign: IDV(6) A feed loss | reactor pressure reaches the 3000 kPa shutdown limit after about 3.7 h |

Passing these checks shows that the code solves its equations consistently; it does not show that the equations describe a real plant. That rests on the calibration above and on judgment: trends have the expected direction and time scale (minutes for reactor temperature, hours for compositions and inventories), A-feed loss trips the plant on pressure, and structure B trips where structure A rides through.

### What is assumed or not verified

- Heats of reaction, heat capacities, measurement noise, controller tunings and disturbance magnitudes are assumed.
- The stripper and the condenser are lumped models; the base-case deviations are largest there.
- The model has not been compared with the trajectories of the original TE code or of the revised model of Bathelt et al. (2015).
- The uncertainty bands of the estimators state what they omit (filter lag, kinetic-model error, the assumed cooling-water inlet, extrapolation).

## 10. What is under the hood

| Layer | Implementation |
|---|---|
| **Dynamic model** | About 45 states: reactor vapour and liquid holdups for 8 components, separator vapour and liquid, stripper liquid, three energy balances, valve actuator lags. Explicit Euler with Δt = 0.5 s; one plant hour takes about 0.1–0.2 s of computing. |
| **Thermodynamics** | Antoine vapour pressures for D–H, ideal gas, Rachford–Rice isothermal flash in the separator (A, B, C non-condensable), interphase transfer in the reactor |
| **Kinetics** | Four Arrhenius power-law rates in reactor partial pressures, proportional to reactor vapour volume |
| **Equipment** | ε-NTU reactor coil (with agitator effect) and condenser; pressure-driven effluent, purge and compressor curve with a recycle bypass; Kremser stripper with a steam energy balance |
| **Measurements** | XMEAS 1–41 with noise; sampled, delayed analyzers (6 and 15 min); sensor faults (bias, drift, stuck, failed) |
| **Information network** | 0.5 s packets from the field to the control system with latency and loss; controllers, alarms and estimators act on what has arrived; interlocks read the plant directly |
| **Control** | 11 velocity-form PI loops with anti-windup, a cascade (LC-101 → TC-102), AUTO/MAN, live retuning, switchable structures A and B |
| **Disturbances and degradation** | IDV 1–15 (steps, Ornstein–Uhlenbeck random processes, kinetic drift, valve stiction); hidden catalyst deactivation and coil fouling |
| **Safety** | TE shutdown interlocks and an alarm system with hysteresis |
| **Economics** | Downs & Vogel operating-cost function |
| **Twin layer** | Health estimators and soft sensors (mechanistic / RLS / neural net / hybrid), each with ±1σ; inferential control; 2-hour forecast by simulating a copy of the plant |
| **Verification** | Mass audit across the plant boundary, ten automated checks, base-case comparison table, parameter table with sources |
| **Graphics and UI** | three.js (physically based materials, shadows, live close-up camera), vessels at the modeled volumes, thermal and information views, HTML labels, KaTeX equations; UW–Madison red/white palette and Red Hat typefaces |

The base case reproduces the published values closely (full comparison in section 9). For example: A feed 0.263 (published 0.251) kscmh, D feed 3577 (3664) kg/h, E feed 4525 (4509) kg/h, recycle 27.0 (26.9) kscmh, purge 0.332 (0.337) kscmh, compressor work 346 (341) kW, operating cost ≈ $179 (≈ $170) per hour.

---

## 11. Courses and suggested class exercises

The Guide lists the links to courses and eleven problems, one or more per course plus an integrative and a design problem. Only the statements are included.

### Process Dynamics and Control (undergraduate)

- **First-order and dead-time systems:** step test D feed → product G; compare the fitted τ and θ with the residence times shown in the inspector.
- **PI tuning:** derive SIMC, IMC, Ziegler–Nichols and Cohen–Coon settings, then compare them on a set-point step in **Loop tuning** (IAE against valve travel).
- **Integrating processes:** step test the separator level against its underflow and see the integrator fit; discuss level-controller tuning.
- **Feedback with analyzer delay:** watch AC-140 cycle with the 15-minute analyzer; compare with inferential control (hybrid soft sensor).
- **Valve stiction:** turn on IDV(14) and watch TC-101 limit-cycle in the trends and valve panel.

### Advanced and Plant-wide Process Control (senior / graduate)

- **Control-structure design:** compare structures A and B under IDV(1), IDV(8) and production changes; explain the trips through material balances (where does excess A & C go?).
- **RGA and Niederlinski index:** compute the RGA for production, G and pressure against D, E and A & C feeds; justify the pairing; discuss finite-horizon gains for integrating units.
- **Inventory and throughput control:** move the production set-point and follow how the inventory loops propagate the change (Luyben/Skogestad plant-wide procedure).
- **Cascade control:** LC-101 → TC-102 → condenser cooling water.
- **Disturbance rejection:** rank IDV 1–15 by their effect on the cost and on loop IAE.

### Process Design / Capstone Design

- **Economics of operation:** the Downs & Vogel cost breakdown; the effect of purge composition on raw-material losses.
- **Steady-state optimization:** sweep reactor pressure, purge B or stripper temperature; find the cost minimum and the active constraint.
- **Equipment trade-offs:** stripper stages against product E loss and steam; coil or condenser area against controllability (valve saturation) and capital (illustrative).
- **Recycle and purge design:** inert B build-up, purge sizing, the snowball effect.

### Reaction Engineering

- Selectivity G : H against temperature (activation energies differ by about a factor of 2); the reactor energy balance and thermal stability; catalyst deactivation and its route to a pressure trip.

### Separations / Thermodynamics

- Vapour–liquid equilibrium in the separator (Rachford–Rice, K-values against temperature); Kremser stripping-factor analysis; the dew-point behaviour that makes the reactor level integrating.

### Chemical Process Modelling and Simulation (numerical methods)

- Formulating differential balances, stiffness and time step, steady-state initialisation, model calibration against published data (open the **Equations** panel with live values).

### Process Data Analytics / Machine Learning for Chemical Engineers

- **Soft sensors:** mechanistic against data-driven against hybrid; online learning (RLS with forgetting) and neural networks; dead-time alignment of lab or analyzer data.
- **Extrapolation and data coverage:** freeze learning, move the set-point, and watch the data-driven model fail.
- **Concept drift:** catalyst deactivation, recalibration and the role of the forgetting factor.
- **Disturbance and fault scenarios** for a discussion of anomaly detection, with the data set of the Case studies page. The data are not comparable number for number with the classical Tennessee Eastman data sets.

### Digital Twins / Industry 4.0 / Process Safety

- **Information flow:** add network latency and packet loss and compare loop IAE with an ideal network; the plant and the model are unchanged, yet performance degrades (Information view).
- **Sensor faults:** bias a temperature transmitter and watch the controller hold the wrong value; freeze PI-7 and switch on IDV(6) to see which alarm fails and what still protects the plant.

- **Twin calibration:** estimating hidden health states (catalyst activity, fouling) from routine measurements; how a wrong assumption biases them (IDV(4)).
- **Predictive use:** run *Forecast 2 h* before and after an upset to anticipate a trip.
- **Process safety:** interlocks, alarm hysteresis and alarm floods (IDV(6)), and the protection layers between alarm and trip.

### A suggested 50-minute lab session

| Time | Activity |
|---|---|
| 0–10 min | Tour: navigation, inspector, base-case economics |
| 10–20 min | Step test D feed → product G; fit and get SIMC settings |
| 20–30 min | Loop tuning: compare current and SIMC settings for AC-140 |
| 30–40 min | Control structure: compare A and B under IDV(1); compute the RGA |
| 40–50 min | Hybrid twin: catalyst deactivation at 3 %/h, watch the estimate track it and compare the soft sensors |

---

## 12. Keyboard shortcuts

| Key | Action |
|---|---|
| **Space** | Play / pause |
| **E** | Toggle the equations panel |
| **L** | Toggle Labs |
| **G** | Toggle the Guide |
| **Esc** | Close the open panel, or deselect and return to the plant overview |

---

## 13. Tag and variable reference

### Equipment

| Tag | Equipment |
|---|---|
| R-101 | Reactor (cooling coil, agitator, sparger) |
| E-101 | Product condenser (shell and tube) |
| V-101 | Vapour–liquid separator |
| K-101 | Recycle compressor (with recycle bypass) |
| C-101 | Product stripper (8 sieve trays, steam reboiler) |
| P-101 / P-102 | Product pump / separator underflow pump |
| T-201 | Product tank |
| CT-101 | Cooling tower |

### Manipulated variables (XMV)

| XMV | Name | XMV | Name |
|---|---|---|---|
| 1 | D feed | 7 | Separator liquid flow |
| 2 | E feed | 8 | Stripper product flow |
| 3 | A feed | 9 | Stripper steam valve |
| 4 | A & C feed | 10 | Reactor cooling water |
| 5 | Compressor recycle valve | 11 | Condenser cooling water |
| 6 | Purge valve | 12 | Agitator speed |

### Controllers (structure A)

| Loop | Controlled → manipulated |
|---|---|
| TC-101 | Reactor temperature → XMV10 reactor CW |
| PC-101 | Reactor pressure → XMV4 A & C feed |
| LC-101 | Reactor level → TC-102 set-point (cascade) |
| TC-102 | Separator temperature → XMV11 condenser CW |
| LC-102 | Separator level → XMV7 |
| LC-103 | Stripper level → XMV8 |
| TC-103 | Stripper temperature → XMV9 steam |
| FC-111 | Production rate → XMV2 E feed |
| AC-140 | Product G → XMV1 D feed |
| AC-123 | Reactor-feed A → XMV3 A feed |
| AC-130 | Purge B → XMV6 purge |

### Measurements

- **XMEAS 1–22:** continuous flows, pressures, levels, temperatures and compressor work, shown as FI, PI, LI, TI and JI tags in 3D.
- **XMEAS 23–28:** reactor-feed analysis (A–F), 6-minute sampling.
- **XMEAS 29–36:** purge analysis (A–H), 6-minute sampling.
- **XMEAS 37–41:** product analysis (D–H), 15-minute sampling.

---

## 14. Limitations and good practice

- **Off-line twin.** It is not connected to a plant; the plant is the twin's own model.
- **Reduced-order model.** It reproduces the published base case (median deviation 1.4 %, section 9) and the qualitative TE behaviour (integrating level and pressure, recycle interaction, delayed analyzers, IDV effects) but not the original code's exact trajectories. IDV magnitudes are approximate.
- **Simplifications** that explain the largest base-case deviations: lumped stripper (Kremser with N ideal stages at the base temperature) and condenser balances; one heat capacity for gas and one for liquid; one latent heat for G and H.
- **Uncertainty bands** cover only what they state; read the notes beside them.
- **Finite-horizon RGA.** Gains depend on the chosen horizon because some units are integrating when their loops are open.
- **Capital costs** in the design lab are illustrative.
- **Performance.** Labs run synchronously in short chunks. A long sweep (many points × long settling times) takes 10–30 s; the live plant slows while it runs. Software-only graphics (no GPU) are much slower.
- **No persistence.** Reloading the page restarts the plant at the base case. Use the Events log and trends during a session.
- **Anomaly-detection data.** The data set of the Case studies page is generated by this reduced-order model with disturbance and fault magnitudes chosen for this twin. It is not comparable number for number with the classical Tennessee Eastman data sets, which were generated with the original code of Downs and Vogel, and it is not an established benchmark. Use it to try algorithms on the same files with the same metrics.
- **Not for safety decisions.** This is an educational simulator.

---

## 15. References

- Downs, J. J. & Vogel, E. F. (1993). A plant-wide industrial process control problem. *Computers & Chemical Engineering*, 17(3), 245–255.
- Lyman, P. R. & Georgakis, C. (1995). Plant-wide control of the Tennessee Eastman problem. *Computers & Chemical Engineering*, 19(3), 321–331.
- Ricker, N. L. (1996). Decentralized control of the Tennessee Eastman challenge process. *Journal of Process Control*, 6(4), 205–221.
- Larsson, T., Hestetun, K., Hovland, E. & Skogestad, S. (2001). Self-optimizing control of a large-scale plant: the Tennessee Eastman process. *Industrial & Engineering Chemistry Research*, 40(22), 4889–4901.
- Skogestad, S. (2003). Simple analytic rules for model reduction and PID controller tuning. *Journal of Process Control*, 13(4), 291–309.
- Bristol, E. H. (1966). On a new measure of interaction for multivariable process control. *IEEE Transactions on Automatic Control*, 11(1), 133–134.
- Psichogios, D. C. & Ungar, L. H. (1992). A hybrid neural network–first principles approach to process modeling. *AIChE Journal*, 38(10), 1499–1511.
- Bathelt, A., Ricker, N. L. & Jelali, M. (2015). Revision of the Tennessee Eastman process model. *IFAC-PapersOnLine*, 48(8), 309–314.

---

## 16. Authors and citation

This twin was developed by **Angan Mukherjee** (Department of Chemical and Biological Engineering, University of Wisconsin–Madison).

It is one of the case studies of the paper:

> V. M. Zavala, A. Mukherjee, and J. C. Flory. *Digital Twins for Chemical Engineering Research, Education, and Outreach.* (2026).

If you use the twin in a course, a talk or a publication, please cite the paper.

- Published twin: <https://zavalab.github.io/DigitalTwins/tennessee-eastman/>
- Code and this guide: <https://github.com/zavalab/DigitalTwinsPaper/tree/main/Tennessee%20Eastman%20Process>
- All digital twins of the group: <https://zavalab.github.io/DigitalTwins/>
