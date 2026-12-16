// Instrument markers: one glowing tap point, leader line and tag per sensor, at the sensor's real location.
import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';

const V = (x, y, z = 0) => new THREE.Vector3(x, y, z);
const COL = { ok: 0x1f9d55, bad: 0xd6213a, warn: 0xd98a00, off: 0x7a8591 };
export function sensorState(s, t) {
  if (s.fault && s.fault !== 'ok') return 'bad';
  if (s.use === false) return 'off';
  if (s.lastArr == null || t - s.lastArr > 2 * s.period + s.delay + 30) return 'warn';
  return 'ok';
}
export function sensorText(s) {
  if (s.last == null) return '–';
  return s.kind === 'T' ? `${s.last.toFixed(1)} °C` : s.kind === 'abvD' ? `${s.last.toFixed(1)} %` : s.kind === 'abvB' ? `${s.last.toFixed(3)} %` : `${(s.last * 1000).toFixed(1)} mmol/s`;
}
export class SensorMarkers {
  constructor(scene, onPick) { this.g = new THREE.Group(); scene.add(this.g); this.onPick = onPick; this.items = []; }
  build(plant, twin, N) {
    this.g.traverse((o) => { if (o.element) o.element.remove(); o.geometry?.dispose(); });
    this.g.clear(); this.items = [];
    const r = plant.r, { cx, cy0 } = plant.cond, sy = plant.splitter.sy;
    for (const s of twin.sensors) {
      let tap, end, left = false;
      if (s.kind === 'T' && s.stage <= N) { const y = plant.trayY(s.stage) + 0.06; tap = V(r + 0.02, y); end = V(r + 0.17, y); }
      else if (s.kind === 'T') { const y = plant.reb.yb + plant.reb.H * 0.95; tap = V(plant.reb.R, y); end = V(plant.reb.R + 0.12, y); }
      else if (s.kind === 'flowL') { tap = V((cx - 0.06 + 0.16) / 2, (sy - 0.1 + plant.trayY(1) + plant.TS * 0.55) / 2); end = V(0.5, tap.y + 0.02); }
      else if (s.kind === 'flowD') { const y = plant.trayY(Math.min(8, N)) + 0.06; tap = V(0.78, y); end = V(0.88, y); }
      else if (s.kind === 'abvD') { const y = plant.trayY(Math.min(10, N)) + 0.06; tap = V(0.78, y); end = V(0.88, y); }
      else { tap = V(-0.55, 0.45, -0.35); end = V(-0.66, 0.62, -0.35); left = true; }
      const mat = new THREE.MeshBasicMaterial({ color: COL.ok });
      const dot = new THREE.Mesh(new THREE.SphereGeometry(s.kind === 'T' ? 0.019 : 0.026, 16, 12), mat); dot.position.copy(tap);
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([tap, end]), new THREE.LineBasicMaterial({ color: 0x55606c }));
      const el = document.createElement('div'); el.className = 'stag'; el.title = `${s.name}: click for all sensors`;
      el.addEventListener('click', (e) => { e.stopPropagation(); this.onPick(); });
      const tag = new CSS2DObject(el); tag.center.set(left ? 1 : 0, 0.5); tag.position.copy(end);
      this.g.add(dot, line, tag); this.items.push({ s: s.id, mat, el });
    }
  }
  update(twin, t) {
    for (const it of this.items) {
      const s = twin.sensors.find((x) => x.id === it.s); if (!s) continue;
      const st = sensorState(s, t); it.mat.color.setHex(COL[st]);
      const html = `<b>${s.tag}</b> ${sensorText(s)}`, cls = `stag ${st}`;
      if (it.el.innerHTML !== html) it.el.innerHTML = html; if (it.el.className !== cls) it.el.className = cls;
    }
  }
}
