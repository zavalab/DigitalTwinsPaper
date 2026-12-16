// 3D plant model of the Tennessee Eastman process (three.js)
import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { K, GEO } from './sim.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const PI = Math.PI;

// ---------- palette: UW–Madison red & white ----------
export const PAL = {
  red: 0xc5050c, redDark: 0x9b0000, redDeep: 0x6e0006, white: 0xf7f6f3, grey: 0xdadfe1, ink: 0x282728,
};
const M = {
  white: new THREE.MeshPhysicalMaterial({ color: 0xf6f5f2, roughness: 0.34, metalness: 0.05, clearcoat: 0.6, clearcoatRoughness: 0.25 }),
  inner: new THREE.MeshStandardMaterial({ color: 0xc9c3bd, roughness: 0.75, metalness: 0.1, side: THREE.BackSide }),
  steel: new THREE.MeshStandardMaterial({ color: 0xb8bdc2, roughness: 0.32, metalness: 0.85 }),
  pipe: new THREE.MeshStandardMaterial({ color: 0xd4d7da, roughness: 0.38, metalness: 0.6 }),
  cwPipe: new THREE.MeshStandardMaterial({ color: 0x9aa6b0, roughness: 0.45, metalness: 0.5 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x3d3f43, roughness: 0.55, metalness: 0.5 }),
  red: new THREE.MeshStandardMaterial({ color: PAL.red, roughness: 0.42, metalness: 0.15 }),
  redDark: new THREE.MeshStandardMaterial({ color: PAL.redDark, roughness: 0.5, metalness: 0.2 }),
  concrete: new THREE.MeshStandardMaterial({ color: 0xe7e5e1, roughness: 0.95 }),
  slab: new THREE.MeshStandardMaterial({ color: 0xd8d5d0, roughness: 0.9 }),
  grate: new THREE.MeshStandardMaterial({ color: 0x6d7075, roughness: 0.6, metalness: 0.6 }),
  glass: new THREE.MeshPhysicalMaterial({ color: 0xbfd0da, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.45 }),
  liquid: new THREE.MeshPhysicalMaterial({ color: 0xc5050c, roughness: 0.15, metalness: 0, clearcoat: 1, transparent: true, opacity: 0.82, emissive: 0x3a0002 }),
  liquidLight: new THREE.MeshPhysicalMaterial({ color: 0xe0565b, roughness: 0.2, clearcoat: 1, transparent: true, opacity: 0.6, emissive: 0x2a0002 }),
  bubble: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2, transparent: true, opacity: 0.75 }),
  struct: new THREE.MeshStandardMaterial({ color: 0x8e9297, roughness: 0.55, metalness: 0.45 }),
  copper: new THREE.MeshStandardMaterial({ color: 0xb87a5a, roughness: 0.35, metalness: 0.85 }),
};

function mesh(geo, mat, x = 0, y = 0, z = 0) { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; return m; }
function cyl(r, h, mat, seg = 32) { return new THREE.CylinderGeometry(r, r, h, seg); }

// ---------- generic flow texture (chevrons moving along pipes) ----------
function chevronTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 32;
  const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 256, 32);
  g.fillStyle = '#fff';
  g.beginPath(); g.moveTo(100, 0); g.lineTo(124, 16); g.lineTo(100, 32); g.lineTo(114, 32); g.lineTo(138, 16); g.lineTo(114, 0); g.closePath(); g.fill();
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
const CHEV = chevronTexture();

// thermal view: 20 °C blue → 60 °C yellow → 85 °C orange → 120 °C UW red → 180 °C dark red
const TSTOPS = [[20, 0x2f5fb0], [40, 0x5fb0d8], [60, 0xf3dc6a], [85, 0xf0913a], [120, 0xc5050c], [180, 0x5a0005]];
export function thermalColor(T, out = new THREE.Color()) {
  if (!Number.isFinite(T)) return out.set(0xb9bcc0);
  let i = 0; while (i < TSTOPS.length - 2 && T > TSTOPS[i + 1][0]) i++;
  const [t0, c0] = TSTOPS[i], [t1, c1] = TSTOPS[i + 1], f = Math.min(1, Math.max(0, (T - t0) / (t1 - t0)));
  return out.set(c0).lerp(new THREE.Color(c1), f);
}
export const THERMAL_STOPS = TSTOPS;
export const STREAM_COL = {
  gas: 0xe8343a, liquid: 0x8a0007, feed: 0xff7a7f, cw: 0x5d6d7a, steam: 0x9aa0a6, purge: 0xf29b43,
};

// rounded orthogonal pipe path
function routeCurve(pts, rad = 0.45) {
  const path = new THREE.CurvePath();
  let prev = pts[0].clone();
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], c = pts[i + 1];
    if (!c) { path.add(new THREE.LineCurve3(prev, b.clone())); break; }
    const d1 = b.clone().sub(a), d2 = c.clone().sub(b);
    const r = Math.min(rad, d1.length() / 2, d2.length() / 2);
    const p1 = b.clone().sub(d1.normalize().multiplyScalar(r));
    const p2 = b.clone().add(d2.normalize().multiplyScalar(r));
    if (prev.distanceTo(p1) > 1e-4) path.add(new THREE.LineCurve3(prev, p1));
    path.add(new THREE.QuadraticBezierCurve3(p1, b.clone(), p2));
    prev = p2;
  }
  return path;
}

export function buildPlant(scene) {
  const root = new THREE.Group(); scene.add(root);
  const pick = {};          // key -> group
  const anim = [];          // per-frame callbacks (dt, plant)
  const flows = [];         // {mat, len, fn}
  const valves = [];
  const tags = [];
  const labels = [];
  const focus = {};
  const thermalMats = [], thermalLiq = [];

  function group(key, name) { const g = new THREE.Group(); g.userData.pick = key; g.userData.name = name; root.add(g); pick[key] = g; return g; }
  function tag(parent, pos, id, unit, fn, cls = '', pri = false) {
    const el = document.createElement('div'); el.className = 'tag ' + cls;
    el.innerHTML = `<span class="t">${id}</span><span class="v">–</span><span class="u">${unit}</span>`;
    const o = new CSS2DObject(el); o.position.copy(pos); parent.add(o);
    tags.push({ el, v: el.querySelector('.v'), fn, o, pri, valve: cls === 'valve', id });
    return o;
  }
  function label(parent, pos, text, sub, key) {
    const el = document.createElement('div'); el.className = 'eqlabel';
    el.innerHTML = `<b>${text}</b>${sub ? `<small>${sub}</small>` : ''}`;
    if (key) { el.dataset.key = key; el.style.pointerEvents = 'auto'; }
    const o = new CSS2DObject(el); o.position.copy(pos); parent.add(o); labels.push(o); return o;
  }
  function pipe(pts, { r = 0.13, mat = M.pipe, kind = 'gas', fn = null, rad = 0.5, parent = root, key = null, T = null } = {}) {
    const curve = routeCurve(pts.map((p) => (p.isVector3 ? p : V(...p))), rad);
    const len = curve.getLength();
    const segs = Math.max(8, Math.round(len * 6));
    const m = mesh(new THREE.TubeGeometry(curve, segs, r, 14, false), mat);
    if (key) m.userData.pick = key;
    parent.add(m);
    // flanges at ends
    for (const u of [0, 1]) {
      const p = curve.getPointAt(u), t = curve.getTangentAt(u);
      const f = mesh(cyl(r * 1.55, 0.08, M.steel, 20), M.steel); f.position.copy(p); f.quaternion.setFromUnitVectors(V(0, 1, 0), t); parent.add(f);
    }
    if (fn) {
      const tex = CHEV.clone(); tex.needsUpdate = true; tex.repeat.set(Math.max(1, Math.round(len / 1.4)), 1);
      const fm = new THREE.MeshBasicMaterial({ color: STREAM_COL[kind], alphaMap: tex, transparent: true, depthWrite: false, opacity: 0.95 });
      const ov = new THREE.Mesh(new THREE.TubeGeometry(curve, segs, r * 1.07, 14, false), fm);
      ov.renderOrder = 2; ov.userData.flow = true; if (key) ov.userData.pick = key;
      parent.add(ov);
      flows.push({ tex, len, fn, ov, mat: fm, kind, T });
    }
    return { curve, mesh: m };
  }
  function valve(parent, pos, axis, xmv, label, kind = 'gas') {
    const g = new THREE.Group(); g.position.copy(pos);
    const body = mesh(new THREE.SphereGeometry(0.24, 20, 14), M.dark); g.add(body);
    const fl1 = mesh(cyl(0.22, 0.08, M.steel, 20), M.steel); const fl2 = fl1.clone();
    const dir = axis === 'x' ? V(1, 0, 0) : axis === 'z' ? V(0, 0, 1) : V(0, 1, 0);
    fl1.quaternion.setFromUnitVectors(V(0, 1, 0), dir); fl2.quaternion.copy(fl1.quaternion);
    fl1.position.copy(dir.clone().multiplyScalar(0.27)); fl2.position.copy(dir.clone().multiplyScalar(-0.27)); g.add(fl1, fl2);
    const up = axis === 'y' ? V(1, 0, 0) : V(0, 1, 0);
    const yoke = new THREE.Group(); yoke.quaternion.setFromUnitVectors(V(0, 1, 0), up); g.add(yoke);
    yoke.add(mesh(cyl(0.035, 0.5, M.steel, 8), M.steel, 0.09, 0.45, 0));
    yoke.add(mesh(cyl(0.035, 0.5, M.steel, 8), M.steel, -0.09, 0.45, 0));
    const stem = mesh(cyl(0.025, 0.55, M.steel, 8), M.steel, 0, 0.45, 0); yoke.add(stem);
    const act = mesh(new THREE.SphereGeometry(0.3, 24, 12, 0, 2 * PI, 0, PI / 2), M.red, 0, 0.72, 0); act.scale.y = 0.55; yoke.add(act);
    const actB = mesh(cyl(0.3, 0.06, M.redDark, 24), M.redDark, 0, 0.72, 0); yoke.add(actB);
    const ind = mesh(new THREE.BoxGeometry(0.06, 0.06, 0.06), M.red, 0.16, 0.3, 0); yoke.add(ind);
    parent.add(g);
    const v = { g, xmv, ind, stem };
    valves.push(v);
    if (label) {
      const lp = up.clone().multiplyScalar(1.25);
      tag(g, lp, label, '%', (p) => p.valve[xmv], 'valve');
    }
    return v;
  }
  function legs(parent, x, z, r, h, n = 4, rr = 0.09) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 2 * PI + PI / n;
      parent.add(mesh(cyl(rr, h, M.dark, 10), M.dark, x + r * Math.cos(a), h / 2, z + r * Math.sin(a)));
      parent.add(mesh(new THREE.BoxGeometry(0.5, 0.15, 0.5), M.slab, x + r * Math.cos(a), 0.075, z + r * Math.sin(a)));
    }
  }
  function platform(parent, x, z, y, rIn, rOut, gapStart = PI * 0.15, gapLen = PI * 0.3) {
    const ring = mesh(new THREE.RingGeometry(rIn, rOut, 40, 1, gapStart + gapLen, 2 * PI - gapLen), M.grate);
    ring.rotation.x = -PI / 2; ring.position.set(x, y, z); ring.material.side = THREE.DoubleSide; parent.add(ring);
    const railR = rOut - 0.05;
    for (const hh of [0.55, 1.05]) {
      const tor = mesh(new THREE.TorusGeometry(railR, 0.025, 6, 48, 2 * PI - gapLen), M.red);
      tor.position.set(x, y + hh, z);
      tor.rotation.set(-PI / 2, 0, 0); tor.rotateZ(gapStart + gapLen); parent.add(tor);
    }
    const nP = 12;
    for (let i = 0; i <= nP; i++) {
      const a = gapStart + gapLen + (i / nP) * (2 * PI - gapLen);
      parent.add(mesh(cyl(0.025, 1.05, M.red, 6), M.red, x + railR * Math.cos(a), y + 0.525, z - railR * Math.sin(a)));
    }
    // brackets
    for (let i = 0; i < 6; i++) { const a = gapStart + gapLen + (i + 0.5) / 6 * (2 * PI - gapLen); const b = mesh(new THREE.BoxGeometry(rOut - rIn, 0.08, 0.06), M.dark); b.position.set(x + (rIn + rOut) / 2 * Math.cos(a), y - 0.06, z - (rIn + rOut) / 2 * Math.sin(a)); b.rotation.y = a; parent.add(b); }
  }
  function ladder(parent, x, z, y0, y1, rotY = 0) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rotY; parent.add(g);
    const h = y1 - y0;
    for (const s of [-0.22, 0.22]) g.add(mesh(cyl(0.025, h, M.red, 6), M.red, s, y0 + h / 2, 0));
    for (let y = y0 + 0.3; y < y1; y += 0.3) { const r = mesh(cyl(0.015, 0.44, M.steel, 6), M.steel, 0, y, 0); r.rotation.z = PI / 2; g.add(r); }
    // cage hoops
    for (let y = y0 + 2.2; y < y1; y += 0.9) { const t = mesh(new THREE.TorusGeometry(0.36, 0.012, 4, 20, PI), M.red, 0, y, 0.0); t.rotation.x = PI / 2; t.position.z = 0; t.rotation.z = PI; g.add(t); }
  }

  // vertical vessel with cut-away option. returns {liquid set, cutGroup, fullGroup}
  function vessel(parent, { x, z, r, y0, h, head = 0.5, cutCenter = PI / 2.6, cutLen = PI / 2 }) {
    const full = new THREE.Group(), cut = new THREE.Group(); parent.add(full, cut);
    const shell = M.white.clone(); thermalMats.push(shell);
    const mk = (g, ts, tl) => {
      const c1 = mesh(new THREE.CylinderGeometry(r, r, h, 64, 1, true, ts, tl), shell, x, y0 + h / 2, z);
      const c2 = mesh(new THREE.CylinderGeometry(r * 0.985, r * 0.985, h, 64, 1, true, ts, tl), M.inner, x, y0 + h / 2, z);
      g.add(c1, c2);
      // sphere phi measured differently: phi=0 → -x, rotating toward +z
      const phiS = ts - PI / 2 + PI, phiL = tl;
      for (const top of [true, false]) {
        const sg = new THREE.SphereGeometry(r, 64, 20, phiS, phiL, top ? 0 : PI / 2, PI / 2);
        const s1 = mesh(sg, shell, x, top ? y0 + h : y0, z); s1.scale.y = head;
        const s2 = mesh(new THREE.SphereGeometry(r * 0.985, 64, 20, phiS, phiL, top ? 0 : PI / 2, PI / 2), M.inner, x, top ? y0 + h : y0, z); s2.scale.y = head;
        g.add(s1, s2);
      }
    };
    mk(full, 0, 2 * PI);
    const ts = cutCenter + cutLen / 2, tl = 2 * PI - cutLen;
    mk(cut, ts, tl);
    // red cut edges
    for (const a of [ts, ts + tl]) {
      const e = mesh(new THREE.BoxGeometry(0.06, h, 0.06), M.red, x + r * Math.sin(a), y0 + h / 2, z + r * Math.cos(a)); cut.add(e);
    }
    for (const yy of [y0, y0 + h]) {
      const arc = mesh(new THREE.TorusGeometry(r, 0.03, 6, 64, tl), M.red, x, yy, z);
      arc.rotation.set(-PI / 2, 0, 0); arc.rotateZ(ts - PI / 2); cut.add(arc);
    }
    // stiffening rings
    for (let k = 1; k < 4; k++) { const ring = mesh(new THREE.TorusGeometry(r + 0.02, 0.035, 6, 64), M.steel, x, y0 + h * k / 4, z); ring.rotation.x = PI / 2; full.add(ring); }
    return { full, cut, shell, top: y0 + h + r * head, bot: y0 - r * head };
  }
  // liquid inside a vertical vessel; setVol places the surface where the modeled liquid volume puts it,
  // using the vessel's true geometry (an ellipsoidal bottom head of depth r·head, then the cylinder)
  function liquid(parent, { x, z, r, y0, h, head = 0.5, mat = M.liquid }) {
    mat = mat.clone(); thermalLiq.push(mat);
    const g = new THREE.Group(); parent.add(g);
    const rr = r * 0.96, a = rr * head, Vhead = (2 / 3) * PI * rr * rr * a;
    let bot = mesh(new THREE.SphereGeometry(rr, 40, 12, 0, 2 * PI, PI / 2, PI / 2), mat, x, y0, z); bot.scale.y = head; g.add(bot);
    const col = mesh(new THREE.CylinderGeometry(rr, rr, 1, 48), mat, x, y0, z); g.add(col);
    const surf = mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshPhysicalMaterial({ color: 0xff4a50, roughness: 0.05, clearcoat: 1, transparent: true, opacity: 0.5, emissive: 0x400004 }), x, y0, z);
    surf.rotation.x = -PI / 2; surf.scale.setScalar(rr * 0.995); g.add(surf);
    let capD = -1;
    const capVol = (d) => PI * rr * rr * (d * d / a - d * d * d / (3 * a * a));
    const api = {
      g, Vhead, Vmax: Vhead + PI * rr * rr * h,
      set(frac) { api.setH(Math.max(0.001, Math.min(1, frac)) * h); },
      setH(hh) { if (capD !== a) api.cap(a); col.visible = true; col.scale.y = Math.max(0.001, hh); col.position.y = y0 + col.scale.y / 2; surf.scale.setScalar(rr * 0.995); surf.position.y = y0 + col.scale.y + 0.003; },
      cap(d) { // partial bottom head filled to depth d (0 … a)
        if (Math.abs(d - capD) < 0.005) return; capD = d;
        const th0 = PI - Math.acos(Math.min(1, Math.max(-1, (a - d) / a)));
        g.remove(bot); bot.geometry.dispose();
        bot = mesh(new THREE.SphereGeometry(rr, 40, 12, 0, 2 * PI, th0, PI - th0), mat, x, y0, z); bot.scale.y = head; g.add(bot);
      },
      setVol(V) {
        if (V >= Vhead) { api.setH((V - Vhead) / (PI * rr * rr)); return; }
        let lo = 0, hi = a; for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; if (capVol(m) < V) lo = m; else hi = m; }
        const d = (lo + hi) / 2; api.cap(d); col.visible = false; col.scale.y = 0.001;
        const yy = -(a - d) / a; surf.scale.setScalar(rr * Math.sqrt(Math.max(0, 1 - yy * yy))); surf.position.y = y0 - (a - d) + 0.003;
      },
      level: () => col.visible ? col.scale.y : 0,
    };
    return api;
  }
  function bubbles(parent, n, emit, mat = M.bubble, size = 0.06) {
    const im = new THREE.InstancedMesh(new THREE.SphereGeometry(size, 8, 6), mat, n); parent.add(im);
    const P = []; for (let i = 0; i < n; i++) P.push({ p: emit(Math.random()), life: Math.random() });
    const d = new THREE.Object3D();
    return {
      im, step(dt, speed, ceil, emitF = emit) {
        for (let i = 0; i < n; i++) {
          const b = P[i]; b.p.y += dt * speed * (0.7 + 0.6 * ((i * 7919) % 13) / 13); b.p.x += Math.sin(b.p.y * 6 + i) * dt * 0.08;
          if (b.p.y > ceil(b.p)) { b.p = emitF(Math.random()); }
          d.position.copy(b.p); const s = 0.6 + ((i * 31) % 7) / 7; d.scale.setScalar(s); d.updateMatrix(); im.setMatrixAt(i, d.matrix);
        }
        im.instanceMatrix.needsUpdate = true;
      },
    };
  }

  // ===================== GROUND, RACK, BUILDINGS =====================
  const ground = mesh(new THREE.PlaneGeometry(160, 110), M.concrete); ground.rotation.x = -PI / 2; ground.castShadow = false; root.add(ground);
  const grid = new THREE.GridHelper(160, 80, 0xcfcac4, 0xdcd8d3); grid.position.y = 0.005; root.add(grid);
  // painted walkways (UW red)
  const paint = new THREE.MeshBasicMaterial({ color: PAL.red });
  const stripe = (x, z, w, d) => { const s = new THREE.Mesh(new THREE.PlaneGeometry(w, d), paint); s.rotation.x = -PI / 2; s.position.set(x, 0.012, z); root.add(s); };
  stripe(-2, 11.5, 50, 0.18); stripe(-2, -10.5, 50, 0.18); stripe(-27, 0.5, 0.18, 22); stripe(23, 0.5, 0.18, 22);
  // unit pads
  const pad = (x, z, w, d) => { const p = mesh(new THREE.BoxGeometry(w, 0.12, d), M.slab, x, 0.06, z); p.castShadow = false; root.add(p); };
  pad(-10, 0, 6, 6); pad(5, -3, 6, 6); pad(12.5, 2, 6, 5); pad(3.5, 5.5, 6.5, 3.2); pad(-24.5, -1.5, 8, 9); pad(19.5, 7, 7, 7);

  // pipe rack along z = -7.4
  const rack = group('rack', 'Pipe rack');
  for (let x = -17; x <= 15; x += 4) {
    for (const z of [-8.2, -6.6]) rack.add(mesh(new THREE.BoxGeometry(0.25, 8, 0.25), M.struct, x, 4, z));
    for (const y of [5.4, 7.2]) rack.add(mesh(new THREE.BoxGeometry(0.2, 0.2, 1.8), M.dark, x, y - 0.25, -7.4));
  }
  for (const y of [5.15, 6.95]) for (const z of [-8.2, -6.6]) rack.add(mesh(new THREE.BoxGeometry(32.5, 0.18, 0.18), M.dark, -1, y, z));

  // cooling tower
  const ct = group('ct', 'Cooling tower');
  ct.add(mesh(new THREE.BoxGeometry(7, 4.2, 4.5), M.white, -4, 2.1, -15));
  for (let i = 0; i < 9; i++) ct.add(mesh(new THREE.BoxGeometry(6.6, 0.08, 0.06), M.dark, -4, 0.6 + i * 0.36, -12.73));
  ct.add(mesh(new THREE.CylinderGeometry(1.5, 1.7, 1.4, 40, 1, true), M.red, -4, 4.9, -15));
  const fan = new THREE.Group(); fan.position.set(-4, 5.3, -15); ct.add(fan);
  for (let i = 0; i < 5; i++) { const b = mesh(new THREE.BoxGeometry(1.35, 0.03, 0.28), M.dark); b.position.x = 0.7; const h = new THREE.Group(); h.rotation.y = i * 2 * PI / 5; h.add(b); fan.add(h); }
  ct.add(mesh(new THREE.BoxGeometry(7.4, 0.25, 4.9), M.redDark, -4, 4.3, -15));
  anim.push((dt) => { fan.rotation.y += dt * 4; });
  label(ct, V(-4, 6.6, -15), 'CT-101', 'Cooling water');

  // control room
  const cr = group('control', 'Control room');
  cr.add(mesh(new THREE.BoxGeometry(9, 3.6, 5.5), M.white, -22, 1.8, 15));
  cr.add(mesh(new THREE.BoxGeometry(9.2, 0.3, 5.7), M.grey || M.white, -22, 3.75, 15));
  cr.add(mesh(new THREE.BoxGeometry(9.06, 0.35, 5.56), M.red, -22, 3.45, 15));
  const win = mesh(new THREE.BoxGeometry(7.6, 1.1, 0.05), M.glass, -22, 2.2, 12.24); cr.add(win);
  cr.add(mesh(new THREE.BoxGeometry(1.2, 2.2, 0.06), M.dark, -18.6, 1.1, 12.23));
  label(cr, V(-22, 4.6, 15), 'Control room', 'DCS · operator console');

  // ===================== FEEDS =====================
  const feedRows = [
    { key: 'feedA', z: -4.5, name: 'A feed', sub: 'Stream 1 · tube trailer', xmv: 2, mi: 0, unit: 'kscmh', tagId: 'FI-1', fn: (c) => c.F1 / 11.2, kind: 'feed' },
    { key: 'feedD', z: -1.5, name: 'D feed', sub: 'Stream 2 · liquid bullet', xmv: 0, mi: 1, unit: 'kg/h', tagId: 'FI-2', fn: (c) => c.F2 / 112, kind: 'feed' },
    { key: 'feedE', z: 1.5, name: 'E feed', sub: 'Stream 3 · liquid bullet', xmv: 1, mi: 2, unit: 'kg/h', tagId: 'FI-3', fn: (c) => c.F3 / 98, kind: 'feed' },
  ];
  for (const f of feedRows) {
    const g = group(f.key, f.name);
    if (f.key === 'feedA') {
      const fr = mesh(new THREE.BoxGeometry(6, 0.25, 2.4), M.dark, -25, 0.55, f.z); g.add(fr);
      for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) {
        const t = mesh(new THREE.CapsuleGeometry(0.34, 5.0, 8, 20), M.white, -25, 1.05 + j * 0.7, f.z - 0.75 + i * 0.75); t.rotation.z = PI / 2; g.add(t);
      }
      g.add(mesh(new THREE.BoxGeometry(0.2, 1.9, 2.4), M.red, -27.9, 1.3, f.z));
      g.add(mesh(new THREE.BoxGeometry(0.2, 1.9, 2.4), M.red, -22.1, 1.3, f.z));
      pipe([[-22.0, 1.4, f.z], [-21, 1.4, f.z], [-21, 2.4, f.z], [-16, 2.4, f.z]], { kind: 'feed', fn: (p) => f.fn(p.c), key: f.key, parent: g, T: () => 45 });
    } else {
      const t = mesh(new THREE.CapsuleGeometry(0.85, 3.6, 10, 32), M.white, -25, 1.55, f.z); t.rotation.z = PI / 2; g.add(t);
      g.add(mesh(new THREE.CylinderGeometry(0.87, 0.87, 0.35, 32), M.red, -25, 1.55, f.z).rotateZ(PI / 2));
      for (const sx of [-26.4, -23.6]) g.add(mesh(new THREE.BoxGeometry(0.35, 0.9, 1.5), M.dark, sx, 0.45, f.z));
      // small feed pump
      g.add(mesh(cyl(0.22, 0.6, M.red, 16).rotateZ(PI / 2), M.red, -21.3, 0.45, f.z));
      pipe([[-22.6, 1.0, f.z], [-21.7, 0.45, f.z]], { r: 0.08, parent: g });
      pipe([[-21.0, 0.45, f.z], [-20.6, 0.45, f.z], [-20.6, 2.4, f.z], [-16, 2.4, f.z]], { kind: 'feed', fn: (p) => f.fn(p.c), key: f.key, parent: g, T: (p) => (f.key === 'feedD' ? p.c.D.TD : 45) });
    }
    valve(g, V(-18.6, 2.4, f.z), 'x', f.xmv, null);
    tag(g, V(-18.6, 3.65, f.z), f.tagId, f.unit, (p) => p.meas[f.mi]);
    label(g, V(-25, 3.6, f.z), f.name, f.sub, f.key);
    focus[f.key] = { pos: V(-15, 8, f.z + 10), target: V(-22, 1.5, f.z) };
  }
  // reactor feed manifold & header
  const hdr = group('header', 'Reactor feed header');
  pipe([[-16, 2.4, -4.5], [-16, 2.4, -0.2]], { r: 0.17, kind: 'feed', fn: (p) => (p.c.F1 + p.c.F2) / 125, parent: hdr, key: 'header', T: (p) => (p.c.F1 * 45 + p.c.F2 * p.c.D.TD) / Math.max(1e-6, p.c.F1 + p.c.F2) });
  pipe([[-16, 2.4, 1.5], [-16, 2.4, 0.2]], { r: 0.17, kind: 'feed', fn: (p) => p.c.F3 / 98, parent: hdr, key: 'header', T: () => 45 });
  pipe([[-16, 2.4, 0], [-11.75, 2.4, 0]], { r: 0.22, kind: 'gas', fn: (p) => p.c.F6 / 1890, parent: hdr, key: 'header', T: (p) => p.c.Tfeed });
  // analyzer shelter on header
  hdr.add(mesh(new THREE.BoxGeometry(1.2, 2.0, 1.0), M.white, -13.8, 1.0, -2.2));
  hdr.add(mesh(new THREE.BoxGeometry(1.35, 0.15, 1.15), M.red, -13.8, 2.05, -2.2));
  pipe([[-13.8, 2.4, 0], [-13.8, 2.4, -1.4], [-13.8, 1.7, -1.4]], { r: 0.03, parent: hdr });
  tag(hdr, V(-13.8, 3.0, -2.2), 'AI-6 A', 'mol%', (p) => p.meas[22], 'an');
  tag(hdr, V(-14.6, 3.3, 0), 'FI-6', 'kscmh', (p) => p.meas[5]);

  // A & C feed header (stream 4) → stripper
  const fc = group('feedC', 'A & C feed');
  fc.add(mesh(new THREE.BoxGeometry(1.4, 1.4, 1.4), M.white, -28.5, 0.7, 9));
  fc.add(mesh(new THREE.BoxGeometry(1.5, 0.12, 1.5), M.red, -28.5, 1.45, 9));
  fc.add(mesh(new THREE.TorusGeometry(0.25, 0.04, 8, 24), M.red, -27.7, 1.5, 9.0));
  pipe([[-27.8, 0.6, 9], [10.4, 0.6, 9], [10.4, 0.6, 2], [10.4, 2.6, 2], [11.1, 2.6, 2]], { r: 0.18, kind: 'feed', fn: (p) => p.c.F4 / 410, key: 'feedC', parent: fc, T: (p) => p.c.D.T4 });
  valve(fc, V(-19, 0.6, 9), 'x', 3, null);
  tag(fc, V(-19, 1.85, 9), 'FI-4', 'kscmh', (p) => p.meas[3]);
  label(fc, V(-28.5, 2.6, 9), 'A & C feed', 'Stream 4 · C header', 'feedC');
  for (let x = -24; x <= 8; x += 4) fc.add(mesh(new THREE.BoxGeometry(0.5, 0.4, 0.5), M.slab, x, 0.2, 9));
  focus.feedC = { pos: V(-18, 7, 20), target: V(-22, 0.8, 9) };

  // ===================== REACTOR R-101 =====================
  // true scale: πR²H + 2·(π/3)R³ = 36.8 m³ (the modeled reactor volume) for R = 1.40 m, H = 5.0 m
  const RX = -10, RZ = 0, RR = 1.40, RY0 = 2.0, RH = 5.0;
  const rg = group('reactor', 'R-101 Reactor');
  legs(rg, RX, RZ, 1.1, RY0 - 0.6, 4, 0.12);
  const rv = vessel(rg, { x: RX, z: RZ, r: RR, y0: RY0, h: RH });
  const rliq = liquid(rg, { x: RX, z: RZ, r: RR, y0: RY0, h: RH });
  // cooling coil (helix)
  const helix = new THREE.Curve(); helix.getPoint = (t) => V(RX + 1.08 * Math.cos(t * 2 * PI * 7), RY0 + 0.4 + t * 3.6, RZ + 1.08 * Math.sin(t * 2 * PI * 7));
  rg.add(mesh(new THREE.TubeGeometry(helix, 420, 0.06, 8, false), M.copper));
  // sparger ring
  const sp = mesh(new THREE.TorusGeometry(0.72, 0.06, 8, 40), M.steel, RX, RY0 + 0.15, RZ); sp.rotation.x = PI / 2; rg.add(sp);
  pipe([[RX - 1.75, 2.4, RZ], [RX - 0.72, 2.4, RZ], [RX - 0.72, RY0 + 0.15, RZ]], { r: 0.09, parent: rg });
  // agitator
  const shaft = new THREE.Group(); shaft.position.set(RX, 0, RZ); rg.add(shaft);
  shaft.add(mesh(cyl(0.07, 6.3, M.steel, 12), M.steel, 0, RY0 + 3.6, 0));
  for (const yy of [RY0 + 0.9, RY0 + 2.6]) {
    shaft.add(mesh(cyl(0.18, 0.25, M.steel, 16), M.steel, 0, yy, 0));
    for (let i = 0; i < 4; i++) { const bl = mesh(new THREE.BoxGeometry(0.6, 0.3, 0.05), M.red); const h = new THREE.Group(); h.rotation.y = i * PI / 2; bl.position.x = 0.38; h.add(bl); h.position.y = yy; shaft.add(h); }
  }
  // motor + gearbox
  rg.add(mesh(cyl(0.5, 0.35, M.dark, 32), M.dark, RX, rv.top + 0.2, RZ));
  rg.add(mesh(new THREE.BoxGeometry(0.9, 0.7, 0.9), M.red, RX, rv.top + 0.7, RZ));
  rg.add(mesh(cyl(0.38, 1.1, M.white, 28), M.white, RX, rv.top + 1.6, RZ));
  for (let i = 0; i < 12; i++) { const a = i / 12 * 2 * PI; rg.add(mesh(new THREE.BoxGeometry(0.04, 0.9, 0.1), M.steel, RX + 0.4 * Math.cos(a), rv.top + 1.6, RZ + 0.4 * Math.sin(a)).rotateY(-a)); }
  rg.add(mesh(cyl(0.3, 0.08, M.red, 20), M.red, RX, rv.top + 2.2, RZ));
  // nozzles
  rg.add(mesh(cyl(0.22, 0.6, M.white, 20), M.white, RX + 0.6, rv.top - 0.1, RZ));
  platform(rg, RX, RZ, RY0 + RH - 0.2, RR + 0.05, RR + 1.0);
  ladder(rg, RX - RR - 0.75, RZ - 0.9, 0.0, RY0 + RH + 0.8, PI / 2);
  // effluent line to condenser (stream 7)
  pipe([[RX + 0.6, rv.top + 0.2, RZ], [RX + 0.6, 9.6, RZ], [RX + 0.6, 9.6, -3], [-5.2, 9.6, -3], [-5.2, 6.75, -3]], { r: 0.24, kind: 'gas', fn: (p) => p.c.F7 / 1490, key: 'reactor', parent: rg, T: (p) => p.TR });
  // cooling water (XMV10)
  pipe([[-9.2, 5.15, -7.8], [-9.2, 5.15, -3.2], [-9.2, 2.6, -3.2], [-9.2, 2.6, -1.45]], { r: 0.12, mat: M.cwPipe, kind: 'cw', fn: (p) => p.valve[9] / 41, key: 'reactor', parent: rg, T: (p) => p.c.D.TcwR });
  pipe([[-10.9, 5.9, -1.45], [-10.9, 5.9, -3.2], [-10.9, 5.15, -3.2], [-10.9, 5.15, -7.0]], { r: 0.12, mat: M.cwPipe, kind: 'cw', fn: (p) => p.valve[9] / 41, key: 'reactor', parent: rg, T: (p) => p.c.TcwRout });
  valve(rg, V(-9.2, 4.0, -3.2), 'y', 9, 'XMV10');
  tag(rg, V(RX - 2.4, 6.6, RZ + 1.0), 'PI-7', 'kPa', (p) => p.meas[6], '', true);
  tag(rg, V(RX - 2.4, 4.4, RZ + 1.0), 'LI-8', '%', (p) => p.meas[7], '', true);
  tag(rg, V(RX - 2.4, 2.6, RZ + 1.4), 'TI-9', '°C', (p) => p.meas[8], '', true);
  tag(rg, V(-10.9, 7.0, -3.3), 'TI-21', '°C', (p) => p.meas[20]);
  label(rg, V(RX, rv.top + 3.1, RZ), 'R-101 Reactor', 'A+C+D→G · A+C+E→H', 'reactor');
  focus.reactor = { pos: V(RX + 6, 8.5, RZ + 11), target: V(RX, 4.6, RZ) };
  const rBub = bubbles(rg, 160, () => { const a = Math.random() * 2 * PI, rr = Math.sqrt(Math.random()) * 1.05; return V(RX + rr * Math.cos(a), RY0 + 0.15, RZ + rr * Math.sin(a)); });

  // ===================== CONDENSER E-101 =====================
  const EX = -3, EY = 6.0, EZ = -3, EL = 5.0, ER = 0.72;
  const eg = group('condenser', 'E-101 Condenser');
  const eShell = new THREE.Group(); eg.add(eShell);
  const eMat = M.white.clone(); thermalMats.push(eMat);
  const shellFull = mesh(new THREE.CylinderGeometry(ER, ER, EL, 48, 1, true), eMat, EX, EY, EZ); shellFull.rotation.z = PI / 2;
  const shellCut = new THREE.Group();
  const sc1 = mesh(new THREE.CylinderGeometry(ER, ER, EL, 48, 1, true, PI * 0.5, PI * 1.5), eMat, EX, EY, EZ); sc1.rotation.z = PI / 2;
  const sc2 = mesh(new THREE.CylinderGeometry(ER * 0.98, ER * 0.98, EL, 48, 1, true, PI * 0.5, PI * 1.5), M.inner, EX, EY, EZ); sc2.rotation.z = PI / 2;
  shellCut.add(sc1, sc2);
  eShell.add(shellFull, shellCut);
  for (const sx of [-1, 1]) {
    const ch = mesh(new THREE.SphereGeometry(ER, 32, 12, 0, 2 * PI, 0, PI / 2), eMat, EX + sx * EL / 2, EY, EZ); ch.rotation.z = -sx * PI / 2; ch.scale.y = 0.6; eg.add(ch);
    eg.add(mesh(cyl(ER + 0.08, 0.12, M.red, 40).rotateZ(PI / 2), M.red, EX + sx * EL / 2, EY, EZ));
  }
  const tubes = new THREE.InstancedMesh(cyl(0.045, EL - 0.1, M.steel, 8), M.steel, 37); eg.add(tubes);
  { const d = new THREE.Object3D(); let k = 0; for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) { if (k >= 37 || i * i + j * j > 10) continue; d.position.set(EX, EY + i * 0.16, EZ + j * 0.16); d.rotation.set(0, 0, PI / 2); d.updateMatrix(); tubes.setMatrixAt(k++, d.matrix); } tubes.count = k; }
  const eLiq = mesh(new THREE.BoxGeometry(EL - 0.2, 0.18, ER * 1.1), M.liquidLight, EX, EY - ER + 0.18, EZ); eg.add(eLiq);
  // support frame
  for (const sx of [-1.6, 1.6]) for (const sz of [-0.6, 0.6]) eg.add(mesh(new THREE.BoxGeometry(0.18, EY - 0.5, 0.18), M.struct, EX + sx, (EY - 0.5) / 2, EZ + sz));
  for (const sx of [-1.6, 1.6]) eg.add(mesh(new THREE.BoxGeometry(0.4, 0.4, 1.6), M.dark, EX + sx, EY - ER + 0.05, EZ));
  eg.add(mesh(new THREE.BoxGeometry(3.6, 0.15, 1.5), M.grate, EX, EY - 0.9, EZ));
  // condensate + vapour to separator (stream 7 cooled)
  pipe([[-0.6, 5.45, -3], [2.9, 5.45, -3]], { r: 0.22, kind: 'gas', fn: (p) => p.c.F7 / 1490, key: 'condenser', parent: eg, T: (p) => p.TS });
  // condenser CW (XMV11)
  pipe([[-1.3, 5.15, -7.8], [-1.3, 5.15, -4.6], [-1.3, 6.3, -4.6], [-1.3, 6.3, -3.6]], { r: 0.1, mat: M.cwPipe, kind: 'cw', fn: (p) => p.valve[10] / 18, key: 'condenser', parent: eg, T: (p) => p.c.D.TcwC });
  pipe([[-4.7, 6.3, -3.6], [-4.7, 6.3, -4.6], [-4.7, 5.15, -4.6], [-4.7, 5.15, -7.0]], { r: 0.1, mat: M.cwPipe, kind: 'cw', fn: (p) => p.valve[10] / 18, key: 'condenser', parent: eg, T: (p) => p.c.TcwCout });
  valve(eg, V(-1.3, 5.15, -5.9), 'z', 10, 'XMV11');
  tag(eg, V(-4.7, 7.2, -4.6), 'TI-22', '°C', (p) => p.meas[21]);
  label(eg, V(EX, EY + 1.6, EZ), 'E-101 Condenser', 'shell & tube', 'condenser');
  focus.condenser = { pos: V(EX + 3, 9.5, EZ + 8), target: V(EX, EY, EZ) };
  const drops = bubbles(eg, 40, () => V(EX - EL / 2 + 0.3 + Math.random() * (EL - 0.6), EY + 0.35, EZ + (Math.random() - 0.5) * 0.7), M.liquidLight, 0.035);

  // ===================== SEPARATOR V-101 =====================
  // true scale: πR²H + 2·(π/3)R³ = 99.1 m³ (the modeled separator volume) for R = 2.15 m, H = 5.4 m
  const SX = 5, SZ = -3, SR = 2.15, SY0 = 1.9, SH = 5.4;
  const sg = group('separator', 'V-101 Separator');
  legs(sg, SX, SZ, 1.7, SY0 - 0.7, 4, 0.13);
  const sv = vessel(sg, { x: SX, z: SZ, r: SR, y0: SY0, h: SH, cutCenter: PI / 2.2 });
  const sliq = liquid(sg, { x: SX, z: SZ, r: SR, y0: SY0, h: SH });
  const mist = mesh(new THREE.CylinderGeometry(SR * 0.95, SR * 0.95, 0.3, 40), new THREE.MeshStandardMaterial({ color: 0xa9adb2, roughness: 0.9, wireframe: true }), SX, SY0 + SH - 0.4, SZ); sg.add(mist);
  sg.add(mesh(new THREE.BoxGeometry(0.1, 1.0, 1.2), M.steel, SX - SR + 0.5, 5.3, SZ));
  platform(sg, SX, SZ, SY0 + SH - 0.1, SR + 0.05, SR + 1.0, PI * 0.1, PI * 0.35);
  ladder(sg, SX + SR + 0.75, SZ - 0.9, 0, SY0 + SH + 0.9, -PI / 2);
  // vapour out top → compressor suction & purge
  pipe([[SX, sv.top, SZ], [SX, 9.3, SZ], [SX, 9.3, 5.5], [SX, 2.05, 5.5]], { r: 0.24, kind: 'gas', fn: (p) => (p.c.Fcomp) / 1335, key: 'separator', parent: sg, rad: 0.6, T: (p) => p.TS });
  tag(sg, V(SX - 3.05, 6.8, SZ + 1.0), 'PI-13', 'kPa', (p) => p.meas[12], '', true);
  tag(sg, V(SX - 3.05, 4.6, SZ + 1.0), 'LI-12', '%', (p) => p.meas[11], '', true);
  tag(sg, V(SX - 3.05, 2.6, SZ + 1.4), 'TI-11', '°C', (p) => p.meas[10]);
  label(sg, V(SX, sv.top + 1.6, SZ), 'V-101 Separator', 'vapour / liquid', 'separator');
  focus.separator = { pos: V(SX + 7, 8, SZ + 11), target: V(SX, 4.5, SZ) };
  // separator underflow → P-102 → stripper (XMV7)
  const p2 = new THREE.Group(); sg.add(p2);
  pipe([[SX, sv.bot, SZ], [SX, 0.45, SZ], [7.2, 0.45, SZ], [7.2, 0.45, -1.0], [7.5, 0.45, -1.0]], { r: 0.12, kind: 'liquid', fn: (p) => p.c.Q10 / 29, key: 'separator', parent: sg, T: (p) => p.TS });
  const pumpG = (parent, x, z, rotY, key) => {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rotY; parent.add(g);
    g.add(mesh(new THREE.BoxGeometry(1.8, 0.18, 0.7), M.dark, 0.5, 0.09, 0));
    g.add(mesh(cyl(0.32, 0.25, M.redDark, 24).rotateX(PI / 2), M.redDark, 0, 0.45, 0));
    g.add(mesh(cyl(0.24, 0.8, M.red, 20).rotateZ(PI / 2), M.red, 0.85, 0.42, 0));
    for (let i = 0; i < 8; i++) { const a = i / 8 * 2 * PI; g.add(mesh(new THREE.BoxGeometry(0.75, 0.03, 0.03), M.redDark, 0.85, 0.42 + 0.25 * Math.cos(a), 0.25 * Math.sin(a))); }
    const cpl = mesh(cyl(0.1, 0.18, M.steel, 12).rotateZ(PI / 2), M.steel, 0.35, 0.42, 0); g.add(cpl);
    const fanCap = new THREE.Group(); fanCap.position.set(1.28, 0.42, 0); g.add(fanCap);
    for (let i = 0; i < 4; i++) { const b = mesh(new THREE.BoxGeometry(0.02, 0.36, 0.06), M.steel); b.rotation.x = i * PI / 4; fanCap.add(b); }
    if (key) g.traverse((o) => (o.userData.pick = key));
    return { g, spin: fanCap, cpl };
  };
  const P102 = pumpG(sg, 7.6, -1.0, 0, 'separator');
  pipe([[7.9, 0.8, -1.0], [8.0, 0.8, -1.0], [8.0, 7.6, -1.0], [8.0, 7.6, 2.0], [11.05, 7.6, 2.0]], { r: 0.12, kind: 'liquid', fn: (p) => p.c.Q10 / 29, key: 'separator', parent: sg, T: (p) => p.TS });
  valve(sg, V(8.0, 4.0, -1.0), 'y', 6, 'XMV7');
  tag(sg, V(8.9, 5.4, -1.0), 'FI-14', 'm³/h', (p) => p.meas[13]);
  label(sg, V(7.8, 1.6, -1.0), 'P-102', '', 'separator');

  // ===================== COMPRESSOR K-101 =====================
  const kg = group('compressor', 'K-101 Recycle compressor');
  kg.add(mesh(new THREE.BoxGeometry(6.0, 0.3, 2.4), M.dark, 3.2, 0.15, 5.5));
  const casing = mesh(cyl(0.75, 1.5, M.white, 40).rotateZ(PI / 2), M.white, 5.0, 1.3, 5.5); kg.add(casing);
  kg.add(mesh(new THREE.TorusGeometry(0.75, 0.25, 16, 40), M.white, 4.6, 1.3, 5.5).rotateY(PI / 2));
  kg.add(mesh(cyl(0.78, 0.12, M.red, 40).rotateZ(PI / 2), M.red, 5.78, 1.3, 5.5));
  kg.add(mesh(cyl(0.3, 0.75, M.white, 24), M.white, 5.0, 1.85, 5.5));
  kg.add(mesh(cyl(0.25, 0.9, M.white, 24).rotateX(PI / 2), M.white, 5.0, 1.0, 6.3));
  const guard = mesh(new THREE.BoxGeometry(0.9, 0.7, 0.8), M.red, 3.7, 1.25, 5.5); kg.add(guard);
  const shaftK = mesh(cyl(0.08, 0.95, M.steel, 12).rotateZ(PI / 2), M.steel, 3.7, 1.25, 5.5); kg.add(shaftK);
  kg.add(mesh(new THREE.BoxGeometry(2.4, 1.4, 1.4), M.white, 2.0, 1.0, 5.5));
  for (let i = 0; i < 10; i++) kg.add(mesh(new THREE.BoxGeometry(2.2, 0.04, 1.5), M.steel, 2.0, 0.45 + i * 0.12, 5.5));
  const motFan = new THREE.Group(); motFan.position.set(0.7, 1.0, 5.5); kg.add(motFan);
  kg.add(mesh(cyl(0.6, 0.15, M.redDark, 30).rotateZ(PI / 2), M.redDark, 0.72, 1.0, 5.5));
  for (let i = 0; i < 6; i++) { const b = mesh(new THREE.BoxGeometry(0.03, 1.0, 0.12), M.steel); b.rotation.x = i * PI / 6; motFan.add(b); }
  // discharge → reactor feed header (stream 8)
  pipe([[5.0, 1.0, 6.75], [5.0, 1.0, 7.6], [-14.5, 1.0, 7.6], [-14.5, 1.0, 0.45], [-14.5, 2.2, 0.45]], { r: 0.22, kind: 'gas', fn: (p) => p.c.F8 / 1200, key: 'compressor', parent: kg, rad: 0.6, T: (p) => p.c.Trec });
  // anti-surge / recycle bypass (XMV5)
  pipe([[3.4, 1.0, 7.6], [3.4, 3.7, 7.6], [5.0, 3.7, 7.6], [5.0, 3.7, 5.5]], { r: 0.12, kind: 'gas', fn: (p) => (p.c.Fcomp - p.c.F8) / 150, key: 'compressor', parent: kg, T: (p) => p.c.Trec });
  valve(kg, V(4.2, 3.7, 7.6), 'x', 4, 'XMV5');
  tag(kg, V(1.2, 2.6, 5.5), 'JI-20', 'kW', (p) => p.meas[19], '', true);
  tag(kg, V(-2, 2.0, 7.6), 'FI-5', 'kscmh', (p) => p.meas[4]);
  label(kg, V(3.2, 3.3, 4.2), 'K-101 Compressor', 'recycle gas', 'compressor');
  focus.compressor = { pos: V(9, 5.5, 13), target: V(3.4, 1.2, 5.5) };
  anim.push((dt, p) => { const w = p.c.W / 346; shaftK.rotation.x += dt * 25 * w; motFan.rotation.x += dt * 25 * w; });

  // ===================== PURGE & FLARE =====================
  const pg = group('purge', 'Purge & flare');
  pipe([[SX, 9.3, SZ], [14.3, 9.3, SZ], [14.3, 9.3, -11], [14.3, 1.8, -11], [15.55, 1.8, -11]], { r: 0.1, kind: 'purge', fn: (p) => p.c.F9 / 15, key: 'purge', parent: pg, T: (p) => p.TS });
  valve(pg, V(9.5, 9.3, SZ), 'x', 5, 'XMV6');
  tag(pg, V(11.5, 10.5, SZ), 'FI-10', 'kscmh', (p) => p.meas[9], '', true);
  pg.add(mesh(new THREE.BoxGeometry(1.0, 1.6, 0.9), M.white, 12.3, 0.8, -4.9));
  pg.add(mesh(new THREE.BoxGeometry(1.1, 0.12, 1.0), M.red, 12.3, 1.66, -4.9));
  tag(pg, V(12.3, 2.4, -4.9), 'AI-9 B', 'mol%', (p) => p.meas[29], 'an');
  const FX = 16, FZ = -11;
  pg.add(mesh(cyl(1.0, 0.4, M.slab, 24), M.slab, FX, 0.2, FZ));
  pg.add(mesh(new THREE.CylinderGeometry(0.32, 0.45, 17, 24), M.white, FX, 8.9, FZ));
  for (let y = 2; y < 17; y += 3) pg.add(mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.5, 24), M.red, FX, y, FZ));
  pg.add(mesh(new THREE.CylinderGeometry(0.42, 0.36, 0.7, 24), M.dark, FX, 17.6, FZ));
  for (let i = 0; i < 3; i++) { const a = i * 2 * PI / 3 + 0.4; const top = V(FX, 14, FZ), bot = V(FX + 8 * Math.cos(a), 0, FZ + 8 * Math.sin(a)); const len = top.distanceTo(bot); const w = mesh(cyl(0.015, len, M.dark, 4), M.dark); w.position.copy(top).add(bot).multiplyScalar(0.5); w.quaternion.setFromUnitVectors(V(0, 1, 0), top.clone().sub(bot).normalize()); pg.add(w); }
  const flame = new THREE.Group(); flame.position.set(FX, 18.0, FZ); pg.add(flame);
  const fOuter = new THREE.Mesh(new THREE.ConeGeometry(0.55, 2.4, 20, 1, true), new THREE.MeshBasicMaterial({ color: 0xff7b2e, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false }));
  const fInner = new THREE.Mesh(new THREE.ConeGeometry(0.3, 1.5, 16, 1, true), new THREE.MeshBasicMaterial({ color: 0xfff0a0, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
  fOuter.position.y = 1.2; fInner.position.y = 0.75; flame.add(fOuter, fInner);
  const fLight = new THREE.PointLight(0xff7733, 6, 14, 2); fLight.position.set(0, 1.0, 0); flame.add(fLight);
  label(pg, V(FX, 21.5, FZ), 'Flare', 'purge (stream 9)', 'purge');
  focus.purge = { pos: V(25, 14, 6), target: V(14, 10, -9) };
  anim.push((dt, p, t) => { const f = Math.max(0, p.c.F9 / 15); const s = 0.25 + 0.75 * Math.min(2, f); flame.visible = f > 0.02; const fl = 1 + 0.12 * Math.sin(t * 23) + 0.08 * Math.sin(t * 37); flame.scale.set(s * fl, s * (1 + 0.1 * Math.sin(t * 17)), s * fl); fLight.intensity = 5 * s; });

  // ===================== STRIPPER C-101 =====================
  const CX = 12, CZ = 2, CR = 0.95, CY0 = 2.0, CH = 10.0;
  const cg = group('stripper', 'C-101 Stripper');
  cg.add(mesh(new THREE.CylinderGeometry(1.05, 1.25, CY0 - 0.5, 32), M.white, CX, (CY0 - 0.5) / 2, CZ));
  const cv = vessel(cg, { x: CX, z: CZ, r: CR, y0: CY0, h: CH, cutCenter: PI / 2.3, cutLen: PI * 0.62 });
  // the base holds the modeled base volume V_C = 9 m³ (bottom head + 2.9 m of shell); above it, one tray per ideal stage N of the Kremser model
  const CBASE = 2.9;
  const cliq = liquid(cg, { x: CX, z: CZ, r: CR, y0: CY0, h: CBASE });
  cg.add(mesh(new THREE.CylinderGeometry(CR * 0.97, CR * 0.97, 0.05, 40), M.dark, CX, CY0 + CBASE + 0.1, CZ));   // chimney tray over the base
  const trays = [];
  for (let i = 0; i < 12; i++) {
    const tg0 = new THREE.Group(); cg.add(tg0);
    tg0.add(mesh(new THREE.CylinderGeometry(CR * 0.97, CR * 0.97, 0.04, 40), M.steel, CX, 0, CZ));
    tg0.add(mesh(new THREE.BoxGeometry(0.04, 0.5, CR * 1.3), M.steel, CX + (i % 2 ? 0.55 : -0.55), -0.25, CZ));
    const tl = mesh(new THREE.CylinderGeometry(CR * 0.94, CR * 0.94, 0.07, 40), M.liquidLight, CX, 0.055, CZ); tg0.add(tl);
    trays.push({ g: tg0, tl });
  }
  const trayTop = CY0 + CH - 0.5, trayBot = CY0 + CBASE + 0.6; let trayN = -1;
  platform(cg, CX, CZ, CY0 + 5.6, CR + 0.05, CR + 0.9, PI * 0.05, PI * 0.4);
  platform(cg, CX, CZ, CY0 + CH - 0.2, CR + 0.05, CR + 0.9, PI * 0.05, PI * 0.4);
  ladder(cg, CX + CR + 0.65, CZ - 0.7, 0, CY0 + CH + 0.9, -PI / 2);
  // reboiler (steam heated)
  const rb = mesh(new THREE.CapsuleGeometry(0.5, 1.6, 8, 24), M.white, 14.4, 1.25, CZ); rb.rotation.z = PI / 2; cg.add(rb);
  cg.add(mesh(cyl(0.52, 0.12, M.red, 30).rotateZ(PI / 2), M.red, 14.4, 1.25, CZ));
  for (const sx of [13.8, 15.0]) cg.add(mesh(new THREE.BoxGeometry(0.3, 0.75, 0.8), M.dark, sx, 0.37, CZ));
  pipe([[CX + 0.9, 2.3, CZ], [13.7, 2.3, CZ], [13.7, 1.7, CZ]], { r: 0.1, parent: cg });
  pipe([[15.1, 1.7, CZ], [15.1, 2.9, CZ], [CX + 0.9, 2.9, CZ]], { r: 0.1, kind: 'gas', fn: (p) => p.c.steam / 200, key: 'stripper', parent: cg });
  pipe([[20.5, 1.25, 0.4], [16.1, 1.25, 0.4], [16.1, 1.25, CZ], [15.4, 1.25, CZ]], { r: 0.1, kind: 'steam', fn: (p) => p.c.steam / 200, key: 'stripper', parent: cg });
  valve(cg, V(18.0, 1.25, 0.4), 'x', 8, 'XMV9');
  tag(cg, V(18.0, 3.6, 0.4), 'FI-19', 'kg/h', (p) => p.meas[18]);
  label(cg, V(20.8, 2.2, 0.4), 'Steam', 'LP header');
  // overhead (stream 5) back to reactor feed header via rack
  pipe([[CX, cv.top, CZ], [CX, 13.4, CZ], [CX, 13.4, -7.4], [CX, 7.45, -7.4], [-15.3, 7.45, -7.4], [-15.3, 7.45, 0], [-15.3, 2.6, 0]], { r: 0.18, kind: 'gas', fn: (p) => p.c.F5.reduce((s, x) => s + x, 0) / 470, key: 'stripper', parent: cg, rad: 0.7, T: (p) => p.TC });
  // bottoms product → P-101 → XMV8 → product tank
  pipe([[CX, cv.bot, CZ], [CX, 0.45, CZ], [CX, 0.45, 4.5], [13.3, 0.45, 4.5]], { r: 0.12, kind: 'liquid', fn: (p) => p.c.Q11 / 23, key: 'product', parent: cg, T: (p) => p.TC });
  const P101 = pumpG(cg, 13.4, 4.5, 0, 'product');
  pipe([[13.7, 0.8, 4.5], [16.2, 0.8, 4.5], [16.2, 5.3, 4.5], [16.2, 5.3, 7], [17.1, 5.3, 7]], { r: 0.12, kind: 'liquid', fn: (p) => p.c.Q11 / 23, key: 'product', parent: cg, T: (p) => p.TC });
  valve(cg, V(16.2, 2.6, 4.5), 'y', 7, 'XMV8');
  tag(cg, V(CX - 2.0, CY0 + CH - 0.6, CZ + 0.6), 'PI-16', 'kPa', (p) => p.meas[15]);
  tag(cg, V(CX - 2.0, CY0 + 3.6, CZ + 0.6), 'TI-18', '°C', (p) => p.meas[17], '', true);
  tag(cg, V(CX - 2.0, CY0 + 1.0, CZ + 0.9), 'LI-15', '%', (p) => p.meas[14], '', true);
  tag(cg, V(17.1, 3.4, 4.5), 'FI-17', 'm³/h', (p) => p.meas[16], '', true);
  const cLabel = label(cg, V(CX, cv.top + 1.9, CZ), 'C-101 Stripper', `${K.NS} ideal stages`, 'stripper');
  focus.stripper = { pos: V(CX + 7, 9, CZ + 11), target: V(CX, 6.0, CZ) };
  const cBub = bubbles(cg, 90, () => V(CX + (Math.random() - 0.5) * 1.3, CY0 + CBASE + 0.3, CZ + (Math.random() - 0.5) * 1.3), M.bubble, 0.05);

  // product tank & analyzer
  const tg = group('product', 'T-201 Product tank');
  const TX = 20, TZ = 7.5, TR = 2.4, TH = 4.6;
  tg.add(mesh(new THREE.CylinderGeometry(TR, TR, TH, 48, 1, true, PI * 0.35, PI * 1.55), M.white, TX, TH / 2 + 0.12, TZ));
  tg.add(mesh(new THREE.CylinderGeometry(TR * 0.985, TR * 0.985, TH, 48, 1, true, PI * 0.35, PI * 1.55), M.inner, TX, TH / 2 + 0.12, TZ));
  tg.add(mesh(new THREE.ConeGeometry(TR + 0.1, 0.8, 48, 1, false, PI * 0.35, PI * 1.55), M.white, TX, TH + 0.52, TZ));
  for (const yy of [1.0, 2.6]) tg.add(mesh(new THREE.CylinderGeometry(TR + 0.02, TR + 0.02, 0.28, 48, 1, true, PI * 0.35, PI * 1.55), M.red, TX, yy, TZ));
  const tliq = liquid(tg, { x: TX, z: TZ, r: TR, y0: 0.15, h: TH, head: 0.001 }); const tankLiq = thermalLiq.pop();
  tg.add(mesh(new THREE.BoxGeometry(1.0, 1.6, 0.9), M.white, 17.2, 0.8, 9.6));
  tg.add(mesh(new THREE.BoxGeometry(1.1, 0.12, 1.0), M.red, 17.2, 1.66, 9.6));
  tag(tg, V(17.2, 2.5, 9.6), 'AI-11 G', 'mol%', (p) => p.meas[39], 'an');
  tag(tg, V(17.2, 3.25, 9.6), 'AI-11 H', 'mol%', (p) => p.meas[40], 'an');
  label(tg, V(TX, TH + 1.9, TZ), 'T-201 Product', 'receiver · not in the TE model', 'product');
  focus.product = { pos: V(27, 8, 17), target: V(18, 2, 6) };
  const tankMat = new THREE.MeshStandardMaterial({ color: 0xb9bcc0, roughness: 0.6 });

  // ===================== information flow: sensors → control room → valves =====================
  const infoG = new THREE.Group(); infoG.visible = false; root.add(infoG);
  const CRPOS = V(-22, 4.0, 15);
  const AN_TAG = { 22: 'AI-6 A', 29: 'AI-9 B', 39: 'AI-11 G' };
  const tagFor = (pv) => tags.find((t) => (AN_TAG[pv] ? t.id === AN_TAG[pv] : (/^[A-Z]+-(\d+)$/.exec(t.id) || [])[1] == pv + 1));
  let infoSig = '', links = [];
  function link(a, b, color) {
    const mid = a.clone().add(b).multiplyScalar(0.5); mid.y = Math.max(a.y, b.y) + 4 + a.distanceTo(b) * 0.12;
    const curve = new THREE.QuadraticBezierCurve3(a, mid, b), len = curve.getLength();
    const tex = CHEV.clone(); tex.needsUpdate = true; tex.repeat.set(Math.max(2, Math.round(len / 1.6)), 1);
    const mat = new THREE.MeshBasicMaterial({ color, alphaMap: tex, transparent: true, depthWrite: false, depthTest: false, opacity: 0.95 });
    const base = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.28, depthWrite: false, depthTest: false });
    const m1 = new THREE.Mesh(new THREE.TubeGeometry(curve, 72, 0.1, 6, false), mat), m0 = new THREE.Mesh(new THREE.TubeGeometry(curve, 72, 0.05, 6, false), base);
    m1.renderOrder = 6; m0.renderOrder = 5; infoG.add(m0, m1);
    return { tex, mat, base };
  }
  function buildInfo(p) {
    infoG.children.slice().forEach((o) => { infoG.remove(o); o.geometry.dispose(); });
    links = [];
    const wp = new THREE.Vector3();
    p.ctrl.forEach((k, idx) => {
      const t = tagFor(k.pv); if (!t) return;
      t.o.getWorldPosition(wp); const up = link(wp.clone(), CRPOS.clone(), 0xc5050c);
      let down = null;
      if (k.casc == null) { const v = valves.find((vv) => vv.xmv === k.mv); if (v) { v.g.getWorldPosition(wp); down = link(CRPOS.clone(), wp.clone().add(V(0, 0.5, 0)), 0x282728); } }
      links.push({ idx, pv: k.pv, up, down });
    });
  }

  // ===================== per-frame update =====================
  const tmp = new THREE.Object3D();
  const SHELL0 = new THREE.Color(0xf6f5f2), LIQ0 = new THREE.Color(0xc5050c), LIQE = new THREE.Color(0x3a0002), GREY = new THREE.Color(0xb9bcc0), col = new THREE.Color();
  let lastView = 'standard';
  function update(p, dt, t, opts) {
    const c = p.c;
    // liquid surfaces sit where the modeled liquid volumes put them in the true vessel geometry
    rliq.setVol(c.VLR); sliq.setVol(c.VLS); cliq.setVol(c.VLC);
    // product receiver (illustrative, not part of the TE model): fills with stream 11 and is emptied every 60 m³
    tliq.set(0.1 + 0.8 * ((p.prodVol % 60) / 60));
    if (trayN !== K.NS) { // one tray per ideal stage of the stripper model
      trayN = K.NS; const n = Math.max(1, Math.min(trays.length, Math.round(K.NS))), sp = (trayTop - trayBot) / n;
      trays.forEach((tr, i) => { tr.g.visible = i < n; tr.g.position.y = trayTop - (i + 0.5) * sp; });
      cLabel.element.querySelector('small').textContent = `N = ${n} ideal stage${n > 1 ? 's' : ''}`;
    }
    eLiq.scale.y = 0.5 + Math.min(2, c.Lcond / 250);
    shaft.rotation.y += dt * 6 * p.valve[11] / 50;
    const vis = 1;
    rBub.step(dt, 0.9 * c.F6 / 1890 * vis, () => RY0 + rliq.level());
    drops.step(-dt, 0.7 * c.Lcond / 250, () => 1e9, (r) => V(EX - EL / 2 + 0.3 + r * (EL - 0.6), EY + 0.35, EZ + (Math.random() - 0.5) * 0.7));
    cBub.step(dt, 1.2 * (c.F4 + c.steam) / 600, () => CY0 + CH - 0.2);
    trays.forEach((tr) => { tr.tl.scale.y = 0.5 + Math.min(2, c.Q10 / 29); });
    P101.spin.rotation.x += dt * 20 * c.Q11 / 23; P102.spin.rotation.x += dt * 20 * c.Q10 / 29;
    for (const f of flows) {
      const v = Math.max(0, f.fn(p)) * Math.min(4, 0.6 + 0.4 * Math.log10(1 + opts.speed));
      f.tex.offset.x -= dt * v * 0.75; f.ov.visible = opts.flows && v > 0.003;
    }
    for (const v of valves) { const o = p.valve[v.xmv] / 100; v.ind.position.y = 0.18 + 0.32 * o; v.stem.position.y = 0.35 + 0.2 * o; }
    for (const a of anim) a(dt, p, t);
    // ---- thermal view: vessels, liquids and streams coloured by the modeled temperatures; grey = not modeled
    const view = opts.view || 'standard';
    if (view === 'thermal') {
      const TV = [p.TR, p.TS, p.TC];
      [rv.shell, sv.shell, cv.shell].forEach((m, i) => { thermalColor(TV[i], m.color); m.emissive.copy(m.color).multiplyScalar(0.18); });
      thermalColor(0.5 * (p.TR + p.TS), eMat.color); eMat.emissive.copy(eMat.color).multiplyScalar(0.18);
      thermalLiq.forEach((m, i) => { thermalColor(TV[i], m.color); m.emissive.copy(m.color).multiplyScalar(0.25); });
      for (const f of flows) f.mat.color.copy(f.T ? thermalColor(f.T(p), col) : GREY);
      tankLiq.color.copy(GREY); tankLiq.emissive.setRGB(0, 0, 0);
    } else if (lastView === 'thermal') {
      for (const m of thermalMats) { m.color.copy(SHELL0); m.emissive.setRGB(0, 0, 0); }
      for (const m of thermalLiq) { m.color.copy(LIQ0); m.emissive.copy(LIQE); }
      for (const f of flows) f.mat.color.set(STREAM_COL[f.kind]);
      tankLiq.color.copy(LIQ0); tankLiq.emissive.copy(LIQE);
    }
    // ---- information view: each loop's measurement travels to the control room and its command to the valve
    infoG.visible = view === 'info';
    if (view === 'info') {
      const sig = p.ctrl.map((k) => (k.casc != null ? 'c' : k.mv) + (k.disabled ? 'd' : '')).join(',');
      if (sig !== infoSig) { infoSig = sig; buildInfo(p); }
      const N = p.net || { delay: 0, loss: 0 }, sp = 0.9 / (1 + N.delay / 20), op = 0.95 * (1 - 0.75 * N.loss);
      for (const L of links) {
        const k = p.ctrl[L.idx], live = k.mode === 'AUTO' && !k.disabled, bad = p.sfault && p.sfault[L.pv];
        L.up.tex.offset.x -= dt * sp; L.up.mat.color.set(bad ? 0xe08a1e : 0xc5050c); L.up.mat.opacity = live ? op : 0.15;
        if (L.down) { L.down.tex.offset.x -= dt * sp; L.down.mat.opacity = live ? op : 0.12; }
      }
    }
    lastView = view;
    for (const k of Object.values(cutParts)) { k.full.visible = !opts.cutaway; k.cut.visible = opts.cutaway; }
    shellFull.visible = !opts.cutaway; shellCut.visible = opts.cutaway;
  }
  const GEOH = (r, h) => Math.PI * r * r * h;
  // drops fall: reuse bubble stepper with negative dt hack → simple custom
  drops.step = ((orig) => (dt, speed) => {
    const n = drops.im.count; const d = new THREE.Object3D();
    if (!drops._p) drops._p = Array.from({ length: n }, () => V(EX - EL / 2 + 0.3 + Math.random() * (EL - 0.6), EY - Math.random() * 0.5, EZ + (Math.random() - 0.5) * 0.8));
    for (let i = 0; i < n; i++) { const b = drops._p[i]; b.y -= Math.abs(dt) * (0.3 + speed) ; if (b.y < EY - ER + 0.25) { b.y = EY + 0.3; b.x = EX - EL / 2 + 0.3 + Math.random() * (EL - 0.6); } d.position.copy(b); d.updateMatrix(); drops.im.setMatrixAt(i, d.matrix); }
    drops.im.instanceMatrix.needsUpdate = true;
  })(drops.step);
  const cutParts = { r: rv, s: sv, c: cv };

  return { root, pick, update, tags, labels, focus, flows };
}
