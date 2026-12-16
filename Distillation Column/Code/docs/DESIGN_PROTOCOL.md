# Design protocol for digital twins

Demonstrated on an ethanol–water distillation column. Part A is the protocol, written to carry over to other systems. Part B records how each step was done here, what was decided and why. Part C lists what went wrong and the rule each problem led to. Implementation details are in [DIGITAL_TWIN.md](DIGITAL_TWIN.md).

> **Scope.** The "plant" in this twin is a simulation, not a physical column. The numbers are from simulated runs with random measurement noise, so repeated runs differ slightly.

## Part A. The protocol

### A.1 Five layers and one information-flow model

| # | Layer | Role | Must not do |
|---|---|---|---|
| 1 | 3D rendering | Geometry that helps people see the system in a realistic setting | Compute anything the other layers depend on |
| 2 | Physical model | Represents the actual system | Share its equations or hidden states with layers 4 and 5 |
| 3 | Data and sensors | Collects sensor data and external factors (weather, markets, upstream) | Deliver perfect, instantaneous data |
| 4 | Inference | Estimates internal states and parameters from available data | Use data before it has arrived |
| 5 | Decision-making | Chooses actions toward set-points given by the operator | Assume its actions take effect at once |
| – | Information flow | Carries data from sensors to computation, and decisions back to actuators, with delays and failures | Be left implicit |

```mermaid
flowchart LR
  W[External factors] --> P
  P[2 Physical model] --> S[3 Sensors] --> N[Network] --> H[Historian] --> E[4 Inference] --> C[5 Decision-making]
  O([Operator set-points]) --> C
  C --> K[Command network] --> A[Actuators] --> P
  P -. geometry and state .-> R[1 3D rendering]
```

The information-flow model is part of the design, not a detail of the software. Computing takes time, so a slow estimator or optimizer delays actuation. If feedback arrives too late, or cycles are skipped, control degrades and may become unstable.

### A.2 Steps

| Step | Do | Record | Accept when |
|---|---|---|---|
| 1. Purpose | State the decisions the twin supports, who sets targets, who uses it | Outputs, inputs, set-points, limits, users | Every output has a target and every input has limits |
| 2. Physical model | Build the plant; check balances and literature values | Equations, parameters, validity limits | Balances close; known behaviour is reproduced |
| 3. Data inventory | List each sensor: location, period, delay, noise, failure modes. List external factors | Sensor table; measured and unmeasured disturbances | Every element that creates, moves or stores data appears in the network diagram |
| 4. Information flow | Assign time and failure to every hop: sampling, network, computation, command, actuator | Timing budget against the control period $T_s$ | Nominal end-to-end time is below $T_s$, and overruns have a defined behaviour |
| 5. Internal model | Choose the model for layers 4 and 5; list each simplification | Table of internal model against plant | Mismatch is known and its effect measured |
| 6. Inference | Write the estimation problem, solver, limits and fallback | Formulation, tuning, stopping tests | Converges nominally; errors against truth are reported |
| 7. Decision-making | Write the control problem, solver, limits and fallback | Formulation, tuning, limits with their physical reason | Targets are reachable; the fallback is exercised |
| 8. Decision logic | Draw the logic of one cycle, including every failure branch | Flowchart | Each branch is reached by a test |
| 9. Solver monitoring | Log solve time, iterations and status of every problem | Converged, not converged, or failed, with the reason | An injected failure is detected and labelled |
| 10. Uncertainty | Quantify prediction uncertainty; compare with later data | Bands, what they include, coverage | Coverage is measured, and what the bands omit is stated |
| 11. Scenarios | Script set-point changes, disturbances, sensor, information and equipment faults | Initial state, events, expected and observed result | Every run starts from the same state |
| 12. Interface | Show what people need to judge the twin | Views per layer, key variables with set-points | Readable without rescaling; checked in more than one browser engine |
| 13. Verification | Test each layer alone, then closed loop, then the delivered copy | Scripts, results, known limits | Claims match measured results |
| 14. Release | Version, document, share with the right access | Repository, what is excluded | A fresh clone installs, tests and runs |

### A.3 Timing budget

For cycle $k$ starting at $t_k = kT_s$, the move acts at

$$t_{act} = t_k + \tau_{MHE} + \tau_{MPC} + \tau_{cmd}$$

and the actuator then responds with its own lag. Layer 4 may use only data with arrival time $t_a \le t_k$, placed at its sampling time $t_s$. Data age (sensor period, analyser delay, network) adds to this and is tracked separately.

If $\tau_{MHE}+\tau_{MPC}+\tau_{cmd} > T_s$, the previous cycle may still be running when the next is due. Define what happens: here, the new cycle is skipped and the inputs are held.

### A.4 Failure table

Every element needs a failure mode, a detection method and a response.

| Element | Failure | Detected by | Response in this twin |
|---|---|---|---|
| Sensor | dropout, frozen, bias, drift, noise | data age; fit $\chi^2/n$ (partial) | Missing data leave the objective; other faults are weighed against the remaining sensors |
| Network | latency, jitter, loss | arrival times, lost counts | Estimator uses what has arrived |
| Estimator | failed, or iteration limit reached | status and reason per solve | Failed: propagate the last estimate open loop. Limit reached: use and flag |
| Controller | failed, or not converged | status and reason per solve | Hold the inputs, or shift to the next planned move |
| Computer | slower than the period | overrun count | Skip the cycle |
| Command | lost | delivery status | Valves keep their inputs |
| Equipment | e.g. cooling-water loss | alarms | Run as a scenario. The internal model has no condenser, so layers 4 and 5 do not recognise it |

## Part B. Application to the column

### B.1 Purpose

- **Controlled outputs:** distillate and bottoms strength (% ABV). Baseline set-points 88.5 and 0.05.
- **Manipulated inputs:** reflux ratio $R$ and reboiler duty $Q$.
- **Operator:** gives the set-points. In the shared app these change only through scenarios.
- **Regulatory loop:** reboiler level is held by bottoms flow with a PI controller, outside the MPC.

### B.2 Layers as built

| Layer | Choice | Reason |
|---|---|---|
| 1 | Column and its equipment only, with a marker at each sensor. Standard, computer-vision and thermal views | The room and structure distracted from the research question |
| 2 | Dynamic tray-by-tray MESH model, NRTL, tray hydraulics | Detailed enough to create real mismatch with the internal model |
| 3 | 11 sensors, weather, energy price, upstream feed | Fast temperatures and flows, with slow analysers (4 and 7 min delay) |
| 4 | Moving horizon estimation of 14 compositions and 3 parameters | Combines fast and late data, and handles missing data |
| 5 | Model predictive control with operator set-points | Two interacting outputs, limits on inputs, known delays |

**Internal model (layers 4 and 5):** constant molar overflow, constant holdups, one tray efficiency $E$, boil-up $V=\eta Q/\lambda$, and equilibrium tabulated at the top pressure. Holdups, the pressure profile and feed flow are taken from the plant as known design data. A real application would have to measure or estimate them.

### B.3 Estimation problem

$$\min_{x_s,\theta}\ \frac{\|x_s-\bar x_s\|^2}{\sigma_x^2}+\sum_p\frac{(\theta_p-\bar\theta_p)^2}{\sigma_p^2}+\sum_{j=0}^{H}\sum_{m\in\mathcal A_j}\frac{(y_{m,j}-h_m(x_j,u_j,\theta))^2}{\sigma_m^2}$$

subject to the internal model and bounds, with $\theta=(\eta,E,z_F)$, $H=10$ samples of 120 s, and $\mathcal A_j$ the measurements of sample $j$ that have arrived. Solved by single shooting with Gauss–Newton and Levenberg–Marquardt damping, finite-difference Jacobian, limit 15 iterations.

### B.4 Control problem

$$\min_{u_0,\dots,u_4}\ \sum_i\frac{w_i}{P}\sum_{t=1}^{P}(c_i(t)-c_i^{sp})^2+\sum_k\|u_k-u_{k-1}\|_r^2$$

with $c=(\text{distillate ABV},\log_{10}\text{bottoms ABV})$, $u=(R,Q)$, $P=40$ samples of 120 s, five moves held 1, 1, 2, 4 and 8 samples, box and rate limits, and an analyser bias $d$ added to the prediction. An optional energy-cost term is off by default. The model is re-linearised every cycle from the estimate predicted to the actuation time. The QP is solved by accelerated projected gradient, limit 3000 iterations. Only the first move is sent.

The lower limit $Q \ge 8.5$ kW has a physical reason: in the plant model the trays weep below it (`twin-tests/weep.mjs`).

### B.5 Nominal information flow

| Hop | Value |
|---|---|
| Control period $T_s$ | 120 s |
| Sensor network | 2 s plus up to 1 s jitter |
| $\tau_{MHE}$, $\tau_{MPC}$ | 15 s, 25 s (± 20 %) |
| Command | 2 s |
| Cycle start to valve move | about 40 s |
| Steam-valve lag | 30 s |

The $\tau$ values are simulated compute times in plant time. Actual solves took a few milliseconds, up to about 17 ms, on the development computer. Keeping the two separate lets the twin ask what a slower computer would do.

### B.6 Uncertainty

The MHE posterior is approximated as Gaussian from its final Jacobian. Forty draws of states and parameters, plus a draw of the analyser bias, are simulated under the MPC plan to give 50 % and 90 % bands. In three 4 h tests, 78–94 % of later distillate samples and 88–100 % of bottoms samples fell inside the 90 % band.

The bands omit future disturbances and structural model error. The MPC itself is deterministic: it does not use the bands. The forecast display follows Figs. 10–11 of Kumar et al., [arXiv:2002.10065](https://arxiv.org/abs/2002.10065).

### B.7 Scenarios and results

Each run resets the plant, settles it for 8 h under MPC, then plays its events.

| # | Tests | Event | Observed |
|---|---|---|---|
| 1 | Set-point | distillate 88.5 → 89.5 % | 89.3–89.4 % after 150 min; bottoms about 0.07 % |
| 2 | Sensor | analyser +2 % for 60 min | product falls about 0.4 %, then recovers |
| 3 | Disturbance | feed 10 → 7 mol %, unmeasured | estimated at about 6.5 mol %; product dips to about 87.9 %, then recovers |
| 4 | Information flow | 60 + 90 s compute, 20 % loss, 80 MPC iterations | 36 of 75 cycles skipped; 29–32 of 39 MPC solves not converged; target not reached |
| 5 | Equipment | 15 min without cooling water | vapour vents; about an hour to return; about 20 MHE solves not converged |

In scenario 1 the target is approached slowly and not fully reached within the run. Scenario 4 degraded control but the loop did not go unstable.

### B.8 Interface decisions

| Decision | Reason |
|---|---|
| Scenarios in place of sliders | Repeatable experiments; visitors explore rather than tune |
| Outputs and inputs in separate columns, with set-points | Shows cause and effect in the loop |
| Fixed y axes, with off-scale values flagged | Rescaling axes distract and hide change |
| Forecast, plan and implemented move together | Shows what the controller expected and what was done |
| Progress bars for estimator, controller and command | Shows when each step starts and ends |
| Decision logic as a box flowchart with equations | Makes failure branches visible |
| Formulation, solution method and statistics shown with each solver | Lets a reader diagnose problems |
| Condensed diagrams on the main page, full ones on demand | Overview first, detail when needed |

## Part C. Problems met and the rules they led to

| Problem | Cause | Rule |
|---|---|---|
| 37 of 118 MPC solves "not converged" | Absolute stopping tolerance too strict for the problem scale | Scale tolerances, and monitor status from the start |
| Closed loop oscillated by about ± 1 % ABV | Move penalties and rate limits too loose | Tune for smooth inputs before adding faults |
| MPC drove duty to 7.2 kW and trays wept | The limit was in the plant but not in the controller | Carry every physical limit into layer 5 |
| About 3 % of MHE solves hit the 6-iteration limit | Limit set by guess | Set limits from logged iterations (now 15) |
| Set-point 87 % could not be reached | It conflicted with the minimum duty | Check that targets are reachable at steady state |
| A scenario ended at 5 % ABV in the bottoms | Settings were reset but the plant was not, so it inherited an earlier upset | Reset the state, not only the settings |
| Scenario 4 at 40 MPC iterations froze the controller | Fault too severe to be informative | Size faults so the effect can be interpreted |
| Estimator accuracy first stated as "about 3 %" | True only for $E$; $z_F$ reads 4–7 % low and $\eta$ 5–8 % low | Report error per quantity, against truth |
| Scenario outcomes described before being measured | Text written from expectation | Write results only from recorded runs |
| Equations misplaced in diagrams | Checked in one browser engine only | Test the delivered copy in every engine users have |
| "Sense to valve" was unclear | The label did not say what interval it measured | Name each interval by its start and end events |
| MHE covariance called the reboiler temperature the most certain (0.003 K) when it was 0.23 K off | Covariance ignores model error | Show uncertainty with measured mismatch, and check coverage stage by stage |
| Uncertainty bands exclude the true $\eta$ | Posterior spread ignores structural mismatch | State what a band leaves out |

## Part D. Checklist for a new twin

- [ ] Outputs, inputs, set-points, limits and users are written down
- [ ] Plant model passes balance and literature checks
- [ ] Every sensor and external factor has a period, delay, noise and failure mode
- [ ] The network diagram shows every element that creates, moves or stores data
- [ ] The timing budget is compared with $T_s$, and overruns have a defined response
- [ ] The internal model is listed against the plant, simplification by simplification
- [ ] Estimator and controller formulations, solvers, limits and fallbacks are documented
- [ ] Set-points are reachable within the limits
- [ ] Every branch of the decision logic has been triggered by a test
- [ ] Solve time, iterations, status and reason are logged
- [ ] Forecast coverage is measured, and omissions are stated
- [ ] Scenarios start from one defined state and have recorded results
- [ ] A fresh copy installs, passes its tests and runs

## Part E. Open questions

1. Use the uncertainty bands inside the controller (stochastic MPC).
2. Add process noise and an updated arrival-cost covariance to the MHE.
3. Detect and isolate sensor faults automatically.
4. Include the condenser in the internal model, or detect when the model no longer applies.
5. Find the combinations of delay and period at which the loop becomes unstable. The scenarios show degradation, not a stability limit.
6. Replace the simulated plant with a physical column.
