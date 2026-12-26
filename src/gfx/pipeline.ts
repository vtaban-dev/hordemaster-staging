import { density, touch } from '../mobile';
import * as THREE from 'three';
import { Pace, STEPS } from './pace';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';

const QUAD_VS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const BLOOM_LEVELS = 5;

/** Dual-filter bloom: shrink the bright parts step by step, then add them back up. */
class Bloom {
  private steps: THREE.WebGLRenderTarget[] = [];
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private mat = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    uniforms: { t: { value: null }, px: { value: new THREE.Vector2() }, cut: { value: 0 }, up: { value: 0 } },
    vertexShader: QUAD_VS,
    fragmentShader: `uniform sampler2D t; uniform vec2 px; uniform float cut, up; varying vec2 vUv;
      vec3 s(vec2 o) { return min(texture2D(t, vUv + o * px).rgb, vec3(12.0)); }
      void main() {
        vec3 c;
        if (up > 0.5) c = (s(vec2(-2, 0)) + s(vec2(2, 0)) + s(vec2(0, -2)) + s(vec2(0, 2)) + 2.0 * (s(vec2(-1, 1)) + s(vec2(1, 1)) + s(vec2(1, -1)) + s(vec2(-1, -1)))) / 12.0;
        else c = (4.0 * s(vec2(0)) + s(vec2(-1, -1)) + s(vec2(1, 1)) + s(vec2(1, -1)) + s(vec2(-1, 1))) / 8.0;
        if (cut > 0.0) { float l = max(c.r, max(c.g, c.b)); c *= smoothstep(cut, cut * 1.8, l); }
        gl_FragColor = vec4(c * (up > 0.5 ? 0.72 : 1.0), 1.0);
      }`,
  });
  constructor() { const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat); q.frustumCulled = false; this.scene.add(q); }
  setSize(w: number, h: number) {
    for (const t of this.steps) t.dispose();
    this.steps = Array.from({ length: BLOOM_LEVELS }, (_, i) => new THREE.WebGLRenderTarget(Math.max(1, w >> (i + 1)), Math.max(1, h >> (i + 1)), { type: THREE.HalfFloatType, depthBuffer: false }));
  }
  render(r: THREE.WebGLRenderer, source: THREE.Texture, w: number, h: number): THREE.Texture {
    const u = this.mat.uniforms, auto = r.autoClear;
    const pass = (from: THREE.Texture, fw: number, fh: number, to: THREE.WebGLRenderTarget, up: number, cut: number) => {
      u.t.value = from; u.px.value.set((up ? 0.5 : 1) / fw, (up ? 0.5 : 1) / fh); u.up.value = up; u.cut.value = cut;
      this.mat.blending = up ? THREE.AdditiveBlending : THREE.NoBlending;
      r.autoClear = !up; r.setRenderTarget(to); r.render(this.scene, this.cam);
    };
    this.steps.forEach((t, i) => { const p = this.steps[i - 1]; pass(p?.texture ?? source, p?.width ?? w, p?.height ?? h, t, 0, i ? 0 : 1.0); });
    for (let i = this.steps.length - 1; i > 0; i--) { const p = this.steps[i]; pass(p.texture, p.width, p.height, this.steps[i - 1], 1, 0); }
    r.autoClear = auto;
    return this.steps[0].texture;
  }
}

/** Half-size pass: contact shadow in alpha, mirror image of the scene on polished floors in rgb. */
class Depthful {
  target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
  private scene = new THREE.Scene(); private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private mat = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, blending: THREE.NoBlending, uniforms: { tColor: { value: null }, tInfo: { value: null }, uTan: { value: new THREE.Vector2() } }, defines: { RAYS: 6, STRIDE: 18, GROW: 1.3 }, vertexShader: QUAD_VS,
    fragmentShader: `uniform sampler2D tColor, tInfo; uniform vec2 uTan; varying vec2 vUv;
      vec3 at(vec2 uv, float d) { return vec3((uv * 2.0 - 1.0) * uTan, -1.0) * d; }
      void main() {
        vec4 g = texture2D(tInfo, vUv); if (g.w < 0.01) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
        float len = length(g.xyz), mirror = clamp(len - 1.0, 0.0, 1.0); vec3 n = g.xyz / max(len, 1e-3), p = at(vUv, g.w);
        float spin = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) , occ = 0.0;
        float R = min(0.85, 0.12 + g.w * 0.12); vec2 px = R / (g.w * uTan * 2.0);
        for (int i = 0; i < RAYS; i++) {
          float k = (float(i) + 0.5) / float(RAYS), a = float(i) * 2.399963 + spin * 6.2831; vec2 uv = vUv + vec2(cos(a), sin(a)) * px * sqrt(k) * 1.0;
          float d = texture2D(tInfo, uv).w; if (d < 0.01) continue; vec3 v = at(uv, d) - p; float l = length(v);
          occ += max(0.0, dot(n, v) / (l + 1e-3) - 0.12) * smoothstep(R * 2.2, R * 0.4, l);
        }
        float ao = clamp(1.0 - occ / float(RAYS) * 2.5, 0.0, 1.0);
        vec3 refl = vec3(0.0);
        if (mirror > 0.03) {
          vec3 dir = normalize(p), r = reflect(dir, n); float t = 0.12 + spin * 0.12, last = 0.0;
          for (int i = 0; i < STRIDE; i++) {
            vec3 q = p + r * t; if (q.z > -0.1) break; vec2 uv = q.xy / (-q.z * uTan) * 0.5 + 0.5; if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) break;
            float d = texture2D(tInfo, uv).w, gap = -q.z - d;
            if (d > 0.01 && gap > 0.0 && gap < 0.35 + (t - last) * 1.6) { vec2 e = smoothstep(vec2(0.0), vec2(0.12), uv) * smoothstep(vec2(1.0), vec2(0.88), uv); refl = min(texture2D(tColor, uv).rgb, vec3(3.0)) * e.x * e.y * smoothstep(26.0, 6.0, t); break; }
            last = t; t = t * GROW + 0.06;
          }
          refl *= mirror * (0.24 + 0.7 * pow(1.0 - clamp(dot(-dir, n), 0.0, 1.0), 3.0));
        }
        gl_FragColor = vec4(refl, ao);
      }`,
  });
  constructor() { const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat); q.frustumCulled = false; this.scene.add(q); }
  render(r: THREE.WebGLRenderer, color: THREE.Texture, info: THREE.Texture, tan: THREE.Vector2) { const u = this.mat.uniforms; u.tColor.value = color; u.tInfo.value = info; u.uTan.value.copy(tan); r.setRenderTarget(this.target); r.render(this.scene, this.cam); return this.target.texture; }
}

/** Smoothing the edges softens the paint too: this brings back the contrast between neighbours, held inside their own range so nothing rings or sparkles. */
const CRISP = FXAAShader.fragmentShader.replace(/gl_FragColor\s*=([^;]+);\s*\}\s*$/, `vec4 px = $1; vec2 o = resolution.xy;
  vec3 n = texture2D(tDiffuse, vUv + vec2(0.0, o.y)).rgb, s = texture2D(tDiffuse, vUv - vec2(0.0, o.y)).rgb, e = texture2D(tDiffuse, vUv + vec2(o.x, 0.0)).rgb, w = texture2D(tDiffuse, vUv - vec2(o.x, 0.0)).rgb;
  vec3 low = min(px.rgb, min(min(n, s), min(e, w))), high = max(px.rgb, max(max(n, s), max(e, w)));
  gl_FragColor = vec4(clamp(px.rgb + (px.rgb * 4.0 - n - s - e - w) * 0.22, low, high), px.a);
}`);

/**
 * Makes the picture larger without the softness of plain stretching: looks which way an edge runs and samples along it.
 * After AMD FidelityFX Super Resolution 1.0 (EASU), MIT license, Copyright (c) 2021 Advanced Micro Devices, Inc.
 */
const ENLARGE = `uniform sampler2D tDiffuse; uniform vec2 uSize; varying vec2 vUv;
  vec3 at(ivec2 p) { return texelFetch(tDiffuse, clamp(p, ivec2(0), ivec2(uSize) - 1), 0).rgb; }
  float luma(vec3 c) { return c.g + 0.5 * (c.r + c.b); }
  void side(inout vec2 dir, inout float len, float w, float up, float left, float mid, float right, float down) {
    vec2 d = vec2(right - left, down - up), most = max(vec2(abs(right - mid), abs(down - mid)), vec2(abs(mid - left), abs(mid - up))), k = clamp(abs(d) / max(most, 1e-5), 0.0, 1.0); dir += d * w; len += dot(k * k, vec2(w));
  }
  void tap(inout vec3 sum, inout float tot, vec2 o, vec2 dir, vec2 len, float lob, float cut, vec3 c) {
    vec2 v = vec2(dot(o, dir), dot(o, vec2(-dir.y, dir.x))) * len; float d = min(dot(v, v), cut), b = 0.4 * d - 1.0, a = lob * d - 1.0, w = (1.5625 * b * b - 0.5625) * a * a; sum += c * w; tot += w;
  }
  void main() {
    vec2 p = vUv * uSize - 0.5, q = floor(p); p -= q; ivec2 i = ivec2(q);
    // the result never leaves the range of the four nearest, so where they agree there is nothing to work out
    vec3 f = at(i), g = at(i + ivec2(1, 0)), k = at(i + ivec2(0, 1)), l = at(i + ivec2(1, 1)), span = max(max(f, g), max(k, l)) - min(min(f, g), min(k, l));
    if (max(span.r, max(span.g, span.b)) < 0.02) { gl_FragColor = vec4(mix(mix(f, g, p.x), mix(k, l, p.x), p.y), 1.0); return; }
    vec3 b = at(i + ivec2(0, -1)), c = at(i + ivec2(1, -1)), e = at(i + ivec2(-1, 0)), h = at(i + ivec2(2, 0)), j = at(i + ivec2(-1, 1)), m = at(i + ivec2(2, 1)), n = at(i + ivec2(0, 2)), o = at(i + ivec2(1, 2));
    float B = luma(b), C = luma(c), E = luma(e), F = luma(f), G = luma(g), H = luma(h), J = luma(j), K = luma(k), L = luma(l), M = luma(m), N = luma(n), O = luma(o), len = 0.0; vec2 dir = vec2(0.0);
    side(dir, len, (1.0 - p.x) * (1.0 - p.y), B, E, F, G, K); side(dir, len, p.x * (1.0 - p.y), C, F, G, H, L); side(dir, len, (1.0 - p.x) * p.y, F, J, K, L, N); side(dir, len, p.x * p.y, G, K, L, M, O);
    float r = dot(dir, dir); dir = r < 3e-5 ? vec2(1.0, 0.0) : dir / sqrt(r); len = len * 0.5; len *= len;
    vec2 s = vec2(1.0 + (1.0 / max(abs(dir.x), abs(dir.y)) - 1.0) * len, 1.0 - 0.5 * len); float lob = 0.5 - 0.29 * len, cut = 1.0 / lob, tot = 0.0; vec3 sum = vec3(0.0);
    tap(sum, tot, vec2(0, -1) - p, dir, s, lob, cut, b); tap(sum, tot, vec2(1, -1) - p, dir, s, lob, cut, c); tap(sum, tot, vec2(-1, 0) - p, dir, s, lob, cut, e); tap(sum, tot, -p, dir, s, lob, cut, f); tap(sum, tot, vec2(1, 0) - p, dir, s, lob, cut, g); tap(sum, tot, vec2(2, 0) - p, dir, s, lob, cut, h);
    tap(sum, tot, vec2(-1, 1) - p, dir, s, lob, cut, j); tap(sum, tot, vec2(0, 1) - p, dir, s, lob, cut, k); tap(sum, tot, vec2(1, 1) - p, dir, s, lob, cut, l); tap(sum, tot, vec2(2, 1) - p, dir, s, lob, cut, m); tap(sum, tot, vec2(0, 2) - p, dir, s, lob, cut, n); tap(sum, tot, vec2(1, 2) - p, dir, s, lob, cut, o);
    gl_FragColor = vec4(clamp(sum / tot, min(min(f, g), min(k, l)), max(max(f, g), max(k, l))), 1.0);
  }`;

/** What a computer draws of the scene (about 2100 x 1200), of a lone figure close up, and the largest picture it enlarges that to: a laptop's whole screen. */
const DESK = { play: 2.55e6, close: 3.2e6, screen: 6e6 };
/** The largest picture a phone enlarges to, about 2400 x 1350. */
const MOST_PIXELS = 3.2e6;
/** A phone could draw every pixel of its screen, and would get hot doing it. It draws this many and enlarges them; a lone figure close up gets more, and a slow phone never goes below the last. */
const COOL = { play: 1.5e6, close: 2.2e6, least: 0.7e6 };

/** Scene -> colour + normal/distance -> bloom -> ink lines, fog and grade -> smooth edges -> screen. */
export class Pipeline {
  readonly renderer: THREE.WebGLRenderer;
  private target: THREE.WebGLRenderTarget;
  private bloom = new Bloom(); private depthful = new Depthful();
  private quadScene = new THREE.Scene();
  private quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  /** The finished picture before its edges are smoothed: ink is drawn per pixel, after the scene's own antialiasing. */
  private inked = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false }); private smooth = new THREE.ShaderMaterial({ ...FXAAShader, fragmentShader: CRISP, uniforms: THREE.UniformsUtils.clone(FXAAShader.uniforms), depthTest: false, depthWrite: false, blending: THREE.NoBlending }); private smoothScene = new THREE.Scene();
  /** The finished picture when it was drawn smaller than the screen, and what brings it up to size. */
  private small = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false }); private enlarge = new THREE.ShaderMaterial({ uniforms: { tDiffuse: { value: this.small.texture }, uSize: { value: new THREE.Vector2() } }, vertexShader: QUAD_VS, fragmentShader: ENLARGE, depthTest: false, depthWrite: false, blending: THREE.NoBlending }); private enlargeScene = new THREE.Scene(); private enlarged = false;
  private readonly pace = new Pace(); private fine = false;
  private get scale() { return STEPS[this.pace.step].scale; } /** Contact shadows and floor reflections: the first thing a slow machine gives up. */ private get rich() { return STEPS[this.pace.step].rich; }
  private quality: 'high' | 'low' = 'high'; /** Phones draw the shadows anew 30 times a second, and at once in a new scene. */ private shade = { scene: null as THREE.Scene | null, age: 0 };
  readonly look: THREE.ShaderMaterial;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', alpha: true });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = !touch;
    this.renderer.info.autoReset = false;
    this.target = this.makeTarget(4, 4);
    this.look = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, // two taps each way, each between four texels, read the same sixteen as four would for a quarter of the traffic
      uniforms: {
        tColor: { value: null }, tBloom: { value: null }, tInfo: { value: null }, uPx: { value: new THREE.Vector2() }, uTime: { value: 0 },
        uFog: { value: new THREE.Color('#223') }, uFogNear: { value: 20 }, uFogFar: { value: 90 }, uFogMax: { value: 0.8 },
        uSkyTop: { value: new THREE.Color('#1b2a55') }, uSkyLow: { value: new THREE.Color('#7fa0c8') },
        /** 1 thins the ink on far figures; 0 keeps it bold on the models of the base and the map. */ uFine: { value: 1 }, /** 1 is a bright day over the map: soft coloured ink, light shadows, no dark corners. */ uAiry: { value: 0 }, uHurt: { value: 0 }, uFrost: { value: 0 }, /** The lights are out, 0 to 1, but for the one over this spot, seen from the camera. */ uDark: { value: 0 }, uSpot: { value: new THREE.Vector3() }, uRage: { value: 0 }, uGrey: { value: 0 }, /** Near death, 0 to 1, and the heartbeat on top of it. */ uDying: { value: 0 }, uBeat: { value: 0 }, uLine: { value: 1.1 }, uClear: { value: 0 },
        tDepthful: { value: null }, uDepthful: { value: 1 }, uTan: { value: new THREE.Vector2(1, 1) }, uCam: { value: new THREE.Matrix3() }, uSun: { value: new THREE.Vector3(0.62, 0.34, 0.7).normalize() },
      },
      vertexShader: QUAD_VS,
      fragmentShader: `
        uniform sampler2D tColor, tInfo, tBloom, tDepthful; uniform float uDepthful; uniform vec2 uTan; uniform mat3 uCam; uniform vec3 uSun; uniform vec2 uPx; uniform float uTime, uFogNear, uFogFar, uFogMax, uHurt, uFrost, uDark, uRage, uGrey, uDying, uBeat, uLine, uClear, uFine, uAiry;
        uniform vec3 uFog, uSkyTop, uSkyLow, uSpot; varying vec2 vUv;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
        float fbm(vec2 p) { return noise(p) * 0.5 + noise(p * 2.1 + 7.0) * 0.27 + noise(p * 4.3 + 3.0) * 0.15 + noise(p * 8.7) * 0.08; }
        vec3 skyAt(vec3 d) {
          vec3 c = mix(uSkyLow, uSkyTop, smoothstep(0.0, 0.55, d.y + 0.05));
          float s = max(0.0, dot(d, uSun)); c += vec3(1.0, 0.62, 0.28) * (pow(s, 6.0) * 0.45 + pow(s, 60.0) * 0.5) + vec3(1.0, 0.9, 0.65) * smoothstep(0.9988, 0.9992, s) * 5.0;
          // a broken moon hangs over the canyon
          vec3 m = normalize(vec3(-0.55, 0.42, 0.72)), mx = normalize(cross(vec3(0, 1, 0), m)), my = cross(m, mx); vec2 q = vec2(dot(d, mx), dot(d, my)) / 0.17; float r = length(q);
          if (dot(d, m) > 0.0 && r < 1.0) { vec3 n = vec3(q, sqrt(1.0 - r * r)); float lit = smoothstep(-0.25, 0.5, dot(n, normalize(vec3(-0.7, 0.35, 0.45)))), cr = fbm(q * 3.0 + 4.0); vec3 mc = mix(vec3(0.42, 0.55, 0.95), vec3(0.98, 0.95, 1.0), smoothstep(0.35, 0.6, cr)); c = mix(c, c * 0.75 + mc * lit * 0.7, 0.92 * smoothstep(1.0, 0.985, r)); }
          float ring = abs(length(vec2(q.x, q.y * 3.6 + q.x * 0.9)) - 1.55); if (dot(d, m) > 0.0 && (r > 1.0 || q.y * 3.6 + q.x * 0.9 < 0.0)) c += vec3(0.75, 0.8, 1.0) * smoothstep(0.16, 0.10, ring) * (0.35 + 0.3 * step(0.05, ring));
          // painted cloud banks: a hard lit rim over a soft body
          if (d.y > 0.01) { vec2 p = d.xz / (d.y + 0.16) * 1.25 + vec2(uTime * 0.012, 0.0); float f = fbm(p * vec2(0.8, 1.5)), g = fbm(p * vec2(0.8, 1.5) - uSun.xz * 0.16), k = smoothstep(0.52, 0.60, f) * smoothstep(0.01, 0.14, d.y); vec3 cl = mix(vec3(0.62, 0.56, 0.86), vec3(1.0, 0.93, 0.84), smoothstep(-0.05, 0.08, f - g + 0.02)); c = mix(c, cl + vec3(1.0, 0.6, 0.3) * pow(s, 8.0) * 0.6, k * 0.85); }
          return c;
        }
        float inv(vec4 g) { return g.w > 0.01 ? 1.0 / g.w : 0.0; }
        void main() {
          vec4 c = texture2D(tColor, vUv), g = texture2D(tInfo, vUv);
          vec2 screen = vUv / uPx;
          // a pen that presses harder on near things and is never quite steady
          float w = uClear > 0.5 ? uLine : uLine * (0.75 + 0.7 * noise(screen * 0.018)) * clamp(9.0 / max(g.w, 0.5), 0.75, 1.5);
          vec2 o = uPx * w;
          vec4 a = texture2D(tInfo, vUv + o), b = texture2D(tInfo, vUv - o);
          vec4 d = texture2D(tInfo, vUv + vec2(o.x, -o.y)), e = texture2D(tInfo, vUv + vec2(-o.x, o.y));
          float ia = inv(a), ib = inv(b), ic = inv(d), ie = inv(e), i0 = inv(g), front = max(i0, max(max(ia, ib), max(ic, ie)));
          // the pen is as wide as ever on something far off and small, and would fill it in: there it keeps to the inside, skips the creases and takes on the colour under it
          float small = uClear > 0.5 ? 0.0 : uFine * smoothstep(0.0035, 0.015, 2.0 * uTan.y * uPx.y / max(front, 0.002)), behind = smoothstep(1.03, 1.10, front / max(i0, 1e-4));
          // 1/distance is linear on a flat surface, so this only fires on real silhouettes
          float dz = max(abs(ia + ib - 2.0 * i0), abs(ic + ie - 2.0 * i0)) / max(i0, 0.004);
          float edge = smoothstep(0.035, 0.10, dz) * (1.0 - small * behind);
          float dn = max(1.0 - dot(normalize(a.xyz + 1e-5), normalize(b.xyz + 1e-5)), 1.0 - dot(normalize(d.xyz + 1e-5), normalize(e.xyz + 1e-5)));
          if (g.w > 0.01) edge = max(edge, smoothstep(0.35, 0.75, dn) * 0.85 * (1.0 - 0.75 * small) * (1.0 - smoothstep(25.0, 70.0, g.w)));
          float near = g.w > 0.01 ? g.w : uClear > 0.5 ? 0.0 : 1e3; // a picture's outline is solid ink, with no sky behind it to show through
          vec3 col = c.rgb;
          if (g.w <= 0.01) {
            vec3 sky = skyAt(normalize(uCam * vec3((vUv * 2.0 - 1.0) * uTan, -1.0)));
            col += sky * (1.0 - c.a);
          }
          if (uDepthful > 0.5 && g.w > 0.01) {
            // depth-aware blur hides the half-size pass
            vec4 sum = vec4(0.0); float tot = 0.0; vec2 mid = floor(vUv / (uPx * 2.0) + 0.5) * uPx * 2.0;
            for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) { vec2 u = mid + (vec2(float(i), float(j)) - 0.5) * uPx * 4.0; float wd = texture2D(tInfo, u).w, k = exp(-abs(wd - g.w) / (g.w * 0.03 + 0.02)); sum += texture2D(tDepthful, u) * k; tot += k; }
            sum /= max(tot, 1e-3); float lamp = smoothstep(1.0, 1.6, max(col.r, max(col.g, col.b)));
            col *= mix(mix(mix(vec3(0.20, 0.15, 0.36), vec3(0.62, 0.68, 0.9), uAiry), vec3(1.0), sum.a), vec3(1.0), lamp); col += sum.rgb;
          }
          col = mix(col, mix(vec3(0.012, 0.010, 0.022), col * 0.3, max(small * 0.75, uAiry)), edge * (1.0 - smoothstep(60.0, 160.0, near) * 0.6));
          if (g.w > 0.01) { vec3 d = normalize(uCam * vec3((vUv * 2.0 - 1.0) * uTan, -1.0)); vec3 fog = uFog + vec3(1.0, 0.55, 0.25) * pow(max(0.0, dot(d, uSun)), 5.0) * 0.35 * step(100.0, uFogFar); col = mix(col, fog, smoothstep(uFogNear, uFogFar, g.w) * uFogMax * (1.0 - clamp(c.a, 0.0, 1.0))); }
          if (uDark > 0.0) { // one lamp over the boss, a little sight right around the hero, and whatever glows by itself
            vec3 at = uCam * vec3((vUv * 2.0 - 1.0) * uTan, -1.0) * g.w; float pool = g.w > 0.01 ? smoothstep(4.2, 1.4, length(at.xz - uSpot.xz)) : 0.0, own = g.w > 0.01 ? 0.3 * exp(-max(0.0, g.w - 2.5) * 0.3) : 0.0, glow = smoothstep(0.9, 2.0, max(c.r, max(c.g, c.b)));
            col *= mix(vec3(1.0), max(vec3(1.15, 1.0, 0.78) * pool, vec3(max(max(own, glow * 0.8), 0.035))), uDark);
          }
          col += texture2D(tBloom, vUv).rgb * 0.55 * (1.0 - 0.5 * uDark);
          // grade
          col = 1.0 - exp(-col * 1.7);
          float l = dot(col, vec3(0.3, 0.59, 0.11));
          col = mix(vec3(l), col, 1.06 - uGrey * 0.93);
          col = pow(max(col, 0.0), vec3(1.0 / 2.2));
          col = mix(col, col * col * (3.0 - 2.0 * col), 0.35);
          float lg = dot(col, vec3(0.3, 0.59, 0.11)); col += vec3(-0.012, -0.004, 0.035) * smoothstep(0.45, 0.0, lg) + vec3(0.028, 0.012, -0.022) * smoothstep(0.5, 1.0, lg);
          // the purest colours give a little back, so a red barrel keeps its form instead of glowing flat
          float top = max(col.r, max(col.g, col.b)), pure = (top - min(col.r, min(col.g, col.b))) / max(top, 0.01); col = mix(col, vec3(dot(col, vec3(0.3, 0.59, 0.11))), 0.2 * smoothstep(0.55, 1.0, pure) * smoothstep(0.3, 0.8, top));
          vec2 v = vUv - 0.5; float vig = dot(v, v);
          col *= 1.0 - vig * 0.5 * (1.0 - uAiry);
          float rough = uDying + uHurt + uFrost + uRage > 0.0 ? noise(screen * 0.03) * 0.25 : 0.0;
          // near death the colour runs out from the edges in, and only what is truly red keeps it
          if (uDying > 0.0) {
            float hi = max(col.r, 0.001), len = length(g.xyz), red = max(smoothstep(0.24, 0.12, max(col.g, col.b) / hi) * smoothstep(0.12, 0.3, hi), g.w > 0.01 ? smoothstep(0.8, 0.6, len) * smoothstep(0.75, 0.5, max(col.g, col.b) / hi) : 0.0), gone = smoothstep(0.0, 0.3, vig * 0.9 + rough * 0.3 + uDying * 0.62 - 0.32);
            float ash = dot(col, vec3(0.34, 0.5, 0.16)); ash = mix(ash, ash * ash * (3.0 - 2.0 * ash), 0.75);
            col = mix(col, mix(vec3(ash * 0.92), vec3(col.r * 1.15, col.g * 0.5, col.b * 0.5), red), gone);
            col *= 1.0 - smoothstep(0.06, 0.52, vig + rough * 0.25 + uBeat * 0.07) * uDying * (0.62 + uBeat * 0.3);
          }
          col = mix(col, vec3(0.75, 0.02, 0.03), smoothstep(0.2, 0.62, vig + rough * 0.4) * uHurt);
          col = mix(col, vec3(0.55, 0.88, 1.0), smoothstep(0.18, 0.5, vig + rough * 0.6) * uFrost);
          col = mix(col, vec3(1.0, 0.42, 0.05), smoothstep(0.2, 0.55, vig + rough * 0.5) * uRage * 0.7);
          float alpha = uClear > 0.5 ? max(step(0.01, g.w), edge) : 1.0;
          gl_FragColor = vec4(col * alpha, alpha);
        }`,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.look);
    quad.frustumCulled = false;
    this.quadScene.add(quad);
    const last = new THREE.Mesh(quad.geometry, this.smooth); last.frustumCulled = false; this.smoothScene.add(last); const full = new THREE.Mesh(quad.geometry, this.enlarge); full.frustumCulled = false; this.enlargeScene.add(full);
    this.resize();
    addEventListener('resize', () => this.resize());
    // the system takes the graphics card away from a page that overloads it: come back lighter
    canvas.addEventListener('webglcontextrestored', () => { this.pace.reset(4); this.resize(); });
  }

  private makeTarget(w: number, h: number) {
    const t = new THREE.WebGLRenderTarget(w, h, { count: 2, type: THREE.HalfFloatType, samples: this.quality === 'high' && (touch || this.scale > 0.7) ? 2 : 0, /* every sample is memory to move, and that is what makes a machine hot: two and the last pass look like four */ minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    t.textures[1].minFilter = t.textures[1].magFilter = THREE.NearestFilter;
    t.resolveDepthBuffer = false; // nobody reads the depth afterwards, and copying it out cost a phone a tenth of its picture
    return t;
  }

  setQuality(q: 'high' | 'low') { if (q !== this.quality) { this.quality = q; this.pace.reset(); this.resize(); } }

  /** Full sharpness for a scene that is mostly one figure close up. */
  close(on: boolean) { if (on !== this.fine) { this.fine = on; this.resize(); } }

  resize() {
    // the screen always gets its own pixels; the scene is drawn with as many as the chip can shade, and enlarged
    const high = this.quality === 'high', own = density(), area = innerWidth * innerHeight, fit = (pixels: number) => Math.sqrt(pixels / area), cap = touch ? high ? 2.5 : 1.2 : high ? 2 : 1,
      sharp = touch ? Math.min(own, cap, Math.max(fit(COOL.least), fit(this.fine ? COOL.close : COOL.play) * this.scale)) : Math.min(this.fine ? Math.max(2, Math.min(own, cap)) : Math.min(own, cap), fit(this.fine ? DESK.close : DESK.play)) * this.scale;
    this.renderer.setPixelRatio(Math.max(sharp, touch ? Math.min(own, fit(MOST_PIXELS)) : Math.min(own, high ? own : cap, fit(DESK.screen))));
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.look.uniforms.uLine.value = Math.max(0.7, Math.min(1.1, sharp * (touch ? 0.49 : 0.58))); // fewer pixels must not mean fatter ink
    const full = this.renderer.getDrawingBufferSize(new THREE.Vector2()), s = full.clone().multiplyScalar(sharp / this.renderer.getPixelRatio()).round();
    this.enlarged = s.x < full.x - 2; this.small.setSize(this.enlarged ? s.x : 4, this.enlarged ? s.y : 4); this.enlarge.uniforms.uSize.value.copy(s);
    this.target.dispose();
    this.target = this.makeTarget(Math.max(2, s.x), Math.max(2, s.y)); this.inked.setSize(Math.max(2, s.x), Math.max(2, s.y)); this.smooth.uniforms.resolution.value.set(1 / Math.max(2, s.x), 1 / Math.max(2, s.y));
    this.bloom.setSize(Math.max(2, s.x), Math.max(2, s.y)); this.depthful.target.setSize(Math.max(2, s.x >> 1), Math.max(2, s.y >> 1));
  }

  /** What the machine manages at the moment, for the test page. */
  get report() { return `${this.target.width} x ${this.target.height} on ${this.renderer.domElement.width} x ${this.renderer.domElement.height}, step ${this.pace.step}, ${Math.round(1 / this.pace.mean)} frames`; }
  /** Keeps the frame rate by giving up looks, and takes them back when it can (gfx/pace.ts). */
  watch(dt: number, goal = 60) { if (document.visibilityState === 'visible' && this.pace.frame(dt, goal)) this.resize(); }

  render(scene: THREE.Scene, camera: THREE.Camera, dt: number, output: THREE.WebGLRenderTarget | null = null) {
    const r = this.renderer;
    r.info.reset(); const h = this.shade; h.age += dt; if (touch && (h.age > 0.025 || h.scene !== scene)) { r.shadowMap.needsUpdate = true; h.age = 0; h.scene = scene; }
    r.setRenderTarget(this.target);
    r.setClearColor(0x000000, 0);
    r.clear();
    r.render(scene, camera);
    const u = this.look.uniforms, cam = camera as THREE.PerspectiveCamera, deep = this.quality === 'high' && this.rich && !output && cam.isPerspectiveCamera;
    if (cam.isPerspectiveCamera) { const e = cam.projectionMatrix.elements; u.uTan.value.set(1 / e[0], 1 / e[5]); u.uCam.value.setFromMatrix4(cam.matrixWorld); }
    u.uDepthful.value = deep ? 1 : 0; if (deep) u.tDepthful.value = this.depthful.render(r, this.target.textures[0], this.target.textures[1], u.uTan.value);
    u.tBloom.value = this.bloom.render(r, this.target.textures[0], this.target.width, this.target.height);
    u.tColor.value = this.target.textures[0]; u.tInfo.value = this.target.textures[1];
    u.uPx.value.set(1 / this.target.width, 1 / this.target.height);
    u.uTime.value += dt;
    r.setRenderTarget(output ?? this.inked);
    r.render(this.quadScene, this.quadCam);
    if (!output) { this.smooth.uniforms.tDiffuse.value = this.inked.texture; r.setRenderTarget(this.enlarged ? this.small : null); r.render(this.smoothScene, this.quadCam); if (this.enlarged) { r.setRenderTarget(null); r.render(this.enlargeScene, this.quadCam); } }
  }

  /** Renders a small transparent picture of one object, in the same ink: drawn at twice the size of the result and shrunk, so every edge is smooth. `sharp` is pixels of the result per unit. */
  picture(scene: THREE.Scene, camera: THREE.Camera, w: number, h: number, sharp = 2): string {
    this.pace.excuse(); const old = this.target, u = this.look.uniforms, keep = { line: u.uLine.value, airy: u.uAiry.value, fog: u.uFogMax.value };
    const k = sharp * 2;
    this.target = this.makeTarget(w * k, h * k);
    const out = new THREE.WebGLRenderTarget(w * k, h * k);
    this.bloom.setSize(w * k, h * k);
    u.uClear.value = 1; u.uAiry.value = 0; u.uLine.value = k * 0.55; u.uFogMax.value = 0;
    this.render(scene, camera, 0, out);
    const px = new Uint8Array(w * h * k * k * 4);
    this.renderer.readRenderTargetPixels(out, 0, 0, w * k, h * k, px);
    this.renderer.setRenderTarget(null);
    const el = document.createElement('canvas'); el.width = w * k; el.height = h * k;
    const c = el.getContext('2d')!, img = c.createImageData(w * k, h * k), row = w * k * 4;
    for (let y = 0; y < h * k; y++) img.data.set(px.subarray((h * k - 1 - y) * row, (h * k - y) * row), y * row);
    c.putImageData(img, 0, 0);
    this.target.dispose(); out.dispose();
    this.target = old;
    u.uClear.value = 0; u.uAiry.value = keep.airy; u.uLine.value = keep.line; u.uFogMax.value = keep.fog;
    this.bloom.setSize(old.width, old.height);
    const small = document.createElement('canvas'); small.width = w * sharp; small.height = h * sharp; const s = small.getContext('2d')!; s.imageSmoothingQuality = 'high'; s.drawImage(el, 0, 0, small.width, small.height); return small.toDataURL();
  }
}
