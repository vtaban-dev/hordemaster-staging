import * as THREE from 'three';
import { rng } from '../rules/rng';
import type { Faction } from './factions';
import { INFO_OUT } from './ink';
import { Kit, type V3 } from './kit';
import { chance, K, roadAt, roadYaw, ROWS, spot, STEP } from './road';

/** The kinds of water a boat can cross. */
export type SeaPlace = 'strait' | 'reef' | 'wrecks' | 'rigs' | 'fjord';
type Profile = [out: number, up: number][];
/** Cross-sections of the shore: metres from the middle, metres up. */
const STRAIT: Profile = [[27, -4], [29, -0.6], [31, 1], [33, 4.5], [34, 8], [41, 9], [43, 14], [44, 17], [53, 18.5], [56, 25], [72, 28], [125, 22]], OPEN: Profile = [[58, -4], [64, -0.6], [70, 0.8], [78, 1.4], [86, 3], [94, 4], [100, 9], [106, 12], [118, 14], [128, 20], [142, 22], [175, 16]];
const PROFILES: Record<SeaPlace, Profile> = { strait: STRAIT, reef: OPEN, wrecks: OPEN, rigs: OPEN, fjord: [[14.5, -4], [16, -0.6], [16.6, 3], [17.4, 9], [18.4, 13], [22, 14.5], [23, 21], [24, 26], [28, 28], [30, 36], [38, 40], [110, 30]] };
/** At both ends every stretch is the same strait, so any two fit together. */
function point(place: SeaPlace, row: number, j: number, s: number): V3 {
  const z = row * STEP, k = THREE.MathUtils.smoothstep(Math.min(row, ROWS - row), 0, place === 'fjord' ? 3 : 5), [o0, u0] = STRAIT[j], [o1, u1] = PROFILES[place][j], wave = Math.sin(z * K * 3 + s * 1.3) * 0.6 + Math.sin(z * K * 5 + s * 2.1) * 0.4;
  return [roadAt(z) + s * (o0 + (o1 - o0) * k + wave * 1.6 + (chance(row, j, s) - 0.5) * 1.6), (u0 + (u1 - u0) * k) * (1 + (chance(row, j + 20, s) - 0.5) * 0.22), z];
}
/** The places between the first strait and the last one, in another order for every base. */
export function seaRoute(n: number, count: number): SeaPlace[] {
  const all: SeaPlace[] = ['reef', 'wrecks', 'fjord', 'rigs']; return Array.from({ length: count }, (_, i) => i === 0 || i >= count - 1 ? 'strait' : all[(i - 1 + n) % 4]);
}

/** One stretch of coast: the shore on both sides, buoys along the channel, and what stands in the water. */
export function seaStretch(f: Faction, place: SeaPlace) {
  const k = new Kit(), land = f.land, [r0, r1, r2] = land.rock, r = rng(900 + place.length * 31), H = Math.PI / 2, both = (fn: (s: number) => void) => { fn(1); fn(-1); }, FOAM = '#f2fbff';
  const sheet = (color: string, quads: V3[][], gloss = 0.05) => { const p: number[] = []; for (const [a, b, c, d] of quads) p.push(...a, ...b, ...c, ...c, ...b, ...d); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); k.geo(g, { color, gloss }, true); };
  const strip = (color: string, at: (i: number, s: number) => [V3, V3]) => { const q: V3[][] = []; for (const s of [1, -1]) for (let i = 0; i < ROWS; i++) { const [a, c] = at(i, s), [b, d] = at(i + 1, s); q.push(s > 0 ? [a, b, c, d] : [c, d, a, b]); } sheet(color, q); };
  [land.soft, land.dune[1], r0, r1, land.ground, r1, r2, land.ground, r0, land.dune[0], land.hill[1]].forEach((color, j) => strip(color, (i, s) => [point(place, i, j, s), point(place, i, j + 1, s)]));
  strip(FOAM, (i, s) => { const [x, , z] = point(place, i, 1, s), w = 1 + chance(i, 7, s) * 2.2; return [[x - s * w, 0.13, z], [x + s * 1.2, 0.13, z]]; });

  /** A rock with its foam. */
  const rock = (x: number, z: number, size: number, i: number, tall = 1) => { k.cyl(size * 1.5, 0.1, { color: FOAM, gloss: 0, at: [x, 0.14, z] }, 9); k.geo(new THREE.IcosahedronGeometry(size, 0), { color: land.rock[i % 3], at: [x, size * 0.25 * tall, z], rot: [i, i * 1.7, 0], scale: [1.2, tall, 1.1] }, true); };
  /** A pillar of stone with something growing on top. */
  const stack = (x: number, z: number, w: number, h: number, i: number) => {
    k.cyl(w * 1.45, 0.1, { color: FOAM, gloss: 0, at: [x, 0.15, z] }, 9); k.tube([[-3, w * 1.2, w * 1.1], [h * 0.3, w * 0.86, w * 0.8], [h * 0.34, w, w * 0.92], [h * 0.7, w * 0.8, w * 0.86], [h * 0.74, w * 0.98, w], [h, w * 0.8, w * 0.76]], { color: land.rock[i % 3], at: [x, 0, z], rot: [0, i, 0] }, 7, false); k.cyl(w * 0.86, 0.5, { color: land.ground, at: [x, h + 0.1, z] }, 7);
    for (let j = 0; j < 7; j++) { const b = j * 0.9 + i, l = 1.1 + r() * 1.2; k.cone(0.14, l, { color: land.plant[j % 2], at: [x + Math.cos(b) * w * 0.35, h + l * 0.45, z + Math.sin(b) * w * 0.35], rot: [Math.sin(b) * 0.6, 0, -Math.cos(b) * 0.6] }, 4); }
  };
  // the channel: red to one side, green to the other
  for (let i = 0; i < 8; i++) both(s => { const [x, , z] = spot(i * 20 + 10, s * 11.5), color = s > 0 ? '#e8402e' : '#2fae6a'; k.cyl(1.25, 0.08, { color: FOAM, gloss: 0, at: [x, 0.15, z] }, 9); k.cyl(0.85, 0.9, { color, gloss: 1, at: [x, 0.25, z] }, 10); k.cyl(0.55, 1.7, { color, at: [x, 1.4, z] }, 8, 0.2); k.box(0.34, 0.34, 0.34, { color: s > 0 ? '#ff7a4a' : '#8affb0', glow: 2, at: [x, 2.4, z] }, 0.08); });
  for (let i = 0; i < 14; i++) { const s = i % 2 ? 1 : -1, [x, , z] = spot(8 + i * 10.6, s * (place === 'fjord' ? 13.6 : 17 + r() * 9)); rock(x, z, 0.6 + r() * 1.3, i); }

  if (place === 'strait') { // a lighthouse, and a hamlet on stilts across from it
    const [x, , z] = spot(64, 37); k.tube([[0, 3, 3], [13, 1.9, 1.9]], { color: '#efe6d6', gloss: 0.4, at: [x, 8, z] }, 14); for (const y of [11, 16]) k.cyl(2.75 - (y - 8) * 0.085, 2.1, { color: f.paint, at: [x, y, z] }, 14); k.cyl(2.7, 0.4, { color: '#262c42', at: [x, 21.2, z] }, 14); k.cyl(1.4, 2.2, { color: '#ffe6a0', glow: 2.4, at: [x, 22.4, z] }, 12); k.cone(2.1, 1.8, { color: f.paint, at: [x, 24.4, z] }, 12);
    for (let i = 0; i < 4; i++) { const [hx, , hz] = spot(46 + i * 12, -24 - (i % 2) * 2); for (const a of [-1.6, 1.6]) for (const b of [-1.6, 1.6]) k.pipe([hx + a, -3, hz + b], [hx + a, 2.4, hz + b], 0.18, { color: '#5a4032' }); k.box(5, 0.3, 5, { color: '#8a6244', panel: 1, at: [hx, 2.5, hz] }, 0.06); k.box(3.4, 2.6, 3.2, { color: i % 2 ? f.wall : '#8e99b8', panel: 1, at: [hx, 3.9, hz] }, 0.12); k.box(4.2, 0.4, 4, { color: f.paint, panel: 1, at: [hx, 5.4, hz], rot: [0, 0, 0.12] }, 0.08); k.box(0.1, 0.9, 0.9, { color: '#ffd9a0', glow: 1.6, at: [hx + 1.72, 4, hz] }, 0.03); }
  }
  if (place === 'reef') { // stone pillars, and two gates the sea has cut
    for (let i = 0; i < 16; i++) { const s = i % 2 ? 1 : -1, [x, , z] = spot(12 + i * 9, s * (18 + r() * 26)); stack(x, z, 2 + r() * 3.4, 6 + r() * 15, i); }
    for (const z0 of [54, 112]) { const [mx] = spot(z0, 0); k.push([mx, 0, z0], [0, roadYaw(z0), 0]); for (let i = 0; i < 11; i++) { const a = Math.PI * i / 10; k.geo(new THREE.IcosahedronGeometry(3.4 + (i % 2) * 0.9, 0), { color: land.rock[i % 3], at: [Math.cos(a) * 16.5, Math.sin(a) * 15 - 0.5, (i % 3) - 1], rot: [i, i * 1.7, 0], scale: [1.3, 1, 1.15] }, true); } both(s => k.cyl(6, 0.1, { color: FOAM, gloss: 0, at: [s * 16.5, 0.15, 0] }, 9)); k.pop(); }
  }
  if (place === 'wrecks') { // ships that did not make it
    const hulk = (z: number, out: number, rot: V3, color: string, L: number) => { const [x] = spot(z, out); k.cyl(9, 0.1, { color: FOAM, gloss: 0, at: [x, 0.14, z], scale: [1, 1, L / 20] }, 12); k.push([x, 3, z], rot); k.box(11, 13, L, { color, panel: 1 }, 1.6, [1.12, 1.04]); k.box(11.3, 1.6, L * 0.98, { color: f.paint, at: [0, 2.4, 0] }, 0.3); k.box(11.8, 0.5, L * 1.02, { color: '#262c42', at: [0, 6.4, 0] }, 0.1); k.box(8, 7, 8, { color: '#cfd2d8', panel: 1, at: [0, 10, -L * 0.28] }, 0.4); for (let i = -1; i < 2; i++) k.box(1.6, 1, 0.3, { color: '#262c42', at: [i * 2.3, 11.6, -L * 0.28 + 4] }, 0.1); k.cyl(1.7, 5, { color: '#7a4630', at: [0, 15.6, -L * 0.3] }, 12); k.pipe([0, 6, L * 0.2], [0, 19, L * 0.24], 0.4, { color: '#4b5270' }, 0.2); k.pipe([0, 12, L * 0.21], [0, 9, L * 0.46], 0.22, { color: '#4b5270' }); for (let i = 0; i < 5; i++) k.geo(new THREE.CircleGeometry(0.6 + (i % 2) * 0.5, 7), { color: '#1a1420', at: [5.9 + (i % 2) * 0.05, -1 + i, i * 5 - 9], rot: [0, H, 0] }, true); k.pop(); };
    hulk(48, 23, [0.1, 0.35, -0.3], '#8a4a32', 40); hulk(76, -26, [-0.16, -0.5, 0.42], '#5c6680', 34); hulk(118, 25, [0.3, 2.6, 0.2], '#7a4630', 32);
    const [bx] = spot(100, 0); k.push([bx, 0, 100], [0, roadYaw(100), 0]); for (let i = 0; i < 6; i++) both(s => { let p: V3 = [s * 13, -2, i * 5 - 13]; for (let j = 1; j <= 5; j++) { const a = j / 5 * 1.3, q: V3 = [s * (13.4 + Math.sin(a * 1.6) * 1.4 - (1 - Math.cos(a)) * 9), Math.sin(a) * (12 - i * 0.6), i * 5 - 13]; k.pipe(p, q, 0.42, { color: '#7a4630' }, 0.42, 6); p = q; } }); k.pop(); // the bare ribs of a freighter
    for (let i = 0; i < 12; i++) { const s = i % 2 ? 1 : -1, [x, , z] = spot(14 + i * 12, s * (14 + r() * 5)); k.box(2.4, 2.4, 5.4, { color: [f.paint, '#4a6a8e', '#8a4a32'][i % 3], panel: 1, at: [x, 0.3, z], rot: [r() * 0.5 - 0.25, r() * 3, r() * 0.6 - 0.3] }, 0.12); }
  }
  if (place === 'rigs') { // drilling towers that pump into each other over the channel
    for (const [z0, s] of [[44, 1], [80, -1], [118, 1]]) { const [x, , z] = spot(z0, s * 30); for (const a of [-1, 1]) for (const b of [-1, 1]) { k.cyl(1.5, 18, { color: f.paint, panel: 0.8, at: [x + a * 8.5, 5, z + b * 8.5] }, 12); k.cyl(2.6, 0.1, { color: FOAM, gloss: 0, at: [x + a * 8.5, 0.15, z + b * 8.5] }, 9); k.cyl(1.7, 1, { color: '#262c42', at: [x + a * 8.5, 5, z + b * 8.5] }, 12); k.pipe([x + a * 8.5, 3, z + b * 8.5], [x - a * 8.5, 12, z + b * 8.5], 0.3, { color: '#66708e' }); }
      k.box(23, 3, 23, { color: '#66708e', panel: 1, at: [x, 14.6, z] }, 0.5); k.box(23.4, 0.6, 23.4, { color: '#ffb000', at: [x, 13.2, z] }, 0.1); k.box(9, 6, 8, { color: f.wall, panel: 1, at: [x + s * 5, 19, z + 5] }, 0.4); for (let j = 0; j < 4; j++) k.box(0.2, 1, 1.2, { color: '#ffd9a0', glow: 1.7, at: [x + s * 0.4, 19.6, z + 2.4 + j * 1.8] }, 0.05);
      for (const a of [-1, 1]) for (const b of [-1, 1]) { k.pipe([x + a * 3.4, 16, z - 5 + b * 3.4], [x + a * 0.8, 36, z - 5 + b * 0.8], 0.32, { color: '#c8402e' }, 0.2, 6); for (let j = 0; j < 4; j++) { const w = 3.4 - j * 0.65, y = 16 + j * 5; k.pipe([x + a * w, y, z - 5 + b * w], [x - a * (w - 0.65), y + 5, z - 5 + b * (w - 0.65)], 0.13, { color: '#e8e2d2' }, 0.13, 5); } } k.pipe([x + s * 10, 16, z - 9], [x + s * 15, 28, z - 9], 0.5, { color: '#4b5270' }); k.cone(1.5, 5, { color: '#ffa030', glow: 2.6, at: [x + s * 15.6, 30.6, z - 9], rot: [0, 0, -s * 0.3] }, 7);
      const ox = -s * 13, [cx] = spot(z0, ox); k.cyl(1.1, 18, { color: '#4b5270', at: [cx, 5, z] }, 10); k.cyl(2, 0.1, { color: FOAM, gloss: 0, at: [cx, 0.15, z] }, 9); for (const [y, w, c] of [[14.4, 0.8, '#8792b0'], [15.6, 0.5, f.paint]] as const) k.pipe([x, y, z], [cx - s * 1.2, y, z], w, { color: c, gloss: 0.8 }, w, 10); k.box(26, 0.3, 2.8, { color: '#262c42', at: [(x + cx) / 2, 13, z] }, 0.06); }
  }
  if (place === 'fjord') { // sheer walls, water coming down, a footbridge high up
    for (let i = 0; i < 6; i++) { const s = i % 2 ? 1 : -1, row = 6 + i * 4, z = row * STEP, x = (j: number) => point(place, row, j, s)[0]; const fall: V3[] = [[x(7) + s, 27, z], [x(6) - s * 0.9, 21, z], [x(5) - s * 1.4, 14.5, z], [x(3) - s * 1.4, 8, z], [x(1) - s * 1.9, 0, z]]; for (let j = 1; j < fall.length; j++) { k.loft([[-1, 1], [-1.25, 1.25]].map(([a, b], e) => { const [px, py, pz] = fall[j - 1 + e], w = 1.5 + (j + e) * 0.35; return [[px, py, pz + a * w], [px + s * 1.6, py, pz + a * w], [px + s * 1.6, py, pz + b * w], [px, py, pz + b * w]] as V3[]; }).map(q => s > 0 ? q : [...q].reverse()), { color: '#c4ecfa', glow: 0.75, gloss: 0.2 }); } for (let j = 0; j < 5; j++) k.ball(1.1 + r() * 0.8, { color: FOAM, glow: 0.2, at: [x(1) - s * (1.4 + r() * 1.4), 0.1, z + (j - 2) * 1.3], scale: [1, 0.7, 1] }, 8, 6); }
    for (const z0 of [50, 118]) { const [mx] = spot(z0, 0); k.push([mx, 0, z0], [0, roadYaw(z0), 0]); for (let i = -11; i <= 11; i++) { const y = 15 - 2.4 * (1 - (i / 11) ** 2); k.box(1.7, 0.2, 2.4, { color: i % 2 ? '#8a6244' : '#6e4c34', at: [i * 1.8, y, 0] }, 0.05); if (i < 11) both(s => { const y1 = 15 - 2.4 * (1 - ((i + 1) / 11) ** 2); k.pipe([i * 1.8, y + 1.3, s * 1.2], [(i + 1) * 1.8, y1 + 1.3, s * 1.2], 0.07, { color: '#2a2430' }, 0.07, 4); if (i % 2) k.pipe([i * 1.8, y, s * 1.2], [i * 1.8, y + 1.3, s * 1.2], 0.05, { color: '#2a2430' }, 0.05, 4); }); if (i % 5 === 0) k.box(0.4, 0.5, 0.4, { color: '#ffc46a', glow: 2.2, at: [i * 1.8, y - 0.5, 0] }, 0.08); } k.pop(); }
    for (let i = 0; i < 26; i++) { const s = i % 2 ? 1 : -1, row = 3 + i, [x, y, z] = point(place, Math.min(row, ROWS - 3), 5, s); for (let j = 0; j < 5; j++) { const b = j * 1.25, l = 1.4 + r() * 1.6; k.cone(0.17, l, { color: land.plant[j % 2], at: [x - s * 1.2 + Math.cos(b) * 0.5, y + l * 0.35, z + Math.sin(b) * 0.5], rot: [Math.sin(b) * 0.6, 0, -Math.cos(b) * 0.6] }, 4); } }
  }
  return k.build();
}

/* ---------- the water ---------- */
/** How high the water stands. The shader below knows the same swell, so what floats sits on what is drawn. */
export const swell = (x: number, z: number, t: number) => Math.sin(z * 0.22 + t * 1.5) * 0.16 + Math.sin(x * 0.31 - z * 0.13 + t * 1.9) * 0.1 + Math.sin(x * 0.17 + z * 0.41 - t * 2.3) * 0.07;
/** Foam cells, once: how far each point is from the nearest seam, and a soft cloud. Repeats without a seam of its own. */
function cells() {
  const N = 256, M = 7, r = rng(41), seeds = Array.from({ length: M * M }, (_, i) => [(i % M + 0.15 + r() * 0.7) / M, (Math.floor(i / M) + 0.15 + r() * 0.7) / M]), d = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, cx = Math.floor(u * M), cy = Math.floor(v * M); let a = 9, b = 9; for (let j = -2; j < 3; j++) for (let i = -2; i < 3; i++) { const s = seeds[((cy + j + M) % M) * M + (cx + i + M) % M], dx = Math.abs(s[0] - u), dy = Math.abs(s[1] - v), l = Math.hypot(Math.min(dx, 1 - dx), Math.min(dy, 1 - dy)); if (l < a) { b = a; a = l; } else if (l < b) b = l; }
    const o = (y * N + x) * 4; d[o] = Math.min(255, (b - a) * M * 300); d[o + 1] = Math.min(255, a * M * 230); d[o + 2] = 0; d[o + 3] = 255;
  }
  const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}
/** What the water of each clan looks like, deep and shallow. */
const WATER: Record<Faction['id'], [string, string]> = { home: ['#0e5f8e', '#27a9c0'], miners: ['#0b6c94', '#22b4bd'], mecha: ['#14507e', '#4aa3c4'], plasma: ['#1c3f7c', '#2fb59c'], house: ['#2a2c6c', '#b0508a'], rival: ['#123f63', '#2f86a0'] };
const CELL = 4, NX = 90, NZ = 100, WAKES = 6;
/** A boat's trail: metres beside the middle of the channel, metres down it, half the width of the hull, how strong. */
export interface Wake { x: number; z: number; w: number; k: number }

/** The sea around whoever crosses it: a sheet that travels along, with a swell, a net of foam, and the trail of every boat. */
export class Water {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  constructor(f: Faction) {
    const [deep, shallow] = WATER[f.id], g = new THREE.PlaneGeometry(NX * CELL, NZ * CELL, NX, NZ).rotateX(-Math.PI / 2);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uTex: { value: cells() }, uDeep: { value: new THREE.Color(deep) }, uShallow: { value: new THREE.Color(shallow) }, uSky: { value: new THREE.Color() }, uDay: { value: 1 }, uWake: { value: Array.from({ length: WAKES }, () => new THREE.Vector4()) } },
      vertexShader: `uniform float uTime; varying vec3 vP; varying float vH, vDist; varying vec3 vUp;
        void main() { vec3 p = (modelMatrix * vec4(position, 1.0)).xyz; vH = sin(p.z * 0.22 + uTime * 1.5) * 0.16 + sin(p.x * 0.31 - p.z * 0.13 + uTime * 1.9) * 0.1 + sin(p.x * 0.17 + p.z * 0.41 - uTime * 2.3) * 0.07; p.y += vH; vP = p; vec4 mv = viewMatrix * vec4(p, 1.0); vDist = -mv.z; vUp = mat3(viewMatrix) * vec3(0.0, 1.0, 0.0); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: INFO_OUT + `uniform float uTime, uDay; uniform sampler2D uTex; uniform vec3 uDeep, uShallow, uSky; uniform vec4 uWake[${WAKES}]; varying vec3 vP, vUp; varying float vH, vDist;
        void main() {
          vec2 p = vP.xz, drift = vec2(sin(p.y * 0.11 + uTime * 0.6), sin(p.x * 0.13 + uTime * 0.5)) * 0.03; vec2 big = texture2D(uTex, p * 0.021 + drift + uTime * 0.006).rg, small = texture2D(uTex, p * 0.067 - drift - uTime * 0.012).rg;
          float near = 1.0 - smoothstep(25.0, 120.0, vDist), high = vH * 3.0;
          vec3 c = mix(uDeep, uShallow, clamp(0.38 + high * 0.55 + (big.g - 0.45) * 0.45, 0.0, 1.0));
          c = mix(c, uShallow * 1.25, (1.0 - smoothstep(0.05, 0.2, big.r)) * 0.42); // light caught in the seams
          float foam = (1.0 - smoothstep(0.04, 0.12, small.r)) * smoothstep(0.42, 0.85, high + big.g * 0.4) * near;
          float mid = p.x - (sin(p.y * ${K.toFixed(6)}) * 7.0 + sin(p.y * ${(K * 2).toFixed(6)} + 1.0) * 2.4), trail = 0.0;
          for (int i = 0; i < ${WAKES}; i++) { vec4 w = uWake[i]; float b = w.y - p.y, l = abs(mid - w.x); if (w.w <= 0.0 || b < -1.5 || b > 55.0) continue; float fade = w.w * (1.0 - b / 55.0), arm = abs(l - w.z * 0.7 - max(b, 0.0) * 0.17); trail = max(trail, fade * max(1.15 - arm / (0.35 + b * 0.035), (1.0 - smoothstep(w.z * 0.5, w.z * 1.05 + b * 0.02, l)) * (1.0 - b / 70.0))); }
          foam = max(foam, smoothstep(0.42, 0.5, trail * (0.62 + small.g * 0.75) + (0.12 - small.r) * step(0.12, trail)));
          vec3 v = normalize(cameraPosition - vP); c = mix(c, uSky, 0.62 * pow(1.0 - max(v.y, 0.0), 5.0)); c = mix(c, vec3(0.93, 0.98, 1.0), foam * 0.92);
          gl_FragColor = vec4(c * uDay, 0.0); gInfo = vec4(normalize(vUp), vDist);
        }`,
    })); this.mesh.frustumCulled = false;
  }
  update(x: number, z: number, t: number, wakes: Wake[]) {
    this.mesh.position.set(Math.round(x / CELL) * CELL, 0, Math.round((z + 120) / CELL) * CELL); const u = this.mesh.material.uniforms; u.uTime.value = t; (u.uWake.value as THREE.Vector4[]).forEach((v, i) => { const w = wakes[i]; if (w) v.set(w.x, w.z, w.w, w.k); else v.w = 0; });
  }
  light(sky: THREE.Color, day: number) { const u = this.mesh.material.uniforms; u.uSky.value.copy(sky); u.uDay.value = day; }
}
