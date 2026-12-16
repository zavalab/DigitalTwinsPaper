// 3D model of the lab distillation unit (Three.js). Real-world scale in metres.
// Everything that is driven by the simulation is updated in `update(col, dt)`.

import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';

const C = {
  steel: 0xb8bec6, darkSteel: 0x6d737b, alu: 0xd9dde2, glass: 0xcfe8ff, copper: 0xc27b4a,
  water: new THREE.Color(0x3d8bff), ethanol: new THREE.Color(0xffb84a),
  cold: new THREE.Color(0x2f6bff), hot: new THREE.Color(0xff3b2f),
};

const _v = new THREE.Vector3();

export function compositionColor(x, out = new THREE.Color()) {
  const t = Math.min(1, Math.max(0, x / 0.85));
  return out.copy(C.water).lerpHSL(C.ethanol, Math.pow(t, 0.7));
}
export function temperatureColor(T, out = new THREE.Color()) {
  const t = Math.min(1, Math.max(0, (T - 351) / (375 - 351)));
  return out.copy(C.cold).lerpHSL(C.hot, t);
}

function holeTexture() {
  const s = 256, cv = document.createElement('canvas');
  cv.width = cv.height = s;
  const g = cv.getContext('2d');
  g.fillStyle = '#9aa1a9'; g.fillRect(0, 0, s, s);
  g.fillStyle = '#1c1f24';
  const n = 8, p = s / n;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const ox = (r % 2) * p / 2;
    g.beginPath(); g.arc(c * p + p / 2 + ox, r * p + p / 2, p * 0.18, 0, Math.PI * 2); g.fill();
    if (ox && c === n - 1) { g.beginPath(); g.arc(p / 2 - p / 2, r * p + p / 2, p * 0.18, 0, Math.PI * 2); g.fill(); }
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function flowTexture(color) {
  const cv = document.createElement('canvas');
  cv.width = 128; cv.height = 8;
  const g = cv.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, 128, 8);
  const grd = g.createLinearGradient(0, 0, 128, 0);
  grd.addColorStop(0, 'rgba(0,0,0,1)'); grd.addColorStop(0.55, color); grd.addColorStop(0.7, '#fff'); grd.addColorStop(0.75, 'rgba(0,0,0,1)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 8);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// 2D shapes in the tray plane (x, z) for a circle of radius r with chords at +-d
function shapes(r, d) {
  const s = Math.sqrt(r * r - d * d), a = Math.atan2(s, d);
  const active = new THREE.Shape();
  active.moveTo(d, -s); active.lineTo(d, s);
  active.absarc(0, 0, r, a, Math.PI - a, false);
  active.lineTo(-d, -s);
  active.absarc(0, 0, r, Math.PI + a, 2 * Math.PI - a, false);
  const deck = new THREE.Shape();
  deck.moveTo(d, -s); deck.lineTo(d, s);
  deck.absarc(0, 0, r, a, 2 * Math.PI - a, false);
  const dc = new THREE.Shape();
  dc.moveTo(d, -s);
  dc.absarc(0, 0, r, -a, a, false);
  dc.lineTo(d, -s);
  return { active, deck, dc, s, a };
}

// Extrude a 2D (x,z) shape upward by `h` in +y, base at y = 0
function prism(shape, h, curveSegments = 32) {
  const geo = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false, curveSegments });
  geo.rotateX(-Math.PI / 2); // shape y -> -z, extrusion +z -> +y
  return geo;
}

function polyTube(points, radius, segs = 200) {
  const path = new THREE.CurvePath();
  for (let i = 0; i < points.length - 1; i++) path.add(new THREE.LineCurve3(points[i], points[i + 1]));
  return new THREE.TubeGeometry(path, segs, radius, 12, false);
}

let DOT = null;
function dotTexture() {
  if (DOT) return DOT;
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const g = cv.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.55, 'rgba(255,255,255,0.95)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.beginPath(); g.arc(32, 32, 32, 0, 7); g.fill();
  DOT = new THREE.CanvasTexture(cv);
  return DOT;
}

// Particle cloud with per-particle random seeds; positions are written every frame
function cloud(n, size, opacity = 0.95) {
  const pos = new Float32Array(n * 3), seed = new Float32Array(n * 3);
  for (let k = 0; k < seed.length; k++) seed[k] = Math.random();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffffff, size, transparent: true, opacity,
    depthWrite: false, map: dotTexture(), alphaTest: 0.05, sizeAttenuation: true }));
  pts.frustumCulled = false;
  pts.renderOrder = 20;
  return { pts, pos, seed, n };
}

// 3D labels: plain names; with a pick target they are clickable (click = details, double-click = fly to)
function label(text, cls = 'tag', pick = null) {
  const el = document.createElement('div');
  el.className = cls; el.textContent = text;
  if (pick) { el.classList.add('pickable'); el.dataset.pick = pick.pick; el.dataset.index = String(pick.index); el.title = 'Click for details'; }
  const o = new CSS2DObject(el);
  o.center.set(0, 0.5);
  return o;
}

export class Plant {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    scene.add(this.root);
    this.pickables = [];
    this.colorMode = 'composition';
    this.showLabels = true;
    this.cutaway = true;
    this.time = 0;
    this.mats = {
      steel: new THREE.MeshStandardMaterial({ color: C.steel, metalness: 0.85, roughness: 0.28 }),
      darkSteel: new THREE.MeshStandardMaterial({ color: C.darkSteel, metalness: 0.8, roughness: 0.4 }),
      alu: new THREE.MeshStandardMaterial({ color: C.alu, metalness: 0.6, roughness: 0.45 }),
      glass: new THREE.MeshPhysicalMaterial({ color: C.glass, metalness: 0, roughness: 0.04, transparent: true, opacity: 0.13,
        side: THREE.DoubleSide, depthWrite: false, clearcoat: 1, envMapIntensity: 1.5 }),
      jacket: new THREE.MeshStandardMaterial({ color: 0xe8e2d0, metalness: 0.75, roughness: 0.55, side: THREE.DoubleSide }),
      copper: new THREE.MeshStandardMaterial({ color: C.copper, metalness: 0.9, roughness: 0.3 }),
      deck: new THREE.MeshStandardMaterial({ map: holeTexture(), metalness: 0.7, roughness: 0.35, side: THREE.DoubleSide }),
      plate: new THREE.MeshStandardMaterial({ color: 0xa9b0b8, metalness: 0.8, roughness: 0.3, side: THREE.DoubleSide }),
    };
    this.mats.deck.map.repeat.set(1 / 0.03, 1 / 0.03);
  }

  // ---------------------------------------------------------------- build
  build(col) {
    // dispose previous
    this.root.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.element) o.element.remove(); });
    this.root.clear();
    this.pickables = [];
    this.feedValve = null;
    const G = col.cfg.geometry, N = col.N;
    const r = G.diameter / 2, TS = G.traySpacing;
    const d = Math.sqrt(r * r - (col.geo.lw / 2) ** 2);
    this.r = r; this.d = d; this.TS = TS;
    const y0 = 0.75, y1 = y0 + G.shellHeight;
    const bottomSpace = Math.max(0.15, (G.shellHeight - N * TS) / 2);
    this.y0 = y0; this.y1 = y1;
    this.trayY = (i) => y0 + bottomSpace + (N - i) * TS;
    const sh = shapes(r * 0.995, d);
    this.sh = sh;

    // ---------- column shell: flanged glass sections (one per tray) + steel end sections
    const shell = new THREE.Group(); shell.name = 'shell';
    const glassGeo = new THREE.CylinderGeometry(r + 0.004, r + 0.004, TS - 0.02, 48, 1, true);
    const flangeGeo = new THREE.CylinderGeometry(r + 0.04, r + 0.04, 0.03, 48);
    const flangeMat = new THREE.MeshStandardMaterial({ color: 0xc5050c, metalness: 0.35, roughness: 0.35 });
    for (let i = 1; i <= N; i++) {
      const g = new THREE.Mesh(glassGeo, this.mats.glass);
      g.position.y = this.trayY(i) + TS / 2 - 0.035;
      g.renderOrder = 10;
      shell.add(g);
      const f = new THREE.Mesh(flangeGeo, flangeMat);
      f.position.y = this.trayY(i) - 0.035 - 0.0;
      f.castShadow = true;
      shell.add(f);
    }
    const fTop = new THREE.Mesh(flangeGeo, flangeMat);
    fTop.position.y = this.trayY(1) + TS - 0.035; shell.add(fTop);
    // steel end sections
    const botH = this.trayY(N) - 0.035 - y0;
    const bot = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.004, r + 0.004, botH, 40, 1, true), this.mats.steel);
    bot.position.y = y0 + botH / 2; shell.add(bot);
    const topStart = this.trayY(1) + TS - 0.035;
    const topH = y1 - topStart;
    const top = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.004, r + 0.004, topH, 40, 1, true), this.mats.steel);
    top.position.y = topStart + topH / 2; shell.add(top);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(r + 0.004, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), this.mats.steel);
    cap.position.y = y1; shell.add(cap);
    // flange bolts
    const nFl = N + 1, nb = 8;
    const bolts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.005, 0.005, 0.05, 6), this.mats.steel, nFl * nb);
    const m4 = new THREE.Matrix4();
    let bi = 0;
    for (let k = 0; k < nFl; k++) {
      const yb = (k < N ? this.trayY(k + 1) : this.trayY(1) + TS) - 0.035;
      for (let j = 0; j < nb; j++) {
        const a = (j + 0.5) * Math.PI * 2 / nb;
        m4.makeTranslation(Math.cos(a) * (r + 0.03), yb, Math.sin(a) * (r + 0.03));
        bolts.setMatrixAt(bi++, m4);
      }
    }
    shell.add(bolts);
    this.root.add(shell);

    // insulation jacket (shown when operation.insulated), cut away on the camera side
    this.jacket = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.035, r + 0.035, G.shellHeight - 0.02, 48, 1, true, Math.PI * 0.15, Math.PI * 1.2), this.mats.jacket);
    this.jacket.position.y = y0 + G.shellHeight / 2;
    this.jacketFull = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.035, r + 0.035, G.shellHeight - 0.02, 48, 1, true), this.mats.jacket);
    this.jacketFull.position.y = this.jacket.position.y;
    this.root.add(this.jacket, this.jacketFull);
    // meshes whose open side (gap in thetaStart/thetaLength) should always face the camera
    this.facing = [{ mesh: this.jacket, gapCentre: Math.PI * 1.75 }];

    // ---------- trays
    this.trays = [];
    const deckGeo = prism(sh.deck, G.trayThickness * 2);
    const liqGeo = prism(sh.active, 1);   // unit height, scaled per frame
    const dcGeo = prism(sh.dc, 1);
    const weirGeo = new THREE.BoxGeometry(0.003, G.weirHeight, 2 * sh.s);
    const apronGeo = new THREE.BoxGeometry(0.002, TS - 0.012, 2 * sh.s);
    for (let i = 1; i <= N; i++) {
      const tg = new THREE.Group();
      tg.position.y = this.trayY(i);
      tg.rotation.y = i % 2 ? 0 : Math.PI; // downcomers alternate sides
      const deck = new THREE.Mesh(deckGeo, this.mats.deck.clone());
      deck.receiveShadow = true;
      deck.userData = { pick: 'tray', index: i };
      this.pickables.push(deck);
      const weir = new THREE.Mesh(weirGeo, this.mats.plate);
      weir.position.set(d, G.weirHeight / 2, 0);
      const apron = new THREE.Mesh(apronGeo, this.mats.plate);
      apron.position.set(d, -(TS - 0.012) / 2 + G.weirHeight + 0.004, 0);
      apron.position.y = G.weirHeight - (TS - 0.012) / 2 + 0.0;
      // clear liquid + froth
      const clearMat = new THREE.MeshPhysicalMaterial({ color: 0x3d8bff, transparent: true, opacity: 0.75, roughness: 0.1, metalness: 0, transmission: 0, depthWrite: false });
      const frothMat = new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, roughness: 0.9, depthWrite: false, emissive: 0x000000 });
      const clear = new THREE.Mesh(liqGeo, clearMat); clear.position.y = G.trayThickness * 2; clear.renderOrder = 5;
      const froth = new THREE.Mesh(liqGeo, frothMat); froth.position.y = G.trayThickness * 2; froth.renderOrder = 6;
      clear.userData = { pick: 'tray', index: i }; froth.userData = { pick: 'tray', index: i };
      this.pickables.push(clear, froth);
      // downcomer liquid (clear liquid backup measured from the tray below)
      const dcl = new THREE.Mesh(dcGeo, clearMat.clone());
      dcl.position.y = -TS; dcl.renderOrder = 5;
      // falling sheet over the weir
      const sheet = new THREE.Mesh(new THREE.PlaneGeometry(TS * 0.9, 2 * sh.s * 0.9), new THREE.MeshBasicMaterial({ color: 0xbfe0ff, transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthWrite: false }));
      sheet.rotation.z = Math.PI / 2; sheet.rotation.y = Math.PI / 2;
      sheet.position.set(d + 0.006, G.weirHeight - TS * 0.45, 0);
      sheet.rotation.set(0, Math.PI / 2, Math.PI / 2);
      // bubbles
      const nb = 160;
      const pos = new Float32Array(nb * 3), seed = new Float32Array(nb * 3);
      for (let k = 0; k < nb; k++) {
        let px, pz;
        do { px = (Math.random() * 2 - 1) * d; pz = (Math.random() * 2 - 1) * r; } while (px * px + pz * pz > (r * 0.95) ** 2);
        seed[3 * k] = px; seed[3 * k + 1] = Math.random(); seed[3 * k + 2] = pz;
      }
      const bg = new THREE.BufferGeometry();
      bg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const bubbles = new THREE.Points(bg, new THREE.PointsMaterial({ color: 0xffffff, size: 0.0045, transparent: true, opacity: 0.85, depthWrite: false }));
      bubbles.frustumCulled = false;
      // weeping drops under the deck
      const nw = 24, wpos = new Float32Array(nw * 3), wseed = new Float32Array(nw * 3);
      for (let k = 0; k < nw; k++) { wseed[3 * k] = (Math.random() * 2 - 1) * d * 0.9; wseed[3 * k + 1] = Math.random(); wseed[3 * k + 2] = (Math.random() * 2 - 1) * r * 0.6; }
      const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.BufferAttribute(wpos, 3));
      const weepPts = new THREE.Points(wg, new THREE.PointsMaterial({ color: 0x7fb6ff, size: 0.004, transparent: true, opacity: 0.9, depthWrite: false }));
      weepPts.frustumCulled = false;
      // thermowell + tag
      const tw = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.07, 8), this.mats.steel);
      tw.rotation.z = Math.PI / 2;
      const twg = new THREE.Group();
      twg.position.set(0, this.trayY(i) + 0.06, 0);
      twg.rotation.y = -Math.PI / 2;  // always on the same (front-left) side
      tw.position.set(r + 0.035, 0, 0);
      twg.add(tw);
      const tag = label(`Tray ${i}`, 'tag', { pick: 'tray', index: i });
      tag.position.set(r + 0.075, 0, 0);
      twg.add(tag);
      this.root.add(twg);

      // internal flow visualisation: vapour rising to the tray above, liquid crossing the deck and falling in the downcomer
      const vapF = cloud(110, 0.0055, 0.9);   // coloured by y_i (vapour leaving tray i)
      const liqX = cloud(60, 0.005, 1.0);   // coloured by x_i, crossing the deck towards the weir
      const liqD = cloud(50, 0.005, 1.0);   // coloured by x_i, falling through the downcomer to tray i+1
      tg.add(vapF.pts, liqX.pts, liqD.pts);
      tg.add(deck, weir, apron, clear, froth, dcl, sheet, bubbles, weepPts);
      this.root.add(tg);
      this.trays[i] = { group: tg, deck, clear, froth, dcl, sheet, bubbles, seed, weepPts, wseed, tag, tw: twg, vapF, liqX, liqD };
    }

    // vapour from the reboiler rising to the bottom tray
    this.bottomVap = cloud(110, 0.0055, 0.9);
    this.root.add(this.bottomVap.pts);
    this.flowView = true;
    // ---------- reboiler
    this.buildReboiler(col);
    // ---------- condenser, splitter, receivers, feed system, frame, pipes
    this.buildTop(col);
    this.buildFeed(col);
    this.buildReceivers(col);
    this.setLabels(this.showLabels);
  }

  buildReboiler() {
    const g = new THREE.Group(); g.name = 'reboiler';
    const R = 0.22, H = 0.52, yb = 0.1;
    this.reb = { R, H, yb };
    // shell with a sight-window opening facing the camera
    const shell = new THREE.Mesh(new THREE.CylinderGeometry(R, R, H, 48, 1, true, Math.PI * 0.35, Math.PI * 1.3), this.mats.steel);
    shell.position.y = yb + H / 2;
    const win = new THREE.Mesh(new THREE.CylinderGeometry(R, R, H, 24, 1, true, -Math.PI * 0.35, Math.PI * 0.7), this.mats.glass);
    win.position.y = yb + H / 2;
    const bottom = new THREE.Mesh(new THREE.SphereGeometry(R, 32, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), this.mats.steel);
    bottom.scale.y = 0.4; bottom.position.y = yb;
    const topHead = new THREE.Mesh(new THREE.SphereGeometry(R, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), this.mats.steel);
    topHead.scale.y = 0.25; topHead.position.y = yb + H;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(this.r + 0.004, this.r + 0.01, this.y0 - (yb + H), 32), this.mats.steel);
    neck.position.y = (this.y0 + yb + H) / 2;
    const liqMat = new THREE.MeshPhysicalMaterial({ color: 0x3d8bff, transparent: true, opacity: 0.7, roughness: 0.15, depthWrite: false });
    const liq = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.97, R * 0.97, 1, 40), liqMat);
    liq.renderOrder = 4;
    // electric immersion heater (U-tube)
    const pts = [];
    for (let k = 0; k <= 40; k++) {
      const t = k / 40 * Math.PI;
      pts.push(new THREE.Vector3(-0.15 + 0.3 * (k / 40), yb + 0.06 + 0.02 * Math.sin(t * 6), 0.05 * Math.cos(t)));
    }
    const heaterMat = new THREE.MeshStandardMaterial({ color: 0x555555, metalness: 0.7, roughness: 0.4, emissive: 0xff3300, emissiveIntensity: 0 });
    const heater = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 80, 0.008, 8, false), heaterMat);
    const glow = new THREE.PointLight(0xff5522, 0, 0.6, 2);
    glow.position.set(0, yb + 0.08, 0.05);
    // legs
    for (let k = 0; k < 3; k++) {
      const a = k * Math.PI * 2 / 3 + 0.5;
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, yb + 0.02, 8), this.mats.darkSteel);
      leg.position.set(Math.cos(a) * R * 0.8, (yb) / 2, Math.sin(a) * R * 0.8);
      g.add(leg);
    }
    // boiling bubbles
    const nb = 160, pos = new Float32Array(nb * 3), seed = new Float32Array(nb * 3);
    for (let k = 0; k < nb; k++) { const a = Math.random() * 6.283, rr = Math.sqrt(Math.random()) * R * 0.9; seed[3 * k] = Math.cos(a) * rr; seed[3 * k + 1] = Math.random(); seed[3 * k + 2] = Math.sin(a) * rr; }
    const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const bubbles = new THREE.Points(bg, new THREE.PointsMaterial({ color: 0xffffff, size: 0.007, transparent: true, opacity: 0.8, depthWrite: false }));
    bubbles.frustumCulled = false;
    // heater terminal box
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.06), this.mats.darkSteel);
    box.position.set(-R - 0.04, yb + 0.06, 0);
    [shell, win, bottom, topHead, neck].forEach((m) => { m.userData = { pick: 'reboiler', index: -1 }; this.pickables.push(m); });
    this.facing.push({ mesh: shell, gapCentre: 0 }, { mesh: win, gapCentre: 0 });
    g.add(shell, win, bottom, topHead, neck, liq, heater, glow, bubbles, box);
    const mantle = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.03, R + 0.02, 0.1, 48, 1, true), new THREE.MeshStandardMaterial({ color: 0x3a3f45, metalness: 0.5, roughness: 0.5, side: THREE.DoubleSide }));
    mantle.position.y = yb + 0.01;
    const band = new THREE.Mesh(new THREE.TorusGeometry(R + 0.031, 0.009, 10, 64), heaterMat); band.rotation.x = Math.PI / 2; band.position.y = yb + 0.02;
    const psu = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.22, 0.14), this.mats.darkSteel); psu.position.set(0.36, 0.11, 0.3);
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, 0.006), new THREE.MeshStandardMaterial({ color: 0x2a0d08, emissive: 0xff5522, emissiveIntensity: 0.7 })); led.position.set(0.36, 0.15, 0.372);
    const cable = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0.29, 0.06, 0.28), new THREE.Vector3(0.24, 0.02, 0.24), new THREE.Vector3(0.17, 0.05, 0.19), new THREE.Vector3(0.155, yb + 0.02, 0.17)]), 24, 0.008, 8, false), new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.8 }));
    const ptag = label('Heater power', 'tag eq', { pick: 'reboiler', index: -1 }); ptag.position.set(0.2, -0.04, 0.42);
    [mantle, psu].forEach((m) => { m.userData = { pick: 'reboiler', index: -1 }; this.pickables.push(m); });
    g.add(mantle, band, psu, led, cable, ptag);
    const tag = label('Reboiler', 'tag eq', { pick: 'reboiler', index: -1 }); tag.position.set(R + 0.05, yb + H * 0.7, 0); g.add(tag);
    this.root.add(g);
    this.rebParts = { liq, heater, glow, bubbles, seed, tag };
  }

  buildTop(col) {
    const r = this.r, y1 = this.y1;
    const cx = 0.42, cy0 = y1 + 0.08, cy1 = y1 + 0.62, cr = 0.055;
    this.cond = { cx, cy0, cy1, cr };
    const g = new THREE.Group(); g.name = 'condenser';
    const shell = new THREE.Mesh(new THREE.CylinderGeometry(cr, cr, cy1 - cy0, 32, 1, true, Math.PI * 0.3, Math.PI * 1.4), this.mats.steel);
    shell.position.set(cx, (cy0 + cy1) / 2, 0);
    const win = new THREE.Mesh(new THREE.CylinderGeometry(cr, cr, cy1 - cy0, 16, 1, true, -Math.PI * 0.3, Math.PI * 0.6), this.mats.glass);
    win.position.copy(shell.position);
    const capT = new THREE.Mesh(new THREE.SphereGeometry(cr, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2), this.mats.steel);
    capT.position.set(cx, cy1, 0); capT.scale.y = 0.5;
    const capB = new THREE.Mesh(new THREE.SphereGeometry(cr, 24, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), this.mats.steel);
    capB.position.set(cx, cy0, 0); capB.scale.y = 0.5;
    // cooling coil inside (visible through the window)
    const pts = [];
    for (let k = 0; k <= 300; k++) {
      const t = k / 300;
      pts.push(new THREE.Vector3(cx + Math.cos(t * Math.PI * 2 * 9) * cr * 0.65, cy0 + 0.04 + t * (cy1 - cy0 - 0.08), Math.sin(t * Math.PI * 2 * 9) * cr * 0.65));
    }
    const coilMat = new THREE.MeshStandardMaterial({ color: C.copper, metalness: 0.9, roughness: 0.3, emissive: 0x0044ff, emissiveIntensity: 0.0 });
    const coil = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 600, 0.004, 6, false), coilMat);
    [shell, win, capT, capB].forEach((m) => { m.userData = { pick: 'condenser', index: 0 }; this.pickables.push(m); });
    this.facing.push({ mesh: shell, gapCentre: 0 }, { mesh: win, gapCentre: 0 });
    g.add(shell, win, capT, capB, coil);
    const tag = label('Condenser', 'tag eq', { pick: 'condenser', index: 0 }); tag.position.set(cx + cr + 0.04, cy1 - 0.1, 0); g.add(tag);

    // vent with steam plume (visible when the condenser is overloaded)
    const vent = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.12, 8), this.mats.steel);
    vent.position.set(cx, cy1 + 0.06, 0);
    g.add(vent);
    const np = 120, ppos = new Float32Array(np * 3), pseed = new Float32Array(np * 3);
    for (let k = 0; k < np; k++) { pseed[3 * k] = Math.random(); pseed[3 * k + 1] = Math.random(); pseed[3 * k + 2] = Math.random(); }
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(ppos, 3));
    const plume = new THREE.Points(pg, new THREE.PointsMaterial({ color: 0xffffff, size: 0.03, transparent: true, opacity: 0.35, depthWrite: false }));
    plume.frustumCulled = false;
    g.add(plume);

    // reflux splitter: funnel with swinging arm
    const sy = cy0 - 0.12;
    const funnel = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.06, 24, 1, true), this.mats.glass);
    funnel.rotation.x = Math.PI; funnel.position.set(cx, sy + 0.03, 0);
    const pivot = new THREE.Group(); pivot.position.set(cx, sy, 0);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.07, 8), this.mats.glass.clone());
    arm.material.opacity = 0.5;
    arm.position.y = -0.035; pivot.add(arm);
    const magnet = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.02, 0.02), this.mats.darkSteel);
    magnet.position.set(cx + 0.05, sy - 0.02, 0);
    g.add(funnel, pivot, magnet);
    const tag2 = label('Reflux splitter', 'tag eq', { pick: 'condenser', index: 0 }); tag2.position.set(cx + 0.07, sy - 0.04, 0); g.add(tag2);
    funnel.userData = { pick: 'condenser', index: 0 }; this.pickables.push(funnel);
    this.root.add(g);

    // pipes: vapour line, reflux, distillate, CW
    this.pipes = {};
    const vapourPts = [new THREE.Vector3(0, y1 + r, 0), new THREE.Vector3(0, cy1 + 0.12, 0), new THREE.Vector3(cx, cy1 + 0.12, 0), new THREE.Vector3(cx, cy1 + 0.02, 0)];
    this.addPipe('vapour', vapourPts, 0.014, '#ffb070', this.mats.steel);
    const yRefluxIn = this.trayY(1) + this.TS * 0.55;
    this.addPipe('condensate', [new THREE.Vector3(cx, cy0 - 0.02, 0), new THREE.Vector3(cx, sy + 0.06, 0)], 0.005, '#ffd27a');
    this.addPipe('reflux', [new THREE.Vector3(cx, sy, 0), new THREE.Vector3(cx - 0.06, sy - 0.1, 0), new THREE.Vector3(0.16, yRefluxIn, 0), new THREE.Vector3(r + 0.004, yRefluxIn, 0)], 0.006, '#ffd27a');
    this.addPipe('distillate', [new THREE.Vector3(cx, sy, 0), new THREE.Vector3(cx + 0.08, sy - 0.12, 0.0), new THREE.Vector3(0.78, sy - 0.12, 0.0), new THREE.Vector3(0.78, 0.48, 0.0)], 0.006, '#ffd27a');
    const wallZ = -0.75; // cooling-water headers just behind the condenser
    this.addPipe('cwIn', [new THREE.Vector3(0.9, 0.5, wallZ), new THREE.Vector3(0.9, cy0 + 0.05, wallZ), new THREE.Vector3(cx, cy0 + 0.05, wallZ), new THREE.Vector3(cx, cy0 + 0.05, -cr)], 0.009, '#5fa8ff', this.mats.darkSteel);
    this.addPipe('cwOut', [new THREE.Vector3(cx, cy1 - 0.05, -cr), new THREE.Vector3(cx, cy1 - 0.05, wallZ + 0.08), new THREE.Vector3(1.05, cy1 - 0.05, wallZ + 0.08), new THREE.Vector3(1.05, 0.5, wallZ + 0.08)], 0.009, '#5fa8ff', this.mats.darkSteel);
    this.addValve(new THREE.Vector3(0.9, 0.95, wallZ), 'y');
    { // cooling-water supply unit (recirculating bath) that both lines connect to
      const u = new THREE.Group(), bx = 0.975, bz = wallZ + 0.04;
      const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; u.add(m); return m; };
      const blue = new THREE.MeshStandardMaterial({ color: 0x3f74b5, metalness: 0.3, roughness: 0.5 });
      add(new THREE.BoxGeometry(0.42, 0.46, 0.34), blue, bx, 0.25, bz);
      add(new THREE.BoxGeometry(0.44, 0.03, 0.36), this.mats.darkSteel, bx, 0.485, bz);
      add(new THREE.BoxGeometry(0.44, 0.03, 0.36), this.mats.darkSteel, bx, 0.015, bz);
      for (let k = 0; k < 5; k++) add(new THREE.BoxGeometry(0.3, 0.012, 0.01), this.mats.darkSteel, bx, 0.12 + k * 0.035, bz + 0.172);
      add(new THREE.BoxGeometry(0.14, 0.07, 0.01), new THREE.MeshStandardMaterial({ color: 0x10202e, emissive: 0x2aa7c9, emissiveIntensity: 0.35 }), bx, 0.38, bz + 0.172);
      for (const [x, z] of [[0.9, wallZ], [1.05, wallZ + 0.08]]) add(new THREE.CylinderGeometry(0.022, 0.022, 0.05, 16), this.mats.steel, x, 0.51, z);
      const t = label('Cooling water', 'tag eq', { pick: 'condenser', index: 0 }); t.position.set(bx - 0.14, 0.2, bz + 0.18); u.add(t);
      this.root.add(u);
    }
    this.addValve(new THREE.Vector3(0.78, 1.2, 0), 'y');
    this.splitter = { pivot, arm, sy };
    this.condParts = { coil, plume, ppos, pseed, tag, vent };
  }

  addPipe(name, pts, radius, flowColor, mat = this.mats.steel) {
    const path = new THREE.CurvePath();
    for (let i = 0; i < pts.length - 1; i++) path.add(new THREE.LineCurve3(pts[i], pts[i + 1]));
    const len = path.getLength();
    const g = new THREE.Group();
    // translucent line (glass / PTFE look) so the flow inside is visible
    const tubeMat = new THREE.MeshPhysicalMaterial({ color: mat === this.mats.darkSteel ? 0x2f5f9e : 0x5f7a92, metalness: 0.1, roughness: 0.15,
      transparent: true, opacity: 0.6, depthWrite: false, clearcoat: 1, side: THREE.DoubleSide });
    const tube = new THREE.Mesh(polyTube(pts, radius * 1.25, Math.max(40, Math.round(len * 60))), tubeMat);
    tube.renderOrder = 8;
    g.add(tube);
    // stainless elbows and end fittings
    const fit = new THREE.SphereGeometry(radius * 1.55, 12, 8);
    for (let i = 0; i < pts.length; i++) {
      const e = new THREE.Mesh(fit, this.mats.steel); e.position.copy(pts[i]); g.add(e);
    }
    // flow particles travelling along the path
    const n = Math.max(8, Math.min(140, Math.round(len / 0.03)));
    const c = cloud(n, radius * 2.4, 1.0);
    for (let k = 0; k < n; k++) c.seed[3 * k] = (k + Math.random() * 0.5) / n;
    g.add(c.pts);
    this.root.add(g);
    this.pipes[name] = { group: g, len, path, c, phase: 0, color: new THREE.Color(flowColor), tubeMat };
    return g;
  }

  // small hand valve (body + stem + handwheel) at p; axis 'x' | 'y' | 'z' = pipe direction
  addValve(p, axis = 'y') {
    const v = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.014, 16, 10), this.mats.steel);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.04, 8), this.mats.steel);
    stem.position.z = 0.02; stem.rotation.x = Math.PI / 2;
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.003, 8, 24), new THREE.MeshStandardMaterial({ color: 0xc5050c, metalness: 0.3, roughness: 0.5 }));
    wheel.position.z = 0.04;
    v.add(body, stem, wheel);
    v.position.copy(p);
    if (axis === 'x') v.rotation.y = 0; else if (axis === 'z') v.rotation.y = Math.PI / 2;
    this.root.add(v);
    return v;
  }

  buildFeed(col) {
    const op = col.cfg.operation;
    if (this.feedGroup) { this.feedGroup.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.element) o.element.remove(); }); this.root.remove(this.feedGroup); }
    const g = new THREE.Group(); g.name = 'feed';
    // feed tank
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.45, 32, 1, true), this.mats.glass);
    tank.position.set(-0.95, 0.25, 0.25);
    const tankBase = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.03, 32), this.mats.darkSteel);
    tankBase.position.set(-0.95, 0.015, 0.25);
    const liq = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.155, 1, 32), new THREE.MeshPhysicalMaterial({ color: 0x5aa0ff, transparent: true, opacity: 0.6, depthWrite: false }));
    liq.position.set(-0.95, 0.03, 0.25);
    // pump
    const pump = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.08, 24), new THREE.MeshStandardMaterial({ color: 0x2f6fd6, metalness: 0.4, roughness: 0.5 }));
    pump.rotation.x = Math.PI / 2; pump.position.set(-0.62, 0.08, 0.25);
    const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.1, 20), this.mats.darkSteel);
    motor.rotation.x = Math.PI / 2; motor.position.set(-0.62, 0.08, 0.34);
    // preheater
    const ph = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.35, 24), this.mats.steel);
    ph.position.set(-0.42, 0.9, 0.25);
    const phGlow = new THREE.Mesh(new THREE.CylinderGeometry(0.041, 0.041, 0.25, 24, 1, true), new THREE.MeshStandardMaterial({ color: 0x331100, emissive: 0xff4400, emissiveIntensity: 0, transparent: true, opacity: 0.6 }));
    phGlow.position.copy(ph.position);
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.95, 12), this.mats.darkSteel); stand.position.set(-0.42, 0.475, 0.19);
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.015, 24), this.mats.darkSteel); foot.position.set(-0.42, 0.008, 0.19);
    const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.08), this.mats.darkSteel); clamp.position.set(-0.42, 0.9, 0.22); g.add(stand, foot, clamp);
    [tank, pump, ph].forEach((m) => { m.userData = { pick: 'feed', index: -2 }; this.pickables.push(m); });
    g.add(tank, tankBase, liq, pump, motor, ph, phGlow);
    const t1 = label('Feed tank', 'tag eq', { pick: 'feed', index: -2 }); t1.position.set(-0.95, 0.55, 0.25); g.add(t1);
    const t2 = label('Pump', 'tag eq', { pick: 'feed', index: -2 }); t2.position.set(-0.62, 0.17, 0.3); g.add(t2);
    const t3 = label('Preheater', 'tag eq', { pick: 'feed', index: -2 }); t3.position.set(-0.36, 1.1, 0.25); g.add(t3);
    this.root.add(g);
    this.feedGroup = g;
    this.feedParts = { liq, phGlow };
    // feed line to the feed tray nozzle (rebuilt when the feed tray changes)
    if (this.pipes?.feed) { this.pipes.feed.group.traverse((o) => o.geometry && o.geometry.dispose()); this.root.remove(this.pipes.feed.group); }
    const yF = this.trayY(op.feedTray) + this.TS * 0.5;
    this.addPipe('feed', [
      new THREE.Vector3(-0.95, 0.06, 0.25), new THREE.Vector3(-0.66, 0.06, 0.25), new THREE.Vector3(-0.42, 0.06, 0.25),
      new THREE.Vector3(-0.42, 0.72, 0.25), new THREE.Vector3(-0.42, 1.08, 0.25), new THREE.Vector3(-0.42, yF, 0.25),
      new THREE.Vector3(-0.42, yF, 0), new THREE.Vector3(-this.r - 0.004, yF, 0)], 0.007, '#7dffb0');
    this.feedTrayBuilt = op.feedTray;
    if (!this.feedValve) this.feedValve = this.addValve(new THREE.Vector3(-0.42, 0.45, 0.25), 'y');
    // feed nozzle marker
    const noz = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.05, 12), this.mats.steel);
    noz.rotation.z = Math.PI / 2; noz.position.set(-this.r - 0.02, yF, 0);
    g.add(noz);
    const t4 = label(`Feed → tray ${op.feedTray}`, 'tag eq feed', { pick: 'tray', index: op.feedTray }); t4.position.set(-0.4, yF + 0.05, 0.1); g.add(t4);
  }

  buildReceivers() {
    const mk = (x, z, name) => {
      const g = new THREE.Group();
      const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.36, 32, 1, true), this.mats.glass);
      bottle.position.set(x, 0.2, z);
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.1, 0.08, 24, 1, true), this.mats.glass);
      neck.position.set(x, 0.42, z);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, 0.02, 32), this.mats.darkSteel);
      base.position.set(x, 0.01, z);
      const liq = new THREE.Mesh(new THREE.CylinderGeometry(0.096, 0.096, 1, 32), new THREE.MeshPhysicalMaterial({ color: 0xffc060, transparent: true, opacity: 0.65, depthWrite: false }));
      liq.position.set(x, 0.02, z);
      const tag = label(name.replace(/^[A-Z]-\d+\s*/, ''), 'tag eq', { pick: 'product', index: name }); tag.position.set(x - 0.05, 0.0, z + 0.16);
      g.add(bottle, neck, base, liq, tag);
      bottle.userData = { pick: 'product', index: name }; this.pickables.push(bottle);
      this.root.add(g);
      return liq;
    };
    this.distLiq = mk(0.78, 0, 'V-102 Distillate');
    this.botLiq = mk(-0.55, -0.35, 'V-103 Bottoms');
    // bottoms line with cooler
    this.addValve(new THREE.Vector3(-0.3, 0.02, -0.35), 'x');
    this.addPipe('bottoms', [new THREE.Vector3(0, 0.02, 0), new THREE.Vector3(0, 0.02, -0.35), new THREE.Vector3(-0.55, 0.02, -0.35), new THREE.Vector3(-0.55, 0.45, -0.35)], 0.006, '#7fb6ff');
  }

  setLabels(on) {
    this.showLabels = on;
    this.root.traverse((o) => { if (o.isCSS2DObject) o.visible = on; });
    this.tagNear = undefined;
  }

  // tray TI tags only when the camera is close enough to read them (avoids clutter in the overview)
  setTagDetail(near) {
    if (near === this.tagNear) return;
    this.tagNear = near;
    for (const t of this.trays) if (t) t.tag.visible = this.showLabels && near;
  }

  // ---------------------------------------------------------------- per-frame update
  update(col, dtReal, simRate, extra) {
    this.time += dtReal;
    const N = col.N, G = col.cfg.geometry, op = col.cfg.operation;
    if (this.feedTrayBuilt !== op.feedTray) this.buildFeed(col);
    const tmp = new THREE.Color();
    const colorOf = (i) => this.colorMode === 'temperature' ? temperatureColor(col.T[i], tmp) : compositionColor(col.x[i], tmp);
    const anim = Math.min(1, 0.15 + 0.85 * Math.min(1, simRate)); // keep visuals lively even when paused-ish

    // insulation jacket
    this.jacket.visible = op.insulated && this.cutaway;
    this.jacketFull.visible = op.insulated && !this.cutaway;

    for (let i = 1; i <= N; i++) {
      const t = this.trays[i], hy = col.hyd[i];
      if (!hy || hy.hcl === undefined) continue;
      const hcl = Math.max(0.0005, hy.hcl);
      const froth = Math.max(hcl, Math.min(G.traySpacing * 0.97, hy.froth || hcl));
      t.clear.scale.y = hcl;
      t.froth.scale.y = froth;
      const c = colorOf(i);
      t.clear.material.color.copy(c);
      t.froth.material.color.copy(c).lerp(new THREE.Color(1, 1, 1), 0.55);
      t.froth.material.opacity = 0.18 + 0.25 * Math.min(1, froth / 0.08);
      // downcomer backup belongs to the tray below (liquid leaving tray i lands on tray i+1)
      const below = col.hyd[i + 1];
      const hdb = below && below.hdb !== undefined ? below.hdb : (col.reboilerLevel || 0.5) * 0.05;
      t.dcl.scale.y = Math.max(0.001, Math.min(G.traySpacing, i < N ? hdb : 0.03));
      t.dcl.material.color.copy(c);
      t.sheet.material.opacity = Math.min(0.5, col.L[i] * 4);
      // flooding / weeping highlights
      const flood = hy.flood || 0;
      t.deck.material.emissive.setRGB(flood > 1 ? 0.6 : flood > 0.85 ? 0.35 : 0, flood > 0.85 && flood <= 1 ? 0.2 : 0, 0);
      if (this.selected === i) t.deck.material.emissive.setRGB(0.1, 0.35, 0.6);
      // bubbles: rise through the froth at a speed tied to the hole velocity
      this.updateFlows(col, i, t, hy, froth, hdb, anim);
      const pos = t.bubbles.geometry.attributes.position.array, sd = t.seed;
      const speed = 0.6 + Math.min(4, (hy.uh || 0) / 4);
      const active = col.V[i + 1] > 1e-5 ? 1 : 0;
      const nShow = Math.round(sd.length / 3 * Math.min(1, 0.25 + (col.V[i + 1] / 0.25)) * active);
      for (let k = 0; k < sd.length / 3; k++) {
        const ph = (sd[3 * k + 1] + this.time * speed * anim) % 1;
        if (k < nShow) {
          pos[3 * k] = sd[3 * k] + Math.sin(this.time * 7 + k) * 0.002;
          pos[3 * k + 1] = 2 * G.trayThickness + ph * froth * (flood > 1 ? 1.05 : 1) + (ph > 0.97 && flood > 0.8 ? (flood - 0.8) * 0.2 : 0);
          pos[3 * k + 2] = sd[3 * k + 2];
        } else { pos[3 * k + 1] = -10; }
      }
      t.bubbles.geometry.attributes.position.needsUpdate = true;
      t.bubbles.material.size = 0.003 + Math.min(0.004, (hy.uh || 0) / 3000);
      compositionColor(col.y[i + 1], t.bubbles.material.color).lerp(new THREE.Color(1, 1, 1), 0.35);
      // weeping drops
      const wp = t.weepPts.geometry.attributes.position.array, ws = t.wseed;
      const nW = Math.round(ws.length / 3 * Math.min(1, (hy.weep || 0) * 2.5));
      for (let k = 0; k < ws.length / 3; k++) {
        const ph = (ws[3 * k + 1] + this.time * 1.4) % 1;
        if (k < nW) { wp[3 * k] = ws[3 * k]; wp[3 * k + 1] = -ph * G.traySpacing * 0.8; wp[3 * k + 2] = ws[3 * k + 2]; }
        else wp[3 * k + 1] = -10;
      }
      t.weepPts.geometry.attributes.position.needsUpdate = true;
      // TI tag
      t.tag.element.textContent = `Tray ${i}`;
      t.tag.element.classList.toggle('alarm', flood > 0.85 || (hy.weep || 0) > 0.3);
      t.tag.element.classList.toggle('feedtray', i === op.feedTray);
    }

    // reboiler
    const rp = this.rebParts, RB = this.reb;
    const lev = Math.max(0.02, Math.min(1, col.reboilerLevel || 0));
    const hl = lev * RB.H * 0.95;
    rp.liq.scale.y = hl; rp.liq.position.y = RB.yb + hl / 2;
    rp.liq.material.color.copy(colorOf(N + 1));
    const q = col.Qr / 25000;
    rp.heater.material.emissiveIntensity = q * 1.2;  // softer on the white theme
    rp.glow.intensity = 0;  // no light spill under the reboiler
    {
      const pos = rp.bubbles.geometry.attributes.position.array, sd = rp.seed;
      const nShow = Math.round(sd.length / 3 * Math.min(1, q * 2.5));
      for (let k = 0; k < sd.length / 3; k++) {
        const ph = (sd[3 * k + 1] + this.time * (0.5 + q * 2) * anim) % 1;
        if (k < nShow) { pos[3 * k] = sd[3 * k]; pos[3 * k + 1] = RB.yb + 0.04 + ph * (hl - 0.04); pos[3 * k + 2] = sd[3 * k + 2]; }
        else pos[3 * k + 1] = -10;
      }
      rp.bubbles.geometry.attributes.position.needsUpdate = true;
    }
    rp.tag.element.textContent = 'Reboiler';

    // condenser + vent plume
    const cp = this.condParts, cd = this.cond;
    cp.coil.material.emissiveIntensity = col.faults.coolingWaterFail ? 0 : 0.25;
    const ventFrac = col.V[1] > 0 ? col.vent / col.V[1] : 0;
    {
      const p = cp.ppos, s = cp.pseed, n = s.length / 3;
      const nShow = Math.round(n * Math.min(1, ventFrac * 3));
      for (let k = 0; k < n; k++) {
        const ph = (s[3 * k] + this.time * 0.35) % 1;
        if (k < nShow) { p[3 * k] = cd.cx + (s[3 * k + 1] - 0.5) * ph * 0.4; p[3 * k + 1] = cd.cy1 + 0.12 + ph * 0.8; p[3 * k + 2] = (s[3 * k + 2] - 0.5) * ph * 0.4; }
        else p[3 * k + 1] = -10;
      }
      cp.plume.geometry.attributes.position.needsUpdate = true;
    }
    cp.tag.element.textContent = 'Condenser' + (col.vent > 1e-6 ? ' (venting)' : '');
    cp.tag.element.classList.toggle('alarm', col.vent > 1e-6);

    // reflux splitter swing: fraction R/(R+1) of each 4 s cycle towards the column
    const R = op.refluxRatio, cyc = 4, ph = (this.time % cyc) / cyc;
    const toReflux = ph < R / (R + 1);
    const target = toReflux ? 0.45 : -0.45;
    this.splitter.pivot.rotation.z += (target - this.splitter.pivot.rotation.z) * Math.min(1, dtReal * 12);

    // pipe flow animation: particle speed ~ volumetric flow, colour = ethanol mole fraction carried
    const lph = (m, x) => col.toLph(m, x, 300);
    const cw = col.faults.coolingWaterFail ? 0 : op.coolingWaterLpm * 60;
    const flows = {
      vapour: col.V[1] * 400, condensate: lph(col.Vc, col.y[1]), reflux: lph(col.L[0], col.x[0]),
      distillate: lph(col.D, col.x[0]), feed: op.feedFlowLph, bottoms: lph(col.B, col.x[N + 1]), cwIn: cw, cwOut: cw,
    };
    const pc = { vapour: col.y[1], condensate: col.y[1], reflux: col.x[0], distillate: col.x[0], feed: op.feedX, bottoms: col.x[N + 1] };
    for (const [k, p] of Object.entries(this.pipes)) {
      const v = flows[k] ?? 0, on = v > 1e-3 && this.flowView;
      const speed = 0.04 + Math.min(0.5, v * 0.03); // m/s (visual)
      p.phase = (p.phase + dtReal * speed * anim / p.len) % 1;
      const c = p.c;
      for (let j = 0; j < c.n; j++) {
        if (!on) { c.pos[3 * j + 1] = -10; continue; }
        const u = (c.seed[3 * j] + p.phase) % 1;
        const q = p.path.getPointAt(u, _v);
        c.pos[3 * j] = q.x; c.pos[3 * j + 1] = q.y; c.pos[3 * j + 2] = q.z;
      }
      c.pts.geometry.attributes.position.needsUpdate = true;
      if (k in pc) compositionColor(pc[k], c.pts.material.color);
      else if (k === 'cwOut') temperatureColor(273.15 + 78 + (col.cwOutT - 293) * 1.2, c.pts.material.color);
      else c.pts.material.color.copy(p.color);
    }
    // vapour from the reboiler into the bottom of the column
    this.updateBottomVapour(col, anim);

    // preheater glow ~ preheat duty
    this.feedParts.phGlow.material.emissiveIntensity = Math.min(1.5, (col.feed.Qpre || 0) / 2500);

    // receivers & feed tank levels
    if (extra) {
      const lvl = (m, L, cap, h0) => { const h = Math.max(0.002, Math.min(1, L / cap)) * 0.34; m.scale.y = h; m.position.y = h0 + h / 2; };
      lvl(this.distLiq, extra.distCollected, 25, 0.02);
      lvl(this.botLiq, extra.botCollected, 25, 0.02);
      lvl(this.feedParts.liq, extra.feedRemaining, 30, 0.03);
      this.distLiq.material.color.copy(compositionColor(extra.distX ?? col.x[0]));
      this.botLiq.material.color.copy(compositionColor(extra.botX ?? col.x[N + 1]));
      this.feedParts.liq.material.color.copy(compositionColor(op.feedX));
    }
  }

  // Animated particles for the internal liquid/vapour traffic of tray i (tray-local coordinates)
  updateFlows(col, i, t, hy, froth, hdb, anim) {
    const G = col.cfg.geometry, TS = G.traySpacing, r = this.r, d = this.d, N = col.N;
    const on = this.flowView;
    t.vapF.pts.visible = t.liqX.pts.visible = t.liqD.pts.visible = on;
    if (!on) return;
    const deckTop = 2 * G.trayThickness;
    // ---- vapour leaving tray i: from the froth surface up to the underside of tray i-1
    {
      const c = t.vapF, Vflow = col.V[i];
      const nShow = Math.round(c.n * Math.min(1, Vflow / 0.2));
      const speed = (0.25 + Math.min(1.5, (hy.uN || 0) * 1.5)) * anim; // visual: proportional to superficial velocity
      const y0 = deckTop + froth, span = Math.max(0.01, TS - y0 - 0.004);
      for (let k = 0; k < c.n; k++) {
        if (k >= nShow) { c.pos[3 * k + 1] = -10; continue; }
        const ph = (c.seed[3 * k] + this.time * speed / span * 0.25) % 1;
        // spread over the cross-section, drifting toward the open side above (the tray above has its downcomer on the other side)
        const px = (c.seed[3 * k + 1] * 2 - 1) * r * 0.85, pz = (c.seed[3 * k + 2] * 2 - 1) * Math.sqrt(Math.max(0, (r * 0.9) ** 2 - px * px));
        c.pos[3 * k] = px + Math.sin(this.time * 2 + k) * 0.002;
        c.pos[3 * k + 1] = y0 + ph * span;
        c.pos[3 * k + 2] = pz;
      }
      c.pts.geometry.attributes.position.needsUpdate = true;
      compositionColor(col.y[i], c.pts.material.color);
    }
    // ---- liquid crossing the deck from the inlet (x = -d) to the outlet weir (x = +d)
    {
      const c = t.liqX, Lflow = col.L[i];
      const nShow = Math.round(c.n * Math.min(1, Lflow / 0.2 + 0.15) * (Lflow > 1e-6 ? 1 : 0));
      const speed = (0.08 + Math.min(0.6, Lflow * 4)) * anim;
      const yS = deckTop + Math.max(0.002, hy.hcl || 0.01);
      for (let k = 0; k < c.n; k++) {
        if (k >= nShow) { c.pos[3 * k + 1] = -10; continue; }
        const ph = (c.seed[3 * k] + this.time * speed) % 1;
        const px = -d + ph * 2 * d;
        const zmax = Math.sqrt(Math.max(0, (r * 0.92) ** 2 - px * px));
        c.pos[3 * k] = px;
        c.pos[3 * k + 1] = yS * (0.3 + 0.7 * c.seed[3 * k + 1]);
        c.pos[3 * k + 2] = (c.seed[3 * k + 2] * 2 - 1) * zmax;
      }
      c.pts.geometry.attributes.position.needsUpdate = true;
      compositionColor(col.x[i], c.pts.material.color);
    }
    // ---- liquid falling over the weir and down the downcomer to tray i+1 (or the reboiler)
    {
      const c = t.liqD, Lflow = col.L[i];
      const nShow = Math.round(c.n * Math.min(1, Lflow / 0.2 + 0.15) * (Lflow > 1e-6 ? 1 : 0));
      const speed = (0.2 + Math.min(1.0, Lflow * 6)) * anim;
      const yTop = G.weirHeight + 0.004;
      const yBot = i < N ? -TS + deckTop + Math.min(TS * 0.9, hdb) : -TS * 0.6;
      const xmid = (d + r) / 2, xw = (r - d) * 0.5;
      for (let k = 0; k < c.n; k++) {
        if (k >= nShow) { c.pos[3 * k + 1] = -10; continue; }
        const ph = (c.seed[3 * k] + this.time * speed) % 1;
        const fall = ph * ph; // accelerates as it falls
        c.pos[3 * k] = d + 0.003 + (xmid - d) * Math.min(1, ph * 4) + (c.seed[3 * k + 1] - 0.5) * xw;
        c.pos[3 * k + 1] = yTop - fall * (yTop - yBot);
        c.pos[3 * k + 2] = (c.seed[3 * k + 2] * 2 - 1) * this.sh.s * 0.8;
      }
      c.pts.geometry.attributes.position.needsUpdate = true;
      compositionColor(col.x[i], c.pts.material.color);
    }
  }

  updateBottomVapour(col, anim) {
    const c = this.bottomVap, N = col.N;
    c.pts.visible = this.flowView;
    if (!this.flowView) return;
    const yTop = this.trayY(N) - 0.004, yBot = this.y0 - 0.04, span = yTop - yBot;
    const Vb = col.V[N + 1];
    const nShow = Math.round(c.n * Math.min(1, Vb / 0.2));
    const speed = (0.25 + Math.min(1.5, (col.hyd[N]?.uN || 0) * 1.5)) * anim;
    for (let k = 0; k < c.n; k++) {
      if (k >= nShow) { c.pos[3 * k + 1] = -10; continue; }
      const ph = (c.seed[3 * k] + this.time * speed / span * 0.25) % 1;
      const px = (c.seed[3 * k + 1] * 2 - 1) * this.r * 0.85;
      c.pos[3 * k] = px;
      c.pos[3 * k + 1] = yBot + ph * span;
      c.pos[3 * k + 2] = (c.seed[3 * k + 2] * 2 - 1) * Math.sqrt(Math.max(0, (this.r * 0.9) ** 2 - px * px));
    }
    c.pts.geometry.attributes.position.needsUpdate = true;
    compositionColor(col.y[N + 1], c.pts.material.color);
  }

  // Rotate cut-away shells so their opening faces the given camera (theta measured from +z towards +x)
  orientTo(camera) {
    for (const f of this.facing) {
      const p = f.mesh.position;
      const az = Math.atan2(camera.position.x - p.x, camera.position.z - p.z);
      f.mesh.rotation.y = az - f.gapCentre;
    }
  }

  // centre point of a pickable for camera fly-to
  focusPoint(pick) {
    if (pick.pick === 'tray') return new THREE.Vector3(0, this.trayY(pick.index) + 0.04, 0);
    if (pick.pick === 'reboiler') return new THREE.Vector3(0, this.reb.yb + this.reb.H / 2, 0);
    if (pick.pick === 'condenser') return new THREE.Vector3(this.cond.cx, (this.cond.cy0 + this.cond.cy1) / 2, 0);
    if (pick.pick === 'feed') return new THREE.Vector3(-0.6, 0.5, 0.25);
    return new THREE.Vector3(0, 1.8, 0);
  }
}
