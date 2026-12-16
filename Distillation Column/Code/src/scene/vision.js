// Machine-vision look: the rendered frame is reduced to luminance + edges and drawn in green on black,
// with scan lines and a slow sweep. A HUD (HTML, over the 3D stage) shows live readings.
import { Vector2 } from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

export function makeVisionPass() {
  const pass = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, res: { value: new Vector2(1, 1) }, time: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform sampler2D tDiffuse; uniform vec2 res; uniform float time; varying vec2 vUv;
      float lum(vec2 o){ return dot(texture2D(tDiffuse, vUv + o / res).rgb, vec3(0.299, 0.587, 0.114)); }
      void main(){
        float tl = lum(vec2(-1., 1.)), t = lum(vec2(0., 1.)), tr = lum(vec2(1., 1.));
        float l = lum(vec2(-1., 0.)), c = lum(vec2(0.)), r = lum(vec2(1., 0.));
        float bl = lum(vec2(-1., -1.)), b = lum(vec2(0., -1.)), br = lum(vec2(1., -1.));
        float gx = tr + 2. * r + br - tl - 2. * l - bl, gy = tl + 2. * t + tr - bl - 2. * b - br;
        float edge = smoothstep(0.06, 0.55, length(vec2(gx, gy)));
        float v = 0.5 * pow(c, 1.25) + 0.85 * edge;
        v *= 0.9 + 0.1 * sin(gl_FragCoord.y * 1.6);
        float sweep = fract(time * 0.12);
        v += 0.07 * smoothstep(0.03, 0.0, abs(1. - sweep - vUv.y)) + 0.015;
        vec2 q = vUv - 0.5; v *= 1. - 0.55 * dot(q, q);
        gl_FragColor = vec4(v * vec3(0.10, 1.0, 0.32) + vec3(0.55, 0.35, 0.5) * smoothstep(0.8, 1.35, v), 1.0);
      }`,
  });
  pass.enabled = false;
  return pass;
}
