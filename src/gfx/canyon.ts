import * as THREE from 'three';
import { rng } from '../rules/rng';
import { label } from './decals';
import type { Faction } from './factions';
import { inkMaterial } from './ink';
import { Kit } from './kit';
import { rampart, tower } from './outdoors';
import { chance, K, PERIOD, roadAt, roadYaw, ROWS, spot, STEP } from './road';
import { seaRoute, seaStretch, type SeaPlace } from './sea';

/** The kinds of places a road can lead through. */
export type Place = 'canyon' | 'arch' | 'gorge' | 'works' | 'cave' | 'plain';
type Profile = [out: number, up: number][];
/** Cross-sections: metres from the road, metres up. They all have as many points, so one can turn into the next. */
const CANYON: Profile = [[0, 0], [12, 0.1], [15.5, 1.8], [16.3, 4], [16.9, 5.6], [18, 8.2], [24, 9], [25, 12], [25.6, 14], [27, 17.4], [35, 18.4], [36.4, 22], [37.4, 24.4], [39, 28.4], [62, 31], [120, 24]];
const PROFILES: Record<Place, Profile> = {
  canyon: CANYON, arch: CANYON,
  gorge: [[0, -33], [12, -33], [20, -32], [26, -30], [28, -22], [31, -20], [33, -10], [37, -8], [39, -2], [44, 0], [47, 6], [50, 9], [54, 16], [60, 18], [75, 24], [120, 24]],
  works: [[0, 0], [12, 0.1], [18, 0.2], [26, 0.3], [34, 0.4], [44, 0.6], [52, 0.8], [58, 2], [61, 8], [66, 9.5], [69, 17], [76, 18], [79, 25], [86, 26], [96, 30], [140, 26]],
  cave: [[0, 0], [12, 0.1], [15.5, 1.8], [16.3, 4], [16.9, 5.6], [18, 8.2], [24, 9], [25.5, 12], [27, 16], [27.6, 20], [27, 25], [24, 30], [18, 34], [11, 36.4], [5, 37.6], [0, 38]],
  plain: [[0, 0], [12, 0.1], [18, 0.5], [25, 1.1], [32, 0.6], [40, 1.8], [50, 1.2], [60, 2.8], [72, 2], [84, 4.4], [96, 3.4], [108, 6], [120, 5], [132, 8], [146, 6], [170, 2]],
};
/** Rows it takes a place to become what it is: a gorge and a cave start at a cliff, open land spreads out slowly. */
const ENTER: Record<Place, number> = { canyon: 1, arch: 1, gorge: 1, cave: 1, works: 4, plain: 5 };
/** How much a row belongs to its place; at both ends every stretch is a canyon, so any two fit together. */
const own = (row: number, place: Place) => THREE.MathUtils.smoothstep(Math.min(row, ROWS - row), 1, 1 + ENTER[place]);
/** A point of the land: `row` along it, column `j` of the cross-section, side `s`. */
function point(place: Place, row: number, j: number, s: number): [number, number, number] {
  const z = row * STEP, k = own(row, place), [o0, u0] = CANYON[j], [o1, u1] = PROFILES[place][j], out = o0 + (o1 - o0) * k, up = u0 + (u1 - u0) * k, far = j < 2 || (place === 'cave' && j === 15 && k > 0) ? 0 : 1, wave = Math.sin(z * K * 3 + s * 1.3) * 0.6 + Math.sin(z * K * 5 + s * 2.1) * 0.4;
  return [roadAt(z) + s * (out + far * (wave * 2.4 + (chance(row, j, s) - 0.5) * 1.6)), up * (1 + far * (chance(row, j + 20, s) - 0.5) * 0.22), z];
}
/** What runs at the bottom of the gorge. */
const RIVER: Record<Faction['id'], [string, number]> = { home: ['#3a9ab0', 0.15], miners: ['#35a5b8', 0.15], mecha: ['#8fe0ff', 0.35], plasma: ['#46f0a8', 0.9], house: ['#ffc23c', 0.8], rival: ['#ff5a1e', 1.5] };
/** Things on the cliffs stand this far from the road. */
export const LEDGE = 21;

function stretch(f: Faction, place: Place) {
  const land = f.land, variant = +(place === 'canyon'), rocky = place === 'canyon' || place === 'arch', flat = place === 'plain' || place === 'works', H = Math.PI / 2, both = (fn: (s: number) => void) => { fn(1); fn(-1); }, k = new Kit(), r = rng(700 + place.length * 31 + variant), [r0, r1, r2] = land.rock, bands = [land.ground, land.dune[0], r1, land.soft, r0, land.dune[1], r0, land.soft, r2, land.ground, r1, land.soft, r0, land.dune[0], land.hill[1]];
  const sheet = (color: string, quads: [number, number, number][][], gloss = 0.05) => { const p: number[] = []; for (const [a, b, c, d] of quads) p.push(...a, ...b, ...c, ...c, ...b, ...d); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); k.geo(g, { color, gloss }, true); };
  if (flat) bands.splice(2, 6, land.ground, land.dune[1], land.ground, land.dune[0], land.ground, land.dune[1]);
  if (place === 'cave') bands.splice(9, 6, r1, r0, land.soft, r1, r0, land.soft);
  bands.forEach((color, j) => { const q: [number, number, number][][] = []; for (const s of [1, -1]) for (let i = 0; i < ROWS; i++) { const a = point(place, i, j, s), b = point(place, i + 1, j, s), c = point(place, i, j + 1, s), d = point(place, i + 1, j + 1, s); q.push(s > 0 ? [a, b, c, d] : [c, d, a, b]); } sheet(color, q); });
  // the road: a dark strip with worn edges and a broken line
  const strip = (from: number, to: number, y: number, color: string, on = (_: number) => true) => { const q: [number, number, number][][] = []; for (let i = 0; i < ROWS * 2; i++) if (on(i)) { const z = i * STEP / 2, y1 = z + STEP / 2, a = roadAt(z), b = roadAt(y1); q.push([[a + from, y, z], [b + from, y, y1], [a + to, y, z], [b + to, y, y1]]); } sheet(color, q, 0.2); };
  strip(-5, 5, 0.05, land.dune[1]); strip(-4, 4, 0.09, '#4a4650'); strip(-0.13, 0.13, 0.12, '#ffd23c', i => i % 4 < 2); strip(-3.8, -3.6, 0.12, '#e8e2d2'); strip(3.6, 3.8, 0.12, '#e8e2d2');
    if (place !== 'gorge') for (let i = 0; i < 46; i++) { const z = r() * PERIOD, s = r() < 0.5 ? 1 : -1, out = s * (6.5 + r() * 8), size = 0.25 + r() * r() * 1.6; if (i % 3) k.geo(new THREE.IcosahedronGeometry(size, 0), { color: land.rock[i % 3], at: spot(z, out, size * 0.2), rot: [r() * 3, r() * 3, 0], scale: [1.3, 0.8, 1] }, true); else for (let j = 0; j < 6; j++) { const b = j * 1.05, l = 0.6 + r() * 0.7, [x, , pz] = spot(z, out); k.cone(0.08, l, { color: land.plant[j % 2], at: [x + Math.cos(b) * 0.3, l * 0.42, pz + Math.sin(b) * 0.3], rot: [Math.sin(b) * 0.6, 0, -Math.cos(b) * 0.6] }, 4); } }
  // boulders and brush on the ledges
  if (rocky) for (let i = 0; i < 40; i++) { const z = r() * PERIOD, s = r() < 0.5 ? 1 : -1, high = i % 3 === 0, out = s * (high ? 29 + r() * 5 : 20 + r() * 3.5), y = high ? 17.8 : 8.6, size = 0.5 + r() * 1.5; if (i % 4) k.geo(new THREE.IcosahedronGeometry(size, 0), { color: land.rock[i % 3], at: spot(z, out, y + size * 0.2), rot: [r() * 3, r() * 3, 0], scale: [1.3, 0.9, 1] }, true); else for (let j = 0; j < 7; j++) { const b = j * 0.9, l = 1 + r() * 1.3, [x, , pz] = spot(z, out); k.cone(0.13, l, { color: land.plant[j % 2], at: [x + Math.cos(b) * 0.5, y + l * 0.4, pz + Math.sin(b) * 0.5], rot: [Math.sin(b) * 0.6, 0, -Math.cos(b) * 0.6] }, 4); } }
  // posts with lamps along the road, a pipeline on one side, poles with cables on the other
  for (let i = 0; i < 16; i++) { const z = i * 10 + 5; for (const s of [1, -1]) { k.push(spot(z, s * 5.6), [0, roadYaw(z), 0]); k.box(0.22, 0.9, 0.22, { color: '#262c42', at: [0, 0.45, 0] }, 0.05); k.box(0.26, 0.2, 0.26, { color: i % 2 ? '#ff9a2e' : '#e8e2d2', glow: i % 2 ? 1.5 : 0, at: [0, 0.86, 0] }, 0.05); k.pop(); } }
  const side = variant ? 1 : -1; if (rocky || place === 'cave') for (let i = 0; i < 20; i++) { const z = i * 8, a = spot(z, side * 11, 1.3), b = spot(z + 8, side * 11, 1.3); k.pipe(a, b, 0.42, { color: '#8792b0', panel: 0.6, gloss: 0.8 }, 0.42, 9); k.pipe([a[0], 0, a[2]], a, 0.16, { color: '#262c42' }); k.cyl(0.52, 0.3, { color: i % 3 ? '#262c42' : '#ffb000', at: a, rot: [Math.PI / 2, 0, 0] }, 9); }
  if (place !== 'cave') for (let i = 0; i < 4; i++) { const z = i * 40 + 12, [x, , pz] = spot(z, -side * 10.4), n = spot(z + 40, -side * 10.4); k.pipe([x, 0, pz], [x, 7.4, pz], 0.2, { color: '#4b5270' }, 0.13); k.box(2.6, 0.2, 0.2, { color: '#262c42', at: [x, 6.9, pz] }, 0.04); for (const o of [-1.1, 1.1]) { let p: [number, number, number] = [x + o, 7, pz]; for (let j = 1; j <= 5; j++) { const t = j / 5, q: [number, number, number] = [x + (n[0] - x) * t + o, 7 - Math.sin(t * Math.PI) * 1.3, pz + 40 * t]; k.pipe(p, q, 0.035, { color: '#1a1e2e' }, 0.035, 4); p = q; } } }
  // something big across the road: a gantry in one stretch, a stone arch in the other
  const z0 = 104, [mx] = spot(z0, 0); if (rocky) { k.push([mx, 0, z0], [0, roadYaw(z0), 0]);
  if (variant) { for (const s of [1, -1]) { k.box(1.3, 9.2, 1.6, { color: '#66708e', panel: 1, at: [s * 9, 4.6, 0] }, 0.25, 0.85); k.box(2.2, 1.2, 2.4, { color: '#262c42', panel: 0.6, at: [s * 9, 0.6, 0] }, 0.3); } k.box(20, 1.5, 1.5, { color: '#8a4a32', panel: 1, at: [0, 9.3, 0] }, 0.25); k.box(20.3, 0.24, 1.7, { color: '#ffb000', at: [0, 8.5, 0] }, 0.05); for (let i = -4; i < 5; i++) k.box(0.7, 0.2, 0.12, { color: '#ff9a2e', glow: 1.6, at: [i * 2, 9.5, -0.8] }, 0.04); }
  else for (let i = 0; i < 9; i++) { const a = Math.PI * i / 8, x = Math.cos(a) * 14.5, y = Math.sin(a) * 12.5 - 0.5, w = 3 + (i % 2) * 0.8; k.geo(new THREE.IcosahedronGeometry(w, 0), { color: land.rock[i % 3], at: [x, y, (i % 3) - 1], rot: [i, i * 1.7, 0], scale: [1.35, 1, 1.15] }, true); }
  k.pop(); }
  if (variant) { k.push(spot(38, 8.4), [0, 0.7, 0.32]); k.box(2, 1, 4, { color: '#7a4630', panel: 1, at: [0, 0.7, 0] }, 0.3, 0.9); k.box(1.7, 0.8, 1.8, { color: '#5a3426', at: [0, 1.5, -0.3] }, 0.25, 0.8); for (const x of [-1, 1]) k.cyl(0.55, 0.35, { color: '#1a1a22', at: [x, 0.5, 1.3], rot: [0, 0, Math.PI / 2] }, 10); k.pop(); }
  const boulder = (at: [number, number, number], size: number, i: number, scale: [number, number, number] = [1.3, 1, 1.1]) => k.geo(new THREE.IcosahedronGeometry(size, 0), { color: land.rock[i % 3], at, rot: [i, i * 1.7, 0], scale }, true);
  if (place === 'gorge') { // a steel bridge, and far below what the gorge was cut by
    const [river, glow] = RIVER[f.id]; k.box(120, 0.4, PERIOD - 22, { color: river, glow, gloss: 1, at: [0, -31.6, 80] }, 0.05); for (let i = 0; i < 26; i++) k.box(4 + r() * 9, 0.1, 0.4, { color: '#ffffff', glow: glow * 0.6 + 0.2, at: [(r() - 0.5) * 60, -31.3, 14 + r() * 132], rot: [0, r() * 0.5, 0] }, 0.03);
    for (let i = 0; i < 15; i++) { const z = 7.5 + i * 10, a = spot(z, 0), yaw = roadYaw(z + 5); k.push([(a[0] + roadAt(z + 10)) / 2, 0, z + 5], [0, yaw, 0]); k.box(19.4, 0.9, 10.8, { color: '#4b5270', panel: 1, at: [0, -0.47, 0] }, 0.1); k.box(2.4, 1.6, 10.6, { color: '#262c42', at: [0, -1.5, 0] }, 0.2);
      both(s => { k.box(0.5, 0.5, 10.6, { color: f.paint, at: [s * 9.5, 0.3, 0] }, 0.08); k.box(0.32, 0.32, 10.6, { color: '#66708e', at: [s * 9.5, 3, 0] }, 0.06); k.pipe([s * 9.5, 0.3, -5], [s * 9.5, 3, 0], 0.13, { color: '#66708e' }, 0.13, 5); k.pipe([s * 9.5, 3, 0], [s * 9.5, 0.3, 5], 0.13, { color: '#66708e' }, 0.13, 5); k.box(0.4, 3.1, 0.4, { color: '#262c42', at: [s * 9.5, 1.6, -5] }, 0.06); if (i % 2) k.box(0.3, 0.3, 0.3, { color: '#ff9a2e', glow: 1.8, at: [s * 9.5, 3.3, 0] }, 0.08); });
      if (i % 4 === 2) both(s => { k.pipe([s * 7, -1, 0], [s * 10, -34, 0], 1, { color: '#66708e', panel: 0.6 }, 1.5, 8); k.pipe([s * 7.6, -9, 0], [-s * 9.2, -25, 0], 0.4, { color: '#4b5270' }, 0.4, 6); }); k.pop(); }
    for (let i = 0; i < 14; i++) { const s = i % 2 ? 1 : -1, z = 14 + i * 10; boulder(spot(z, s * (15 + r() * 14), -31), 2 + r() * 3, i, [1.2, 1.6, 1.2]); }
  }
  if (place === 'cave') { // two mouths of rock, lamps on the walls, and what the miners left in there
    for (const z of [9, PERIOD - 9]) for (let i = 0; i < 15; i++) { const a = Math.PI * i / 14; boulder([roadAt(z) + Math.cos(a) * 33, Math.sin(a) * 41, z + (i % 3) - 1], 6.5 + (i % 3) * 1.6, i); if (i % 2) boulder([roadAt(z) + Math.cos(a) * 46, Math.sin(a) * 50, z], 9, i + 1); }
    for (let i = 0; i < 7; i++) { const z = 20 + i * 20, [x] = spot(z, 0); both(s => { k.push([x + s * 15, 0, z], [0, s > 0 ? 0 : Math.PI, 0]); k.box(0.8, 11, 0.8, { color: '#7a4630', at: [0, 5.5, 0] }, 0.1); k.box(0.7, 1.1, 1.1, { color: '#262c42', at: [-0.6, 6.4, 0] }, 0.15); k.box(0.3, 0.8, 0.8, { color: '#ffc46a', glow: 2.4, at: [-1, 6.4, 0] }, 0.1); k.pop(); }); k.box(31, 0.9, 0.9, { color: '#7a4630', at: [x, 11, z] }, 0.12); }
    for (let i = 0; i < 26; i++) { const s = i % 2 ? 1 : -1, z = 14 + i * 5.2, up = i % 3 === 0; const [x, y, pz] = up ? spot(z, s * (6 + r() * 14), 35) : spot(z, s * (18.5 + r() * 4), 8.4); if (up) k.cone(1 + r(), 5 + r() * 6, { color: land.rock[i % 3], at: [x, y - 2, pz], rot: [Math.PI, 0, 0] }, 6); else for (let j = 0; j < 4; j++) k.cone(0.4, 1.8 + r() * 2.4, { color: f.accent, glow: 1.2, gloss: 1, at: [x + (r() - 0.5) * 1.6, y + 0.8, pz + (r() - 0.5) * 1.6], rot: [(r() - 0.5) * 0.9, 0, (r() - 0.5) * 0.9] }, 5); }
  }
  if (place === 'works') { // a refinery on both sides, with its pipes over the road
    for (let i = 0; i < 5; i++) { const s = i % 2 ? 1 : -1, z = 30 + i * 25, [x, , pz] = spot(z, s * 34), [cx, , cz] = spot(z + 8, -s * 31); k.cyl(7.5, 11, { color: i % 3 ? '#8e99b8' : f.paint, panel: 1, gloss: 0.8, at: [x, 5.5, pz] }, 18); k.tube([[0, 7.7, 7.7], [1.4, 5.6, 5.6], [2.2, 1, 1]], { color: '#66708e', at: [x, 11, pz] }, 18); for (const y of [2.4, 8.8]) k.cyl(7.7, 0.5, { color: f.trim, at: [x, y, pz] }, 18); for (let j = 0; j < 3; j++) { const px = cx - s * j * 5.5, h = 24 + (i * 7 + j * 5) % 9; k.pipe([px, 0, cz], [px, h, cz], 1.7, { color: j % 2 ? '#7a4630' : f.wall, panel: 1 }, 1.1, 12); k.cyl(1.5, 0.9, { color: f.paint, at: [px, h - 3, cz] }, 12); k.cyl(1, 0.3, { color: '#ff8a2a', glow: 2.6, at: [px, h + 0.05, cz] }, 10); } k.box(20, 5, 9, { color: f.wall, panel: 1, at: [cx - s * 5, 2.5, cz + 7] }, 0.4); for (let j = 0; j < 5; j++) k.box(2, 0.9, 0.2, { color: '#ffd9a0', glow: 1.5, at: [cx - s * 5 - 8 + j * 4, 3.4, cz + 2.4] }, 0.05); }
    for (const z of [38, 78, 122]) { const [x] = spot(z, 0); k.push([x, 0, z], [0, roadYaw(z), 0]); both(s => { k.box(1.1, 8.6, 1.4, { color: '#66708e', panel: 1, at: [s * 12, 4.3, 0] }, 0.2); k.pipe([s * 12, 8.6, 0], [s * 27, 8.6, 0], 0.7, { color: '#8792b0', gloss: 0.8 }, 0.7, 10); }); k.pipe([-12, 8.6, 0], [12, 8.6, 0], 0.7, { color: '#8792b0', gloss: 0.8 }, 0.7, 10); k.pipe([-27, 9.4, 1.3], [27, 9.4, 1.3], 0.42, { color: f.paint, gloss: 0.8 }, 0.42, 8); k.box(25, 0.3, 2.6, { color: '#262c42', at: [0, 7.7, 0.4] }, 0.06); k.box(5, 1.5, 0.24, { color: '#ffb000', at: [0, 7.2, -1] }, 0.1); for (let j = -2; j < 3; j++) k.box(0.5, 1.5, 0.28, { color: '#262c42', at: [j, 7.2, -1], rot: [0, 0, 0.6] }, 0.03); k.pop(); }
    for (let i = 0; i < 18; i++) { const s = i % 2 ? 1 : -1, z = 20 + i * 7, [x, , pz] = spot(z, s * (13.5 + r() * 3)); if (i % 3) k.cyl(0.55, 1.5, { color: i % 4 ? '#c8342a' : f.paint, gloss: 1, at: [x, 0.75, pz] }, 12); else k.box(2.6, 2.4, 5, { color: [f.paint, '#4a6a8e', '#7a4630'][i % 3], panel: 1, at: [x, 1.2, pz], rot: [0, r() * 0.5, 0] }, 0.12); }
  }
  if (place === 'plain') { // open land: bones of something huge, a ship that never landed, table mountains
    const [bx, , bz] = spot(52, 0); k.push([bx, 0, bz], [0, roadYaw(52), 0]); for (let i = 0; i < 6; i++) both(s => { let p: [number, number, number] = [s * 14, -0.6, i * 6.4 - 16]; for (let j = 1; j <= 6; j++) { const a = j / 6 * 1.45, q: [number, number, number] = [s * (14 + Math.sin(a * 2) * 1.6 - (1 - Math.cos(a)) * 13.5), Math.sin(a) * (11.4 - Math.abs(i - 2.5) * 0.5), i * 6.4 - 16 + j * 0.3]; k.pipe(p, q, 0.95 - j * 0.1, { color: '#efe6cf' }, 0.85 - j * 0.1, 7); p = q; } }); k.pop();
    const [sx, , sz] = spot(66, -23); k.ball(4.4, { color: '#efe6cf', at: [sx, 2.4, sz], scale: [0.95, 0.85, 1.3] }, 12, 9); both(s => { k.ball(1.1, { color: '#2a2430', at: [sx + s * 1.9, 3.2, sz - 4.4] }, 9, 7); k.cone(0.9, 5, { color: '#e2d6b8', at: [sx + s * 4, 5.4, sz + 0.6], rot: [0, 0, -s * 0.9] }, 7); }); for (let i = -3; i < 4; i++) k.cone(0.4, 1.6, { color: '#fff8e6', at: [sx + i * 0.8, 0.5, sz - 4.7], rot: [Math.PI, 0, 0] }, 5);
    const [wx, , wz] = spot(116, 27); k.push([wx, 2.2, wz], [0.16, 0.7, 0.3]); k.box(8, 6, 26, { color: '#66708e', panel: 1 }, 1.4, 0.8); k.box(8.3, 0.8, 24, { color: f.paint, at: [0, 0.6, 0] }, 0.2); both(s => { k.box(13, 0.8, 7, { color: '#4b5270', panel: 1, at: [s * 9, 0.4, -5], rot: [0, 0, s * 0.12] }, 0.3, 0.7); k.cyl(2, 5, { color: '#262c42', at: [s * 3, 0.6, -14], rot: [H, 0, 0] }, 12); }); for (let i = 0; i < 4; i++) k.box(1.4, 1.2, 0.3, { color: '#2a2430', at: [i * 1.8 - 2.7, 1.4, 13] }, 0.2); k.pop();
    for (let i = 0; i < 9; i++) { const s = i % 2 ? 1 : -1, [x, , z] = spot(14 + i * 16, s * (70 + (i * 23) % 50)), h = 12 + (i * 11) % 22; k.tube([[-2, 13, 12], [h * 0.45, 10, 9], [h * 0.5, 11, 9.6], [h, 8.6, 7.6], [h + 0.3, 6, 5]], { color: land.rock[i % 3], at: [x, 0, z] }, 8, false); k.cyl(8.4, 0.9, { color: land.soft, at: [x, h * 0.72, z] }, 8); }
    for (let i = 0; i < 34; i++) { const s = r() < 0.5 ? 1 : -1, z = r() * PERIOD, o = s * (17 + r() * 34), [x, , pz] = spot(z, o); if (i % 3) boulder([x, 0.6, pz], 0.7 + r() * 1.8, i); else { const h = 2.4 + r() * 2.6; k.pipe([x, 0, pz], [x, h, pz], 0.4, { color: land.plant[i % 2] }, 0.34, 8); both(t => { k.pipe([x, h * 0.45, pz], [x + t * 1.1, h * 0.55, pz], 0.24, { color: land.plant[i % 2] }, 0.24, 7); k.pipe([x + t * 1.1, h * 0.55, pz], [x + t * 1.1, h * 0.9, pz], 0.24, { color: land.plant[i % 2] }, 0.2, 7); }); } }
  }
  return k.build();
}
/** The places between the first canyon and the last one, in another order for every base. */
export function routeOf(n: number, count: number): Place[] {
  const wild: Place[] = [['gorge', 'plain', 'cave', 'works'], ['works', 'cave', 'plain', 'gorge'], ['plain', 'gorge', 'works', 'cave'], ['cave', 'works', 'gorge', 'plain']][n % 4] as Place[];
  return Array.from({ length: count }, (_, i) => i === 0 || i >= count - 1 ? 'canyon' : i % 5 === 3 ? 'arch' : wild[(i - 1 - Math.floor((i + 1) / 5)) % 4]);
}

/** The way to a rival's base: one place after another for as long as it takes. `finish` puts the walls of that base across the road. */
export class Canyon {
  readonly group = new THREE.Group(); private pool = new Map<Place | SeaPlace, THREE.Mesh[]>(); private route: (Place | SeaPlace)[]; private horizon: THREE.Mesh; /** How much closer than they are the peaks look to the fog. */ readonly reach: { value: number }; private leaves: THREE.Mesh[] = []; private gate = new THREE.Group(); private end = Infinity; /** The stretch the base stands in. */ private home = Infinity; private piers: ((end: number) => void) | null = null;
  constructor(private f: Faction, /** Metres of road before it repeats itself. */ length: number, n: number, /** By water: another coast, and a harbour at the end of it. */ sea = false) {
    const mat = inkMaterial(true), put = (g: THREE.BufferGeometry, to: THREE.Object3D = this.group) => { const m = new THREE.Mesh(g, mat); m.receiveShadow = true; to.add(m); return m; };
    const count = Math.floor(length / PERIOD) + 1; this.route = sea ? seaRoute(n, count) : routeOf(n, count); for (const p of new Set(this.route)) { const g = sea ? seaStretch(f, p as SeaPlace) : stretch(f, p as Place); this.pool.set(p, [0, 1, 2].map(() => { const m = put(g); m.frustumCulled = false; return m; })); }
    const k = new Kit(), dice = rng(77), q = (n: number) => (dice() - 0.5) * n;
    for (let i = 0; i < 34; i++) { // a range all around: broad feet that run into each other, crooked shoulders, a blunt top
      const a = (i + q(0.5)) / 34 * 6.283, h = (i % 3 ? 30 : 52) + dice() * 20, w = 0.8 + dice() * 0.45, far = 250 + q(16), lean = q(7);
      k.tube([[-4, 50 * w, 32], [h * 0.22, 38 * w, 25, q(8), 0], [h * 0.48, 25 * w, 17, lean + q(7), q(4)], [h * 0.72, 14 * w, 10, lean + q(6), q(4)], [h * 0.9, 7 * w, 5.5, lean * 1.4 + q(3), q(2)], [h, 2.6 * w, 2.2, lean * 1.6, 0]], { color: f.land.hill[i % 2], at: [Math.cos(a) * far, 0, Math.sin(a) * far], rot: [0, -a + Math.PI / 2 + q(0.4), 0] }, 7 + i % 3, false);
    }
    this.horizon = put(k.build()); const m = inkMaterial(true); m.defines!.HORIZON = 1; this.horizon.material = m; this.reach = m.fx.uReach;
    // the end of the road
    const w = new Kit(), gate = this.gate, both = (fn: (s: number) => void) => { fn(1); fn(-1); };
    both(s => { rampart(w, s > 0 ? [40, 0] : [-7, 0], s > 0 ? [7, 0] : [-40, 0], 9, 1); w.box(3.4, 13, 4.4, { color: f.wall, panel: 1, at: [s * 7.4, 6.5, 0] }, 0.5, 0.85); w.box(3.7, 0.9, 4.7, { color: f.paint, at: [s * 7.4, 3, 0] }, 0.2); w.box(0.5, 2.6, 0.2, { color: f.accent, glow: 1.8, at: [s * 7.4, 8, -2.25] }, 0.08); }); tower(w, 23, 14, 1.1, 2); tower(w, -21, 16, 1.25, 1);
    if (sea) { // the walls stand in the water; two piers with cranes follow the channel up to the way in
      both(s => { w.box(34, 3, 3.4, { color: f.trim, panel: 1, at: [s * 24.5, -1.2, 0] }, 0.3); });
      this.piers = end => { const q = new Kit(), wood = ['#8a6244', '#7a5539', '#966c4c']; both(s => { for (let i = 0; i < 6; i++) { const z = end - 6 - i * 7; q.push([roadAt(z) + s * 14.5, 0, z], [0, roadYaw(z), 0]); for (let j = 0; j < 6; j++) q.box(5.6, 0.3, 1.1, { color: wood[(i + j) % 3], at: [0, 1.5, j * 1.18 - 2.95] }, 0.06); for (const o of [-2.4, 2.4]) { q.cyl(0.36, 5.2, { color: '#5a4032', at: [o, 0, 0] }, 8); if (o * s < 0) q.box(0.3, 0.3, 0.3, { color: '#ffc46a', glow: 2.2, at: [o, 2.8, 0] }, 0.08); } if (i % 2) q.box(2, 1.8, 2.8, { color: [f.paint, '#4a6a8e', '#8a4a32'][i % 3], panel: 1, at: [s * 1.2, 2.6, 0] }, 0.1);
        if (i === (s > 0 ? 2 : 4)) { q.box(2.4, 1, 2.4, { color: '#262c42', at: [0, 2.1, 0] }, 0.2); q.pipe([0, 2, 0], [0, 15, 0], 0.6, { color: f.paint }, 0.45, 8); q.pipe([s * 5, 13, 0], [-s * 7, 17.5, 0], 0.42, { color: f.paint }, 0.28, 8); q.pipe([-s * 6.4, 17.2, 0], [-s * 6.4, 12.4, 0], 0.06, { color: '#1a1e2e' }, 0.06, 4); q.box(2, 1.8, 2, { color: '#4a6a8e', panel: 1, at: [-s * 6.4, 11.5, 0] }, 0.1); } q.pop(); } }); put(q.build()); };
    }
    w.box(18.4, 3, 4, { color: f.trim, panel: 1, at: [0, 11.6, 0] }, 0.5); w.box(18.6, 0.4, 4.2, { color: f.paint, at: [0, 10.1, 0] }, 0.1); put(w.build(), gate).castShadow = true;
    const sign = label(f.sign, 1.7, '#fff4e0', 1.1); sign.position.set(0, 11.5, -2.1); sign.rotation.y = Math.PI; gate.add(sign);
    both(s => { const d = new Kit(); d.box(5.7, 10, 0.8, { color: f.wall, panel: 1, at: [0, 5, 0] }, 0.2); d.box(5.8, 1.1, 0.9, { color: f.paint, at: [0, 2.4, 0] }, 0.1); for (let i = 0; i < 4; i++) d.box(0.35, 1.2, 0.95, { color: f.trim, at: [-2.1 + i * 1.4, 2.4, 0], rot: [0, 0, 0.6] }, 0.05); const m = put(d.build(), gate); m.position.set(s * 2.9, 0, 0); this.leaves.push(m); });
    gate.visible = false; this.group.add(gate);
  }
  /** The base comes into sight, `end` metres down the road. Ask for it from afar: the land in front of it changes too. */
  finish(end: number) { this.end = end; this.home = Math.floor((end - 60) / PERIOD); this.gate.position.set(roadAt(end), 0, end); this.gate.rotation.y = roadYaw(end); this.gate.visible = true; this.piers?.(end); }
  /** Keeps the canyon around somebody `z` metres down the road. */
  update(z: number) {
    const from = Math.floor((z - 70) / PERIOD), used = new Map<Place | SeaPlace, number>(); for (let n = from; n < from + 4; n++) { const p = this.at(n), i = used.get(p) ?? 0; used.set(p, i + 1); const m = this.pool.get(p)![i]; if (m) m.position.z = n * PERIOD; }
    for (const [p, list] of this.pool) list.forEach((m, i) => { m.visible = i < (used.get(p) ?? 0); });
    this.horizon.position.set(0, 0, z); const open = THREE.MathUtils.smoothstep(z, this.end - 95, this.end - 45); this.leaves.forEach((l, i) => { l.position.x = (i ? -1 : 1) * (2.9 + open * 5.4); });
  }
  private at(n: number): Place | SeaPlace { const r = this.route, wild = r.length - 2; return n >= this.home ? r[r.length - 1] : n <= 0 ? r[0] : r[1 + (n - 1) % wild]; }
  /** How high the land is beside the road, far enough from it for a lookout. */
  ledge(z: number) { const n = Math.floor(z / PERIOD), row = (z - n * PERIOD) / STEP, p = this.at(n) as Place; return THREE.MathUtils.lerp(8.6, { canyon: 8.6, arch: 8.6, cave: 8.6, gorge: -31, works: 0.2, plain: 0.7 }[p], own(row, p)); }
  /** 1 is deep inside a cave. */
  dark(z: number) { const n = Math.floor(z / PERIOD), a = z - n * PERIOD; return this.at(n) === 'cave' ? THREE.MathUtils.smoothstep(Math.min(a, PERIOD - a), 4, 24) : 0; }
  get land() { return this.f.land; }
}
