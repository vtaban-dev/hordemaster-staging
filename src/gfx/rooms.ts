import * as THREE from 'three';
import { CELL, maze, type Edge, type Path } from '../rules/maze';
import { BUILDING_INFO, RES, type BuildingType } from '../rules/data';
import type { RoomSpec } from '../rules/raidspec';
import { rng, type Rng } from '../rules/rng';
import { boxSolid, cylSolid, outline, NavGrid, type Solid } from '../raid/world';
import { arrows, blot, emblem, graffiti, hazard, label, screen } from './decals';
import { Haul } from './haul';
import { Terminal } from './terminal';
import { machine, type Machine } from './machines';
import { inkMaterial, shaftMaterial } from './ink';
import { Kit, thrifty } from './kit';
import type { Skin } from './patterns';
import { arena, PLANS } from '../rules/arena';
import type { Cover as Made } from '../rules/looks';
import { FACTIONS, type Faction, type FactionId } from './factions';
import { clutter, dressCeiling, dressFloor, dressGate, dressPad, dressWall, feature, gantry, hoist, litter, scrawl, trade } from './dress';
import { Ship } from './ship';
import { tr, upper } from '../lang';

export const APOTHEM = 17, SPACING = 42, GATE = 5, CORRIDOR = SPACING - APOTHEM * 2, WALL_H = 7.5;
const SIDE = (APOTHEM * 2) / Math.sqrt(3), CORNER = SIDE;
export const roomCenter = (q: number, r: number) => ({ x: SPACING * (q + r / 2), z: SPACING * r * Math.sqrt(3) / 2 });
export const sideDir = (k: number) => ({ x: Math.cos(k * Math.PI / 3), z: Math.sin(k * Math.PI / 3) });

interface Theme { floor: string; wall: string; paint: string; trim: string; accent: string; light: string; fill: string; fog: string }
export const THEMES: Record<BuildingType, Theme> = {
  pad: { floor: '#66708c', wall: '#4a5678', paint: '#ffb000', trim: '#232a42', accent: '#ffb02e', light: '#ffe9c8', fill: '#7f9be8', fog: '#7f93b8' },
  hq: { floor: '#5c6580', wall: '#8b98ba', paint: '#ffb000', trim: '#232a44', accent: '#38c4ff', light: '#fff4e2', fill: '#6f8ce0', fog: '#26346a' },
  forge: { floor: '#4b4f68', wall: '#5a6284', paint: '#f0641a', trim: '#22263c', accent: '#ff8a1e', light: '#ffe0b8', fill: '#5a6ae0', fog: '#35265a' },
  junk: { floor: '#565a6a', wall: '#687088', paint: '#ffb000', trim: '#2a2a3c', accent: '#ffc83c', light: '#fff0d0', fill: '#7a7ad8', fog: '#3a3458' },
  chem: { floor: '#465866', wall: '#52708a', paint: '#8ee01e', trim: '#1b2b3c', accent: '#6dff3e', light: '#eaffdc', fill: '#3a8ad8', fog: '#103a4c' },
  mineral: { floor: '#49567c', wall: '#5a6ea4', paint: '#f4f7ff', trim: '#1e2748', accent: '#38d0ff', light: '#e0f4ff', fill: '#5a6cf0', fog: '#142e6c' },
  silo: { floor: '#575f78', wall: '#7482a4', paint: '#ff7a2a', trim: '#262c44', accent: '#ffa23c', light: '#fff0da', fill: '#5f80e0', fog: '#2a3260' },
  lab: { floor: '#545a80', wall: '#7a7eb8', paint: '#f2ecff', trim: '#262448', accent: '#b06cff', light: '#f4eaff', fill: '#4a6cf0', fog: '#2a2068' },
  workshop: { floor: '#555c74', wall: '#66708e', paint: '#e8303a', trim: '#242a40', accent: '#ff5a34', light: '#ffe8d8', fill: '#5a78e0', fog: '#30285a' },
  armory: { floor: '#50586c', wall: '#5f6c88', paint: '#d8e02a', trim: '#20283a', accent: '#e0f04a', light: '#fdffe4', fill: '#5f80d8', fog: '#242e50' },
  mutantlab: { floor: '#48606e', wall: '#5a8090', paint: '#ff5a8a', trim: '#1a2e3c', accent: '#3cffc0', light: '#e2fff6', fill: '#3a80e0', fog: '#0f3c50' },
};

export interface Spawn { x: number; z: number; ox: number; oz: number; glow: THREE.Mesh; door: THREE.Mesh; open: number }
export interface Cover { x: number; z: number; low: boolean }
export interface Door { solid: Solid; group: THREE.Group; leaves: THREE.Mesh[]; lamp: THREE.MeshBasicMaterial | THREE.ShaderMaterial; a: number; b: number; open: number; want: boolean; x: number; z: number; lampMesh: THREE.Mesh }
/** Where something breakable stands. Its solid goes when it does. */
export interface PropSpot { kind: 'barrel' | 'cooler'; solid: Solid }
export interface Room {
  /** Night Shift: what takes scrap, the chest among them. */ machines: Machine[];
  spec: RoomSpec; index: number; /** No roof: the pad and the yards. */ open: boolean; x: number; z: number; group: THREE.Group; solids: Solid[]; nav: NavGrid; spawns: Spawn[]; covers: Cover[];
  /** Small crates along the walls. */ stash: { x: number; z: number; lid: THREE.Object3D }[];
  chest: { x: number; z: number; lid: THREE.Object3D } | null; /** What the raid is after: at home the goods themselves, elsewhere the computer that opens the vault. */ haul: { x: number; z: number; load: Haul | Terminal } | null; theme: Theme;
  /** the pad only: the ship, and what it blocks while it is parked */
  ship: Ship | null; berth: Solid[]; props: PropSpot[]; /** The machine in the middle, by itself where it can blow up. */ core: THREE.Mesh | null;
}

let worldMat: ReturnType<typeof inkMaterial> | null = null;
export const inkWorld = () => (worldMat ??= inkMaterial(true));
const laidMats = new Map<string, THREE.Material>();
/** The world material with a pattern laid on it. Paint such parts white: the pattern has its own colours. */
const laid = (s: Skin | null) => { if (!s) return inkWorld(); const id = `${s.pattern}${s.a}${s.b}${s.size}`; let m = laidMats.get(id); if (!m) laidMats.set(id, m = inkMaterial(true, undefined, s)); return m; };
export const lampMat = () => new THREE.ShaderMaterial({ uniforms: { c: { value: new THREE.Color('#ff2a1e') } }, vertexShader: 'varying float d; varying vec3 n; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.); d=-mv.z; n=normalMatrix*normal; gl_Position=projectionMatrix*mv; }', fragmentShader: 'layout(location = 1) out highp vec4 gInfo; uniform vec3 c; varying float d; varying vec3 n; void main(){ gl_FragColor=vec4(c*2.6,0.); gInfo=vec4(normalize(n),d); }' });

const stashLid = () => { const k = new Kit(); k.box(0.96, 0.2, 0.64, { color: '#2fcdbb', panel: 0.6, at: [0, 0.1, 0.31] }, 0.08, [0.94, 0.8]); for (const s of [-1, 1]) k.box(0.12, 0.22, 0.68, { color: '#262c42', at: [s * 0.32, 0.1, 0.31] }, 0.03); return k.build(); };
/** Places props, their colliders and cover points in room-local space. */
class Builder {
  readonly kit = new Kit(); readonly shell = new Kit(); readonly solids: Solid[] = []; readonly spots: { x: number; z: number; r: number }[] = []; readonly covers: Cover[] = [];
  /** Whatever is clad in the pattern of the walls: the shell of the room, and what stands in it. */ readonly clad = new Kit(); readonly blocks = new Kit();
  constructor(readonly type: BuildingType, readonly t: Theme, readonly rand: Rng, readonly owner: FactionId, readonly made: Made = 'steel', readonly skin: Skin | null = null) {}
  /** Paint for a clad part. */ get coat() { return this.skin ? { color: '#ffffff', panel: 0.12, gloss: this.skin.gloss ?? 0.5 } : { color: this.t.wall, panel: 1 }; }
  clear(x: number, z: number, r: number) { return this.spots.every(s => Math.hypot(s.x - x, s.z - z) > s.r + r); }
  reserve(x: number, z: number, r: number) { this.spots.push({ x, z, r }); }
  block(x: number, z: number, rot: number, w: number, d: number, h: number) {
    this.solids.push(boxSolid(x, z, rot, w / 2, d / 2, h)); this.reserve(x, z, Math.hypot(w, d) / 2);
    const c = Math.cos(rot), s = Math.sin(rot);
    const put = (lx: number, lz: number) => this.covers.push({ x: x + lx * c + lz * s, z: z - lx * s + lz * c, low: h < 1.6 });
    for (let u = -w / 2 + 0.5; u <= w / 2 - 0.4; u += 1.3) { put(u, d / 2 + 0.75); put(u, -d / 2 - 0.75); }
    for (const sx of [-1, 1]) put(sx * (w / 2 + 0.75), 0);
  }
  column(x: number, z: number, r: number, h: number, ...line: [y: number, r: number][]) {
    this.solids.push({ ...cylSolid(x, z, r, h), rings: line.length ? outline(...line) : undefined, pad: line.length ? 0.28 : 0 }); this.reserve(x, z, r);
    const n = Math.max(6, Math.round(r * 5));
    for (let i = 0; i < n; i++) { const a = i / n * 6.283; this.covers.push({ x: x + Math.cos(a) * (r + 0.75), z: z + Math.sin(a) * (r + 0.75), low: h < 1.6 }); }
  }

  /** Cover to shoot over, out of whatever is lying around in this place. */
  low(x: number, z: number, rot: number, w: number) {
    const { kit, t, rand, made } = this; if (made === 'steel') { this.barrier(x, z, rot, w); return; } if (made === 'crates') { this.crates(x, z, rot); return; }
    kit.push([x, 0, z], [0, rot, 0]);
    if (made === 'sandbags') for (let row = 0; row < 4; row++) { const n = Math.floor(w / 0.72) - (row % 2); for (let i = 0; i < n; i++) kit.geo(new THREE.SphereGeometry(0.5, 8, 6), { color: ['#cdb88a', '#bca678', '#d8c69c'][(i + row) % 3], gloss: 0.1, at: [(i - (n - 1) / 2) * 0.72, 0.16 + row * 0.29, (rand() - 0.5) * 0.06], rot: [0, (rand() - 0.5) * 0.24, 0], scale: [0.82, 0.38, 0.86] }); }
    else if (made === 'stone') { const n = Math.max(2, Math.round(w / 1.2)), L = w / n; for (let i = 0; i < n; i++) this.blocks.push([x, 0, z], [0, rot, 0]).box(L - 0.05, 0.98 + rand() * 0.2, 0.86, { ...this.coat, at: [(i - (n - 1) / 2) * L, 0.54, 0], rot: [0, (rand() - 0.5) * 0.08, 0] }, 0.1).pop(); kit.box(w + 0.16, 0.16, 1.02, { color: t.trim, at: [0, 0.08, 0] }, 0.05); }
    else if (made === 'crystal') { const n = Math.round(w / 0.55); for (let i = 0; i < n; i++) { const h = 1.05 + rand() * 0.5; kit.tube([[0, 0.46, 0.42], [h * 0.6, 0.4, 0.36], [h, 0.04, 0.04]], { color: i % 3 ? t.fill : '#dff2ff', glow: i % 3 ? 0 : 0.7, gloss: 1, at: [(i - (n - 1) / 2) * 0.55, 0, (rand() - 0.5) * 0.24], rot: [(rand() - 0.5) * 0.3, rand() * 3, (rand() - 0.5) * 0.3] }, 6, false); } }
    else { const n = Math.max(3, Math.round(w / 0.95)); for (let i = 0; i < n; i++) { const c = i % 3 ? t.paint : '#dfe5f2', u = (i - (n - 1) / 2) * 0.95; kit.cyl(0.45, 1.12, { color: c, gloss: 0.8, at: [u, 0.56, 0] }, 14); for (const y of [0.06, 0.4, 0.76, 1.1]) kit.cyl(0.48, 0.07, { color: t.trim, at: [u, y, 0] }, 14); } }
    kit.pop(); this.block(x, z, rot, w + 0.1, 0.9, 1.18);
  }
  /** Taller than anybody: breaks up the room and what can be seen across it. */
  wall(x: number, z: number, rot: number, w: number, h = 2.7) {
    const { kit, t } = this; this.blocks.push([x, 0, z], [0, rot, 0]).box(w, h - 0.3, 0.74, { ...this.coat, at: [0, h / 2, 0] }, 0.06).pop(); kit.push([x, 0, z], [0, rot, 0]); kit.box(w + 0.12, 0.32, 0.98, { color: t.trim, panel: 0.5, at: [0, 0.16, 0] }, 0.07); kit.box(w + 0.14, 0.22, 0.94, { color: t.paint, at: [0, h - 0.08, 0] }, 0.07);
    for (const s of [-1, 1]) { kit.box(0.34, h + 0.12, 1.02, { color: t.trim, panel: 0.4, at: [s * (w / 2 - 0.05), h / 2, 0] }, 0.09); kit.box(0.12, 0.5, 1.06, { color: t.accent, glow: 1.5, at: [s * (w / 2 - 0.05), h * 0.66, 0] }, 0.02); } kit.pop(); this.block(x, z, rot, w + 0.3, 1, h);
  }
  /** Waist-high barrier, the bread and butter of cover. */
  barrier(x: number, z: number, rot: number, w = 3.4) {
    const { kit, t } = this;
    kit.push([x, 0, z], [0, rot, 0]);
    kit.box(w, 0.3, 1, { color: t.trim, at: [0, 0.15, 0] }, 0.08); kit.box(w - 0.1, 0.8, 0.72, { color: t.wall, panel: 1, at: [0, 0.62, 0] }, 0.12, [1, 0.7]); kit.box(w + 0.06, 0.16, 0.66, { color: '#dfe5f2', at: [0, 1.1, 0] }, 0.06);
    for (const f of [-1, 1]) { kit.box(w * 0.46, 0.42, 0.1, { color: t.paint, panel: 0.5, at: [0, 0.68, f * 0.33], rot: [f * -0.14, 0, 0] }, 0.05); for (let i = 0; i < 3; i++) kit.box(0.1, 0.3, 0.05, { color: t.trim, at: [w * 0.1 + i * 0.2, 0.68, f * 0.385], rot: [f * -0.14, 0, 0.4] }, 0.01); }
    for (const s of [-1, 1]) { kit.box(0.42, 1.24, 0.98, { color: t.trim, at: [s * (w / 2 - 0.1), 0.62, 0] }, 0.12, 0.78); kit.box(0.1, 0.42, 1, { color: t.accent, glow: 1.6, at: [s * (w / 2 - 0.1), 0.62, 0] }, 0.02, 0.9); kit.box(0.5, 0.12, 0.8, { color: '#dfe5f2', at: [s * (w / 2 - 0.1), 1.22, 0] }, 0.05); }
    for (const f of [-1, 1]) { kit.pipe([-w / 2 + 0.3, 0.36, f * 0.44], [w / 2 - 0.3, 0.36, f * 0.44], 0.05, { color: '#aab4ce', gloss: 1 }); for (const u of [-0.34, 0.34]) kit.cyl(0.06, 0.06, { color: '#dfe5f2', at: [u * w, 0.9, f * 0.31], rot: [Math.PI / 2, 0, 0] }, 6); }
    kit.pop(); this.block(x, z, rot, w + 0.2, 0.9, 1.18);
  }
  crates(x: number, z: number, rot: number) {
    const { kit, t, rand } = this, tall = rand() < 0.5;
    kit.push([x, 0, z], [0, rot, 0]);
    const crate = (cx: number, y: number, cz: number, s: number, a: number) => { kit.push([cx, y, cz], [0, a, 0]); const h = s * 0.86, e = s / 2 - 0.07, main = rand() < 0.4 ? t.paint : rand() < 0.6 ? '#dfe5f2' : '#56628a'; kit.box(s * 0.92, h * 0.94, s * 0.92, { color: main, panel: 1, at: [0, h / 2, 0] }, 0.05); for (const sx of [-1, 1]) for (const sz of [-1, 1]) { kit.box(0.17, h, 0.17, { color: t.trim, at: [sx * e, h / 2, sz * e] }, 0.04); for (const y of [0.09, h - 0.09]) kit.box(0.24, 0.2, 0.24, { color: '#aab4ce', at: [sx * e, y, sz * e] }, 0.06); } for (const f of [0, 1, 2, 3]) { kit.push([0, 0, 0], [0, f * Math.PI / 2, 0]); for (const y of [0.08, h - 0.08]) kit.box(s * 0.8, 0.13, 0.13, { color: t.trim, at: [0, y, e] }, 0.03); kit.box(s * 0.34, h * 0.3, 0.06, { color: t.trim, at: [0, h * 0.5, s * 0.465] }, 0.03); kit.box(s * 0.2, 0.05, 0.08, { color: t.accent, glow: 1.4, at: [0, h * 0.5, s * 0.475] }, 0.01); kit.pop(); } kit.pop(); };
    crate(-0.72, 0, 0, 1.4, 0.06); crate(0.75, 0, 0.05, 1.38, -0.08);
    if (tall) crate(-0.2, 1.2, 0, 1.25, 0.3);
    kit.pop(); this.block(x, z, rot, 2.95, 1.55, 1.2); if (tall) this.solids.push(boxSolid(x - 0.2 * Math.cos(rot), z + 0.2 * Math.sin(rot), rot + 0.3, 0.6, 0.6, 2.28, 1.2)); // the one on top is smaller, and there is a view past it
  }
  feature(x: number, z: number, rot: number) { this.kit.push([x, 0, z], [0, rot, 0]); const h = feature(this.kit, { ...this.t, type: this.type }, this.rand); this.kit.pop(); this.block(x, z, rot, 2.8, 1.5, h); }
  /** Corridors between partitions of steel, shelves, pipes or rock, taller than anybody but well below the roof. */
  maze(from: number, to: number, { shape, look: made }: Path, rock: string[]) {
    const { kit, t, rand } = this, m = maze(rand, from, to, shape), thick = { halls: 0.3, depot: 0.5, pumps: 0.66, trench: 0.58 }[made], L = CELL * 2 / Math.sqrt(3), H = 3.9; let n = 0;
    const frame = (e: Edge, f: () => void) => { kit.push([e.x, 0, e.z], [0, -e.side * Math.PI / 3 - Math.PI / 2, 0]); f(); kit.pop(); };
    for (const e of m.walls) { const look = n++ % 4; frame(e, () => {
      if (made === 'depot') { // shelves up to the top, with whatever was delivered
        kit.box(L, H - 0.2, 0.3, { color: '#2b3350', at: [0, H / 2, 0] }, 0.03); for (const y of [0.12, 1.36, 2.6, H]) { kit.box(L + 0.1, 0.14, 1, { color: '#ff8a2a', gloss: 0.8, at: [0, y, 0] }, 0.03); }
        for (let row = 0; row < 3; row++) for (let u = -L / 2 + 0.1; u < L / 2 - 0.5;) { const w = Math.min(L / 2 - 0.1 - u, 0.7 + rand() * 0.8), h = 0.65 + rand() * 0.45; if (rand() < 0.88) kit.box(w - 0.08, h, 0.86, { color: ['#c08a52', '#8a94b0', t.paint, '#dfe5f2', '#4c6a9a', '#c08a52'][Math.floor(rand() * 6)], panel: 0.6, at: [u + w / 2, 0.2 + row * 1.24 + h / 2, 0] }, 0.05); u += w; }
        for (const f of [-1, 1]) kit.box(0.8, 0.1, 0.05, { color: t.accent, glow: 1.6, at: [0, 2.6, f * 0.52] }, 0.01); return;
      }
      if (made === 'pumps') { // three fat pipes on top of each other
        const color = [t.paint, '#8792b0', '#4c6a9a', '#c9a24a']; [0.62, 1.86, 3.1].forEach((y, i) => { const c = color[(look + i) % 4]; kit.pipe([-L / 2, y, 0], [L / 2, y, 0], 0.6, { color: c, gloss: 1, panel: 0.4 }, 0.6, 12); for (const u of [-1.1, 1.1]) kit.cyl(0.67, 0.2, { color: t.trim, gloss: 1, at: [u, y, 0], rot: [0, 0, Math.PI / 2] }, 12); });
        for (const f of [-1, 1]) { if (look % 2) { kit.geo(new THREE.TorusGeometry(0.34, 0.06, 6, 16), { color: '#e8302a', gloss: 1, at: [0, 1.5, f * 0.72] }); kit.box(0.6, 0.07, 0.07, { color: '#e8302a', at: [0, 1.5, f * 0.72], rot: [0, 0, 0.7] }, 0.02); kit.cyl(0.07, 0.3, { color: t.trim, at: [0, 1.5, f * 0.62], rot: [Math.PI / 2, 0, 0] }, 8); } else { kit.cyl(0.26, 0.12, { color: '#f4f6fc', glow: 0.7, at: [0.4, 2.5, f * 0.6], rot: [Math.PI / 2, 0, 0] }, 14); kit.box(0.05, 0.2, 0.04, { color: '#e8302a', at: [0.44, 2.54, f * 0.68], rot: [0, 0, -0.6] }, 0.01); } } kit.box(L, 0.1, 0.3, { color: t.accent, glow: 1.2, at: [0, H - 0.12, 0] }, 0.02); return;
      }
      if (made === 'trench') { // rock on the bare ground, held up with planks
        for (let i = 0; i < 5; i++) kit.geo(new THREE.IcosahedronGeometry(1, 0), { color: rock[(look + i) % 3], at: [(i - 2) * 0.86, 1.5 + rand() * 0.3, (rand() - 0.5) * 0.14], rot: [0, rand() * 0.6 - 0.3, rand() * 0.2 - 0.1], scale: [0.82, 2 + rand() * 0.35, 0.5] }, true); kit.box(L, 2.6, 0.5, { color: rock[1], at: [0, 1.2, 0] }, 0.1);
        if (look % 2) for (const f of [-1, 1]) { for (let i = 0; i < 3; i++) kit.box(L - 0.5, 0.26, 0.08, { color: i % 2 ? '#8a5e3a' : '#9c6d44', at: [0, 0.6 + i * 0.62, f * 0.52], rot: [0, 0, (i - 1) * 0.025] }, 0.02); for (const u of [-1.2, 1.2]) kit.box(0.2, 2.4, 0.16, { color: '#6e4a2e', at: [u, 1.2, f * 0.58] }, 0.03); } return;
      }
      kit.box(L + 0.1, 0.45, 0.62, { color: t.trim, panel: 0.6, at: [0, 0.22, 0] }, 0.08); this.blocks.push([e.x, 0, e.z], [0, -e.side * Math.PI / 3 - Math.PI / 2, 0]).box(L, H - 0.6, 0.36, { ...this.coat, at: [0, H / 2, 0] }, 0.05).pop(); kit.box(L + 0.1, 0.3, 0.6, { color: t.trim, at: [0, H - 0.12, 0] }, 0.08); kit.pipe([-L / 2, H + 0.16, 0], [L / 2, H + 0.16, 0], 0.1, { color: t.paint, gloss: 1 });
      for (const f of [-1, 1]) { kit.box(L - 0.5, 0.5, 0.08, { color: t.paint, panel: 0.6, at: [0, 1.05, f * 0.2] }, 0.03); kit.box(L - 0.7, 0.07, 0.08, { color: t.accent, glow: 1.6, at: [0, 3.3, f * 0.2] }, 0.02);
        if (look === 0) { kit.box(1.5, 1, 0.14, { color: '#dfe5f2', panel: 0.6, at: [0, 2.2, f * 0.22] }, 0.08); for (let i = 0; i < 4; i++) kit.box(1.1, 0.08, 0.1, { color: t.trim, at: [0, 1.9 + i * 0.2, f * 0.3], rot: [f * 0.5, 0, 0] }, 0.02); }
        else if (look === 1) for (const y of [1.75, 2.1, 2.45]) kit.pipe([-L / 2 + 0.2, y, f * 0.3], [L / 2 - 0.2, y, f * 0.3], 0.09, { color: ['#aab4ce', t.paint, '#ffb000'][Math.round((y - 1.75) / 0.35)], gloss: 1 });
        else if (look === 2) { kit.box(0.9, 1.3, 0.24, { color: '#56628a', panel: 0.7, at: [-0.7, 2.15, f * 0.26] }, 0.06); for (let i = 0; i < 3; i++) kit.box(0.12, 0.12, 0.06, { color: ['#ff4a3c', '#ffc83c', '#4fe08a'][i], glow: 1.6, at: [-0.95 + i * 0.25, 2.55, f * 0.4] }, 0.02); kit.box(1, 0.6, 0.1, { color: '#ffb000', at: [0.9, 2.3, f * 0.22] }, 0.03); } }
      }); this.solids.push({ ...boxSolid(e.x, e.z, -e.side * Math.PI / 3 - Math.PI / 2, L / 2 + 0.05, thick, H + 0.2), pad: 0.15 }); }
    for (const e of [...m.walls, ...m.gaps]) for (const s of [-1, 1]) { // posts where the partitions meet
      const a = e.side * Math.PI / 3, x = e.x - Math.sin(a) * s * L / 2, z = e.z + Math.cos(a) * s * L / 2; if (!this.posts.every(p => Math.hypot(p.x - x, p.z - z) > 0.3)) continue; this.posts.push({ x, z });
      if (made === 'trench') { kit.geo(new THREE.IcosahedronGeometry(1, 0), { color: rock[this.posts.length % 3], at: [x, 1.7, z], rot: [0, rand() * 6, 0], scale: [0.62, 2.3 + rand() * 0.5, 0.62] }, true); if (this.posts.length % 3 === 0) { kit.pipe([x, 3, z], [x, 4.7, z], 0.07, { color: '#6e4a2e' }); kit.ball(0.17, { color: '#ffd08a', glow: 2.4, at: [x, 4.8, z] }, 8, 6); } this.solids.push(cylSolid(x, z, 0.5, H + 0.5)); continue; }
      kit.cyl(0.42, H + 0.5, { color: t.trim, panel: 0.5, at: [x, (H + 0.5) / 2, z] }, 6); kit.cyl(0.47, 0.3, { color: '#ffb000', at: [x, 0.75, z] }, 6); kit.cyl(0.3, 0.1, { color: t.accent, glow: 1.8, at: [x, H + 0.55, z] }, 6); this.solids.push(cylSolid(x, z, 0.42, H + 0.5));
    }
    for (const e of m.gaps) frame(e, () => { kit.box(L, made === 'trench' ? 0.3 : 0.55, 0.6, { color: made === 'trench' ? '#8a5e3a' : t.trim, panel: 0.6, at: [0, H - 0.25, 0] }, 0.1); kit.box(1.5, 0.2, 0.66, { color: '#5affc8', glow: 1.7, at: [0, H - 0.25, 0] }, 0.04); });
    // a small hex holds gear against one partition or a barrier in the middle, never both: that would close it
    const gear = new Set<number>(); m.cells.forEach((c, i) => {
      const u = rand(), k = c.shut[Math.floor(rand() * c.shut.length)], turn = Math.floor(rand() * 3) * Math.PI / 3; if (i === m.nook || !c.far || c.far === m.way) return;
      if (u < 0.3 && k !== undefined) { gear.add(i); const d = sideDir(k), r = -k * Math.PI / 3 - Math.PI / 2, x = c.x + d.x * 2.45, z = c.z + d.z * 2.45; kit.push([x, 0, z], [0, r, 0]); clutter(kit, { ...t, type: this.type }, rand); kit.pop(); this.block(x, z, r, 1.9, 1.16, 1.5); }
      else if (u < 0.55) { gear.add(i); if (this.made === 'crates') this.barrier(c.x, c.z, turn, 2); else this.low(c.x, c.z, turn, 2); }
    });
    // dead ends first: whoever looks behind the corner finds something
    this.loose = m.cells.map((c, i) => ({ c, i, k: c.shut, r: c.shut.length + rand() })).filter(x => x.i !== m.nook && x.k.length && !gear.has(x.i)).sort((a, b) => b.r - a.r).slice(0, 5).map(({ c, k }) => { const s = k[Math.floor(rand() * k.length)], d = sideDir(s); return { x: c.x + d.x * 2.62, z: c.z + d.z * 2.62, a: s * Math.PI / 3 }; });
    this.reserve(0, 0, APOTHEM); const end = m.cells[m.nook], k = end.shut[end.shut.length >> 1], d = sideDir(k); return { x: end.x + d.x * 2.3, z: end.z + d.z * 2.3, a: k * Math.PI / 3 };
  }
  /** Where the maze wants its crates. */ loose: { x: number; z: number; a: number }[] = [];
  private posts: { x: number; z: number }[] = [];
  /** A long steel box, dropped where the crane felt like it. */
  container(x: number, z: number, rot: number, color: string) {
    const { kit, t } = this; kit.push([x, 0, z], [0, rot, 0]); kit.box(6.2, 2.5, 2.4, { color, panel: 0.7, at: [0, 1.4, 0] }, 0.08); kit.box(6.3, 0.2, 2.5, { color: t.trim, at: [0, 0.12, 0] }, 0.05);
    for (const f of [-1, 1]) { for (let i = -5; i <= 5; i++) kit.box(0.26, 2.05, 0.12, { color, at: [i * 0.5, 1.4, f * 1.23] }, 0.05); kit.box(1.7, 0.9, 0.08, { color: '#dfe5f2', panel: 0.5, at: [-1.5, 1.6, f * 1.31] }, 0.03); for (const s of [-1, 1]) { kit.box(0.26, 2.7, 0.26, { color: t.trim, at: [s * 3, 1.35, f * 1.12] }, 0.05); kit.box(0.36, 0.26, 0.36, { color: '#aab4ce', at: [s * 3, 2.66, f * 1.12] }, 0.05); } }
    for (const s of [-0.55, 0.55]) { kit.box(0.1, 2.2, 1, { color, at: [3.13, 1.4, s] }, 0.03); kit.pipe([3.24, 0.4, s * 0.6], [3.24, 2.5, s * 0.6], 0.04, { color: '#dfe5f2', gloss: 1 }); } kit.box(0.14, 0.2, 0.5, { color: t.accent, glow: 1.5, at: [3.2, 2.55, 0] }, 0.03);
    kit.pop(); this.block(x, z, rot, 6.4, 2.6, 2.7);
  }
  /** What the crew digs for, under the derrick that digs it. */
  derrick() {
    const { kit, t, rand } = this, top = 13; for (const a of [0, 1, 2, 3].map(i => i * Math.PI / 2 + Math.PI / 4)) { const c = Math.cos(a), s = Math.sin(a), c2 = Math.cos(a + Math.PI / 2), s2 = Math.sin(a + Math.PI / 2); kit.pipe([c * 2.3, 0, s * 2.3], [c * 0.6, top, s * 0.6], 0.17, { color: t.paint, gloss: 0.8 }, 0.12); for (let i = 0; i < 5; i++) { const y = 1.6 + i * 2.3, r = 2.3 - 1.7 * y / top, q = 2.3 - 1.7 * (y + 2.3) / top; kit.pipe([c * r, y, s * r], [c2 * r, y, s2 * r], 0.08, { color: t.trim }); kit.pipe([c * r, y, s * r], [c2 * q, y + 2.3, s2 * q], 0.05, { color: '#aab4ce' }); } kit.box(0.7, 0.4, 0.7, { color: t.trim, at: [c * 2.3, 0.2, s * 2.3] }, 0.1); }
    kit.box(1.7, 0.7, 1.7, { color: t.trim, panel: 0.6, at: [0, top, 0] }, 0.15); kit.ball(0.2, { color: '#ff2a1e', glow: 2.4, at: [0, top + 0.6, 0] }, 8, 6); kit.cyl(0.34, top - 1, { color: '#dfe5f2', gloss: 1, at: [0, top / 2, 0] }, 10); kit.tube([[1.2, 0.35, 0.35], [2.6, 0.9, 0.9], [3.2, 0.9, 0.9]], { color: '#8792b0', panel: 0.5, gloss: 1 }, 10, false);
    for (let i = 0; i < 26; i++) { const a = i * 2.4, r = 0.4 + (i / 26) * 1.7, s = 0.3 + rand() * 0.42; kit.geo(new THREE.IcosahedronGeometry(s, 0), { color: ['#6a4a52', '#8a5a4a', '#4a4258'][i % 3], ...(i % 5 ? {} : { color: t.accent, glow: 1.2 }), at: [Math.cos(a) * r, Math.max(0.1, 0.95 - r * 0.42), Math.sin(a) * r], rot: [rand() * 3, rand() * 3, 0] }, true); }
    this.column(0, 0, 2.2, 2.2);
  }
  /** Where the crew takes its break: a table, stools, mugs and a warm lamp. */
  nook(x: number, z: number) {
    const { kit, t } = this; kit.push([x, 0, z], [0, 0.4, 0]); kit.cyl(1.05, 0.1, { color: '#b9763e', gloss: 0.6, at: [0, 0.86, 0] }, 16); kit.cyl(0.14, 0.8, { color: t.trim, at: [0, 0.42, 0] }, 10); kit.cyl(0.5, 0.08, { color: t.trim, at: [0, 0.04, 0] }, 12);
    for (let i = 0; i < 4; i++) { const a = i * 1.571 + 0.5, c = Math.cos(a), s = Math.sin(a); kit.cyl(0.32, 0.12, { color: t.paint, at: [c * 1.7, 0.5, s * 1.7] }, 12); kit.cyl(0.08, 0.46, { color: '#aab4ce', at: [c * 1.7, 0.23, s * 1.7] }, 8); if (i < 3) { kit.cyl(0.09, 0.2, { color: ['#e8202a', '#dfe5f2', '#ffd23c'][i], gloss: 1, at: [c * 0.62, 1.01, s * 0.62] }, 10); } }
    kit.box(0.5, 0.03, 0.34, { color: '#f2ead8', at: [0.1, 0.93, 0.1], rot: [0, 0.6, 0] }, 0.01); kit.cyl(0.16, 0.3, { color: '#ffc87a', glow: 2.2, at: [-0.15, 1.07, -0.2] }, 10); kit.pop(); this.column(x, z, 1.05, 0.95); this.reserve(x, z, 2.1);
  }
  pipes(x: number, z: number) {
    const { kit, t } = this, r = 0.75;
    kit.cyl(r, 5.2, { color: t.trim, panel: 0.5, at: [x, 2.6, z] }, 12); for (const y of [0.5, 2.2, 3.9]) kit.cyl(r + 0.13, 0.35, { color: t.wall, at: [x, y, z] }, 12);
    kit.cyl(r + 0.06, 0.5, { color: t.accent, glow: 1.6, at: [x, 1.35, z] }, 12); kit.pipe([x, 5, z], [x, 9.5, z], r * 0.6, { color: t.trim }); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.4, c = Math.cos(a), s = Math.sin(a); kit.box(0.1, 1.2, 0.5, { color: '#dfe5f2', panel: 0.5, at: [x + c * r, 3.05, z + s * r], rot: [0, -a, 0] }, 0.04); kit.box(0.12, 0.1, 0.3, { color: t.accent, glow: 1.5, at: [x + c * (r + 0.02), 3.4, z + s * (r + 0.02)], rot: [0, -a, 0] }, 0.02); kit.pipe([x + c * (r + 0.1), 0.3, z + s * (r + 0.1)], [x + c * (r + 0.1), 4.8, z + s * (r + 0.1)], 0.06, { color: t.paint, gloss: 1 }); kit.box(0.5, 0.2, 0.4, { color: t.trim, at: [x + c * (r + 0.1), 0.1, z + s * (r + 0.1)], rot: [0, -a, 0] }, 0.05); }
    this.column(x, z, r + 0.13, 9);
  }
}

/** The big piece in the middle gives each room type its silhouette. */
const CENTER: Record<BuildingType, (b: Builder) => void> = {
  pad: () => undefined,
  forge: b => {
    const { kit, t } = b;
    kit.tube([[0, 3.6, 3.6], [0.5, 3.3, 3.3], [1.2, 2.5, 2.5], [2, 2.3, 2.3]], { color: t.trim, panel: 0.8 }, 12, false); kit.cyl(1.9, 3.6, { color: '#ff7a14', glow: 2.1, at: [0, 3.6, 0] }, 14); kit.cyl(1.25, 3.7, { color: '#ffd23c', glow: 2.6, at: [0, 3.6, 0] }, 14);
    for (const y of [2.1, 3.6, 5.2]) kit.cyl(2.35, 0.42, { color: '#dfe5f2', panel: 0.4, at: [0, y, 0] }, 14); for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283; kit.box(0.35, 3.8, 0.5, { color: t.trim, at: [Math.cos(a) * 2.25, 3.7, Math.sin(a) * 2.25], rot: [0, -a, 0] }, 0.08); }
    kit.tube([[5.4, 2.7, 2.7], [6.4, 3.3, 3.3], [9, 2, 2]], { color: t.wall, panel: 0.8 }, 12, false); b.column(0, 0, 3.4, 9, [0, 3.6], [0.5, 3.3], [1.2, 2.5], [5.4, 2.5], [6.4, 3.3], [9, 2]);
  },
  chem: b => {
    const { kit, t } = b;
    for (const [x, z] of [[-2.7, 0], [2.7, 0.6]]) {
      kit.tube([[0, 2.1, 2.1], [1, 1.75, 1.75]], { color: t.trim, panel: 0.8, at: [x, 0, z] }, 10, false); kit.cyl(1.45, 4.2, { color: '#3dff24', glow: 1.25, at: [x, 3.1, z] }, 16); for (let i = 0; i < 9; i++) kit.ball(0.1 + (i % 3) * 0.07, { color: '#d8ffd0', glow: 1.7, at: [x + Math.cos(i * 2.1) * 1.42, 1.5 + i * 0.4, z + Math.sin(i * 2.1) * 1.42] }, 8, 6);
      kit.tube([[5.1, 1.75, 1.75], [6, 2.3, 2.3], [8.6, 1.4, 1.4]], { color: t.wall, panel: 0.8, at: [x, 0, z] }, 10, false); b.column(x, z, 2, 9, [0, 2.1], [1, 1.75], [1.1, 1.45], [5.1, 1.45], [6, 2.3], [8.6, 1.4]);
    }
    kit.pipe([-2.7, 6, 0], [2.7, 6, 0.6], 0.4, { color: t.trim });
  },
  mineral: b => {
    const { kit, t, rand } = b;
    kit.tube([[0, 3.3, 3.3], [0.6, 2.9, 2.9], [0.9, 2.4, 2.4]], { color: '#3a4468' }, 9, false);
    for (let i = 0; i < 15; i++) { const a = i * 2.4, R = i ? 0.6 + (i / 15) * 2.1 : 0, h = 5.5 - (i / 15) * 3.6 + rand(), w = 0.75 - (i / 15) * 0.35, lean = R * 0.16; kit.tube([[0, w * 0.7, w * 0.7], [h * 0.65, w, w], [h, 0.02, 0.02]], { color: i % 3 ? '#2ba6ea' : '#8be4ff', glow: i % 3 ? 0.95 : 1.5, at: [Math.cos(a) * R, 0.5, Math.sin(a) * R], rot: [Math.sin(a) * lean, a, -Math.cos(a) * lean] }, 6, false); }
    void t; b.column(0, 0, 3.1, 5, [0, 3.3], [0.6, 2.9], [0.9, 2.4], [2.4, 2.3], [4, 1.5], [6, 0.4]);
  },
  junk: b => {
    const { kit, t, rand } = b, cols = ['#f0641a', '#7a86a4', '#2f8fd8', '#ffb000', '#dfe5f2'];
    for (let i = 0; i < 26; i++) { const y = Math.floor(i / 7) * 0.95, a = i * 2.4 + rand(), R = Math.max(0, 2.6 - y * 0.6) * (0.5 + rand() * 0.5); kit.box(1.1 + rand() * 1.4, 0.7 + rand() * 0.6, 0.9 + rand() * 1.2, { color: cols[i % 5], panel: 0.7, at: [Math.cos(a) * R, y + 0.45, Math.sin(a) * R], rot: [rand() * 0.5 - 0.25, rand() * 3, rand() * 0.5 - 0.25] }, 0.1); }
    for (const [x, y, z, r] of [[2.4, 1.3, 1.6, 1.3], [-2.2, 1.7, -1.4, 1.1]]) { kit.push([x, y, z], [1.2, x, 0]); kit.cyl(r, 0.35, { color: '#9aa6c2' }, 12); for (let i = 0; i < 10; i++) { const a = i / 10 * 6.283; kit.box(0.35, 0.33, 0.4, { color: '#9aa6c2', at: [Math.cos(a) * (r + 0.12), 0, Math.sin(a) * (r + 0.12)], rot: [0, -a, 0] }, 0.05); } kit.cyl(r * 0.35, 0.45, { color: t.trim }, 10); kit.pop(); }
    kit.pipe([0, 9.5, 0], [0, 5.2, 0], 0.14, { color: t.trim }); kit.tube([[4.4, 1.2, 1.2], [5, 0.9, 0.9], [5.4, 0.4, 0.4]], { color: '#ffb000' }, 8, false); b.column(0, 0, 3.4, 3.6, [0, 3.2], [1, 2.9], [1.9, 2.3], [2.8, 1.7], [3.6, 0.9]);
  },
  hq: b => {
    const { kit, t } = b;
    kit.tube([[0, 2.5, 2.5], [0.3, 2.3, 2.3], [0.8, 1.7, 1.7], [1.05, 2.1, 2.1], [1.18, 2.1, 2.1]], { color: t.trim, panel: 0.6 }, 6, false); kit.cyl(1.8, 0.05, { color: '#38b6ff', glow: 1.8, at: [0, 1.21, 0] }, 6);
    for (const [q, r, h] of [[0, 0, 0.7], [1, 0, 0.35], [0, 1, 0.5], [-1, 1, 0.25], [-1, 0, 0.4], [0, -1, 0.3]]) kit.cyl(0.36, h, { color: '#8fdcff', glow: 1.5, at: [(q + r / 2) * 0.8, 1.25 + h / 2, r * 0.7] }, 6);
    // the projector above it, and the three desks that watch the map
    kit.tube([[3.55, 0.25, 0.25], [3.8, 1.2, 1.2], [4.3, 1.5, 1.5], [4.7, 0.7, 0.7]], { color: '#dfe5f2', gloss: 1 }, 6, false); kit.cyl(0.95, 0.08, { color: '#38b6ff', glow: 2.2, at: [0, 3.76, 0] }, 6); kit.pipe([0, 4.6, 0], [0, 12, 0], 0.3, { color: t.trim, panel: 0.4 }); for (const [R, y] of [[1.55, 2.35], [1.15, 2.75]]) kit.geo(new THREE.TorusGeometry(R, 0.035, 5, 6), { color: '#8fdcff', glow: 1.7, at: [0, y, 0], rot: [Math.PI / 2, 0, 0] });
    for (let i = 0; i < 3; i++) { const a = i * 2.0944 + Math.PI / 6; kit.push([Math.cos(a) * 3.3, 0, Math.sin(a) * 3.3], [0, -a + Math.PI / 2, 0]); kit.box(1.7, 0.9, 0.7, { color: t.wall, panel: 0.7, at: [0, 0.45, 0] }, 0.12); kit.box(1.8, 0.1, 0.85, { color: t.paint, at: [0, 0.92, 0] }, 0.03); kit.box(1.45, 0.06, 0.5, { color: '#8fdcff', glow: 1.2, at: [0, 1.02, 0], rot: [0.28, 0, 0] }, 0.02); kit.pop(); b.block(Math.cos(a) * 3.3, Math.sin(a) * 3.3, -a + Math.PI / 2, 1.8, 0.85, 1.05); }
    b.column(0, 0, 2.3, 1.25);
  },
  silo: b => {
    const { kit, t } = b;
    for (const [x, z, h] of [[-2.2, -1.2, 6.4], [2.2, -1.2, 5.6], [0, 2.4, 6.9]]) { kit.cyl(1.7, h, { color: '#dfe5f2', panel: 0.9, at: [x, h / 2, z] }, 14); kit.ball(1.7, { color: '#c3cde0', at: [x, h, z], scale: [1, 0.45, 1] }, 14, 8); for (const y of [0.5, h * 0.55, h - 0.4]) kit.cyl(1.8, 0.28, { color: t.trim, at: [x, y, z] }, 14); kit.box(0.5, h * 0.4, 0.2, { color: t.accent, glow: 1.4, at: [x * 1.02, h * 0.3, z + 1.68] }, 0.05); b.column(x, z, 1.8, h); }
    kit.cyl(1, 5, { color: t.trim, panel: 0.9, at: [0, 2.5, 0] }, 12); b.column(0, 0, 1, 5); // the gap in the middle was just wide enough to fall into, and not to leave
  },
  lab: b => {
    const { kit, t } = b;
    kit.tube([[0, 2.3, 2.3], [0.8, 1.9, 1.9], [1.1, 2.1, 2.1]], { color: t.trim, panel: 0.6 }, 8, false); kit.ball(1.15, { color: '#c89bff', glow: 1.8, at: [0, 3.3, 0] }, 14, 10);
    for (let i = 0; i < 3; i++) kit.geo(new THREE.TorusGeometry(1.9 + i * 0.25, 0.1, 6, 28), { color: '#d9d4e8', at: [0, 3.3, 0], rot: [i * 1.1 + 0.4, i * 0.8, 0] }); for (let i = 0; i < 4; i++) { const a = i / 4 * 6.283 + 0.78; kit.pipe([Math.cos(a) * 1.7, 1, Math.sin(a) * 1.7], [Math.cos(a) * 2.4, 4.6, Math.sin(a) * 2.4], 0.16, { color: t.wall }, 0.08); } b.column(0, 0, 2.2, 4.8, [0, 2.3], [0.8, 1.9], [1.1, 2.1], [1.12, 0], [2.15, 0], [2.7, 1], [3.3, 1.15], [3.9, 1], [4.45, 0]);
  },
  workshop: b => {
    const { kit, t } = b;
    kit.box(6.2, 0.95, 2.2, { color: t.trim, panel: 0.7, at: [0, 0.48, 0] }, 0.12); kit.box(6.4, 0.14, 2.4, { color: '#aab4ce', at: [0, 1.02, 0] }, 0.05); for (const x of [-2, 0.2]) { kit.cyl(0.35, 1.1, { color: '#ffb000', at: [x, 1.6, 0] }, 8); kit.pipe([x, 2.1, 0], [x + 0.9, 3.3, 0.2], 0.2, { color: '#ffb000' }); kit.pipe([x + 0.9, 3.3, 0.2], [x + 1.6, 2, 0.4], 0.15, { color: '#ffb000' }); kit.cone(0.16, 0.45, { color: '#ff7a3c', glow: 2.2, at: [x + 1.66, 1.75, 0.42], rot: [Math.PI, 0, 0] }); }
    // a cannon on the line, under its gantry
    kit.push([0.2, 1.75, -0.35], [0, Math.PI / 2, 0]); kit.box(0.8, 0.75, 1.5, { color: t.paint, panel: 0.8, at: [0, 0, -1.3] }, 0.14); kit.cyl(0.27, 3, { color: '#8b95b0', gloss: 1, at: [0, 0.05, 0.8], rot: [Math.PI / 2, 0, 0] }, 12); for (const z of [-0.2, 0.7, 2.1]) kit.cyl(0.36, 0.22, { color: t.trim, at: [0, 0.05, z], rot: [Math.PI / 2, 0, 0] }, 12); kit.cyl(0.2, 0.08, { color: t.accent, glow: 2, at: [0, 0.05, 2.3], rot: [Math.PI / 2, 0, 0] }, 12); kit.box(0.5, 0.2, 0.9, { color: '#dfe5f2', at: [0, 0.45, -1.2] }, 0.06); kit.pop();
    for (const s of [-1, 1]) { for (const z of [-1.35, 1.35]) { kit.box(0.34, 4.3, 0.34, { color: t.paint, panel: 0.4, at: [s * 3.5, 2.15, z] }, 0.06); kit.box(0.7, 0.2, 0.7, { color: t.trim, at: [s * 3.5, 0.1, z] }, 0.06); b.solids.push(boxSolid(s * 3.5, z, 0, 0.25, 0.25, 4.3)); } kit.box(0.4, 0.36, 3.1, { color: t.trim, at: [s * 3.5, 4.3, 0] }, 0.08); } kit.box(7.4, 0.4, 0.5, { color: t.paint, panel: 0.5, at: [0, 4.6, 0] }, 0.08); for (const x of [-2, 0, 2]) kit.box(1.1, 0.12, 0.3, { color: t.light, glow: 2, at: [x, 4.36, 0] }, 0.03); kit.box(0.7, 0.5, 0.8, { color: t.trim, at: [1.2, 4.2, 0] }, 0.1); kit.pipe([1.2, 4, 0], [1.2, 2.6, -0.3], 0.04, { color: '#1d2136' });
    b.block(0, 0, 0, 6.4, 2.4, 1.15);
  },
  armory: b => {
    const { kit, t } = b;
    for (const z of [-1.8, 1.8]) { kit.box(6, 2.6, 0.7, { color: t.trim, panel: 0.7, at: [0, 1.3, z] }, 0.1); for (let i = 0; i < 9; i++) for (const s of [-1, 1]) { kit.box(0.1, 1.5, 0.1, { color: '#3a425e', at: [-2.5 + i * 0.62, 1.45, z + s * 0.4], rot: [0, 0, 0.08] }, 0.02); kit.box(0.16, 0.4, 0.12, { color: i % 2 ? '#ff4a3c' : '#ffb000', at: [-2.5 + i * 0.62, 1.15, z + s * 0.41] }, 0.03); } kit.box(6.3, 0.24, 1, { color: t.paint, at: [0, 2.7, z] }, 0.06); kit.box(5.6, 0.1, 0.12, { color: t.accent, glow: 1.7, at: [0, 2.5, z - Math.sign(z) * 0.5] }, 0.02); for (const s of [-1, 1]) kit.box(0.4, 2.9, 1.05, { color: '#dfe5f2', panel: 0.4, at: [s * 3, 1.45, z] }, 0.1); b.block(0, z, 0, 6, 0.9, 2.6); }
    // three rockets on a plinth between the racks
    kit.box(4.2, 0.4, 1.1, { color: t.trim, panel: 0.6, at: [0, 0.2, 0] }, 0.12); for (const x of [-1.3, 0, 1.3]) { const h = x ? 2.6 : 3.3; kit.tube([[0.4, 0.3, 0.3], [0.7, 0.36, 0.36], [h - 0.7, 0.36, 0.36], [h, 0.03, 0.03]], { color: x ? '#dfe5f2' : t.paint, gloss: 1, at: [x, 0, 0] }, 14); kit.cyl(0.375, 0.2, { color: '#ff4a3c', at: [x, h - 0.85, 0] }, 14); kit.cyl(0.375, 0.08, { color: t.accent, glow: 1.5, at: [x, 1.2, 0] }, 14); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.78; kit.box(0.34, 0.55, 0.05, { color: t.trim, at: [x + Math.cos(a) * 0.45, 0.72, Math.sin(a) * 0.45], rot: [0, -a, 0] }, 0.01); } } b.block(0, 0, 0, 4.2, 1.1, 2.8);
  },
  mutantlab: b => {
    const { kit, t } = b;
    for (let i = 0; i < 3; i++) { const a = i / 3 * 6.283 + 0.5, x = Math.cos(a) * 2.5, z = Math.sin(a) * 2.5; kit.tube([[0, 1.3, 1.3], [0.7, 1.1, 1.1]], { color: t.trim, at: [x, 0, z] }, 10, false); kit.cyl(0.95, 2.8, { color: '#2ee8a0', glow: 0.85, at: [x, 2.1, z] }, 14); kit.tube([[1.4, 0.2, 0.18], [2.1, 0.34, 0.26], [2.5, 0.12, 0.12], [2.85, 0.17, 0.18], [3, 0.05, 0.05]], { color: '#0e5c42', glow: 0.5, at: [x + Math.cos(a) * -0.35, 0, z] }, 8); kit.tube([[3.4, 1.1, 1.1], [4.1, 1.3, 1.3], [4.5, 0.7, 0.7]], { color: t.wall, panel: 0.6, at: [x, 0, z] }, 10, false); b.column(x, z, 1.25, 4.4, [0, 1.3], [0.7, 1.1], [0.75, 0.95], [3.4, 0.95], [4.1, 1.3], [4.5, 0.7]); }
    kit.cyl(0.6, 3.4, { color: t.trim, at: [0, 1.7, 0] }, 8); b.column(0, 0, 0.7, 3.4);
  },
};

function dropship(b: Builder, group: THREE.Group) {
  const s = new Ship(new THREE.Vector3(-6.5, 0, 0)), berth = [boxSolid(-7.2, 0, 0, 5.6, 1.9, 4.6), boxSolid(-5.8, 4.1, 0, 1.2, 1.1, 4), boxSolid(-5.8, -4.1, 0, 1.2, 1.1, 4)]; group.add(s.group); b.reserve(-6, 0, 8); return { ship: s, berth };
}

/** Turns a decal to lie on the floor, reading towards angle `a`. */
const lay = (m: THREE.Mesh, x: number, z: number, a: number, y = 0.02) => { m.rotation.set(-Math.PI / 2, 0, a); m.position.set(x, y, z); return m; };

/** One closed wall, dressed in layers: plinth, painted band, recessed bay, conduit and overhang. */
function wallKit(b: Builder, k: number, group: THREE.Group, index: number, nth: number) {
  const { shell: s, t, rand } = b, a = k * Math.PI / 3, n = sideDir(k), kind = nth % 4 - 1, look = { ...t, type: b.type };
  // local frame: +Z looks into the room, X runs along the wall
  s.push([n.x * APOTHEM, 0, n.z * APOTHEM], [0, -a - Math.PI / 2, 0]);
  s.box(SIDE - 1, 0.95, 0.7, { color: t.trim, panel: 0.8, at: [0, 0.47, 0.2] }, 0.16); s.box(SIDE - 1.4, 0.07, 0.1, { color: t.accent, glow: 1.5, at: [0, 0.98, 0.42] }, 0.02);
  for (const x of [-7.1, -3.5, 3.5, 7.1]) { s.box(0.62, 6, 0.75, { color: t.trim, panel: 0.5, at: [x, 3, 0.2] }, 0.16); s.box(0.8, 0.9, 1.05, { color: '#dfe5f2', at: [x, 5.35, 0.25] }, 0.2, 0.8); s.box(0.76, 0.5, 0.95, { color: t.paint, at: [x, 1.35, 0.22] }, 0.12); s.box(0.16, 0.9, 0.1, { color: t.accent, glow: 1.3, at: [x, 3.3, 0.6] }, 0.03); }
  for (const x of [-5.3, 5.3]) { b.clad.push([n.x * APOTHEM, 0, n.z * APOTHEM], [0, -a - Math.PI / 2, 0]).box(2.7, 2.9, 0.34, { ...b.coat, at: [x, 3.1, 0.05] }, 0.2).pop(); s.box(2.7, 0.62, 0.42, { color: t.paint, panel: 0.6, at: [x, 2.1, 0.08] }, 0.08); }
  const local = (m: THREE.Mesh, x: number, y: number, z: number) => { const c = Math.cos(-a - Math.PI / 2), q = Math.sin(-a - Math.PI / 2); m.position.set(n.x * APOTHEM + x * c + z * q, y, n.z * APOTHEM - x * q + z * c); m.rotation.y = -a - Math.PI / 2; group.add(m); };
  dressWall(s, look, rand, local); scrawl(s, look, rand, local); if (nth % 2 === 1) gantry(s, look, rand);
  if (kind < 0) b.solids.push({ ...boxSolid(n.x * (APOTHEM + 0.5), n.z * (APOTHEM + 0.5), -a - Math.PI / 2, 2.3, 0.5, WALL_H), pad: 1.1 }); // the trade bay reaches further into the room than the rest of the wall
  if (kind < 0) trade(s, look, rand, local);
  else if (kind === 1) { // light bay with fins
    s.box(6, 3.5, 0.3, { color: t.trim, at: [0, 3.05, 0.1] }, 0.3); for (let i = -2; i <= 2; i++) { s.box(0.72, 2.7, 0.34, { color: t.accent, glow: i ? 0.85 : 1.25, at: [i * 1.06, 3.05, 0.12] }, 0.1); if (i < 2) s.box(0.16, 3.2, 0.7, { color: '#dfe5f2', at: [i * 1.06 + 0.53, 3.05, 0.25] }, 0.05); }
  } else if (kind === 2) { // machinery alcove
    s.box(6, 3.7, 0.3, { color: t.trim, panel: 1, at: [0, 3, 0.05] }, 0.3); for (const [x, r] of [[-2, 0.52], [-0.75, 0.38], [0.3, 0.52]]) { s.cyl(r, 3.6, { color: '#aab4ce', at: [x, 2.9, 0.45] }, 14); for (const y of [1.6, 2.9, 4.2]) s.cyl(r + 0.09, 0.2, { color: t.trim, at: [x, y, 0.45] }, 14); s.cyl(r + 0.04, 0.3, { color: t.accent, glow: 1.6, at: [x, 3.5, 0.45] }, 14); }
    s.box(1.7, 1.5, 0.35, { color: t.trim, at: [1.95, 3.6, 0.25], rot: [0.12, 0, 0] }, 0.12); local(screen(1.45, 1.2, t.accent, k + index), 1.95, 3.6, 0.47); s.box(1.7, 0.8, 0.5, { color: t.wall, panel: 1, at: [1.95, 1.9, 0.3] }, 0.12); for (let i = 0; i < 4; i++) s.box(0.18, 0.18, 0.1, { color: ['#ff4a3c', '#ffc83c', '#4fe08a', t.accent][i], glow: 1.5, at: [1.4 + i * 0.36, 2, 0.57] }, 0.03);
  } else { // name board
    s.box(6.1, 3.5, 0.36, { color: t.paint, panel: 0.8, at: [0, 3.05, 0.08] }, 0.35); s.box(6.4, 0.24, 0.55, { color: t.trim, at: [0, 4.85, 0.15] }, 0.08); s.box(6.4, 0.24, 0.55, { color: t.trim, at: [0, 1.25, 0.15] }, 0.08);
    const name = upper(tr(BUILDING_INFO[b.type].name)), m = label(name, Math.min(1.25, 9 / name.length), t.trim, 1); local(m, 0, 2.5, 0.28); local(emblem(b.owner, 1.5, t.trim, 1), -1.9, 4, 0.28); local(label('0' + index, 1.1, t.trim, 1), 1.9, 4, 0.28);
  }
  for (const [y, r, c] of [[6.45, 0.2, '#aab4ce'], [6.9, 0.14, t.paint], [6.1, 0.1, t.trim]] as const) s.pipe([-SIDE / 2 + 0.6, y, 0.35], [SIDE / 2 - 0.6, y, 0.35], r, { color: c, gloss: 1 }, r, 10);
  for (let i = -2; i <= 2; i++) s.box(0.24, 1.15, 0.7, { color: t.trim, at: [i * 3.4 + (rand() - 0.5), 6.5, 0.25] }, 0.06);
  s.pop();
}

/** Ceiling ring, hanging lamps and the skylight that pours light on the centre piece. */
function ceiling(b: Builder, group: THREE.Group) {
  const { shell: s, t } = b, H = Math.PI / 2;
  for (const [R, y, r, c] of [[7.2, 10.6, 0.26, t.trim], [7.2, 9.9, 0.14, t.paint]] as const) s.geo(new THREE.TorusGeometry(R, r, 6, 6), { color: c, gloss: 0.8, at: [0, y, 0], rot: [H, 0, H / 3 * 0] });
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3 + Math.PI / 6, x = Math.cos(a) * 9.6, z = Math.sin(a) * 9.6; s.pipe([x, 11, z], [x, 7.6, z], 0.07, { color: t.trim }); s.tube([[6.9, 0.95, 0.95], [7.25, 0.75, 0.75], [7.7, 0.3, 0.3]], { color: '#dfe5f2', gloss: 1, at: [x, 0, z] }, 12); s.cyl(0.78, 0.08, { color: t.light, glow: 2.4, at: [x, 6.92, z] }, 14);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 2.7, 6.9, 24, 1, true), shaftMaterial(t.light, 0.16)); m.position.set(x, 3.45, z); m.renderOrder = 4; group.add(m);
  }
  s.cyl(2.6, 0.3, { color: t.light, glow: 2.2, at: [0, 12.35, 0] }, 6); s.geo(new THREE.TorusGeometry(2.8, 0.35, 6, 6), { color: t.trim, at: [0, 12.2, 0], rot: [H, 0, 0] });
  const m = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 6.2, 12, 32, 1, true), shaftMaterial(t.light, 0.24)); m.position.y = 6; m.renderOrder = 4; group.add(m);
}

const FLOOR = new THREE.CylinderGeometry(CORNER, CORNER, 0.4, 6, 1);
/** The trade of a room sets its lamps, the owner its plates and paint. */
function themed(type: BuildingType, f: Faction): Theme {
  const t = THEMES[type]; if (f.id === 'home') return t; if (type === 'pad') return { ...t, ...(f.look ? { fill: f.look.fill } : {}), floor: f.floor, wall: f.wall, paint: f.paint, trim: f.trim, accent: f.accent, light: f.light, fog: f.land.fog };
  if (f.look) { const { floor, wall, trim, paint, light, fill, fog } = f.look; return { ...t, floor: floor.a, wall: wall.a, trim, paint, light, fill, fog }; }
  const mix = (a: string, b: string, k: number) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), k).getHexString(); const m = MOOD[f.id]; return { ...t, floor: mix(t.floor, m.floor, 0.8), wall: mix(t.wall, f.wall, 0.6), trim: f.trim, paint: f.paint, light: mix(t.light, m.light, 0.85), fill: mix(t.fill, m.fill, 0.7), fog: mix(t.fog, m.fog, 0.75) };
}
/** One hour of the day for each clan, over a quiet dark floor, so that what matters stands out: sunset, a frozen night, neon dusk, a blood moon. */
const MOOD: Record<Exclude<FactionId, 'home'>, { floor: string; light: string; fill: string; fog: string }> = {
  miners: { floor: '#474250', light: '#ffb884', fill: '#4a7cf4', fog: '#43203c' },
  mecha: { floor: '#3c485c', light: '#d4e6ff', fill: '#3a68e8', fog: '#10284e' },
  plasma: { floor: '#41386a', light: '#ffbfe8', fill: '#34b8c8', fog: '#34125c' },
  house: { floor: '#4c3040', light: '#ffd8a0', fill: '#b83c78', fog: '#3a1028' },
  rival: { floor: '#443a42', light: '#ffb48c', fill: '#7a48d0', fog: '#3c1024' },
};
/** Lays a room out again until everything in it can be walked to: both ends of every gate, the places mutants come from, the chest and the haul. */
export function buildRoom(spec: RoomSpec, index: number, seed: number, owner: Faction = FACTIONS.home, stage?: number): Room {
  for (let n = 0; ; n++) { const r = layRoom(spec, index, seed + n * 7919, owner, stage); if (!owner.look || n === 7 || sound(r)) return r; }
}
export function sound(r: Room): boolean {
  const c = r.spec.links[0] ? sideDir(r.spec.links[0].side) : { x: 0, z: 0 }, from = { x: r.x + c.x * 14, z: r.z + c.z * 14 }, reach = (x: number, z: number, near: number) => { if (Math.hypot(x - from.x, z - from.z) < near) return true; const end = r.nav.path(from.x, from.z, x, z).pop(); return !!end && Math.hypot(end.x - x, end.z - z) < near; };
  return r.spec.links.every(l => { const n = sideDir(l.side); return reach(r.x + n.x * 14, r.z + n.z * 14, 1.6); }) && r.spawns.every(s => reach(s.x, s.z, 3.4)) && (!r.chest || reach(r.chest.x, r.chest.z, 2.2)) && (!r.haul || reach(r.haul.x, r.haul.z, 3.2)) && r.props.every(p => reach(p.solid.x, p.solid.z, 2.6));
}
function layRoom(spec: RoomSpec, index: number, seed: number, owner: Faction, stage?: number): Room {
  const goal = spec.goal, enemy = owner.id !== 'home', pad = spec.type === 'pad', yard = spec.mood === 'yard' || !!spec.court, maze = spec.mood === 'maze', trench = maze && spec.path?.look === 'trench', bare = yard || trench, inward = spec.links[0]?.side ?? 0, open = pad || bare, t = themed(open ? 'pad' : spec.type, owner), rand = rng(seed * 31 + index * 977), style = owner.look, b = new Builder(spec.type, t, rand, owner.id, style?.cover, style?.wall), { shell, kit } = b; let nook: { x: number; z: number; a: number } | null = null;
  const { x, z } = roomCenter(spec.q, spec.r), walls: Solid[] = [], group = new THREE.Group(); group.position.set(x, 0, z);
  // flat side k faces 60k degrees; a 6-sided cylinder has its first corner on +Z, so turn it by zero to get corners at 30 + 60k
  const deck = new Kit(); if (style) deck.geo(FLOOR, { color: '#ffffff', panel: bare ? 0 : 0.12, gloss: bare ? 0.12 : style.floor.gloss ?? 0.6, at: [0, -0.2, 0] });
  else shell.geo(FLOOR, { color: bare ? owner.land.ground : t.floor, panel: bare ? 0.15 : enemy && !open ? 0.3 : 1, gloss: bare ? 0.15 : 0.8, at: [0, -0.2, 0] });
  for (const R of [6.2, 12.5]) for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3, L = R * 1.1547 * 0.92; shell.box(L, 0.012, R > 10 ? 0.35 : 0.2, { color: R > 10 ? t.paint : t.trim, at: [Math.cos(a) * R, 0.001, Math.sin(a) * R], rot: [0, -a + Math.PI / 2, 0] }, 0.005); }
  let nth = 0; if (!open) dressFloor(shell, { ...t, type: spec.type }, spec.links.map(l => l.side), rand, enemy ? 0.35 : 1, !style);
  for (let k = 0; k < 6; k++) {
    const a = k * Math.PI / 3, n = sideDir(k), rot = -a + Math.PI / 2, link = spec.links.some(l => l.side === k), h = open ? 2.2 : WALL_H;
    const seg = (off: number, w: number, y0: number, y1: number) => {
      const d = APOTHEM + 0.5, px = n.x * d - n.z * off, pz = n.z * d + n.x * off;
      b.clad.box(w, y1 - y0, 1, { ...b.coat, at: [px, (y0 + y1) / 2, pz], rot: [0, rot, 0] }, 0.02); walls.push({ ...boxSolid(x + px, z + pz, rot, w / 2, 0.5, open && y0 === 0 ? 6 : y1, y0), pad: 0.78 });
    };
    if (link && !open) { shell.push([n.x * APOTHEM, 0, n.z * APOTHEM], [0, -a - Math.PI / 2, 0]); const c = Math.cos(-a - Math.PI / 2), q = Math.sin(-a - Math.PI / 2); dressGate(shell, { ...t, type: spec.type }, rand, (m, u, y, d) => { m.position.set(n.x * APOTHEM + u * c + d * q, y, n.z * APOTHEM - u * q + d * c); m.rotation.y = -a - Math.PI / 2; group.add(m); }); shell.pop(); }
    if (link) { const w = (SIDE + 1.2 - GATE) / 2; seg(-(GATE + w) / 2, w, 0, h); seg((GATE + w) / 2, w, 0, h); if (!open) seg(0, GATE, 4.2, h); }
    else {
      seg(0, SIDE + 1.2, 0, h);
      if (!open) wallKit(b, k, group, index, nth++);
    }
    // gate frame with hazard teeth
    if (link) for (const s of [-1, 1]) {
      const off = s * (GATE / 2 + 0.45), d = APOTHEM - 0.2;
      shell.box(1, 4.6, 1.5, { color: t.trim, panel: 0.4, at: [n.x * d - n.z * off, 2.3, n.z * d + n.x * off], rot: [0, rot, 0] }, 0.2); for (let i = 0; i < 4; i++) shell.box(1.04, 0.28, 0.4, { color: '#ffb000', at: [n.x * (d - 0.6) - n.z * off, 0.7 + i * 0.75, n.z * (d - 0.6) + n.x * off], rot: [0, rot, s * 0.5] }, 0.02);
    }
    if (link) shell.box(GATE + 2, 0.7, 1.5, { color: t.trim, panel: 0.4, at: [n.x * (APOTHEM - 0.2), 4.5, n.z * (APOTHEM - 0.2)], rot: [0, rot, 0] }, 0.2);
    // skirting, light strip, dome plate and rib
    if (!open) {
      const d = APOTHEM - 0.1;
      shell.box(SIDE, 0.35, 0.5, { color: t.trim, at: [n.x * d, 5.9, n.z * d], rot: [0, rot, 0] }, 0.08); shell.box(SIDE * 0.86, 0.12, 0.2, { color: t.accent, glow: 1.9, at: [n.x * (d - 0.25), 5.62, n.z * (d - 0.25)], rot: [0, rot, 0] }, 0.03);
      const c0 = a - Math.PI / 6, c1 = a + Math.PI / 6, P = (R: number, y: number, c: number) => [Math.cos(c) * R, y, Math.sin(c) * R];
      const o = CORNER + 0.7, A = P(o, WALL_H, c0), B = P(o, WALL_H, c1), C = P(7, 12.5, c1), D = P(7, 12.5, c0);
      b.clad.raw([...A, ...B, ...C, ...A, ...C, ...D], null, { ...b.coat, gloss: 0.35 });
      for (const [f, h] of [[0.12, 0.5], [0.42, 0.34], [0.72, 0.34]] as const) { const m = (p: number[], q: number[]) => p.map((v, i) => v + (q[i] - v) * f - (i === 1 ? 0.18 : 0)) as [number, number, number]; shell.pipe(m(A, D), m(B, C), h * 0.55, { color: f < 0.2 ? t.paint : t.wall, gloss: 0.8 }, h * 0.55, 6); }
      for (const g of [0.3, 0.5, 0.7]) { const m = (p: number[], q: number[]) => p.map((v, i) => v + (q[i] - v) * g - (i === 1 ? 0.1 : 0)) as [number, number, number]; shell.pipe(m(A, B), m(D, C), 0.13, { color: g === 0.5 ? t.wall : t.trim, gloss: 0.8 }, 0.13, 6); } shell.raw([...D, ...C, 0, 13, 0], null, { color: t.trim, panel: 0.5 });
      shell.pipe([D[0], 12.3, D[2]], [Math.cos(c0) * (CORNER - 0.4), WALL_H, Math.sin(c0) * (CORNER - 0.4)], 0.32, { color: t.trim }, 0.45, 6); shell.pipe([Math.cos(c0) * (CORNER - 0.5), WALL_H, Math.sin(c0) * (CORNER - 0.5)], [Math.cos(c0) * (CORNER - 0.5), 0, Math.sin(c0) * (CORNER - 0.5)], 0.5, { color: t.trim, panel: 0.4 }, 0.62, 6);
    } else { shell.box(SIDE - (link ? 0 : 1), 0.25, 1.3, { color: t.trim, at: [n.x * (APOTHEM + 0.5), link ? -0.1 : 2.25, n.z * (APOTHEM + 0.5)], rot: [0, rot, 0] }, 0.06); }
    if (link) b.reserve(n.x * (APOTHEM - 1), n.z * (APOTHEM - 1), 4.6);
  }
  if (spec.court) { const n = sideDir(inward + 3); b.reserve(n.x * (APOTHEM - 1), n.z * (APOTHEM - 1), 4.6); }
  if (stage !== undefined) b.reserve(sideDir(stage).x * 8, sideDir(stage).z * 8, 4.6); // somebody stands at this wall to be looked at: nothing in the way
  const spawns: Spawn[] = [], pick = <T>(a: T[]) => a[Math.floor(rand() * a.length)];
  let core: THREE.Mesh | null = null, dock: ReturnType<typeof dropship> | null = null;
  if (yard) { // boxes on both sides of the lane from gate to gate, the derrick in the middle of it
    for (const [px, pz, rot, hx, hz, h] of dressPad(kit, { ...t, type: spec.type }, spec.links.map(l => l.side), rand, true)) b.solids.push(boxSolid(px, pz, rot, hx, hz, h));
    b.derrick(); const a = (spec.links[0]?.side ?? 0) * Math.PI / 3, c = Math.cos(a), s = Math.sin(a), turn = rand() < 0.5 ? 1 : -1; for (const [u, v, r, color] of [[5.6, 3.4, 0.25, t.paint], [-5.4, -3.8, -0.2, '#4c6a9a'], [-1.4, 7.4, 1.4, '#8a94b0']] as const) if (!spec.court && (!style || rand() < 0.4)) b.container(c * u - s * v * turn, s * u + c * v * turn, -a + Math.PI / 2 + r, color);
  } else if (trench) nook = b.maze(inward, spec.links[1]?.side ?? (inward + 3) % 6, spec.path!, owner.land.rock);
  else if (open) {
    dock = dropship(b, group); for (const [px, pz, rot, hx, hz, h] of dressPad(kit, { ...t, type: spec.type }, spec.links.map(l => l.side), rand, false, !style)) b.solids.push(boxSolid(px, pz, rot, hx, hz, h));
    kit.geo(new THREE.TorusGeometry(5.2, 0.12, 4, 6), { color: t.accent, glow: 1.3, at: [-6, 0.02, 0], rot: [Math.PI / 2, 0, 0] });
  } else {
    if (maze) nook = b.maze(inward, spec.links[1]?.side ?? (inward + 3) % 6, spec.path ?? { shape: 'winding', look: 'halls' }, owner.land.rock);
    if (spec.mood === 'quiet') { const a = ((spec.links[0]?.side ?? 0) + 1.5) * Math.PI / 3; b.nook(Math.cos(a) * 7.6, Math.sin(a) * 7.6); }
    // clone tubes in the corners: where mutants come from, in the story and on the floor
    if (spec.mood !== 'quiet' && !maze) for (let i = 0; i < 6; i++) {
      const a = Math.PI / 6 + i * Math.PI / 3, R = CORNER - 2.6, sx = Math.cos(a) * R, sz = Math.sin(a) * R; if (!b.clear(sx, sz, 1.4)) continue;
      kit.push([sx, 0, sz], [0, -a - Math.PI / 2, 0]);
      kit.tube([[0, 1.5, 1.5], [0.25, 1.4, 1.4]], { color: t.trim }, 10, false); kit.box(2.3, 3.8, 0.7, { color: t.wall, panel: 0.7, at: [0, 1.9, -1] }, 0.2); kit.tube([[3.3, 1.4, 1.4], [3.9, 1.5, 1.5], [4.5, 0.8, 0.8]], { color: t.trim, panel: 0.5 }, 10, false); for (const s of [-1, 1]) { kit.pipe([s * 1.15, 0.2, 0.3], [s * 1.15, 3.4, 0.3], 0.14, { color: t.wall }); kit.pipe([s * 0.6, 4.3, 0], [s * 1.5, 6.6, -1.2], 0.18, { color: t.trim }); }
      kit.pop(); b.solids.push({ ...cylSolid(sx, sz, 1.45, 4.5), rings: outline([0, 1.5], [0.25, 1.4], [0.3, 1.15], [3.3, 1.15], [3.9, 1.5], [4.5, 0.8]) }); b.reserve(sx, sz, 1.6); b.reserve(sx * 0.82, sz * 0.82, 1.5);
      const gk = new Kit(); gk.cyl(0.98, 3, { color: '#7dff5a', glow: 1 }, 14); const glow = new THREE.Mesh(gk.build(), inkWorld()); glow.position.set(sx, 1.8, sz);
      const dk = new Kit(); dk.box(1.9, 3, 0.16, { color: t.trim, panel: 0.6 }, 0.06); dk.box(0.5, 1.9, 0.2, { color: '#7dff5a', glow: 0.7 }, 0.05); const door = new THREE.Mesh(dk.build(), inkWorld()); door.position.set(sx - Math.cos(a) * 1.15, 1.75, sz - Math.sin(a) * 1.15); door.rotation.y = -a - Math.PI / 2; group.add(glow, door);
      spawns.push({ x: x + sx, z: z + sz, ox: x + Math.cos(a) * (R - 2.4), oz: z + Math.sin(a) * (R - 2.4), glow, door, open: 0 });
    }
    if (goal) { const own = new Kit(); CENTER[spec.type](Object.create(b, { kit: { value: own } }) as Builder); core = thrifty(new THREE.Mesh(own.build(), inkWorld())); core.castShadow = core.receiveShadow = true; group.add(core); } else if (!maze) CENTER[spec.type](b); ceiling(b, group); dressCeiling(shell, { ...t, type: spec.type }, rand); litter(shell, { ...t, type: spec.type }, rand); for (let i = 0; i < 3; i++) hoist(shell, { ...t, type: spec.type }, rand, i * 2.0944 + Math.PI / 6);
    { const a = rand() * 6.283; group.add(lay(graffiti(3.6, pick(['#ffffff', t.accent, '#ffd23c']), Math.floor(rand() * 6)), Math.cos(a) * 13, Math.sin(a) * 13, rand() * 6, 0.058)); }
    for (let i = 0; i < 3; i++) { const a = rand() * 6.283, R = 11 + rand() * 3; group.add(lay(blot(1.2 + rand() * 1.4, i % 3 ? '#141726' : pick([t.paint, t.accent, '#dfe5f2']), i), Math.cos(a) * R, Math.sin(a) * R, rand() * 6, 0.045 + i * 0.001)); }
  }
  for (const l of spec.links) { const n = sideDir(l.side), a = -l.side * Math.PI / 3 - Math.PI / 2; group.add(lay(arrows(1.5, 3, t.accent, 0.9), n.x * 11.6, n.z * 11.6, a), lay(hazard(GATE, 0.5), n.x * (APOTHEM - 1.4), n.z * (APOTHEM - 1.4), a)); }
  const machines: Machine[] = []; let chest: Room['chest'] = null, haul: Room['haul'] = null;
  const find = (R0: number, R1: number, r: number) => { for (let i = 0; i < 80; i++) { const a = rand() * 6.283, R = R0 + rand() * (R1 - R0), px = Math.cos(a) * R, pz = Math.sin(a) * R; if (Math.max(...[0, 1, 2, 3, 4, 5].map(k => px * sideDir(k).x + pz * sideDir(k).z)) < APOTHEM - r - 0.5 && b.clear(px, pz, r + 0.9)) return { x: px, z: pz, a }; } return null; };
  // closed walls opposite the way in come first: that is where the prize belongs
  const spot = (R: number, r: number) => { for (const d of [3, 2, 4, 1, 5]) { const k = (inward + d) % 6, n = sideDir(k); if (!spec.links.some(l => l.side === k) && b.clear(n.x * R, n.z * R, r)) { b.reserve(n.x * 9.6, n.z * 9.6, 1.2); return { x: n.x * R, z: n.z * R, a: k * Math.PI / 3 }; } } return null; };
  if (!pad) {
    if (spec.type === 'hq') {
      const p = spot(10.2, 1.8) ?? find(8, 12, 1.8) ?? { x: 0, z: 9, a: 0 }; b.column(p.x, p.z, 1.1, 1.6); b.reserve(p.x, p.z, 2.6);
      const pk = new Kit(); pk.cyl(1.8, 0.16, { color: '#2b3350', panel: 0.6 }, 6); pk.cyl(1.4, 0.18, { color: '#ffb02e', glow: 1.4 }, 6); pk.cyl(1.25, 0.2, { color: '#2b3350' }, 6);
      const platform = new THREE.Mesh(pk.build(), inkWorld()); platform.position.set(p.x, 0.05, p.z); const kinds = RES.filter(r => spec.loot[r]), load = enemy ? new Terminal(t.accent) : new Haul(kinds.length ? kinds : ['metal'], 9); load.group.position.set(p.x, 0.15, p.z); if (enemy) load.group.rotation.y = Math.atan2(-p.x, -p.z); group.add(platform, load.group);
      haul = { x: x + p.x, z: z + p.z, load };
    }
    const c = nook ?? (open ? null : spot(12.6, 0.9) ?? find(7, 13.5, 0.9));
    if (c) {
      const face = -(nook ? nook.a : Math.atan2(c.z, c.x)) - Math.PI / 2; kit.push([c.x, 0, c.z], [0, face, 0]); kit.box(1.6, 0.62, 0.95, { color: '#ff7a1a', panel: 0.6, at: [0, 0.31, 0] }, 0.1); kit.box(0.3, 0.3, 0.1, { color: t.accent, glow: 1.5, at: [0, 0.5, 0.47] }, 0.04); for (const s of [-1, 1]) kit.box(0.16, 0.68, 1, { color: t.trim, at: [s * 0.62, 0.33, 0] }, 0.04); kit.pop();
      const lk = new Kit(); lk.box(1.62, 0.32, 0.97, { color: '#ff9a2a', panel: 0.6, at: [0, 0.16, 0.48] }, 0.12, [0.95, 0.8]); for (const s of [-1, 1]) lk.box(0.16, 0.34, 1, { color: t.trim, at: [s * 0.62, 0.17, 0.48] }, 0.04);
      const hinge = new THREE.Group(); hinge.position.set(c.x, 0.62, c.z); hinge.rotation.y = face; const lid = new THREE.Mesh(lk.build(), inkWorld()); lid.position.z = -0.48; lid.castShadow = true; hinge.add(lid); group.add(hinge);
      b.block(c.x, c.z, face, 1.6, 0.95, 0.95); chest = { x: x + c.x, z: z + c.z, lid };
    }
    if (spec.machines) {
      if (chest) { const m = machine('crate'); m.group.position.set(chest.x - x, 0, chest.z - z); group.add(m.group); machines.push({ kind: 'crate', x: chest.x, z: chest.z, ...m }); }
      let k = inward; for (const kind of spec.machines) {
        do k = (k + 1) % 6; while (spec.links.some(l => l.side === k) || !b.clear(sideDir(k).x * 14.9, sideDir(k).z * 14.9, 1.6)); const n = sideDir(k), px = n.x * 14.9, pz = n.z * 14.9, face = -Math.atan2(pz, px) - Math.PI / 2, m = machine(kind);
        m.group.position.set(px, 0, pz); m.group.rotation.y = face; group.add(m.group); b.block(px, pz, face, 1.9, 1.2, 2.6); b.reserve(n.x * 12.4, n.z * 12.4, 1.4); machines.push({ kind, x: x + px, z: z + pz, ...m });
      }
    }
    if (style && !maze) {
      const all = arena(rand, pick(PLANS), inward, yard ? 6 : 5.4, spec.court), fits = (p: { x: number; z: number }, r: number) => Math.max(...[0, 1, 2, 3, 4, 5].map(k => p.x * sideDir(k).x + p.z * sideDir(k).z)) < APOTHEM - r - 0.4 && b.clear(p.x, p.z, r + 1.1);
      const set = new Set<object>(); let lows = 0;
      const room = (p: (typeof all)[number]) => fits(p, p.kind === 'wall' || p.kind === 'low' ? p.w / 2 + 0.3 : 1.7), place = (p: (typeof all)[number]) => { if (!room(p)) return false; if (p.kind === 'wall') b.wall(p.x, p.z, p.rot, p.w); else if (p.kind === 'stack') b.crates(p.x, p.z, p.rot); else if (p.kind === 'gear' && !yard) b.feature(p.x, p.z, p.rot); else b.low(p.x, p.z, p.rot, Math.min(3.6, p.w)); return true; };
      // what does not fit at full length is tried shorter, before it is left out
      if (spec.court) { // both ends the same: a piece stands with its twin or not at all
        const pair = (p: (typeof all)[number]) => { const q = { ...p, x: -p.x, z: -p.z }; if (!room(p) || !room(q)) return false; place(p); place(q); set.add(p).add(q); if (p.kind !== 'wall') lows += 2; return true; };
        for (let i = 0; i < all.length; i += 2) if (!pair(all[i])) pair({ ...all[i], w: 2.2 }); for (let i = 0; i < 60 && (lows < 6 || set.size < 10); i++) { const q = find(6.5, 13, 1.5); if (q) pair({ kind: i % 3 ? 'low' : 'wall', x: q.x, z: q.z, rot: Math.round(rand() * 6) * Math.PI / 6, w: 2.8 }); }
      } else for (const p of all) if (place(p) || (p.w > 2.4 && place({ ...p, w: 2.2 }))) { set.add(p); if (p.kind !== 'wall') lows++; }
      if (!spec.court) for (let i = 0; i < 40 && (lows < 4 || set.size < 7); i++) { const q = find(6.5, 13, 1.5); if (q && place({ kind: 'low', x: q.x, z: q.z, rot: Math.round(rand() * 6) * Math.PI / 6, w: 2.6 })) { set.add(q); lows++; } }
    }
    if (!maze && !style) {
    // Cover follows a plan: gates look down clear lanes with a barrier on either side, each closed wall has one piece of its trade, the corners alternate.
    const ok = (px: number, pz: number, r: number) => b.clear(px, pz, r), along = (k: number) => -k * Math.PI / 3 + Math.PI / 2, shift = Math.floor(rand() * 3);
    for (let k = 0; k < 6; k++) {
      const n = sideDir(k); if (spec.links.some(l => l.side === k)) { for (const s of [-1, 1]) { const px = n.x * 9 - n.z * s * 4.1, pz = n.z * 9 + n.x * s * 4.1; if (ok(px, pz, 1.7)) b.barrier(px, pz, along(k), 2.8); } }
      else if (ok(n.x * 9.6, n.z * 9.6, 1.7)) { if ((k + shift) % 3 === 2 && spec.type !== 'hq') b.crates(n.x * 9.6, n.z * 9.6, along(k)); else b.feature(n.x * 9.6, n.z * 9.6, along(k)); }
    }
    for (let k = 0; k < 6; k++) {
      const c = k + 0.5, n = sideDir(c); if ((k + shift) % 3 === 0) { if (!open && ok(n.x * 11.4, n.z * 11.4, 0.9)) b.pipes(n.x * 11.4, n.z * 11.4); } else if (ok(n.x * 9.4, n.z * 9.4, 1.5)) b.barrier(n.x * 9.4, n.z * 9.4, along(c), (k + shift) % 3 === 1 ? 3.2 : 2.4);
    }
    // loose gear stands against the walls, out of the lanes
    for (let i = 0; i < 6; i++) for (const s of [-1, 1]) {
      const link = spec.links.some(l => l.side === i); if (rand() < (link ? 0.5 : 0.25)) continue; const n = sideDir(i), d = APOTHEM - 1.35, off = s * (link ? 5.4 : 5.3), px = n.x * d - n.z * off, pz = n.z * d + n.x * off, rot = -i * Math.PI / 3 - Math.PI / 2;
      kit.push([px, 0, pz], [0, rot, 0]); clutter(kit, { ...t, type: spec.type }, rand); kit.pop(); b.solids.push(boxSolid(px, pz, rot, 0.95, 0.58, 1.5));
    }
    }
    if (spec.type === 'hq') for (let i = 0; i < 6; i++) if (!spec.links.some(l => l.side === i)) { const n = sideDir(i), d = APOTHEM - 1.3; if (!b.clear(n.x * d, n.z * d, 1.2)) continue; kit.push([n.x * d, 0, n.z * d], [0, -i * Math.PI / 3 - Math.PI / 2, 0]); kit.box(4.6, 0.95, 1.1, { color: t.trim, panel: 0.6, at: [0, 0.48, 0] }, 0.12); kit.box(4.2, 0.08, 0.7, { color: '#8fdcff', glow: 1, at: [0, 1, 0.12], rot: [0.3, 0, 0] }, 0.02); kit.pop(); b.block(n.x * d, n.z * d, -i * Math.PI / 3 - Math.PI / 2, 4.6, 1.1, 1.1); }
  } else for (const [px, pz, r] of [[4.5, 8.5, 0.5], [5.5, -8, -0.6], [10, 6.5, 0.2]]) b.crates(px, pz, r);

  const spots: { kind: PropSpot['kind']; x: number; z: number; r: number; h: number }[] = [];
  if (goal) {
    const R = spec.type === 'chem' || spec.type === 'silo' ? 5.9 : 4.9; for (let i = 0; i < 3; i++) { const a = (inward + 1 + i * 2) * Math.PI / 3; spots.push({ kind: 'cooler', x: Math.cos(a) * R, z: Math.sin(a) * R, r: 0.72, h: 2.5 }); b.reserve(Math.cos(a) * R, Math.sin(a) * R, 0.9); }
  }
  if (enemy && (spec.waves.length || spec.court)) { // fuel in pairs, so that one lights the next
    for (let i = 0; i < (goal ? 5 : 3); i++) { const p = find(7, 14, 0.4); if (!p) continue; for (const s of [-0.47, 0.47]) spots.push({ kind: 'barrel', x: p.x - Math.sin(p.a) * s, z: p.z + Math.cos(p.a) * s, r: 0.4, h: 1.15 }); b.reserve(p.x, p.z, 2.6); }
  }
  const stash: Room['stash'] = [];
  // a crate has to be in reach: behind the big gear there are pockets nobody gets into
  const ground = enemy && !pad ? new NavGrid(0, 0, [...b.solids, ...spots.map(p => cylSolid(p.x, p.z, p.r, p.h))], APOTHEM, 0.55, maze ? 0.5 : 1) : null, gate = sideDir(inward);
  if (ground) for (const p of maze ? b.loose : Array.from({ length: yard ? 4 : spec.mood ? 3 : 2 }, () => { const q = find(8, 14.6, 0.5); if (q) b.reserve(q.x, q.z, 1.2); return q; })) {
    if (!p) continue; const fx = p.x - Math.cos(p.a) * 1.3, fz = p.z - Math.sin(p.a) * 1.3, end = ground.path(gate.x * 14.5, gate.z * 14.5, fx, fz).pop(); if (!end || Math.hypot(end.x - fx, end.z - fz) > 0.8) continue;
    const face = -p.a - Math.PI / 2; kit.push([p.x, 0, p.z], [0, face, 0]); kit.box(0.94, 0.42, 0.62, { color: '#1fa89a', panel: 0.6, at: [0, 0.23, 0] }, 0.07); for (const s of [-1, 1]) kit.box(0.12, 0.47, 0.67, { color: t.trim, at: [s * 0.32, 0.24, 0] }, 0.03); kit.box(0.2, 0.16, 0.06, { color: '#7dffe4', glow: 1.8, at: [0, 0.32, 0.32] }, 0.02); kit.pop();
    const hinge = new THREE.Group(), lid = new THREE.Mesh(stashLid(), inkWorld()); hinge.position.set(p.x, 0.44, p.z); hinge.rotation.y = face; lid.position.z = -0.31; lid.castShadow = true; hinge.add(lid); group.add(hinge); b.solids.push(cylSolid(p.x, p.z, 0.42, 0.6)); stash.push({ x: x + p.x, z: z + p.z, lid });
  }
  const props = spots.map((p): PropSpot => ({ kind: p.kind, solid: cylSolid(x + p.x, z + p.z, p.r, p.h) }));
  const move = (s: Solid) => ({ ...s, x: s.x + x, z: s.z + z }), solids = [...b.solids.map(move), ...walls, ...props.map(p => p.solid)], nav = new NavGrid(x, z, solids, APOTHEM, 0.55, maze ? 0.5 : 1);
  const mesh = (k: Kit, cast: boolean, skin: Skin | null = null) => { if (k.empty) return; const m = new THREE.Mesh(k.build(), laid(skin)); if (cast) thrifty(m); m.castShadow = cast; m.receiveShadow = true; group.add(m); };
  mesh(shell, false); mesh(kit, true); mesh(b.clad, false, b.skin); mesh(b.blocks, true, b.skin); mesh(deck, false, style ? bare ? style.ground : style.floor : null);
  if (pad) { group.add(lay(emblem(owner.id, 5, t.accent, 0.8), 6, 0, -Math.PI / 2), lay(label(owner.sign, owner.id === 'home' ? 1.6 : 1.1, '#eef2fb', 0.8), 2.2, 11, 0)); }
  return { machines, spec, index, open, x, z, group, solids, nav, spawns, theme: t, chest, stash, haul, props, core, ship: dock?.ship ?? null, berth: dock?.berth.map(move) ?? [], covers: b.covers.map(c => ({ ...c, x: c.x + x, z: c.z + z })).filter(c => nav.free(c.x, c.z)) };
}

/** Corridor between two rooms with a sliding door in the middle. */
export function buildDoor(a: Room, b: Room, side: number): { door: Door; solids: Solid[] } {
  const n = sideDir(side), rot = -side * Math.PI / 3 + Math.PI / 2, mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, k = new Kit(), t = a.theme, L = CORRIDOR, group = new THREE.Group(), solids: Solid[] = [];
  group.position.set(mx, 0, mz); group.rotation.y = rot;
  k.box(GATE + 1, 0.4, L + 0.2, { color: t.floor, panel: 1, at: [0, -0.2, 0] }, 0.02); k.box(GATE + 1, 0.4, L - 2, { color: t.trim, panel: 0.7, at: [0, 4.4, 0] }, 0.05);
  for (const s of [-1, 1]) { k.box(0.5, 4.4, L - 1.8, { color: t.wall, panel: 1, at: [s * (GATE / 2 + 0.25), 2.2, 0] }, 0.02); k.box(0.1, 0.12, L - 2.4, { color: t.accent, glow: 1.6, at: [s * (GATE / 2 - 0.03), 3.1, 0] }, 0.02); k.box(0.5, 4.3, 0.9, { color: t.trim, at: [s * (GATE / 2 - 0.1), 2.15, 0] }, 0.12); solids.push(boxSolid(mx - n.z * s * (GATE / 2 + 0.25), mz + n.x * s * (GATE / 2 + 0.25), rot, 0.25, L / 2, 6)); }
  k.box(GATE, 0.7, 0.9, { color: t.trim, at: [0, 3.95, 0] }, 0.12); solids.push(boxSolid(mx, mz, rot, GATE / 2, L / 2, 6, 4.2));
  const shell = new THREE.Mesh(k.build(), inkWorld()); shell.receiveShadow = true; group.add(shell);
  const leaves = [-1, 1].map(s => { const d = new Kit(); d.box(GATE / 2, 3.7, 0.4, { color: '#8e9abb', panel: 0.9, at: [0, 1.85, 0] }, 0.08); d.box(0.35, 3.7, 0.46, { color: '#ffb000', at: [s * -(GATE / 4 - 0.18), 1.85, 0] }, 0.04); for (let i = 0; i < 5; i++) d.box(0.36, 0.3, 0.48, { color: '#1c1b22', at: [s * -(GATE / 4 - 0.18), 0.4 + i * 0.75, 0], rot: [0, 0, 0.5] }, 0.02); const m = new THREE.Mesh(d.build(), inkWorld()); m.position.x = s * GATE / 4; m.castShadow = true; group.add(m); return m; });
  const lamp = lampMat(), lampMesh = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.18, 1.1), lamp); lampMesh.position.y = 3.72; group.add(lampMesh);
  const solid = boxSolid(mx, mz, rot, GATE / 2, 0.25, 4.2); solids.push(solid);
  return { door: { solid, group, leaves, lamp, a: a.index, b: b.index, open: 0, want: false, x: mx, z: mz, lampMesh }, solids };
}
