// The Guide: purpose, audience, the five elements, design and verification, courses and problems, references.
import { PARAMS, SRC, MEAS, IDV, XMV } from './sim.js';

const go = (key, text) => `<a href="#" data-go="${key}">${text}</a>`;

function about() {
  return `<h4>An off-line digital twin of the Tennessee Eastman process</h4>
<p>The Tennessee Eastman (TE) process is the plant-wide control problem published by Downs &amp; Vogel (1993): an industrial process, disguised by its authors, that makes two liquid products, G and H, from four gaseous reactants, A, C, D and E, with an inert B and a by-product F. This twin is a 3D replica of that plant driven by a dynamic physical model. Synthetic sensors send their readings over a modeled network to a control system of eleven PI loops, and estimators infer what no sensor measures: the activity of the catalyst, the fouling of the reactor coil, and the product composition between analyzer samples.</p>
<div class="gcall"><b>Off-line twin.</b> It is not connected to any plant. The “plant” is itself the model of this twin, and the estimators use deliberately simpler models of it, so the mismatch between a plant and a model is part of what the twin shows. It reproduces the published base case and the qualitative behaviour of the TE process, not the original simulation code number for number.</div>
<h4>Who it is for</h4>
<p>Senior undergraduate and graduate students in process control, plant-wide control and process design, and practitioners and researchers who use TE as a test bed. It assumes material and energy balances, phase equilibrium and PI control. The interface is that of a control room (tags, trends, alarms, faceplates) with the equations one click away; it is not written for school students or the general public.</p>
<h4>What sets this process apart</h4>
<ul>
<li><b>Size:</b> five units (reactor, condenser, separator, recycle compressor, stripper), 8 components, 4 reactions, ≈45 dynamic states, ${MEAS.length} measurements and ${XMV.length} manipulated variables.</li>
<li><b>Interaction:</b> a large gas recycle couples every unit, so a change anywhere is felt everywhere.</li>
<li><b>Integrating inventories:</b> reactor pressure, reactor level and the inert B accumulate unless a controller holds them.</li>
<li><b>Slow, late information:</b> compositions come from analyzers that sample every 6 or 15 min and report one sample late.</li>
<li><b>Disturbances and limits:</b> the ${IDV.length} standard disturbances (IDV), shutdown interlocks, and sensor and network faults.</li>
</ul>
<h4>Start here</h4>
<ol>
<li>In <b>Operate</b>, move <i>Product G</i> from 53.7 to 60 mol % and press ⏩ +1 h a few times: the D feed rises, the E feed falls, and the trends show product G climbing.</li>
<li>Switch the 3D view to ${go('view:thermal', 'Thermal')} to see the modeled temperatures, or to ${go('view:info', 'Information')} to see each loop as data travelling from a transmitter to the control room and back to a valve.</li>
<li>In <b>Faults</b>, switch on IDV(6) (A feed loss) and watch the pressure climb to the shutdown limit; or add network latency and see the same plant control worse.</li>
<li>Open ${go('eq', '∑ Equations')} for the numbered model with live values, the source of every parameter, the calibration and the verification checks.</li>
<li>Open the ${go('lab', 'Labs')} for step tests, tuning, control-structure design, the RGA, optimization and the hybrid soft sensor.</li>
</ol>`;
}

function elements() {
  return `<p>A digital twin combines five elements: data, physics, decisions, visualization and inference. Not every twin needs all five at the same depth; this one develops all five, with decisions (control) and inference deepest, as befits a control problem.</p>
<table class="eqtable eltab"><tr><th>Element</th><th>In this twin</th><th>Depth</th></tr>
<tr><td>Data</td><td>22 continuous measurements with noise; 19 analyzer values sampled every 6 or 15 min with one sample of dead time; a network with latency and packet loss between the field and the control system; sensor faults (bias, drift, stuck, failed). The published base case of Downs &amp; Vogel is the external data set used for calibration.</td><td>Synthetic, with realistic sampling and delays</td></tr>
<tr><td>Physics</td><td>Reduced-order dynamic model: component balances of 8 species in the reactor (vapour and liquid), separator and stripper; Arrhenius kinetics in partial pressures; Antoine vapour pressures; Rachford–Rice flash; Kremser stripping; three energy balances; ε-NTU coolers; pressure-driven flows and a compressor curve. ${go('eq', 'Equations (1)–(14)')}</td><td>High: ≈45 states, real time in the browser</td></tr>
<tr><td>Decisions</td><td>Eleven PI loops and a cascade, two control structures, live retuning; the Labs add model-based tuning, structure comparison, the RGA, equipment design and steady-state optimization; the user acts through set-points, valves and disturbances.</td><td>High</td></tr>
<tr><td>Visualization</td><td>3D plant with cut-away vessels at the modeled volumes; liquid surfaces at the modeled holdups; one stripper tray per modeled stage; animated flows at the modeled rates; live instrument tags; thermal and information views; twin estimates placed on the equipment; trends with a forecast band.</td><td>High</td></tr>
<tr><td>Inference</td><td>Catalyst activity from a D balance against nominal kinetics; coil fouling from the ε-NTU relation; product-G soft sensors (mechanistic, data-driven, hybrid) between analyzer samples; each with a ±1σ band that states what it omits. What-if: a 2-hour forecast on a copy of the plant, and step-test identification in the Labs.</td><td>Medium–high</td></tr></table>
<h4>Physical flows and data flows</h4>
<p>Material and energy move through the pipes; alongside them, measurements travel from the transmitters to the control room and commands return to the valves. The twin represents both. The controllers, the alarms and the estimators act only on the data that have arrived; the shutdown interlocks read the plant directly, as an independent protection layer. In the ${go('view:info', 'Information view')}, the network latency, packet loss and sensor faults set under Faults are visible on every loop, while the process itself is unchanged.</p>`;
}

function verify() {
  const cnt = {}; PARAMS.forEach((r) => (cnt[r[5]] = (cnt[r[5]] || 0) + 1));
  return `<h4>How the twin was designed</h4>
<table class="eqtable eltab"><tr><th>Step</th><th>What was done</th></tr>
<tr><td>1 · System</td><td>The TE flowsheet with its streams numbered as in Downs &amp; Vogel; purpose: teaching and research in plant-wide control; audience: advanced students and practitioners.</td></tr>
<tr><td>2 · Physical model</td><td>Chosen to reproduce the behaviour that matters for control (recycle, integrating inventories, selectivity, delayed analyzers) at a resolution that runs in real time; written as code separate from the graphics; checked by the scripts below.</td></tr>
<tr><td>3 · 3D rendering</td><td>Consistent with the model: the reactor (36.8 m³) and separator (99.1 m³) are drawn at the modeled volumes; liquid surfaces sit where the modeled holdups put them; the stripper shows one tray per ideal stage N of the model and changes when N changes; flows, valve stems, the agitator, the compressor and the flare follow model variables. Parts that are not modeled are labelled so in the scene and the inspector: the product tank and the cooling tower; the product tank and the steam supply have no temperature in the model and stay grey in the thermal view. The layout is plausible, not surveyed: no drawing of the real, disguised plant exists.</td></tr>
<tr><td>4 · Data</td><td>Sensors with locations, noise, sampling and dead times (Equations, section 10); a network with latency and loss; sensor faults; the published base case for calibration.</td></tr>
<tr><td>5 · Inference</td><td>The hidden states that explain the behaviour or that a decision depends on: catalyst activity, coil fouling, and product G between analyzer samples; uncertainty reported with what it omits.</td></tr>
<tr><td>6 · Decisions</td><td>The plant-wide PI control system with the TE operating limits; tuning, structure, design and optimization in the Labs; the soft sensor can replace the analyzer in AC-140 (inferential control).</td></tr></table>
<h4>How it was verified</h4>
<ul>
<li><b>Equations and sources are visible.</b> Every equation that the code solves is numbered in ${go('eq', '∑ Equations')} with live values, and every parameter is listed with its source: ${Object.entries(cnt).map(([k, n]) => `${n} from ${SRC[k]} (${k})`).join('; ')}.</li>
<li><b>Calibrated where data exist.</b> No plant data are available; the tuned parameters reproduce the 41 measurements of the published base case, and the comparison, including the deviations, is shown in Equations, section 11.</li>
<li><b>Checked with balances and limiting cases.</b> ${go('checks', 'Ten automated checks')} run on copies of the plant: the whole-plant mass balance closes to round-off, a closed plant keeps its mass, no catalyst gives no reaction, the flash and Kremser limits are exact, the base case is steady, halving the time step changes nothing, and known responses have the right sign.</li>
<li><b>Judged against the real system.</b> Trends have the expected direction and time scale (minutes for reactor temperature, hours for compositions and inventories); A-feed loss drives the pressure to its 3000 kPa limit within a few hours; structure B, which controls pressure with the small purge, trips where structure A rides through.</li>
</ul>
<h4>What is assumed or not verified</h4>
<ul><li>Heats of reaction, heat capacities, measurement noise, controller tunings and disturbance magnitudes are assumed for this twin.</li><li>The stripper and condenser are lumped models; this is where the base-case deviations are largest.</li><li>The model has not been compared with the trajectories of the original TE code or of the revised model of Bathelt et al. (2015).</li><li>The scene is a plausible plant, not a drawing of a real facility.</li></ul>`;
}

const COURSES = [
  ['Process dynamics and control', 'step tests and FOPDT fits; PI tuning (SIMC, IMC, Ziegler–Nichols, Cohen–Coon); integrating levels; analyzer dead time; valve stiction (IDV 14)'],
  ['Plant-wide control', 'control structures A and B; RGA and Niederlinski index; inventory and throughput control; cascade LC-101 → TC-102'],
  ['Process design and economics', 'Downs & Vogel cost function; steady-state optimization against constraints; equipment trade-offs; purge and recycle'],
  ['Reaction engineering', 'selectivity of G and H with temperature; reactor energy balance; catalyst deactivation'],
  ['Separations and thermodynamics', 'Rachford–Rice flash and K-values; Kremser stripping; why A, B and C leave as vapour'],
  ['Process modeling and numerical methods', 'differential–algebraic balances; explicit integration and step size; calibration; verification by balances and limiting cases'],
  ['Data analytics and machine learning', 'soft sensors; recursive least squares and neural networks; extrapolation; concept drift'],
  ['Process safety and digital systems', 'interlocks and alarms; sensor faults; network latency and data loss; independent protection layers'],
];
const PROBLEMS = [
  ['Process dynamics and control', 'Run a 5 % step test of the D feed on product G in the Labs. Fit a first-order-plus-dead-time model and compare its time constant with the residence times you can compute from the separator and stripper holdups and flows in the inspector. Which inventory dominates the response?'],
  ['Process dynamics and control', 'Derive SIMC settings for AC-140 from your fitted model and compare them with the current tuning in Loop tuning. Discuss the trade-off between IAE and total valve travel.'],
  ['Plant-wide control', 'Compare structures A and B under Production +8 %. Using a material balance on A and C around the reactor and the purge, explain why pressure should be paired with the A & C feed rather than with the purge.'],
  ['Reaction engineering', 'From the rate laws and activation energies in the Equations panel, predict how r₁/r₂ changes for a 2 °C rise in reactor temperature. Then explain why the product G/H split hardly moves when you raise the TC-101 set-point with AC-140 in manual.'],
  ['Separations and thermodynamics', 'Compute the K-values of G and H at the separator conditions from the Antoine constants and compare them with the live values under equation (11). Why does nearly all of A, B and C leave the separator as vapour?'],
  ['Process design and economics', 'Sweep the reactor-pressure set-point in Design & optimization. Identify the active constraint at the cost minimum and explain, with the cost breakdown, why cost falls as pressure rises.'],
  ['Process modeling and numerical methods', 'Run the verification checks. Explain why the whole-plant mass balance closes to round-off while the base-case comparison deviates by more than 10 % for some measurements. Which assumptions in section 8 could cause each large deviation?'],
  ['Data analytics and machine learning', 'Let the soft sensors learn for 8 h, freeze learning, and move the G/H set-point to 48/52. Compare the RMSE of the three models and explain which one extrapolates and why.'],
  ['Process safety and digital systems', 'Make PI-7 stick at its current value and switch on IDV(6). Which alarm no longer fires, what still protects the plant, and why must the interlocks read the plant through separate instruments?'],
  ['Integrative (control, data, design)', 'With a network latency of 120 s and 20 % packet loss, step the TC-101 set-point by +1 °C and compare IAE with an ideal network. The plant and the model are unchanged: explain where the loss of performance comes from, and propose a change to the control system or the network that recovers it.'],
  ['Design', 'A customer asks for 10 % more production at the same G/H ratio. Using the design sliders and the optimization lab, propose a combination of stripper stages, coil area and set-points that meets the demand without saturating a valve or approaching a shutdown limit, and justify it with operating and capital cost.'],
];

function courses() {
  return `<h4>Links to the curriculum</h4><table class="eqtable eltab"><tr><th>Course</th><th>Features of the twin</th></tr>${COURSES.map(([c, f]) => `<tr><td>${c}</td><td>${f}</td></tr>`).join('')}</table>
<h4>Problems</h4><p class="note">Each problem is solved with the methods of one course and checked against what the twin displays. Worked solutions are not included.</p>
<ol class="probs">${PROBLEMS.map(([c, t]) => `<li><span class="crs">${c}</span>${t}</li>`).join('')}</ol>`;
}

function refs() {
  return `<ol>
<li>Downs, J. J. &amp; Vogel, E. F. (1993). A plant-wide industrial process control problem. <i>Computers &amp; Chemical Engineering</i>, 17(3), 245–255. The problem statement, base case, constraints and cost function, and the simulation code that accompanied it.</li>
<li>Lyman, P. R. &amp; Georgakis, C. (1995). Plant-wide control of the Tennessee Eastman problem. <i>Computers &amp; Chemical Engineering</i>, 19(3), 321–331.</li>
<li>Ricker, N. L. (1996). Decentralized control of the Tennessee Eastman challenge process. <i>Journal of Process Control</i>, 6(4), 205–221.</li>
<li>Larsson, T., Hestetun, K., Hovland, E. &amp; Skogestad, S. (2001). Self-optimizing control of a large-scale plant: the Tennessee Eastman process. <i>Industrial &amp; Engineering Chemistry Research</i>, 40(22), 4889–4901.</li>
<li>Skogestad, S. (2003). Simple analytic rules for model reduction and PID controller tuning. <i>Journal of Process Control</i>, 13(4), 291–309.</li>
<li>Bristol, E. H. (1966). On a new measure of interaction for multivariable process control. <i>IEEE Transactions on Automatic Control</i>, 11(1), 133–134.</li>
<li>Psichogios, D. C. &amp; Ungar, L. H. (1992). A hybrid neural network–first principles approach to process modeling. <i>AIChE Journal</i>, 38(10), 1499–1511.</li>
<li>Bathelt, A., Ricker, N. L. &amp; Jelali, M. (2015). Revision of the Tennessee Eastman process model. <i>IFAC-PapersOnLine</i>, 48(8), 309–314.</li>
</ol>
<p class="note">Teaching tool. Data generated with this twin come from a reduced-order model and are not comparable number for number with the classical Tennessee Eastman data sets, which were generated with the original code of Downs and Vogel. Nothing here is an established benchmark.</p>`;
}

export function renderGuide(tab) {
  return ({ about, elements, verify, courses, refs }[tab] || about)();
}
