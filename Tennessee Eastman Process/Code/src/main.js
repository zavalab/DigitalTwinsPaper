import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import katex from 'katex';
import { Plant, XMV, IDV, MEAS, COMP, MW, K, psat, KSCMH, GEO, PARAMS, SRC, PUB, NOISE_SD, SENSOR_AT, SENSOR_FAULTS } from './sim.js';
import { buildPlant, STREAM_COL, THERMAL_STOPS } from './scene.js';
import { runChecks } from './verify.js';
import { renderGuide } from './guide.js';
import INIT from './init.json';
import { Twin } from './twin.js';
import { initLabs } from './labs.js';
import { renderView, applyView, VIEW_LEGEND } from './views.js';
import { initCases } from './casepage.js';

const $ = (id) => document.getElementById(id);
const fx = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '–');
const plant = new Plant(INIT);
window.__plant = plant;
const BASE = new Plant(INIT); // frozen reference for "base" markers
const baseM = BASE.meas.slice();
const twin = new Twin(BASE);
plant.hooks.push((p, dt) => twin.step(p, dt));

// ---------------- renderer & scene ----------------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
$('viewport').appendChild(renderer.domElement);
const css = new CSS2DRenderer(); css.setSize(innerWidth, innerHeight);
Object.assign(css.domElement.style, { position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: 2, clipPath: 'inset(0 var(--rw) 0 0)' });
document.body.appendChild(css.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xf4f3f0);
scene.fog = new THREE.Fog(0xf4f3f0, 70, 140);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.add(new THREE.HemisphereLight(0xffffff, 0xd9d2c8, 0.9));
const sun = new THREE.DirectionalLight(0xffffff, 2.0); sun.position.set(-18, 34, 22); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -38, right: 38, top: 30, bottom: -30, near: 1, far: 100 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
scene.add(sun);

const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.1, 400);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.49; controls.minDistance = 4; controls.maxDistance = 110;
const P = buildPlant(scene);
P.focus.overview = { pos: new THREE.Vector3(-7.65, 40.5, 78), target: new THREE.Vector3(-3, 2.5, -1) };
P.focus.feeds = { pos: new THREE.Vector3(-12, 10, 16), target: new THREE.Vector3(-22, 1.5, 0) };
for (const [k, f] of Object.entries(P.focus)) if (k !== 'overview') f.pos.sub(f.target).multiplyScalar(1.45).add(f.target);
camera.position.copy(P.focus.overview.pos); controls.target.copy(P.focus.overview.target);
// shift view so the plant sits between the side panels
function viewOffset() {
  const lw = innerWidth > 820 ? parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--lw')) : 0;
  const rw = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--rw'));
  camera.setViewOffset(innerWidth, innerHeight, -(lw - rw) / 2 * 0.9, 0, innerWidth, innerHeight);
}
viewOffset();
const insetCam = new THREE.PerspectiveCamera(38, 1.6, 0.1, 200);

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight); css.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight; viewOffset(); camera.updateProjectionMatrix(); drawTrend();
});

// ---------------- state ----------------
const S = { run: true, speed: 60, pick: null, opts: { flows: true, cutaway: true, speed: 60, view: 'standard' }, spin: false, fly: null, lastEvents: -1, checks: null };

// ---------------- camera flights ----------------
function flyTo(key) {
  const f = P.focus[key]; if (!f) return;
  S.fly = { t: 0, p0: camera.position.clone(), t0: controls.target.clone(), p1: f.pos.clone(), t1: f.target.clone() };
  document.querySelectorAll('.sb-views button').forEach((b) => b.classList.toggle('on', b.dataset.view === key));
}
document.querySelectorAll('.sb-views button').forEach((b) => b.addEventListener('click', () => { flyTo(b.dataset.view); if (b.dataset.view !== 'overview' && b.dataset.view !== 'feeds') select(b.dataset.view); else select(null); }));

// ---------------- picking ----------------
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
const pickables = Object.values(P.pick);
function pickAt(ev) {
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hits = ray.intersectObjects(pickables, true);
  for (const h of hits) { let o = h.object; while (o && !o.userData.pick) o = o.parent; if (o && o.visible !== false) return o.userData.pick; }
  return null;
}
let down = null;
renderer.domElement.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
  const k = pickAt(e); select(k && k !== 'rack' ? k : null);
});
renderer.domElement.addEventListener('dblclick', (e) => { const k = pickAt(e); if (k && P.focus[k]) flyTo(k); });
let hoverT = 0;
renderer.domElement.addEventListener('pointermove', (e) => {
  const now = performance.now(); if (now - hoverT < 60) return; hoverT = now;
  const k = pickAt(e); const tip = $('hoverTip');
  if (k && P.pick[k]) { tip.hidden = false; tip.textContent = P.pick[k].userData.name; tip.style.left = e.clientX + 'px'; tip.style.top = e.clientY + 'px'; renderer.domElement.style.cursor = 'pointer'; }
  else { tip.hidden = true; renderer.domElement.style.cursor = ''; }
});
renderer.domElement.addEventListener('pointerleave', () => { $('hoverTip').hidden = true; });
document.addEventListener('click', (e) => { const l = e.target.closest('.eqlabel'); if (l && l.dataset.key) { select(l.dataset.key); flyTo(l.dataset.key); } });
function select(k) {
  S.pick = k;
  document.querySelectorAll('.eqlabel').forEach((l) => l.classList.toggle('sel', !!k && l.dataset.key === k));
  const card = document.querySelector('.insetcard');
  card.hidden = !k || !P.focus[k];
  if (k && P.pick[k]) $('inspTitle').textContent = P.pick[k].userData.name;
  renderInspector(true);
}

// ---------------- left panel: tabs ----------------
document.querySelectorAll('.ptabs').forEach((nav) => nav.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const g = nav.dataset.group;
  nav.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
  document.querySelectorAll(`.tabpage[data-group="${g}"]`).forEach((p) => (p.hidden = p.dataset.page !== b.dataset.tab));
  if (g === 'charts') { renderCharts(true); }
  if (g === 'lab') labs.draw(b.dataset.tab);
}));

// set-point sliders
const SPS = [
  [7, 'Production rate', 'm³/h', 16, 26, 0.05, 2], [8, 'Product G', 'mol %', 35, 70, 0.1, 1],
  [1, 'Reactor pressure', 'kPa', 2550, 2900, 1, 0], [2, 'Reactor level', '%', 55, 90, 0.5, 1],
  [0, 'Reactor temperature', '°C', 115, 128, 0.05, 2], [4, 'Separator level', '%', 25, 75, 0.5, 1],
  [5, 'Stripper level', '%', 25, 75, 0.5, 1], [6, 'Stripper temperature', '°C', 58, 75, 0.05, 2],
  [9, 'Reactor feed A', 'mol %', 28, 36, 0.05, 2], [10, 'Purge B', 'mol %', 8, 20, 0.05, 2],
];
$('spList').innerHTML = SPS.map(([k, n, u, lo, hi, st, d]) => `<div class="sp"><div class="top"><span class="nm"><span class="tg">${plant.ctrl[k].tag}</span>${n}</span><span class="val"><output id="sp_o${k}"></output> ${u}</span></div>
<input type="range" id="sp_${k}" min="${lo}" max="${hi}" step="${st}" aria-label="${n} set-point"><div class="pv" id="sp_pv${k}"></div></div>`).join('');
for (const [k, , , , , , d] of SPS) {
  const el = $('sp_' + k);
  el.value = plant.ctrl[k].sp; $('sp_o' + k).textContent = fx(plant.ctrl[k].sp, d);
  el.addEventListener('input', () => { $('sp_o' + k).textContent = fx(+el.value, d); });
  el.addEventListener('change', () => { plant.setSP(k, +el.value); markEvent(); });
}
function syncSP() { for (const [k, , , , , , d] of SPS) { const c = plant.ctrl[k]; const el = $('sp_' + k); if (document.activeElement !== el) { el.value = c.sp; $('sp_o' + k).textContent = fx(c.sp, d); } $('sp_pv' + k).textContent = `PV ${fx(plant.meas[c.pv], d)}${c.mode === 'MAN' ? ' · loop in MAN' : ''}${k === 3 ? ' · set by LC-101' : ''}`; } }
for (const [id, i] of [['xmv5', 4], ['xmv12', 11]]) {
  const el = $(id); el.value = plant.cmd[i]; $('o_' + id).textContent = fx(+el.value, 1);
  el.addEventListener('input', () => ($('o_' + id).textContent = fx(+el.value, 1)));
  el.addEventListener('change', () => { plant.setXMV(i, +el.value); markEvent(); });
}
const PRESETS = {
  base: () => { CTRL0.forEach((sp, k) => plant.ctrl[k].sp !== sp && plant.setSP(k, sp)); },
  prodDown: () => plant.setSP(7, CTRL0[7] * 0.85),
  prodUp: () => plant.setSP(7, CTRL0[7] * 1.08),
  gh6040: () => plant.setSP(8, 60),
  gh4060: () => plant.setSP(8, 40),
  pLow: () => plant.setSP(1, CTRL0[1] - 100),
};
const CTRL0 = plant.ctrl.map((c) => c.sp);
document.querySelectorAll('[data-preset]').forEach((b) => b.addEventListener('click', () => { PRESETS[b.dataset.preset](); syncSP(); markEvent(); }));

// loops
function renderLoops() {
  $('loopList').innerHTML = plant.ctrl.map((c, k) => {
    const tgt = c.casc != null ? `→ ${plant.ctrl[c.casc].tag} SP` : `→ ${XMV[c.mv].tag}`;
    return `<div class="loop${c.disabled ? ' off' : ''}" data-k="${k}"><div class="lh"><b>${c.tag}</b><span>${c.name}${c.disabled ? ' · not used in structure ' + plant.structure : ''}${c.useSoft ? ' · soft sensor PV' : ''}</span><button class="mode ${c.mode === 'AUTO' ? 'auto' : 'man'}" data-k="${k}">${c.mode === 'AUTO' ? 'AUTO' : 'MAN'}</button></div>
    <div class="lv"><div>PV<b id="lp${k}">–</b></div><div>SP<b id="ls${k}">–</b></div><div>OUT ${tgt}<b id="lo${k}">–</b></div></div>
    <div class="obar"><i id="lb${k}"></i></div>
    ${c.mode === 'MAN' && c.casc == null ? `<input type="range" min="0" max="100" step="0.5" value="${plant.cmd[c.mv].toFixed(1)}" data-man="${c.mv}" aria-label="${c.tag} output">` : ''}
    <div class="tune">K<sub>c</sub><input type="number" step="any" value="${c.kc}" data-kc="${k}" aria-label="${c.tag} gain"> τ<sub>I</sub><input type="number" step="any" value="${c.ti}" data-ti="${k}" aria-label="${c.tag} integral time">h · IAE <b id="li${k}">–</b></div></div>`;
  }).join('');
}
$('loopList').addEventListener('click', (e) => {
  const b = e.target.closest('button.mode'); if (!b) return;
  const k = +b.dataset.k; plant.setMode(k, plant.ctrl[k].mode === 'AUTO' ? 'MAN' : 'AUTO'); renderLoops(); markEvent();
});
$('loopList').addEventListener('change', (e) => {
  const d = e.target.dataset; if (d.man != null) { plant.setXMV(+d.man, +e.target.value); markEvent(); }
  for (const [key, nm] of [['kc', 'Kc'], ['ti', 'τI']]) if (d[key] != null) { const c = plant.ctrl[+d[key]], v = +e.target.value; if (v > 0) { plant.log(`${c.tag} ${nm} ${c[key]} → ${v}`, 'sp'); c[key] = v; c.e1 = null; markEvent(); } else e.target.value = c[key]; }
});
function syncLoops() {
  plant.ctrl.forEach((c, k) => {
    const d = c.unit === 'kPa' ? 0 : 2;
    $('lp' + k).textContent = fx(plant.meas[c.pv], d); $('ls' + k).textContent = fx(c.sp, d);
    const o = c.casc != null ? c.out : plant.cmd[c.mv];
    $('lo' + k).textContent = c.casc != null ? fx(o, 2) + ' °C' : fx(o, 1) + ' %';
    $('li' + k).textContent = fx(c.iae, 2);
    $('lb' + k).style.width = (c.casc != null ? (o - c.olo) / (c.ohi - c.olo) * 100 : o) + '%';
  });
}
renderLoops();

// faults
$('idvList').innerHTML = IDV.map((d) => `<label class="idv" id="idvrow${d.id}"><input type="checkbox" data-idv="${d.id}"><span class="in"><span class="id">IDV(${d.id})</span>${d.name} <span class="ty">${d.type}</span></span></label>`).join('');
$('idvList').addEventListener('change', (e) => { const i = +e.target.dataset.idv; if (!i) return; plant.setIDV(i, e.target.checked); $('idvrow' + i).classList.toggle('on', e.target.checked); markEvent(); });
$('btnClearIdv').addEventListener('click', () => { for (let i = 1; i <= 15; i++) if (plant.idv[i]) plant.setIDV(i, false); document.querySelectorAll('[data-idv]').forEach((c) => { c.checked = false; }); document.querySelectorAll('.idv').forEach((r) => r.classList.remove('on')); markEvent(); });

// sensors & network
const SF_IDX = [...Array(22).keys(), 22, 29, 39];
$('sfSensor').innerHTML = SF_IDX.map((i) => `<option value="${i}">${MEAS[i][0]} · ${MEAS[i][1]}</option>`).join('');
const sfUnit = () => { const i = +$('sfSensor').value, t = $('sfType').value; $('sfUnit').textContent = t === 'bias' ? `(${MEAS[i][2]})` : t === 'drift' ? `(${MEAS[i][2]}/h)` : ''; $('sfMag').disabled = t === 'stuck' || t === 'zero'; };
$('sfSensor').addEventListener('change', sfUnit); $('sfType').addEventListener('change', sfUnit); sfUnit();
function renderSF() {
  const ks = Object.keys(plant.sfault);
  $('sfList').innerHTML = ks.length ? 'Faulty: ' + ks.map((k) => { const f = plant.sfault[k]; return `<b>${MEAS[k][0]}</b> ${SENSOR_FAULTS[f.type]}${f.type === 'bias' || f.type === 'drift' ? ' ' + f.mag : ''}`; }).join(' · ') : 'All sensors healthy.';
}
$('sfApply').addEventListener('click', () => { plant.setSensorFault(+$('sfSensor').value, $('sfType').value, +$('sfMag').value || 0); renderSF(); markEvent(); });
$('sfClear').addEventListener('click', () => { for (const k of Object.keys(plant.sfault)) plant.setSensorFault(+k, 'none'); renderSF(); markEvent(); });
for (const id of ['netDelay', 'netLoss']) {
  $(id).addEventListener('input', () => ($('o_' + id).textContent = $(id).value));
  $(id).addEventListener('change', () => { plant.setNet(+$('netDelay').value, +$('netLoss').value / 100); markEvent(); });
}
function renderNet() {
  const N = plant.net;
  $('netStat').textContent = !N.delay && !N.loss ? 'Ideal network: every measurement arrives at once.' : `Control system acts on data ${fx(N.age, 0)} s old · ${N.sent ? fx(100 * N.lost / N.sent, 1) : '0'} % of ${N.sent} packets lost.`;
}
renderSF();

// view options
const optMap = { optEst: (v) => document.body.classList.toggle('noest', !v), optFlows: (v) => (S.opts.flows = v), optCut: (v) => (S.opts.cutaway = v), optTags: (v) => document.body.classList.toggle('notags', !v), optValves: (v) => document.body.classList.toggle('novalves', !v), optLabels: (v) => document.body.classList.toggle('nolabels', !v), optSpin: (v) => (S.spin = v) };
for (const id in optMap) $(id).addEventListener('change', (e) => optMap[id](e.target.checked));
const hex = (c) => '#' + c.toString(16).padStart(6, '0');
// view modes: standard, thermal (modeled temperatures), information (data flows of the control loops)
const hexs = (c) => '#' + c.toString(16).padStart(6, '0');
const LEGEND = {
  standard: 'The equipment at true scale for the modeled volumes; liquid surfaces sit where the modeled holdups put them; flows are animated at the modeled rates.',
  thermal: `<div class="tlegend">${THERMAL_STOPS.map(([, c]) => `<i style="background:${hexs(c)}"></i>`).join('')}</div><div class="tlegend-l">${THERMAL_STOPS.map(([t]) => `<span>${t}</span>`).join('')}</div>Vessels, liquids and streams coloured by the modeled temperature (°C). Grey parts have no temperature in the model (steam, product receiver).`,
  ...VIEW_LEGEND,                                                        // cv, xray
  info: 'Each control loop as data: <b style="color:#c5050c">red</b> chevrons carry the measurement from its transmitter to the control room, <b>dark</b> chevrons carry the command to the valve. Network latency slows them, packet loss fades them, a faulty sensor turns its line <b style="color:#b25e00">amber</b>, and a loop in MAN goes pale. Set faults under Faults → Sensors &amp; network.',
};
function setView(mode) {
  S.opts.view = mode;
  document.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
  $('viewLegend').innerHTML = LEGEND[mode];
  applyView(mode); $('btnNet').classList.toggle('on', mode === 'info');
}
document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.mode)));
setView('standard');
$('legend').innerHTML = [['gas', 'Process gas (streams 6, 7, 8, 5)'], ['feed', 'Fresh feeds A, D, E, A&C'], ['liquid', 'Liquid (separator → stripper → product)'], ['purge', 'Purge to flare'], ['cw', 'Cooling water'], ['steam', 'LP steam']].map(([k, t]) => `<span><i style="background:${hex(STREAM_COL[k])}"></i>${t}</span>`).join('');

// ---------------- top bar ----------------
$('btnPlay').addEventListener('click', () => togglePlay());
function togglePlay() { S.run = !S.run; $('btnPlay').textContent = S.run ? '❚❚' : '▶'; $('runState').textContent = S.run ? '● running' : '❚❚ paused'; }
$('speed').addEventListener('change', (e) => { S.speed = +e.target.value; S.opts.speed = S.speed; });
$('btnReset').addEventListener('click', () => resetPlant());
$('btnFF').addEventListener('click', () => {
  $('busy').hidden = false;
  setTimeout(() => { plant.advance(3600); $('busy').hidden = true; refreshAll(); }, 30);
});
function resetPlant() {
  plant.reset(); document.querySelectorAll('[data-idv]').forEach((c) => (c.checked = false)); document.querySelectorAll('.idv').forEach((r) => r.classList.remove('on'));
  $('trip').hidden = true; plant.log('Plant restarted from base-case steady state', 'ok');
  $('netDelay').value = 0; $('netLoss').value = 0; $('o_netDelay').textContent = '0'; $('o_netLoss').textContent = '0'; renderSF(); renderNet();
  twin.reset(); twin.opts.inferential = 'off'; const hi = document.getElementById('hyInf'); if (hi) hi.value = 'off'; labs.sync(); syncSP(); renderLoops(); refreshAll();
  $('xmv5').value = plant.cmd[4]; $('xmv12').value = plant.cmd[11];
}
$('btnTripReset').addEventListener('click', resetPlant);
$('btnTripClose').addEventListener('click', () => ($('trip').hidden = true));
addEventListener('keydown', (e) => {
  if (e.target.matches('input,select,textarea')) return;
  if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
  if (e.key === 'e' || e.key === 'E') toggleEq();
  if (e.key === 'l' || e.key === 'L') toggleLab();
  if (e.key === 'g' || e.key === 'G') toggleGuide();
  if (e.key === 'Escape') { if (!$('guidePanel').hidden) toggleGuide(false); else if (!$('labPanel').hidden) toggleLab(false); else if (!$('eqPanel').hidden) toggleEq(false); else { select(null); flyTo('overview'); } }
});
function fmtTime(h) { const s = Math.floor(h * 3600); const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60; return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`; }

function renderAlarms() {
  const A = plant.alarmList || [];
  $('alarms').innerHTML = A.length ? A.slice(0, 4).map((a) => `<span class="alm ${a.sev}">${a.txt}</span>`).join('') + (A.length > 4 ? `<span class="alm">+${A.length - 4}</span>` : '') : '<span class="alm ok">✓ No alarms</span>';
  const act = plant.idv.map((v, i) => (v ? i : 0)).filter(Boolean);
  const g = plant.ctrl[8].sp;
  $('modeTxt').textContent = `${act.length ? 'IDV(' + act.join(',') + ') active · ' : ''}G/H set-point ${fx(g, 0)}/${fx(100 - g, 0)} · ${fx(plant.ctrl[7].sp, 1)} m³/h`;
}

// ---------------- economics (Downs & Vogel cost function) ----------------
const COST = [2.206, 0, 6.177, 22.06, 14.56, 17.89, 30.44, 22.94];
function opCost(plant = window.__plant) {
  const c = plant.c; const purge = c.F9; const nC = plant.cl.reduce((s, x) => s + x, 0);
  const purgeCost = purge * c.yS.reduce((s, y, i) => s + y * COST[i], 0);
  const prodLoss = c.F11 * [3, 4, 5].reduce((s, i) => s + (plant.cl[i] / Math.max(nC, 1e-9)) * COST[i], 0);
  const comp = 0.0536 * c.W, steam = 0.0318 * c.steam;
  return { total: purgeCost + prodLoss + comp + steam, purgeCost, prodLoss, comp, steam };
}

// ---------------- inspector ----------------
const gauge = (lbl, val, txt, frac, warn, bad, mark) => `<div class="gauge"><div class="lbl"><span>${lbl}</span><b>${txt}</b></div><div class="bar"><i class="${frac > bad ? 'bad' : frac > warn ? 'warn' : ''}" style="width:${Math.max(0, Math.min(100, frac * 100))}%"></i>${mark != null ? `<em style="left:${mark * 100}%"></em>` : ''}</div></div>`;
const kv = (rows) => `<div class="kv">${rows.map((r) => (r.length === 1 ? `<div class="grp">${r[0]}</div>` : `<div class="k">${r[0]}</div><div class="v">${r[1]}</div>`)).join('')}</div>`;
const comp = (title, x, base, idx = [0, 1, 2, 3, 4, 5, 6, 7], scale = 1) => `<h4>${title}</h4><div class="compbars">${idx.map((i) => { const v = x[i] * scale; const b = base ? base[i] * scale : null; return `<b>${COMP[i]}</b><div class="cb"><i style="width:${Math.min(100, v)}%"></i>${b != null ? `<em style="left:${Math.min(100, b)}%"></em>` : ''}</div><span>${fx(v, 2)}</span>`; }).join('')}</div>`;
const baseC = BASE.c;
let inspT = 0;
function renderInspector(force) {
  const now = performance.now(); if (!force && now - inspT < 350) return; inspT = now;
  const p = plant, c = p.c, m = p.meas, k = S.pick; let h = '';
  if (!k) {
    const oc = opCost();
    h = `<h3>Plant overview <small>· base case = Downs &amp; Vogel (1993) Mode 1</small></h3>
    <div class="kpis">
      <div class="kpi hl"><div class="l">Production</div><div class="v">${fx(m[16], 2)} <small>m³/h</small></div><div class="l2">${fx(c.prodKgh / 1000, 2)} t/h G + H</div></div>
      <div class="kpi"><div class="l">Product G / H</div><div class="v">${fx(m[39], 1)}<small> / ${fx(m[40], 1)} %</small></div><div class="l2">analyzer, 15 min delay</div></div>
      <div class="kpi"><div class="l">Operating cost</div><div class="v">$${fx(oc.total, 1)}<small> /h</small></div><div class="l2">${fx(oc.total / Math.max(0.1, c.prodKgh / 1000), 2)} $/t product</div></div>
      <div class="kpi"><div class="l">Reactor</div><div class="v">${fx(m[6], 0)}<small> kPa</small></div><div class="l2">${fx(m[8], 1)} °C · level ${fx(m[7], 0)} %</div></div>
    </div>
    ${gauge('Reactor pressure vs 3000 kPa trip', m[6], fx(m[6], 0) + ' kPa', (m[6] - 2400) / 600, 0.82, 0.92, (2705 - 2400) / 600)}
    ${gauge('Reactor liquid (2–24 m³ trip band)', c.VLR, fx(c.VLR, 1) + ' m³', (c.VLR - 2) / 22, 0.85, 0.95)}
    ${gauge('Separator liquid (1–12 m³)', c.VLS, fx(c.VLS, 1) + ' m³', (c.VLS - 1) / 11, 0.85, 0.95)}
    ${gauge('Stripper liquid (1–8 m³)', c.VLC, fx(c.VLC, 1) + ' m³', (c.VLC - 1) / 7, 0.85, 0.95)}
    ${kv([['Cost breakdown'], ['Purge losses', '$' + fx(oc.purgeCost, 1) + ' /h'], ['D, E, F lost in product', '$' + fx(oc.prodLoss, 1) + ' /h'], ['Compressor power', '$' + fx(oc.comp, 1) + ' /h'], ['Stripper steam', '$' + fx(oc.steam, 1) + ' /h']])}
    <div class="note">Click any unit in the 3D view to inspect it. Trends below follow every set-point change and disturbance.</div>`;
  } else if (k === 'reactor') {
    const r = c.r;
    h = `${gauge('Pressure (trip 3000 kPa)', m[6], fx(m[6], 1) + ' kPa', (m[6] - 2400) / 600, 0.82, 0.92, (p.ctrl[1].sp - 2400) / 600)}
    ${gauge('Level', m[7], fx(m[7], 1) + ' %', m[7] / 100, 0.9, 0.97, p.ctrl[2].sp / 100)}
    ${gauge('Temperature (trip 175 °C)', m[8], fx(m[8], 2) + ' °C', (m[8] - 90) / 85, 0.6, 0.8, (p.ctrl[0].sp - 90) / 85)}
    ${kv([['Reactions (kmol/h)'], ['① A+C+D → G', fx(r[0], 1)], ['② A+C+E → H', fx(r[1], 1)], ['③ A+E → F', fx(r[2], 2)], ['④ 3D → 2F', fx(r[3], 2)], ['Heat released', fx(c.Qrxn / 3600, 2) + ' MW'],
      ['Cooling coil'], ['CW flow (XMV10)', fx(c.FcwR, 1) + ' m³/h · ' + fx(p.valve[9], 1) + ' %'], ['CW in / out', fx(c.D.TcwR, 1) + ' / ' + fx(c.TcwRout, 1) + ' °C'], ['Duty', fx(c.Qcw / 3600, 2) + ' MW'], ['Agitator', fx(p.valve[11], 0) + ' %'],
      ['Twin estimates (±1σ scatter)'], ['Catalyst activity α̂', fx(twin.alpha, 3) + ' ± ' + pm(twin.sAlpha, 3)], ['Coil UA vs clean', fx(twin.ua * 100, 1) + ' ± ' + pm(twin.sUa * 100, 1) + ' %'], ['UA if CW inlet off by 1 °C', (Number.isFinite(twin.uaSens) ? fx(Math.abs(twin.uaSens), 1) : '–') + ' % shift'],
      ['Holdup'], ['Vapour space', fx(c.VvR, 1) + ' m³'], ['Liquid', fx(c.VLR, 1) + ' m³'], ['Feed / effluent', fx(c.F6, 0) + ' / ' + fx(c.F7, 0) + ' kmol/h']])}
    ${comp('Vapour (mol %) <small>│ = base</small>', c.yR.map((y) => y * 100), baseC.yR.map((y) => y * 100))}
    ${comp('Liquid (mol %)', c.xR.map((y) => y * 100), baseC.xR.map((y) => y * 100), [3, 4, 5, 6, 7])}`;
  } else if (k === 'condenser') {
    h = `${kv([['Process side'], ['Inlet (stream 7)', fx(c.F7, 0) + ' kmol/h'], ['Outlet temperature', fx(p.TS, 2) + ' °C'], ['Condensed', fx(c.Lcond, 1) + ' kmol/h'], ['Vapour fraction β', fx(c.fl.beta, 3)],
      ['Cooling water'], ['Flow (XMV11)', fx(c.FcwC, 1) + ' m³/h · ' + fx(p.valve[10], 1) + ' %'], ['In / out', fx(c.D.TcwC, 1) + ' / ' + fx(c.TcwCout, 1) + ' °C'], ['Duty', fx(c.Qcond / 3600, 2) + ' MW']])}
    <div class="note">TC-102 holds the separator temperature with condenser cooling water. Its set-point is trimmed by the reactor level controller LC-101: a warmer separator recycles more G and H vapour, which condenses in the reactor.</div>`;
  } else if (k === 'separator') {
    h = `${gauge('Level', m[11], fx(m[11], 1) + ' %', m[11] / 100, 0.85, 0.95, p.ctrl[4].sp / 100)}
    ${kv([['State'], ['Pressure', fx(m[12], 1) + ' kPa'], ['Temperature', fx(m[10], 2) + ' °C (SP ' + fx(p.ctrl[3].sp, 2) + ')'], ['Liquid holdup', fx(c.VLS, 2) + ' m³'],
      ['Flows'], ['Vapour to compressor', fx(c.Fcomp, 0) + ' kmol/h'], ['Purge', fx(c.F9, 2) + ' kmol/h'], ['Underflow (XMV7)', fx(c.Q10, 2) + ' m³/h']])}
    ${comp('Vapour (mol %)', c.yS.map((y) => y * 100), baseC.yS.map((y) => y * 100))}
    ${comp('Liquid (mol %)', c.xS.map((y) => y * 100), baseC.xS.map((y) => y * 100), [3, 4, 5, 6, 7])}`;
  } else if (k === 'compressor') {
    h = `${gauge('Compressor work', m[19], fx(m[19], 1) + ' kW', m[19] / 500, 0.85, 0.95, 341.4 / 500)}
    ${kv([['Duty'], ['Suction flow', fx(c.Fcomp, 0) + ' kmol/h'], ['Net recycle (stream 8)', fx(m[4], 2) + ' kscmh'], ['Recycled via bypass', fx(c.Fcomp - c.F8, 0) + ' kmol/h'], ['Recycle valve (XMV5)', fx(p.valve[4], 1) + ' %'], ['Head (P_R − P_S)', fx(c.head, 1) + ' kPa'], ['Discharge temperature', fx(c.Trec, 1) + ' °C']])}
    <div class="note">Opening the recycle valve wastes compressor work: the gas loops back to suction. The base case keeps it at 22 %.</div>`;
  } else if (k === 'stripper') {
    h = `${gauge('Level', m[14], fx(m[14], 1) + ' %', m[14] / 100, 0.85, 0.95, p.ctrl[5].sp / 100)}
    ${kv([['State'], ['Ideal stages N (Kremser)', String(K.NS)], ['Pressure', fx(m[15], 1) + ' kPa'], ['Temperature', fx(m[17], 2) + ' °C'], ['Steam (XMV9)', fx(m[18], 1) + ' kg/h'],
      ['Stripping (fraction overhead)'], ...[3, 4, 5, 6, 7].map((i) => [COMP[i], fx(c.phi[i] * 100, 1) + ' %']),
      ['Flows'], ['Feed (stream 10)', fx(c.Q10, 2) + ' m³/h'], ['Stripping gas (stream 4)', fx(c.F4, 0) + ' kmol/h'], ['Product (stream 11)', fx(c.Q11, 2) + ' m³/h']])}
    ${comp('Product (mol %, D–H basis)', [0, 0, 0, ...c.prodAn], [0, 0, 0, ...baseC.prodAn], [3, 4, 5, 6, 7])}`;
  } else if (k === 'purge') {
    const oc = opCost();
    h = `${kv([['Purge (stream 9)'], ['Flow', fx(m[9], 4) + ' kscmh · ' + fx(c.F9, 2) + ' kmol/h'], ['Valve (XMV6)', fx(p.valve[5], 1) + ' %'], ['Value lost', '$' + fx(oc.purgeCost, 1) + ' /h']])}
    ${comp('Purge analyzer (mol %, 6 min)', p.anPurge, baseM.slice(28, 36))}
    <div class="note">The purge is the only exit for inert B and by-product F. AC-130 trims it to hold B at its set-point; every kmol purged also loses valuable A, C, G and H.</div>`;
  } else if (k === 'product') {
    h = `${kv([['Product (stream 11)'], ['Flow', fx(m[16], 2) + ' m³/h'], ['Mass', fx(c.prodKgh, 0) + ' kg/h'], ['G : H (mass)', fx(c.prodAn[3] * MW[6] / (c.prodAn[4] * MW[7]), 3)]])}
    ${comp('Product analyzer (mol %, 15 min)', [0, 0, 0, ...p.anProd], [0, 0, 0, ...baseM.slice(36, 41)], [3, 4, 5, 6, 7])}
    <div class="note">The tank T-201 is outside the TE flowsheet and is not modeled: it fills with stream 11 and is shown emptied every 60 m³. Its ${fx(p.prodVol % 60, 1)} m³ is the product made since the last emptying.</div>`;
  } else if (k === 'header') {
    h = `${kv([['Stream 6 to reactor'], ['Total', fx(m[5], 2) + ' kscmh · ' + fx(c.F6, 0) + ' kmol/h'], ['Temperature', fx(c.Tfeed, 1) + ' °C'], ['Recycle share', fx(c.F8 / c.F6 * 100, 1) + ' %']])}
    ${comp('Feed analyzer (mol %, 6 min)', p.anFeed, baseM.slice(22, 28), [0, 1, 2, 3, 4, 5])}`;
  } else if (k.startsWith('feed')) {
    const i = { feedA: [0, 2, 'Stream 1 · A, 99.99 %'], feedD: [1, 0, 'Stream 2 · D, 99.99 %'], feedE: [2, 1, 'Stream 3 · E, 99.99 %'], feedC: [3, 3, 'Stream 4 · A 48.5 % / B 0.5 % / C 51 %'] }[k];
    const loop = p.ctrl.find((cc) => cc.mv === i[1]);
    h = `${kv([['Feed'], ['Composition', i[2]], ['Flow', fx(m[i[0]], i[0] === 1 || i[0] === 2 ? 0 : 4) + ' ' + MEAS[i[0]][2]], ['Valve ' + XMV[i[1]].tag, fx(p.valve[i[1]], 1) + ' %'], ['Base flow', fx(baseM[i[0]], i[0] === 1 || i[0] === 2 ? 0 : 4)], ['Adjusted by', loop ? `${loop.tag} (${loop.name})` : 'hand']])}
    <div class="note">${k === 'feedA' ? 'IDV(6) cuts this feed: A starves, unreacted C builds up and the reactor pressure climbs to the 3000 kPa trip.' : k === 'feedC' ? 'Stream 4 strips the separator liquid in C-101 before it reaches the reactor. IDV(1), (2), (7) and (8) act here.' : 'Liquid feed, vaporised into the reactor feed header.'}</div>`;
  } else if (k === 'ct') {
    h = kv([['Cooling water'], ['Reactor CW supply', fx(c.D.TcwR, 1) + ' °C'], ['Condenser CW supply', fx(c.D.TcwC, 1) + ' °C'], ['Total CW', fx(c.FcwR + c.FcwC, 0) + ' m³/h']]) + '<div class="note">The tower itself is not modeled: the model supplies cooling water at the inlet temperatures above. IDV(4), (5), (11) and (12) change them.</div>';
  } else if (k === 'control') {
    const N = p.net;
    h = kv([['Network'], ['Latency', fx(N.delay, 0) + ' s'], ['Packets lost', N.sent ? fx(100 * N.lost / N.sent, 1) + ' %' : '0 %'], ['Age of data in the DCS', fx(N.age, 0) + ' s'], ['Faulty sensors', String(Object.keys(p.sfault).length)], ['Loops'], ...p.ctrl.map((cc) => [cc.tag + ' ' + cc.name, cc.mode])]) + '<div class="note">Controllers, alarms and the twin\'s estimators act on the data that reach the control room. The shutdown interlocks are separate and read the plant directly.</div>';
  }
  $('inspector').innerHTML = h;
}

// ---------------- charts ----------------
const GROUPS = {
  reactor: [['Reactor pressure', (h) => h.m[6], 'kPa', 0, 1], ['Reactor temperature', (h) => h.m[8], '°C', 2, 0], ['Reactor level', (h) => h.m[7], '%', 1, 2], ['Reactor CW out', (h) => h.m[20], '°C', 2]],
  sepstrip: [['Separator temperature', (h) => h.m[10], '°C', 2, 3], ['Separator level', (h) => h.m[11], '%', 1, 4], ['Stripper level', (h) => h.m[14], '%', 1, 5], ['Stripper temperature', (h) => h.m[17], '°C', 2, 6]],
  product: [['Production (stream 11)', (h) => h.m[16], 'm³/h', 2, 7], ['Product G', (h) => h.m[39], 'mol %', 2, 8], ['Product H', (h) => h.m[40], 'mol %', 2], ['Product E', (h) => h.m[38], 'mol %', 3]],
  feeds: [['A feed', (h) => h.m[0], 'kscmh', 4], ['D feed', (h) => h.m[1], 'kg/h', 0], ['E feed', (h) => h.m[2], 'kg/h', 0], ['A & C feed', (h) => h.m[3], 'kscmh', 3]],
  gasloop: [['Recycle flow', (h) => h.m[4], 'kscmh', 2], ['Purge rate', (h) => h.m[9], 'kscmh', 4], ['Purge B', (h) => h.m[29], 'mol %', 2, 10], ['Compressor work', (h) => h.m[19], 'kW', 1]],
  valves: [['XMV10 reactor CW', (h) => h.v[9], '%', 1], ['XMV4 A & C feed', (h) => h.v[3], '%', 1], ['XMV6 purge', (h) => h.v[5], '%', 1], ['XMV11 condenser CW', (h) => h.v[10], '%', 1]],
  cost: [['Operating cost', (h) => h.cost, '$/h', 1], ['G reaction r₁', (h) => h.r[0], 'kmol/h', 1], ['H reaction r₂', (h) => h.r[1], 'kmol/h', 1], ['By-product F (r₃+r₄)', (h) => h.r[2] + h.r[3], 'kmol/h', 2]],
};
const evMarks = [];
function markEvent() { evMarks.push({ t: plant.t, n: evMarks.length + 1 }); renderEvents(); drawTrend(); }
function drawTrend() {
  const cv = $('chTrend'); if (!cv || cv.offsetParent === null) return;
  const dpr = Math.min(2, devicePixelRatio || 1), W = cv.clientWidth, H = cv.clientHeight;
  if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  const grp = GROUPS[$('trendKey').value], win = +$('trendWin').value;
  const fc = S.fc && S.fc.t0 <= plant.t + 1e-9 && plant.t < S.fc.t0 + 2 ? S.fc : null;
  const tNow = plant.t, t1 = fc ? S.fc.t0 + 2 : tNow, t0 = Math.max(0, tNow - win), hs = plant.hist.filter((h) => h.t >= t0);
  const n = grp.length, sh = H / n, padL = 8, padR = 8;
  g.font = '600 11px "Red Hat Text", system-ui, sans-serif';
  grp.forEach(([name, f, unit, d, spk], i) => {
    const y0 = i * sh + 18, y1 = (i + 1) * sh - 8;
    const vals = hs.map(f).filter(Number.isFinite);
    const fvals = fc ? fc.hist.map(f).filter(Number.isFinite) : [];
    let lo = Math.min(...vals, ...fvals), hi = Math.max(...vals, ...fvals);
    if (spk != null) { lo = Math.min(lo, plant.ctrl[spk].sp); hi = Math.max(hi, plant.ctrl[spk].sp); }
    { const mid = (hi + lo) / 2, ms = Math.max(Math.abs(mid) * 0.006, 0.05); if (!(hi - lo >= ms)) { lo = mid - ms / 2; hi = mid + ms / 2; } } const pad = (hi - lo) * 0.12; lo -= pad; hi += pad;
    const X = (t) => padL + (t - t0) / Math.max(1e-6, t1 - t0 || win) * (W - padL - padR);
    const Y = (v) => y1 - (v - lo) / (hi - lo) * (y1 - y0);
    g.fillStyle = i % 2 ? '#f7f6f3' : '#ffffff'; g.fillRect(0, i * sh, W, sh);
    g.strokeStyle = '#2827281a'; g.beginPath(); g.moveTo(0, (i + 1) * sh - 0.5); g.lineTo(W, (i + 1) * sh - 0.5); g.stroke();
    // event markers
    g.strokeStyle = '#9b000055'; g.setLineDash([2, 3]);
    for (const e of evMarks) if (e.t >= t0) { const x = X(e.t); g.beginPath(); g.moveTo(x, y0 - 6); g.lineTo(x, y1); g.stroke(); }
    g.setLineDash([]);
    if (spk != null) { const sp = plant.ctrl[spk].sp; g.strokeStyle = '#282728aa'; g.setLineDash([5, 4]); g.beginPath(); g.moveTo(padL, Y(sp)); g.lineTo(W - padR, Y(sp)); g.stroke(); g.setLineDash([]); }
    g.strokeStyle = '#c5050c'; g.lineWidth = 1.6; g.beginPath();
    hs.forEach((h, j) => { const v = f(h); if (!Number.isFinite(v)) return; const x = X(h.t), y = Y(v); j ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke(); g.lineWidth = 1;
    if (fc) {
      const fv = fc.hist.map(f).filter(Number.isFinite);
      if (fv.length) { /* widen range for forecast */ }
      g.fillStyle = '#c5050c0d'; g.fillRect(X(tNow), y0 - 6, X(t1) - X(tNow), y1 - y0 + 6);
      g.strokeStyle = '#c5050c'; g.setLineDash([4, 3]); g.lineWidth = 1.4; g.beginPath();
      fc.hist.forEach((h, j) => { const v = f(h); if (!Number.isFinite(v)) return; const x = X(h.t), y = Math.max(y0 - 6, Math.min(y1 + 4, Y(v))); j ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke(); g.setLineDash([]); g.lineWidth = 1;
      if (i === 0) { g.fillStyle = '#9b0000'; g.font = '600 10px "Red Hat Text",sans-serif'; g.textAlign = 'left'; g.fillText(fc.tripped ? 'forecast: TRIP ahead' : 'forecast', X(tNow) + 4, y0 + 2); g.font = '600 11px "Red Hat Text", system-ui, sans-serif'; }
    }
    const cur = vals.length ? vals[vals.length - 1] : NaN;
    g.fillStyle = '#282728'; g.textAlign = 'left'; g.fillText(name, padL, i * sh + 13);
    g.textAlign = 'right'; g.fillStyle = '#c5050c'; g.fillText(`${fx(cur, d)} ${unit}`, W - padR, i * sh + 13);
    g.fillStyle = '#646569'; g.font = '500 10px "Red Hat Mono", monospace';
    g.fillText(fx(hi - pad, d), W - padR, y0 + 9); g.fillText(fx(lo + pad, d), W - padR, y1 - 1);
    g.font = '600 11px "Red Hat Text", system-ui, sans-serif';
  });
  g.fillStyle = '#646569'; g.font = '500 10px "Red Hat Mono", monospace'; g.textAlign = 'left';
  g.fillText(fmtTime(t0).slice(0, 5), padL, H - 1); g.textAlign = 'right'; g.fillText(fmtTime(t1).slice(0, 5), W - padR, H - 1);
}
$('btnFc').addEventListener('click', () => {
  const q = plant.clone(); q.tripped = null; q.advance(2 * 3600);
  for (const h of q.hist) h.cost = NaN;
  S.fc = { t0: plant.t, hist: q.hist, tripped: q.tripped }; plant.log(`Twin forecast 2 h ahead${q.tripped ? ' — predicts trip: ' + q.tripped : ''}`, q.tripped ? 'bad' : 'info'); drawTrend();
});
$('trendKey').addEventListener('change', drawTrend); $('trendWin').addEventListener('change', drawTrend);
function renderEvents() {
  if (S.lastEvents === plant.events.length && plant.events[0] === S.lastEv0) return;
  S.lastEvents = plant.events.length; S.lastEv0 = plant.events[0];
  $('eventLog').innerHTML = plant.events.slice(0, 120).map((e) => `<li class="${e.kind}"><b>${fmtTime(e.t)}</b><span>${e.msg}</span></li>`).join('') || '<li><span>No events yet.</span></li>';
}
function renderCharts(force) {
  const tab = document.querySelector('.ptabs[data-group="charts"] button.on').dataset.tab;
  if (tab === 'trends') drawTrend();
  else if (tab === 'events') renderEvents();
  else if (tab === 'comp') {
    $('compView').innerHTML = comp('Reactor feed · XMEAS 23–28', plant.anFeed, baseM.slice(22, 28), [0, 1, 2, 3, 4, 5]) +
      comp('Purge · XMEAS 29–36', plant.anPurge, baseM.slice(28, 36)) +
      comp('Product · XMEAS 37–41', [0, 0, 0, ...plant.anProd], [0, 0, 0, ...baseM.slice(36, 41)], [3, 4, 5, 6, 7]) +
      '<div class="note">Sampled analyzers: feed and purge every 6 min, product every 15 min, each reporting one sample late. │ marks the base case.</div>';
  } else if (tab === 'valves') {
    $('valveView').innerHTML = XMV.map((x, i) => { const man = plant.ctrl.find((c) => c.mv === i && c.mode === 'MAN') || (![0, 1, 2, 3, 5, 6, 7, 8, 9, 10].includes(i)); return `<div class="vrow"><span>${x.tag} ${x.name}${man ? '<span class="man">MAN</span>' : ''}</span><div class="vb"><i style="width:${plant.valve[i]}%"></i><em style="left:${x.base}%"></em></div><span>${fx(plant.valve[i], 1)}</span></div>`; }).join('') + '<div class="note">│ marks the Downs &amp; Vogel base-case position.</div>';
  }
}

// ---------------- equations ----------------
function toggleEq(force) { const p = $('eqPanel'); p.hidden = force === undefined ? !p.hidden : !force; if (!p.hidden) renderEq(); }
$('btnEq').addEventListener('click', () => toggleEq()); $('eqClose').addEventListener('click', () => toggleEq(false));
let eqN = 0;
const tex = (s, tag) => katex.renderToString(tag ? `${s}\\tag{${tag}}` : s, { displayMode: true, throwOnError: false });
const texi = (s) => katex.renderToString(s, { displayMode: false, throwOnError: false });
const chip = (k) => `<span class="srcchip src-${k}" title="${SRC[k]}">${k}</span>`;
const blk = (title, sub, gen, live, note) => `<div class="eqblk"><div class="eqhead"><span>${title}</span>${sub ? `<em>${sub}</em>` : ''}</div>${gen.map((g) => tex(g, ++eqN)).join('')}${live ? `<div class="live"><span class="livetag">LIVE</span>${live.map((l) => tex(l)).join('')}</div>` : ''}${note ? `<div class="eqnote">${note}</div>` : ''}</div>`;
$('eqBody').addEventListener('click', async (e) => {
  if (!e.target.closest('#eqRunChecks')) return;
  S.checks = { running: true, res: [] }; renderEq();
  const res = await runChecks(Plant, INIT, () => {});
  S.checks = { running: false, res, at: new Date() }; renderEq();
  plant.log(`Verification: ${res.filter((r) => r.pass).length} of ${res.length} checks passed`, res.every((r) => r.pass) ? 'ok' : 'bad');
});
function renderEq() {
  const p = plant, c = p.c, T = p.TR, TK = T + 273.15, f = (v, d = 2) => fx(v, d);
  const pp = c.pp, r = c.r;
  const oc = opCost();
  const o = []; eqN = 0;
  o.push(`<div class="eqnote">Reduced-order mechanistic model of the Tennessee Eastman challenge process (Downs &amp; Vogel, 1993): 8 components, 4 gas-phase reactions, ≈45 states integrated with explicit Euler (Δt = 0.5 s). Only the equations that the code solves are shown, in its symbols and units (kmol, h, kPa, °C, m³, MJ). Every parameter is listed in section 9 with its source: ${['DV', 'TE', 'BC', 'FIT', 'ASM'].map((k) => `${chip(k)} ${SRC[k]}`).join(' · ')}. This is an <b>off-line</b> twin: the “plant” is itself this model, and the estimators of section 7 use simpler models of it, so plant–model mismatch is part of what the twin shows.</div>`);
  o.push('<h5>1 · Reactions and kinetics</h5>');
  o.push(blk('Stoichiometry', 'all exothermic, irreversible', ['\\text{A(g)}+\\text{C(g)}+\\text{D(g)}\\rightarrow\\text{G(liq)}\\quad\\text{A(g)}+\\text{C(g)}+\\text{E(g)}\\rightarrow\\text{H(liq)}', '\\text{A(g)}+\\text{E(g)}\\rightarrow\\text{F(liq)}\\qquad 3\\,\\text{D(g)}\\rightarrow 2\\,\\text{F(liq)}']));
  o.push(blk('Rate laws (Arrhenius, power law in partial pressures)', 'r ∝ vapour volume',
    ['r_1 = r_1^{0}\\,\\alpha\\,\\frac{V_v}{V_v^0}\\,e^{-\\frac{E_1}{R}\\left(\\frac{1}{T}-\\frac{1}{T_0}\\right)}\\left(\\tfrac{p_A}{p_A^0}\\right)^{1.08}\\left(\\tfrac{p_C}{p_C^0}\\right)^{0.311}\\left(\\tfrac{p_D}{p_D^0}\\right)^{0.874}',
      'r_2 = r_2^{0}\\,\\alpha\\,\\frac{V_v}{V_v^0}\\,e^{-\\frac{E_2}{R}\\left(\\frac{1}{T}-\\frac{1}{T_0}\\right)}\\left(\\tfrac{p_A}{p_A^0}\\right)^{1.15}\\left(\\tfrac{p_C}{p_C^0}\\right)^{0.370}\\tfrac{p_E}{p_E^0}'],
    [`T=${f(TK, 2)}\\,\\text{K},\\; p_A=${f(pp[0], 0)},\\; p_C=${f(pp[2], 0)},\\; p_D=${f(pp[3], 1)},\\; p_E=${f(pp[4], 0)}\\;\\text{kPa},\\; V_v=${f(c.VvR, 2)}\\,\\text{m}^3,\\;\\alpha=${f(c.D.kin, 3)}`,
      `r_1=${f(r[0], 1)},\\quad r_2=${f(r[1], 1)},\\quad r_3=${f(r[2], 3)},\\quad r_4=${f(r[3], 3)}\\;\\;\\text{kmol/h}`],
    `E₁/R = ${K.E1} K is twice E₂/R = ${K.E2} K, so raising the reactor temperature favours G over H. α is the kinetics factor (IDV 13 drifts it).`));
  o.push('<h5>2 · Reactor R-101</h5>');
  o.push(blk('Component balances, vapour and liquid', 'i = A … H',
    ['\\frac{dn_i^V}{dt} = F_6\\,y_{6,i} - F_7\\,y_i + \\sum_k \\nu_{ik} r_k - N_i,\\qquad \\frac{dn_i^L}{dt}=N_i',
      'N_i = k_M\\left(p_i - \\gamma\\,x_i\\,P_i^{sat}(T)\\right),\\qquad P_R=\\frac{n^V R T}{V_R - V_L}'],
    [`P_R = ${f(c.PR, 1)}\\,\\text{kPa},\\; V_L=${f(c.VLR, 2)}\\,\\text{m}^3,\\; N_G=${f(c.N[6], 2)},\\; N_H=${f(c.N[7], 2)}\\;\\text{kmol/h}`],
    'Products leave the reactor only as vapour: the liquid level drifts whenever condensation and evaporation are out of balance, which makes the level an integrating variable.'));
  o.push(blk('Vapour pressure (Antoine)', '', ['\\ln P_i^{sat}[\\text{Pa}] = A_i + \\frac{B_i}{T[^\\circ\\text{C}] + C_i}'],
    [`P_G^{sat}(${f(T, 1)}^\\circ\\text{C}) = ${f(psat(6, T), 0)}\\,\\text{kPa},\\quad P_H^{sat} = ${f(psat(7, T), 0)}\\,\\text{kPa},\\quad P_E^{sat} = ${f(psat(4, T), 0)}\\,\\text{kPa}`]));
  o.push(blk('Energy balance and cooling coil', '',
    ['C_R\\frac{dT}{dt} = \\sum_k(-\\Delta H_k)r_k - Q_{cw} - F_6 c_p (T - T_6) + \\lambda\\sum_i N_i', 'Q_{cw} = \\dot m c_p (T - T_{cw,in})\\left(1 - e^{-UA/\\dot m c_p}\\right)'],
    [`${f(c.Qrxn, 0)} - ${f(c.Qcw, 0)} - ${f(c.F6 * 0.033 * (T - c.Tfeed), 0)} + ${f(K.lam * c.N.reduce((s, x) => s + x, 0), 0)} \\;\\text{MJ/h}`, `T_{cw,out} = ${f(c.TcwRout, 2)}^\\circ\\text{C},\\quad \\dot m = ${f(c.FcwR, 1)}\\,\\text{m}^3/\\text{h}`]));
  o.push('<h5>3 · Condenser, separator, gas loop</h5>');
  o.push(blk('Pressure-driven flows', '', ['F_7 = C_{v7}\\sqrt{P_R - P_S},\\qquad F_8 = F_c^0\\left(1-\\frac{P_R-P_S}{\\Delta P_{sh}}\\right)\\left(1-\\tfrac{1}{2}x_{5}\\right),\\qquad F_9 = C_{v9}\\,x_6\\sqrt{P_S - P_{atm}}'],
    [`F_7=${f(c.F7, 0)},\\; F_8=${f(c.F8, 0)},\\; F_9=${f(c.F9, 2)}\\;\\text{kmol/h},\\quad P_S=${f(c.PS, 1)}\\,\\text{kPa}`]));
  o.push(blk('Isothermal flash of the condenser outlet (Rachford–Rice)', 'A, B, C non-condensable', ['\\sum_i \\frac{z_i (K_i - 1)}{1 + \\beta (K_i - 1)} = 0,\\qquad K_i = \\frac{\\gamma P_i^{sat}(T_S)}{P_S}'],
    [`\\beta = ${f(c.fl.beta, 4)},\\quad K_G = ${f(psat(6, p.TS) / c.PS, 4)},\\quad K_H = ${f(psat(7, p.TS) / c.PS, 4)},\\quad L = ${f(c.Lcond, 1)}\\,\\text{kmol/h}`]));
  o.push(blk('Separator energy balance', '', ['C_S\\frac{dT_S}{dt} = F_7 c_p (T_R - T_S) + \\lambda L - Q_{cond}'], [`T_S = ${f(p.TS, 2)}^\\circ\\text{C},\\; Q_{cond} = ${f(c.Qcond, 0)}\\,\\text{MJ/h}`]));
  o.push('<h5>4 · Stripper C-101</h5>');
  o.push(blk('Kremser stripping (N = 4 ideal stages)', '', ['\\phi_i = \\frac{S_i^{N+1} - S_i}{S_i^{N+1} - 1},\\qquad S_i = K_i(T_C, P_C)\\,\\frac{V}{L}'],
    [`V/L = ${f(c.F4 / Math.max(1, c.F10), 3)},\\quad \\phi_E = ${f(c.phi[4], 3)},\\quad \\phi_G = ${f(c.phi[6], 3)},\\quad \\phi_H = ${f(c.phi[7], 3)}`],
    'Stripped D, E, F return to the reactor with stream 4; what remains of E and F leaves in the product and costs money.'));
  o.push(blk('Stripper energy balance', '', ['C_C\\frac{dT_C}{dt} = F_{10} c_{p,L}(T_S - T_C) + F_4 c_p (T_4 - T_C) + Q_{steam} - \\lambda_S \\sum_i \\phi_i F_{10,i}'],
    [`T_C = ${f(p.TC, 2)}^\\circ\\text{C},\\quad Q_{steam} = ${f(c.steam * 2, 0)}\\,\\text{MJ/h}`]));
  o.push('<h5>5 · Control</h5>');
  o.push(blk('Velocity-form PI controller', 'with clamped output (anti-windup)', ['\\Delta u = \\pm K_c\\left[\\Delta e + \\frac{\\Delta t}{\\tau_I}\\,e\\right],\\qquad e = y - y_{sp}']));
  o.push(`<table class="eqtable"><tr><th>Loop</th><th>Controlled → manipulated</th><th>K<sub>c</sub></th><th>τ<sub>I</sub> (h)</th><th>PV</th><th>SP</th></tr>${p.ctrl.map((k) => `<tr><td>${k.tag}</td><td>${k.name} → ${k.casc != null ? p.ctrl[k.casc].tag + ' SP' : XMV[k.mv].tag + ' ' + XMV[k.mv].name}</td><td>${k.kc}</td><td>${k.ti}</td><td>${fx(p.meas[k.pv], 2)}</td><td>${fx(k.sp, 2)}</td></tr>`).join('')}</table>`);
  o.push('<h5>6 · Economics</h5>');
  o.push(blk('Operating cost (Downs & Vogel)', '$/h', ['C = \\sum_i c_i F_9 y_{9,i} + \\sum_{i\\in\\{D,E,F\\}} c_i F_{11} x_{11,i} + 0.0536\\,W_{comp} + 0.0318\\,\\dot m_{steam}'],
    [`C = ${f(oc.purgeCost, 1)} + ${f(oc.prodLoss, 1)} + ${f(oc.comp, 1)} + ${f(oc.steam, 1)} = ${f(oc.total, 1)}\\;\\$/\\text{h}`]));
  o.push('<h5>7 · Digital-twin layer (Labs)</h5>');
  o.push(blk('Catalyst activity estimate', 'D balance vs nominal kinetics', ['\\hat\\alpha = \\frac{F_D - F_9\\,y_{9,D}}{r_1^{\\text{model}}(T, P, \\mathbf{y}_9;\\,\\alpha=1)},\\qquad \\tau_f\\frac{d\\bar\\alpha}{dt}=\\hat\\alpha-\\bar\\alpha'],
    [`\\bar\\alpha = ${f(twin.alpha, 3)} \\pm ${f(twin.sAlpha, 3)}\\;\\;(\\text{true } ${f(p.deg.cat, 3)})`], 'The ±1σ band is the scatter of the filtered estimate, σ ≈ s·(h/2τ<sub>f</sub>)<sup>½</sup> with s the scatter of α̂. It omits the lag of the filter during a drift and any error of the nominal kinetics and of the base-case correction from purge to reactor partial pressures.'));
  o.push(blk('Cooling-coil UA estimate (ε-NTU)', '', ['\\widehat{UA} = -\\dot m c_p \\ln\\frac{T_R - T_{cw,out}}{T_R - T_{cw,in}^{\\text{assumed}}}'], [`\\widehat{UA}/UA_0 = ${f(twin.ua, 3)} \\pm ${f(twin.sUa, 4)}\\;\\;(\\text{true } ${f(p.deg.foul, 3)})`], `The scatter band omits the largest error source, the assumed CW inlet temperature: an error of 1 °C in it shifts the estimate by ${Number.isFinite(twin.uaSens) ? fx(Math.abs(twin.uaSens), 1) : '–'} %. Switch on IDV(4) to see the bias.`));
  o.push(blk('Soft sensor for product G', 'mechanistic, data-driven, hybrid',
    ['\\hat y_{\\text{mech}} = \\mathcal{L}\\!\\left[c_0\\frac{100\\,F_D}{F_D+\\eta_E F_E}\\right],\\quad \\hat y_{\\text{dd}} = \\theta^\\top\\phi,\\quad \\hat y_{\\text{hyb}} = \\hat y_{\\text{mech}} + \\theta_r^\\top\\phi',
      '\\theta_k = \\theta_{k-1} + \\frac{P_{k-1}\\phi_k}{\\lambda + \\phi_k^\\top P_{k-1}\\phi_k}\\left(y_k - \\theta_{k-1}^\\top\\phi_k\\right),\\quad P_k = \\frac{1}{\\lambda}\\left(P_{k-1} - \\frac{P_{k-1}\\phi_k\\phi_k^\\top P_{k-1}}{\\lambda+\\phi_k^\\top P_{k-1}\\phi_k}\\right)'],
    [`\\hat y_{\\text{mech}} = ${f(twin.est.mech, 2)} \\pm ${f(twin.est.smech, 2)},\\; \\hat y_{\\text{dd}} = ${f(twin.est.dd, 2)} \\pm ${f(twin.est.sdd, 2)},\\; \\hat y_{\\text{hyb}} = ${f(twin.est.hyb, 2)} \\pm ${f(twin.est.shyb, 2)},\\; y_{\\text{true}} = ${f(c.prodAn[3], 2)}\\;\\text{mol\\%}`, '\\sigma^2 = \\overline{e^2}\\,(1 + \\phi^\\top P\\phi/P_0)'],
    'ℒ is a chain of first-order lags whose time constants come from measured holdups divided by measured flows. φ holds seven filtered measurements and a bias. Each analyzer sample is matched to the features from 15 min earlier (its dead time). The neural-net option replaces θᵀφ with an 8-unit tanh network trained by Adam on a replay buffer. The ±1σ values combine the mean-square residual against the last ≈8 analyzer samples with the parameter uncertainty of the linear learner (φᵀPφ, P₀ = 50). They omit extrapolation error outside the training data and the analyzer\'s own error (the analyzer here is exact but late).'));
  // ---- 8 · numerical method, assumptions, limits
  o.push('<h5>8 · Numerical method, assumptions and limits of validity</h5>');
  o.push(`<div class="eqblk"><div class="eqhead"><span>Numerical method</span></div><div class="eqnote" style="color:var(--ink)">Explicit Euler with a fixed step Δt = 0.5 s for the ≈45 differential states (holdups of 8 components in the reactor vapour and liquid, separator vapour and liquid, and stripper base; three temperatures; 12 valve positions). At every step the algebraic part is solved first: pressures from the ideal-gas law, flows from the pressure differences, the Rachford–Rice equation (11) by bisection to 2⁻⁴⁴, and the Kremser factors (13) in closed form. Controllers act every step; analyzers sample every 0.1 h (feed, purge) and 0.25 h (product). Section 12 checks the step size.</div>
  <div class="eqhead" style="margin-top:8px"><span>Assumptions</span></div><ul class="eqnote"><li>Ideal gas in every vapour space; A, B and C do not condense; one activity factor for D–H.</li><li>Constant molar heat capacities and one latent heat for G and H; the reactor liquid is at the reactor temperature.</li><li>Interphase transfer in the reactor by a linear driving force (6); condenser and separator as one isothermal flash at T<sub>S</sub>.</li><li>Stripper: Kremser absorption–stripping with N ideal stages at the base temperature; one lumped heat balance.</li><li>Compressor: linear head–flow curve with a recycle bypass; valves: first-order actuators (10 s).</li></ul>
  <div class="eqhead" style="margin-top:8px"><span>Limits of validity</span></div><div class="eqnote">The model reproduces the published base case closely (section 11) and the qualitative behaviour of the TE process (integrating level and pressure, recycle interaction, delayed analyzers, effects of the disturbances), but not the trajectories of the original simulation code. IDV magnitudes are approximate. Data generated with this twin come from a reduced-order model and are not comparable number for number with the classical Tennessee Eastman data sets, which were generated with the original code of Downs and Vogel; nothing here is an established benchmark. Do not use the twin for safety or engineering decisions.</div></div>`);
  // ---- 9 · parameters and sources
  const cnt = {}; PARAMS.forEach((r) => (cnt[r[5]] = (cnt[r[5]] || 0) + 1));
  o.push(`<h5>9 · Parameters and their sources</h5><div class="eqnote">${PARAMS.length} parameter groups: ${Object.entries(cnt).map(([k, n]) => `${n} ${chip(k)}`).join(' · ')}. Values that could not be traced to the problem statement or its code are labelled as tuned or assumed.</div>`);
  o.push(`<table class="eqtable"><tr><th>Group</th><th>Parameter</th><th style="text-align:left">Value</th><th>Unit</th><th>Source</th></tr>${PARAMS.map(([g, sym, d, v, u, src]) => `<tr><td>${g}</td><td>${texi(sym)} <span class="note">${d}</span></td><td style="text-align:left">${v()}</td><td>${u}</td><td>${chip(src)}</td></tr>`).join('')}</table>`);
  // ---- 10 · sensors
  o.push(`<h5>10 · Sensors</h5><div class="eqnote">What the control system can see. Continuous measurements carry Gaussian noise (σ assumed for this twin); analyzers sample and report one sample late ${chip('DV')}. Everything else (compositions inside the units, reaction rates, catalyst activity, fouling) is not measured and can only be inferred.</div>`);
  o.push(`<table class="eqtable"><tr><th>Tag</th><th>Measurement</th><th>Location</th><th>σ</th><th>Sampling</th><th>Dead time</th></tr>${MEAS.map((r, i) => `<tr><td>${r[0]}</td><td>${r[1]}</td><td>${i < 22 ? SENSOR_AT[i] : i < 28 ? 'stream 6' : i < 36 ? 'stream 9' : 'stream 11'}</td><td>${i < 22 ? fx(NOISE_SD[i], NOISE_SD[i] < 0.01 ? 4 : 3) + ' ' + r[2] : '–'}</td><td>${i < 22 ? 'continuous' : i < 36 ? '6 min' : '15 min'}</td><td>${i < 22 ? '–' : i < 36 ? '6 min' : '15 min'}</td></tr>`).join('')}</table>`);
  // ---- 11 · calibration against the published base case
  const devs = PUB.map((v, i) => [i, v, baseM[i], (baseM[i] - v) / Math.max(1e-9, Math.abs(v)) * 100]);
  const big = devs.filter((d) => Math.abs(d[3]) > 10 && PUB[d[0]] > 0.5);
  const med = devs.map((d) => Math.abs(d[3])).sort((a, b) => a - b)[Math.floor(devs.length / 2)];
  o.push(`<h5>11 · Calibration against the published base case</h5><div class="eqnote">No plant data are available to this twin, so it is calibrated against the Mode 1 base case published by Downs &amp; Vogel (1993) ${chip('DV')}: the parameters marked ${chip('FIT')} were tuned until the closed-loop steady state of the twin (noise off) matched these values. Median absolute deviation over the 41 measurements: <b>${fx(med, 1)} %</b>. Deviations above 10 % (on values above 0.5): ${big.length ? big.map((d) => `<b class="dev-hi">${MEAS[d[0]][1]} ${d[3] > 0 ? '+' : ''}${fx(d[3], 0)} %</b>`).join(', ') : 'none'}; these come from the simplifications listed in section 8 (lumped stripper and condenser balances, one heat capacity) and show where the twin is weakest. Small analyzer values (for example D in the product) differ in relative terms because the reduced stripper model removes D, E and F differently.</div>`);
  o.push(`<table class="eqtable"><tr><th>Tag</th><th>Measurement</th><th>Published</th><th>Twin</th><th>Deviation</th></tr>${devs.map(([i, v, t, d]) => `<tr><td>${MEAS[i][0]}</td><td>${MEAS[i][1]} (${MEAS[i][2]})</td><td>${+v.toPrecision(5)}</td><td>${+t.toPrecision(5)}</td><td class="${Math.abs(d) > 10 && v > 0.5 ? 'dev-hi' : ''}">${d > 0 ? '+' : ''}${fx(d, 1)} %</td></tr>`).join('')}</table>`);
  // ---- 12 · verification
  const C = S.checks;
  o.push(`<h5 id="eqChecks">12 · Verification checks</h5><div class="eqnote">Run on copies of the plant, so the live simulation is not disturbed (a few seconds). They test conservation, limiting cases with known answers, steady state, the time step, and the sign of known responses. Passing them shows that the code solves its equations consistently; it does not show that the equations describe a real plant, which is what section 11 and engineering judgment are for.</div>
  <button id="eqRunChecks" class="primary" ${C && C.running ? 'disabled' : ''} style="margin:8px 0">${C && C.running ? 'Running…' : C ? 'Run the checks again' : 'Run all checks'}</button>
  ${C && C.res.length ? `<div>${C.res.map((r) => `<div class="chk"><span class="st ${r.pass ? 'ok' : 'no'}">${r.pass ? 'PASS' : 'FAIL'}</span><div><b>${r.name}</b> — ${r.what}<br>${r.value}${r.note ? `<br><small>${r.note}</small>` : ''}</div></div>`).join('')}</div><div class="eqnote">${C.res.filter((r) => r.pass).length} of ${C.res.length} passed${C.at ? ' · ' + C.at.toLocaleTimeString() : ''}.</div>` : ''}`);
  // ---- references
  o.push(`<h5>References</h5><ol class="eqnote">
    <li>Downs, J. J. &amp; Vogel, E. F. (1993). A plant-wide industrial process control problem. <i>Computers &amp; Chemical Engineering</i>, 17(3), 245–255. (Problem statement, base case, constraints, costs; the TE simulation code that accompanied it.)</li>
    <li>Bathelt, A., Ricker, N. L. &amp; Jelali, M. (2015). Revision of the Tennessee Eastman process model. <i>IFAC-PapersOnLine</i>, 48(8), 309–314.</li>
    <li>Skogestad, S. (2003). Simple analytic rules for model reduction and PID controller tuning. <i>Journal of Process Control</i>, 13(4), 291–309. (SIMC rules in the Labs.)</li>
    <li>Bristol, E. H. (1966). On a new measure of interaction for multivariable process control. <i>IEEE Transactions on Automatic Control</i>, 11(1), 133–134. (RGA in the Labs.)</li>
    <li>Psichogios, D. C. &amp; Ungar, L. H. (1992). A hybrid neural network–first principles approach to process modeling. <i>AIChE Journal</i>, 38(10), 1499–1511. (Hybrid soft sensor.)</li></ol>`);
  $('eqBody').innerHTML = o.join('');
}

// ---------------- guide ----------------
function toggleGuide(force) { const p = $('guidePanel'); p.hidden = force === undefined ? !p.hidden : !force; if (!p.hidden) drawGuide(); }
function drawGuide() { const t = document.querySelector('.ptabs[data-group="guide"] button.on').dataset.tab; $('guideBody').innerHTML = renderGuide(t, { K, plant }); $('guideBody').scrollTop = 0; }
$('btnGuide').addEventListener('click', () => toggleGuide()); $('guideClose').addEventListener('click', () => toggleGuide(false));
document.querySelector('.ptabs[data-group="guide"]').addEventListener('click', (e) => { if (e.target.closest('button')) setTimeout(drawGuide, 0); });
$('guideBody').addEventListener('click', (e) => { const a = e.target.closest('[data-go]'); if (!a) return; e.preventDefault(); const g = a.dataset.go; toggleGuide(false); if (g === 'eq') toggleEq(true); else if (g === 'lab') toggleLab(true); else if (g === 'checks') { toggleEq(true); setTimeout(() => { const el = document.getElementById('eqChecks'); if (el) el.scrollIntoView(); }, 50); } else if (g.startsWith('view:')) setView(g.slice(5)); });

// ---------------- twin estimates shown in the 3D scene ----------------
const pm = (s, d = 3) => (Number.isFinite(s) && s < 0.5 * 10 ** -d ? '<' + (10 ** -d).toFixed(d) : fx(s, d));
function badge(pos) { const el = document.createElement('div'); el.className = 'estbadge'; const o = new CSS2DObject(el); o.position.copy(pos); P.root.add(o); return el; }
const estR = badge(new THREE.Vector3(-14.6, 8.4, 0.6)), estP = badge(new THREE.Vector3(20.5, 4.6, 11.2));
function renderBadges() {
  estR.innerHTML = `<b>TWIN ESTIMATE · R-101</b>catalyst activity α̂ ${fx(twin.alpha, 3)} <em>± ${pm(twin.sAlpha, 3)}</em><br>coil UA ${fx(twin.ua * 100, 1)} % of clean <em>± ${pm(twin.sUa * 100, 1)}</em>`;
  const e = twin.est;
  estP.innerHTML = `<b>TWIN ESTIMATE · PRODUCT G</b>now ${fx(e.hyb, 2)} <em>± ${fx(e.shyb, 2)}</em> mol % (hybrid soft sensor)<br><em>analyzer ${fx(plant.anProd[3], 2)} mol %, 15–30 min old</em>`;
}

// ---------------- labs ----------------
const labs = initLabs({ plant, twin, opCost, markEvent, renderLoops, syncSP, refresh: () => refreshAll(), labTab: (t) => document.querySelector(`.labtabs button[data-tab="${t}"]`).click() });
function toggleLab(force) { const p = $('labPanel'); p.hidden = force === undefined ? !p.hidden : !force; if (!p.hidden) { labs.sync(); labs.draw(document.querySelector('.labtabs button.on').dataset.tab); } }

// ---------------- case studies ----------------
const cases = initCases({ init: INIT, opCost, COST });
window.__cases = cases;

// ---------------- top bar: buttons that open existing pages ----------------
$('btnDT').addEventListener('click', () => { if ($('guidePanel').hidden) toggleGuide(true); const t = document.querySelector('#guidePanel [data-tab="elements"]'); if (t) t.click(); });
$('btnNet').addEventListener('click', () => setView(S.opts.view === 'info' ? 'standard' : 'info'));
$('btnLab').addEventListener('click', () => toggleLab()); $('labClose').addEventListener('click', () => toggleLab(false));
let labT = 0;

// ---------------- main loop ----------------
function refreshAll() {
  $('simTime').textContent = fmtTime(plant.t);
  renderAlarms(); syncSP(); syncLoops(); renderInspector(true); renderCharts(true); renderBadges(); renderNet();
  if (!$('labPanel').hidden && document.querySelector('.labtabs button.on').dataset.tab === 'hybrid' && performance.now() - labT > 900) { labT = performance.now(); labs.draw('hybrid'); }
  if (!$('eqPanel').hidden) renderEq();
}
let last = performance.now(), slow = 0, histCostT = -1;
const clock = new THREE.Clock();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (S.run && !plant.tripped) {
    const n0 = plant.hist.length;
    plant.advance(dt * S.speed);
    // attach cost to new history points
    for (let i = n0; i < plant.hist.length; i++) plant.hist[i].cost = opCost().total;
  }
  if (plant.tripped && $('trip').hidden && !S.tripShown) { S.tripShown = true; $('tripWhy').textContent = plant.tripped; $('trip').hidden = false; }
  if (!plant.tripped) S.tripShown = false;
  $('runState').textContent = plant.tripped ? '■ tripped' : S.run ? '● running' : '❚❚ paused';
  $('runState').className = plant.tripped ? 'tripped' : S.run ? '' : 'paused'; document.body.classList.toggle('clk-paused', !!plant.tripped || !S.run);   // colours of the clock in the top bar
  P.update(plant, S.run ? dt : 0, now / 1000, S.opts);
  // tags
  const camPos = camera.position, wp = new THREE.Vector3();
  for (const t of P.tags) {
    t.o.getWorldPosition(wp); const d = wp.distanceTo(camPos);
    const show = t.pri ? d < 75 : t.valve ? d < 26 : d < 36;
    if (t.o.visible !== show) t.o.visible = show;
    if (!show) continue;
    const v = t.fn(plant); t.v.textContent = fx(v, Math.abs(v) >= 1000 ? 0 : Math.abs(v) >= 100 ? 1 : Math.abs(v) >= 10 ? 2 : 3); }
  // camera
  if (S.fly) {
    S.fly.t = Math.min(1, S.fly.t + dt / 1.1); const e = S.fly.t < 0.5 ? 2 * S.fly.t ** 2 : 1 - (-2 * S.fly.t + 2) ** 2 / 2;
    camera.position.lerpVectors(S.fly.p0, S.fly.p1, e); controls.target.lerpVectors(S.fly.t0, S.fly.t1, e);
    if (S.fly.t >= 1) S.fly = null;
  }
  controls.autoRotate = S.spin; controls.autoRotateSpeed = 0.4;
  controls.update();
  renderer.setScissorTest(false); renderer.setViewport(0, 0, innerWidth, innerHeight);
  renderView(renderer, scene, camera, S.opts.view);
  css.render(scene, camera);
  // inset close-up
  const ic = document.querySelector('.insetcard');
  if (S.pick && !ic.hidden && P.focus[S.pick]) {
    const r = $('inset').getBoundingClientRect();
    if (r.bottom > 0 && r.top < innerHeight && r.width > 10) {
      const f = P.focus[S.pick]; const a = Math.sin(now / 1000 * 0.35) * 0.55;
      const off = f.pos.clone().sub(f.target).multiplyScalar(0.62); off.applyAxisAngle(new THREE.Vector3(0, 1, 0), a);
      insetCam.position.copy(f.target).add(off);
      insetCam.lookAt(f.target); insetCam.aspect = r.width / r.height; insetCam.updateProjectionMatrix();
      const y = innerHeight - r.bottom;
      renderer.setScissorTest(true); renderer.setScissor(r.left, y, r.width, r.height); renderer.setViewport(r.left, y, r.width, r.height);
      renderer.render(scene, insetCam); renderer.setScissorTest(false);
    }
  }
  slow += dt;
  if (slow > 0.25) { slow = 0; refreshAll(); }
}
plant.log('Plant at Mode 1 base-case steady state · all loops in AUTO', 'ok');
plant.alarms();
refreshAll();
requestAnimationFrame(frame);
