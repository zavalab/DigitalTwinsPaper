// Extra 3D views: Computer vision and X-ray. Both draw the standard scene; only the way the frame is rendered changes,
// and no material of the scene is modified. Also the stage legend of the Thermal vision view and the note of the two new views.
import * as THREE from 'three';
import { THERMAL_STOPS } from './scene.js';

// X-ray: every surface translucent and additive on a dark background, brighter where it is seen edge-on
const XRAY_VS = `varying float f; void main(){ mat4 m = modelMatrix;
#ifdef USE_INSTANCING
 m = modelMatrix * instanceMatrix;
#endif
 vec4 w = m * vec4(position, 1.0); vec4 mv = viewMatrix * w; vec3 n = normalize((viewMatrix * m * vec4(normal, 0.0)).xyz); f = pow(1.0 - abs(dot(n, normalize(-mv.xyz))), 2.2); gl_PointSize = 2.0; gl_Position = projectionMatrix * mv; }`;
const XRAY_FS = 'varying float f; void main(){ gl_FragColor = vec4(vec3(0.55, 0.8, 1.0) * (0.035 + 0.5 * f), 1.0); }';
// Computer vision: brightness and Sobel edges of the rendered frame, in green on black, with scan lines and a slow sweep
const CV_FS = `uniform sampler2D tDiffuse; uniform vec2 res; uniform float time; varying vec2 vUv;
float lum(vec2 o){ return dot(texture2D(tDiffuse, vUv + o / res).rgb, vec3(0.299, 0.587, 0.114)); }
void main(){ float tl = lum(vec2(-1., 1.)), t = lum(vec2(0., 1.)), tr = lum(vec2(1., 1.)); float l = lum(vec2(-1., 0.)), c = lum(vec2(0.)), r = lum(vec2(1., 0.)); float bl = lum(vec2(-1., -1.)), b = lum(vec2(0., -1.)), br = lum(vec2(1., -1.));
 float gx = tr + 2. * r + br - tl - 2. * l - bl, gy = tl + 2. * t + tr - bl - 2. * b - br; float edge = smoothstep(0.06, 0.55, length(vec2(gx, gy)));
 float v = 0.5 * pow(c, 1.25) + 0.85 * edge; v *= 0.9 + 0.1 * sin(gl_FragCoord.y * 1.6); float sweep = fract(time * 0.12);
 v += 0.07 * smoothstep(0.03, 0.0, abs(1. - sweep - vUv.y)) + 0.015; vec2 q = vUv - 0.5; v *= 1. - 0.55 * dot(q, q);
 gl_FragColor = vec4(v * vec3(0.10, 1.0, 0.32) + vec3(0.55, 0.35, 0.5) * smoothstep(0.8, 1.35, v), 1.0); }`;

let G = null;                                                            // GPU objects, made at the first use
function setup() {
  G = { dark: new THREE.Color(0x04070b), rt: new THREE.WebGLRenderTarget(2, 2), quad: new THREE.Scene(), cam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), w: 0, h: 0 };
  G.xray = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, vertexShader: XRAY_VS, fragmentShader: XRAY_FS });
  G.cv = new THREE.ShaderMaterial({ uniforms: { tDiffuse: { value: G.rt.texture }, res: { value: new THREE.Vector2(2, 2) }, time: { value: 0 } }, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: CV_FS });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), G.cv); mesh.frustumCulled = false; G.quad.add(mesh);
}

// draws one frame of the main view in the given mode ('cv', 'xray' or any other mode of the scene)
export function renderView(renderer, scene, camera, mode) {
  if (mode === 'xray') {
    if (!G) setup();
    const bg = scene.background, fog = scene.fog;
    scene.background = G.dark; scene.fog = null; scene.overrideMaterial = G.xray;
    renderer.render(scene, camera);
    scene.overrideMaterial = null; scene.background = bg; scene.fog = fog;   // the scene is left exactly as it was
  } else if (mode === 'cv') {
    if (!G) setup();
    const w = renderer.domElement.width, h = renderer.domElement.height;
    if (w !== G.w || h !== G.h) { G.rt.setSize(w, h); G.w = w; G.h = h; G.cv.uniforms.res.value.set(w, h); }
    G.cv.uniforms.time.value = performance.now() / 1000;
    renderer.setRenderTarget(G.rt); renderer.render(scene, camera); renderer.setRenderTarget(null);
    renderer.render(G.quad, G.cam);
  } else renderer.render(scene, camera);
}

export const VIEW_LEGEND = {
  cv: 'The rendered image is reduced to brightness and edges (a Sobel filter applied to every frame) and drawn in green on black, the way a machine-vision system sees a scene. Nothing is detected or measured from the image: the tags show the measurements of the model.',
  xray: 'Every surface is drawn translucent on a dark background, brighter where it is seen edge-on, so the internals show through the walls: the stripper trays (one per modeled stage), the liquids at the modeled holdups, the cooling coil and the agitator. This is a rendering style, not a simulated radiograph: brightness does not represent density.',
};
const NOTE = { cv: 'Computer vision · edges computed from the rendered image · tags are model measurements', xray: 'X-ray · translucent rendering of the modeled geometry and holdups · not a simulated radiograph' };
const hexs = (c) => '#' + c.toString(16).padStart(6, '0');

// page elements that follow the view mode: dark styling, the note of the new views, the colour bar of the thermal scale on the stage
export function applyView(mode) {
  document.body.classList.toggle('vw-dark', mode === 'cv' || mode === 'xray'); document.body.classList.toggle('vw-cv', mode === 'cv');
  const bar = document.getElementById('vwBar'), note = document.getElementById('vwNote'), n = THERMAL_STOPS.length;
  note.hidden = !NOTE[mode]; note.textContent = NOTE[mode] || '';
  bar.hidden = mode !== 'thermal';
  if (mode === 'thermal') bar.innerHTML = `<span>${THERMAL_STOPS[n - 1][0]} °C</span><i style="background:linear-gradient(0deg,${THERMAL_STOPS.map(([, c]) => hexs(c)).join(',')})"></i><span>${THERMAL_STOPS[0][0]} °C</span><em>modeled temperature</em>`;
}
