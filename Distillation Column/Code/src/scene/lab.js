// Laboratory surroundings modelled on a unit-operations lab:
// bright white high-bay room, light epoxy floor, red department sign with logo (no windows),
// white insulated overhead utility piping with green line labels, CW manifold and an operator control panel.
import * as THREE from 'three';

function canvasTex(w, h, draw, repeat = [1, 1]) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(...repeat);
  t.anisotropy = 8;
  return t;
}

export function buildLab(scene, opts = {}) {
  const g = new THREE.Group(); g.name = 'lab';
  const W = 12, D = 10, HC = 7.2; // room width (x), depth (z), ceiling height
  const zBack = -2.1, xLeft = -3.4;

  // light grey epoxy floor
  const floorTex = canvasTex(256, 256, (c, w, h) => {
    c.fillStyle = '#c3c8cd'; c.fillRect(0, 0, w, h);
    for (let k = 0; k < 1400; k++) { c.fillStyle = `rgba(0,0,0,${Math.random() * 0.035})`; c.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
    c.strokeStyle = 'rgba(0,0,0,0.08)'; c.lineWidth = 2; c.strokeRect(0, 0, w, h);
  }, [W / 1.5, D / 1.5]);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.35, metalness: 0.05 }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(0.5, 0, zBack + D / 2); floor.receiveShadow = true; g.add(floor);

  // white walls and ceiling
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xe9ecef, roughness: 0.9 });
  const back = new THREE.Mesh(new THREE.PlaneGeometry(W, HC), wallMat);
  back.position.set(0.5, HC / 2, zBack); back.receiveShadow = true; g.add(back);
  const left = new THREE.Mesh(new THREE.PlaneGeometry(D, HC), wallMat);
  left.rotation.y = Math.PI / 2; left.position.set(xLeft, HC / 2, zBack + D / 2); g.add(left);
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.95, side: THREE.DoubleSide }));
  ceil.rotation.x = Math.PI / 2; ceil.position.set(0.5, HC, zBack + D / 2); g.add(ceil);

  // Department sign on the back wall, LEFT of the column so it stays in the column view.
  // Logo square (Bucky) on the left, three text lines on the right; drawn at high resolution.
  if (opts.sign) {
    const [line1, line2, line3] = opts.sign || ['UNIT OPERATIONS LAB', '', ''];
    const SW = 2048, SH = 1024;
    const sc = document.createElement('canvas'); sc.width = SW; sc.height = SH;
    const sign = new THREE.CanvasTexture(sc);
    sign.colorSpace = THREE.SRGBColorSpace; sign.anisotropy = 16;
    const drawSign = (img) => {
      const c = sc.getContext('2d');
      c.fillStyle = '#c5050c'; c.fillRect(0, 0, SW, SH);
      c.fillStyle = 'rgba(255,255,255,0.22)'; c.fillRect(0, SH - 54, SW, 16);
      let tx = SW / 2, tw = SW - 140;
      if (img) {
        const s = SH - 150;                       // white rounded tile behind the logo
        c.fillStyle = '#ffffff'; c.beginPath(); c.roundRect(60, 60, s + 30, s + 30, 60); c.fill();
        const r = Math.min(s / img.width, s / img.height);
        c.drawImage(img, 75 + (s - img.width * r) / 2, 75 + (s - img.height * r) / 2, img.width * r, img.height * r);
        tx = 60 + s + 30 + (SW - (60 + s + 30)) / 2; tw = SW - (60 + s + 30) - 110;
      }
      c.fillStyle = '#ffffff'; c.textAlign = 'center'; c.textBaseline = 'middle';
      // shrink the font until the line fits (never squash the glyphs horizontally)
      const fam = 'Inter, "Helvetica Neue", Helvetica, Arial, sans-serif';
      const fitPx = (texts, weight, size) => {
        let px = size;
        const wide = () => { c.font = `${weight} ${px}px ${fam}`; return texts.some((t) => t && c.measureText(t).width > tw); };
        while (wide() && px > 20) px -= 4;
        return px;
      };
      const head = fitPx([line1, line2], 800, line2 ? 150 : 170); // both title lines share one size
      c.font = `800 ${head}px ${fam}`;
      c.fillText(line1, tx, line2 ? SH * 0.28 : SH * 0.38);
      if (line2) c.fillText(line2, tx, SH * 0.28 + head * 1.15);
      c.font = `500 ${fitPx([line3], 500, 84)}px ${fam}`;
      if (line3) c.fillText(line3, tx, SH * 0.74);
      sign.needsUpdate = true;
    };
    drawSign(null);
    if (opts.logo) { const im = new Image(); im.onload = () => drawSign(im); im.src = opts.logo; }
    const SX = -2.25, SY = 4.9, SWm = 1.8, SHm = 0.9;
    const band = new THREE.Mesh(new THREE.PlaneGeometry(SWm, SHm), new THREE.MeshBasicMaterial({ map: sign, fog: false, toneMapped: false }));
    band.position.set(SX, SY, zBack + 0.03); g.add(band);
    const lip = new THREE.Mesh(new THREE.BoxGeometry(SWm + 0.06, SHm + 0.06, 0.03), new THREE.MeshStandardMaterial({ color: 0x8a0006, roughness: 0.5 }));
    lip.position.set(SX, SY, zBack + 0.01); g.add(lip);
  }
  const mull = new THREE.MeshStandardMaterial({ color: 0xb9c0c7, metalness: 0.6, roughness: 0.4 }); // hanger rods

  // overhead insulated utility lines with green line labels
  const insul = new THREE.MeshStandardMaterial({ color: 0xa3a9b0, roughness: 0.9 }); // muted overhead lines
  const lineLabel = (text) => canvasTex(512, 64, (c, w, h) => {
    c.fillStyle = '#0b7a3b'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.font = 'bold 34px Arial'; c.textBaseline = 'middle';
    c.fillText(`◀  ${text}`, 18, h / 2 + 2);
  });
  [[6.35, -1.55, 0.14, 'STEAM CONDENSATE'], [6.05, -1.1, 0.11, 'LP STEAM'], [5.8, -0.6, 0.09, 'COOLING WATER']].forEach(([y, z, r, text]) => {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(r, r, W, 24), insul);
    p.rotation.z = Math.PI / 2; p.position.set(0.5, y, z); g.add(p);
    for (const x of [-1.8, 1.4, 4.4]) {
      const lab = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.004, r + 0.004, 0.75, 24, 1, true), new THREE.MeshStandardMaterial({ map: lineLabel(text), roughness: 0.6 }));
      lab.rotation.z = Math.PI / 2; lab.rotation.x = Math.PI / 2; lab.position.set(x, y, z); g.add(lab);
      const hanger = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, HC - y, 6), mull); hanger.position.set(x + 0.5, (HC + y) / 2, z); g.add(hanger);
    }
  });
  // diagonal supply duct (as in the photo)
  const duct = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 6, 32), insul);
  duct.rotation.z = Math.PI / 2; duct.rotation.y = 0.5; duct.position.set(-1.0, 6.6, 0.8); g.add(duct);

  // long dark linear pendant lights hung on wires (as in the photos)
  const housing = new THREE.MeshStandardMaterial({ color: 0x3a3f45, metalness: 0.5, roughness: 0.5 });
  const lightMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffffff).multiplyScalar(2.4) });
  for (const z of [-1.3, 0.4, 2.1, 3.8, 5.5]) for (const x of [-2.2, 0.4, 3.0, 5.4]) {
    const yL = 5.4;
    const h = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.07, 0.12), housing); h.position.set(x, yL, z); g.add(h);
    const s = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.01, 0.06), lightMat); s.position.set(x, yL - 0.04, z); g.add(s);
    for (const dx of [-0.9, 0.9]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, HC - yL, 4), mull); w.position.set(x + dx, (HC + yL) / 2, z); g.add(w); }
  }
  // dense white insulated piping and ducts at the ceiling
  for (const [y, z, r] of [[6.55, 0.6, 0.16], [6.3, 1.2, 0.1], [6.7, 2.4, 0.22], [6.4, 3.3, 0.08], [6.2, 4.0, 0.12], [6.6, -0.2, 0.07]]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(r, r, W, 24), insul); p.rotation.z = Math.PI / 2; p.position.set(0.5, y, z); g.add(p);
  }
  for (const [x, r] of [[-1.2, 0.09], [2.2, 0.12], [4.6, 0.08]]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(r, r, D, 24), insul); p.rotation.x = Math.PI / 2; p.position.set(x, 6.0, zBack + D / 2); g.add(p);
  }

  // trench drain grating along the foot of the mezzanine
  const drainTex = canvasTex(64, 64, (c, w, h) => { c.fillStyle = '#2a2d30'; c.fillRect(0, 0, w, h); c.fillStyle = '#6c7177'; for (let k = 0; k < 8; k++) c.fillRect(k * 8, 0, 3, h); }, [60, 1]);
  const drain = new THREE.Mesh(new THREE.PlaneGeometry(9.5, 0.16), new THREE.MeshStandardMaterial({ map: drainTex, metalness: 0.6, roughness: 0.5 }));
  drain.rotation.x = -Math.PI / 2; drain.position.set(1.4, 0.004, 0.72); g.add(drain);

  // safety shower + eyewash station (green), front left
  const green = new THREE.MeshStandardMaterial({ color: 0x1f7a4a, roughness: 0.45 });
  const galv = new THREE.MeshStandardMaterial({ color: 0xa9b0b6, metalness: 0.7, roughness: 0.4 });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 2.3, 12), galv); pole.position.set(-1.45, 1.15, 1.25); g.add(pole);
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.45, 12), galv); arm.rotation.x = Math.PI / 2; arm.position.set(-1.45, 2.28, 1.47); g.add(arm);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), green); head.position.set(-1.45, 2.2, 1.7); head.material.side = THREE.DoubleSide; g.add(head);
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.08, 0.07, 24), green); bowl.position.set(-1.45, 0.95, 1.45); g.add(bowl);
  const bowlCap = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.03, 16), new THREE.MeshStandardMaterial({ color: 0xf2c200 })); bowlCap.position.set(-1.45, 0.99, 1.45); g.add(bowlCap);

  // utility skid on the right: raised platform with two white poly tanks, striped stair, copper lines
  const sk = { x0: 3.55, x1: 5.1, z0: -1.5, z1: -0.25, y: 1.25 };
  const greyS = new THREE.MeshStandardMaterial({ color: 0x9aa2aa, metalness: 0.45, roughness: 0.5 });
  const bx = (w, h, d, m, x, y, z) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; g.add(o); return o; };
  for (const [px, pz] of [[sk.x0, sk.z0], [sk.x0, sk.z1], [sk.x1, sk.z0], [sk.x1, sk.z1]]) bx(0.08, sk.y + 1.07, 0.08, greyS, px, (sk.y + 1.07) / 2, pz);
  bx(sk.x1 - sk.x0, 0.05, sk.z1 - sk.z0, greyS, (sk.x0 + sk.x1) / 2, sk.y, (sk.z0 + sk.z1) / 2);
  for (const zz of [sk.z0, sk.z1]) for (const h of [0.5, 1.07]) bx(sk.x1 - sk.x0, 0.035, 0.035, new THREE.MeshStandardMaterial({ color: 0x1c1f22 }), (sk.x0 + sk.x1) / 2, sk.y + h, zz);
  const poly = new THREE.MeshStandardMaterial({ color: 0xeee6cf, roughness: 0.6 });
  for (const x of [3.95, 4.7]) {
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.95, 32), poly); t.position.set(x, sk.y + 0.5, -0.88); t.castShadow = true; g.add(t);
  }
  const stripeTex = canvasTex(128, 32, (c, w, h) => { c.fillStyle = '#7a8087'; c.fillRect(0, 0, w, h); c.fillStyle = '#f2c200'; for (let k = 0; k < 8; k++) { c.beginPath(); c.moveTo(k * 32, 0); c.lineTo(k * 32 + 16, 0); c.lineTo(k * 32, h); c.lineTo(k * 32 - 16, h); c.fill(); } c.fillStyle = '#111'; c.fillRect(0, 0, w, 4); });
  const stepMat = new THREE.MeshStandardMaterial({ map: stripeTex, roughness: 0.6 });
  for (let k = 1; k <= 7; k++) bx(0.6, 0.03, 0.18, stepMat, sk.x0 - 0.05 + 0.0, k * sk.y / 7, sk.z1 + 1.0 - k * (1.0 / 7));
  const copper = new THREE.MeshStandardMaterial({ color: 0xb86f3c, metalness: 0.85, roughness: 0.35 });
  for (const x of [3.8, 4.1, 4.45, 4.9]) { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 2.4, 10), copper); c.position.set(x, sk.y + 1.3, -1.45); g.add(c); }
  bx(1.3, 0.035, 0.035, copper, 4.35, sk.y + 2.4, -1.45);
  // conical-bottom tank on a stand over a floor scale
  const coneY = 0.75;
  const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.45, 32), poly); cyl.position.set(4.45, coneY + 0.4, 0.55); g.add(cyl);
  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.45, 32), poly); cone.rotation.x = Math.PI; cone.position.set(4.45, coneY - 0.05, 0.55); g.add(cone);
  const rust = new THREE.MeshStandardMaterial({ color: 0x7a4a2c, metalness: 0.5, roughness: 0.6 });
  for (const [dx, dz] of [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]]) bx(0.04, coneY + 0.2, 0.04, rust, 4.45 + dx, (coneY + 0.2) / 2 + 0.06, 0.55 + dz);
  bx(0.9, 0.06, 0.9, new THREE.MeshStandardMaterial({ color: 0x2a2d30, roughness: 0.7 }), 4.45, 0.03, 0.55);

  // operator desk with blue chairs, front right, off the camera's line of sight
  bx(1.1, 0.04, 0.6, new THREE.MeshStandardMaterial({ color: 0x1d2024, roughness: 0.5 }), 3.9, 0.9, 2.6);
  bx(1.06, 0.86, 0.56, new THREE.MeshStandardMaterial({ color: 0xe9ebee, roughness: 0.6 }), 3.9, 0.45, 2.6);
  const blue = new THREE.MeshStandardMaterial({ color: 0x1e5fd0, roughness: 0.5 });
  for (const [x, z] of [[3.6, 2.0], [4.25, 2.0]]) {
    bx(0.42, 0.05, 0.42, blue, x, 0.46, z); bx(0.42, 0.4, 0.05, blue, x, 0.68, z - 0.2);
    for (const [dx, dz] of [[-0.17, -0.17], [0.17, -0.17], [-0.17, 0.17], [0.17, 0.17]]) bx(0.025, 0.45, 0.025, galv, x + dx, 0.22, z + dz);
  }

  // cooling-water supply/return manifold on the back wall
  const pipeMat = new THREE.MeshStandardMaterial({ color: 0x2f62b5, metalness: 0.4, roughness: 0.45 });
  for (const [x, label] of [[0.9, 'CWS'], [1.05, 'CWR']]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.9, 12), pipeMat);
    p.position.set(x, 0.45, x === 0.9 ? -1.95 : -1.87); g.add(p);
    const tag = canvasTex(128, 48, (c, w, h) => { c.fillStyle = '#2f62b5'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.font = 'bold 28px Arial'; c.fillText(label, 26, 34); });
    const t = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.045), new THREE.MeshBasicMaterial({ map: tag }));
    t.position.set(x, 0.7, zBack + 0.02); g.add(t);
  }

  // operator control panel (console + HMI) beside the column: click it to open the Control tab
  const pickables = [];
  const cp = new THREE.Group(); cp.position.set(-1.25, 0, 1.95); cp.rotation.y = 0.5; // faces the default camera
  const steel = new THREE.MeshStandardMaterial({ color: 0xd6dade, metalness: 0.35, roughness: 0.45 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2b2f34, metalness: 0.3, roughness: 0.5 });
  const add = (m, x, y, z) => { m.position.set(x, y, z); m.castShadow = true; m.userData = { pick: 'control' }; pickables.push(m); cp.add(m); return m; };
  add(new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.86, 0.55), steel), 0, 0.43, 0);              // cabinet
  const desk = add(new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.05, 0.42), dark), 0, 0.93, 0.05); // sloped desk
  desk.rotation.x = -0.32;
  add(new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.5, 0.04), dark), 0, 1.2, -0.2);               // monitor stand
  add(new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.48, 0.04), dark), 0, 1.47, -0.18);            // monitor bezel
  // HMI screen: simple column mimic with loop faceplates
  const screenTex = canvasTex(512, 300, (c, w, h) => {
    c.fillStyle = '#eef2f6'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#c5050c'; c.fillRect(0, 0, w, 34); c.fillStyle = '#fff'; c.font = 'bold 20px Arial'; c.fillText('DC-100  CONTROL', 14, 24);
    c.strokeStyle = '#5b6573'; c.lineWidth = 3; c.strokeRect(60, 60, 46, 200); // column
    for (let k = 0; k < 7; k++) { c.beginPath(); c.moveTo(60, 85 + k * 26); c.lineTo(106, 85 + k * 26); c.stroke(); }
    c.beginPath(); c.moveTo(83, 60); c.lineTo(83, 46); c.lineTo(150, 46); c.stroke();      // overhead
    c.beginPath(); c.moveTo(83, 260); c.lineTo(83, 280); c.lineTo(150, 280); c.stroke();   // bottoms
    // faceplates: generic loop names with trend bars (no fixed numbers, so nothing contradicts the live model)
    const face = (x, y, tag, sub, col, f) => {
      c.fillStyle = '#ffffff'; c.fillRect(x, y, 150, 62); c.strokeStyle = col; c.lineWidth = 3; c.strokeRect(x, y, 150, 62);
      c.fillStyle = col; c.font = 'bold 17px Arial'; c.fillText(tag, x + 8, y + 22);
      c.fillStyle = '#5b6573'; c.font = '13px Arial'; c.fillText(sub, x + 8, y + 40);
      c.fillStyle = '#e3e8ee'; c.fillRect(x + 8, y + 47, 134, 7); c.fillStyle = col; c.fillRect(x + 8, y + 47, 134 * f, 7);
    };
    face(180, 56, 'Level', 'reboiler', '#1f8a4c', 0.6);
    face(345, 56, 'Temperature', 'tray → duty', '#1f6fd1', 0.7);
    face(180, 140, 'Temperature', 'tray → reflux', '#1f6fd1', 0.45);
    face(345, 140, 'Feed', 'flow', '#8a5cd6', 0.55);
    c.fillStyle = '#5b6573'; c.font = '14px Arial'; c.fillText('AUTO', 190, 230); c.fillText('MAN', 260, 230);
    c.fillStyle = '#1f8a4c'; c.fillRect(186, 238, 54, 8); c.fillStyle = '#c8ced6'; c.fillRect(256, 238, 54, 8);
  });
  screenTex.wrapS = screenTex.wrapT = THREE.ClampToEdgeWrapping; screenTex.repeat.set(1, 1);
  add(new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.42), new THREE.MeshBasicMaterial({ map: screenTex, toneMapped: false })), 0, 1.47, -0.157);
  // desk buttons and the red e-stop
  const lamp = (color) => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.25 });
  [[-0.3, 0x1f8a4c], [-0.18, 0xe0a800], [-0.06, 0x1f6fd1]].forEach(([x, col]) => {
    const b = add(new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.03, 16), lamp(col)), x, 0.97, 0.06); b.rotation.x = -0.32;
  });
  const estop = add(new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.045, 24), new THREE.MeshStandardMaterial({ color: 0xc5050c })), 0.32, 0.98, 0.06);
  estop.rotation.x = -0.32;
  g.add(cp);
  g.userData.controlPanel = cp; g.userData.pickables = pickables;

  scene.add(g);
  return g;
}
