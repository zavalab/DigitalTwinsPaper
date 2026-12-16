// Thermal view: every mesh is drawn with a heat palette from the plant model's temperatures (not a simulated IR camera:
// emissivity and glass transmission are ignored). Equipment without a modelled temperature is drawn at ambient.
// Materials are swapped only while the frame is rendered, so the normal scene is untouched.
import * as THREE from 'three';
export const TMIN = 10, TMAX = 105;
const PAL = [[0, 0, 0.06], [0.16, 0.02, 0.38], [0.5, 0.03, 0.55], [0.82, 0.16, 0.38], [0.97, 0.42, 0.1], [1, 0.75, 0.15], [1, 1, 0.82]];
// uncertainty palette (fixed log scale, K): blue = reliable, red = unreliable
export const UMIN = 0.01, UMAX = 3;
const UPAL = [[0.05, 0.2, 0.5], [0.08, 0.48, 0.75], [0.45, 0.8, 0.82], [0.97, 0.95, 0.72], [0.98, 0.68, 0.25], [0.88, 0.28, 0.12], [0.6, 0.02, 0.1]];
const ufrac = (v) => Math.max(0, Math.min(1, Math.log(Math.max(v, 1e-9) / UMIN) / Math.log(UMAX / UMIN)));
export const uncColor = (v) => { const p = ufrac(v) * (UPAL.length - 1), i = Math.min(UPAL.length - 2, Math.floor(p)), k = p - i; return `rgb(${UPAL[i].map((c, j) => Math.round(255 * (c + (UPAL[i + 1][j] - c) * k))).join(',')})`; };
export const uncCSS = () => `linear-gradient(0deg, ${UPAL.map((c, i) => `rgb(${c.map((v) => Math.round(255 * v)).join(',')}) ${(100 * i / (UPAL.length - 1)).toFixed(0)}%`).join(', ')})`;
export const paletteCSS = () => `linear-gradient(0deg, ${PAL.map((c, i) => `rgb(${c.map((v) => Math.round(255 * v)).join(',')}) ${(100 * i / (PAL.length - 1)).toFixed(0)}%`).join(', ')})`;
const mk = () => new THREE.ShaderMaterial({
  side: THREE.DoubleSide, uniforms: { unc: { value: 0 }, t: { value: new THREE.Vector4(20, 20, 0, 1) } },   // T below, T above, y range of the change
  vertexShader: `varying vec3 vN; varying vec3 vV; varying float vy;
    void main(){ mat4 m = modelMatrix; vec3 n = normal;
      #ifdef USE_INSTANCING
      m = modelMatrix * instanceMatrix;
      #endif
      vec4 w = m * vec4(position, 1.0); vy = w.y; vec4 mv = viewMatrix * w; vV = normalize(-mv.xyz); vN = normalize((viewMatrix * m * vec4(n, 0.0)).xyz); gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `uniform vec4 t; uniform float unc; varying vec3 vN; varying vec3 vV; varying float vy;
    vec3 pal(float x){ vec3 c = vec3(${PAL[0].map((v) => v.toFixed(3))}); ${PAL.slice(1).map((c, i) => `c = mix(c, vec3(${c.map((v) => v.toFixed(3))}), clamp(x * ${(PAL.length - 1).toFixed(1)} - ${i.toFixed(1)}, 0.0, 1.0));`).join(' ')} return c; }
    vec3 upal(float x){ vec3 c = vec3(${UPAL[0].map((v) => v.toFixed(3))}); ${UPAL.slice(1).map((c, i) => `c = mix(c, vec3(${c.map((v) => v.toFixed(3))}), clamp(x * ${(UPAL.length - 1).toFixed(1)} - ${i.toFixed(1)}, 0.0, 1.0));`).join(' ')} return c; }
    void main(){ float T = mix(t.x, t.y, clamp((vy - t.z) / max(t.w - t.z, 1e-4), 0.0, 1.0));
      float face = abs(dot(normalize(vN), normalize(vV)));
      if (unc > 0.5) { vec3 c = t.x < -0.5 ? vec3(0.2) : upal(clamp(T, 0.0, 1.0)); gl_FragColor = vec4(c * (0.78 + 0.22 * face), 1.0); return; }
      gl_FragColor = vec4(pal(clamp((T - ${TMIN.toFixed(1)}) / ${(TMAX - TMIN).toFixed(1)}, 0.0, 1.0)) * (0.72 + 0.28 * face), 1.0); }`,
});
export class Thermal {
  constructor() { this.on = false; this.unc = null; this.for = null; this.items = []; }
  collect(plant) {
    this.for = plant.trays; this.items = []; this.hide = [];
    const pipeOf = new Map(Object.entries(plant.pipes).map(([k, p]) => [p.group, k])), N = plant.trays.length - 1;
    const walk = (o, tag) => {
      if (pipeOf.has(o)) tag = 'pipe:' + pipeOf.get(o);
      else if (['shell', 'condenser', 'reboiler', 'feed'].includes(o.name)) tag = o.name;
      for (let i = 1; i <= N; i++) if (plant.trays[i].group === o || plant.trays[i].tw === o) tag = 'tray:' + i;
      if (o === plant.jacket || o === plant.jacketFull || o.isPoints) this.hide.push(o);
      else if (o.isMesh) {
        let t = tag; if (o === plant.feedParts.liq) t = 'amb';
        if (tag === 'feed' && Math.abs(o.position.x + 0.42) > 0.05) t = 'amb';
        if (tag === 'reboiler' && o.position.x > 0.3) t = 'amb';
        if (o === plant.condParts.coil) t = 'coil';
        this.items.push({ o, tag: t || 'amb', mat: mk() });
      }
      o.children.forEach((c) => walk(c, tag));
    };
    walk(plant.root, null);
  }
  temps(plant, col) {
    const C = (k) => k - 273.15, op = col.cfg.operation, N = col.N, amb = C(op.ambientT), Tf = C(op.feedT), Tr = C(col.TreflActual ?? col.T[0]), cw = C(op.coolingWaterT), cwo = C(col.cwOutT ?? op.coolingWaterT);
    const k = (a) => [a, a, 0, 1], { cy0, cy1 } = plant.cond;
    return { amb: k(amb), reboiler: k(C(col.T[N + 1])), feed: [amb, Tf, 0.72, 1.08], condenser: [Tr, C(col.T[1]), cy0, cy1], coil: [cw, cwo, cy0, cy1], N, C, col,
      'pipe:vapour': k(C(col.T[1])), 'pipe:condensate': k(Tr), 'pipe:reflux': k(Tr), 'pipe:distillate': k(Tr), 'pipe:cwIn': k(cw), 'pipe:cwOut': k(cwo), 'pipe:feed': [amb, Tf, 0.72, 1.08], 'pipe:bottoms': k(C(col.T[N + 1])) };
  }
  // uncertainty view: log-scaled fraction per stage; −1 (grey) where the MHE infers no temperature
  uncTemps(plant) {
    const u = this.unc.map(ufrac), N = u.length - 2, k = (a) => [a, a, 0, 1];
    return { u, N, amb: k(-1), reboiler: k(u[N + 1]), condenser: k(u[0]), 'pipe:vapour': k(u[1]), 'pipe:bottoms': k(u[N + 1]) };
  }
  render(renderer, scene, camera, plant, col) {
    if (this.for !== plant.trays || this.feed !== plant.feedGroup) { this.collect(plant); this.feed = plant.feedGroup; }
    const U = this.unc ? this.uncTemps(plant) : null, T = U || this.temps(plant, col), val = U ? (i) => U.u[i] : (i) => T.C(col.T[i]), keep = [];
    const at = (y) => { const i = Math.min(col.N, Math.max(1, Math.round(col.N - (y - plant.trayY(col.N)) / plant.TS))); return y < plant.trayY(col.N) - plant.TS * 0.5 ? val(col.N + 1) : val(i); };
    for (const it of this.items) {
      let v = T[it.tag];
      if (it.tag === 'shell') { const y = it.o.position.y, h = plant.TS / 2; v = it.o.isInstancedMesh ? [at(plant.trayY(col.N)), at(plant.trayY(1)), plant.trayY(col.N), plant.trayY(1)] : [at(y - h), at(y + h), y - h, y + h]; }
      else if (it.tag.startsWith('tray:')) { const q = val(+it.tag.slice(5)); v = [q, q, 0, 1]; }
      it.mat.uniforms.unc.value = U ? 1 : 0;
      it.mat.uniforms.t.value.set(...(v || T.amb));
      keep.push(it.o.material); it.o.material = it.mat;
    }
    const vis = this.hide.map((o) => o.visible); this.hide.forEach((o) => { o.visible = false; });
    renderer.render(scene, camera);
    this.items.forEach((it, i) => { it.o.material = keep[i]; }); this.hide.forEach((o, i) => { o.visible = vis[i]; });
  }
}

// X-ray look: every surface drawn as translucent, additive, brighter where it is seen edge-on (Fresnel),
// so shells, trays, liquid and internals all show through one another, as on a radiograph.
export function makeXray() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: `varying float f; void main(){ mat4 m = modelMatrix;
      #ifdef USE_INSTANCING
      m = modelMatrix * instanceMatrix;
      #endif
      vec4 w = m * vec4(position, 1.0); vec4 mv = viewMatrix * w; vec3 n = normalize((viewMatrix * m * vec4(normal, 0.0)).xyz);
      f = pow(1.0 - abs(dot(n, normalize(-mv.xyz))), 2.2); gl_PointSize = 2.0; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying float f; void main(){ gl_FragColor = vec4(vec3(0.55, 0.8, 1.0) * (0.035 + 0.5 * f), 1.0); }`,
  });
}
