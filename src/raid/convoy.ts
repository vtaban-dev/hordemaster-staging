import * as THREE from 'three';
import { sound } from '../audio';
import { Canyon, LEDGE } from '../gfx/canyon';
import { REST, Rig } from '../gfx/characters';
import { Debris } from '../gfx/debris';
import { factionOf, type Faction } from '../gfx/factions';
import { Fx } from '../gfx/fx';
import { env, inkMaterial, motes } from '../gfx/ink';
import { Kit } from '../gfx/kit';
import type { Pipeline } from '../gfx/pipeline';
import { release } from '../gfx/release';
import { roadAt, roadYaw } from '../gfx/road';
import { swell, Water } from '../gfx/sea';
import { mix, Ship } from '../gfx/ship';
import { buggy, copter, fireboat, gunboat, OURS, outpost, raft, ram, rocket, seaMine, truck, turret, warship, type Coat, type Vehicle } from '../gfx/vehicles';
import type { Input } from '../input';
import { touch } from '../mobile';
import { RES, type Cost } from '../rules/data';
import { lookOf, type GameState } from '../rules/economy';
import { placeOf, type Approach, type RaidSpec } from '../rules/raidspec';
import { el } from '../ui/dom';
import { cap, either } from '../ui/caps';
import { icon } from '../ui/icons';
import type { Hud } from '../ui/hud';

type Kind = 'raider' | 'ram' | 'post' | 'truck' | 'copter' | 'ace' | 'mine';
type V3 = [number, number, number];
/** What the ride leaves the raid with: how whole the vehicle is, 0 to 1, and what was shot down on the way. */
export interface Arrival { hull: number; kills: number; loot: Cost }
interface Call { t: number; say?: string; foes: { kind: Kind; from: V3; to: V3; then?: V3 }[] }
/** `spots` are the places that can be hit: middle, radius, and how much more they take. */
interface Make { hp: number; share: number; pull: number; spots: { at: V3; r: number; k: number }[] }
interface Foe { kind: Kind; hp: number; full: number; v: Vehicle | null; root: THREE.Group; gunner: Rig | null; at: THREE.Vector3; to: THREE.Vector3; then: THREE.Vector3 | null; vel: THREE.Vector3; age: number; cool: number; burst: number; flash: number; dead: number; spin: number; phase: number; /** When it last fired at us, and last hit us. */ shot: number; struck: number }
/** One of ours: flies to its foe, or straight on when it was fired at nothing. */
interface Missile { mesh: THREE.Mesh; at: THREE.Vector3; vel: THREE.Vector3; foe: Foe | null; goal: THREE.Vector3; age: number }
/** Theirs. `from` is who sent it. */
interface Rocket { from: Foe; mesh: THREE.Mesh; at: THREE.Vector3; vel: THREE.Vector3; hp: number; age: number }

/** Damage a round does is 1, so health here counts rounds. */
const MAKES: Record<Kind, Make> = {
  raider: { hp: 15, share: 0.03, pull: 1.5, spots: [{ at: [0, 1.1, 0.5], r: 1.25, k: 1 }, { at: [0, 1.1, -1.4], r: 1.1, k: 1 }, { at: [0, 2.6, -1.3], r: 0.75, k: 1.6 }] },
  ram: { hp: 7, share: 0.02, pull: 1.7, spots: [{ at: [0, 1, 0.2], r: 1.25, k: 1 }] },
  post: { hp: 12, share: 0.03, pull: 0, spots: [{ at: [0, 6.2, 0], r: 1.5, k: 1 }, { at: [0, 0.8, -2.4], r: 1.3, k: 4 }] },
  truck: { hp: 105, share: 0.12, pull: 0.9, spots: [{ at: [0, 2.6, 2.5], r: 1.7, k: 0.8 }, { at: [0, 2.6, -0.6], r: 1.8, k: 1 }, { at: [0, 2.4, -3.8], r: 1.25, k: 2.2 }] },
  mine: { hp: 3, share: 0.01, pull: 0, spots: [{ at: [0, 0.7, 0], r: 1.15, k: 1 }] },
  copter: { hp: 12, share: 0.03, pull: 1.2, spots: [{ at: [0, 0, 0], r: 1.5, k: 1 }] },
  ace: { hp: 90, share: 0.12, pull: 0.9, spots: [{ at: [0, 0, 0], r: 2.3, k: 1 }] },
};
/** The three rides. Places are metres right of the road, up, and ahead of the vehicle. */
const RIDES: Record<Approach, { speed: number; time: number; height: number; script: Call[] }> = {
  buggy: { speed: 25, time: 45, height: 0, script: [
    { t: 1.6, say: 'Raiders ahead', foes: [{ kind: 'raider', from: [-4, 0, 95], to: [-4.5, 0, 24] }, { kind: 'raider', from: [4, 0, 110], to: [4.5, 0, 31] }] },
    { t: 8, say: 'Shoot the barrels', foes: [{ kind: 'post', from: [-8.8, 0, 130], to: [0, 0, 0] }] },
    { t: 12, say: 'Rams! Stop them before they hit', foes: [{ kind: 'ram', from: [-3, 0, 90], to: [-4, 0, 26] }, { kind: 'ram', from: [3, 0, 100], to: [4.5, 0, 32] }] },
    { t: 17.5, say: 'They come from behind', foes: [{ kind: 'raider', from: [-4, 0, -60], to: [-6, 0, -11], then: [-5, 0, 20] }, { kind: 'raider', from: [4, 0, -72], to: [6, 0, -14], then: [5, 0, 26] }] },
    { t: 21.5, say: 'A pack of rams. Lock your rockets', foes: [{ kind: 'ram', from: [-4, 0, 88], to: [-5, 0, 34] }, { kind: 'ram', from: [0, 0, 98], to: [0, 0, 40] }, { kind: 'ram', from: [4, 0, 92], to: [5, 0, 36] }] },
    { t: 25.5, foes: [{ kind: 'post', from: [8.8, 0, 130], to: [0, 0, 0] }] },
    { t: 28.5, say: 'Road train. Hit the fuel at its back', foes: [{ kind: 'truck', from: [0, 0, 100], to: [0, 0, 27] }] },
    { t: 35, foes: [{ kind: 'ram', from: [-4, 0, -60], to: [-6, 0, -16] }, { kind: 'raider', from: [5, 0, 100], to: [6, 0, 19] }] },
  ] },
  boat: { speed: 27, time: 46, height: 0, script: [
    { t: 1.6, say: 'Raiders on the water', foes: [{ kind: 'raider', from: [-4, 0, 100], to: [-6, 0, 25] }, { kind: 'raider', from: [4, 0, 115], to: [6, 0, 33] }] },
    { t: 7, say: 'Mines! Shoot them from afar', foes: [{ kind: 'mine', from: [-1, 0, 118], to: [0, 0, 0] }, { kind: 'mine', from: [-6.5, 0, 126], to: [0, 0, 0] }, { kind: 'mine', from: [1.6, 0, 142], to: [0, 0, 0] }, { kind: 'mine', from: [7, 0, 150], to: [0, 0, 0] }, { kind: 'mine', from: [0, 0, 170], to: [0, 0, 0] }] },
    { t: 12, say: 'Fire boats! Stop them before they hit', foes: [{ kind: 'ram', from: [-4, 0, 95], to: [-5, 0, 28] }, { kind: 'ram', from: [4, 0, 105], to: [6, 0, 35] }] },
    { t: 17, say: 'They come from behind', foes: [{ kind: 'raider', from: [-5, 0, -60], to: [-8, 0, -13], then: [-6, 0, 22] }, { kind: 'raider', from: [5, 0, -72], to: [8, 0, -16], then: [6, 0, 29] }] },
    { t: 21.5, say: 'Copters. Lock your rockets', foes: [{ kind: 'copter', from: [-9, 12, 115], to: [-8, 8, 36] }, { kind: 'copter', from: [0, 15, 105], to: [0, 11, 42] }, { kind: 'copter', from: [9, 12, 120], to: [8, 7, 32] }] },
    { t: 26, foes: [{ kind: 'post', from: [8.6, 0, 140], to: [0, 0, 0] }, { kind: 'mine', from: [-1.4, 0, 150], to: [0, 0, 0] }, { kind: 'mine', from: [1, 0, 172], to: [0, 0, 0] }] },
    { t: 29.5, say: 'Warship. Hit the fuel at its stern', foes: [{ kind: 'truck', from: [0, 0, 105], to: [0, 0, 30] }] },
    { t: 36, foes: [{ kind: 'ram', from: [-5, 0, -60], to: [-8, 0, -18] }, { kind: 'raider', from: [6, 0, 105], to: [8, 0, 21] }] },
  ] },
  gunship: { speed: 31, time: 44, height: 13, script: [
    { t: 1.6, say: 'Copters ahead', foes: [{ kind: 'copter', from: [-8, 10, 110], to: [-7, 7, 30] }, { kind: 'copter', from: [8, 6, 125], to: [8, 5, 36] }] },
    { t: 7.5, say: 'Rocket posts on the cliffs', foes: [{ kind: 'post', from: [-LEDGE, 0, 150], to: [0, 0, 0] }, { kind: 'post', from: [LEDGE, 0, 190], to: [0, 0, 0] }] },
    { t: 14, say: 'They come from behind', foes: [{ kind: 'copter', from: [-6, 12, -80], to: [-9, 7, -18], then: [-9, 6, 28] }, { kind: 'copter', from: [6, 8, -90], to: [9, 6, -20], then: [8, 8, 32] }, { kind: 'copter', from: [0, 16, -100], to: [0, 10, -26], then: [0, 11, 38] }] },
    { t: 21.5, say: 'A whole flight. Lock your rockets', foes: [{ kind: 'copter', from: [-9, 9, 115], to: [-9, 7, 42] }, { kind: 'copter', from: [0, 12, 105], to: [0, 9, 36] }, { kind: 'copter', from: [9, 9, 115], to: [9, 7, 42] }] },
    { t: 25, foes: [{ kind: 'post', from: [LEDGE, 0, 150], to: [0, 0, 0] }] },
    { t: 29, say: 'That one has armor', foes: [{ kind: 'ace', from: [0, 14, 120], to: [0, 8, 32] }] },
    { t: 34, foes: [{ kind: 'copter', from: [9, 8, 110], to: [10, 5, 24] }, { kind: 'copter', from: [-9, 8, -80], to: [-10, 6, -14] }] },
  ] },
};
/** The weather and the hour: how bright sky, sun and air are, how far one sees, and what blows by. */
const SKIES = {
  clear: { sky: 1, low: 1, sun: 3.4, tint: '#ffe2bc', hemi: 1.35, near: 60, far: 290, blow: 0 },
  storm: { sky: 0.75, low: 0.95, sun: 2.3, tint: '#ffd9a8', hemi: 1.5, near: 22, far: 150, blow: 1 },
  night: { sky: 0.3, low: 0.42, sun: 1.9, tint: '#a9c4ff', hemi: 0.95, near: 50, far: 260, blow: 0 },
  noon: { sky: 1.35, low: 1.12, sun: 3.9, tint: '#fff6e2', hemi: 1.5, near: 90, far: 380, blow: 0 },
};
const HOURS: (keyof typeof SKIES)[] = ['clear', 'night', 'storm', 'noon'];
const RATE = 14, ROUND = { bullet: 1.7, rocket: 8, ram: 15, mine: 11 }, START = 40, FINISH = 2.6;
/** The base shows itself this many metres ahead once the last foe is gone, and the vehicle stops that far from its gate. With so many foes around, the next ones wait. */
const TAIL = 260, BRAKE = 26, CROWD = 3;
/** Vehicles for one way: a new one goes on where the last one was lost, with everybody already beaten still beaten. Seconds that a new one cannot be hit. */
const LIVES = 3, SAFE = 2.5;
/** Seconds of holding the trigger until the barrels need a rest, and how fast they cool. */
const HEAT = 5, COOL = 0.55;
/** Our rockets: how many the pods hold, seconds the empty rack takes to fill up again, seconds between two locks, how far from the crosshair a foe is still caught (radians), damage, and how far the blast reaches. */
const PODS = 4, LOAD = 6, LOCK = 0.13, CATCH = 0.14, CATCH_THUMB = 0.2, WARHEAD = 17, BLAST = 6;

/** The way to a base, from behind a gun. The vehicle drives itself; everything that wants to stop it has to be shot. Everything moves in the vehicle's own frame, `at` metres right, up and ahead of it, and is laid along the winding road when it is drawn. */
export class Convoy {
  onEnd: (a: Arrival) => void = () => undefined; /** Out of vehicles: the whole way starts over. */ onLost: () => void = () => undefined; /** Vehicles left, the one they sit in included. */ lives = LIVES; /** Nothing hits a fresh vehicle until then. */ private safe = 0; t = 0; /** How far into the script it is; stands still while too many are around. */ private course = 0; /** Where the gate stands, once everybody is gone. */ private goal = Infinity; private boost = 1; private total = 0; hull = 100; kills = 0;
  private scene = new THREE.Scene(); private cam = new THREE.PerspectiveCamera(68, 1, 0.1, 420); private fx = new Fx(); /** What travels with the vehicle: flashes, tracers. */ private near = new Fx(); private debris = new Debris(); /** Beams and panels of what we drive through. */ private planks = new Debris(); private air = motes();
  private sun = new THREE.DirectionalLight('#ffe2bc', 3.4); private hemi = new THREE.HemisphereLight('#dfe8ff', '#c8a878', 1.35); private flash = new THREE.PointLight('#ffb43c', 0, 16, 1.8);
  private lamp = new THREE.PointLight('#ffd9a0', 0, 60, 1.2); private weather: (typeof SKIES)['clear']; private flip: number; private canyon: Canyon; private f: Faction; private coat: Coat; private car: Vehicle | null = null; private sea: Water | null = null; private ship: Ship | null = null; private gun = turret(OURS); /** At the gun of the buggy. In the ship they sit inside, and the gun on its roof turns by itself. */ private hero: Rig | null = null; private deck = new THREE.Group();
  private foes: Foe[] = []; private rockets: Rocket[] = []; private calls: Call[]; private s = START; private base = new THREE.Vector3(); private was = new THREE.Vector3(); private yaw = 0; private pitch = 0; private zoom = 0; private pods = PODS; /** Seconds until the empty rack is full again. */ private rack = 0; private locks: Foe[] = []; private held = false; private tick = 0; private queue: (Foe | null)[] = []; private missiles: Missile[] = []; private streak = 0; private last = -9; private marks: HTMLElement[] = []; private heat = 0; private jam = false; private cool = 0; private spin = 0; private kick = 0; private shake = 0; private hurt = 0; private over = -1; private sent = false; private tokens = 1; private loot: Cost = {}; private pool: Cost = {}; private taps = 0; private said = 0;
  private ui: HTMLElement; private $: Record<string, HTMLElement> = {}; private signs: HTMLElement[] = []; private wounds: { el: HTMLElement; from: THREE.Vector3; t: number }[] = []; private blazing = false; private ray = { o: new THREE.Vector3(), d: new THREE.Vector3() };

  constructor(private pipe: Pipeline, private input: Input, private hud: Hud, private state: GameState, readonly spec: RaidSpec, readonly how: Approach) {
    const R = RIDES[how]; this.f = factionOf(spec); this.coat = { main: this.f.paint, trim: this.f.trim, light: this.f.accent, hull: this.f.wall }; const n = placeOf(spec), lap = Math.floor(n / 4) + { buggy: 0, gunship: 2, boat: 3 }[how]; this.weather = SKIES[HOURS[lap % 4]]; this.flip = lap % 2 ? -1 : 1; this.canyon = new Canyon(this.f, START + R.speed * R.time + 26, lap, how === 'boat'); this.calls = [...R.script]; this.total = this.togo;
    for (const r of spec.rooms) for (const k of RES) if (r.loot[k]) this.pool[k] = (this.pool[k] ?? 0) + r.loot[k]!;
    this.deck.add(this.gun.root);
    if (how !== 'gunship') { this.hero = new Rig('hero', lookOf(state)); this.hero.setWeapon('BalancedMG_Mk1'); this.hero.lendHands(); this.deck.add(this.hero.root); this.car = how === 'boat' ? gunboat(OURS, false) : buggy(OURS, false); if (how === 'boat') this.scene.add((this.sea = new Water(this.f)).mesh); this.car.body.add(this.deck); this.deck.position.copy(this.car.deck); this.scene.add(this.car.root); } else { this.ship = new Ship(); this.ship.group.add(this.deck); this.deck.position.set(0.3, 4.62, 0); this.deck.rotation.y = -Math.PI / 2; this.scene.add(this.ship.group); }
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); Object.assign(this.sun.shadow.camera, { left: -26, right: 26, top: 34, bottom: -20, near: 1, far: 90 }); this.sun.shadow.normalBias = 0.05;
    this.scene.add(this.canyon.group, this.fx.group, this.near.group, this.debris.mesh, this.planks.mesh, this.air, this.sun, this.sun.target, this.hemi, this.flash, this.lamp);
    this.ui = el('div', 'drive', `<div class="way"><strong>${spec.name}</strong><div><i data-k="done"></i><b data-k="here"></b></div><small data-k="left"></small></div><p class="say" data-k="say"></p><div class="hull"><span>${{ buggy: 'Buggy', boat: 'Gunboat', gunship: 'Gunship' }[how]}<em data-k="lives"></em></span><div class="bar hp"><i data-k="lag"></i><b data-k="hull"></b><span data-k="num"></span></div></div><div class="tip" data-k="tip">${either(touch ? 'Hold the rocket button, sweep over them, let go' : '<kbd>LMB</kbd>Fire<kbd>RMB</kbd>Rockets: hold, sweep over them, let go', `${cap('r2')}Fire${cap('l2')}Rockets: hold, sweep over them, let go`)}</div><div class="pods" data-k="pods">${'<i></i>'.repeat(PODS)}</div><div class="rack"><b data-k="count"></b><div class="skill" data-k="rack">${icon('rocket')}<i></i><em></em><kbd>RMB</kbd><samp class="ifpad"><samp class="on-pad">${cap('l2')}</samp></samp></div></div>`); for (let i = 0; i < PODS; i++) { const a = el('div', 'locked', '<i></i><b></b>'); this.ui.append(a); this.marks.push(a); }
    for (const e of this.ui.querySelectorAll<HTMLElement>('[data-k]')) this.$[e.dataset.k!] = e; for (let i = 0; i < 10; i++) { const a = el('div', 'bogey', '<i></i><u><s></s></u><b></b>'); this.ui.append(a); this.signs.push(a); } for (let i = 0; i < 4; i++) { const a = el('div', 'wound', '<svg viewBox="-150 -150 300 300"><path d="M-62-104A121 121 0 0 1 62-104L50-84A97 97 0 0 0-50-84Z"/></svg>'); this.ui.append(a); this.wounds.push({ el: a, from: new THREE.Vector3(), t: -9 }); } hud.el.before(this.ui); hud.gunner(true); sound.playMusic('raid'); this.place(0); this.was.copy(this.base); this.view(1);
  }
  get speed() { return RIDES[this.how].speed * this.boost; }
  /** Foes still to beat, here and to come. Mines only lie about. */ private get togo() { const n = (all: { kind: Kind }[]) => all.filter(e => e.kind !== 'mine').length; return n(this.foes.filter(e => e.dead < 0)) + this.calls.reduce((a, c) => a + n(c.foes), 0); }
  /** How well the gunner did. */ get arrival(): Arrival { return { hull: Math.max(0, this.hull) / 100, kills: this.kills, loot: Object.fromEntries(Object.entries(this.loot).map(([k, v]) => [k, Math.round(v!)])) }; }
  private done() {
    if (this.sent) return; if (this.hull > 0) { this.sent = true; this.onEnd(this.arrival); return; } if (!this.lives) { this.sent = true; this.onLost(); return; }
    this.hull = 100; this.hurt = 0; this.over = -1; this.heat = 0; this.jam = false; this.pods = PODS; this.locks = []; this.queue = []; this.safe = this.t + SAFE; for (const r of this.rockets) { this.scene.remove(r.mesh); r.mesh.geometry.dispose(); } this.rockets = [];
    this.input.release(); this.hud.fade(false, 0.7); this.say(`Patched up. ${this.lives > 1 ? `${this.lives} left` : 'This is the last one'}`); sound.play('heal');
  }
  say(text: string) { const e = this.$.say; e.textContent = text; e.className = 'say'; void e.offsetWidth; e.className = 'say on'; this.said = 2.6; }

  /* ---------- the vehicle ---------- */
  /** From the vehicle's frame to the world. */
  private world(p: { x: number; y: number; z: number }, out = new THREE.Vector3()) { const z = this.s + p.z; return out.set(roadAt(z) - p.x, this.base.y + p.y, z); }
  private place(dt: number) {
    const t = this.t, h = RIDES[this.how].height, yaw = roadYaw(this.s), turn = roadYaw(this.s + 14) - yaw; this.base.set(roadAt(this.s), h, this.s);
    if (this.car) { const c = this.car, bump = Math.sin(t * 11) * 0.025 + Math.sin(t * 17.3) * 0.02; c.root.position.copy(this.base); c.root.rotation.y = yaw; c.body.position.y = bump + Math.abs(this.kick) * 0.01; if (this.sea) this.float(c, this.base, turn * 0.5, dt); else c.body.rotation.set(Math.sin(t * 7.1) * 0.012, 0, turn * 0.22 + Math.sin(t * 8.7) * 0.012); for (const w of c.wheels) w.rotation.x += dt * this.speed / 0.62; if (this.sea) this.spray(this.base, yaw, 1.4, dt, this.speed); else if (dt && Math.random() < 0.7) for (const s of [-1, 1]) this.fx.add({ at: { x: this.base.x + s * 1.3 - Math.sin(yaw) * 2, y: 0.25, z: this.base.z - 2 }, vel: { x: s * 1.2, y: 1 + Math.random(), z: 4 }, drag: 1.4, size: 0.3, end: 1.5 + Math.random(), life: 0.9, sprite: 'puff', color: this.f.land.dust[+(s > 0)] }); }
    else if (this.ship) { this.base.y += Math.sin(t * 0.9) * 0.7; this.ship.hover(this.base, yaw + Math.PI / 2, -turn * 1.6, t); }
    if (dt) sound.engine(this.car ? 0.7 + Math.sin(t * 0.8) * 0.2 : 0.8, 5, this.sea ? 'boat' : this.car ? 'buggy' : 'ship');
  }
  /** Lets a boat ride the swell: up and down with it, nose up at speed, and into the turn. */
  private float(v: Vehicle, p: THREE.Vector3, lean: number, dt: number) {
    const h = (z: number) => swell(p.x, p.z + z, this.t), b = v.body, k = dt ? Math.min(1, dt * 7) : 1, slap = Math.sin(this.t * 5.3 + p.x) * 0.02; b.position.y += (h(0) * 1.3 + slap - b.position.y) * k; b.rotation.x += (Math.atan2(h(-2.5) - h(2.5), 5) * 1.5 - 0.045 - b.rotation.x) * k; b.rotation.z += (lean + (swell(p.x + 1.5, p.z, this.t) - swell(p.x - 1.5, p.z, this.t)) * 0.4 - b.rotation.z) * k;
  }
  /** The water a bow throws aside, and what the motors churn up. */
  private spray(p: THREE.Vector3, yaw: number, w: number, dt: number, speed: number) {
    if (!dt) return; const s = Math.random() < 0.5 ? -1 : 1, c = Math.cos(yaw), n = Math.sin(yaw), at = (x: number, y: number, z: number) => ({ x: p.x + x * c + z * n, y, z: p.z - x * n + z * c });
    this.fx.add({ at: at(s * w * 0.8, 0.35, w * 1.2), vel: { x: s * (3 + Math.random() * 2.5) * c, y: 1.6 + Math.random() * 1.8, z: speed * 0.55 }, g: 9, size: 0.12, end: 0.5 + Math.random() * 0.4, life: 0.45, sprite: 'puff', color: '#e9f8ff' });
    if (Math.random() < 0.6) this.fx.add({ at: at(s * w * 0.4, 0.2, -w * 2.6), vel: { x: s * 0.8, y: 2 + Math.random() * 1.6, z: speed * 0.25 }, g: 8, size: 0.2, end: 0.9, life: 0.5, sprite: 'puff', color: '#f4fcff' });
  }
  /** Something heavy meets the sea. */
  private splash(at: THREE.Vector3, r: number) { for (let i = 0; i < 9; i++) { const a = i * 0.7; this.fx.add({ at: { x: at.x + Math.cos(a) * r * 0.3, y: 0.3, z: at.z + Math.sin(a) * r * 0.3 }, vel: { x: Math.cos(a) * r * 0.7, y: r * (1.6 + Math.random() * 1.6), z: Math.sin(a) * r * 0.7 + 4 }, g: 13, size: r * 0.16, end: r * 0.5, life: 0.9, sprite: 'puff', color: i % 3 ? '#f4fcff' : '#bfeaf4' }); } sound.play('splash', at.distanceTo(this.base) * 0.4, this.pan(at)); }
  /** Metres from the camera to what it turns around. */ private back = 0;
  /** Behind and beside the gunner, over the gun; or behind and above the whole ship. */
  private view(k: number) {
    const c = this.cam, cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), cp = Math.cos(this.pitch), sp = Math.sin(this.pitch), d = this.ray.d.set(sy * cp, sp, cy * cp), eye = this.deck.getWorldPosition(this.ray.o), side = this.ship ? 0 : mix(0.95, 0.6, this.zoom); eye.y += this.ship ? 4.2 : 2.15; eye.x += -cy * side; eye.z += sy * side;
    const back = this.back = this.ship ? mix(17, 14, this.zoom) : mix(3.3, 1.5, this.zoom), j = this.shake * 0.12; c.position.copy(eye).addScaledVector(d, -back); c.position.y = Math.max(c.position.y, 0.8); c.position.x += (Math.random() - 0.5) * j; c.position.y += (Math.random() - 0.5) * j; c.lookAt(this.aim.copy(eye).addScaledVector(d, 60)); c.fov = mix(68, 44, this.zoom) + this.kick * 0.6; c.aspect = innerWidth / innerHeight; c.updateProjectionMatrix(); c.updateMatrixWorld(); if (k) this.ray.o.copy(c.position);
  }
  private aim = new THREE.Vector3();

  /* ---------- those who want to stop it ---------- */
  private send(call: Call) {
    if (call.say) { this.say(call.say); sound.play('alarm', 0, 0, 1, 0, 0.5); }
    const tough = 1 + this.spec.level * 0.05;
    for (const x of call.foes) {
      const c = this.coat, air = this.how === 'gunship', wet = !!this.sea, v = x.kind === 'raider' ? wet ? gunboat(c, true) : buggy(c, true) : x.kind === 'ram' ? wet ? fireboat(c) : ram(c) : x.kind === 'truck' ? wet ? warship(c) : truck(c) : x.kind === 'mine' ? seaMine() : x.kind === 'post' ? null : copter(c, x.kind === 'ace'), root = v?.root ?? outpost(c); let gunner: Rig | null = null;
      if (x.kind === 'raider' || x.kind === 'post' || x.kind === 'truck') { gunner = new Rig(x.kind === 'truck' ? 'Flusher' : 'Grunt'); gunner.setWeapon(x.kind === 'raider' ? 'BalancedSMG_Mk1' : 'BalancedMG_Mk1'); if (v) { v.body.add(gunner.root); gunner.root.position.copy(v.deck); if (x.kind === 'truck') gunner.root.position.z = 0.6; } else { root.add(gunner.root); gunner.root.position.set(0, 5.24, 0); if (wet) root.add(raft(c)); } }
      const at = new THREE.Vector3(...x.from); at.x *= this.flip; if (x.kind === 'post' && air) { const up = this.canyon.ledge(this.s + at.z); at.y = Math.max(-2, up - 0.4) - RIDES[this.how].height; if (up < -2) { const k = new Kit(); k.tube([[-40, 6, 6], [-18, 3.6, 3.6], [-9, 4.2, 4.2], [0, 3.2, 3.2]], { color: this.f.land.rock[0] }, 8, false); const m = new THREE.Mesh(k.build(), inkMaterial(true)); root.add(m); } } const turned = (v: V3) => new THREE.Vector3(v[0] * this.flip, v[1], v[2]);
      this.foes.push({ kind: x.kind, hp: MAKES[x.kind].hp * tough, full: MAKES[x.kind].hp * tough, v, root, gunner, at, to: turned(x.to), then: x.then ? turned(x.then) : null, vel: new THREE.Vector3(), age: 0, cool: 1.2 + Math.random(), burst: 0, flash: 0, dead: -1, spin: Math.random() < 0.5 ? -1 : 1, phase: Math.random() * 6, shot: -9, struck: -9 }); this.scene.add(root);
    }
  }
  private move(e: Foe, dt: number): boolean {
    e.age += dt; e.flash = Math.max(0, e.flash - dt * 9); const air = e.kind === 'copter' || e.kind === 'ace', M = MAKES[e.kind];
    if (e.dead >= 0) { // what is left of it tumbles away behind
      e.dead += dt; e.vel.y -= 13 * dt; e.at.addScaledVector(e.vel, dt); const ground = this.sea ? -9 : -this.base.y + 0.3; if (this.sea && e.vel.y < 0 && e.at.y < 0.2 && e.spin) { this.splash(this.world(e.at), e.kind === 'truck' ? 4 : 2.6); e.spin = 0; } if (this.sea && !e.spin) { e.vel.y = Math.max(e.vel.y, -2.6); e.root.rotation.x -= dt * 0.8; } if (e.at.y < ground) { if (air && e.vel.y < -3) { this.bang(this.world(e.at), 4); e.at.y = -99; } e.at.y = Math.max(e.at.y, ground); e.vel.y = Math.abs(e.vel.y) * 0.35; } if (this.sea && !e.spin) { /* it goes under */ } else if (e.kind !== 'post') { e.root.rotation.z += e.spin * dt * 5; e.root.rotation.y += dt * 2.4; } else e.root.rotation.z += e.spin * dt * 1.1;
      this.world(e.at, e.root.position); if (Math.random() < 0.6 && e.root.position.y > -0.5) this.fx.add({ at: e.root.position, vel: { x: 0, y: 2, z: 0 }, size: 0.5, end: 1.6, life: 0.8, sprite: 'puff', color: Math.random() < 0.4 ? '#ff8a2a' : '#3a3540' }); const hit = this.through(e); if (hit) { this.smash(e, hit); return false; } return e.dead < 2.2 && e.at.y > (this.sea ? -8 : -90);
    }
    if (e.kind === 'post' || e.kind === 'mine') {
      e.at.z -= this.speed * dt * (this.over >= 0 && this.hull <= 0 ? 0.3 : 1); if (e.at.z < -70) { if (e.kind === 'post' && this.over < 0) this.calls.push({ t: 0, foes: [{ kind: 'post', from: [e.at.x * this.flip, 0, 150], to: [0, 0, 0] }] }); return false; } // a post left standing has another one further on
      if (e.kind === 'mine' && Math.abs(e.at.x) < 2.7 && Math.abs(e.at.z) < 3.4) { this.harm(ROUND.mine, this.world(e.at), e); this.fall(e, false); this.splash(this.world(e.at), 3); return true; }
    }
    else {
      if (e.then && e.age > 7) { e.to = e.then; e.then = null; }
      if (e.kind === 'ram' && e.age > 3.4) { const d = Math.hypot(e.at.x, e.at.z), k = Math.min(22, 9 + (e.age - 3.4) * 7); e.vel.x += (-e.at.x / d * k - e.vel.x) * dt * 4; e.vel.z += (-e.at.z / d * k - e.vel.z) * dt * 4; if (d < 2.9) { this.harm(ROUND.ram, this.world(e.at), e); this.fall(e, false); return true; } }
      else { const w = M.pull, sway = e.age * 0.8 + e.phase, tx = e.to.x + Math.sin(sway) * (air ? 2.4 : 1.1), ty = e.to.y + (air ? Math.sin(sway * 1.3) * 1.5 : 0), tz = e.to.z + Math.sin(sway * 0.7) * 3; e.vel.x += ((tx - e.at.x) * w * w - e.vel.x * 2 * w) * dt; e.vel.y += ((ty - e.at.y) * w * w - e.vel.y * 2 * w) * dt; e.vel.z += ((tz - e.at.z) * w * w - e.vel.z * 2 * w) * dt; e.vel.z = THREE.MathUtils.clamp(e.vel.z, -34, 34); }
      if (this.over >= 0) e.vel.z -= 22 * dt; e.at.addScaledVector(e.vel, dt); if (!air) e.at.y = 0;
    }
    const r = e.root, p = this.world(e.at, r.position), yaw = roadYaw(this.s + e.at.z), jolt = e.flash * 0.05;
    if (air) { const to = Math.atan2(this.base.x - p.x, this.base.z - p.z), near = e.at.length() < 60; r.rotation.set(near ? 0.12 : 0.3, near ? to : yaw, e.vel.x * 0.04 + jolt); e.v!.rotor!.rotation.y += dt * 26; }
    else if (e.v && this.sea) { if (e.kind !== 'mine') { r.rotation.y = yaw - Math.atan2(e.vel.x, this.speed + e.vel.z); if (e.at.length() < 110) this.spray(p, r.rotation.y, e.kind === 'truck' ? 2.4 : e.kind === 'ram' ? 0.8 : 1.4, Math.random() < 0.6 ? dt : 0, this.speed); } this.float(e.v, p, e.vel.x * -0.03 + jolt, dt); }
    else if (e.v) { r.rotation.y = yaw - Math.atan2(e.vel.x, this.speed + e.vel.z); e.v.body.position.y = Math.sin(e.age * 12 + e.phase) * 0.03; e.v.body.rotation.z = jolt + Math.sin(e.age * 8) * 0.014; for (const w of e.v.wheels) w.rotation.x += dt * (this.speed + e.vel.z) / e.v.r; if (Math.random() < 0.4) this.fx.add({ at: { x: p.x, y: 0.3, z: p.z - 2 }, vel: { x: Math.random() * 2 - 1, y: 1, z: 5 }, drag: 1.4, size: 0.35, end: 1.6, life: 0.8, sprite: 'puff', color: this.f.land.dust[0] }); }
    else { r.rotation.y = yaw; if (this.sea) r.position.y = swell(p.x, p.z, this.t); }
    if (e.gunner) { const g = e.gunner; g.root.rotation.y = Math.atan2(this.base.x - p.x, this.base.z - p.z) - r.rotation.y; g.update({ ...REST, aim: 1, crouch: 0.15, dt }); g.mat.fx.uFlashAmount.value = e.flash * 0.5; }
    if (this.over < 0) this.attack(e, dt, p); return true;
  }
  private attack(e: Foe, dt: number, p: THREE.Vector3) {
    if (e.kind === 'ram' || e.kind === 'mine' || e.at.z < -45 || e.at.z > 75) return; e.cool -= dt; if (e.cool > 0) return; const air = this.how === 'gunship', rocketeer = e.kind === 'truck' || e.kind === 'ace' || (air && e.kind === 'post');
    if (rocketeer) { if (this.rockets.length > 2) return; e.cool = e.kind === 'post' ? 3.4 : 2.3; const from = p.clone(); from.y += e.kind === 'truck' ? 4.4 : e.kind === 'post' ? 6.6 : 0; const m = rocket(); this.scene.add(m); const at = e.at.clone(); at.y += from.y - p.y; e.shot = this.t; this.rockets.push({ from: e, mesh: m, at, vel: new THREE.Vector3((Math.random() - 0.5) * 12, 7, -Math.sign(at.z) * 4), hp: 1.5, age: 0 }); sound.play('launch', p.distanceTo(this.base) * 0.5, this.pan(p), 1.15, 0, 0.7); return; }
    if (!e.burst) { if (this.tokens < 1) { e.cool = 0.3; return; } this.tokens--; e.burst = 5; }
    e.burst--; e.cool = e.burst ? 0.12 : 1.5 + Math.random() * 1.2;
    const from = e.gunner ? e.gunner.muzzleWorld(new THREE.Vector3()) : p.clone(), hit = Math.random() < 0.42, to = this.base.clone().add(new THREE.Vector3((Math.random() - 0.5) * (hit ? 1.4 : 7), hit ? 1.2 + Math.random() * 1.6 : 2 + Math.random() * 4, (Math.random() - 0.5) * 3)); this.near.tracer(from, to, '#ff5a2a', 0.07); this.near.muzzle(from, to.clone().sub(from).normalize(), 1.6, '#ff8a3c'); e.gunner?.recoil(0.5); e.shot = this.t; sound.play('enemy', p.distanceTo(this.base) * 0.4, this.pan(p));
    if (hit) { this.harm(ROUND.bullet, p, e); this.near.spark(to, '#ffd88a'); } else sound.play('flyby', 0, this.pan(p), 1, 0, 0.7);
  }
  /** `from`, in the world, is where it came from: a red arc around the crosshair points there. */
  private harm(n: number, from: THREE.Vector3, by: Foe) {
    if (this.over >= 0 || this.t < this.safe) return; by.struck = this.t; const w = this.wounds.find(x => x.t > this.t - 1 && x.from.distanceTo(from) < 9) ?? this.wounds.reduce((a, b) => b.t < a.t ? b : a); w.from.copy(from); w.t = this.t; this.hull -= n; this.hurt = Math.min(1, this.hurt + n / 14); this.shake = Math.min(1.4, this.shake + n * 0.07); this.input.rumble(0.2 + n * 0.06, 0.4, 90 + n * 14); sound.play('armor', 0, this.pan(from)); if (n > 4) { sound.play('slam'); this.bang(from.clone(), 2.4); }
    if (this.hull <= 0) { this.hull = 0; this.over = 0; this.lives--; this.say(this.lives ? this.sea ? 'The boat goes down. Hold on' : this.car ? 'The buggy is wrecked. Hold on' : 'Going down. Hold on' : 'That was the last one. Back to the start'); this.bang(this.base.clone().setY(this.base.y + 1.4), 4); sound.play('fail'); }
  }
  private bang(at: THREE.Vector3, r: number) { this.fx.explode(at, r); if (this.sea && at.y < 3) this.splash(at, r * 0.8); this.debris.burst(at, 7, [this.f.paint, this.f.wall, '#2a2f46'], 7); this.shake = Math.min(1.2, this.shake + 0.35); this.flash.position.copy(at); this.flash.intensity = 120; sound.play('blast', at.distanceTo(this.base) * 0.35, this.pan(at)); }
  /** Where our vehicle runs into a wreck, if it does. */
  private through(e: Foe): THREE.Vector3 | null {
    if (e.kind === 'mine' || e.dead < 0.25 || Math.abs(e.at.z) > 14) return null; e.root.updateMatrixWorld(true);
    const parts: [V3, number][] = e.kind === 'post' ? [[[0, 0.6, 0], this.sea ? 3 : 1.8], [[0, 2.6, 0], 1.3], [[0, 4.6, 0], 1.5], [[0, 6.4, 0], 1.7], [[0, 7.8, 0], 1.7]] : MAKES[e.kind].spots.map(s => [s.at, s.r]);
    for (const [at, r] of parts) { const p = e.root.localToWorld(new THREE.Vector3(...at)), x = p.x - this.base.x, y = p.y - this.base.y, z = p.z - this.base.z; if (Math.abs(x) < 1.4 + r && y > -1 - r * 0.5 && y < 2.6 + r && z < 3.6 + r && z > -3) return p; }
    return null;
  }
  /** Straight through it: the wreck comes apart where it stands, and the pieces go over the bow and past both sides. */
  private smash(e: Foe, at: THREE.Vector3) {
    const c = this.coat, post = e.kind === 'post', wood = '#7a4630', ahead = this.speed, throwOut = (p: THREE.Vector3) => { const side = Math.sign(p.x - this.base.x) || 1; return new THREE.Vector3(side * (3 + Math.random() * 8), 4 + Math.random() * 7, ahead * (0.55 + Math.random() * 0.75)); };
    const bits: [V3, V3, string][] = []; const add = (p: V3, size: V3, color: string) => bits.push([p, size, color]);
    if (post) {
      for (const a of [-1, 1]) for (const b of [-1, 1]) for (const y of [1.2, 3.6]) add([a * 1.4, y, b * 1.4], [2.3, 0.3, 0.3], wood); // the legs, each broken in two
      for (const s of [-1, 1]) { add([s * 0.8, 5.1, 0], [1.6, 0.26, 3], '#9aa3b8'); add([s * 1.5, 5.6, 0], [0.9, 0.14, 2.6], c.main); add([0, 5.6, s * 1.5], [2.6, 0.14, 0.9], c.main); add([s * 0.9, 7.8, 0], [1.7, 0.2, 3.3], c.hull); add([s, 6.6, s], [2, 0.14, 0.14], '#2a2f46'); add([s, 0.7, -2.3], [0.9, 0.7, 0.9], '#c8342a'); }
      if (this.sea) for (let i = -2; i <= 2; i++) add([i * 1.4, 0.6, i % 2], [1.2, 0.2, 3.4], '#8a6244');
    } else for (const s of MAKES[e.kind].spots) for (let i = 0; i < 6; i++) add([s.at[0] + (Math.random() - 0.5) * s.r, s.at[1], s.at[2] + (Math.random() - 0.5) * s.r], [0.6 + Math.random(), 0.14, 0.5 + Math.random() * 0.6], i % 3 ? i % 2 ? c.main : c.hull : '#2a2f46');
    if (e.v?.rotor) { for (let i = 0; i < 4; i++) add([Math.cos(i * 1.57) * 1.3, 1, Math.sin(i * 1.57) * 1.3], [2.4, 0.08, 0.3], '#2a2f46'); this.fx.explode(at, 3); } // blades, and what was left in the tank
    for (const [i, [p, size, color]] of bits.entries()) { const q = e.root.localToWorld(new THREE.Vector3(...p)); q.y = Math.max(q.y, 0.3); this.planks.piece(q, throwOut(q), size, color); if (i % 4 === 0) this.fx.add({ at: q, vel: { x: 0, y: 1.5, z: ahead * 0.5 }, drag: 2, size: 0.3, end: 1, life: 0.35, sprite: 'puff', color: '#c9a27c' }); }
    this.debris.burst(at, 16, [wood, c.main, '#ffd23c'], 8, { x: 0, z: ahead / 8 });
    for (let i = 0; i < 26; i++) { const a = Math.random() * 6.28, v = new THREE.Vector3(Math.cos(a), Math.sin(a) * 0.8 + 0.3, 0.2).normalize(); this.fx.add({ at, vel: { x: v.x * 13, y: v.y * 13, z: ahead + v.z * 6 }, dir: v, len: 0.8, size: 0.05, life: 0.28, g: 9, color: '#ffd23c', glow: 2.6, sprite: 'streak', add: true }); }
    this.fx.add({ at, size: 1.6, life: 0.06, sprite: 'star', color: '#fff0b0', glow: 2.4 }); if (this.sea) for (const s of [-1, 1]) this.splash(new THREE.Vector3(this.base.x + s * 2, 0.2, this.base.z + 4), 2);
    this.shake = Math.min(1.4, this.shake + (post ? 0.9 : 0.5)); this.flash.position.copy(at); this.flash.intensity = 90; this.input.rumble(0.7, 0.5, 220); sound.play('crack', 0, this.pan(at), 0.8); sound.play('slam', 0, this.pan(at), 1.1); if (this.sea) sound.play('splash', 0, this.pan(at));
  }
  private fall(e: Foe, mine: boolean) {
    const air = e.kind === 'copter' || e.kind === 'ace', T = 1 + e.at.z / 60; e.dead = 0; e.vel.set(e.spin * 3, 6, -this.speed * (air ? 0.35 : 0.7));
    if (air && e.at.z > 12 && e.at.z < 60 && Math.random() < 0.4) e.vel.set(-e.at.x / T, (3.4 - e.at.y) / T + 6.5 * T, (3 - e.at.z) / T); // some of them come down right in our way
    this.bang(this.world(e.at).setY(this.world(e.at).y + 1.2), e.kind === 'truck' || e.kind === 'ace' ? 6.5 : 3.6); if (e.kind === 'truck' || e.kind === 'ace') for (let i = 0; i < 4; i++) this.fx.explode(this.world(e.at).add(new THREE.Vector3(Math.random() * 6 - 3, 1 + Math.random() * 3, Math.random() * 8 - 4)), 3);
    if (e.kind === 'mine') for (const x of [...this.foes]) if (x.dead < 0 && x.at.distanceTo(e.at) < 9) { x.hp -= 12; x.flash = 1; if (x.hp <= 0) this.fall(x, mine); } // whoever is beside a mine goes with it
    if (!mine) return; this.kills++; this.streak = this.t - this.last < 1.3 ? this.streak + 1 : 1; this.last = this.t; if (this.streak === 3) this.say('Three at once'); if (this.streak === 4) this.say('All of them'); this.hud.mark('kill'); sound.play('kill'); sound.play('collect'); for (const k of RES) if (this.pool[k]) this.loot[k] = (this.loot[k] ?? 0) + this.pool[k]! * MAKES[e.kind].share;
  }

  /* ---------- the gun ---------- */
  /** What a round along the crosshair meets. `more` widens everything, for thumbs. */
  private meets(more: number) {
    const { o, d } = this.ray, v = new THREE.Vector3(), c = new THREE.Vector3(); let best: { e: Foe | Rocket; t: number; k: number } | null = null;
    const test = (e: Foe | Rocket, r: number, k: number) => { v.copy(c).sub(o); const t = v.dot(d); if (t < this.back + 1 || t > 170) return; const off = v.addScaledVector(d, -t).length(); if (off < r + more * Math.min(1, t / 25) && (!best || t < best.t)) best = { e, t, k }; };
    for (const e of this.foes) if (e.dead < 0) for (const s of MAKES[e.kind].spots) test(e, s.r, (c.set(...s.at).applyAxisAngle(UP, e.root.rotation.y).add(e.root.position), s.k)); for (const r of this.rockets) { c.copy(r.mesh.position); test(r, 0.95, 1); }
    return best as { e: Foe | Rocket; t: number; k: number } | null;
  }
  private shoot(dt: number, aimed: ReturnType<Convoy['meets']>) {
    const i = this.input, auto = touch && !i.pad && !!this.state.settings.autoFire && !!aimed, on = (i.buttons.has(0) || auto) && !this.jam && this.over < 0; this.cool -= dt; if (this.blazing && !on) sound.play('cannonend'); this.blazing = on && (this.blazing || this.heat > 0.06); this.spin += ((on ? 34 : 0) - this.spin) * Math.min(1, dt * 7); this.gun.barrels.rotation.z += this.spin * dt;
    this.heat = THREE.MathUtils.clamp(this.heat + (on ? dt / HEAT : -dt * COOL), 0, 1); if (this.heat >= 1) { this.jam = true; sound.play('empty'); } if (this.jam && this.heat < 0.25) this.jam = false;
    if (!on || this.cool > 0) return; this.cool = Math.max(0, this.cool) + 1 / RATE; if (!touch) i.clicked.clear();
    const tip = this.gun.barrels.localToWorld(this.gun.tip.clone()), { o, d } = this.ray, ground = d.y < 0 && this.how !== 'gunship' ? Math.min(150, -o.y / d.y) : 150, far = aimed ? aimed.t : ground, at = o.clone().addScaledVector(d, far).add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(0.012 * far));
    this.near.tracer(tip, at, '#ffd88a', 0.055); this.near.muzzle(tip, d, 1.5); this.flash.position.copy(tip); this.flash.intensity = Math.max(this.flash.intensity, 30); this.kick = 1; this.shake = Math.max(this.shake, 0.16); if (this.taps % 2) this.input.rumble(0.14, 0.4, 60); this.hero?.recoil(0.25); if (this.taps++ % 2 === 0) sound.play('cannon');
    if (aimed) { this.near.spark(at, '#ffd88a'); const e = aimed.e; e.hp -= aimed.k; if ('kind' in e) { e.flash = 1; if (e.hp <= 0) this.fall(e, true); else this.hud.mark(aimed.k > 1.2 ? 'head' : 'hit'); if (this.taps % 3 === 0) sound.play('hit'); } } else if (far < 149) { if (this.sea) this.fx.add({ at, vel: { x: 0, y: 3.4, z: this.speed * 0.3 }, g: 9, size: 0.14, end: 0.55, life: 0.4, sprite: 'puff', color: '#eefaff' }); else this.fx.spark(at, this.f.land.dust[0]); }
  }
  /** The middle of a foe in the world. */
  private heart(e: Foe, out = new THREE.Vector3()) { return out.copy(e.root.position).setY(e.root.position.y + (e.kind === 'post' ? 6 : e.kind === 'truck' ? 2.4 : e.kind === 'mine' ? 0.6 : e.v?.rotor ? 0 : 1.2)); }
  /** Held, the crosshair collects foes; let go, a rocket leaves for each of them. A quick tap sends one straight on. The big ones can take several. */
  private salvo(dt: number, aimed: ReturnType<Convoy['meets']>) {
    const hold = this.input.buttons.has(2) && this.over < 0; this.tick -= dt; if (!this.pods && (this.rack -= dt) <= 0) { this.pods = PODS; sound.play('loaded'); } this.locks = this.locks.filter(e => e.dead < 0);
    const free = this.pods - this.queue.length;
    if (hold && !this.held && free < 1) sound.play('empty');
    if (hold && this.tick <= 0 && this.locks.length < free) {
      const v = new THREE.Vector3(); let best: Foe | null = null, near = touch || this.input.pad ? CATCH_THUMB : CATCH; for (const e of this.foes) { if (e.dead >= 0 || (this.locks.includes(e) && e.kind !== 'truck' && e.kind !== 'ace') || this.missiles.some(m => m.foe === e && MAKES[e.kind].hp < 30)) continue; this.heart(e, v).sub(this.ray.o); const d = v.length(), a = v.angleTo(this.ray.d) - 1.5 / d + (this.locks.includes(e) ? 0.05 : 0); if (d < 150 && a < near) { near = a; best = e; } }
      if (best) { this.locks.push(best); this.tick = LOCK; sound.play('ping', 0, 0, 1.2 + this.locks.length * 0.18); }
    }
    if (!hold && this.held && this.over < 0) { if (this.locks.length) this.queue.push(...this.locks); else if (free > 0) this.queue.push(aimed && 'kind' in aimed.e ? aimed.e : null); this.locks = []; this.tick = 0; }
    this.held = hold; if (!this.queue.length || this.tick > 0) return; this.tick = 0.1; this.launch(this.queue.shift()!);
  }
  private launch(foe: Foe | null) {
    if (!--this.pods) this.rack = LOAD; const side = this.missiles.length % 2 ? 1 : -1, from = this.gun.barrels.localToWorld(new THREE.Vector3(side * 0.88, 0.2, 0.7)), d = this.ray.d, mesh = rocket(); mesh.scale.setScalar(1.25); this.scene.add(mesh); mesh.position.copy(from);
    const z = from.z - this.s, at = new THREE.Vector3(roadAt(from.z) - from.x, from.y - this.base.y, z), way = new THREE.Vector3(-d.x, d.y, d.z), vel = way.clone().multiplyScalar(24).add(new THREE.Vector3((Math.random() - 0.5) * 22, 9 + Math.random() * 9, 0)); // a little fan before they turn in
    this.missiles.push({ mesh, at, vel, foe, goal: at.clone().addScaledVector(way, 95), age: 0 }); this.near.muzzle(from, d, 2.4, '#ff8a3c'); for (let i = 0; i < 3; i++) this.near.add({ at: from, vel: { x: -d.x * 6 + Math.random() * 3 - 1.5, y: 1 + Math.random() * 2, z: -d.z * 6 }, drag: 2, size: 0.16, end: 0.45, life: 0.3, sprite: 'puff', color: '#e8e2d8' }); this.shake = Math.max(this.shake, 0.5); this.input.rumble(0.7, 0.6, 160); this.kick = 1; this.hero?.recoil(0.7); sound.play('launch'); sound.play('whoosh', 0, 0, 1.5, 0, 0.6);
  }
  private home(m: Missile, dt: number): boolean {
    m.age += dt; if (m.foe && m.foe.dead >= 0) m.foe = this.foes.filter(e => e.dead < 0 && e.at.distanceTo(m.at) < 40).sort((a, b) => a.at.distanceTo(m.at) - b.at.distanceTo(m.at))[0] ?? null;
    const e = m.foe; if (e) { m.goal.copy(e.at); m.goal.y += this.heart(e).y - e.root.position.y; } const to = m.goal.clone().sub(m.at), d = to.length(), fast = Math.min(105, 34 + m.age * 90); m.vel.lerp(to.normalize().multiplyScalar(fast), Math.min(1, dt * (m.age < 0.16 ? 1.5 : 7 + m.age * 7)));
    const step = m.vel.length() * dt, was = m.mesh.position.clone(), low = this.how !== 'gunship' && m.at.y < 0.2; m.at.addScaledVector(m.vel, dt); this.world(m.at, m.mesh.position); m.mesh.lookAt(this.world(m.at.clone().addScaledVector(m.vel, 0.05)));
    const far = m.at.length(), thin = this.ship ? 1 : Math.min(1, far / 30); if (far > 4) for (let i = 0; i < 2; i++) this.fx.add({ at: was.clone().lerp(m.mesh.position, i / 2), vel: { x: 0, y: 0, z: this.speed * 0.9 } /* travels along, or the road would carry it right into the camera */, size: 0.1 + 0.14 * thin, end: 0.2 + 0.55 * thin, life: 0.45, sprite: 'puff', color: '#f2ece0' }); this.fx.add({ at: m.mesh.position, size: 0.4, life: 0.06, color: '#ffb43c', glow: 2.4, add: true });
    if (d > step + 1.6 && m.age < 3 && !low) return true;
    const at = m.mesh.position.clone(), tough = 1 + this.spec.level * 0.05; this.bang(at, 3.2); for (const x of [...this.foes]) { if (x.dead >= 0) continue; const near = this.heart(x).distanceTo(at), n = x === e ? WARHEAD : near < BLAST ? WARHEAD * 0.5 : 0; if (!n) continue; x.hp -= n * tough; x.flash = 1; if (x.hp <= 0) this.fall(x, true); else this.hud.mark('head'); } for (const r of this.rockets) if (r.mesh.position.distanceTo(at) < BLAST) r.hp = 0;
    this.scene.remove(m.mesh); m.mesh.geometry.dispose(); return false;
  }
  private fly(r: Rocket, dt: number): boolean {
    r.age += dt; const goal = new THREE.Vector3(0, this.how === 'gunship' ? 3 : 1.6, 0).sub(r.at), d = goal.length(), k = Math.min(1, Math.max(0, r.age - 0.35)); r.vel.lerp(goal.normalize().multiplyScalar(15), Math.min(1, dt * 2.6 * k)); r.at.addScaledVector(r.vel, dt); const was = r.mesh.position.clone(); this.world(r.at, r.mesh.position); r.mesh.lookAt(r.mesh.position.clone().add(this.world(r.at.clone().addScaledVector(r.vel, 0.1)).sub(r.mesh.position)));
    this.fx.add({ at: was.lengthSq() ? was : r.mesh.position, size: 0.22, end: 0.6, life: 0.7, sprite: 'puff', color: '#d8d2c8' }); this.fx.add({ at: r.mesh.position, size: 0.28, life: 0.05, color: '#ff8a2a', glow: 2, add: true });
    if (r.hp > 0 && d > 2.4 && r.age < 12) return true; if (r.hp <= 0) this.bang(r.mesh.position.clone(), 1.8); else this.harm(ROUND.rocket, r.mesh.position, r.from); this.scene.remove(r.mesh); r.mesh.geometry.dispose(); return false;
  }

  update(dt: number) {
    const i = this.input; this.t += dt; this.s += this.speed * dt * (this.over >= 0 && this.hull <= 0 ? Math.max(0.15, 1 - this.over * 0.5) : 1); sound.space('open'); sound.heat(true);
    if (this.foes.filter(e => e.dead < 0 && e.kind !== 'mine').length < CROWD) this.course += dt; const next = this.calls.findIndex(c => this.course >= c.t); if (next >= 0) this.send(this.calls.splice(next, 1)[0]);
    if (this.goal === Infinity && this.over < 0 && !this.togo) { this.goal = this.s + TAIL; this.canyon.finish(this.goal); this.say('All clear. Full speed ahead'); sound.play('clear'); } if (this.goal < Infinity) this.boost += (1.35 - this.boost) * Math.min(1, dt * 1.5);
    if (this.over < 0 && this.s > this.goal - BRAKE - this.speed * FINISH) { this.over = 0; if (this.hull > 0) { this.say(this.sea ? 'There is their harbour. Hold on' : this.car ? 'There is the gate. Hold on' : 'There is their base'); sound.play('clear'); } }
    if (this.over >= 0) { this.over += dt; if (this.over > FINISH - 0.35) this.done(); }
    this.zoom += ((i.buttons.has(2) ? 0.3 : 0) - this.zoom) * Math.min(1, dt * 11); const sens = 0.0021 * this.state.settings.sensitivity * (this.cam.fov / 68); this.yaw -= i.dx * sens; this.pitch = THREE.MathUtils.clamp(this.pitch - i.dy * sens, -0.75, 0.85);
    if (this.over >= 0 && this.goal < Infinity) { const k = Math.min(1, dt * 2.6), to = roadYaw(this.s) - this.yaw; this.yaw += Math.atan2(Math.sin(to), Math.cos(to)) * k; this.pitch += ((this.ship ? -0.12 : 0) - this.pitch) * k; } // wherever the last foe was, the eyes end up on the gate
    this.place(dt); this.canyon.update(this.s); const go = this.base.clone().sub(this.was); this.was.copy(this.base); this.near.carry(go); this.tokens = Math.min(2, this.tokens + dt * (0.55 + Math.min(0.35, this.spec.level * 0.03)));
    this.foes = this.foes.filter(e => { if (this.move(e, dt)) return true; this.scene.remove(e.root); e.gunner?.dispose(); release(e.root); return false; }); this.rockets = this.rockets.filter(r => this.fly(r, dt)); this.missiles = this.missiles.filter(m => this.home(m, dt));
    if (this.sea) this.sea.update(this.base.x, this.s, this.t, [{ x: 0, z: this.s, w: 1.7, k: 1 }, ...this.foes.filter(e => e.dead < 0 && (e.kind === 'raider' || e.kind === 'ram' || e.kind === 'truck')).map(e => ({ x: -e.at.x, z: this.s + e.at.z, w: e.kind === 'truck' ? 2.8 : e.kind === 'ram' ? 0.9 : 1.6, k: 0.9 }))]);
    // the gun points where the crosshair does
    const heading = roadYaw(this.s), turn = this.yaw - heading; this.gun.turn.rotation.y = turn; this.gun.tilt.rotation.x = -this.pitch * 0.92; this.gun.tilt.position.z = 0.86 - this.kick * 0.05; if (this.hero) this.hero.root.rotation.y = turn; this.hero?.update({ ...REST, aim: 1, crouch: 0.12, pitch: -this.pitch, dt }); this.kick = Math.max(0, this.kick - dt * 12); this.shake *= Math.exp(-dt * 5); this.hurt *= Math.exp(-dt * 3); this.flash.intensity *= Math.exp(-dt * 16);
    (this.car?.root ?? this.ship!.group).updateMatrixWorld(true); this.view(1); const thumb = touch || i.pad; let aimed = this.meets(thumb ? 0.8 : 0.15);
    if (thumb && this.over < 0) { const near = aimed ?? this.meets(3.2); if (near && (!i.pad || (this.state.settings.aimAssist ?? true))) this.help(near.e, i.pad ? dt * 0.7 : dt); aimed ??= null; } this.shoot(dt, aimed); this.salvo(dt, aimed);
    if (this.weather.blow && !this.canyon.dark(this.s)) { const snow = this.f.id === 'mecha', c = this.cam.position; for (let j = 0; j < 2; j++) this.fx.add({ at: { x: c.x + (Math.random() - 0.5) * 34, y: c.y + Math.random() * 12 - 3, z: c.z + 6 + Math.random() * 40 }, vel: { x: -9 * this.flip, y: -2.5, z: -6 }, size: snow ? 0.07 : 0.05, end: 0.05, life: 1.3, color: snow ? '#ffffff' : this.f.land.dust[j], glow: snow ? 0.8 : 0.3 }); }
    this.fx.update(dt); this.near.update(dt); this.debris.update(dt); this.planks.update(dt); this.meters(dt);
  }
  /** A thumb gets a little pull towards what it is almost on. */
  private help(e: Foe | Rocket, dt: number) { const p = ('kind' in e ? e.root.position.clone().setY(e.root.position.y + (e.kind === 'post' ? 6 : 1.2)) : e.mesh.position.clone()).sub(this.ray.o), yaw = Math.atan2(p.x, p.z) - this.yaw, pitch = Math.atan2(p.y, Math.hypot(p.x, p.z)) - this.pitch, k = Math.min(1, dt * 3.2); this.yaw += Math.atan2(Math.sin(yaw), Math.cos(yaw)) * k; this.pitch += pitch * k; }
  private meters(dt: number) {
    const W = innerWidth, H = innerHeight, left = this.togo, home = this.goal < Infinity, far = Math.max(0, this.goal - BRAKE - this.s), k = home ? 1 - far / (TAIL - BRAKE) * 0.15 : (1 - left / this.total) * 0.85, $ = this.$; $.done.style.transform = `scaleX(${k})`; $.here.style.left = `${k * 100}%`; $.left.textContent = home ? `${Math.ceil(far / 10) * 10} m` : `${left} left`; const h = `scaleX(${this.hull / 100})`; $.hull.style.transform = h; $.lag.style.transform = h; $.num.textContent = String(Math.ceil(this.hull)); if ($.lives.childElementCount !== LIVES) $.lives.innerHTML = `<i>${icon('heal')}</i>`.repeat(LIVES); [...$.lives.children].forEach((e, i) => e.classList.toggle('on', i < this.lives)); if (this.said > 0 && (this.said -= dt) <= 0) $.say.className = 'say'; $.tip.classList.toggle('off', this.t > 9);
    [...$.pods.children].forEach((e, i) => (e as HTMLElement).style.setProperty('--k', String(this.pods ? +(i < this.pods) : THREE.MathUtils.clamp((1 - this.rack / LOAD) * PODS - i, 0, 1)))); const wait = this.pods ? 0 : Math.max(0, this.rack), sum = this.pods ? String(this.pods) : '', secs = wait ? String(Math.ceil(wait)) : '', face = $.rack.querySelector('em')!; if ($.count.textContent !== sum) $.count.textContent = sum; if (face.textContent !== secs) face.textContent = secs; $.rack.querySelector<HTMLElement>(':scope > i')!.style.transform = `scaleY(${wait / LOAD})`; $.rack.classList.toggle('ready', !wait); $.rack.classList.toggle('held', this.held); $.pods.className = `pods${this.held ? ' held' : ''}${this.pods ? '' : ' loading'}`; this.hud.el.classList.toggle('reloading', !this.pods); this.hud.el.style.setProperty('--load', `${this.pods ? 360 : (1 - this.rack / LOAD) * 360}deg`);
    const aimedAt = [...new Set([...this.locks, ...this.missiles.map(m => m.foe)])].filter((e): e is Foe => !!e && e.dead < 0), at = new THREE.Vector3(); this.marks.forEach((m, i) => { const e = aimedAt[i]; if (e) this.heart(e, at).project(this.cam); const on = !!e && at.z < 1; m.className = on ? 'locked on' : 'locked'; if (!on) return; m.style.left = `${(at.x + 1) * 50}%`; m.style.top = `${(1 - at.y) * 50}%`; const n = this.locks.filter(x => x === e).length; m.lastElementChild!.textContent = n > 1 ? String(n) : ''; });
    const cross = this.hud.el.querySelector<HTMLElement>('.cross')!; cross.style.setProperty('--s', `${12 + this.kick * 5}px`); cross.style.setProperty('--r', `${this.heat * 360}deg`); this.hud.el.classList.toggle('hot', this.jam);
    this.point(W, H);
  }
  /** Where something lies as the camera sees it: right, up, and `z` below 0 when it is in front. What is behind counts as further down, so its arrow sits at the lower rim. */
  private seen(p: THREE.Vector3, out = new THREE.Vector3()) { out.copy(p).applyMatrix4(this.cam.matrixWorldInverse); if (out.z > 0) out.y -= out.z; return out; }
  private pan(p: THREE.Vector3) { const v = this.seen(p); return v.x / (Math.hypot(v.x, v.z) + 6); }
  /** Corners and a health bar around every foe in sight, an arrow at the rim with the metres for every one out of sight, and arcs where the last hits came from. */
  private point(W: number, H: number) {
    const v = new THREE.Vector3(), hw = W / 2 - (touch ? 275 : 90), hh = H / 2 - (touch ? 80 : 135); let n = 0;
    for (const e of [...this.rockets, ...this.foes]) {
      const foe = 'kind' in e ? e : null; if (n >= this.signs.length) break; if (foe && (foe.dead >= 0 || foe.at.z < -75 || foe.at.z > 125 || ((foe.kind === 'post' || foe.kind === 'mine') && foe.at.z < 0))) continue;
      const p = foe ? this.heart(foe) : (e as Rocket).mesh.position, d = p.distanceTo(this.base), sign = this.signs[n]; v.copy(p).project(this.cam); const out = v.z > 1 || Math.abs(v.x) > 0.97 || Math.abs(v.y) > 0.97, hot = !foe || (foe.kind === 'ram' && d < 40) || (foe.kind === 'mine' && d < 60 && Math.abs(foe.at.x) < 2.7), angry = !!foe && this.t - foe.shot < 0.5;
      if (!out && foe && d > 110) continue; n++; if (foe) sign.style.setProperty('--hp', String(Math.max(0, foe.hp / foe.full))); sign.className = `bogey ${out ? 'out' : 'in'}${foe ? ' foe' : ''}${foe && this.locks.includes(foe) ? ' caught' : ''}${hot ? ' hot' : ''}${angry ? ' angry' : ''}${foe && this.t - foe.struck < 0.35 ? ' struck' : ''}`;
      if (!out) { sign.style.transform = `translate(${(v.x + 1) * W / 2}px, ${(1 - v.y) * H / 2}px)`; const s = foe ? Math.max(...MAKES[foe.kind].spots.map(q => q.r)) * (foe.kind === 'truck' ? 1.6 : 1.25) : 0.8; sign.style.setProperty('--s', `${THREE.MathUtils.clamp(s * H / (2 * Math.tan(this.cam.fov * Math.PI / 360) * p.distanceTo(this.cam.position)), 15, 110)}px`); continue; }
      this.seen(p, v); const k = Math.min(hw / Math.max(0.01, Math.abs(v.x)), hh / Math.max(0.01, Math.abs(v.y))); sign.style.transform = `translate(${W / 2 + v.x * k}px, ${H / 2 - v.y * k}px)`; sign.style.setProperty('--a', `${Math.atan2(v.x, v.y)}rad`); sign.style.setProperty('--s', String(THREE.MathUtils.clamp(1.3 - d / 110, 0.75, 1.2))); sign.lastElementChild!.textContent = `${Math.round(d)} m`;
    }
    for (; n < this.signs.length; n++) this.signs[n].className = 'bogey';
    for (const w of this.wounds) { const a = 1 - (this.t - w.t) / 1.1; w.el.style.opacity = String(Math.max(0, a)); if (a <= 0) continue; this.seen(w.from, v); w.el.style.transform = `rotate(${Math.atan2(v.x, v.y)}rad) scale(${1 + Math.max(0, a - 0.85) * 1.6})`; }
  }
  render(dt: number) {
    const u = this.pipe.look.uniforms, land = this.f.land, b = this.base, w = this.weather, cave = this.canyon.dark(this.s), day = 1 - cave, dim = Math.max(cave, w.sky < 0.5 ? 0.7 : 0); this.sun.color.set(w.tint); this.sun.intensity = w.sun * (0.22 + day * 0.78); this.hemi.intensity = w.hemi * (0.55 + day * 0.45); this.lamp.position.set(roadAt(b.z + 11), b.y + 4, b.z + 11); this.lamp.intensity = dim * 110;
    this.sun.position.set(b.x - 14, b.y + 34, b.z - 8); this.sun.target.position.set(b.x, b.y, b.z + 9); this.air.position.set(b.x, b.y, b.z); (this.air.material as THREE.ShaderMaterial).uniforms.uTime.value = this.t;
    env.uEnvAccent.value.set(this.f.accent); env.uEnvLamp.value.set('#ffe6c4'); env.uEnvSky.value.set('#6b9eff').lerp(new THREE.Color(land.skyLow), 0.4).multiplyScalar(Math.min(1, w.low) * (0.4 + day * 0.6)); env.uEnvGround.value.set(land.bounce); u.uFog.value.set(land.fog).multiplyScalar(w.low).lerp(CAVE, cave * 0.75); u.uFogNear.value = w.near * (1 - cave * 0.4); u.uFogFar.value = w.far * (1 - cave * 0.35); this.canyon.reach.value = Math.min(1, (w.near + (w.far - w.near) * 0.5) / 250); u.uFine.value = 1; u.uAiry.value = 0; u.uFogMax.value = 0.9; u.uSkyTop.value.set(land.skyTop).multiplyScalar(w.sky); u.uSkyLow.value.set(land.skyLow).multiplyScalar(w.low); u.uHurt.value = this.hurt * 0.5; this.sea?.light(u.uSkyLow.value, 0.35 + Math.min(1, w.low) * 0.65); this.pipe.render(this.scene, this.cam, dt);
  }
  dispose() { this.ui.remove(); this.hud.gunner(false); this.pipe.look.uniforms.uHurt.value = 0; this.fx.clear(); this.near.clear(); for (const e of this.foes) e.gunner?.dispose(); this.hero?.dispose(); release(this.scene); }
}
const UP = new THREE.Vector3(0, 1, 0), CAVE = new THREE.Color('#4a3a52');
