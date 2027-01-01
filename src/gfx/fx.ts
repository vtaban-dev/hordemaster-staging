import * as THREE from 'three';
import { INFO_OUT, shellMaterial } from './ink';
import { SPRITE, spriteAtlas } from './textures';
import { PORTAL } from '../portal';

const MAX = 900;
interface P { x: number; y: number; z: number; vx: number; vy: number; vz: number; g: number; drag: number; life: number; age: number; s0: number; s1: number; rot: number; spin: number; r: number; gr: number; b: number; sprite: number; add: number; flat: number; dx: number; dy: number; dz: number; len: number; follow: boolean }
export interface Puff { at: { x: number; y: number; z: number }; vel?: { x: number; y: number; z: number }; g?: number; drag?: number; life?: number; size?: number; end?: number; color?: THREE.ColorRepresentation; glow?: number; sprite?: keyof typeof SPRITE; add?: boolean; flat?: boolean; spin?: number; dir?: { x: number; y: number; z: number }; len?: number }

const C = new THREE.Color();
/** Every comic stamp on screen: smoke, blood, sparks, tracers, floor stains. One draw call. */
export class Fx {
  readonly group = new THREE.Group();
  private list: P[] = [];
  private mesh: THREE.Mesh; private g = new THREE.InstancedBufferGeometry();
  private a = { iPos: new Float32Array(MAX * 4), iCol: new Float32Array(MAX * 4), iDir: new Float32Array(MAX * 4), iMisc: new Float32Array(MAX * 3) };
  private shells: { m: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>; age: number; life: number; r0: number; r1: number }[] = [];
  private sphere = new THREE.SphereGeometry(1, 32, 20);

  constructor() {
    const q = new THREE.PlaneGeometry(2, 2); this.g.index = q.index; this.g.attributes.position = q.attributes.position; this.g.attributes.uv = q.attributes.uv;
    for (const [k, n] of [['iPos', 4], ['iCol', 4], ['iDir', 4], ['iMisc', 3]] as const) this.g.setAttribute(k, new THREE.InstancedBufferAttribute(this.a[k], n).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, side: THREE.DoubleSide,
      uniforms: { t: { value: spriteAtlas() } },
      vertexShader: `attribute vec4 iPos, iCol, iDir; attribute vec3 iMisc; varying vec2 vUv; varying vec4 vCol; varying float vAdd;
        void main() {
          float c = cos(iMisc.x), s = sin(iMisc.x); vec2 p = mat2(c, s, -s, c) * position.xy * iPos.w; vec3 w = iPos.xyz; vec4 mv;
          if (iMisc.z > 0.5) { w += vec3(p.x, 0.0, p.y); mv = viewMatrix * vec4(w, 1.0); }
          else if (iDir.w > 0.0) {
            vec3 a = (viewMatrix * vec4(iPos.xyz, 1.0)).xyz, d = mat3(viewMatrix) * iDir.xyz, side = normalize(cross(d, a));
            mv = vec4(a + d * position.x * iDir.w * 0.5 + side * position.y * iPos.w, 1.0);
          } else { mv = viewMatrix * vec4(w, 1.0); mv.xy += p; }
          float i = floor(iMisc.y + 0.5); vUv = (uv * 0.98 + 0.01 + vec2(mod(i, 4.0), 1.0 - floor(i / 4.0))) * vec2(0.25, 0.5);
          vCol = vec4(iCol.rgb, abs(iCol.a)); vAdd = step(iCol.a, 0.0); gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: INFO_OUT + `uniform sampler2D t; varying vec2 vUv; varying vec4 vCol; varying float vAdd;
        void main() { vec4 x = texture2D(t, vUv); float a = x.a * vCol.a; if (a < 0.01) discard; gl_FragColor = vec4(x.rgb * vCol.rgb * a, a * (1.0 - vAdd)); gInfo = vec4(0.0); }`,
    });
    this.mesh = new THREE.Mesh(this.g, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 5; this.group.add(this.mesh);
  }

  add(p: Puff) {
    if (this.list.length >= MAX) this.list.shift();
    C.set(p.color ?? '#fff').multiplyScalar(p.glow ?? 1);
    const v = p.vel ?? { x: 0, y: 0, z: 0 }, d = p.dir ?? { x: 0, y: 0, z: 0 }, s = p.size ?? 0.2;
    this.list.push({ x: p.at.x, y: p.at.y, z: p.at.z, vx: v.x, vy: v.y, vz: v.z, g: p.g ?? 0, drag: p.drag ?? 0, life: p.life ?? 0.4, age: 0, s0: s, s1: p.end ?? s, rot: p.len ? 0 : Math.random() * 6.28, spin: p.spin ?? 0, r: C.r, gr: C.g, b: C.b, sprite: SPRITE[p.sprite ?? 'soft'], add: p.add ? -1 : 1, flat: p.flat ? 1 : 0, dx: d.x, dy: d.y, dz: d.z, len: p.len ?? 0, follow: !!p.vel && !!p.len });
  }
  private burst(n: number, at: Puff['at'], speed: number, f: (v: { x: number; y: number; z: number }) => Omit<Puff, 'at' | 'vel'>, up = 0.5) {
    for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, e = Math.random() * 1.6 - 0.6, k = speed * (0.35 + Math.random() * 0.8), v = { x: Math.cos(a) * Math.cos(e) * k, y: Math.sin(e) * k + up * speed, z: Math.sin(a) * Math.cos(e) * k }; this.add({ at, vel: v, ...f(v) }); }
  }
  tracer(from: THREE.Vector3, to: THREE.Vector3, color: string, width = 0.035) {
    const d = to.clone().sub(from), L = d.length(); if (L < 1) return; d.divideScalar(L);
    const len = Math.min(5, L * 0.6), sp = 190, at = from.clone().addScaledVector(d, len / 2);
    this.add({ at, vel: d.clone().multiplyScalar(sp), dir: d, len, life: Math.max(0.03, (L - len) / sp), size: width, color, glow: 2.6, sprite: 'streak', add: true });
  }
  muzzle(at: THREE.Vector3, dir: THREE.Vector3, k: number, color = '#ffb43c') {
    this.add({ at: at.clone().addScaledVector(dir, 0.1 * k), size: 0.17 * k, end: 0.26 * k, life: 0.05, sprite: 'star', color, glow: 2.4 });
    this.add({ at, size: 0.4 * k, life: 0.06, color, glow: 1.2, add: true });
    this.add({ at, vel: { x: dir.x * 1.5, y: 0.5, z: dir.z * 1.5 }, drag: 3, size: 0.05 * k, end: 0.17 * k, life: 0.3, sprite: 'puff', color: '#a8a29a' });
  }
  spark(at: THREE.Vector3, color = '#ffc46a') {
    this.add({ at, size: 0.09, end: 0.15, life: 0.07, sprite: 'star', color, glow: 2 });
    this.burst(4, at, 5, v => { const L = Math.hypot(v.x, v.y, v.z); return { dir: { x: v.x / L, y: v.y / L, z: v.z / L }, len: 0.24, size: 0.02, life: 0.22, g: 12, color, glow: 2.2, sprite: 'streak', add: true }; });
    this.add({ at, vel: { x: 0, y: 0.6, z: 0 }, size: 0.08, end: 0.22, life: 0.4, sprite: 'puff', color: '#8f8a84' });
  }
  /** CrazyGames is for twelve and up, so there every hit throws sparks. */
  blood(at: THREE.Vector3, dir: THREE.Vector3, n: number, color = '#b81222') {
    if (PORTAL) { this.spark(at); return; }
    for (let i = 0; i < n; i++) this.add({ at, vel: { x: dir.x * 4 + (Math.random() - 0.5) * 5, y: 1.5 + Math.random() * 3, z: dir.z * 4 + (Math.random() - 0.5) * 5 }, g: 13, size: 0.05 + Math.random() * 0.1, end: 0.02, life: 0.5, sprite: 'splat', color });
    this.add({ at, size: 0.16, end: 0.34 + n * 0.02, life: 0.13, sprite: 'splat', color });
  }
  stain(x: number, z: number, size: number, color = '#5e0d18') { if (!PORTAL) this.add({ at: { x, y: 0.03 + Math.random() * 0.015, z }, size, end: size * 1.12, life: 40, sprite: 'splat', color, flat: true }); }
  explode(at: THREE.Vector3, r: number, hot = '#ff8a1f') {
    this.add({ at, size: r * 0.55, end: r * 0.9, life: 0.12, sprite: 'star', color: '#ffe27a', glow: 2.6 });
    this.add({ at, size: r * 1.6, life: 0.25, color: hot, glow: 1.4, add: true });
    this.burst(9, at, r * 1.5, () => ({ drag: 4, size: r * 0.12, end: r * 0.36, life: 0.5 + Math.random() * 0.35, sprite: 'puff', color: Math.random() < 0.5 ? hot : '#ffcf4a', glow: 1.3, spin: 1 }));
    this.burst(7, at, r, () => ({ drag: 2.5, size: r * 0.14, end: r * 0.4, life: 0.8 + Math.random() * 0.6, sprite: 'puff', color: '#4c4650', spin: 0.8 }), 0.9);
    this.burst(12, at, r * 3, v => { const L = Math.hypot(v.x, v.y, v.z); return { dir: { x: v.x / L, y: v.y / L, z: v.z / L }, len: 0.6, size: 0.04, life: 0.35, g: 14, color: '#ffd23c', glow: 2.5, sprite: 'streak', add: true }; });
    this.burst(5, at, r * 1.8, () => ({ g: 14, size: 0.12, end: 0.08, life: 0.9, sprite: 'shard', color: '#6c6470', spin: 9 }));
    this.stain(at.x, at.z, r * 0.45, '#17131a');
  }
  shell(at: { x: number; y: number; z: number }, r0: number, r1: number, life: number, color: string, strength = 1.6) {
    const m = new THREE.Mesh(this.sphere, shellMaterial(color, 2, strength)); m.position.set(at.x, at.y, at.z); m.scale.setScalar(r0); m.renderOrder = 4; this.group.add(m); this.shells.push({ m, age: 0, life, r0, r1 });
  }

  /** Moves everything along with whatever carries it. */
  carry(d: { x: number; y: number; z: number }) { for (const p of this.list) { p.x += d.x; p.y += d.y; p.z += d.z; } }
  update(dt: number) {
    const L = this.list; let n = 0;
    for (let i = 0; i < L.length; i++) {
      const p = L[i]; p.age += dt; if (p.age >= p.life) continue;
      L[n++] = p;
      if (p.drag) { const k = Math.exp(-dt * p.drag); p.vx *= k; p.vy *= k; p.vz *= k; }
      p.vy -= p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rot += p.spin * dt;
      if (!p.flat && p.y < 0.04 && p.g) { p.y = 0.04; p.vy *= -0.3; p.vx *= 0.6; p.vz *= 0.6; }
    }
    L.length = n;
    const { iPos, iCol, iDir, iMisc } = this.a;
    for (let i = 0; i < n; i++) {
      const p = L[i], t = p.age / p.life, a = p.flat ? Math.min(1, (1 - t) * 6) : t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4;
      const e = 1 - (1 - t) * (1 - t), size = p.s0 + (p.s1 - p.s0) * (p.flat ? Math.min(1, p.age * 6) : e);
      iPos.set([p.x, p.y, p.z, size], i * 4); iCol.set([p.r, p.gr, p.b, a * p.add], i * 4); iDir.set([p.dx, p.dy, p.dz, p.len], i * 4); iMisc.set([p.rot, p.sprite, p.flat], i * 3);
    }
    this.g.instanceCount = n;
    for (const k of ['iPos', 'iCol', 'iDir', 'iMisc']) (this.g.attributes[k] as THREE.BufferAttribute).needsUpdate = true;
    this.shells = this.shells.filter(s => {
      s.age += dt; const t = s.age / s.life; if (t >= 1) { this.group.remove(s.m); s.m.material.dispose(); return false; }
      s.m.scale.setScalar(s.r0 + (s.r1 - s.r0) * (1 - Math.pow(1 - t, 3))); s.m.material.uniforms.uAlpha.value = t < 0.5 ? 1 : 2 - t * 2; return true;
    });
  }
  clear() { this.list.length = 0; for (const s of this.shells) this.group.remove(s.m); this.shells = []; }
}
