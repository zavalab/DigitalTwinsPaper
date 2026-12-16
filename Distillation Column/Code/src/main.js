import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { makeXray } from './scene/thermal.js';
import { Thermal, TMIN, TMAX, paletteCSS, UMIN, UMAX, uncCSS, uncColor } from './scene/thermal.js';
import { makeVisionPass } from './scene/vision.js';
import { tickProgress } from './ui/progress.js';
import { texDOM, liftMath, mt } from './ui/tex.js';
import { SensorMarkers } from './scene/sensors.js';
import { miniPFD, miniNet, keyVars } from './ui/monitor.js';
import { Column } from './model/column.js';
import { DEFAULT_CONFIG, cloneConfig } from './model/config.js';
import { mw, rhoL, abv } from './model/thermo.js';
const ABV = (x) => `${abv(x).toFixed(1)} % ABV`;
import { Plant, compositionColor } from './scene/plant.js';
import { HAZARDS, CATS } from './ui/safety.js';
import { Twin } from './twin/twin.js';
import { initTwinPanel } from './ui/twinpanel.js';
import { initScenarios } from './ui/scenarios.js';
import { CASES, datasetFiles, ensureBaseline } from './casestudies.js';
import { listHTML, showResult, redraw, FD_FILES } from './ui/casepage.js';
import { notebookFile } from './notebooks.js';
import { drawTemperatureProfile, drawCompositionProfile, drawMcCabeThiele, drawTrends, drawParity, drawRunProfile } from './ui/charts.js';


// ------------------------------------------------------------------ model
// VITE_CAL=1: the calibrated build starts on the lab column (15-stage, 8 in) at the measured conditions of Run 2
const CAL = import.meta.env.VITE_CAL === '1';
const LIGHT_UI = document.documentElement.classList.contains('light'); // white theme (class on <html>)
// lab data and fitted parameters are loaded only by the calibrated build (kept out of the public bundle)
const { LAB_RUNS = [], LAB_META = {}, CALIBRATION = {}, runConfig = null } = CAL ? await import('./model/calibration.js') : {};
let labRun = CAL ? 1 : -1;            // index into LAB_RUNS of the conditions currently loaded
const cfg = CAL ? runConfig(LAB_RUNS[labRun]) : cloneConfig(DEFAULT_CONFIG);
const col = new Column(cfg);
// starts at plant time 0 (Run 2 conditions); use +6 h to reach steady state
window.col = col; // handy for debugging / scripting from the console

// ------------------------------------------------------------------ renderer & scene
// the 3D view is drawn only inside #stage (no panels overlap it)
const vp = () => {
  const r = document.getElementById('stage').getBoundingClientRect();
  return { x: r.left, y: window.innerHeight - r.bottom, w: Math.max(50, r.width), h: Math.max(50, r.height), left: r.left, top: r.top };
};
const host = document.getElementById('viewport');
// phones and tablets: lighter rendering (no bloom or shadows, capped resolution) and a stacked layout
const PHONE = window.matchMedia('(max-width: 760px)').matches;
const TOUCH = window.matchMedia('(pointer: coarse)').matches;
const LITE = PHONE || TOUCH;
const renderer = new THREE.WebGLRenderer({ antialias: !PHONE, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, LITE ? 1.5 : 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;
renderer.shadowMap.enabled = !LITE;
renderer.shadowMap.type = THREE.PCFShadowMap;
host.appendChild(renderer.domElement);

const labelRenderer = new CSS2DRenderer();
labelRenderer.setSize(vp().w, vp().h);
Object.assign(labelRenderer.domElement.style, { position: 'absolute', top: vp().top + 'px', left: vp().left + 'px', pointerEvents: 'none', overflow: 'hidden' });
host.appendChild(labelRenderer.domElement);

const scene = new THREE.Scene();
const BG = new THREE.Color(0xffffff);
scene.background = BG;
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

const camera = new THREE.PerspectiveCamera(40, vp().w / vp().h, 0.01, 100);
camera.position.set(4.6, 3.2, 6.4);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0.15, 2.25, -0.2);
controls.enableDamping = true;
controls.minDistance = 0.12;
controls.maxDistance = 16;
controls.maxPolarAngle = Math.PI * 0.495;

scene.add(new THREE.HemisphereLight(0xffffff, 0xb8bec4, 0.9));
const sun = new THREE.DirectionalLight(0xffffff, 1.3);
sun.position.set(2.5, 7, 5);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -3.5, right: 3.5, top: 6, bottom: -2, near: 0.5, far: 18 });
sun.shadow.bias = -0.0005;
scene.add(sun);
const rim = new THREE.DirectionalLight(0xdcecff, 0.5); rim.position.set(1, 4, -6); scene.add(rim); // daylight from the windows

// Branding: no university badge in the top bar (the © footer carries the department credit)
document.getElementById('badge')?.remove();

// only the column: a plain floor with a light grid, no room or structure
const floor = new THREE.Mesh(new THREE.CircleGeometry(6, 64), new THREE.ShadowMaterial({ opacity: 0.16 }));
floor.rotation.x = -Math.PI / 2; floor.position.y = -0.004; floor.receiveShadow = true; scene.add(floor);
const grid = new THREE.GridHelper(8, 32, 0xcdd5dc, 0xe4e9ed); scene.add(grid);

const plant = new Plant(scene);
plant.build(col);   // hazard markers are added once the safety layer is set up (below)

// post-processing: bloom makes heaters, flows and alarms glow
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(vp().w, vp().h), 0.18, 0.2, 2.2);
composer.addPass(bloom);
composer.addPass(new OutputPass());
const vision = makeVisionPass(), thermal = new Thermal();
const xray = makeXray(); let xrayOn = false;
let uncOn = false, uncKey = 'total';   // uncertainty view; 'total' includes measured-inferred mismatch, 'sd' is the MHE alone
composer.addPass(vision);
composer.setSize(vp().w, vp().h);

// inset camera for the close-up "inspector" view
const insetCam = new THREE.PerspectiveCamera(42, 1, 0.004, 20);

// ------------------------------------------------------------------ UI bindings
const $ = (id) => document.getElementById(id);
const op = () => col.cfg.operation;
const sliders = {
  feedFlowLph: { get: () => op().feedFlowLph, set: (v) => (op().feedFlowLph = v), fmt: (v) => v.toFixed(1) },
  feedX: { get: () => op().feedX, set: (v) => (op().feedX = v), fmt: (v) => `${abv(v).toFixed(1)} % ABV` },
  feedT: { get: () => op().feedT - 273.15, set: (v) => (op().feedT = v + 273.15), fmt: (v) => v.toFixed(1) },
  reboilerDuty: { get: () => op().reboilerDuty, set: (v) => (op().reboilerDuty = v), fmt: (v) => (v / 1000).toFixed(2) },
  refluxRatio: { get: () => op().refluxRatio, set: (v) => (op().refluxRatio = v), fmt: (v) => v.toFixed(1) },
  coolingWaterLpm: { get: () => op().coolingWaterLpm, set: (v) => (op().coolingWaterLpm = v), fmt: (v) => v.toFixed(2) },
  topPressure: { get: () => op().topPressure / 1000, set: (v) => (op().topPressure = v * 1000), fmt: (v) => v.toFixed(1) },
  refluxSubcool: { get: () => op().refluxSubcool, set: (v) => (op().refluxSubcool = v), fmt: (v) => v.toFixed(1) },
  murphreeFixed: { get: () => op().murphreeFixed, set: (v) => (op().murphreeFixed = v), fmt: (v) => v.toFixed(2) },
};
function syncControls() {
  for (const [id, s] of Object.entries(sliders)) { $(id).value = s.get(); $('o_' + id).textContent = s.fmt(s.get()); }
  $('insulated').checked = op().insulated;
  $('efficiencyMode').value = op().efficiencyMode;
  $('murphreeRow').style.display = op().efficiencyMode === 'fixed' ? '' : 'none';
  const N = col.N;
  $('feedTray').innerHTML = Array.from({ length: N }, (_, k) => `<option value="${k + 1}">${k + 1}${k === 0 ? ' (top)' : k === N - 1 ? ' (bottom)' : ''}</option>`).join('');
  $('feedTray').value = op().feedTray;
  $('f_tray').innerHTML = '<option value="0">none</option>' + Array.from({ length: N }, (_, k) => `<option value="${k + 1}">tray ${k + 1}</option>`).join('');
  const G = col.cfg.geometry;
  $('g_nTrays').value = G.nTrays; $('g_diameter').value = G.diameter * 1000; $('g_traySpacing').value = G.traySpacing * 1000;
  $('g_weirHeight').value = G.weirHeight * 1000; $('g_holeDiameter').value = G.holeDiameter * 1000; $('g_holeAreaFrac').value = G.holeAreaFrac * 100;
}
// every operator action is time-stamped in plant time and drawn on the trend chart
const NAMES = { feedFlowLph: ['Feed', 'L/h'], feedX: ['Feed', ''], feedT: ['Feed T', '°C'], reboilerDuty: ['Duty', 'kW'], refluxRatio: ['Reflux R', ''],
  coolingWaterLpm: ['CW', 'L/min'], topPressure: ['P top', 'kPa'], refluxSubcool: ['Subcool', 'K'], murphreeFixed: ['E_MV', ''] };
function logEvent(label) { col.events.push({ t: col.t, label }); renderEventLog(); }
function renderEventLog() {
  const fmt = (t) => fmtTime(t).slice(0, 5);
  $('eventLog').innerHTML = col.events.length
    ? col.events.slice().reverse().slice(0, 40).map((e) => `<li><b>${fmtTime(e.t)}</b><span>${e.label}</span></li>`).join('')
    : '<li><span>No events yet. Run a scenario.</span></li>';
  void fmt;
}
for (const [id, s] of Object.entries(sliders)) {
  $(id).addEventListener('input', (e) => { s.set(parseFloat(e.target.value)); $('o_' + id).textContent = s.fmt(s.get()); });
  $(id).addEventListener('change', () => { const [n, u] = NAMES[id]; logEvent(`${n} → ${s.fmt(s.get())} ${u}`); });
}
$('feedTray').addEventListener('change', (e) => { op().feedTray = +e.target.value; logEvent(`Feed tray → ${e.target.value}`); });
$('insulated').addEventListener('change', (e) => { op().insulated = e.target.checked; logEvent(e.target.checked ? 'Insulation on' : 'Insulation removed'); });
$('efficiencyMode').addEventListener('change', (e) => { op().efficiencyMode = e.target.value; syncControls(); logEvent(`Efficiency: ${e.target.value}`); });
$('f_cw').addEventListener('change', (e) => { col.faults.coolingWaterFail = e.target.checked; logEvent(e.target.checked ? 'Fault: CW failure' : 'CW restored'); });
$('f_heater').addEventListener('change', (e) => { col.faults.heaterTrip = e.target.checked; logEvent(e.target.checked ? 'Fault: Heater trip' : 'Heater reset'); });
$('f_foam').addEventListener('change', (e) => { col.faults.foaming = e.target.checked; logEvent(e.target.checked ? 'Fault: Foaming' : 'Foaming cleared'); });
$('f_tray').addEventListener('change', (e) => { col.effMult.fill(1); const k = +e.target.value; if (k) col.effMult[k] = 0.15; logEvent(k ? `Fault: tray ${k} damaged` : 'Tray repaired'); });

// generic tab groups (left console, bottom charts)
let bottomTab = 'trends';
document.querySelectorAll('.ptabs').forEach((nav) => nav.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  nav.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
  document.querySelectorAll(`.tabpage[data-group="${nav.dataset.group}"]`).forEach((pg) => (pg.hidden = pg.dataset.page !== b.dataset.tab));
  if (nav.dataset.group === 'charts') { bottomTab = b.dataset.tab; drawCharts(); }
}));

$('colorMode').addEventListener('change', (e) => (plant.colorMode = e.target.value));
$('cutaway').addEventListener('change', (e) => (plant.cutaway = e.target.checked));
$('labels').addEventListener('change', (e) => plant.setLabels(e.target.checked));
$('flows').addEventListener('change', (e) => (plant.flowView = e.target.checked));

// colour legends generated from the same composition colour map the 3D view uses
{
  const stops = Array.from({ length: 11 }, (_, k) => `#${compositionColor(0.85 * k / 10).getHexString()} ${k * 10}%`).join(', ');
  document.querySelectorAll('.fl-bar, .legend .grad').forEach((el) => (el.style.background = `linear-gradient(90deg, ${stops})`));
}

$('btnApplyGeo').addEventListener('click', () => {
  const patch = {
    nTrays: Math.round(+$('g_nTrays').value), diameter: +$('g_diameter').value / 1000, traySpacing: +$('g_traySpacing').value / 1000,
    weirHeight: +$('g_weirHeight').value / 1000, holeDiameter: +$('g_holeDiameter').value / 1000, holeAreaFrac: +$('g_holeAreaFrac').value / 100,
  };
  op().feedTray = Math.min(op().feedTray, patch.nTrays);
  col.setGeometry(patch);
  plant.build(col); rebuildHazards();
  select(null); resetAccumulators(); syncControls(); renderEventLog(); buildControlPanel();
});

// the run waits for the visitor: it starts paused with a red, pulsing Play button
let playing = false;
function applyPlayState() {
  $('btnPlay').textContent = playing ? '❚❚' : '▶';
  document.body.classList.toggle('paused', !playing);
  $('runState').textContent = playing ? '● running' : '❚❚ paused'; $('runState').classList.toggle('paused', !playing);
}
$('btnPlay').classList.add('start');
$('btnPlay').title = 'Start the simulation (space)';
applyPlayState();
$('btnPlay').addEventListener('click', () => {
  playing = !playing; applyPlayState();
  $('btnPlay').classList.toggle('start', !playing);   // red highlight whenever the run is paused
});
$('btnReset').addEventListener('click', () => { col.reset(); resetAccumulators(); renderEventLog(); buildControlPanel(); });
function fastForward(hours = 6, done) {
  $('busy').hidden = false;
  logEvent(`Fast-forward ${hours} h`);
  const total = hours * 3600; let remaining = total;
  const chunk = () => {
    const s = Math.min(900, remaining);
    col.advance(s, 0.1); remaining -= s;
    $('busy').textContent = `Integrating to steady state… ${((total - remaining) / 3600).toFixed(1)} / ${hours.toFixed(1)} h`;
    if (remaining > 0) setTimeout(chunk, 0); else { $('busy').hidden = true; resetAccumulators(); done?.(); }
  };
  setTimeout(chunk, 30);
}
$('btnSS').addEventListener('click', () => fastForward(6));
$('trendKey').addEventListener('change', () => drawCharts());
$('trendWin').addEventListener('change', () => drawCharts());
syncControls();

// ------------------------------------------------------------------ product accumulators (receivers / feed tank)
const acc = {};
function resetAccumulators() { Object.assign(acc, { distCollected: 0.4, botCollected: 0.4, feedRemaining: 25, distX: col.x[0], botX: col.x[col.N + 1] }); }
resetAccumulators();
function accumulate(simDt) {
  const N = col.N;
  const lph = (m, x) => m * mw(x) / rhoL(x, 298.15) * 1000; // L/s
  const dD = lph(col.D, col.x[0]) * simDt, dB = lph(col.B, col.x[N + 1]) * simDt;
  acc.distX = (acc.distX * acc.distCollected + col.x[0] * dD) / (acc.distCollected + dD || 1);
  acc.botX = (acc.botX * acc.botCollected + col.x[N + 1] * dB) / (acc.botCollected + dB || 1);
  acc.distCollected += dD; acc.botCollected += dB;
  acc.feedRemaining -= op().feedFlowLph / 3600 * simDt;
  if (acc.distCollected > 25) acc.distCollected = 0.4;   // operator swaps the receiver
  if (acc.botCollected > 25) acc.botCollected = 0.4;
  if (acc.feedRemaining < 1) acc.feedRemaining = 25;      // feed tank refilled
}

// ------------------------------------------------------------------ picking & selection
const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
let selected = null, downPos = null, fly = null;
function pickAt(ev) {
  const v = vp();
  mouse.set(((ev.clientX - v.left) / v.w) * 2 - 1, -((ev.clientY - v.top) / v.h) * 2 + 1);
  ray.setFromCamera(mouse, camera);
  const hit = ray.intersectObjects(plant.pickables, false)[0];
  return hit ? hit.object.userData : null;
}
renderer.domElement.addEventListener('pointerdown', (e) => (downPos = [e.clientX, e.clientY]));
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!downPos || Math.hypot(e.clientX - downPos[0], e.clientY - downPos[1]) > 4) return;
  const p = pickAt(e);
  if (p && p.pick === 'control') { openControl(); return; }
  select(p);
});
renderer.domElement.addEventListener('dblclick', (e) => {
  const p = pickAt(e); if (!p) return;
  if (p.pick === 'control') { openControl(); return; }
  select(p);
  flyTo(p);
});
renderer.domElement.addEventListener('pointermove', (e) => { renderer.domElement.style.cursor = pickAt(e) ? 'pointer' : 'default'; });
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (bigOpen) openBigTrends(false); else select(null); } if (e.key === ' ') $('btnPlay').click(); });

function flyTo(p, dist) {
  const target = plant.focusPoint(p);
  dist = dist ?? (p.pick === 'tray' ? 0.25 + 3 * col.cfg.geometry.diameter : 1.4);
  const dir = camera.position.clone().sub(controls.target).normalize();
  fly = { t: 0, fromPos: camera.position.clone(), fromTgt: controls.target.clone(), toTgt: target, toPos: target.clone().add(dir.multiplyScalar(dist)) };
}
// camera presets focused on the column
// distance that fits the whole unit (reboiler on the floor -> condenser vent) in the stage, for its aspect ratio
function columnFit() {
  const top = plant.cond.cy1 + 0.75, bottom = -0.2, height = top - bottom, width = 2.95;
  const vf = THREE.MathUtils.degToRad(camera.fov) / 2, aspect = vp().w / vp().h;
  const dH = (height / 2) / Math.tan(vf), dW = (width / 2) / (Math.tan(vf) * aspect);
  const dist = Math.max(dH, dW) * 1.06;
  return [new THREE.Vector3(0.2, (top + bottom) / 2, -0.3), new THREE.Vector3(0.38, 0.2, 0.9), dist];
}
function setView(name) {
  const y1 = plant.y1;
  const views = {
    column: columnFit(),
    top: [new THREE.Vector3(0.2, y1 + 0.2, 0), new THREE.Vector3(0.5, 0.25, 0.83), 2.0],
    feed: [new THREE.Vector3(0, plant.trayY(op().feedTray) + 0.05, 0), new THREE.Vector3(0.35, 0.2, 0.92), 1.1],
    bottom: [new THREE.Vector3(0.05, 0.55, 0.05), new THREE.Vector3(0.5, 0.3, 0.81), 2.0],
  };
  const [tgt, dir, dist] = views[name];
  fly = { t: 0, fromPos: camera.position.clone(), fromTgt: controls.target.clone(), toTgt: tgt, toPos: tgt.clone().add(dir.clone().normalize().multiplyScalar(dist)) };
  document.querySelectorAll('.sb-views button').forEach((b) => b.classList.toggle('on', b.dataset.view === name));
}
document.querySelector('.sb-views').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && b.dataset.view) setView(b.dataset.view); });
{ // start on the whole-column view
  const [tgt, dir, dist] = columnFit();
  controls.target.copy(tgt); camera.position.copy(tgt).add(dir.clone().normalize().multiplyScalar(dist));
}
controls.addEventListener('start', () => document.querySelectorAll('.sb-views button').forEach((b) => b.classList.remove('on')));

// ------------------------------------------------------------------ control loops panel
const LOOPS = [
  { id: 'level', tag: 'LIC-101', what: 'Reboiler level → bottoms valve' },
  { id: 'tray', tag: 'TIC', what: 'Tray temperature → reboiler duty' },
  { id: 'top', tag: 'TIC', what: 'Tray temperature → reflux ratio' },
];
const ctlCfg = () => col.ctlCfg();
const trayOpts = (sel) => Array.from({ length: col.N }, (_, k) => `<option value="${k + 1}" ${k + 1 === sel ? 'selected' : ''}>tray ${k + 1}</option>`).join('');
function buildControlPanel() {
  const c = ctlCfg();
  $('ctlPanel').innerHTML = LOOPS.map((L) => {
    const lc = c[L.id], isT = L.id !== 'level';
    const tag = isT ? `TIC-${100 + lc.tray}` : L.tag;
    const tune = L.id === 'level'
      ? `<label><span>SP [%]</span><input type="number" data-k="sp" step="1" min="10" max="95" value="${(op().reboilerLevelSP * 100).toFixed(0)}"></label>
         <label><span>K<sub>c</sub> [mol/s]</span><input type="number" data-k="Kc" step="0.05" min="0.01" value="${lc.Kc}"></label>
         <label><span>τ<sub>I</sub> [s]</span><input type="number" data-k="tauI" step="10" min="10" value="${lc.tauI}"></label>`
      : `<label><span>Measure</span><select data-k="tray">${trayOpts(lc.tray)}</select></label>
         <label><span>K<sub>c</sub> [${L.id === 'tray' ? 'W/K' : '1/K'}]</span><input type="number" data-k="Kc" step="${L.id === 'tray' ? 50 : 0.5}" min="0" value="${lc.Kc}"></label>
         <label><span>τ<sub>I</sub> [s]</span><input type="number" data-k="tauI" step="50" min="10" value="${lc.tauI}"></label>`;
    return `<div class="loop ${lc.mode}" data-loop="${L.id}">
      <div class="loop-h"><b>${tag}<small>${L.what}</small></b>
        <span class="mode"><button data-mode="manual" class="${lc.mode === 'manual' ? 'on' : ''}">Manual</button><button data-mode="auto" class="${lc.mode === 'auto' ? 'on' : ''}">Auto</button></span></div>
      <div class="loop-v"><div><span>PV</span><output data-o="pv">–</output></div><div><span>SP</span>${isT ? `<input type="number" data-k="sp" step="0.1" style="width:100%;font-size:12px;padding:1px 4px">` : '<output data-o="sp">–</output>'}</div><div><span>OUTPUT</span><output data-o="out">–</output></div></div>
      <div class="loop-t">${tune}</div></div>`;
  }).join('');
  updateControlPanel(true);
}
function updateControlPanel(force = false) {
  const c = ctlCfg(), N = col.N;
  for (const card of document.querySelectorAll('#ctlPanel .loop')) {
    const id = card.dataset.loop, lc = c[id], o = (k) => card.querySelector(`[data-o="${k}"]`);
    card.classList.toggle('auto', lc.mode === 'auto');
    card.querySelectorAll('.mode button').forEach((b) => b.classList.toggle('on', b.dataset.mode === lc.mode));
    if (id === 'level') {
      o('pv').textContent = `${(col.reboilerLevel * 100).toFixed(1)} %`;
      o('sp').textContent = lc.mode === 'auto' ? `${(op().reboilerLevelSP * 100).toFixed(0)} %` : '—';
      o('out').textContent = `${lph(col.B, col.x[N + 1]).toFixed(1)} L/h`;
    } else {
      const st = col.ctl[id], tray = Math.max(1, Math.min(N, lc.tray));
      o('pv').textContent = `${(col.T[tray] - 273.15).toFixed(2)} °C`;
      o('out').textContent = id === 'tray' ? `${(op().reboilerDuty / 1000).toFixed(2)} kW` : `R ${op().refluxRatio.toFixed(2)}`;
      const spIn = card.querySelector('input[data-k="sp"]');
      if ((force || document.activeElement !== spIn)) {
        spIn.disabled = lc.mode !== 'auto';
        spIn.value = lc.mode === 'auto' && Number.isFinite(lc.sp) ? (lc.sp - 273.15).toFixed(2) : '';
        spIn.placeholder = lc.mode === 'auto' ? '' : 'auto only';
      }
      void st;
    }
  }
  // a slider that a controller is driving is locked and follows the controller output
  const lock = (id, on, by) => {
    const el = $(id); el.disabled = on; el.title = on ? `Set by ${by} (Auto). Switch it to Manual on the Control tab to move it by hand.` : '';
    if (on) { el.value = sliders[id].get(); $('o_' + id).textContent = sliders[id].fmt(sliders[id].get()); }
  };
  lock('reboilerDuty', c.tray.mode === 'auto', `TIC-${100 + c.tray.tray}`);
  lock('refluxRatio', c.top.mode === 'auto', `TIC-${100 + c.top.tray}`);
}
$('ctlPanel').addEventListener('click', (e) => {
  const b = e.target.closest('.mode button'); if (!b) return;
  const id = b.closest('.loop').dataset.loop, mode = b.dataset.mode, lc = ctlCfg()[id];
  if (lc.mode === mode) return;
  const tag = id === 'level' ? 'LIC-101' : `TIC-${100 + lc.tray}`;
  if (id === 'level') col.setLevelMode(mode); else col.setLoopMode(id, mode);
  logEvent(`${tag} → ${mode === 'auto' ? 'AUTO' : 'MANUAL'}`);
  updateControlPanel(true);
});
$('ctlPanel').addEventListener('change', (e) => {
  const inp = e.target.closest('[data-k]'); if (!inp) return;
  const id = inp.closest('.loop').dataset.loop, k = inp.dataset.k, lc = ctlCfg()[id], v = parseFloat(inp.value);
  if (!Number.isFinite(v)) return;
  const tag = id === 'level' ? 'LIC-101' : `TIC-${100 + lc.tray}`;
  if (id === 'level' && k === 'sp') { op().reboilerLevelSP = Math.min(0.95, Math.max(0.1, v / 100)); logEvent(`${tag} SP → ${v.toFixed(0)} %`); }
  else if (k === 'sp') { lc.sp = v + 273.15; logEvent(`${tag} SP → ${v.toFixed(1)} °C`); }
  else if (k === 'tray') { lc.tray = v; lc.sp = null; if (lc.mode === 'auto') col.setLoopMode(id, 'auto'); logEvent(`TIC now on tray ${v}`); buildControlPanel(); return; }
  else { lc[k] = Math.max(k === 'tauI' ? 10 : 0, v); logEvent(`${tag} ${k === 'Kc' ? 'Kc' : 'τI'} → ${v}`); }
  updateControlPanel(true);
});
$('btnCtlTrends').addEventListener('click', () => { $('trendKey').value = 'loops'; openBigTrends(true); });

// ------------------------------------------------------------------ expanded trends
let bigOpen = false;
function openBigTrends(on = !bigOpen) {
  bigOpen = on; $('trendsBig').hidden = !on; $('btnExpand').classList.toggle('on', on);
  if (on) { $('bigWin').value = $('trendWin').value; drawBigTrends(); }
}
function drawBigTrends() {
  if (!bigOpen) return;
  const win = +$('bigWin').value;
  document.querySelectorAll('#trendsBig canvas').forEach((cv) => drawTrends(cv, col.history, cv.dataset.key, win, col.events, col.t));
}
$('btnExpand').addEventListener('click', () => openBigTrends());
$('bigClose').addEventListener('click', () => openBigTrends(false));
$('bigWin').addEventListener('change', drawBigTrends);
buildControlPanel();

const SPEED_NOTE = { 1: 'real time', 10: '1 s = 10 s', 60: '1 s = 1 min', 300: '1 s = 5 min', 1200: '1 s = 20 min' };
$('speed').addEventListener('change', () => { $('speedNote').textContent = SPEED_NOTE[$('speed').value]; });
// ------------------------------------------------------------------ calibrated build: lab data panel
let labDirty = false;   // the operator moved away from the loaded run's conditions
function labOverlay() {
  if (!CAL || labRun < 0) return null;
  const r = LAB_RUNS[labRun];
  return { x: r.xTrays.slice(0, col.N), xD: r.xD, xB: r.xB, label: labDirty ? `lab ${r.name} (conditions changed)` : `lab data, ${r.name}` };
}
function loadLabRun(k) {
  labRun = k; labDirty = false;
  col.cfg = runConfig(LAB_RUNS[k]); col.reset(); col.advance(LAB_RUNS[k].totalReflux ? 1800 : 3 * 3600, 0.1);
  plant.build(col); rebuildHazards(); select(null); resetAccumulators(); syncControls(); buildControlPanel();
  logEvent(`Loaded ${LAB_RUNS[k].name} (${LAB_RUNS[k].label}) at lab conditions`);
  renderLabPanel();
}
function renderLabPanel() {
  if (!CAL) return;
  const F = CALIBRATION;
  $('labRuns').innerHTML = LAB_RUNS.map((r, k) => `<button data-run="${k}" class="${k === labRun ? 'on' : ''}"><b>${r.name}</b><small>${r.label}${r.totalReflux ? '' : ` · feed ${(r.feedLpm).toFixed(1)} L/min`}</small></button>`).join('');
  const row = (r) => { const f = F.runs?.[r.name] || {}; const c = f.check || {};
    return `<tr><td>${r.name}</td><td>${f.duty ? (f.duty / 1000).toFixed(0) : '–'}</td><td>${c.Qsteam_lab_kW ?? '–'}</td><td>${f.rmse != null ? f.rmse.toFixed(3) : '–'}</td></tr>`; };
  $('labFit').innerHTML = `
    <div class="lab-par"><div><span>E<sub>MV</sub> rectifying</span><b>${(F.E_rect ?? 0).toFixed(2)}</b></div><div><span>E<sub>MV</sub> stripping</span><b>${(F.E_strip ?? 0).toFixed(2)}</b></div></div>
    <table class="lab-t"><thead><tr><th>Run</th><th>Boil-up duty<br>fitted kW</th><th>Steam meter<br>kW</th><th>RMSE<br>x</th></tr></thead><tbody>${LAB_RUNS.map(row).join('')}</tbody></table>
    <button class="wide" onclick="document.getElementById('btnVal').click()">Open Model vs. Data</button>
    <p class="hint">Fitted: tray efficiencies (all runs together) and each run's boil-up duty, so the model reflux flow matches the rotameter. Known from the lab: geometry, feed, reflux, pressures, heat-loss coefficients.</p>`;
}
if (CAL) {
  document.querySelectorAll('.cal-only').forEach((b) => (b.hidden = false));
  $('labRuns').addEventListener('click', (e) => { const b = e.target.closest('button[data-run]'); if (b) loadLabRun(+b.dataset.run); });
  for (const id of ['reboilerDuty', 'refluxRatio', 'feedFlowLph', 'feedX', 'feedT', 'coolingWaterLpm', 'topPressure', 'refluxSubcool']) $(id).addEventListener('change', () => { labDirty = true; });
  // the lab column is ~6x larger than the demo default: widen the operator ranges
  Object.assign($('reboilerDuty'), { max: 120000, step: 500 }); Object.assign($('feedFlowLph'), { max: 300, step: 2 });
  Object.assign($('refluxRatio'), { max: 20 }); $('g_diameter').max = 400; $('g_traySpacing').max = 400;
  syncControls(); renderLabPanel();
}

// ------------------------------------------------------------------ calibrated build: model vs data panel
function renderValidation() {
  const F = CALIBRATION, N = LAB_META.column.nTrays;
  const fx = (v, d = 3) => (Number.isFinite(v) ? v.toFixed(d) : '–');
  const err = (m, l, d = 3) => { if (!Number.isFinite(m) || !Number.isFinite(l)) return '<td>–</td>'; const e = m - l; const bad = Math.abs(e) > (d === 1 ? 2 : 0.05);
    return `<td class="${bad ? 'bad' : ''}">${e >= 0 ? '+' : ''}${e.toFixed(d)}</td>`; };
  // 1. what we measured
  const inv = LAB_RUNS.map((r) => `<tr><td><b>${r.name}</b></td><td>${r.label}</td><td>${r.totalReflux ? '—' : `${r.feedLpm.toFixed(2)} L/min · x<sub>F</sub> ${r.xF.toFixed(3)} · ${r.TF} °C`}</td>
    <td>${r.L0.toFixed(3)} mol/s · ${r.Treflux} °C</td><td>${r.xTrays.filter((v) => v != null).length - 1} trays + D + B</td><td>T<sub>top</sub>, T<sub>bot</sub>, CW in/out, steam</td></tr>`).join('');
  // 2. side by side
  const rows = LAB_RUNS.map((r) => { const f = F.runs[r.name], c = f.check, mx = f.model;
    return `<tr><td><b>${r.name}</b></td>
      <td>${fx(r.xD)}</td><td>${fx(mx.xD)}</td>${err(mx.xD, r.xD)}
      <td>${fx(r.xB, 4)}</td><td>${fx(mx.xB, 4)}</td>${err(mx.xB, r.xB, 4)}
      <td>${fx(c.Ttop_lab, 1)}</td><td>${fx(c.Ttop_model, 1)}</td>${err(c.Ttop_model, c.Ttop_lab, 1)}
      <td>${fx(c.Tbot_lab, 1)}</td><td>${fx(c.Tbot_model, 1)}</td>${err(c.Tbot_model, c.Tbot_lab, 1)}
      <td>${fx(r.Qsteam_kW, 0)}</td><td>${fx(f.duty / 1000, 0)}</td>
      <td>${fx(r.Qcw_kW, 0)}</td><td>${fx(c.Qc_model_kW, 0)}</td>
      <td><b>${fx(f.rmse)}</b></td></tr>`; }).join('');
  // worst residuals per run (data-driven, for the error-source list)
  const worst = LAB_RUNS.map((r) => { const f = F.runs[r.name]; let w = { e: 0, i: 0 };
    r.xTrays.slice(0, N).forEach((v, i) => { if (v != null && Math.abs(f.model.x[i] - v) > Math.abs(w.e)) w = { e: f.model.x[i] - v, i: i + 1 }; });
    return `${r.name}: tray ${w.i} (${w.e >= 0 ? '+' : ''}${w.e.toFixed(2)})`; }).join(' · ');
  const cwRatio = LAB_RUNS.map((r) => r.Qcw_kW / F.runs[r.name].check.Qc_model_kW);
  const own = LAB_RUNS.map((r) => `${r.name} ${F.runs[r.name].bestOwnE.E_rect.toFixed(2)}/${F.runs[r.name].bestOwnE.E_strip.toFixed(2)}`).join(', ');
  const dB = ['Run 1', 'Run 2'].map((n) => F.runs[n].model.xD - LAB_RUNS.find((r) => r.name === n).xD);
  $('valBody').innerHTML = `
    <div class="val-kpis">
      <div><span>Runs</span><b>${LAB_RUNS.length}</b><small>2 total reflux, 2 with feed</small></div>
      <div><span>Composition samples</span><b>${LAB_RUNS.reduce((a, r) => a + r.xTrays.filter((v) => v != null).length + 1, 0)}</b><small>density → mole fraction</small></div>
      <div><span>Fitted parameters</span><b>2 + 6</b><small>E<sub>MV</sub> rect/strip · duty ×4 · charge ×2</small></div>
      <div><span>Overall RMSE</span><b>${fx(F.rmseAll)}</b><small>mole fraction, all samples</small></div>
      <div><span>E<sub>MV</sub> rect / strip</span><b>${F.E_rect.toFixed(2)} / ${F.E_strip.toFixed(2)}</b><small>one pair for all runs</small></div>
    </div>
    <h5>1 · What we measured</h5>
    <table class="val-t"><thead><tr><th>Run</th><th>Mode</th><th>Feed</th><th>Reflux (rotameter, T)</th><th>Compositions</th><th>Also</th></tr></thead><tbody>${inv}</tbody></table>
    <h5>2 · Lab vs model, side by side <small>(red: |error| &gt; 0.05 mole fraction or &gt; 2 °C)</small></h5>
    <div class="val-scroll"><table class="val-t num"><thead>
      <tr><th rowspan="2">Run</th><th colspan="3">Distillate x<sub>D</sub></th><th colspan="3">Bottoms x<sub>B</sub></th><th colspan="3">T top °C</th><th colspan="3">T bottom °C</th><th colspan="2">Reboiler kW</th><th colspan="2">Condenser kW</th><th rowspan="2">Tray RMSE</th></tr>
      <tr><th>lab</th><th>model</th><th>err</th><th>lab</th><th>model</th><th>err</th><th>lab</th><th>model</th><th>err</th><th>lab</th><th>model</th><th>err</th><th>steam meter</th><th>fitted</th><th>CW meter</th><th>model</th></tr>
    </thead><tbody>${rows}</tbody></table></div>
    <h5>3 · Tray profiles <small>(line: model · rings: lab · bars: model − lab)</small></h5>
    <div class="val-grid">${LAB_RUNS.map((r, k) => `<div class="val-cell"><canvas data-run="${k}"></canvas></div>`).join('')}</div>
    <h5>4 · Key sources of error</h5>
    <ol class="val-src">
      <li><b>Energy meters disagree with the mass flows.</b> The cooling-water meter reads ${Math.round(Math.min(...cwRatio) * 100)}–${Math.round(Math.max(...cwRatio) * 100)} % of the duty needed to condense the measured reflux, and the steam meter is low for the high-reflux runs. The model takes boil-up from the reflux rotameter instead; meter calibration (or insulation of the CW line) is the first thing to check.</li>
      <li><b>Distillate over-predicted in the high-reflux runs</b> (Run 1 ${dB[0] >= 0 ? '+' : ''}${dB[0].toFixed(2)}, Run 2 ${dB[1] >= 0 ? '+' : ''}${dB[1].toFixed(2)}). Likely causes: the 35–40 K subcooled reflux on tray 1, the density-to-composition conversion near the azeotrope (small density changes, large x changes), or a top-tray efficiency lower than the rest.</li>
      <li><b>One efficiency for all runs is a compromise.</b> Best values run by run (rect/strip): ${own}. Efficiency depends on vapour load: the model sees near-flood in Run 2 and weeping in Run 4, both with assumed tray-hole geometry.</li>
      <li><b>The stripping section carries little information.</b> Below the feed the liquid is &lt; 3 mol % ethanol, so E<sub>strip</sub> is weakly identified (it sits at the 1.0 limit).</li>
      <li><b>Largest single-tray misfits</b>: ${worst}. The R = 1 run shows a plateau on trays 2–3 that a constant-efficiency model cannot reproduce; feed-tray samples (tray 12) also scatter, consistent with incomplete mixing of the 50 °C feed.</li>
      <li><b>Unknowns assumed, not measured</b>: tray hole size and open area (1/8 in, 10 %), reboiler hold-up, and steady state at sampling time.</li>
    </ol>
    <p class="hint">Next measurements that would tighten the fit: tray temperatures (not just top and bottom), a calibrated CW flow, a duplicate composition sample on trays 1–3, and the tray deck drawing (hole size, open area).</p>`;
  document.querySelectorAll('#valBody canvas[data-run]').forEach((cv) => { const r = LAB_RUNS[+cv.dataset.run]; drawRunProfile(cv, r, F.runs[r.name]); });
}
let valOpen = false;
function toggleValidation(on = !valOpen) { valOpen = on; $('valPanel').hidden = !on; $('btnVal').classList.toggle('on', on); if (on) renderValidation(); }
if (CAL) { $('btnVal').addEventListener('click', () => toggleValidation()); $('valClose').addEventListener('click', () => toggleValidation(false));
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && valOpen) toggleValidation(false); });
  window.addEventListener('resize', () => { if (valOpen) renderValidation(); }); }

// User Guide: opened from the button at the top of the left panel
function toggleGuide(on = $('guidePanel').hidden) { $('guidePanel').hidden = !on; $('btnGuide').classList.toggle('on', on); }
$('btnGuide').addEventListener('click', () => toggleGuide());
$('guideOpen2').addEventListener('click', () => { toggleGuide(); $('guideTip').hidden = true; });
$('guideClose').addEventListener('click', () => toggleGuide(false));
$('guideGo').addEventListener('click', () => toggleGuide(false));


// ------------------------------------------------------------------ safety layer: hazards in 3D + Safety tab
const hzGroup = new THREE.Group(); hzGroup.name = 'hazards'; scene.add(hzGroup);
let hzSel = null;
function rebuildHazards() {
  hzGroup.children.slice().forEach((o) => { if (o.element) o.element.remove(); hzGroup.remove(o); });
  HAZARDS.forEach((h, k) => {
    const el = document.createElement('div');
    el.className = 'hzmark'; el.style.setProperty('--hc', CATS[h.cat][1]); el.innerHTML = `${k + 1}`; el.title = h.name;
    el.addEventListener('click', (e) => { e.stopPropagation(); showHazard(k, true); });
    const o = new CSS2DObject(el); o.position.copy(h.at(plant)); o.center.set(0.5, 1); hzGroup.add(o);
  });
  hzGroup.visible = $('hzShow') ? $('hzShow').checked : false;
}
function flyToPoint(v, dist = 3.2) {
  const dir = camera.position.clone().sub(controls.target).normalize();
  fly = { t: 0, fromPos: camera.position.clone(), fromTgt: controls.target.clone(), toTgt: v.clone(), toPos: v.clone().add(dir.multiplyScalar(dist)) };
}
function renderHazardList() {
  $('hzList').innerHTML = HAZARDS.map((h, k) => `<button data-k="${k}" class="${k === hzSel ? 'on' : ''}"><i style="background:${CATS[h.cat][1]}">${k + 1}</i>${h.name}</button>`).join('');
  const h = HAZARDS[hzSel];
  $('hzCard').innerHTML = h ? `<div class="hz-cat" style="color:${CATS[h.cat][1]}">${CATS[h.cat][0]}</div><b>${h.name}</b><p>${h.risk}</p>
    <ul>${h.safeguards.map((x) => `<li>${x}</li>`).join('')}</ul>${h.drill ? `<button class="wide" data-drill="${h.drill}">${h.drillText}</button>` : ''}` : '';
}
function showHazard(k, fly = true) {
  hzSel = k; document.querySelector('#left .ptabs button[data-tab="safety"]').click();
  hzGroup.children.forEach((o, i) => o.element.classList.toggle('on', i === k));
  renderHazardList(); if (fly) flyToPoint(HAZARDS[k].at(plant));
}
$('hzList').addEventListener('click', (e) => { const b = e.target.closest('button[data-k]'); if (b) showHazard(+b.dataset.k); });
$('hzCard').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-drill]'); if (!b) return;
  const c = $(b.dataset.drill); c.checked = true; c.dispatchEvent(new Event('change'));
  if (!playing) $('btnPlay').click();
  document.querySelector('#left .ptabs button[data-tab="faults"]').click();
});
$('hzShow').addEventListener('change', (e) => { hzGroup.visible = e.target.checked; });
rebuildHazards(); renderHazardList();

// ------------------------------------------------------------------ digital-twin layers (sensors, information flow, MHE, MPC)
const twin = new Twin(col); col.twin = twin; window.twin2 = twin;
twin.setMode('auto');   // the twin starts with the MPC in control
const twinPanel = initTwinPanel({ twin, col, $, logEvent, stage: () => (selected && selected.pick === 'tray' ? selected.index : op().feedTray) });
const scenarios = initScenarios({ twin, col, $, logEvent, fastForward,
  openTab: (t, v) => twinPanel.openTab(t, v),
  showTrend: (key) => {
    if (twinPanel.isOpen()) twinPanel.toggle(false);
    toggleAnalysis(true);
    document.querySelector('#charts .ptabs button[data-tab="trends"]')?.click();
    const k = $('trendKey'); k.value = key; k.dispatchEvent(new Event('change'));
  },
  onChange: () => { buildControlPanel?.(); if (!playing) $('btnPlay').click(); } });
let twinTick = 0;
// ------------------------------------------------------------------ main-page side panels and machine vision
function toggleAnalysis(on = $('anPanel').hidden) { $('anPanel').hidden = !on; $('btnAn').classList.toggle('on', on); if (on) drawCharts(); }
$('btnAn').addEventListener('click', () => toggleAnalysis());
$('anClose').addEventListener('click', () => toggleAnalysis(false));
// ------------------------------------------------------------------ Case studies page: questions answered by new simulations on copies of the column
const CS_CFG = cloneConfig(col.cfg);                                   // configuration at start-up: the baseline of every case study
const cs = { open: false, active: null, busy: false, res: {} };
const csCtx = () => ({ cfg: cloneConfig(CS_CFG), twinCfg: JSON.parse(JSON.stringify(twin.cfg0)) });
const saveFile = (name, text, type) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
function csList() { $('csList').innerHTML = listHTML(cs.active, new Set(Object.keys(cs.res)), cs.busy); }
function toggleCases(on = !cs.open) {
  cs.open = on; $('csPanel').hidden = !on; $('btnCase').classList.toggle('on', on);
  if (on) { if (twinPanel.isOpen()) twinPanel.toggle(false); toggleAnalysis(false); csList(); if (cs.active && cs.res[cs.active]) redraw(cs.active, cs.res[cs.active], $('csBody')); }
}
async function runCase(id) {
  if (cs.busy) return;
  const c = CASES.find((x) => x.id === id), n = CASES.indexOf(c) + 1;
  cs.busy = true; cs.active = id; csList();
  $('csBody').innerHTML = `<div class="cs-head"><b>Q${n}</b> ${c.q}</div><p class="cs-empty">Running the simulations… <span id="csPct">0</span> %</p><div class="cs-bar"><i id="csBar"></i></div>`;
  await new Promise((r) => setTimeout(r, 30));
  try {
    cs.res[id] = await c.run(csCtx(), (f) => { const p = $('csPct'); if (p) { p.textContent = Math.round(100 * f); $('csBar').style.width = `${100 * f}%`; } });
    showResult(id, cs.res[id], $('csBody'));
  } catch (err) { $('csBody').innerHTML = `<p class="cs-empty">The case study failed: ${String(err.message || err)}</p>`; console.error(err); }
  cs.busy = false; csList();
}
$('btnCase').addEventListener('click', () => toggleCases()); $('csClose').addEventListener('click', () => toggleCases(false));
$('csList').addEventListener('click', (e) => {
  const run = e.target.closest('[data-run]'), card = e.target.closest('[data-case]');
  if (run) return runCase(run.dataset.run);
  if (card && !cs.busy && cs.res[card.dataset.case]) { cs.active = card.dataset.case; csList(); showResult(cs.active, cs.res[cs.active], $('csBody')); }
});
$('csBody').addEventListener('click', (e) => {
  const dl = e.target.closest('[data-dl]'); if (!dl || !cs.res.q4) return;
  const name = FD_FILES[dl.dataset.dl]; saveFile(name, datasetFiles(cs.res.q4)[name], name.endsWith('.json') ? 'application/json' : name.endsWith('.csv') ? 'text/csv' : 'text/plain');
});
for (const [id, lang] of [['nbPy', 'pyomo'], ['nbJl', 'jump']]) $(id).addEventListener('click', async () => {
  if (cs.busy) return;                                                 // the notebook needs the baseline (its parameter estimates); it is computed once and cached
  const b = $(id), label = b.textContent, ctx = csCtx();
  cs.busy = true; csList(); $('nbPy').disabled = $('nbJl').disabled = true;
  try { await ensureBaseline(ctx, (f) => { b.textContent = `Preparing… ${Math.round(100 * f)} %`; }); const nb = notebookFile(lang, ctx); saveFile(nb.name, nb.text, 'application/x-ipynb+json'); }
  catch (err) { console.error(err); }
  b.textContent = label; cs.busy = false; csList(); $('nbPy').disabled = $('nbJl').disabled = false;
});
window.addEventListener('resize', () => { if (cs.open && cs.active && cs.res[cs.active]) redraw(cs.active, cs.res[cs.active], $('csBody')); });
window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && cs.open) toggleCases(false); });
$('kvMore').addEventListener('click', () => twinPanel.openTab('fc'));
$('inspector').addEventListener('click', (e) => { if (e.target.closest('[data-eq]')) twinPanel.openTab('phys'); });
$('detClose').addEventListener('click', () => select(null));
document.querySelectorAll('.mp [data-open]').forEach((b) => b.addEventListener('click', () => twinPanel.openTab(b.dataset.open)));
document.querySelectorAll('.mp .mp-b').forEach((b) => b.addEventListener('click', () => twinPanel.openTab(b.closest('#mpPfd') ? 'pfd' : 'net')));
window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('anPanel').hidden) toggleAnalysis(false); });
if (PHONE) $('right').append($('mpNet'));
const sensorMarks = new SensorMarkers(scene, () => twinPanel.openTab('sensors'));
let marksFor = null;
function renderMonitor() {
  if (marksFor !== plant.trays) { marksFor = plant.trays; sensorMarks.build(plant, twin, col.N); }   // rebuilt with the plant
  sensorMarks.update(twin, col.t);
  document.querySelector('#mpNet .mp-b').innerHTML = miniNet(twin, col);
  if (!$('mpPfd').hidden) {
    document.querySelector('#mpPfd .mp-b').innerHTML = miniPFD(col, twin);
    const b = $('kvBody'); $('kvBody').innerHTML = keyVars(twin, col, Math.max(180, (b.clientWidth - 24) / 2), Math.max(62, (b.clientHeight - 74) / 3 - 24));   // plots drawn at the panel's real size
  }
  liftMath($('mpNet')); liftMath($('mpPfd'));
  if (uncOn) uncLabels();
  if (vision.enabled) renderHud();
}
function renderHud() {
  const e = twin.est, l = twin.cycles.filter((c) => !c.skipped && c.status?.mpc).slice(-1)[0], n = (v, d) => (Number.isFinite(v) ? v.toFixed(d) : '--');
  const row = (a, b) => `<div><span>${a}</span><b>${b}</b></div>`;
  $('hud').innerHTML = `<i class="c tl"></i><i class="c tr"></i><i class="c bl"></i><i class="c br"></i>
    <div class="hb h1"><h6>STATE ESTIMATE</h6>${row('DIST %', n(e && abv(e.x[0]), 2))}${row('BOT %', n(e && abv(e.x[col.N + 1]), 3))}${row(mt('$\\hat\\eta$'), n(e?.theta.eta, 3))}${row(mt('$\\hat E$'), n(e?.theta.E, 3))}${row(mt('$\\hat z_F$'), n(e?.theta.zF, 4))}</div>
    <div class="hb h2"><h6>CONTROL</h6>${row('MODE', { off: 'OFF', observe: 'OBSERVE', auto: 'MPC' }[twin.cfg.mode])}${row(mt('$R$'), n(op().refluxRatio, 3))}${row(mt('$Q$') + ' KW', n(op().reboilerDuty / 1000, 2))}${row(mt('$c^{sp}$'), twin.cfg.sp[0] + ' / ' + twin.cfg.sp[1])}</div>
    <div class="hb h4"><h6>SOLVERS</h6>${row('MHE', l ? `${n(l.mheMs, 1)} MS ${l.status.mhe.toUpperCase()}` : '--')}${row('MPC', l ? `${n(l.mpcMs, 1)} MS ${l.mpcFail ? 'FAIL' : l.status.mpc.toUpperCase()}` : '--')}${row('T', fmtTime(col.t))}</div>`;
}
renderMonitor();
// one label per stage on the left of the column: inferred temperature ± 2 s.d.
const uncG = new THREE.Group(); scene.add(uncG); let uncFor = null;
function uncLabels() {
  if (uncFor !== plant.trays) {
    uncFor = plant.trays; uncG.children.slice().forEach((o) => { o.element.remove(); uncG.remove(o); });
    for (let i = 0; i <= col.N + 1; i++) { const el = document.createElement('div'); el.className = 'utag'; const o = new CSS2DObject(el); o.center.set(i === 0 ? 0 : 1, 0.5);
      o.position.copy(i === 0 ? new THREE.Vector3(plant.cond.cx + 0.1, plant.cond.cy0 + 0.2, 0) : i === col.N + 1 ? new THREE.Vector3(-plant.reb.R - 0.03, plant.reb.yb + plant.reb.H * 0.6, 0) : new THREE.Vector3(-plant.r - 0.06, plant.trayY(i) + 0.06, 0)); uncG.add(o); }
  }
  uncG.visible = uncOn;
  const R = uncOn ? twin.tempReliability() : null; thermal.unc = R ? R.map((q) => q[uncKey]) : null;
  if (R) uncG.children.forEach((o, i) => { const q = R[i]; o.element.style.borderColor = uncColor(q[uncKey]); o.element.classList.toggle('sen', q.sensed);
    const h = `${i === 0 ? 'drum' : i === col.N + 1 ? 'reb.' : i} <b>${q.T.toFixed(1)}</b> ± ${(2 * q[uncKey]).toFixed(2)}`; if (o.element.innerHTML !== h) o.element.innerHTML = h; });
}
function setView3D(mode) {
  const on = mode === 'computer', un = mode === 'unc', xr = mode === 'xray';
  xrayOn = xr; $('btnXray').classList.toggle('on', xr); document.body.classList.toggle('xray', xr);
  const th = mode === 'thermal' || un;
  thermal.on = th; uncOn = un; if (!un) thermal.unc = null; $('tbar').hidden = mode !== 'thermal'; $('ubar').hidden = !un; uncLabels(); $('btnUnc').classList.toggle('on', un); document.body.classList.toggle('unc', un); document.body.classList.toggle('thermal', th); grid.visible = !th;
  $('btnThermal').classList.toggle('on', th && !un); $('btnNormal').classList.toggle('on', !on && !th && !xr);
  vision.enabled = on; $('hud').hidden = !on; $('btnVision').classList.toggle('on', on); document.body.classList.toggle('vision', on);
  scene.background = on ? new THREE.Color(0x000000) : th ? new THREE.Color(0x05010f) : xr ? new THREE.Color(0x02060d) : BG; floor.visible = !on && !th && !xr; grid.visible = !th && !xr; bloom.enabled = !on;
  if (on) renderHud();
}
$('btnVision').addEventListener('click', () => setView3D('computer'));
$('btnThermal').addEventListener('click', () => setView3D('thermal'));
$('btnUnc').addEventListener('click', () => setView3D('unc'));
$('btnXray').addEventListener('click', () => setView3D('xray'));
$('ubar').innerHTML = `<div class="ub"><b>Uncertainty of inferred T, s.d. in K</b><div class="ubs"><i style="background:${uncCSS().replace('0deg', '90deg')}"></i>${[[UMIN, 'reliable 0.01'], [0.03, '0.03'], [0.1, '0.1'], [0.3, '0.3'], [1, '1'], [UMAX, '3 unreliable']].map(([v, t], k) => `<span class="e${k}" style="left:${100 * Math.log(v / UMIN) / Math.log(UMAX / UMIN)}%">${t}</span>`).join('')}</div></div><div class="uk"><button data-u="total" class="on">With mismatch</button><button data-u="sd">MHE only</button></div>`;
$('ubar').addEventListener('click', (e) => { const b = e.target.closest('[data-u]'); if (!b) return; uncKey = b.dataset.u; $('ubar').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); uncLabels(); });
$('btnNormal').addEventListener('click', () => setView3D('standard'));
$('tbar').innerHTML = `<span>${TMAX} °C</span><i style="background:${paletteCSS()}"></i><span>${TMIN} °C</span>`;

// how-to tips: shown on load (the controls are not obvious); "? How to explore" brings them back
$('howtoClose').addEventListener('click', () => { $('howto').hidden = true; });
$('howtoOpen').addEventListener('click', () => { $('howto').hidden = !$('howto').hidden; });
// phones: one panel at a time under the 3D view
function mShow(side) {
  if (!PHONE) return;
  document.body.classList.toggle('mright', side === 'right');
  document.querySelectorAll('#mtabs button').forEach((b) => b.classList.toggle('on', b.dataset.m === side));
  window.dispatchEvent(new Event('resize'));
}
document.querySelectorAll('#mtabs button').forEach((b) => b.addEventListener('click', () => mShow(b.dataset.m)));
if (PHONE) document.body.classList.add('phone');
// the physical control panel in the room opens the Control tab
function openControl() {
  mShow('left');
  const b = document.querySelector('#left .ptabs button[data-tab="control"]'); if (b) b.click();
  const pnl = $('left'); pnl.classList.remove('flash'); void pnl.offsetWidth; pnl.classList.add('flash');
}
// clicking a 3D label opens that equipment's details; double-click flies to it
const tagPick = (el) => { const t = el.closest && el.closest('.tag.pickable'); if (!t) return null; const i = t.dataset.index; return { pick: t.dataset.pick, index: /^-?\d+$/.test(i) ? +i : i }; };
document.addEventListener('click', (e) => { const p = tagPick(e.target); if (!p) return; if (p.pick === 'control') openControl(); else select(p); });
document.addEventListener('dblclick', (e) => { const p = tagPick(e.target); if (p && p.pick !== 'control') { select(p); flyTo(p); } });
window.twinPanelOpen = (t, v) => twinPanel.openTab(t, v);   // scripting hook (talk figures, tours)
window.twin = { col, plant, camera, controls, select: (p) => select(p), flyTo: (p, d) => { select(p); flyTo(p, d); } };

function select(p) {
  selected = p;
  if (p) mShow('right'); // phones: show the details panel for what was tapped
  plant.selected = p && p.pick === 'tray' ? p.index : null;
  // details of the clicked equipment replace the two mini diagrams; otherwise the plant overview sits in Analysis
  $('detail').hidden = !p; $('mpPfd').hidden = $('keyPanel').hidden = !!p;
  (p ? $('detail') : $('anSide')).appendChild($('inspector'));
  renderInspector(true);
}

// ------------------------------------------------------------------ inspector
const f = (v, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : '–');
const C = (T) => f(T - 273.15, 2) + ' °C';
const kv = (rows) => '<div class="kv">' + rows.map((r) => (r.length === 1 ? `<div class="grp">${r[0]}</div>` : `<div>${r[0]}</div><div>${r[1]}</div>`)).join('') + '</div>';
function gauge(label, frac, text, warn = 0.8, bad = 1.0) {
  const cls = frac >= bad ? 'bad' : frac >= warn ? 'warn' : '';
  return `<div class="gauge"><div class="lbl"><span>${label}</span><span>${text}</span></div><div class="bar"><i class="${cls}" style="width:${Math.min(100, frac * 100)}%"></i></div></div>`;
}
function lph(m, x, T = 298.15) { return col.toLph(m, x, T); }
// inspector sub-tabs: only one group of numbers at a time
const inspTab = { overview: 'Summary', tray: 'State' };
function itabs(kind, names) {
  if (!names.includes(inspTab[kind])) inspTab[kind] = names[0];
  return `<div class="itabs" data-kind="${kind}">${names.map((n) => `<button data-t="${n}" class="${n === inspTab[kind] ? 'on' : ''}">${n}</button>`).join('')}</div>`;
}
document.getElementById('inspector').addEventListener('click', (e) => {
  const b = e.target.closest('.itabs button'); if (!b) return;
  inspTab[b.parentElement.dataset.kind] = b.dataset.t; renderInspector();
});
function renderInspector() {
  const N = col.N, el = $('inspector');
  if (!selected) {
    const b = col.balances();
    const totalDP = col.P[N + 1] - col.P[1];
    const tab = itabs('overview', ['Summary', 'Streams', 'Energy', 'Balances']);
    const t = inspTab.overview;
    let body = '';
    if (t === 'Summary') body = `
      <div class="kpis">
        <div class="kpi"><div class="l">Distillate strength</div><div class="v">${abv(col.x[0]).toFixed(1)}<small> % ABV</small></div><div class="l2">x<sub>D</sub> = ${f(col.x[0], 3)} mol/mol</div></div>
        <div class="kpi"><div class="l">Bottoms strength</div><div class="v">${abv(col.x[N + 1]).toFixed(2)}<small> % ABV</small></div><div class="l2">x<sub>B</sub> = ${col.x[N + 1] < 0.001 ? col.x[N + 1].toExponential(1) : f(col.x[N + 1], 4)}</div></div>
        <div class="kpi"><div class="l" title="Instantaneous D·x_D / F·z. Can exceed 100 % while the column is unloading its inventory during a transient">EtOH recovery (now)</div><div class="v">${f(b.ethRecovery * 100, 1)}%</div></div>
        <div class="kpi"><div class="l">Distillate rate</div><div class="v">${f(lph(col.D, col.x[0]), 2)} <small>L/h</small></div></div>
      </div>
      `;
    else if (t === 'Streams') body = kv([['Feed', `${f(op().feedFlowLph, 1)} L/h · ${ABV(op().feedX)}`], ['Feed q (thermal condition)', f(col.feed.q, 3)],
      ['Distillate D', `${f(lph(col.D, col.x[0]), 2)} L/h · ${ABV(col.x[0])}`], ['Bottoms B', `${f(lph(col.B, col.x[N + 1]), 2)} L/h · ${abv(col.x[N + 1]).toFixed(2)} % ABV`],
      ['Reflux L₀', `${f(lph(col.L[0], col.x[0]), 2)} L/h @ ${C(col.TreflActual)}`], ['Boil-up V', `${f(col.V[N + 1] * 1000, 1)} mmol/s`],
      ['Receivers'], ['V-102 distillate', `${f(acc.distCollected, 2)} L · ${ABV(acc.distX)}`], ['V-103 bottoms', `${f(acc.botCollected, 2)} L · ${abv(acc.botX).toFixed(2)} % ABV`]]);
    else if (t === 'Energy') body = kv([['Reboiler duty', `${f(col.Qr / 1000, 2)} kW`], ['Condenser duty', `${f(col.Qc / 1000, 2)} kW`], ['Feed preheat', `${f(col.feed.Qpre / 1000, 2)} kW`],
      ['Heat losses (wall)', `${f(b.Qloss, 0)} W`], ['CW outlet', C(col.cwOutT)],
      ['Specific energy', `${f((col.Qr + col.feed.Qpre) / Math.max(1e-9, lph(col.D, col.x[0])) / 1000, 2)} kWh/L dist.`]]);
    else body = kv([['Hydraulics'], ['Top pressure', `${f(col.P[1] / 1000, 2)} kPa`], ['Column ΔP', `${f(totalDP / 1000, 2)} kPa`],
      ['Max flooding', `${f(Math.max(...col.hyd.slice(1, N + 1).map((h) => h.flood || 0)) * 100, 1)} %`],
      ['Closure (in / out)'], ['Mass', `${f(b.massIn * 3600, 3)} / ${f(b.massOut * 3600, 3)} kg/h`],
      ['Ethanol', `${f(b.ethIn * 3600, 3)} / ${f(b.ethOut * 3600, 3)} mol/h`], ['Energy', `${f(b.energyIn, 0)} / ${f(b.energyOut, 0)} W`]]);
    el.innerHTML = tab + body;
    return;
  }
  if (selected.pick === 'tray') {
    const i = selected.index, s = col.stageInfo(i), h = s.hyd, G = col.cfg.geometry;
    $('inspTitle').textContent = `Tray ${i}${s.isFeed ? ' · FEED TRAY' : ''}${i === 1 ? ' · top' : i === N ? ' · bottom' : ''}`;
    const tab = itabs('tray', ['State', 'Hydraulics', 'Limits', 'Geometry']);
    const t = inspTab.tray;
    let body = '';
    if (t === 'State') body = `${gauge('Murphree efficiency E_MV', s.E, f(s.E, 3), 2, 2)}` + kv([['Temperature', C(s.T)], ['Pressure', `${f(s.P / 1000, 3)} kPa`],
      ['Liquid strength', ABV(s.x)], ['Liquid x (EtOH)', f(s.x, 4)], ['Vapour y (leaving)', f(s.y, 4)], ['Equilibrium y*', f(s.ystar, 4)], ['Relative volatility α', f(h.alpha, 2)],
      ['Liquid leaving L', `${f(s.L * 1000, 2)} mmol/s · ${f(h.QL * 3.6e6, 2)} L/h`], ['Vapour leaving V', `${f(s.V * 1000, 2)} mmol/s`],
      ['Holdup', `${f(s.M, 2)} mol · ${f(s.M * h.MWL / h.rhoL * 1e6, 0)} mL`]]);
    else if (t === 'Hydraulics') body = kv([['Clear liquid height', `${f(h.hcl * 1000, 1)} mm`], ['Crest over weir h_ow', `${f(h.how * 1000, 2)} mm`],
      ['Froth height', `${f(h.froth * 1000, 0)} mm`], ['Hole velocity u_h', `${f(h.uh, 2)} m/s`], ['Net-area velocity', `${f(h.uN, 3)} m/s`],
      ['Dry-tray Δp', `${f(h.hd * 1000, 1)} mm liq`], ['Total tray Δp', `${f(h.dP, 0)} Pa`], ['Liquid viscosity', `${f(h.mu, 3)} cP`],
      ['Surface tension', `${f(h.sigma * 1000, 1)} mN/m`], ['Wall heat loss', `${f(s.Qloss, 1)} W`]]);
    else if (t === 'Limits') body = `${gauge('Jet flooding (Fair)', h.flood, f(h.flood * 100, 1) + ' %', 0.8, 1.0)}
      ${gauge('Downcomer backup', h.dcFlood, f(h.dcFlood * 100, 1) + ' %', 0.6, 1.0)}
      ${gauge('Weeping', h.weep, h.weep > 0 ? f(h.weep * 100, 0) + ' %' : 'none', 0.1, 0.4)}` +
      kv([['Flood velocity', `${f(h.uFlood, 3)} m/s`], ['Weep-point u_h,min', `${f(h.uhMin, 2)} m/s`], ['Flow parameter F_LV', f(h.FLV, 4)],
        ['Entrainment ψ', f(h.psi, 4)], ["O'Connell E₀", f(h.E0, 3)]]);
    else body = kv([['Diameter / spacing', `${f(G.diameter * 1000, 0)} / ${f(G.traySpacing * 1000, 0)} mm`],
      ['Weir height / length', `${f(G.weirHeight * 1000, 0)} / ${f(col.geo.lw * 1000, 0)} mm`],
      ['Holes', `${col.geo.nHoles} × Ø${f(G.holeDiameter * 1000, 1)} mm`], ['Open area', `${f(G.holeAreaFrac * 100, 1)} % of A_a`],
      ['Active area A_a', `${f(col.geo.Aa * 1e4, 1)} cm²`]]);
    el.innerHTML = tab + body + `<button class="small eqlink" data-eq="${i}">Model equations for tray ${i}</button>`;
  } else if (selected.pick === 'reboiler') {
    const s = col.stageInfo(N + 1);
    $('inspTitle').textContent = 'E-101 Reboiler (equilibrium stage)';
    el.innerHTML = `${gauge('Liquid level', s.level, f(s.level * 100, 1) + ' %', 0.85, 0.97)}
      ${kv([['State'], ['Temperature', C(s.T)], ['Pressure', `${f(s.P / 1000, 2)} kPa`], ['Liquid', `${abv(s.x).toFixed(2)} % ABV · x = ${s.x < 1e-3 ? s.x.toExponential(2) : f(s.x, 4)}`], ['Vapour y*', f(s.ystar, 4)],
        ['Holdup', `${f(s.M, 1)} mol`], ['Energy'], ['Heater duty', `${f(s.Qr / 1000, 2)} kW${col.faults.heaterTrip ? ' (TRIPPED)' : ''}`], ['Shell heat loss', `${f(s.Qloss, 1)} W`],
        ['Flows'], ['Boil-up', `${f(s.V * 1000, 2)} mmol/s`], ['Bottoms (level control)', `${f(lph(s.B, s.x), 2)} L/h`]])}
      <div class="note">Level held by LIC-101 (Control tab).</div>`;
  } else if (selected.pick === 'condenser') {
    const s = col.stageInfo(0);
    $('inspTitle').textContent = 'E-102 Condenser + reflux splitter';
    el.innerHTML = `${gauge('Condenser load', s.Qc / Math.max(1, s.capacity), `${f(s.Qc / 1000, 2)} / ${f(s.capacity / 1000, 2)} kW`, 0.9, 0.999)}
      ${kv([['Condenser'], ['Vapour in', `${f(col.V[1] * 1000, 2)} mmol/s · y = ${f(col.y[1], 4)}`], ['Duty', `${f(s.Qc / 1000, 3)} kW`],
        ['Uncondensed vent', s.vent > 1e-7 ? `${f(s.vent * 1000, 2)} mmol/s (venting)` : 'none'], ['Reflux temperature', C(s.Trefl)], ['CW in / out', `${C(op().coolingWaterT)} / ${C(s.cwOutT)}`],
        ['Splitter'], ['Reflux ratio', f(op().refluxRatio, 2)], ['Reflux L₀', `${f(lph(col.L[0], s.x), 2)} L/h`], ['Distillate D', `${f(lph(s.D, s.x), 2)} L/h`], ['Distillate strength', `${ABV(s.x)} (x_D = ${f(s.x, 4)})`]])}
      <div class="note">Swinging funnel: R/(R+1) of each cycle returns to the column.</div>`;
  } else if (selected.pick === 'feed') {
    const fd = col.feed;
    $('inspTitle').textContent = 'Feed system (T-100, P-100, E-100)';
    el.innerHTML = kv([['Feed'], ['Flow', `${f(op().feedFlowLph, 2)} L/h · ${f(fd.F * 1000, 2)} mmol/s`], ['Strength', `${ABV(fd.z)} (z = ${f(fd.z, 4)})`],
      ['Temperature', `${C(fd.Tf)} (bubble ${C(fd.Tbub)})`], ['Thermal condition q', f(fd.q, 3)], ['Preheater duty', `${f(fd.Qpre, 0)} W`], ['Feed tray', op().feedTray],
      ['Tank level', `${f(acc.feedRemaining, 1)} L`]]);
  } else {
    $('inspTitle').textContent = 'Product receiver';
    el.innerHTML = kv([['Receivers'], ['Distillate', `${f(acc.distCollected, 2)} L · x̄ = ${f(acc.distX, 3)}`], ['Bottoms', `${f(acc.botCollected, 2)} L · x̄ = ${f(acc.botX, 4)}`]]);
  }
}

// ------------------------------------------------------------------ time evolution
// Compare the plant now with 10 min of plant time ago: small drift in x_D and the end temperatures = steady.
function steadiness() {
  const h = col.history, now = h[h.length - 1];
  if (!now || now.t - h[0].t < 600) return { cls: '', text: '◐ starting up' };
  let k = h.length - 1; while (k > 0 && now.t - h[k].t < 600) k--;
  const old = h[k];
  const dx = now.xD - old.xD, dTt = now.Ttop - old.Ttop, dTb = now.Tbot - old.Tbot;
  if (Math.abs(dx) < 0.002 && Math.abs(dTt) < 0.1 && Math.abs(dTb) < 0.1) return { cls: 'steady', text: '● steady state' };
  const arrow = dx > 0 ? '↗' : '↘';
  return { cls: '', text: `◐ transient · x_D ${arrow} ${dx >= 0 ? '+' : ''}${dx.toFixed(3)} / 10 min` };
}
function drawCharts() {
  if ($('anPanel').hidden) { drawBigTrends(); updateControlPanel(); return; }
  if (bottomTab === 'trends') drawTrends($('chTrend'), col.history, $('trendKey').value, +$('trendWin').value, col.events, col.t);
  else if (bottomTab === 'lab' && CAL) drawParity($('chParity'), LAB_RUNS, CALIBRATION);
  drawBigTrends();
  updateControlPanel();
}

// ------------------------------------------------------------------ alarms
function renderAlarms() {
  const N = col.N, a = [];
  for (let i = 1; i <= N; i++) {
    const h = col.hyd[i];
    if (h.flood > 1) a.push([`FLOODING tray ${i}`, 'bad']); else if (h.flood > 0.85) a.push([`Near flood tray ${i}`, '']);
    if (h.dcFlood > 1) a.push([`Downcomer flood tray ${i}`, 'bad']);
    if (h.weep > 0.4) a.push([`Heavy weeping tray ${i}`, 'bad']); else if (h.weep > 0.1) a.push([`Weeping tray ${i}`, '']);
  }
  if (col.vent > 1e-6) a.push(['Condenser overloaded – venting', 'bad']);
  if (col.faults.heaterTrip) a.push(['Heater tripped', 'bad']);
  if (col.faults.coolingWaterFail) a.push(['Cooling water lost', 'bad']);
  if (col.reboilerLevel < 0.15) a.push(['Reboiler level LOW', 'bad']);
  if (col.reboilerLevel > 0.95) a.push(['Reboiler level HIGH', 'bad']);
  if (col.V[1] < 1e-5) a.push(['No vapour reaching top', '']);
  const html = (a.length ? a.slice(0, 6) : [['Normal operation', 'ok']]).map(([t, c]) => `<span class="alm ${c}">${t}</span>`).join('');
  if ($('alarms').innerHTML !== html) $('alarms').innerHTML = html;
}

// ------------------------------------------------------------------ main loop
const timer = new THREE.Timer();
timer.connect(document);
let uiTimer = 0;
function fmtTime(s) { const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, ss = Math.floor(s) % 60; return [h, m, ss].map((v) => String(v).padStart(2, '0')).join(':'); }

function insetView() {
  if (!selected) return null;
  const p = selected;
  const tgt = plant.focusPoint(p);
  if (p.pick === 'tray') {
    tgt.y = plant.trayY(p.index) + 0.03;
    const k = col.cfg.geometry.diameter / 0.08; // scale the close-up with the column size
    return { tgt, pos: tgt.clone().add(new THREE.Vector3(0.09 * k, 0.06 + 0.02 * k, 0.15 * k)) };
  }
  if (p.pick === 'reboiler') return { tgt, pos: tgt.clone().add(new THREE.Vector3(0.25, 0.2, 0.55)) };
  if (p.pick === 'condenser') return { tgt: tgt.clone().add(new THREE.Vector3(0, -0.1, 0)), pos: tgt.clone().add(new THREE.Vector3(0.3, 0.05, 0.6)) };
  return { tgt, pos: tgt.clone().add(new THREE.Vector3(0.6, 0.5, 1.2)) };
}

function animate() {
  requestAnimationFrame(animate);
  timer.update();
  const dt = Math.min(timer.getDelta(), 0.1);
  const speed = +$('speed').value;
  if (playing && $('busy').hidden) {
    const simDt = dt * speed;
    col.advance(simDt, 0.1);
    accumulate(simDt);
  }
  tickProgress(twin, col.t);
  plant.update(col, dt, playing ? speed : 0, acc);

  if (fly) {
    fly.t = Math.min(1, fly.t + dt / 0.9);
    const e = fly.t < 0.5 ? 2 * fly.t * fly.t : 1 - Math.pow(-2 * fly.t + 2, 2) / 2;
    camera.position.lerpVectors(fly.fromPos, fly.toPos, e);
    controls.target.lerpVectors(fly.fromTgt, fly.toTgt, e);
    if (fly.t >= 1) fly = null;
  }
  controls.update();

  const W = window.innerWidth, H = window.innerHeight, v = vp();
  renderer.setScissorTest(true);
  renderer.setScissor(0, 0, W, H); renderer.setClearColor(LIGHT_UI ? 0xffffff : 0x0b0f14, 1); renderer.clear();
  renderer.setScissor(v.x, v.y, v.w, v.h);
  renderer.setViewport(v.x, v.y, v.w, v.h);
  plant.orientTo(camera);
  plant.setTagDetail(camera.position.distanceTo(controls.target) < 1.6);
  if (vision.enabled) { vision.uniforms.time.value += dt; const pr = renderer.getPixelRatio(); vision.uniforms.res.value.set(v.w * pr, v.h * pr); }
  if (xrayOn) { scene.overrideMaterial = xray; renderer.render(scene, camera); scene.overrideMaterial = null; } else if (thermal.on && (!uncOn || thermal.unc)) thermal.render(renderer, scene, camera, plant, col); else if (vision.enabled) composer.render(); else renderer.render(scene, camera);   // direct: the composer would tone-map white to grey
  renderer.setScissorTest(false);
  labelRenderer.render(scene, camera);

  const iv = insetView();
  const insetEl = $('inset');
  insetEl.querySelector('.hint').style.display = iv ? 'none' : '';
  if (iv) {
    const r = insetEl.getBoundingClientRect();
    if (r.width > 10 && r.height > 10) {
      insetCam.aspect = r.width / r.height; insetCam.updateProjectionMatrix();
      insetCam.position.copy(iv.pos); insetCam.lookAt(iv.tgt);
      const y = H - r.bottom;
      renderer.setScissorTest(true);
      renderer.setScissor(r.left, y, r.width, r.height);
      renderer.setViewport(r.left, y, r.width, r.height);
      renderer.setClearColor(LIGHT_UI ? 0xe9edf1 : 0x05080c, 1);
      renderer.clear();
      plant.jacket.visible = false; plant.jacketFull.visible = false; // always see the internals in the inspector
      plant.orientTo(insetCam);
      renderer.render(scene, insetCam);
      renderer.setScissorTest(false);
    }
  }

  uiTimer += dt;
  if (uiTimer > 0.25) {
    uiTimer = 0;
    $('simTime').textContent = fmtTime(col.t);
    renderInspector(); texDOM($('inspector'));
    renderAlarms();
    drawCharts();
    if ((twinTick = (twinTick + 1) % 4) === 0) { twinPanel.render(); renderMonitor(); scenarios.render(); }   // ~1 Hz
    void steadiness;
  }
}
animate();

window.addEventListener('resize', () => {
  camera.aspect = vp().w / vp().h; camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  labelRenderer.setSize(vp().w, vp().h);
  Object.assign(labelRenderer.domElement.style, { top: vp().top + 'px', left: vp().left + 'px' });
  composer.setSize(vp().w, vp().h);
  liftMath(document.body);
});
