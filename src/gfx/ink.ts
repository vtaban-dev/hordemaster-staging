import * as THREE from 'three';
import { touch } from '../mobile';
import { patternTexture, type Skin } from './patterns';
import { inkTexture, reliefTexture, toonRamp } from './textures';

/** Second render target output shared by every shader: view normal + distance, for the ink lines. */
export const INFO_OUT = 'layout(location = 1) out highp vec4 gInfo;\n';

let tex: THREE.Texture | null = null, ramp: THREE.Texture | null = null;
/** What polished surfaces mirror. The raid tints it per room so armor, walls and floor sit in the same light. */
export const env = { uEnvSky: { value: new THREE.Color('#6b9eff') }, uEnvGround: { value: new THREE.Color('#8c4219') }, uEnvLamp: { value: new THREE.Color('#fff2db') }, uEnvAccent: { value: new THREE.Color('#ff8a28') } };
const shared = { uInk: { value: null as THREE.Texture | null }, uRelief: { value: null as THREE.Texture | null }, uShade: { value: new THREE.Color('#1a1440') }, ...env };

export interface InkUniforms {
  uFlash: { value: THREE.Color }; uFlashAmount: { value: number };
  uFreeze: { value: number }; uBurn: { value: number }; uScale: { value: number }; /** Painted danger red, for when the rest of the world loses its colour. */ uThreat: { value: number }; /** For peaks on the horizon: how far they seem to the fog, 1 for as far as they are. */ uReach: { value: number };
}
export interface InkMaterial extends THREE.MeshToonMaterial { fx: InkUniforms }

/** The one surface material. `world` textures follow world space (rooms); otherwise they stick to the object (characters). */
export function inkMaterial(world: boolean, scale = world ? 0.11 : 0.9, /** What it is laid with. */ skin?: Skin): InkMaterial {
  tex ??= inkTexture(); ramp ??= toonRamp();
  shared.uInk.value = tex; shared.uRelief.value ??= reliefTexture();
  const m = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: ramp }) as InkMaterial;
  m.fx = { uFlash: { value: new THREE.Color('#fff') }, uFlashAmount: { value: 0 }, uFreeze: { value: 0 }, uBurn: { value: 0 }, uScale: { value: scale }, uThreat: { value: 0 }, uReach: { value: 1 } };
  m.defines = { ...m.defines, RELIEF: world ? '1.0' : '1.25', ...(world ? { INK_WORLD: 1 } : {}), ...(touch ? { ONE_SIDE: 1 } : {}), ...(skin ? { PATTERN: 1 } : {}) };
  const laid = skin && { uPat: { value: patternTexture(skin.pattern) }, uPatA: { value: new THREE.Color(skin.a) }, uPatB: { value: new THREE.Color(skin.b) }, uPatSize: { value: 1 / skin.size } };
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, shared, m.fx, laid);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 aFx; uniform float uReach; varying vec3 vFx; varying vec3 vTP; varying vec3 vTN; varying float vDist;
        #ifdef PATTERN
          varying vec2 vPat; uniform float uPatSize;
        #endif`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vFx = aFx; vDist = -mvPosition.z;
        #ifdef HORIZON
          vDist *= mix(1.0, uReach, smoothstep(2.0, 40.0, transformed.y)); // haze lies low: the peaks stand out of it
        #endif
        #ifdef INK_WORLD
          vTP = (modelMatrix * vec4(transformed, 1.0)).xyz; vTN = mat3(modelMatrix) * normal;
          #ifdef PATTERN
            vec3 pn = normalize(vTN); vPat = (abs(pn.y) > 0.7 ? vTP.xz : vec2(dot(vTP.xz, normalize(vec2(-pn.z, pn.x) + 1e-5)), vTP.y)) * uPatSize; // flat along whatever way the wall runs
          #endif
        #else
          vTP = position; vTN = normal;
        #endif`);
    s.fragmentShader = INFO_OUT + s.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uInk, uRelief; uniform vec3 uShade, uFlash, uEnvSky, uEnvGround, uEnvLamp, uEnvAccent;
        #ifndef INK_WORLD
          uniform mat3 normalMatrix;
        #endif
        #ifdef PATTERN
          varying vec2 vPat; uniform sampler2D uPat; uniform vec3 uPatA, uPatB;
        #endif
        vec3 tw; float patGloss = 1.0; float cavity, plateGloss, relief, mirror = 0.0; uniform float uFlashAmount, uFreeze, uBurn, uScale, uThreat;
        varying vec3 vFx; varying vec3 vTP; varying vec3 vTN; varying float vDist;
        // three readings blended by where the surface faces; a phone takes the one that counts most, which on plates is the only one anyway
        #ifdef ONE_SIDE
          vec2 face(vec3 p) { return tw.x > 0.5 ? p.zy : tw.y > 0.5 ? p.xz : p.xy; }
          vec4 tri4(sampler2D t, float k) { return textureGrad(t, face(vTP * k), face(dFdx(vTP)) * k, face(dFdy(vTP)) * k); }
          vec3 tri(float k) { return tri4(uInk, k).rgb; }
        #else
          vec3 tri(float k) { vec3 p = vTP * k, w = tw; return texture2D(uInk, p.zy).rgb * w.x + texture2D(uInk, p.xz).rgb * w.y + texture2D(uInk, p.xy).rgb * w.z; }
        #endif
        vec3 bump;
        float inkHatch;
        // a painted photo studio: bright sky, dark horizon, a warm and a coloured softbox
        vec3 studio(vec3 r) {
          vec3 c = mix(uEnvSky * 0.10, uEnvSky, smoothstep(-0.05, 0.75, r.y)) + uEnvGround * smoothstep(-0.15, -0.9, r.y);
          c += uEnvLamp * 2.8 * smoothstep(0.10, 0.16, r.y) * smoothstep(0.62, 0.54, r.y) * smoothstep(-0.78, -0.7, r.x) * smoothstep(-0.16, -0.24, r.x);
          c += mix(uEnvAccent, vec3(0.5, 0.85, 1.0), 0.45) * 1.6 * smoothstep(0.05, 0.1, r.y) * smoothstep(0.8, 0.7, r.y) * smoothstep(0.52, 0.57, r.x) * smoothstep(0.86, 0.78, r.x);
          return c;
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        tw = pow(abs(normalize(vTN)), vec3(14.0)); tw /= tw.x + tw.y + tw.z;
        #ifdef ONE_SIDE
          tw = tw.x >= max(tw.y, tw.z) ? vec3(1, 0, 0) : tw.y >= tw.z ? vec3(0, 1, 0) : vec3(0, 0, 1);
        #endif
        vec3 surf = tri(uScale);
        inkHatch = tri(uScale * 2.3).g;
        #ifdef PATTERN
          vec3 pat = texture2D(uPat, vPat).rgb; diffuseColor.rgb *= mix(uPatA, uPatB, pat.r) * pat.g * 1.25; patGloss = pat.b;
        #endif
        float far = smoothstep(18.0, 60.0, vDist);
        #ifdef INK_WORLD
          diffuseColor.rgb *= mix(1.0, surf.r * 1.06, 0.4);
        #else
          diffuseColor.rgb *= mix(1.0, surf.r * 1.03, 0.10);
        #endif
        #ifdef INK_WORLD
          relief = vFx.y * (1.0 - far);
        #else
          relief = max(vFx.y, smoothstep(0.8, 0.95, vFx.z) * 0.6) * (1.0 - smoothstep(9.0, 22.0, vDist));
        #endif
        {
          #ifdef ONE_SIDE
            vec4 rx = tri4(uRelief, uScale * RELIEF), ry = rx, rz = rx;
          #else
            vec3 q = vTP * uScale * RELIEF; vec4 rx = texture2D(uRelief, q.zy), ry = texture2D(uRelief, q.xz), rz = texture2D(uRelief, q.xy);
          #endif
          bump = vec3(0.0, rx.g - 0.502, rx.r - 0.502) * tw.x + vec3(ry.r - 0.502, 0.0, ry.g - 0.502) * tw.y + vec3(rz.r - 0.502, rz.g - 0.502, 0.0) * tw.z;
          cavity = rx.b * tw.x + ry.b * tw.y + rz.b * tw.z; plateGloss = rx.a * tw.x + ry.a * tw.y + rz.a * tw.z;
          diffuseColor.rgb *= mix(vec3(1.0), mix(vec3(0.20, 0.17, 0.26), vec3(0.86 + 0.18 * plateGloss), cavity), relief);
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.35, 0.75, 1.0) * (0.55 + 0.6 * surf.r), uFreeze * 0.85);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95, 0.03, 0.04) * (0.35 + 0.9 * dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))), uThreat * (1.0 - uFreeze));`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          #ifdef INK_WORLD
            normal = normalize(normal + mat3(viewMatrix) * bump * relief * 1.9);
          #else
            normal = normalize(normal + normalMatrix * bump * relief * 1.5);
          #endif
        }`)
      .replace('#include <opaque_fragment>', `
        {
          vec3 base = diffuseColor.rgb;
          float lum = dot(outgoingLight, vec3(0.3, 0.59, 0.11)) / max(0.04, dot(base, vec3(0.3, 0.59, 0.11)));
          // comic shadows: cool tint, then brush strokes where light runs out
          float dark = 1.0 - smoothstep(0.12, 0.42, lum);
          // (figures stay clean: brush strokes on small plates only read as dirt)
          #ifndef INK_WORLD
            outgoingLight = mix(outgoingLight, outgoingLight * 0.75 + uShade * base * 0.4 + base * 0.10, dark * 0.6);
          #else
          outgoingLight = mix(outgoingLight, outgoingLight * 0.6 + uShade * base * 0.5, dark * 0.6);
          outgoingLight *= mix(1.0, inkHatch, (0.10 + 0.22 * dark) * (1.0 - smoothstep(0.22, 0.62, lum)) * (1.0 - smoothstep(14.0, 40.0, vDist)));
          #endif
          vec3 vv = normalize(vViewPosition); float rim = pow(1.0 - abs(dot(vv, normalize(vNormal))), 3.0);
          #ifndef INK_WORLD
            vec3 nn = normal;
            // ink wash where the form turns down, a lacquer reflection, and two coloured back lights
            float under = smoothstep(0.1, -0.7, nn.y);
            outgoingLight *= mix(vec3(1.0), vec3(0.42, 0.36, 0.62), under * 0.75);
            vec3 wavy = normalize(nn + 0.10 * sin(vTP.yzx * 11.0 + vTP.zxy * 5.0));
            vec3 refl = studio(reflect(-normalize(vViewPosition), wavy));
            float fres = 0.35 + 0.65 * pow(1.0 - saturate(dot(normalize(vViewPosition), nn)), 3.0);
            outgoingLight += refl * mix(base, vec3(0.8), 0.3) * vFx.z * fres * (0.45 + 0.55 * saturate(lum));
            float spec = dot(nn, normalize(vec3(-0.35, 0.75, 0.55)));
            outgoingLight += (base * 0.8 + 0.25) * smoothstep(0.93, 0.95, spec) * mix(0.22, 0.6, vFx.z) * step(0.25, lum);
            float edgeLight = smoothstep(0.42, 0.5, rim);
            outgoingLight += (base * 0.5 + 0.5) * edgeLight * (vec3(0.25, 0.75, 1.5) * smoothstep(0.0, 0.5, -nn.x) + uEnvAccent * 1.7 * smoothstep(0.0, 0.5, nn.x)) * 0.9;
          #else
            vec3 wn = inverseTransformDirection(normal, viewMatrix), wv = inverseTransformDirection(vv, viewMatrix), wr = reflect(-wv, wn);
            float gl = vFx.z * patGloss * mix(1.0, plateGloss, relief), wf = pow(1.0 - saturate(dot(wv, wn)), 4.0);
            vec3 room = mix(uEnvGround * 0.5, uEnvSky * 0.75, smoothstep(-0.3, 0.8, wr.y)) + uEnvAccent * 1.3 * smoothstep(0.10, 0.16, wr.y) * smoothstep(0.34, 0.26, wr.y) + uEnvLamp * 2.2 * smoothstep(0.90, 0.95, wr.y);
            outgoingLight += room * mix(base, vec3(0.7), 0.35) * gl * (0.16 + 0.75 * wf);
            outgoingLight += (base + 0.25) * uEnvLamp * smoothstep(0.90, 0.985, dot(wr, normalize(vec3(-0.34, 0.9, 0.27)))) * gl * 0.55 * step(0.3, lum);
            mirror = saturate(gl * 1.7 - 0.7) * smoothstep(0.9, 0.98, normalize(vTN).y) * step(vFx.x, 0.01);
          #endif
          // lit paint rolls off before it blooms; only lamps are allowed to glow
          outgoingLight *= 1.28 / (1.0 + 0.62 * max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b)));
          outgoingLight = mix(outgoingLight, base * vFx.x, step(0.01, vFx.x));
          outgoingLight += vec3(0.15, 0.5, 0.9) * uFreeze * (0.25 + step(0.35, rim) * 0.8);
          outgoingLight += vec3(1.6, 0.45, 0.05) * uBurn * (0.3 + rim) * surf.r;
          outgoingLight = mix(outgoingLight, uFlash * 1.6, uFlashAmount);
        }
        gInfo = vec4(normalize(vNormal) * (uThreat > 0.0 ? 0.5 : 1.0 + mirror), vDist); // longer than 1 mirrors the room, shorter keeps its red near death
        #include <opaque_fragment>
        gl_FragColor.a = 0.0; // what is drawn over it adds up here, so the fog knows how much smoke stands in front`);
  };
  m.customProgramCacheKey = () => (world ? skin ? 'ink-laid' : 'ink-world' : 'ink-object');
  return m;
}

/** Fresnel shell for skill waves, blasts and the frost bubble. */
export function shellMaterial(color: THREE.ColorRepresentation, power = 2, strength = 1.6) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { uColor: { value: new THREE.Color(color) }, uAlpha: { value: 1 }, uPower: { value: power }, uStrength: { value: strength }, uInk: shared.uInk },
    vertexShader: `varying vec3 vN, vV, vP; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -mv.xyz; vP = position; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: INFO_OUT + `uniform vec3 uColor; uniform float uAlpha, uPower, uStrength; uniform sampler2D uInk; varying vec3 vN, vV, vP;
      void main() {
        float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), uPower);
        float n = texture2D(uInk, vP.xy * 0.35 + vP.z * 0.2).r;
        float a = step(0.38, f * (0.55 + n * 0.6)) * 0.75 + f * 0.35;
        gl_FragColor = vec4(uColor * uStrength * a * uAlpha, a * uAlpha * 0.35); gInfo = vec4(0.0);
      }`,
  });
}

/** Vertical light beam: the hologram over dropped weapons, clone tubes and the extraction lift. */
export function beamMaterial(color: THREE.ColorRepresentation) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    uniforms: { uColor: { value: new THREE.Color(color) }, uAlpha: { value: 1 }, uTime: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: INFO_OUT + `uniform vec3 uColor; uniform float uAlpha, uTime; varying vec2 vUv;
      void main() {
        float fall = pow(clamp(1.0 - vUv.y, 0.0, 1.0), 1.6), lines = 0.75 + 0.25 * step(0.5, fract(vUv.y * 14.0 - uTime * 1.5));
        gl_FragColor = vec4(uColor * fall * lines * uAlpha * 0.4, 0.0); gInfo = vec4(0.0);
      }`,
  });
}

/** Soft light shaft: bright along the view through its middle, gone at the rim. */
export function shaftMaterial(color: THREE.ColorRepresentation, strength = 0.3) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.FrontSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    uniforms: { uColor: { value: new THREE.Color(color) }, uStrength: { value: strength } },
    vertexShader: `varying vec2 vUv; varying vec3 vN, vV; void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: INFO_OUT + `uniform vec3 uColor; uniform float uStrength; varying vec2 vUv; varying vec3 vN, vV;
      void main() { float a = pow(abs(dot(normalize(vN), normalize(vV))), 2.4) * pow(clamp(vUv.y, 0.0, 1.0), 1.5) * smoothstep(0.5, 5.0, length(vV)); gl_FragColor = vec4(uColor * a * uStrength, 0.0); gInfo = vec4(0.0); }`,
  });
}

/** Drifting motes that wrap around the camera, so every space has air in it. */
export function motes(count = 260) {
  const g = new THREE.BufferGeometry(), p = new Float32Array(count * 3); for (let i = 0; i < p.length; i++) p[i] = Math.random() * 24;
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, uniforms: { uTime: { value: 0 }, uColor: env.uEnvAccent },
    vertexShader: `uniform float uTime; varying float vA; void main() { vec3 q = position + vec3(sin(uTime * 0.3 + position.y), uTime * 0.22, cos(uTime * 0.25 + position.x)) ; vec3 c = cameraPosition; q = mod(q - c, 24.0) - 12.0 + c; vec4 mv = viewMatrix * vec4(q, 1.0); float d = -mv.z; vA = smoothstep(0.8, 2.5, d) * smoothstep(12.0, 6.0, d) * (0.5 + 0.5 * sin(uTime * 1.3 + position.z * 3.0)); gl_PointSize = clamp(34.0 / max(d, 0.5), 1.5, 9.0); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: INFO_OUT + `uniform vec3 uColor; varying float vA; void main() { float r = length(gl_PointCoord - 0.5); gl_FragColor = vec4((uColor + 0.35) * smoothstep(0.5, 0.0, r) * vA * 0.8, 0.0); gInfo = vec4(0.0); }`,
  });
  const o = new THREE.Points(g, m); o.frustumCulled = false; o.renderOrder = 5; return o;
}
