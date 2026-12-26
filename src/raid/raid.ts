import * as THREE from 'three';
import { sound, type Sfx } from '../audio';
import { Arms } from '../gfx/arms';
import { release } from '../gfx/release';
import { REST, Rig, type Pose } from '../gfx/characters';
import { Debris } from '../gfx/debris';
import { Fx } from '../gfx/fx';
import { beamMaterial, INFO_OUT, inkMaterial, env, motes } from '../gfx/ink';
import { Kit } from '../gfx/kit';
import { factionOf, stronghold, type Faction } from '../gfx/factions';
import { touch } from '../mobile';
import { Haul } from '../gfx/haul';
import { Terminal } from '../gfx/terminal';
import { desert } from '../gfx/outdoors';
import type { Pipeline } from '../gfx/pipeline';
import { APOTHEM, buildDoor, buildRoom, sideDir, type Door, type Room } from '../gfx/rooms';
import { weaponMesh } from '../gfx/weapons';
import type { Input } from '../input';
import { SKILL_KEYS, USE } from '../keys';
import { damageTaken, playerDR } from '../rules/combat';
import { GUARD_ROLES, isFlyer, isKin, mutant, RES, SKILLS, SKILL_IDS, T, type Cost, type Res, type Role, type SkillId, type WeaponClass } from '../rules/data';
import type { Gear } from '../rules/armor';
import { BOSSES, type AirId, type BossDef } from '../rules/bosses';
import { armorAt, gear, lookOf, maxHealth, maxStamina, playerLevel, VIEWS, type GameState, type RaidResult, type View } from '../rules/economy';
import { forged, itemName, POWERS, prizes, rarityColor, rollWeapon, stats, type WeaponItem } from '../rules/loot';
import { goldShare, atHome, winGold, type RaidSpec } from '../rules/raidspec';
import { bite, NIGHT_BOSSES, crowd, toughness } from '../rules/night';
import { Coach } from './coach';
import { TeamFight } from './match';
import { NightShift } from './night';
import { count, offer, STREAK, streakStep, type Boost, type BoostId } from '../rules/boosts';
import type { Hud } from '../ui/hud';
import { Enemy, type Foe } from './enemy';
import { Air } from './air';
import { Flyer } from './flyer';
import { Entrance } from './entrance';
import type { Powers } from './powers';
import { SPECIAL_IDS, SPECIALS, type SpecialId } from '../rules/specials';
import type { Arrival } from './convoy';
import { DROP, Flight, LIFTOFF } from './flight';
import { Mine, Shield } from './gadgets';
import { Sirens } from '../gfx/siren';
import { noise, post, prey } from './patrol';
import { char, jobOf, Prop } from './props';
import { groundAt, pushOut, rayCapsule, raySphere, rayWorld, sees, stride, type Solid } from './world';

const P = T.player, R = T.raid, S = T.skills;
export const RES_COLOR: Record<Res | 'gold', string> = { metal: '#ff8a1f', machinery: '#ffd23c', chemical: '#5dff3b', mineral: '#39c8ff', gold: '#ffe27a' };
/** Pitch of the shot by build: big ones bark lower. */
const VOICE: Record<string, number> = { Brute: 0.84, Heavy: 0.9, Extended: 0.97, Auto: 1.03, Rapid: 1.07, Light: 1.1 };
const GUN_SFX: Record<WeaponClass, Sfx> = { Pistol: 'pistol', SMG: 'smg', Shotgun: 'shotgun', 'Assault Rifle': 'ar', Rifle: 'rifle', 'Machine Gun': 'mg' };
const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-dt * k));

export interface Shot { /** What is seen of it, if it is more than a streak. */ mesh?: THREE.Object3D; at: THREE.Vector3; dir: THREE.Vector3; speed: number; damage: number; meta: number; color: string; size: number; splash: number; gravity: number; /** Smokes on its way and goes off with a small bang. */ rocket?: boolean }
interface Live extends Shot { age: number; kind: 'enemy' | 'ally' | 'grenade' | 'fire' }
export interface Slot { item: WeaponItem; w: ReturnType<typeof stats>; ammo: number; reserve: number; /** Thrown away, and the next one is not out yet. */ thrown?: boolean }
interface Orb { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; res: Res | 'gold' | 'ammo'; amount: number; home: boolean }
export interface Drop { item: WeaponItem; x: number; z: number; group: THREE.Group; beam: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; age: number }
/** One thing to do: `verb` goes on its marker in the world. */
export interface Step { id: string; verb: string; text: string; count: string; how: string; at: number; of: number }
type Find = 'res' | 'ammo' | 'gold' | 'part';
/** Gun parts in a base; together they are a gun. */
const PARTS = 3;
export interface RoomState { room: Room; state: 'idle' | 'fight' | 'clear'; wave: number; queue: { role: Role; level: number }[]; next: number; looted: boolean; seen: boolean; props: Prop[]; /** What is in each small crate, null once it is open. */ stash: (Find | null)[]; /** The room's job is done, or it has none. */ done: boolean; /** Seconds until the machine blows, or -1. */ overload: number; /** Help the mutants can still call while the job is open. */ help: number; /** The red lamps of a room with a crew, and seconds until the alarm stops by itself. */ sirens: Sirens | null; alarm: number }

const PLATES: Record<Role, string[]> = { Grunt: ['#5f7a4a', '#8792b0', '#3a4058'], Flusher: ['#a8323a', '#5c6474', '#2a2f3e'], Support: ['#dfe5f2', '#3f9a6a', '#4a5470'], Sniper: ['#8a6a3a', '#4a5470', '#c9b27a'], Shield: ['#e8591c', '#5c6882', '#77829c'], Bomber: ['#ffc21a', '#262a3a', '#d92f2a'], Splitter: ['#e8457a', '#6b5a8c', '#5fa3ab'], Imp: ['#e8457a', '#e8e2d2', '#6b5a8c'], Tanker: ['#d8c53a', '#4f6f66', '#8dff4a'], Dealer: ['#8c1c38', '#f4ecdc', '#e8ac24'], Shark: ['#4f7fa8', '#eef4f8', '#c81e3a'], Canary: ['#ffd12e', '#e8591c', '#fff0a8'], Intern: ['#e8edf6', '#e8202e', '#39425e'], Jelly: ['#3fe0f0', '#8a5cff', '#d8fbff'], Coil: ['#e08a3a', '#7d4dff', '#8b97b4'], Cage: ['#e8591c', '#8b97b4', '#1a2034'], Boss: ['#ff8a1f', '#5c6474', '#ffd23c'] };
/** What runs out of it, if anything does. */
const BLOOD = (r: Role) => r === 'Intern' || r === 'Coil' || r === 'Cage' ? null : r === 'Jelly' ? '#5ff0ff' : r === 'Tanker' ? '#8dff4a' : r === 'Flusher' ? '#c9303c' : '#3dbb52';
/** What the job in a room asks for. */
/** The leap: seconds in the air in the world's own time, metres per second, metres up. How long it feels is the skill's duration. */
const LEAP = { air: 0.8, speed: 7.6, up: 0.72 };
/** Where the camera stands for each view: metres back, to the right of the hero and above their eyes. */
const CAMERA: Record<View, { back: number; side: number; up: number }> = { behind: { back: 2.9, side: 0.72, up: 0 }, shoulder: { back: 1.35, side: 0.46, up: 0.06 }, wide: { back: 4.3, side: 0.35, up: 0.55 }, first: { back: 0, side: 0, up: 0 } };
const JUMP = { speed: 6.9, gravity: 17.5 }, BLAST = { barrel: 4.4, furnace: 8.5, countdown: 3.2 };

/** One raid from landing to report: world, player, mutants, loot and clock. */
export class Raid {
  readonly scene = new THREE.Scene(); readonly camera = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, 0.1, 400); readonly fx = new Fx();
  readonly rooms: RoomState[]; readonly doors: Door[] = []; enemies: Enemy[] = []; solids: Solid[] = []; time = 0; clock = R.startSeconds; lives = R.resurrections; readonly level: number;
  state: 'play' | 'dead' | 'haul' | 'ride' | 'over' = 'play'; private stateTime = 0; cur = 0; readonly loot: Cost = {}; found: WeaponItem[] = []; kills = 0; headshots = 0; xp = 0; cleared = 0; private result: RaidResult | null = null;
  readonly player; readonly slots: (Slot | null)[]; slot = 0; readonly skills: { id: SkillId; level: number; ready: number; cost: number; cooldown: number }[]; drops: Drop[] = []; near: Drop | null = null;
  /** Rooms that are drawn and alive right now. */ private vis = new Set<number>(); /** Somebody is after the player. */ private hot: boolean | null = null; /** The mutant that can be taken down from behind. */ prey: Enemy | null = null;
  onEnd: (r: RaidResult) => void = () => undefined;
  /** The ship is flying the hero in or out: no controls, no meters. Changes are announced through `onRide`. */
  ride: Flight | null = null; onRide: () => void = () => undefined; private away = -1; private won = false; private began = 0; private seconds = 0; private owner: Faction;
  private rig: Rig; private arms: Arms; /** 0 behind the hero, 1 through their eyes. */ private first = 0; private cam = { ...CAMERA.behind }; private pose: Pose = REST; private suit: Gear; private shots: Live[] = []; private orbs: Orb[] = []; private doorSolids: Solid[]; private outside: THREE.Group;
  private air = motes(); private sun = new THREE.DirectionalLight('#fff', 2.4); private hemi = new THREE.HemisphereLight('#9db4ff', '#5a4030', 1); private lamp = new THREE.PointLight('#fff', 60, 40, 1.4); readonly flash = new THREE.PointLight('#ffb43c', 0, 14, 1.8);
  readonly debris = new Debris(); private stop = 0; private stopAt = -9; shield: Shield | null = null; private mines: Mine[] = []; private twist = 0; private bolts: THREE.InstancedMesh; private orbMesh: THREE.InstancedMesh; private shakeK = 0; private kickP = 0; private bloom = 0; private camDist = 3.4; private camSide = 0.8; private fovNow = 68; private regenAt = 0; private stepT = 0; private hurtK = 0; private held = false; private tokens = 0; private lastTick = 99;

  /** Powers taken in this raid, and the three on the table. While there is a choice the world stands still. */
  /** The daily room without a morning. */ night: NightShift | null = null; /** Two teams of four. */ match: TeamFight | null = null;
  /** How much more a mutant takes than the tables say. */ get tough() { return this.night ? toughness(this.night.night, this.rooms[1].wave) * this.armed : this.match ? R.match.tough * this.armed : 1 + this.climb * R.climb.tough; }
  get bite() { return this.night ? bite(this.rooms[1].wave) * this.plated : this.match ? (R.match.bite + R.match.bitePerLevel * this.level) * this.plated : 1 + this.climb * R.climb.bite; }
  /** At home it is the hand that counts: whatever the gunsmith did for the hero, he did for everybody. */ private get armed() { return Math.max(1, ...this.slots.filter(x => x).map(x => forged(x!.item))); }
  private get plated() { return 1 + T.armor.healthPerLevel * (armorAt(this.s) - 1); }
  /** Bases further on fight harder than the tables say: how many levels past the easy ones this is. */ private get climb() { return Math.max(0, this.spec.level - R.climb.after) + (this.spec.alert ?? 0) * R.again.climb; }
  /** Somebody who has not been through all the lessons yet has one. */ coach: Coach | null = null;
  readonly boosts: BoostId[] = []; choice: { cards: Boost[]; on: number; t: number; x: number } | null = null; private offerIn = -1; private grit = false; private spikeAt = -9;
  has(id: BoostId) { return count(this.boosts, id); }
  /** Kills in a row, the seconds left to go on, and the longest row. */
  streak = { n: 0, t: 0, best: 0 };

  constructor(readonly spec: RaidSpec, private s: GameState, private pipe: Pipeline, private input: Input, readonly hud: Hud) {
    this.rig = new Rig('hero', lookOf(s)); this.arms = new Arms(lookOf(s)); this.suit = gear(s); this.level = playerLevel(s); if (spec.night) { this.night = new NightShift(this, spec.night); this.lives = 0; } if (spec.match) this.match = new TeamFight(this, spec.match); if (s.taught && !atHome(spec)) this.coach = new Coach(s.taught); const hp = maxHealth(s), sta = maxStamina(s);
    this.owner = factionOf(spec); this.rooms = spec.rooms.map((r, i) => ({ room: buildRoom(r, i, spec.seed, this.owner), state: r.waves.length || r.mood ? 'idle' : 'clear', wave: 0, queue: [], next: 0, looted: false, seen: i === 0, props: [], stash: [] as (Find | null)[], done: !r.goal && !r.court, overload: -1, help: 9, sirens: null, alarm: 0 })); for (const r of this.rooms) if (r.room.spec.mood && r.room.spec.waves.length) r.sirens = new Sirens(r.room);
    for (const r of this.rooms) r.stash = r.room.stash.map(() => { const x = Math.random(); return spec.match ? 'ammo' : x < 0.5 ? 'res' : x < 0.85 ? 'ammo' : Math.random() < this.purse ? 'gold' : 'res'; }); this.hideParts();
    for (const r of this.rooms) r.props = r.room.props.map(x => new Prop(x, r.room, mutant('Grunt', Math.min(5, spec.level)).health * (x.kind === 'cooler' ? 14 : 1.4)));
    const extra: Solid[] = [];
    spec.rooms.forEach((r, i) => r.links.forEach(l => { if (l.to > i) { const d = buildDoor(this.rooms[i].room, this.rooms[l.to].room, l.side); this.doors.push(d.door); extra.push(...d.solids); this.scene.add(d.door.group); } })); this.doorSolids = extra;
    for (const r of this.rooms) this.scene.add(r.room.group);
    const pad = this.rooms[0].room; this.outside = desert(this.rooms.map(r => ({ x: r.room.x - pad.x, z: r.room.z - pad.z })), 27, this.owner.land); this.outside.add(stronghold(this.owner)); this.outside.position.set(pad.x, 0, pad.z); this.scene.add(this.outside);
    const first = sideDir(spec.rooms[0].links[0]?.side ?? 0);
    this.player = { x: pad.x + DROP - 6.5, z: pad.z, vx: 0, vz: 0, yaw: Math.atan2(first.x, first.z), pitch: -0.04, crouch: 0, aim: 0, sprint: 0, hp, maxHp: hp, sta, maxSta: sta, dodge: 0, dodgeCd: 0, ddx: 0, ddz: 0, alive: true, reload: 0, cool: 0, burst: 0, burstT: 0, throwing: 0, rage: 0, wantCrouch: false, swap: 0, roll: true, /** Through the leap, 0 to 1; on the ground after it, seconds or -1. */ dive: 0, prone: -1, /** Nothing hurts until this moment. */ safe: 0, /** Seconds left inside the ice. */ frozen: 0, lay: 0, lift: 0, /** Metres off the floor, on a barrier or in a jump, and the speed upwards. */ feet: 0, vy: 0, air: false, land: 0, /** Seconds a press of jump still counts. */ hop: 0 };
    this.slots = s.equipped.map(uid => { const item = s.weapons.find(w => w.uid === uid); return item ? this.load(item) : null; }); this.slot = Math.max(0, this.slots.findIndex(Boolean));
    this.skills = SKILL_IDS.filter(id => s.skills[id]).map(id => { const l = SKILLS[id][s.skills[id]! - 1]; return { id, level: s.skills[id]!, ready: 0, cost: l.stamina, cooldown: l.cooldown }; });
    if (this.night?.rule === 'glass') this.player.hp = this.player.maxHp = Math.round(hp / 2);
    this.draw(); this.scene.add(this.rig.root, this.arms.rig.root, this.fx.group, this.debris.mesh);
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); Object.assign(this.sun.shadow.camera, { left: -19, right: 19, top: 19, bottom: -19, near: 1, far: 70 }); this.sun.shadow.normalBias = 0.04; this.sun.shadow.bias = -0.0004;
    this.scene.add(this.air, this.sun, this.sun.target, this.hemi, this.lamp, this.flash);
    const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, vertexShader: 'varying vec3 vC; varying vec3 vP; void main() { vC = instanceColor; vP = position; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0); }', fragmentShader: INFO_OUT + 'varying vec3 vC; varying vec3 vP; void main() { gl_FragColor = vec4(vC * (0.5 + 0.9 * smoothstep(-0.5, 0.5, vP.z)), 0.0); gInfo = vec4(0.0); }' });
    this.bolts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.5, 0.18, 1, 7).rotateX(Math.PI / 2), mat, 160); this.bolts.setColorAt(0, new THREE.Color()); this.bolts.frustumCulled = false; this.bolts.renderOrder = 6;
    const ok = new Kit(); ok.geo(new THREE.OctahedronGeometry(0.13), { color: '#fff', glow: 1.5 }, true); this.orbMesh = new THREE.InstancedMesh(ok.build(), inkMaterial(false), 260); this.orbMesh.setColorAt(0, new THREE.Color()); this.orbMesh.frustumCulled = false; this.scene.add(this.bolts, this.orbMesh);
    for (const r of this.rooms) if (r.room.spec.mood) post(this, r);
    this.enterRoom(0); this.updateCamera(1, true); hud.start(this); sound.playMusic('raid');
    // a drill starts at home, next to the parked ship; every other raid is flown in
    if (atHome(spec)) { this.doorSolids.push(...pad.berth); this.begin(); } else this.board('arrive');
  }

  /** Hands the scene to the ship. */
  private board(kind: 'arrive' | 'pickup') {
    const pad = this.rooms[0].room, p = this.player; this.arms.rig.root.visible = false; /* the ship's camera looks from outside */ this.state = 'ride'; this.stateTime = 0; this.cur = 0; p.x = pad.x - 2; p.z = pad.z; p.vx = p.vz = p.aim = p.crouch = p.dodge = p.reload = p.rage = p.feet = p.vy = 0; this.rooms.forEach(r => { r.room.group.visible = true; }); this.doors.forEach(d => { d.group.visible = true; }); this.outside.visible = true;
    for (const x of this.shots) if (x.mesh) this.scene.remove(x.mesh); this.shots = []; this.bolts.count = 0; const kinds = RES.filter(k => this.loot[k]), haul = kind === 'pickup' && kinds.length ? new Haul(kinds, 6.4) : null; if (haul) pad.group.add(haul.group); this.ride = new Flight(kind, pad.ship!, this.rig, this.fx, this.camera, pad, this.owner.land, haul); this.ride.update(0); this.updateLight(1, true); this.onRide();
  }
  private begin() { const p = this.player, pad = this.rooms[0].room; if (this.ride) { p.x = pad.x + DROP - 6.5; p.z = pad.z; this.ride = null; } if (this.spec.defend) this.standGuard(); if (this.night) this.clockIn(); this.match?.start(); this.state = 'play'; this.began = this.time; this.rig.root.visible = true; this.rig.root.position.set(p.x, 0, p.z); this.updateCamera(1, true); this.hud.banner(this.spec.defend ? `${this.spec.name} is here` : this.spec.name, this.spec.drill ? 'Break into your own base' : this.spec.faction); if (this.level > 1 && !this.night && !this.match && this.rooms.some(r => r.state !== 'clear')) this.offerIn = 1.6; this.onRide(); }
  /* ---------- the player's own base under attack ---------- */
  /** Guards from the player's rooms, on the player's side. */ allies: Enemy[] = [];
  /** What the attackers came for. When none is left, they have won. */ stock: (Foe & { left: number; hitAt: number }) | null = null; private thieves = 0;
  get bodies() { return this.allies.length ? [...this.enemies, ...this.allies] : this.enemies; }
  /** Whose side a mutant is on, drawn round its feet. */
  ring(e: Enemy, color: string) { const k = new Kit(); k.geo(new THREE.TorusGeometry(0.62, 0.045, 6, 28).rotateX(Math.PI / 2), { color, glow: 1.7 }, true); const ring = new THREE.Mesh(k.build(), inkMaterial(false)); ring.position.y = 0.06; e.rig.root.add(ring); }
  private standGuard() {
    const p = this.player, r = this.rooms[1].room, h = r.haul!, l = Math.hypot(r.x - h.x, r.z - h.z) || 1, ux = (r.x - h.x) / l, uz = (r.z - h.z) / l; this.stock = { x: h.x, z: h.z, vx: 0, vz: 0, feet: 0.9, crouch: 0, alive: true, left: 1, hitAt: -9 };
    p.x = h.x + ux * 3; p.z = h.z + uz * 3; p.yaw = Math.atan2(ux, uz); this.solids = r.solids; this.push(p, 0.45);
    const crew = this.s.buildings.flatMap(b => GUARD_ROLES.flatMap(role => Array.from({ length: b.guards[role] ?? 0 }, () => ({ role, level: this.s.mutants[role] ?? 1 })))).sort((a, b) => b.level - a.level).slice(0, T.raid.defend.guards);
    crew.forEach((g, i) => { const a = Math.atan2(uz, ux) + (i - (crew.length - 1) / 2) * 0.5, at = { x: h.x + Math.cos(a) * 5.4, z: h.z + Math.sin(a) * 5.4 }; this.push(at, 0.5); const e = new Enemy(this, g.role, g.level, r, r.spawns[0], true).place(at.x, at.z, p.yaw); this.ring(e, '#4cc3ff'); this.allies.push(e); });
    this.enterRoom(1); this.room.next = 3;
  }
  private clockIn() { const p = this.player, r = this.rooms[1].room, d = this.doors[0], l = Math.hypot(r.x - d.x, r.z - d.z), ux = (r.x - d.x) / l, uz = (r.z - d.z) / l; p.x = d.x + ux * 8; p.z = d.z + uz * 8; p.yaw = Math.atan2(ux, uz); this.solids = r.solids; this.push(p, 0.45); this.enterRoom(1); this.room.next = this.night!.next(1); }
  /** Ammunition from above. */ supply(x: number, z: number, n: number) { for (let i = 0; i < n; i++) this.orb(x, 6, z, 'ammo', 0.5, true); }
  /** The power cards, now. */ offerNow() { this.choice = { cards: offer(Math.random, this.boosts), on: 1, t: 0, x: 0 }; this.input.release(); this.hud.choose(this.choice.cards); sound.play('chest'); }
  /** Somebody who was not in the queue. */ hatch(role: Role, level: number, x: number, z: number, yaw: number) { const at = { x, z }; this.push(at, 0.5); this.enemies.push(new Enemy(this, role, level, this.room.room, this.room.room.spawns[0]).place(at.x, at.z, yaw)); this.hear('spawn', x, z); }
  /** Who a mutant should go for: guards the nearest attacker, attackers whoever is nearest, thieves the goods. */
  foeOf(e: Enemy): Foe | null {
    const near = (all: Foe[]) => { let best: Foe | null = null, d = Infinity; for (const f of all) { const l = Math.hypot(f.x - e.x, f.z - e.z) * (f === this.player && !this.match ? 0.7 : 1); if (f.alive && l < d) { d = l; best = f; } } return best; };
    return e.guard ? near(this.enemies) : this.match ? near([this.player, ...this.allies]) : !this.stock ? this.player : e.greedy ? this.stock : near([this.player, ...this.allies]) ?? this.stock;
  }
  /** A blow with the fist lands on whatever the mutant is after. */
  blow(e: Enemy, damage: number, meta: number) { const f = e.foe; if (f === this.player) this.hurtPlayer(damage, meta, e.x, e.z); else if (f === this.stock) this.rob(T.raid.defend.grab); else (f as Enemy).hurt(damage, { x: f.x - e.x, z: f.z - e.z }, false, false, e.guard); }
  private rob(share: number) {
    const k = this.stock; if (!k || this.state === 'over' || this.room.state !== 'fight') return; if (this.time - k.hitAt > 6) { this.hud.toast('They are at your stock', 'warn'); sound.play('alarm'); } k.hitAt = this.time; k.left = Math.max(0, k.left - share); this.hear('slam', k.x, k.z); this.debris.burst({ x: k.x, y: 1, z: k.z }, 3, ['#ff9a3c', '#3f4c74', '#ffd23c'], 4);
    if (!k.left) { this.hud.toast('They took it all', 'warn'); this.end(false); }
  }
  onGuardDown(e: Enemy, dir: { x: number; z: number }) { const ring = e.rig.root.children.at(-1); if (ring) ring.visible = false; this.match?.down(e); this.debris.burst({ x: e.x, y: e.up(0.6), z: e.z }, 6, PLATES[e.role], 4, { x: dir.x * 0.4, z: dir.z * 0.4 }); this.fx.stain(e.x, e.z, 0.7 * e.scale, '#1d6b34'); this.hear('kill', e.x, e.z); if (!this.match) this.hud.toast(`Your ${e.name} is down`, 'warn'); }
  /** The hero comes from a ride through their land: with what was shot down there, and as whole as the vehicle was, but never less than half. */
  arrive(a: Arrival) { this.player.hp = Math.round(this.player.maxHp * Math.max(0.5, a.hull)); this.kills += a.kills; for (const [k, v] of Object.entries(a.loot)) this.loot[k as Res] = (this.loot[k as Res] ?? 0) + v!; }
  /** Any key ends the ride early. */
  skip() { if (this.entrance) { this.entrance.skip(); return; } if (!this.ride) return; if (this.ride.kind === 'arrive') { this.away = 99; this.begin(); } else this.land(); }
  private land() { this.ride = null; this.finish(this.won); }

  private load(item: WeaponItem): Slot { const w = stats(item); return { item, w, ammo: w.magazine, reserve: w.magazine * P.reserveMagazines }; }
  get gun() { return this.slots[this.slot]!; }
  get incoming(): readonly Shot[] { return this.shots.filter(s => s.kind === 'enemy'); }
  /** On a phone: what the thumb is aiming near, and whether a shot now would land on it. */ private mark: unknown = null; private sure = false;
  get sensitivity() { return this.s.settings.sensitivity; }
  get holsters() { return this.suit.weaponSlots; }
  get room() { return this.rooms[this.cur]; }
  get scoped() { return this.player.aim > 0.8 && this.gun.w.cls === 'Rifle' && this.player.reload <= 0; }
  get props() { return this.room.props; }
  /** Who runs this faction. */
  get boss(): BossDef { return this.night ? BOSSES[NIGHT_BOSSES[this.night.boss]] : this.spec.boss ?? BOSSES['The Foreman']; }
  /** Everything this room asks for, in order, and which of it is up now: the top of the screen spells it out. */
  get step(): Step {
    if (this.stock) { const r = this.room, all = r.room.spec.waves.length; return { id: 'defend', verb: 'Defend', text: `Hold off wave ${r.wave} of ${all}`, count: `${this.alive + r.queue.length} left`, how: 'Keep them away from your stock', at: r.wave - 1, of: all }; }
    if (this.match) return this.match.sudden ? { id: 'sudden', verb: '', text: 'The next kill wins', count: '', how: '', at: 0, of: 1 } : { id: 'match', verb: '', text: this.spec.faction, count: '', how: 'Blue fights on your side', at: 0, of: 1 };
    if (this.night) { const r = this.room, n = this.night, calm = n.calm; return { id: calm ? 'calm' : 'night', verb: '', text: calm ? `Wave ${r.wave} is coming` : `Wave ${r.wave}`, count: calm ? `${Math.ceil(r.next)} s` : `${this.left} left`, how: calm && r.wave > 1 ? 'Spend your scrap at the machines' : n.night.rule.text, at: 0, of: 1 }; }
    const r = this.room, { part, core } = this.job, parts = r.props.filter(x => x.kind === 'cooler'), up = parts.filter(x => !x.dead).length, boss = this.enemies.find(e => e.role === 'Boss' && !e.dead && !e.feigns), down = this.enemies.some(e => e.feigns);
    const crew = r.room.spec.mood ? this.alive : 0; if (crew) { // doors open, somebody about: fight, sneak or walk on
      const verb = r.looted ? 'Enter' : 'Open', count = `${crew} left`; return this.hot ? { id: 'seen', verb, text: 'They have seen you', count, how: 'Fight, or run for the marked door', at: 0, of: 1 } : r.alarm > 0 ? { id: 'alarm', verb, text: 'Alarm! They are looking for you', count, how: 'Stay out of sight until it stops', at: 0, of: 1 } : { id: 'sneak', verb, text: r.room.spec.mood === 'yard' ? 'Cross the yard' : 'They have not seen you', count, how: this.input.pad ? 'Crouch and take them down from behind, or slip past' : touch ? this.s.settings.autoFire ? 'Walk up behind one: the takedown is silent and automatic' : 'Walk up behind one and press fire: it is silent' : 'Crouch and take them down from behind, or slip past', at: 0, of: 1 };
    }
    const last = !!r.room.haul, chest = !!r.room.chest && !!this.cur, plan = [...(parts.length ? ['shoot', 'run'] : []), ...(this.cur && !r.room.spec.mood ? ['clear'] : []), ...(chest ? ['chest'] : []), last ? 'haul' : 'door'];
    const now = r.state === 'fight' ? !r.done ? r.overload >= 0 ? 'run' : 'shoot' : 'clear' : r.state === 'clear' && this.cur && !r.looted ? 'chest' : last ? 'haul' : 'door', rooms = this.rooms.length - 1, done = this.rooms.slice(1).filter(x => x.state === 'clear').length;
    const say: Record<string, Omit<Step, 'at' | 'of'>> = {
      shoot: { id: 'shoot', verb: 'Shoot', text: `Shoot the ${part}s`, count: `${parts.length - up}/${parts.length}`, how: 'Follow the yellow markers' },
      run: { id: 'run', verb: '', text: `Get away from the ${core}`, count: String(Math.max(0, Math.ceil(r.overload))), how: 'It is about to blow' },
      clear: { id: 'clear', verb: '', text: boss ? `Beat ${boss.name.replace(/^The /, 'the ')}` : down ? 'Boss down' : 'Clear the mutants', count: boss || down ? '' : `${this.left} left`, how: boss || down ? '' : 'The doors open when they are gone' },
      chest: { id: 'chest', verb: 'Open', text: 'Walk to the chest', count: '', how: 'It opens when you get there' },
      door: { id: 'door', verb: 'Enter', text: this.cur ? 'Go to the next room' : 'Break into the base', count: `${done}/${rooms} rooms`, how: 'Walk up to the marked door' },
      haul: { id: 'haul', verb: 'Hack', text: 'Open the vault', count: '', how: 'Walk up to the computer to finish the raid' },
    };
    return { ...say[now], at: plan.indexOf(now), of: plan.length };
  }
  private topUp = false;
  private get job() { return jobOf(this.room.room.spec.type); }
  /** How fast the world runs: slower in a leap, and when the last mutant of a room falls. */
  private warp = 1; private last: { e: Enemy; t: number; len: number; eye: { a: number; r: number } | null; cool: number } | null = null;
  get finale() { return !!this.last; }
  private pace(real: number) {
    const p = this.player, to = this.last ? 0.12 + 0.5 * (this.last.t / this.last.len) ** 1.5 : p.dive > 0 ? LEAP.air / SKILLS.dive[(this.s.skills.dive ?? 1) - 1].duration : 1; this.warp = to === 1 && this.warp > 0.985 ? 1 : damp(this.warp, to, to < this.warp ? 22 : 8, real); sound.slow(this.warp); return real * this.warp;
  }
  /** The last one falls slowly, seen from behind with the hero in the background. The trigger still works. */
  private endFight(e: Enemy) {
    const p = this.player, to = Math.atan2(p.x - e.x, p.z - e.z), o = { x: e.x, y: 1.2, z: e.z }; let eye: { a: number; r: number } | null = null;
    for (const turn of [2.5, -2.5, 2, -2, 1.3, -1.3]) { const a = to + turn, r = Math.min(3.6, rayWorld(o, { x: Math.sin(a), y: 0, z: Math.cos(a) }, 4, this.solids) - 0.35); if (r > 1.8 && (!eye || r > eye.r + 0.5)) eye = { a, r }; }
    this.last = { e, t: 0, len: this.room.room.spec.type === 'hq' ? 2.7 : 2, eye, cool: 0.15 }; e.rig.mat.fx.uFlashAmount.value = 0.2; this.hud.finale(!!eye); sound.play('slam', 0, 0, 0.8);
  }
  private updateFinale(real: number) {
    const l = this.last!, p = this.player, i = this.input, w = this.gun.w; p.vx = damp(p.vx, 0, 12, real); p.vz = damp(p.vz, 0, 12, real); l.t += real; l.cool -= real;
    if ((i.buttons.has(0) || i.clicked.has(0)) && l.cool <= 0 && l.e.rig.root.visible && !this.gun.thrown) {
      l.cool = Math.max(0.09, 1 / w.rate); const at = l.e.rig.root.position.clone(); at.y += 0.5 + Math.random() * 0.5; const muzzle = this.rig.muzzleWorld(new THREE.Vector3()), d = at.clone().sub(muzzle).normalize(); this.fx.tracer(muzzle, at, '#ffd88a', 0.05); this.fx.muzzle(muzzle, d, 1); this.flash.position.copy(muzzle); this.flash.intensity = 26; this.fx.blood(at, d, 4, l.e.role === 'Flusher' ? '#c9303c' : '#3dbb52'); this.debris.burst(at, 1, PLATES[l.e.role], 4); l.e.rig.shove(new THREE.Vector3(d.x * 1.3, 1.1, d.z * 1.3)); this.rig.recoil(0.6); sound.play(GUN_SFX[w.cls]); sound.play('hit');
    }
    if (l.t > l.len || (l.t > 0.3 && i.pressed.has('Space')) || this.state !== 'play') { this.last = null; this.hud.finale(false); }
  }
  /** The leap itself, and getting up after it. */
  private updateDive(dt: number) {
    const p = this.player, down = p.alive && this.state === 'play' && (p.dive > 0 || p.prone >= 0);
    if (!down) { p.dive = 0; p.prone = -1; }
    else if (p.dive > 0) { p.dive += dt / LEAP.air; p.vx = p.ddx * LEAP.speed; p.vz = p.ddz * LEAP.speed; if (p.dive >= 1) { p.dive = 0; p.prone = 0; sound.play('dodge', 0, 0, 0.8); this.shake(0.25); for (let i = 0; i < 6; i++) this.fx.add({ at: { x: p.x, y: 0.1, z: p.z }, vel: { x: Math.random() * 4 - 2, y: 0.8, z: Math.random() * 4 - 2 }, drag: 3, size: 0.2, end: 0.6, life: 0.6, sprite: 'puff', color: '#9aa3b4' }); } }
    else { p.prone += dt; p.vx = damp(p.vx, 0, 7, dt); p.vz = damp(p.vz, 0, 7, dt); const i = this.input, go = ['KeyW', 'KeyA', 'KeyS', 'KeyD'].some(k => i.down.has(k)) || Math.hypot(i.stick.x, i.stick.y) > 0.2 || i.pressed.has('KeyC') || i.pressed.has('Space') || i.pressed.has('AltLeft'); if (p.prone > 0.35 && go) p.prone = -1; }
    if (down) stride(p, p.vx * dt, p.vz * dt, 0.42, this.solids, p.feet);
    p.lay = damp(p.lay, down ? 1 : 0, down ? 11 : 9, dt); if (p.lay < 0.005) p.lay = 0; p.lift = p.dive > 0 ? 4 * LEAP.up * p.dive * (1 - p.dive) : damp(p.lift, 0, 20, dt);
  }
  private nextView() { const at = VIEWS.findIndex(v => v.id === this.view), next = VIEWS[(at + 1) % VIEWS.length]; this.s.settings.view = next.id; sound.play('swap'); this.hud.toast(`View: ${next.name}`, 'good'); }
  private get view(): View { return this.s.settings.view ?? 'behind'; }
  /** Jumping, falling and landing. */
  private updateFeet(dt: number) {
    const p = this.player, floor = groundAt(p, 0.38, p.feet, this.solids); p.land = damp(p.land, 0, 9, dt); p.hop -= dt;
    if (p.hop > 0 && !p.air && p.alive && this.state === 'play') { p.hop = 0; p.vy = JUMP.speed; p.air = true; p.wantCrouch = false; sound.play('dodge', 0, 0, 1.25); }
    if (p.vy <= 0 && p.feet <= floor + 0.02) p.feet = floor; else { p.air = true; p.vy -= JUMP.gravity * (this.night?.rule === 'moon' ? 0.34 : 1) * dt; p.feet += p.vy * dt; if (p.vy > 0 || p.feet > floor) return; p.feet = floor; }
    if (p.air) { const hard = Math.min(1, -p.vy / 7); p.land = hard; sound.play('step'); for (let i = 0; i < 5; i++) this.fx.add({ at: { x: p.x, y: floor + 0.08, z: p.z }, vel: { x: Math.random() * 3 - 1.5, y: 0.5, z: Math.random() * 3 - 1.5 }, drag: 3, size: 0.12, end: 0.42, life: 0.45, sprite: 'puff', color: '#9aa3b4' }); } p.air = false; p.vy = 0;
  }
  /** The world holds its breath for a moment when something big lands. */
  private hold(s: number) { if (this.time - this.stopAt < 0.2) return; this.stop = s; this.stopAt = this.time; }
  shake(k: number) { this.shakeK = Math.min(1.4, this.shakeK + k); if (k > 0.1) this.input.rumble(k * 0.9, k * 0.6, 80 + k * 190); }
  hear(name: Sfx, x: number, z: number) { const p = this.player, dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz) || 1; sound.play(name, d, (dx * -Math.cos(p.yaw) + dz * Math.sin(p.yaw)) / d); }
  push(p: { x: number; z: number; feet?: number }, r: number) { pushOut(p, r, this.solids, p.feet); }
  /** The shell of a boss breaks, and the one who was in it jumps out. */
  crackOpen(e: Enemy) {
    const at = { x: e.x, z: e.z }, mid = { x: e.x, y: 0.7, z: e.z }; this.push(at, 0.6); const x = new Enemy(this, 'Boss', e.level, e.room, e.room.spawns[0], false, e).place(at.x, at.z, Math.atan2(this.player.x - at.x, this.player.z - at.z)); this.enemies.push(x);
    this.debris.burst(mid, 26, [...PLATES.Boss, e.def!.color], 7); this.fx.shell(mid, 0.4, 5, 0.5, e.def!.color, 2.4); this.fx.blood(new THREE.Vector3(mid.x, mid.y, mid.z), new THREE.Vector3(0, 0.6, 0), 14, '#5fe07a'); this.shake(0.9); this.hear('crack', e.x, e.z); this.hear('roar', e.x, e.z); this.hud.banner(x.name, `Was inside ${e.name} all along`);
  }
  /** The two halves of a Two-for-One go on alone. */
  split(e: Enemy) { for (const s of [-1, 1]) { const at = { x: e.x + Math.cos(e.yaw) * s * 0.7, z: e.z - Math.sin(e.yaw) * s * 0.7 }; this.push(at, 0.4); this.enemies.push(new Enemy(this, 'Imp', e.level, e.room, e.room.spawns[0]).place(at.x, at.z, e.yaw)); } this.hear('spawn', e.x, e.z); }
  /** A Short Fuse goes off: bad for everybody around, other mutants first. */
  bang(e: Enemy) { const at = new THREE.Vector3(e.x, 1.1, e.z), M = T.mutants; e.rig.root.visible = false; this.fx.explode(at, M.bangRadius * 0.85, '#ffb02e'); this.fx.shell(at, 0.4, M.bangRadius, 0.35, '#ffd23c', 2.2); this.debris.burst(at, 9, PLATES.Bomber, 6); this.shake(0.6); this.hear('boom', at.x, at.z); this.wreck(at, M.bangRadius, 1.1, null, M.bangShare);
    for (const a of this.allies) if (!a.dead && Math.hypot(a.x - at.x, a.z - at.z) < M.bangRadius) a.hurt(a.maxHp * 0.6 / (1 - a.dr), { x: a.x - at.x, z: a.z - at.z }, false, true); if (this.stock && Math.hypot(this.stock.x - at.x, this.stock.z - at.z) < M.bangRadius) this.rob(T.raid.defend.bang); }
  /** Something comes down on a marked spot after `t` seconds: a rocket or lightning. */
  /** Lightning, a jagged line from the ceiling. */
  bolt(x: number, z: number, r: number) {
    const at = new THREE.Vector3(x, 0.3, z); let a = new THREE.Vector3(x + Math.random() * 3 - 1.5, 8.5, z + Math.random() * 3 - 1.5); for (let i = 1; i <= 6; i++) { const k = i / 6, b = new THREE.Vector3(THREE.MathUtils.lerp(a.x, x, k) + (i < 6 ? Math.random() * 1.4 - 0.7 : 0), 8.5 * (1 - k) + 0.05, THREE.MathUtils.lerp(a.z, z, k) + (i < 6 ? Math.random() * 1.4 - 0.7 : 0)); this.fx.tracer(a, b, '#8af4ff', 0.22); this.fx.tracer(a, b, '#ffffff', 0.08); a = b; }
    this.fx.shell(at, 0.2, r, 0.3, '#8af4ff', 2.4); this.fx.add({ at, size: r, end: r * 1.4, life: 0.16, sprite: 'star', color: '#d8fbff', glow: 2 });
  }
  strikeAt(x: number, z: number, r: number, t: number, damage: number, meta: number, kind: 'rocket' | 'bolt') { this.strikes.push({ x, z, r, t, damage, meta, kind }); this.telegraph(x, z, r, t); }
  private strikes: { x: number; z: number; r: number; t: number; damage: number; meta: number; kind: 'rocket' | 'bolt' }[] = [];
  private updateStrikes(dt: number) {
    const p = this.player; this.strikes = this.strikes.filter(s => {
      s.t -= dt; const from = new THREE.Vector3(s.x + (s.kind === 'rocket' ? 2 : 0), 0.1 + Math.max(0, s.t) * 38, s.z); if (s.kind === 'rocket' && s.t < 0.3 && s.t > 0) this.fx.add({ at: from, size: 0.45, end: 0.1, life: 0.3, sprite: 'puff', color: '#ff8a1f', glow: 2 }); if (s.t > 0) return true;
      const at = new THREE.Vector3(s.x, 0.3, s.z); if (s.kind === 'rocket') { this.fx.explode(at, s.r * 0.8); this.hear('boom', s.x, s.z); } else { this.bolt(s.x, s.z, s.r); this.hear('zap', s.x, s.z); }
      this.shake(0.5 / (1 + Math.hypot(p.x - s.x, p.z - s.z) * 0.15)); if (Math.hypot(p.x - s.x, p.z - s.z) < s.r && p.dodge <= 0 && !this.shield?.covers(p)) this.hurtPlayer(s.damage, s.meta, s.x, s.z); return false;
    });
  }
  /** A puddle that eats through boots. The same mutant's puddles never hurt its friends. */
  spill(x: number, z: number, r: number, by: Enemy) {
    if (by.guard) return; const K = T.mutants.tanker; this.spills.push({ x, z, r, t: K.life, puff: 0 }); this.fx.add({ at: { x, y: 0.05, z }, size: r * 0.5, end: r * 1.05, life: 0.35, sprite: 'splat', color: '#8dff4a', glow: 1.2, flat: true }); this.fx.add({ at: { x, y: 0.055, z }, size: r * 1.05, end: r * 0.95, life: K.life, sprite: 'splat', color: '#6fe02e', glow: 1.15, flat: true }); this.hear('spill', x, z);
  }
  private spills: { x: number; z: number; r: number; t: number; puff: number }[] = []; private soaked = 0;
  private updateSpills(dt: number) {
    if (!this.spills.length) return; const p = this.player, K = T.mutants.tanker; this.soaked -= dt;
    this.spills = this.spills.filter(s => {
      if ((s.puff -= dt) < 0) { s.puff = 0.16; const a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * s.r * 0.8; this.fx.add({ at: { x: s.x + Math.cos(a) * r, y: 0.1, z: s.z + Math.sin(a) * r }, vel: { x: 0, y: 0.8, z: 0 }, size: 0.12, end: 0.02, life: 0.5, sprite: 'soft', color: '#c8ff7a', glow: 1.6 }); }
      if (this.soaked <= 0 && p.alive && this.state === 'play' && p.dodge <= 0 && !p.air && p.feet < 0.3 && Math.hypot(p.x - s.x, p.z - s.z) < s.r * 0.85) { this.soaked = K.tick; this.hurtPlayer(p.maxHp * K.burn, this.spec.level * 10, s.x, s.z); } return (s.t -= dt) > 0;
    });
  }
  /** Three sevens: ammo and gold, whether he likes it or not. */
  payOut(x: number, z: number) { for (let i = 0; i < 3; i++) this.orb(x, 1.4, z, 'ammo', 0.4, true); this.debris.burst({ x, y: 1.6, z }, 22, ['#ffc02e', '#ffe27a', '#e8ac24'], 7); this.fx.shell({ x, y: 1.6, z }, 0.3, 3, 0.4, '#ffc02e', 2); }
  /* ---------- the bigger tricks of the bosses (raid/powers.ts) ---------- */
  powers: Powers | null = null; private dark = 0;
  /** Said once in the life of a player, the first time it matters. */
  tip(id: string, text: string) { if (this.s.met?.includes(id)) return; (this.s.met ??= []).push(id); this.hud.toast(text, 'warn', 4.5); }
  /** The hero's own dome keeps a wave out that started outside of it. */
  sheltered(from: { x: number; z: number }) { const s = this.shield; if (!s?.covers(this.player) || s.covers(from)) return false; s.ripple({ x: this.player.x, y: 0.5, z: this.player.z }); return true; }
  /** Stuck in a block of ice: only the eyes move. Nothing hurts in there, nor for a moment after it. */
  freezeHero(seconds: number, after: number) {
    const p = this.player; if (!p.alive || this.state !== 'play' || this.last) return; p.frozen = seconds; p.safe = Math.max(p.safe, this.time + seconds + after); p.vx = p.vz = p.dodge = p.reload = p.burst = p.hop = 0; p.dive = 0; p.prone = -1; if (this.gun.thrown) { this.gun.thrown = false; this.draw(); }
    this.act = null; sound.play('frost'); this.shake(0.4); this.fx.shell({ x: p.x, y: 1, z: p.z }, 0.3, 1.8, 0.4, '#8fe8ff', 2.2); for (let i = 0; i < 10; i++) this.fx.add({ at: { x: p.x, y: 0.2 + Math.random() * 1.6, z: p.z }, vel: { x: Math.random() * 4 - 2, y: 2, z: Math.random() * 4 - 2 }, g: 8, size: 0.13, end: 0.03, life: 0.7, sprite: 'shard', color: '#d8f6ff', glow: 1.4, spin: 6 });
  }
  private thaw() { const p = this.player, at = { x: p.x, y: 1, z: p.z }; p.frozen = 0; sound.play('thaw'); this.debris.burst(at, 16, ['#9fe6ff', '#dff7ff', '#4ab4ea'], 5); this.fx.shell(at, 0.4, 2.2, 0.3, '#bff0ff', 1.8); this.shake(0.25); }

  /* ---------- a dazed mutant, and the blow that ends it ---------- */
  private dazeAt = 0; /** The one close enough to finish by hand. */ victim: Enemy | null = null; private act: { e: Enemy; t: number; done: boolean } | null = null;
  get mayDaze() { return this.state === 'play' && !this.match && !this.last && this.time > this.dazeAt; }
  onDazed(e: Enemy) { this.dazeAt = this.time + T.mutants.daze.every; this.hear('head', e.x, e.z); this.tip('daze', this.input.pad ? 'He is dazed. Walk up and press □: health and ammo' : touch ? 'He is dazed. Walk up and finish him: health and ammo' : `He is dazed. Walk up and press ${USE.slice(3)}: health and ammo`); }
  private findVictim() {
    const p = this.player; let best: Enemy | null = null, near: number = T.mutants.daze.reach; if (p.alive && this.state === 'play' && !p.frozen && p.dive <= 0 && p.prone < 0 && !p.air) for (const e of this.enemies) { if (e.dead || e.dazed <= 0 || e.flies) continue; const dx = e.x - p.x, dz = e.z - p.z, d = Math.hypot(dx, dz), a = Math.atan2(dx, dz) - p.yaw; if (d < near && Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 1.2 && sees({ x: p.x, y: 1.2, z: p.z }, { x: e.x, y: 1.2, z: e.z }, this.solids)) { near = d; best = e; } } return best;
  }
  private finishHim(e: Enemy) { const p = this.player; this.act = { e, t: 0, done: false }; p.reload = p.burst = p.dodge = 0; p.wantCrouch = false; p.safe = Math.max(p.safe, this.time + 1); if (this.gun.thrown) { this.gun.thrown = false; this.draw(); } e.dazed = Math.max(e.dazed, 1); sound.play('whoosh', 0, 0, 1.5, 0, 0.6); }
  /** One long step, one blow. */
  private updateAct(dt: number) {
    const a = this.act!, { e } = a, p = this.player, dx = e.x - p.x, dz = e.z - p.z, l = Math.hypot(dx, dz) || 1, turn = Math.atan2(dx, dz) - p.yaw; a.t += dt; p.aim = p.sprint = 0; if (!a.done) p.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-dt * 20)); const go = !a.done && l > 1.15 ? Math.min(15, (l - 1.15) / dt) : 0; p.vx = dx / l * go; p.vz = dz / l * go; stride(p, p.vx * dt, p.vz * dt, 0.42, this.solids, p.feet); if (!go) p.vx = p.vz = 0;
    if (!a.done && a.t > 0.12 && this.jab <= 0) this.jab = 1;
    if (!a.done && (a.t > 0.26 || e.dead)) {
      a.done = true; if (e.dead) return; const D = T.mutants.daze, at = new THREE.Vector3(e.x - dx / l * 0.3, e.up(0.75), e.z - dz / l * 0.3); this.fx.add({ at, size: 0.7, end: 2.1, life: 0.18, sprite: 'star', color: '#fff0c0', glow: 2.6 }); this.fx.shell(at, 0.3, 2.4, 0.3, '#ffd23c', 2); this.fovNow -= 9; this.shake(0.7); sound.play('finish');
      e.finishOff({ x: dx / l * 2.2, z: dz / l * 2.2 }); this.stop = 0.16; this.stopAt = this.time; p.hp = Math.min(p.maxHp, p.hp + p.maxHp * D.heal); this.relief = 1.25; for (let i = 0; i < D.ammo; i++) this.orb(e.x, 1, e.z, 'ammo', 0.4, true); for (let i = 0; i < 8; i++) this.fx.add({ at: { x: p.x + Math.random() - 0.5, y: 0.4 + Math.random(), z: p.z + Math.random() - 0.5 }, vel: { x: 0, y: 1.6, z: 0 }, size: 0.1, end: 0.02, life: 0.8, sprite: 'plus', color: '#5fe07a', glow: 1.8 });
    }
    if (a.t > 0.5) this.act = null;
  }

  /* ---------- mutants with a name ---------- */
  private named = 0; private newsAt = -99;
  /** Now and then a Grunt is somebody. */
  private somebody(role: Role): SpecialId | null {
    const S = T.mutants.special, n = this.night ? 1 + Math.floor(this.rooms[1].wave / 3) : S.most; if (role !== 'Grunt' || this.spec.drill || this.stock || this.match || this.named >= n || (this.night ? this.rooms[1].wave < 3 : this.spec.level < S.level) || this.time - this.newsAt < 12 || Math.random() > S.chance || this.enemies.some(e => e.special && !e.dead)) return null;
    const id = SPECIAL_IDS[Math.floor(Math.random() * SPECIAL_IDS.length)]; this.named++; this.newsAt = this.time; return id;
  }

  /** Only a few mutants may shoot in the same moment, however many are alive. */
  token(e: Enemy) { if (e.guard || this.match && e.foe !== this.player) return true; if (e.role === 'Boss' || this.tokens > 0) { this.tokens--; return true; } return false; }
  /** What a hit throws out of it: blood, or sparks from what has none. */ private wet(e: Enemy, at: THREE.Vector3, d: THREE.Vector3, n: number) { const c = BLOOD(e.role); if (c) this.fx.blood(at, d, n, c); else this.fx.spark(at); }
  airOf(e: Enemy, id: AirId) { return new Air(this, e, id); }
  /** Until when nobody else in the air may come for the hero. */ skyAt = 0;
  /** How many fly about on their own. */ get flying() { return this.enemies.filter(e => !e.dead && e instanceof Flyer && !e.hold).length; }
  shoot(s: Shot, ally = false) { if (s.mesh) this.scene.add(s.mesh); this.shots.push({ ...s, age: 0, kind: ally ? 'ally' : 'enemy' }); }
  telegraph(x: number, z: number, r: number, t: number) { const at = { x, y: 0.07, z }; this.fx.add({ at, size: r * 1.18, life: t, sprite: 'ring', color: '#ff2a1e', glow: 1.7, flat: true }); this.fx.add({ at, size: 0.3, end: r * 1.18, life: t, sprite: 'soft', color: '#ff5a1e', glow: 0.9, flat: true, add: true }); }

  /* ---------- rooms ---------- */
  private enterRoom(i: number) {
    this.cur = i; const r = this.rooms[i], mood = r.room.spec.mood, fresh = r.state === 'idle'; r.seen = true; this.grit = !!this.has('grit'); for (const e of this.enemies) if (!e.dead && e.room !== r.room) e.settle();
    if (!fresh) return;
    if (mood) { r.state = 'clear'; this.cleared++; if (!r.room.chest) r.looted = true; return; }
    r.state = 'fight'; r.wave = 0; this.queueWave(r); sound.play('alarm'); sound.play('lock');
  }
  /** Where it happened that set off the alarm. */ readonly alarmAt = { x: 0, z: 0 };
  alarmIn(room: Room) { return this.rooms[room.index].alarm; }
  /** Somebody was killed: the sirens go, and the whole crew runs about looking for who did it. */
  raiseAlarm(room: Room, at: { x: number; z: number }) {
    const r = this.rooms[room.index]; if (!r.sirens || !this.enemies.some(e => !e.dead && e.room === room)) return; r.alarm = T.patrol.alarm; this.alarmAt.x = at.x; this.alarmAt.z = at.z;
  }
  /** Shots and bangs keep it going. */
  stir() { const r = this.room; if (r.alarm > 0) r.alarm = T.patrol.alarm; }
  /** Counts it down while nobody sees the hero; then everybody goes back to the beat. */
  private updateAlarm(dt: number) {
    this.rooms.forEach((r, i) => {
      if (r.alarm > 0) { const crew = this.enemies.filter(e => !e.dead && e.room === r.room); if (crew.some(e => e.onto)) this.stir(); for (const e of crew) if (e.lost > 3.5) e.settle(); /* cannot find them any more, so it goes and looks */ r.alarm -= dt; if (!crew.length || i !== this.cur) r.alarm = 0; else if (r.alarm <= 0) { r.alarm = 0; for (const e of crew) e.settle(); this.hud.toast('The alarm is off. They gave up', 'good', 2.2); } }
      r.sirens?.set(Math.min(1, r.alarm * 1.5), this.time);
    }); sound.siren(this.room.alarm > 0 ? T.patrol.alarm - this.room.alarm < 3 ? 1 : 0.6 : 0);
  }
  /** One of a crew that knew nothing has noticed the hero. */
  spotted(e: Enemy) { this.hear('spawn', e.x, e.z); if (!this.hot) sound.play('alarm', 0, 0, 1, 0, 0.5); }
  /** Up close, from behind. */
  /** In a guarded room where nobody has noticed anything yet. */
  private get sneaking() { return !this.hot && this.enemies.some(e => !e.dead && e.watch && e.room === this.room.room); }
  private takeDown(e: Enemy) {
    const p = this.player, dx = e.x - p.x, dz = e.z - p.z, l = Math.hypot(dx, dz) || 1; p.yaw = Math.atan2(dx, dz); this.jab = 1; this.shake(0.25); this.hear('slam', e.x, e.z); e.takeDown({ x: dx / l * 0.5, z: dz / l * 0.5 });
  }
  /** The blow of a takedown or of the gun's stock, 1 to 0. */ private jab = 0; private buttAt = 0;
  /** At arm's length the trigger swings the gun: the nearest mutant in front takes the stock and staggers back. */
  private butt() {
    const p = this.player; if (this.time < this.buttAt || p.air) return; let e: Enemy | null = null, near = P.buttReach;
    for (const x of this.enemies) { const dx = x.x - p.x, dz = x.z - p.z, d = Math.hypot(dx, dz) - x.radius, a = Math.atan2(dx, dz) - p.yaw; if (!x.dead && x.feet < 1.3 && !x.air?.up && d < near && Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 0.9) { near = d; e = x; } }
    if (!e) return; const dx = e.x - p.x, dz = e.z - p.z, l = Math.hypot(dx, dz) || 1; this.buttAt = this.time + P.buttEvery; this.jab = 1; p.cool = Math.max(p.cool, 0.3); this.shake(0.2); this.hear('slam', e.x, e.z);
    this.fx.add({ at: { x: e.x - dx / l * 0.3, y: 1.25 * e.scale, z: e.z - dz / l * 0.3 }, size: 0.35, end: 0.9, life: 0.14, sprite: 'star', color: '#fff0c0', glow: 2 }); const d = e.hurt(mutant('Grunt', e.level).health * P.buttShare, { x: dx, z: dz }, false, true); e.stagger(dx / l, dz / l); this.report(e, d, false);
  }
  private queueWave(r: RoomState) { for (const u of r.room.spec.waves[r.wave]) for (let i = 0; i < u.count; i++) r.queue.push({ role: u.role, level: u.level }); r.queue.sort(() => Math.random() - 0.5); r.queue.sort((a, b) => +(b.role === 'Boss') - +(a.role === 'Boss')); r.wave++; }
  /** The boss on his way in (raid/entrance.ts). */ entrance: Entrance | null = null;
  /** The scene is over, or somebody walked out of it. */
  private curtain() { if (!this.entrance) return; this.entrance = null; for (const e of this.bodies) e.rig.root.visible = true; this.rig.root.visible = true; this.hud.meet(null); this.hud.finale(false); }
  /** He has the stage to himself: everybody else is out of the picture until he is done. */
  private meet(e: Enemy, door: { ox: number; oz: number }) { this.entrance = new Entrance(this, e, door); for (const x of this.bodies) x.rig.root.visible = x === e; this.rig.root.visible = this.arms.rig.root.visible = false; for (const x of this.shots) if (x.mesh) this.scene.remove(x.mesh); this.shots = []; this.bolts.count = 0; this.strikes = []; }
  summon(role: Role, level: number, n: number) { for (let i = 0; i < n; i++) this.room.queue.push({ role, level }); }
  get alive() { return this.enemies.filter(e => !e.dead && e.room === this.room.room).length; }
  get left() { const r = this.room; return this.alive + r.queue.length + (this.night ? 0 : r.room.spec.waves.slice(r.wave).reduce((a, w) => a + w.reduce((x, u) => x + u.count, 0), 0)); }

  private updateRooms(dt: number) {
    const p = this.player; this.updateAlarm(dt);
    if (p.alive) this.rooms.forEach((r, i) => { const dx = p.x - r.room.x, dz = p.z - r.room.z; let far = 0; for (let k = 0; k < 6; k++) { const n = sideDir(k); far = Math.max(far, dx * n.x + dz * n.z); } if (i !== this.cur && (far < APOTHEM - 2 || (far < APOTHEM && this.doors.every(d => Math.hypot(p.x - d.x, p.z - d.z) > 6.5)))) this.enterRoom(i); }); // past the doorway, or along the wall next to it
    const r = this.room;
    if (r.state === 'fight') {
      r.next -= dt;
      const up = r.queue.findIndex(u => !isFlyer(u.role) || this.flying < T.mutants.fly.most); if (up >= 0 && r.next <= 0 && this.alive < (this.night ? crowd(this.night.night, r.wave) : R.maxAlive)) {
        const far = r.room.spawns.filter(s => s.open <= 0.05).sort((a, b) => Math.hypot(b.ox - p.x, b.oz - p.z) - Math.hypot(a.ox - p.x, a.oz - p.z)), s = far[Math.floor(Math.random() * Math.min(3, far.length))] ?? r.room.spawns[0], u = r.queue.splice(up, 1)[0];
        s.open = 1; r.next = this.stock ? 0.8 : 0.38; const e = isFlyer(u.role) ? new Flyer(this, u.role, u.level, r.room, s) : new Enemy(this, u.role, u.level, r.room, s, false, null, this.somebody(u.role)); if (e.special) { const who = SPECIALS[e.special]; this.tip(`special ${e.special}`, who.tip); this.hear('roar', s.x, s.z); } if (this.stock && (u.role === 'Grunt' || u.role === 'Bomber')) e.greedy = this.thieves++ % 2 === 0; this.enemies.push(e); this.hear('spawn', s.x, s.z); if (u.role !== 'Boss') for (let i = 0; i < 6; i++) this.fx.add({ at: { x: s.ox, y: 0.3, z: s.oz }, vel: { x: Math.random() * 3 - 1.5, y: 0.8, z: Math.random() * 3 - 1.5 }, drag: 2, size: 0.3, end: 0.9, life: 0.8, sprite: 'puff', color: '#cfe8d8' });
        const about = isKin(u.role) ? T.mutants.kin[u.role].tip : isFlyer(u.role) ? T.mutants.fly[u.role].tip : ''; if (about) this.tip(u.role, about);
        if (u.role === 'Boss') this.meet(e, s);
      }
      if (!r.queue.length && r.wave < r.room.spec.waves.length && this.alive <= (this.stock || this.night ? 0 : R.nextWaveAt)) { this.queueWave(r); r.next = 1; if (this.stock) { r.next = 2.5; this.offerIn = 0.8; } if (this.night) { r.next = this.night.next(r.wave); this.grit = !!this.has('grit'); } else this.hud.toast(`Wave ${r.wave} of ${r.room.spec.waves.length}`, 'warn'); }
      if (!r.done && r.overload < 0 && !r.queue.length && r.help > 0 && this.alive < 4) { r.help--; r.queue.push({ role: 'Grunt', level: r.room.spec.waves[0][0].level }); r.next = 2.4; }
      if (r.done && !this.last && !r.queue.length && !this.alive && r.wave >= r.room.spec.waves.length) this.clearRoom(r);
    }
    for (const x of this.rooms) for (const s of x.room.spawns) { if (s.open > 0) s.open = Math.max(0, s.open - dt / 1.3); s.door.position.y = 1.75 + Math.min(1, Math.sin(Math.min(1, (1 - s.open) * 1.3) * Math.PI) * 1.6) * (s.open > 0 ? 2.6 : 0); }
    for (const d of this.doors) {
      const a = this.rooms[d.a], b = this.rooms[d.b], locked = a.state === 'fight' || b.state === 'fight' || (a.state !== 'clear' && b.state !== 'clear'), want = !locked && Math.hypot(p.x - d.x, p.z - d.z) < 8;
      if (want !== d.want) { d.want = want; this.hear('door', d.x, d.z); } d.open = damp(d.open, want ? 1 : 0, 7, dt); if (d.open < 0.01) d.open = 0; d.solid.off = d.open > 0.55;
      d.leaves[0].position.x = -1.25 - d.open * 2.3; d.leaves[1].position.x = 1.25 + d.open * 2.3; (d.lamp as THREE.ShaderMaterial).uniforms.c.value.set(locked ? '#ff2a1e' : '#3dff5a');
    }
    const vis = new Set([this.cur]); for (const d of this.doors) { if (d.a !== this.cur && d.b !== this.cur) continue; if (d.open > 0.01 || this.room.room.open) { vis.add(d.a); vis.add(d.b); } } this.vis = vis; for (const e of this.enemies) { const on = vis.has(e.room.index), root = e.rig.root; if (on !== !!root.parent) { if (on) this.scene.add(root); else this.scene.remove(root); } }
    this.rooms.forEach((x, i) => { x.room.group.visible = vis.has(i); }); for (const d of this.doors) d.group.visible = vis.has(d.a) || vis.has(d.b); this.outside.visible = this.rooms.some((x, i) => x.room.open && vis.has(i));
    const hot = r.state === 'fight' || !!r.room.spec.mood && this.enemies.some(e => !e.dead && !e.watch && e.room === r.room); if (hot !== this.hot) { this.hot = hot; this.hud.fight(hot); } this.prey = p.alive && this.state === 'play' ? prey(this) : null; this.victim = this.act ? null : this.findVictim();
    this.solids = [...this.rooms.filter((_, i) => vis.has(i)).flatMap(x => x.room.solids), ...this.doorSolids];
    // the chest, and the stack the ship comes for
    const c = r.room.chest;
    if (r.state === 'clear' && !r.looted && this.cur && c && Math.hypot(c.x - p.x, c.z - p.z) < 2.6 && p.alive) this.openChest(r);
    if (c && r.looted) c.lid.rotation.x = damp(c.lid.rotation.x, -1.9, 9, dt);
    r.room.stash.forEach((c, i) => { const f = r.stash[i]; if (f && p.alive && this.state === 'play' && Math.hypot(c.x - p.x, c.z - p.z) < 1.9) this.openCrate(r, i, f); if (!r.stash[i]) c.lid.rotation.x = damp(c.lid.rotation.x, -1.9, 11, dt); });
    const h = r.room.haul;
    if (h) { h.load.update(this.state === 'haul' && !this.stock ? this.stateTime : -1, this.time); if (!this.stock && r.state === 'clear' && r.looted && this.state === 'play' && p.alive && Math.hypot(h.x - p.x, h.z - p.z) < 2.3) { this.state = 'haul'; this.stateTime = 0; this.hud.finale(true); } }
  }
  private clearRoom(r: RoomState) {
    if (this.night) { this.end(true); return; }
    r.state = 'clear'; this.cleared++; this.clock += R.secondsPerRoom; this.xp += R.xpPerRoom * this.scaleXp; this.shots = this.shots.filter(s => s.kind !== 'enemy'); this.strikes = []; this.powers?.end(); this.powers = null; sound.play('clear'); const hq = r.room.spec.type === 'hq';
    if (this.stock) { this.bankLoot(r); r.looted = true; this.hud.banner('Base defended', `${this.spec.name} runs for the hills`); this.state = 'haul'; this.stateTime = -1; return; }
    this.hud.banner(hq ? 'Base cleared' : 'Room cleared', hq ? 'Open the vault for the ship' : `+${R.secondsPerRoom} seconds`); if (!r.room.chest) { this.bankLoot(r); r.looted = true; } if (!hq && this.rooms.some(x => x.state === 'idle')) this.offerIn = 1.1;
    for (const s of this.slots) if (s) s.reserve = Math.min(s.w.magazine * P.reserveMagazines, s.reserve + s.w.magazine);
  }
  /* ---------- powers between rooms ---------- */
  private updateChoice(real: number) {
    const c = this.choice!, i = this.input; c.t += real; c.x += i.dx; if (Math.abs(c.x) > 70) { c.on = THREE.MathUtils.clamp(c.on + Math.sign(c.x), 0, c.cards.length - 1); c.x = 0; }
    const by = +i.pressed.has('ArrowRight') - +i.pressed.has('ArrowLeft'); if (by) c.on = THREE.MathUtils.clamp(c.on + by, 0, c.cards.length - 1); this.hud.choosing();
    if (c.t < 0.45) return; // the trigger finger is still busy
    const key = c.cards.findIndex((_, n) => i.pressed.has(`Digit${n + 1}`)); if (key >= 0) this.pickBoost(key); else if (i.pressed.has('Enter') || (!touch && i.clicked.has(0))) this.pickBoost(c.on);
  }
  pickBoost(n: number) {
    const b = this.choice?.cards[n], p = this.player; if (!b) return; this.boosts.push(b.id); this.choice = null; this.hud.choose(null); this.input.release(); sound.play('level'); this.hud.toast(`${b.name}: ${b.text}`, 'good'); this.fx.shell({ x: p.x, y: 1, z: p.z }, 0.3, 4, 0.5, b.color, 2);
    if (b.id === 'tough') { p.maxHp = Math.round(p.maxHp * 1.3); p.hp = p.maxHp; } if (b.id === 'mind') for (const k of this.skills) { k.cooldown *= 0.65; k.ready = Math.min(k.ready, this.time + k.cooldown); } if (b.id === 'grit') this.grit = true;
  }
  /** One more kill in the row: every step pays gold and more experience. */
  private chain(xp: number) {
    const s = this.streak, before = streakStep(s.n); s.n++; s.t = STREAK.gap; s.best = Math.max(s.best, s.n); const at = streakStep(s.n), p = this.player; this.xp += xp * (1 + at * STREAK.xp);
    if (at > before) { this.hud.streak(at); sound.play('rage', 0, 0, 1 + at * 0.08); if (!this.spec.drill) this.coin(p.x, 2.4, p.z, true); }
  }
  private freezeAll(r: number, seconds: number, damage: number) {
    const p = this.player, at = { x: p.x, y: 1, z: p.z }; sound.play('frost'); this.shake(0.3); this.fx.shell(at, 0.5, r, 0.7, '#5fd4ff', 2.2); for (let i = 0; i < 26; i++) { const a = i / 26 * 6.28; this.fx.add({ at, vel: { x: Math.cos(a) * 13, y: 1, z: Math.sin(a) * 13 }, drag: 1.2, g: 3, size: 0.16, end: 0.03, life: 0.8, sprite: 'shard', color: '#bff0ff', glow: 1.5, spin: 5 }); }
    for (const e of this.enemies) if (!e.dead && !e.away && !this.powers?.parts(p, e) && Math.hypot(e.x - p.x, e.z - p.z) < r) { e.freeze = seconds * (e.role === 'Boss' ? 0.4 : 1); if (damage) this.report(e, e.hurt(damage, { x: 0, z: 0 }, false, true), false); }
  }
  /** How close to death it feels, 0 to 1. A kill or a heal brings the colour back for a moment. */
  dying = 0; private relief = 0; private pulse = 0;
  private updateDying(real: number) {
    const p = this.player, low = p.alive && this.state === 'play' ? THREE.MathUtils.clamp((0.42 - p.hp / p.maxHp) / 0.3, 0, 1) : 0, u = this.pipe.look.uniforms; this.relief = Math.max(0, this.relief - real * 1.6);
    this.dying = damp(this.dying, low * (1 - 0.75 * Math.min(1, this.relief)), low > this.dying ? 5 : 9, real); if (this.dying < 0.004) this.dying = 0; u.uDying.value = this.dying;
    if (this.dying > 0.12) { const was = this.pulse; this.pulse += real * (0.95 + this.dying * 0.75); if (Math.floor(this.pulse) > Math.floor(was)) sound.play('heart', 0, 0, 1, 0, 0.45 + this.dying * 0.75); }
    const t = this.pulse % 1; u.uBeat.value = this.dying > 0.12 ? Math.exp(-t * 7) + 0.7 * Math.exp(-Math.abs(t - 0.24) * 16) : 0; sound.dull(this.dying);
  }
  private get scaleXp() { return 1 + 0.5 * (this.spec.level - 1); }
  private bankLoot(r: RoomState) { for (const k of RES) if (r.room.spec.loot[k]) this.loot[k] = (this.loot[k] ?? 0) + r.room.spec.loot[k]!; }
  private openChest(r: RoomState) {
    r.looted = true; const c = r.room.chest!, l = r.room.spec.loot; this.hear('chest', c.x, c.z); this.fx.add({ at: { x: c.x, y: 1, z: c.z }, size: 0.8, end: 1.8, life: 0.25, sprite: 'star', color: '#ffd23c', glow: 2 });
    for (const k of RES) if (l[k]) for (let i = 0; i < 9; i++) this.orb(c.x, 0.9, c.z, k, l[k]! / 9, true); for (let i = 0; i < 3; i++) this.orb(c.x, 0.9, c.z, 'ammo', 0.34, true);
    if (r.room.spec.goal) { const won = prizes(Math.random, [...this.s.weapons, ...this.found], this.level + Math.floor(this.spec.level / 3), this.spec.name === 'Miners 1', this.s.techs), a = Math.atan2(r.room.z - c.z, r.room.x - c.x); won.forEach((w, i) => { const b = a + (i - (won.length - 1) / 2) * 0.95; this.lay(w, c.x + Math.cos(b) * 2.5, c.z + Math.sin(b) * 2.5); }); return; }
    if (!this.spec.drill && Math.random() < R.chestWeaponChance + (r.room.spec.type === 'hq' ? 0.65 : 0)) this.drop(c.x, c.z, r.room.spec.type === 'hq' ? 1 + (this.spec.alert ?? 0) : 0);
  }
  private partsFound = 0;
  /** The parts of one gun, spread over crates before the last room. */
  private hideParts() { const all = this.rooms.slice(1, -1).flatMap(r => r.stash.map((_, i) => ({ r, i }))); if (all.length > PARTS) for (let n = 0; n < PARTS; n++) { const { r, i } = all.splice(Math.floor(Math.random() * all.length), 1)[0]; r.stash[i] = 'part'; } }
  private openCrate(r: RoomState, i: number, f: Find) {
    const c = r.room.stash[i], kinds = RES.filter(k => k in r.room.spec.loot), res = kinds[Math.floor(Math.random() * kinds.length)] ?? 'metal', p = this.player; r.stash[i] = null; this.hear('chest', c.x, c.z); this.fx.add({ at: { x: c.x, y: 0.7, z: c.z }, size: 0.4, end: 1, life: 0.22, sprite: 'star', color: '#7dffe4', glow: 2 });
    if (f === 'res') for (let n = 0; n < 4; n++) this.orb(c.x, 0.7, c.z, res, Math.round((this.spec.worth ?? 0) * R.crateShare / 4), true);
    else if (f === 'ammo') for (let n = 0; n < 2; n++) this.orb(c.x, 0.7, c.z, 'ammo', 0.4, true);
    else if (f === 'gold') this.orb(c.x, 0.7, c.z, 'gold', 1, true);
    else if (++this.partsFound < PARTS) { sound.play('loot'); this.hud.toast(`Gun part ${this.partsFound} of ${PARTS}`, 'good'); }
    else { this.hud.toast('All gun parts found. It is yours', 'good'); this.drop(p.x, p.z, 1); }
  }
  /** How much of the gold lying about this base still has; the later ones keep theirs locked away. */ private get purse() { return goldShare(this.spec.name, this.spec.level); }
  private coin(x: number, y: number, z: number, home: boolean) { if (Math.random() < this.purse) this.orb(x, y, z, 'gold', 1, home); }
  private orb(x: number, y: number, z: number, res: Orb['res'], amount: number, home: boolean) { const a = Math.random() * 6.28, k = 1.5 + Math.random() * 3; this.orbs.push({ x, y, z, vx: Math.cos(a) * k, vy: 4 + Math.random() * 3, vz: Math.sin(a) * k, age: 0, res, amount, home }); }
  private drop(x: number, z: number, min = 0) {
    const item = rollWeapon(Math.random, 0, this.level + Math.floor(this.spec.level / 3), min, this.s.techs), a = Math.random() * 6.28; this.lay(item, x + Math.cos(a) * 1.5, z + Math.sin(a) * 1.5);
  }
  lay(item: WeaponItem, x: number, z: number) {
    const pos = { x, z }; this.push(pos, 0.7); const group = new THREE.Group(), color = rarityColor(item.rarity), mesh = weaponMesh(item.alias, item.rarity);
    mesh.scale.setScalar(1.15); mesh.position.y = 0.95; const tall = 2.2 + item.rarity * 0.9, beam = new THREE.Mesh(new THREE.CylinderGeometry(0.12 + item.rarity * 0.05, 0.3, tall, 12, 1, true), beamMaterial(color)); beam.position.y = tall / 2; group.add(mesh, beam); group.position.set(pos.x, 0, pos.z); this.scene.add(group); this.drops.push({ item, x: pos.x, z: pos.z, group, beam, age: 0 }); this.hear(item.rarity > 1 ? 'rare' : 'loot', pos.x, pos.z);
  }

  /** Everything breakable takes damage here. A barrel burns higher with every hit and never goes up without that warning, except in a blast. */
  private strike(q: Prop, damage: number, blast = false) {
    if (q.dead) return; q.hurtAt = this.time; if (q.kind === 'barrel') { if (blast) q.fuse = q.fuse < 0 ? 0.1 : q.fuse; else { if (q.hp === q.maxHp) this.hear('fire', q.at.x, q.at.z); q.hp -= Math.min(damage, q.maxHp * 0.3); this.hud.mark(q.hp > 0 ? 'hit' : 'kill'); } this.hear('ping', q.at.x, q.at.z); return; }
    q.hp -= damage; this.hud.number(new THREE.Vector3(q.at.x, 2.7, q.at.z), Math.max(1, Math.round(damage)), false); this.hud.mark(q.hp > 0 ? 'hit' : 'kill'); if (q.hp > 0) { this.hear('ping', q.at.x, q.at.z); return; }
    q.break(); for (let i = 0; i < 2; i++) this.orb(q.at.x, 1, q.at.z, 'ammo', 0.5, true); const r = this.room, n = this.props.filter(x => x.kind === 'cooler' && !x.dead).length, job = this.job; this.fx.explode(q.at, 1.6, q.glow); this.fx.shell(q.at, 0.4, 3, 0.5, q.glow, 2); this.debris.burst(q.at, 8, ['#dfe5f2', q.glow, '#2a2f46'], 5); this.shake(0.5); this.hold(0.07); this.hear('boom', q.at.x, q.at.z);
    if (n) this.hud.toast(n === 1 ? `One ${job.part} left` : `${n} ${job.part}s left`, 'good'); else { r.overload = BLAST.countdown; r.queue.length = 0; this.hud.banner('Overload', `Get away from the ${job.core}`); this.telegraph(r.room.x, r.room.z, BLAST.furnace, BLAST.countdown); sound.play('alarm'); }
  }
  /** A blast that does not care whose side anybody is on: `share` is the part of a mutant's health it takes. */
  wreck(at: THREE.Vector3, r: number, share: number, skip: Prop | null, harm = 0.6) {
    noise(this, at.x, at.z, T.patrol.blast); for (const e of this.enemies) { if (e.dead || e.away || this.powers?.parts(at, e)) continue; const dx = e.x - at.x, dz = e.z - at.z, d = Math.hypot(dx, dz, e.flies ? e.up(0.5) - at.y : 0); if (d > r + e.radius) continue; const l = Math.max(0.2, d), k = e.role === 'Boss' ? 0.12 : 1; this.report(e, e.hurt(e.maxHp * share * k * (1 - d / r * 0.4) / (1 - e.dr), { x: dx / l * 2.4, z: dz / l * 2.4 }, false, true), false); if (!e.dead) { e.burn = 2.5; e.burnDps = e.maxHp * 0.12 * k; } }
    for (const q of this.props) if (q !== skip && !q.dead && Math.hypot(q.at.x - at.x, q.at.z - at.z) < r) { if (q.kind === 'barrel') q.fuse = q.fuse < 0 ? 0.1 + Math.random() * 0.12 : q.fuse; else this.strike(q, q.maxHp * 0.4); }
    const p = this.player, d = Math.hypot(p.x - at.x, p.z - at.z); if (d < r * 0.85) this.hurtPlayer(p.maxHp * harm * (1 - d / r * 0.5), this.spec.level * 10, at.x, at.z);
  }
  /** A lick of fire after the first hit, a blaze with black smoke just before the end. */
  private flames(q: Prop, heat: number, dt: number) {
    const big = q.kind === 'cooler', wide = big ? 0.5 : 0.3, tall = big ? 2 : 1.15, rnd = () => (Math.random() - 0.5) * 2;
    for (let n = (10 + heat * 70) * dt; n > Math.random(); n--) { const low = Math.random() < heat * 0.6, a = Math.random() * 6.28, r = low ? q.r * 0.95 : wide * heat; this.fx.add({ at: { x: q.at.x + Math.cos(a) * r, y: low ? 0.3 + Math.random() * tall : tall + 0.1, z: q.at.z + Math.sin(a) * r }, vel: { x: rnd() * 0.25, y: 1.1 + heat * 2.8, z: rnd() * 0.25 }, size: (0.12 + heat * heat * 0.52) * (big ? 1.3 : 1), end: 0.03, life: 0.3 + heat * 0.35, sprite: 'puff', color: Math.random() < 0.35 ? '#ffd23c' : heat > 0.6 && Math.random() < 0.5 ? '#ff4a1a' : '#ff8a1f', glow: 1.8 }); }
    if (heat > 0.45 && Math.random() < heat * 14 * dt) this.fx.add({ at: { x: q.at.x + rnd() * 0.2, y: tall + 0.6 + heat, z: q.at.z + rnd() * 0.2 }, vel: { x: rnd() * 0.3, y: 1.8, z: rnd() * 0.3 }, size: 0.25, end: 0.8, life: 1, sprite: 'puff', color: '#2a2430' });
  }
  private updateProps(dt: number) {
    const r = this.room, c = r.room, { blast } = this.job;
    for (const q of r.props) {
      if (q.dead) continue; const heat = q.heat; if (!heat) continue; this.flames(q, heat, dt); if (q.kind !== 'barrel') continue;
      let up: boolean; if (q.fuse >= 0) up = (q.fuse -= dt) <= 0; else up = (q.hp -= q.maxHp * dt / 8) <= 0; if (!up) continue; // left alone it burns up slowly
      q.break(); this.fx.explode(q.at, 3.4, '#ff6a1a'); this.fx.shell(q.at, 0.5, BLAST.barrel, 0.4, '#ffb04a', 2.2); this.debris.burst(q.at, 9, ['#e8202a', '#ffd23c', '#3a2a30'], 7); this.shake(0.7); this.hold(0.06); this.hear('boom', q.at.x, q.at.z); this.flash.position.set(q.at.x, 1.6, q.at.z); this.flash.intensity = 120; this.wreck(q.at, BLAST.barrel, 1.5, q);
    }
    if (r.overload < 0) return; const was = Math.ceil(r.overload); r.overload -= dt; this.shakeK = Math.max(this.shakeK, 0.25 + (1 - r.overload / BLAST.countdown) * 0.35); if (Math.ceil(r.overload) < was && r.overload > 0) sound.play('tick');
    const a = Math.random() * 6.28; this.fx.add({ at: { x: c.x + Math.cos(a) * 2.6, y: 1.5 + Math.random() * 4, z: c.z + Math.sin(a) * 2.6 }, vel: { x: Math.cos(a) * 5, y: 1.5, z: Math.sin(a) * 5 }, drag: 2, size: 0.3, end: 0.8, life: 0.5, sprite: 'puff', color: Math.random() < 0.5 ? blast : '#e8e4f0', glow: 1.4 });
    if (r.overload > 0) return; r.overload = -1; r.done = true; const at = new THREE.Vector3(c.x, 2.2, c.z); char(c.core!, blast); this.fx.explode(at, 7, blast); for (let i = 0; i < 6; i++) this.fx.explode(new THREE.Vector3(c.x + Math.cos(i * 1.047) * 4.5, 0.8, c.z + Math.sin(i * 1.047) * 4.5), 2.6, blast);
    this.fx.shell(at, 1, 17, 0.8, blast, 2.4); this.debris.burst(at, 26, [this.owner.trim, blast, '#8792b0'], 10); this.shake(1.4); this.hold(0.12); sound.play('boom'); sound.play('slam'); this.wreck(at, BLAST.furnace, 1.5, null); for (const e of this.enemies) if (!e.dead && e.room === c) { const dx = e.x - c.x, dz = e.z - c.z, l = Math.hypot(dx, dz) || 1; e.hurt(1e6, { x: dx / l * 2.4, z: dz / l * 2.4 }, false); }
  }
  onKill(e: Enemy, head: boolean, iced = false, dir = { x: 0, z: 0 }, byGuard = false) {
    const p = this.player, mid = { x: e.x, y: e.up(0.65), z: e.z }; this.match?.down(e); if (!byGuard) this.hold(head || e.role === 'Boss' ? 0.08 : 0.045); if (head) this.fovNow -= 3; const r = this.room, dive = p.dive > 0 && this.skills.find(k => k.id === 'dive'); if (dive) dive.ready -= 3;
    if (p.alive && this.state === 'play' && !this.last && r.state === 'fight' && r.done && !r.queue.length && r.wave >= r.room.spec.waves.length && !this.alive && !e.flies) this.endFight(e);
    if (iced) { this.debris.burst(mid, 14, ['#9fe6ff', '#dff7ff', '#4ab4ea'], 5); this.fx.shell(mid, 0.3, 3, 0.4, '#8fe8ff', 2); sound.play('frost'); this.blast(new THREE.Vector3(mid.x, mid.y, mid.z), 3, e.maxHp * 0.8, e); } else this.debris.burst(mid, e.role === 'Boss' ? 20 : 6, PLATES[e.role], 4.2, { x: dir.x * 0.4, z: dir.z * 0.4 });
    if (r.room.spec.mood && e.room === r.room) { // out of the fight and into the calm again
      if (e.watch && !r.alarm) { this.xp += R.xpPerKill[e.role] * 0.5 * this.scaleXp; this.coin(e.x, 1, e.z, true); this.hud.toast('They never saw you', 'good', 1.6); } if (!this.alive) { this.hud.banner('Area clear', 'Nobody left to raise the alarm'); sound.play('clear'); }
    }
    if (byGuard) { this.xp += R.xpPerKill[e.role] * 0.5; this.hear('kill', e.x, e.z); this.fx.stain(e.x, e.z, 0.7 * e.scale, '#1d6b34'); return; }
    this.kills++; this.night?.killed(e, head); this.relief = 1.25; if (head) this.headshots++; this.chain(R.xpPerKill[e.role] * (1 + 0.5 * (e.level - 1)) * (e.def?.champ ? T.mutants.champion.xp : 1)); this.hear('kill', e.x, e.z);
    if (this.has('drain') && p.alive) p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.06 * this.has('drain')); if (this.has('chill') && this.kills % 10 === 0) this.freezeAll(9, 2.6, 0);
    if (head && this.has('pop')) { this.fx.explode(new THREE.Vector3(mid.x, mid.y, mid.z), 2.4, '#ffb02e'); this.hear('boom', e.x, e.z); this.blast(new THREE.Vector3(mid.x, mid.y, mid.z), 3.6, e.maxHp * 1.1 / (1 - e.dr), e); } this.hud.mark('kill'); this.hud.kill(e.name, head); const h = new THREE.Vector3(e.x, e.up(0.7), e.z), wet = BLOOD(e.role); if (wet) this.fx.blood(h, new THREE.Vector3(0, 0, 0), 12, e.flies ? wet : '#3dbb52'); else this.fx.explode(h, 1.1); if (!e.flies) this.fx.stain(e.x, e.z, 0.7 * e.scale, '#1d6b34');
    if (head) { this.fx.blood(new THREE.Vector3(e.x, e.height, e.z), new THREE.Vector3(0, 0.4, 0), 9, '#5fe07a'); sound.play('head'); }
    if (Math.random() < R.ammoDropChance) this.orb(e.x, 1, e.z, 'ammo', 0.4, false); if (!this.spec.drill && Math.random() < 0.02) this.coin(e.x, 1, e.z, false);
    if (e.special) { for (let i = 0; i < 2; i++) this.coin(e.x, 1, e.z, true); this.orb(e.x, 1, e.z, 'ammo', 0.5, true); this.xp += R.xpPerKill.Sniper * this.scaleXp; this.fx.explode(h, 2, SPECIALS[e.special].look.color); }
    if (!this.spec.drill && !this.match && Math.random() < (e.special ? T.mutants.special.drop : e.def?.champ ? T.mutants.champion.drop : R.dropChance[e.role])) this.drop(e.x, e.z, e.special ? 1 : e.def ? e.def.champ ? 1 : 2 : 0); if (e.role === 'Boss') { this.shake(1); this.fx.explode(h, 4); sound.play('boom'); this.room.queue.length = 0; for (const o of this.enemies) if (!o.dead && o.room === e.room) o.hurt(1e6, { x: 0, z: 1 }, false); }
  }

  /* ---------- player ---------- */
  hurtPlayer(raw: number, meta: number, fromX: number, fromZ: number) {
    const p = this.player; if (this.last || this.time < p.safe || !p.alive || this.state !== 'play' || p.dodge > 0.25) return;
    p.hp -= damageTaken(raw, playerDR(this.suit.defense, meta)); this.regenAt = this.time + P.regenDelay; this.hurtK = 1; this.rig.hit(); this.shake(0.22); this.input.rumble(0.7, 0.4, 140); sound.play('hurt'); this.hud.hurtFrom(fromX, fromZ);
    if (this.has('spikes') && this.time - this.spikeAt > 1.2) { this.spikeAt = this.time; const at = new THREE.Vector3(p.x, 1, p.z); this.fx.shell(at, 0.4, 5, 0.35, '#c98cff', 2.2); this.hear('ping', p.x, p.z); this.blast(at, 5, 14 * (1 + S.damagePerPlayerLevel * (this.level - 1))); }
    if (p.hp <= 0 && this.grit) { this.grit = false; p.hp = p.maxHp * 0.25; p.safe = this.time + 1.8; this.hud.toast('Not today', 'good'); this.fx.shell({ x: p.x, y: 1, z: p.z }, 0.3, 5, 0.5, '#fff0a0', 2.4); sound.play('shield'); }
    if (p.hp > 0) return; p.hp = 0; p.frozen = 0; this.act = null; this.streak.n = 0; p.alive = false; this.state = 'dead'; this.stateTime = 0; if (this.match) { this.match.deaths++; this.match.score(false); } else this.lives--; this.rig.die(new THREE.Vector3((p.x - fromX) * 0.3, 2, (p.z - fromZ) * 0.3).clampLength(1, 3.5), false); this.hud.died(this.lives);
  }
  /** Asked once, when the last life is gone: the raid stands still until `secondWind` or the end. */ onLast: (() => void) | null = null;
  secondWind() { this.lives = 0; this.revive(); }
  private revive() {
    const p = this.player, d = this.doors.find(x => x.b === this.cur) ?? this.doors.find(x => x.a === this.cur), r = this.room.room;
    if (this.cur && d) { const dx = r.x - d.x, dz = r.z - d.z, l = Math.hypot(dx, dz); p.x = r.x - dx / l * (APOTHEM - 3); p.z = r.z - dz / l * (APOTHEM - 3); p.yaw = Math.atan2(dx, dz); const h = this.powers?.hot; if (h) { p.x = h.x - dx / l * (h.r - 1); p.z = h.z - dz / l * (h.r - 1); } } else { p.x = r.x + 0.8; p.z = r.z; } this.match?.enter(p);
    this.push(p, 0.45); for (const e of this.enemies) if (!e.dead) e.settle(); p.hp = p.maxHp; p.sta = p.maxSta; p.alive = true; p.vx = p.vz = 0; p.feet = p.vy = 0; p.dodge = 0; p.reload = 0; p.pitch = 0; this.rig.stand(); this.state = 'play'; this.regenAt = this.time; this.hud.died(-1); this.fx.shell({ x: p.x, y: 1, z: p.z }, 0.3, 5, 0.6, '#5fd4ff', 2); sound.play('heal');
    p.safe = this.time + 2; // time to look around, with everybody else still moving
    for (const s of this.slots) if (s) { s.ammo = s.w.magazine; s.reserve = Math.max(s.reserve, s.w.magazine * 3); }
  }

  /** What the use button would do now: `hold` where a tap should still reload. */
  get use() { return this.victim ? 'now' : this.near ? 'hold' : this.prey || this.night?.deal ? 'now' : ''; }
  /** Thumbs are less exact than a mouse. While firing or aiming, the view leans towards the mutant next to the crosshair, and swipes slow down over it. Returns that slowdown. */
  private assist(dt: number) {
    const p = this.player, i = this.input, held = i.buttons.has(0) || i.buttons.has(2), auto = !i.pad && !!this.s.settings.autoFire, help = this.s.settings.aimAssist ?? true, o = this.camera.position, to = new THREE.Vector3(); let best = held || auto ? 0.24 : 0.12, yaw = 0, pitch = 0, on = false, found: unknown = null;
    const marks = [...this.enemies.filter(e => !e.dead && !e.away && !e.air?.up).map(e => ({ of: e as object, x: e.x, y: e.flies ? e.up(0.5) : e.top * 0.78, z: e.z, r: e.flies ? 0.75 : 0.6, up: e.flies ? 0.4 : e.top * 0.42, down: e.flies ? 0.4 : e.top * 0.7, ...(e.exposed > 0 && (p.x - e.x) * Math.sin(e.yaw) + (p.z - e.z) * Math.cos(e.yaw) < 0 ? { y: e.weakAt(new THREE.Vector3()).y, up: 0.15, down: 0.15 } : {}) })), ...this.props.filter(q => !q.dead && q.kind === 'cooler').map(q => ({ of: q as object, x: q.at.x, y: q.at.y, z: q.at.z, r: 1.2, up: 0.8, down: 0.8 }))];
    for (const e of marks) {
      to.set(e.x - o.x, e.y - o.y, e.z - o.z); const d = to.length(), turn = Math.atan2(to.x, to.z) - p.yaw, a = Math.atan2(Math.sin(turn), Math.cos(turn)), b = Math.atan2(to.y, Math.hypot(to.x, to.z)) - p.pitch, wide = Math.atan(e.r * 0.7 / d), over = b < 0 ? Math.max(0, -b - Math.atan(e.up / d)) : Math.max(0, b - Math.atan(e.down / d)), miss = Math.hypot(Math.max(0, Math.abs(a) - wide), over), off = miss * (e.of === this.mark ? 0.6 : 1); // what the crosshair is on keeps it, however near something else runs past
      if (d > 45 || off > best || (off === best && e.of !== this.mark) || Math.cos(turn) < 0) continue; const dir = to.divideScalar(d), from = o.clone().addScaledVector(dir, this.camDist + 0.2); if (rayWorld(from, dir, d - this.camDist, this.solids) < d - this.camDist - e.r) continue; best = off; yaw = a; pitch = b; on = miss === 0; found = e.of;
    }
    this.mark = found; this.sure = on; if (!found || !help) return 1;
    // the thumb always wins: the pull is far weaker than a swipe, and near a target the swipe itself gets finer
    if ((held || auto) && !(this.sure && (i.dx || i.dy))) { const k = 1 - Math.exp(-dt * (i.pad ? i.dx || i.dy ? 2.5 : 6 : i.dx || i.dy ? 4 : held ? 11 : 7)); p.yaw += yaw * k; p.pitch += pitch * k; } return held || auto ? 0.55 : 0.7;
  }
  private updatePlayer(dt: number, real: number) {
    const p = this.player, hands = dt + (real - dt) * 0.35, down = p.dive > 0 || p.prone >= 0, i = this.input, k = i.down, g = this.gun, w = g.w, sens = 0.0021 * this.s.settings.sensitivity * (this.fovNow / 68);
    const thumb = touch && !i.pad, slow = touch || i.pad ? this.assist(real) : 1; p.yaw -= i.dx * sens * slow; p.pitch = THREE.MathUtils.clamp(p.pitch - i.dy * sens * slow, -1.15, 1.1);
    if (p.frozen > 0) { p.vx = p.vz = p.aim = p.sprint = 0; if ((p.frozen -= dt) <= 0) this.thaw(); return; } if (this.act) { this.updateAct(dt); return; }
    let mx = +k.has('KeyD') - +k.has('KeyA') + i.stick.x, mz = +k.has('KeyW') - +k.has('KeyS') + i.stick.y; const l = Math.max(1, Math.hypot(mx, mz)); mx /= l; mz /= l; const s = Math.sin(p.yaw), c = Math.cos(p.yaw), moving = !!(mx || mz), wx = s * mz - c * mx, wz = c * mz + s * mx;
    if (i.pressed.has('KeyC')) p.wantCrouch = !p.wantCrouch; if (i.pressed.has('ControlLeft')) this.held = p.wantCrouch = true; else if (this.held && !k.has('ControlLeft')) this.held = p.wantCrouch = false; // C switches, Ctrl holds
    if (i.pressed.has('Tab')) { this.nextView(); }
    if (i.pressed.has('Space') && !down && p.dodge <= 0.2) p.hop = 0.14;
    const ready = thumb && !!this.s.settings.autoFire && this.sure && (this.mark instanceof Enemy ? !this.mark.watch && !(this.mark.dazed > 0 && Math.hypot(this.mark.x - p.x, this.mark.z - p.z) < 6) : !this.sneaking); // a target in the crosshair ends a run and a top-up of the magazine, so the gun never sleeps; it keeps quiet while nobody has seen the hero
    if (ready && this.topUp && g.ammo) p.reload = 0; if (p.reload <= 0) this.topUp = false;
    const aiming = i.buttons.has(2) && p.reload <= 0, sprint = !down && !ready && k.has('ShiftLeft') && mz > 0.3 && !aiming && !i.buttons.has(0) && p.reload <= 0; if (sprint) p.wantCrouch = false;
    p.dodgeCd -= dt; if (i.pressed.has('AltLeft') && p.dodgeCd <= 0 && !down && !p.air) { p.dodge = 1; p.dodgeCd = P.dodgeCooldown * (this.has('runner') ? 0.5 : 1); if (this.has('roll') && g.ammo < w.magazine && g.reserve > 0 && g.item.power !== 'toss') { const n = Math.min(w.magazine - g.ammo, g.reserve); g.ammo += n; g.reserve -= n; sound.play('loaded'); this.hud.weapon(); } const n = Math.hypot(wx, wz); p.ddx = moving ? wx / n : -s; p.ddz = moving ? wz / n : -c; p.roll = p.ddx * s + p.ddz * c > 0.3; p.wantCrouch = false; p.reload = 0; if (this.gun.thrown) this.draw(); sound.play('dodge'); }
    p.crouch = damp(p.crouch, p.wantCrouch || down ? 1 : 0, 12, dt); p.aim = damp(p.aim, aiming ? 1 : 0, 15, real); p.sprint = damp(p.sprint, sprint && moving ? 1 : 0, 10, dt);
    if (!down) { let sp = aiming ? P.aimSpeed : p.wantCrouch ? P.crouchSpeed : sprint ? P.sprint : P.walk; if (this.has('runner')) sp *= 1.15; if (p.dodge > 0) { p.dodge -= dt / P.dodgeTime; sp = P.dodgeSpeed * (0.62 + 0.76 * Math.max(0, p.dodge)); p.vx = p.ddx * sp; p.vz = p.ddz * sp; } else { const grip = p.air ? 3.5 : 13; p.vx = damp(p.vx, wx * sp * +moving, grip, dt); p.vz = damp(p.vz, wz * sp * +moving, grip, dt); }
    stride(p, p.vx * dt, p.vz * dt, 0.42, this.solids, p.feet); }
    const v = Math.hypot(p.vx, p.vz); if (v > 1 && p.dodge <= 0 && !down && !p.air && (this.stepT -= dt * v) < 0) { this.stepT = 2.3; sound.play('step'); if (p.sprint > 0.5) this.fx.add({ at: { x: p.x, y: p.feet + 0.1, z: p.z }, vel: { x: 0, y: 0.5, z: 0 }, size: 0.12, end: 0.35, life: 0.4, sprite: 'puff', color: '#9aa3b4' }); }
    // health and stamina
    const a = this.suit; if (this.time > this.regenAt) p.hp = Math.min(p.maxHp, p.hp + p.maxHp * P.regenPerSec * (this.room.room.spec.mood === 'quiet' ? T.patrol.rest : 1) * dt); p.hp = Math.min(p.maxHp, p.hp + a.healthRegen * dt * 0.5); p.sta = Math.min(p.maxSta, p.sta + (p.maxSta * P.staminaRegen + a.staminaRegen) * dt); p.rage = Math.max(0, p.rage - dt);
    // weapon change
    const pick = (n: number) => { if (n !== this.slot && this.slots[n]) { this.slot = n; p.reload = 0; p.burst = 0; p.cool = 0.25; this.draw(); sound.play('swap'); this.hud.weapon(); } };
    const step = (i.wheel > 0 || i.pressed.has('NextGun') ? 1 : 0) - (i.wheel < 0 ? 1 : 0); for (let n = 0; n < 4; n++) if (i.pressed.has(`Digit${n + 1}`)) pick(n); if (step) for (let n = 1; n < 4; n++) { const at = (this.slot + step * n + 8) % 4; if (this.slots[at]) { pick(at); break; } }
    // reload and fire
    // a thumb has better things to do than reload: a lull tops the magazine up (not the gun that is thrown to reload)
    // a thumb behind somebody's back means the quiet way: with auto fire by itself, without it on the fire button
    if (thumb && this.prey && this.jab <= 0 && p.dodge <= 0 && (this.s.settings.autoFire || i.clicked.has(0))) { this.takeDown(this.prey); this.prey = null; i.clicked.delete(0); p.cool = Math.max(p.cool, 0.5); }
    if (thumb && this.victim && p.dodge <= 0 && (this.s.settings.autoFire || i.clicked.has(0))) { i.clicked.delete(0); this.finishHim(this.victim); return; }
    const lull = thumb && !ready && p.cool < -1.4 && g.ammo < w.magazine * 0.7 && g.item.power !== 'toss';
    if ((i.pressed.has('KeyR') || lull || (g.ammo === 0 && p.burst === 0)) && p.reload <= 0 && g.ammo < w.magazine && g.reserve > 0 && p.dodge <= 0) { p.reload = 1; p.burst = 0; this.topUp = !!lull; if (g.item.power === 'toss' && !g.thrown) this.toss(); else sound.play('reload'); }
    if (p.reload > 0) { p.reload -= hands / w.reload * (1 + 0.65 * this.has('hands')); if (p.reload <= 0) { const n = Math.min(w.magazine - g.ammo, g.reserve); g.ammo += n; g.reserve -= n; p.reload = 0; if (g.thrown) { g.thrown = false; this.draw(); } sound.play('loaded'); } }
    p.cool -= hands; p.burstT -= hands; const trig = i.clicked.has(0) || ready || (i.buttons.has(0) && (w.auto || p.cool < -0.12));
    if (trig && !g.ammo && !g.reserve) { const n = this.slots.findIndex(x => x && (x.ammo || x.reserve)); if (n >= 0) { pick(n); return; } } // a dry gun hands over to the next one
    // every gun dry in a locked room would be the end of the raid: the ship sends more
    if (this.slots.every(s => !s || !s.ammo && !s.reserve) && !this.orbs.some(o => o.res === 'ammo' && o.home)) { for (let n = 0; n < 3; n++) this.orb(p.x, 6, p.z, 'ammo', 0.5, true); this.hud.toast('Ammo from the ship', 'good'); }
    if (i.pressed.has('Butt') && p.dodge <= 0) { if (this.victim) { this.finishHim(this.victim); return; } if (this.prey) this.takeDown(this.prey); else this.butt(); }
    if (trig && p.dodge <= 0 && !p.burst) this.butt();
    if (trig && p.cool <= 0 && p.reload <= 0 && p.dodge <= 0 && !p.burst) { if (g.ammo) { p.burst = Math.min(w.burst, g.ammo); p.burstT = 0; p.cool = 1 / (w.rate * (1 + 0.25 * this.has('rapid'))); } else if (i.clicked.has(0)) { sound.play('empty'); this.hud.toast('Out of ammo. Switch weapon.', 'warn'); } }
    if (p.burst > 0 && p.burstT <= 0) { p.burst--; p.burstT = 0.065; this.fire(); }
    if (i.pressed.has(USE)) { if (this.victim) { this.finishHim(this.victim); return; } if (this.near) this.take(this.near); else if (this.prey) this.takeDown(this.prey); else this.night?.buy(); }
    for (const id of SKILL_IDS) if (i.pressed.has(SKILL_KEYS[id])) this.useSkill(id);
  }

  private draw() { for (const r of [this.rig, this.arms.rig]) r.setWeapon(this.gun.item.alias, this.gun.item.rarity); }
  /** The gun on screen: the one in front of the eyes, or the one in the hero's hands. */
  private get hands() { return this.arms.rig.root.visible ? this.arms.rig : this.rig; }
  /** Hot Potato: the gun itself is the grenade, and the rounds still in it make it worse. */
  private toss() {
    const g = this.gun, w = g.w, o = this.eye(), d = this.aimPoint().at.sub(o), t = Math.min(24, d.length()) / 21, mesh = weaponMesh(g.item.alias, g.item.rarity); d.normalize(); d.y += 0.5 * 14 * t / 21; o.y += 0.2;
    this.scene.add(mesh); this.shots.push({ at: o, dir: d.normalize(), speed: 21, damage: w.damage * w.magazine * (0.35 + 0.5 * g.ammo / w.magazine) * (1 + this.suit.gunDamage), meta: 0, color: POWERS.toss.color, size: 0.5, splash: 3.6, gravity: 14, age: 0, kind: 'grenade', mesh }); g.ammo = 0; g.thrown = true; this.rig.setWeapon(null); this.arms.rig.setWeapon(null); this.player.throwing = 1; sound.play('throw'); this.hud.weapon();
  }
  private propAt(o: THREE.Vector3, d: THREE.Vector3, max: number) { let best: Prop | null = null, t = max; for (const q of this.props) { const x = q.hit(o, d); if (x < t) { t = x; best = q; } } return best && { q: best, t }; }
  /** Where a bouncing bullet goes from here: the nearest mutant it can reach. */
  private bounce(from: THREE.Vector3, skip: Enemy | null) {
    let best: Enemy | null = null, near = 16, at = from; for (const e of this.enemies) { if (e.dead || e.away || e === skip || this.powers?.parts(from, e)) continue; const to = new THREE.Vector3(e.x, e.up(0.6), e.z), d = to.clone().sub(from), l = d.length(); if (l < near && rayWorld(from, d.divideScalar(l), l, this.solids) >= l - 0.05) { near = l; best = e; at = to; } } return best && { e: best, at };
  }
  private eye() { const p = this.player; if (this.first > 0.9) return this.camera.position.clone(); return new THREE.Vector3(p.x - Math.cos(p.yaw) * 0.3, p.feet + THREE.MathUtils.lerp(1.52 - p.crouch * 0.52, 0.42 + p.lift, p.lay), p.z + Math.sin(p.yaw) * 0.3); }
  private hitEnemy(o: THREE.Vector3, d: THREE.Vector3, max: number) {
    let best: Enemy | null = null, dist = max, head = false, weak = false, dome = false; const h = new THREE.Vector3();
    for (const e of this.enemies) { if (e.dead || e.away) continue; const b = e.flies ? raySphere(o, d, e.headAt(h), e.radius) : rayCapsule(o, d, e.x, e.z, e.feet, e.top, e.radius), a = e.flies ? Infinity : raySphere(o, d, e.headAt(h), 0.21 * e.scale), t = Math.min(a, b); if (t < dist) { dist = t; best = e; head = a <= b + 0.25; weak = false; }
      if (e.exposed > 0) { const w = raySphere(o, d, e.weakAt(h), e.weakSize); if (w <= Math.min(max, b + 0.2) && w < dist + 0.5) { dist = Math.min(dist, w); best = e; weak = true; head = false; } } }
    const s = this.powers?.dome?.stops(o, d, dist); if (s !== undefined && s < dist) { dist = s; best = null; head = weak = false; dome = true; }
    return { e: best, dist, head, weak, dome };
  }
  /** What the crosshair is on. Starts beside the player, at the spot the camera turns around, so nothing behind the hero is hit; that spot is never inside a wall. */
  private aimPoint() { const d = this.camera.getWorldDirection(new THREE.Vector3()), from = this.camera.position.clone().addScaledVector(d, this.camDist), wall = rayWorld(from, d, 120, this.solids), h = this.hitEnemy(from, d, wall); return { at: from.clone().addScaledVector(d, h.dist), e: h.e, head: h.head, from, d }; }
  /** Where a bullet starts and heads. From the hero's shoulder, unless a crate or a corner stands in the way of what the crosshair sees freely: then from beside the hero, straight along the crosshair. */
  private barrel() {
    const o = this.eye(), a = this.aimPoint(), to = a.at.clone().sub(o), far = to.length(); to.divideScalar(far || 1);
    return rayWorld(o, to, far, this.solids) < far - 0.3 || (!a.e && to.dot(a.d) < 0.85) ? { o: a.from, to: a.d } : { o, to };
  }

  /** How wide a shotgun throws its pellets, as the slope of the cone. Aiming pulls it together a little, it never makes a rifle of it. */
  get scatter() { return P.scatter * (1.1 - this.gun.w.accuracy * 0.5) * (1 - this.player.aim * 0.22); }
  private fire() {
    const p = this.player, g = this.gun, w = g.w, { o, to } = this.barrel(), close = this.hands !== this.rig, muzzle = this.hands.muzzleWorld(new THREE.Vector3()); g.ammo--;
    const move = Math.min(1, Math.hypot(p.vx, p.vz) / 6), shot = w.cls === 'Shotgun', spread = shot ? this.scatter : ((1 - w.accuracy) * P.spreadScale + this.bloom * 0.02) * (1 - p.aim * 0.55) * (1 + move * 0.4) * (1 - p.crouch * 0.2), rage = p.rage > 0, sum = new Map<Enemy, { d: number; head: boolean }>(), hits = new Map<Prop, number>(), power = g.item.power;
    const mul = (1 + this.suit.gunDamage) * (1 + 0.3 * this.has('heavy')) * (this.has('fury') && p.hp < p.maxHp * 0.4 ? 1.7 : 1) * (rage ? 2 + SKILLS.rage[(this.s.skills.rage ?? 1) - 1].value / 100 : 1);
    for (let n = 0; n < w.pellets; n++) {
      const a = Math.random() * 6.28, q = Math.sqrt(Math.random()) * spread, side = new THREE.Vector3(-Math.cos(p.yaw), 0, Math.sin(p.yaw)), up = new THREE.Vector3().crossVectors(side, to), d = to.clone().addScaledVector(side, Math.cos(a) * q).addScaledVector(up, Math.sin(a) * q).normalize();
      const wall = rayWorld(o, d, 90, this.solids), q0 = this.propAt(o, d, wall + 0.2), h = this.hitEnemy(o, d, q0?.t ?? wall), at = o.clone().addScaledVector(d, h.dist), force = w.damage * mul * (shot ? THREE.MathUtils.mapLinear(THREE.MathUtils.clamp(h.dist, P.scatterNear, P.scatterFar), P.scatterNear, P.scatterFar, 1, P.scatterLeft) : 1); this.fx.tracer(muzzle, at, rage ? '#ff5a1e' : power ? POWERS[power].color : '#ffd88a', w.cls === 'Rifle' ? 0.07 : 0.035);
      if (h.e) { const x = sum.get(h.e) ?? { d: 0, head: false }, took = h.e.hurt(force * (this.night?.hit(h.head) ?? 1), { x: d.x, z: d.z }, h.head, false, false, h.weak); x.d += took; x.head ||= h.head || h.weak; sum.set(h.e, x); if (!took && !h.e.dead) this.fx.spark(at.clone().addScaledVector(d, -0.45), '#ffd88a'); else this.wet(h.e, at, d, h.head ? 6 : 3); if (took && this.has('burn') && !h.e.dead && Math.random() < 0.22 / Math.sqrt(w.pellets)) { h.e.burn = 3; h.e.burnDps = h.e.maxHp * (h.e.role === 'Boss' ? 0.008 : 0.14); } if (power === 'cryo' && !h.e.dead && h.e.freeze <= 0 && (h.e.chill += 0.6 / w.pellets) >= 1) { h.e.chill = 0; h.e.freeze = h.e.role === 'Boss' ? 0.7 : 2.4; this.fx.shell(at, 0.2, 1.4, 0.35, '#8fe8ff', 2); sound.play('frost'); } } else if (h.dome) this.powers!.chip(at, force); else if (q0) { hits.set(q0.q, (hits.get(q0.q) ?? 0) + force); this.fx.spark(at, q0.q.kind === 'cooler' ? q0.q.glow : '#ffc46a'); } else if (h.dist < 89) this.fx.spark(at, power ? POWERS[power].color : undefined);
      if ((power === 'bounce' || Math.random() < 0.34 * this.has('bounce')) && !q0 && !h.dome && h.dist < 89) { const from = at.clone().addScaledVector(d, -0.12), b = this.bounce(from, h.e); if (b) { this.fx.tracer(from, b.at, POWERS.bounce.color, 0.05); const x = sum.get(b.e) ?? { d: 0, head: false }, v = b.at.clone().sub(from).normalize(); x.d += b.e.hurt(force * 0.8, { x: v.x, z: v.z }, false); sum.set(b.e, x); this.wet(b.e, b.at, v, 3); this.hear('ping', from.x, from.z); } }
      if (rage && n === 0) { this.fx.explode(at, 1.1); this.blast(at, S.rageSplashRadius, w.damage * mul * S.rageSplashShare, h.e); }
    }
    noise(this, p.x, p.z, T.patrol.shot); for (const [e, x] of sum) this.report(e, x.d, x.head); for (const [q, d] of hits) this.strike(q, d);
    { const k = Math.min(1, 0.12 + w.damage * w.pellets * w.recoil / 6000); this.input.rumble(k * 0.8, 0.25 + k * 0.5, 45 + k * 90); }
    this.hands.recoil(0.5 + w.recoil * 0.03); this.kickP += w.recoil * P.recoilScale * (1 - p.aim * 0.35) * (1 - p.crouch * 0.25); p.yaw += (Math.random() - 0.5) * w.recoil * P.recoilScale * 0.5; this.bloom = Math.min(1, this.bloom + 0.12); this.shakeK = Math.max(this.shakeK, Math.min(0.35, w.recoil * 0.008));
    const f = this.camera.getWorldDirection(new THREE.Vector3()); this.fx.muzzle(muzzle, f, (w.pellets > 1 || w.cls === 'Rifle' ? 1.7 : 1) * (close ? 0.42 : 1), rage ? '#ff5a1e' : '#ffb43c'); this.flash.position.copy(muzzle).addScaledVector(f, close ? 1.2 : 0); this.flash.intensity = 26; sound.play(GUN_SFX[w.cls], 0, 0, VOICE[/^[A-Z][a-z]+/.exec(g.item.alias)![0]] ?? 1); sound.play('casing', 0, 0.25, 1, w.cls === 'Shotgun' ? 0.65 : 0.42);
    this.fx.add({ at: muzzle.clone().addScaledVector(f, close ? -0.12 : -0.5), vel: { x: -Math.cos(p.yaw) * 2 + Math.random(), y: 2 + Math.random(), z: Math.sin(p.yaw) * 2 + Math.random() }, g: 12, size: close ? 0.014 : 0.035, end: close ? 0.014 : 0.035, life: 0.7, sprite: 'shard', color: '#ffc83c', spin: 14 }); this.hud.weapon();
  }
  report(e: Enemy, d: number, head: boolean) {
    if (!d) { if (!e.dead) { this.hear('ping', e.x, e.z); if (this.time - this.blockedAt > 0.7) { this.blockedAt = this.time; this.hud.number(new THREE.Vector3(e.x, e.up(1) + 0.15, e.z), 'Blocked', false); } } return; }
    this.hud.number(new THREE.Vector3(e.x, e.up(1) + 0.15, e.z), Math.max(1, Math.round(d)), head); this.hud.mark(e.dead ? 'kill' : head ? 'head' : 'hit'); if (!e.dead) sound.play(head ? 'head' : 'hit'); }
  private blockedAt = -9;
  blast(at: THREE.Vector3, r: number, damage: number, skip: Enemy | null = null) { noise(this, at.x, at.z, T.patrol.blast); for (const q of this.props) if (!q.dead && Math.hypot(q.at.x - at.x, q.at.z - at.z) < r + q.r) this.strike(q, damage, true); for (const e of this.enemies) { if (e.dead || e.away || e === skip) continue; const dx = e.x - at.x, dz = e.z - at.z, d = Math.hypot(dx, dz, e.flies ? e.up(0.5) - at.y : 0) - e.radius; if (d < r && this.powers?.parts(at, e)) { if (e.role === 'Boss') this.powers.chip(at, damage); } else if (d < r) this.report(e, e.hurt(damage * (1 - Math.max(0, d) / r * 0.5), { x: dx, z: dz }, false, true), false); } }

  private useSkill(id: SkillId) {
    const k = this.skills.find(x => x.id === id), p = this.player; if (!k) { sound.play('no'); return; }
    if (k.ready > this.time || p.sta < k.cost || (id === 'heal' && p.hp >= p.maxHp)) { sound.play('no'); this.hud.toast(k.ready > this.time ? 'Still cooling down' : p.sta < k.cost ? 'Not enough stamina' : 'Health is full', 'warn'); return; }
    p.sta -= k.cost; k.ready = this.time + k.cooldown; const l = SKILLS[id][k.level - 1], grow = (1 + S.damagePerPlayerLevel * (this.level - 1)) * (1 + this.suit.skillDamage), at = { x: p.x, y: 1, z: p.z };
    if (id === 'dive') { // where the feet want to go, or straight ahead
      const i = this.input, mx = +i.down.has('KeyD') - +i.down.has('KeyA') + i.stick.x, mz = +i.down.has('KeyW') - +i.down.has('KeyS') + i.stick.y, n = Math.hypot(mx, mz), sin = Math.sin(p.yaw), cos = Math.cos(p.yaw), x = n > 0.1 ? mx / n : 0, z = n > 0.1 ? mz / n : 1, g = this.gun; p.ddx = sin * z - cos * x; p.ddz = cos * z + sin * x; p.dive = 0.001; p.prone = -1; p.dodge = 0; p.wantCrouch = false; p.reload = p.burst = p.cool = 0;
      const fill = Math.min(g.w.magazine - g.ammo, g.reserve); g.ammo += fill; g.reserve -= fill; if (g.thrown) { g.thrown = false; this.draw(); } this.hud.weapon(); sound.play('whoosh', 0, 0, 1.3); }
    if (id === 'heal') { p.hp = Math.min(p.maxHp, p.hp + p.maxHp * l.value / 100); sound.play('heal'); this.fx.shell(at, 0.4, 2.4, 0.6, '#5fe07a', 1.8); for (let i = 0; i < 14; i++) this.fx.add({ at: { x: p.x + Math.random() * 1.4 - 0.7, y: 0.3 + Math.random(), z: p.z + Math.random() * 1.4 - 0.7 }, vel: { x: 0, y: 1.6, z: 0 }, size: 0.1, end: 0.02, life: 0.9, sprite: 'plus', color: '#5fe07a', glow: 1.8 }); }
    if (id === 'frost') this.freezeAll(S.frostRadius, l.duration, 4 * grow);
    if (id === 'rage') { p.rage = l.duration; sound.play('rage'); this.shake(0.5); this.fx.shell(at, 0.4, 4, 0.5, '#ff5a1e', 2.4); this.hud.toast('Rage: double damage, explosive rounds', 'good'); }
    if (id === 'shield') { if (this.shield) this.scene.remove(this.shield.group); this.shield = new Shield(p.x + Math.sin(p.yaw) * 0.9, p.z + Math.cos(p.yaw) * 0.9, S.shieldRadius, l.duration); this.scene.add(this.shield.group); p.throwing = 1; sound.play('shield'); this.shake(0.2); }
    if (id === 'mine') { p.throwing = 1; sound.play('throw'); const from = this.eye(); for (let n = 0; n < S.mineCount; n++) { const a = p.yaw + (n - (S.mineCount - 1) / 2) * 0.32, r = 4.6 + (n % 2) * 1.7, to = { x: p.x + Math.sin(a) * r, z: p.z + Math.cos(a) * r }, d = new THREE.Vector3(to.x - from.x, 0, to.z - from.z), len = d.length(), free = rayWorld({ ...from, y: 0.6 }, d.divideScalar(len), len, this.solids) - 0.35; if (free < len) { to.x = from.x + d.x * free; to.z = from.z + d.z * free; } this.push(to, 0.3); const m = new Mine(from.clone(), to, l.duration, l.value * S.mineScale * grow); this.mines.push(m); this.scene.add(m.mesh); } }
    if (id === 'grenade' || id === 'fire') { p.throwing = 1; sound.play(id === 'fire' ? 'fire' : 'throw'); const o = this.eye(); o.y += 0.25; const d = this.aimPoint().at.sub(o), far = Math.min(24, d.length()); d.normalize(); const arc = id === 'grenade', speed = arc ? 21 : 26; if (arc) { const t = far / speed; d.y += 0.5 * 14 * t / speed; } this.shots.push({ at: o, dir: d.normalize(), speed, damage: l.value * grow, meta: l.duration, color: arc ? '#ffb02e' : '#ff5a1e', size: arc ? 2.6 : 5, splash: arc ? S.grenadeRadius : S.fireRadius, gravity: arc ? 14 : 0, age: 0, kind: arc ? 'grenade' : 'fire' }); }
  }

  take(d: Drop) {
    const item = { ...d.item, uid: -1 - this.found.length }; this.found.push(item); const free = this.slots.findIndex((x, n) => !x && n < this.suit.weaponSlots); if (free >= 0) this.slot = free; this.slots[this.slot] = this.load(item);
    this.draw(); this.player.reload = 0; this.removeDrop(d); sound.play(item.rarity > 1 ? 'rare' : 'loot'); this.hud.weapon(); this.hud.toast(item.power ? `${itemName(item)}: ${POWERS[item.power].text}` : itemName(item), 'good');
  }
  private removeDrop(d: Drop) { this.scene.remove(d.group); this.drops = this.drops.filter(x => x !== d); }

  private updateGadgets(dt: number) {
    if (this.shield && !this.shield.update(dt)) { this.scene.remove(this.shield.group); this.shield = null; }
    this.mines = this.mines.filter(m => {
      let on = m.update(dt); if (m.armed && this.enemies.some(e => !e.dead && !e.away && e.feet < 1 && Math.hypot(e.x - m.at.x, e.z - m.at.z) < S.mineTrigger + e.radius)) on = false;
      if (!on) { this.scene.remove(m.mesh); this.fx.explode(m.at, 2); this.shake(0.35); this.hear('boom', m.at.x, m.at.z); this.blast(m.at, S.mineRadius, m.damage); } return on;
    });
  }

  /* ---------- flying things ---------- */
  private updateShots(dt: number) {
    const p = this.player, low = p.feet + p.lift * p.lay, top = p.feet + THREE.MathUtils.lerp((1.8 - p.crouch * 0.55) * (p.dodge > 0 ? 0.6 : 1), p.lift + 0.5, p.lay), before = this.shots;
    this.shots = before.filter(s => {
      s.age += dt; const v = s.dir.clone().multiplyScalar(s.speed); if (s.gravity) v.y -= s.gravity * dt; s.speed = v.length(); s.dir.copy(v).divideScalar(s.speed || 1); const step = s.speed * dt, wall = rayWorld(s.at, s.dir, step, this.solids);
      let hit = wall < step ? wall : -1, me = false, who: Enemy | null = null, dome = false;
      if (s.kind === 'enemy') { if (p.alive && !s.splash) { const t = rayCapsule(s.at, s.dir, p.x, p.z, low, top, 0.4); if (t < (hit < 0 ? step : hit)) { hit = t; me = true; } } if (!s.splash) for (const a of this.allies) { if (a.dead) continue; const t = rayCapsule(s.at, s.dir, a.x, a.z, 0, a.top, a.radius); if (t < (hit < 0 ? step : hit)) { hit = t; me = false; who = a; } } } else { const h = this.hitEnemy(s.at, s.dir, hit < 0 ? step : hit); if (h.e || h.dome) { hit = h.dist; who = h.e; dome = h.dome; } }
      if (s.kind === 'enemy' && this.shield) { const t = this.shield.stops(s.at, s.dir, hit < 0 ? step : hit); if (t < Infinity) { const at = s.at.addScaledVector(s.dir, t); this.shield.ripple(at); this.hear('ping', at.x, at.z); this.fx.add({ at, size: 0.25, end: 0.7, life: 0.18, sprite: 'star', color: '#8affe0', glow: 2 }); if (s.splash) { this.fx.explode(at, s.splash * 0.8); this.hear('boom', at.x, at.z); } return false; } }
      if (hit < 0) { s.at.addScaledVector(s.dir, step); if ((s.kind !== 'enemy' && s.kind !== 'ally') || s.splash || s.rocket) this.fx.add({ at: s.at, size: s.kind === 'fire' ? 0.45 : 0.16, end: 0.04, life: 0.35, sprite: 'puff', color: s.kind === 'grenade' ? '#d8d2c8' : '#ff8a1f', glow: s.kind === 'grenade' ? 0.8 : 1.8 }); return s.age < 6; }
      s.at.addScaledVector(s.dir, Math.max(0, hit - 0.05));
      if (s.rocket) { this.fx.add({ at: s.at, size: 0.5, end: 1.1, life: 0.14, sprite: 'star', color: '#ffd23c', glow: 2.2 }); for (let i = 0; i < 3; i++) this.fx.add({ at: s.at, vel: { x: Math.random() * 4 - 2, y: Math.random() * 2, z: Math.random() * 4 - 2 }, drag: 3, size: 0.18, end: 0.6, life: 0.5, sprite: 'puff', color: i ? '#4c4650' : '#ff8a1f', glow: i ? 1 : 1.6 }); this.hear('ping', s.at.x, s.at.z); if (me) this.shake(0.5); }
      if (dome && !s.splash) this.powers?.chip(s.at, s.damage);
      if (me) this.hurtPlayer(s.damage, s.meta, p.x - s.dir.x * 9, p.z - s.dir.z * 9);
      else if (s.splash) { this.fx.explode(s.at, s.splash * 0.8, s.kind === 'fire' ? '#ff4a14' : '#ff8a1f'); const d = Math.hypot(s.at.x - p.x, s.at.z - p.z); this.shake(1.1 / (1 + d * 0.12)); this.hear('boom', s.at.x, s.at.z);
        if (s.kind === 'enemy') { if (d < s.splash && p.dodge <= 0 && !(this.shield?.covers(p) && !this.shield.covers(s.at))) this.hurtPlayer(s.damage, s.meta, s.at.x, s.at.z); } else { this.blast(s.at, s.splash, s.damage * (s.kind === 'fire' ? 1.5 : 1)); if (s.kind === 'fire') for (const e of this.enemies) if (!e.dead && Math.hypot(e.x - s.at.x, e.z - s.at.z) < s.splash + e.radius) { e.burn = s.meta; e.burnDps = damageTaken(s.damage * 0.6, e.dr); } } }
      else if (who && (who as Enemy).hurt(s.damage, s.dir, false, false, s.kind === 'ally')) this.wet(who, s.at, s.dir, 3);
      else this.fx.spark(s.at, s.color);
      return false;
    });
    for (const s of before) if (s.mesh) { if (!this.shots.includes(s)) this.scene.remove(s.mesh); s.mesh.position.copy(s.at); s.mesh.rotation.x += dt * 16; s.mesh.rotation.y = p.yaw; }
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), z = new THREE.Vector3(0, 0, 1), col = new THREE.Color(); let n = 0;
    const put = (at: THREE.Vector3, d: THREE.Vector3, len: number, wide: number, color: string, k: number) => { if (n >= 160) return; m.compose(at, q.setFromUnitVectors(z, d), new THREE.Vector3(wide, wide, len)); this.bolts.setMatrixAt(n, m); this.bolts.setColorAt(n++, col.set(color).multiplyScalar(k)); };
    for (const s of this.shots) put(s.at, s.dir, s.splash ? 0.4 * s.size * 0.4 : 1.25 * Math.sqrt(s.size), 0.085 * s.size, s.kind === 'enemy' && this.dying > 0.4 ? '#ff0408' : s.color, 3);
    if (this.powers) for (const { a, b } of this.powers.lines) { const d = b.clone().sub(a), l = d.length(); put(a.clone().addScaledVector(d, 0.5), d.divideScalar(l || 1), l, 0.13, '#ff3a1e', 1.1 + Math.sin(this.time * 14) * 0.35); }
    for (const e of this.enemies) if (e.air && !e.dead) for (const { a, b, color, wide } of e.air.wires) { const d = b.clone().sub(a), l = d.length(); put(a.clone().addScaledVector(d, 0.5), d.divideScalar(l || 1), l, wide, color, 1.1); }
    for (const e of this.bodies) if (!e.dead) {
      const line = (a: THREE.Vector3, b: THREE.Vector3, w: number, c: string, k: number) => { const d = b.clone().sub(a), l = d.length(); put(a.clone().addScaledVector(d, 0.5), d.divideScalar(l || 1), l, w, c, k); };
      if (e.healing) line(e.rig.muzzleWorld(new THREE.Vector3()), new THREE.Vector3(e.healing.x, e.healing.up(0.6), e.healing.z), 0.07 + Math.sin(this.time * 25) * 0.02, '#4dff2e', 1.6);
      if (e.role === 'Sniper' && e.windup > 0) { const a = e.rig.muzzleWorld(new THREE.Vector3()), b = new THREE.Vector3(e.foe.x, e.foe.feet + 1.25 - e.foe.crouch * 0.45, e.foe.z); line(a, b, 0.02 + e.windup * 0.05, e.guard ? '#4cc3ff' : '#ff1a2e', 0.8 + e.windup * 2 * (e.windup > 0.7 && Math.sin(this.time * 50) > 0 ? 1.6 : 1)); }
    }
    this.bolts.count = n; this.bolts.instanceMatrix.needsUpdate = true; this.bolts.instanceColor!.needsUpdate = true;
  }
  private updateLoot(dt: number) {
    const p = this.player, m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1), c = new THREE.Color(); let n = 0;
    this.orbs = this.orbs.filter(o => {
      o.age += dt; const dx = p.x - o.x, dy = 1 - o.y, dz = p.z - o.z, d = Math.hypot(dx, dy, dz);
      if (o.age > 0.65 && p.alive && (o.home || d < 5)) { const k = Math.min(26, 6 + o.age * 9); o.vx = dx / d * k; o.vy = dy / d * k; o.vz = dz / d * k; if (d < 0.7) { this.gain(o); return false; } } else { o.vy -= 16 * dt; }
      o.x += o.vx * dt; o.y += o.vy * dt; o.z += o.vz * dt; if (o.y < 0.2 && o.vy < 0) { o.y = 0.2; o.vy *= -0.4; o.vx *= 0.7; o.vz *= 0.7; }
      if (n < 260) { m.compose(new THREE.Vector3(o.x, o.y, o.z), q.setFromEuler(e.set(0, o.age * 4, 0)), one); this.orbMesh.setMatrixAt(n, m); this.orbMesh.setColorAt(n++, c.set(o.res === 'ammo' ? '#ff4a3c' : RES_COLOR[o.res])); } return o.age < 40;
    });
    this.orbMesh.count = n; this.orbMesh.instanceMatrix.needsUpdate = true; this.orbMesh.instanceColor!.needsUpdate = true;
    this.near = null; let best = 2.5; for (const d of this.drops) { d.age += dt; d.group.children[0].rotation.y += dt * 1.4; d.group.children[0].position.y = 0.95 + Math.sin(d.age * 2.4) * 0.07; d.beam.material.uniforms.uTime.value = this.time; const l = Math.hypot(d.x - p.x, d.z - p.z); if (l < best && p.alive) { best = l; this.near = d; } }
  }
  private gain(o: Orb) { sound.play('coin'); if (o.res === 'ammo') { for (const s of this.slots) if (s) s.reserve = Math.min(s.w.magazine * P.reserveMagazines, s.reserve + Math.ceil(s.w.magazine * o.amount)); this.hud.weapon(); } else if (!this.spec.drill) { this.loot[o.res] = (this.loot[o.res] ?? 0) + o.amount; this.hud.loot(o.res, o.amount); } }

  /* ---------- camera and light ---------- */
  private updateCamera(dt: number, snap = false) {
    const p = this.player, scoped = this.scoped; this.kickP *= Math.exp(-dt * 9); p.pitch = Math.min(1.1, p.pitch + this.kickP * dt * 6); this.shakeK *= Math.exp(-dt * 5); this.bloom *= Math.exp(-dt * 5);
    const pitch = p.pitch + this.kickP * 0.6, d = new THREE.Vector3(Math.sin(p.yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(p.yaw) * Math.cos(pitch)), side = new THREE.Vector3(-Math.cos(p.yaw), 0, Math.sin(p.yaw)), fps = this.view === 'first' && p.alive && this.state === 'play' && !this.last; this.first = snap ? +fps : damp(this.first, +fps, 14, dt); if (Math.abs(this.first - +fps) < 0.004) this.first = +fps; const f = this.first, cam = this.cam, to = CAMERA[this.view === 'first' && !fps ? 'behind' : this.view]; for (const k of ['back', 'side', 'up'] as const) cam[k] = snap ? to[k] : damp(cam[k], to[k], 11, dt); const base = new THREE.Vector3(p.x, p.feet - p.land * 0.16 - f * 0.5 * Math.sin(Math.min(1, Math.max(0, p.dodge)) * Math.PI) + cam.up * (1 - p.aim * 0.6) * (1 - f) + THREE.MathUtils.lerp(1.66 - p.crouch * 0.5, THREE.MathUtils.lerp(1.2 + p.lift * 0.5, 0.5 + p.lift, f), p.lay), p.z);
    const wantSide = cam.side * (1 - p.aim * 0.2) * (1 - f), sideHit = rayWorld(base, side, wantSide + 0.25, this.solids, false); this.camSide = snap ? wantSide : damp(this.camSide, Math.min(wantSide, sideHit - 0.25), f === 1 ? 60 : 16, dt); if (f === 1) this.camSide = 0; const pivot = base.clone().addScaledVector(side, this.camSide);
    const want = scoped ? 0.05 : cam.back * (1 - p.aim * 0.43 + p.sprint * 0.17) * (1 - f), back = d.clone().negate(), free = f === 1 ? 0 : Math.max(0.05, rayWorld(pivot, back, want + 0.3, this.solids) - 0.3); this.camDist = free < this.camDist ? free : damp(this.camDist, free, 9, dt); if (snap) this.camDist = free;
    this.camera.position.copy(pivot).addScaledVector(back, this.camDist); const j = this.shakeK * this.shakeK * 0.13; const q = this.time * 38; this.camera.position.addScaledVector(side, (Math.sin(q) + Math.sin(q * 1.7 + 1)) * 0.3 * j); this.camera.position.y += (Math.sin(q * 1.3 + 2) + Math.sin(q * 2.1)) * 0.3 * j; this.camera.position.y = Math.max(0.25, this.camera.position.y); this.camera.lookAt(this.camera.position.clone().add(d));
    if (this.state === 'dead') { this.camera.position.y += Math.min(2.4, this.stateTime * 1.4); this.camera.lookAt(p.x, 0.6, p.z); }
    this.fovNow = damp(this.fovNow, scoped ? 20 : 68 + f * 8 - p.aim * (17 + f * 5) + p.sprint * 7, 14, dt); if (Math.abs(this.camera.fov - this.fovNow) > 0.01 || snap) { this.camera.fov = this.fovNow; this.camera.updateProjectionMatrix(); }
    this.rig.root.visible = !scoped && this.camDist > 0.75; const near = f > 0.6 ? 0.04 : 0.1; if (this.camera.near !== near) { this.camera.near = near; this.camera.updateProjectionMatrix(); }
    this.arms.rig.root.visible = !scoped && f > 0.9; if (f > 0) this.arms.update(this.camera, { ...this.pose, aim: p.aim, dt });
    const l = this.last; if (l?.eye) { const at = l.e.rig.root.position, a = l.eye.a + l.t * 0.16, r = l.eye.r - l.t * 0.25; this.camera.position.set(l.e.x + Math.sin(a) * r, 0.75 + l.t * 0.25, l.e.z + Math.cos(a) * r); this.camera.lookAt(at.x + (p.x - at.x) * 0.12, Math.min(0.5, at.y) + 0.8, at.z + (p.z - at.z) * 0.12); this.camera.fov = 52; this.camera.updateProjectionMatrix(); this.rig.root.visible = true; }
  }
  private updateLight(dt: number, snap = false) {
    const t = this.room.room.theme, pad = this.room.room.open, r = this.room.room, p = this.player, u = this.pipe.look.uniforms, k = snap ? 1 : 1 - Math.exp(-dt * 3), c = new THREE.Color();
    this.sun.color.lerp(c.set(t.light), k); const dim = !this.night ? 1 : this.night.rule === 'dark' ? 0.3 : 0.72; this.sun.intensity += (dim * (1 - Math.min(1, this.room.alarm) * 0.55) * (pad ? 3.3 : this.owner.id === 'home' ? 2.9 : r.spec.goal ? 2.1 : 2.5) - this.sun.intensity) * k; this.hemi.color.lerp(c.set(t.fill).lerp(new THREE.Color('#ffffff'), 0.55), k); this.hemi.groundColor.lerp(c.set(t.fill), k); this.hemi.intensity = (pad ? 1.25 : 1.05) * dim; this.lamp.color.lerp(c.set(t.accent), k); const red = Math.min(1, this.room.alarm), turn = this.time * 3.4; if (red) { this.lamp.color.lerp(c.set('#ff1a10'), red); env.uEnvAccent.value.lerp(c, red * 0.5); } this.hemi.intensity *= 1 - red * 0.5; this.lamp.position.set(red ? p.x + Math.cos(turn) * 7 : r.x, red ? 3.6 : 6, red ? p.z + Math.sin(turn) * 7 : r.z); this.lamp.intensity = red ? (pad ? 170 : 90) * red * (0.6 - 0.4 * Math.cos(turn * 1.6)) : pad ? 0 : !r.spec.goal ? 55 : this.room.overload >= 0 ? 190 + Math.sin(this.time * 24) * 90 : this.room.done ? 60 : 110; this.flash.intensity *= Math.exp(-dt * 26);
    this.sun.position.set(p.x - 9, 24, p.z + 7); this.sun.target.position.set(p.x, 0, p.z); (u.uFog.value as THREE.Color).lerp(c.set(t.fog), k); u.uFogNear.value += ((pad ? 45 : 14) - u.uFogNear.value) * k; u.uFogFar.value += ((pad ? 260 : 58) - u.uFogFar.value) * k; u.uFine.value = 1; u.uAiry.value = 0; u.uFogMax.value += ((pad ? 0.85 : 0.42) - u.uFogMax.value) * k; u.uSkyTop.value.set(this.owner.land.skyTop); u.uSkyLow.value.set(this.owner.land.skyLow);
    env.uEnvAccent.value.lerp(c.set(t.accent), k); env.uEnvLamp.value.lerp(c.set(t.light), k); env.uEnvSky.value.lerp(c.set(pad ? '#6b9eff' : t.fill).lerp(new THREE.Color(this.owner.land.skyLow), pad && this.owner.id !== 'home' ? 0.45 : 0), k); env.uEnvGround.value.lerp(c.set(pad ? this.owner.land.bounce : t.floor), k); (this.air.material as THREE.ShaderMaterial).uniforms.uTime.value = this.time;
    this.hurtK *= Math.exp(-dt * 2.6); u.uHurt.value = Math.min(1, this.hurtK * 0.45 + u.uBeat.value * this.dying * 0.22); this.dark = damp(this.dark, this.powers?.dark ?? 0, 14, dt); u.uDark.value = this.dark < 0.004 ? 0 : this.dark; const lit = this.dark && this.enemies.find(e => e.role === 'Boss' && !e.dead); if (lit) u.uSpot.value.set(lit.x, 0, lit.z).sub(this.camera.position); u.uFrost.value = damp(u.uFrost.value, p.frozen > 0 ? 0.85 : 0, p.frozen > 0 ? 16 : 5, dt); if (u.uFrost.value < 0.004) u.uFrost.value = 0; for (const x of [this.rig, this.arms.rig]) x.mat.fx.uFreeze.value = damp(x.mat.fx.uFreeze.value, p.frozen > 0 ? 1 : 0, 14, dt); u.uRage.value = damp(u.uRage.value, p.rage > 0 ? 0.8 : 0, 6, dt); u.uGrey.value = damp(u.uGrey.value, p.alive ? (1 - this.warp) * 0.45 : 0.85, 5, dt / this.warp);
  }

  update(dt: number) {
    sound.space(this.room.room.open ? 'open' : 'room'); sound.heat(!this.ride && (!!this.hot || this.room.alarm > 0) && !this.night?.calm && this.state !== 'over', streakStep(this.streak.n) / STREAK.steps.length);
    if (this.ride) { if (this.dying) this.updateDying(dt); this.time += dt; const done = this.ride.update(dt); this.fx.update(dt); this.updateLight(dt); if (done) { if (this.ride.kind === 'arrive') { this.away = this.ride.t - LIFTOFF; this.begin(); } else this.land(); } return; }
    if (this.entrance) { const p = this.player, b = this.entrance.boss; if (this.entrance.update(dt)) { this.debris.update(dt); this.updateLight(dt); this.sun.position.set(b.x - 9, 24, b.z + 7); this.sun.target.position.set(b.x, 0, b.z); } else { this.curtain(); p.yaw = Math.atan2(b.x - p.x, b.z - p.z); p.pitch = 0; p.safe = Math.max(p.safe, this.time + 1); this.updateCamera(1, true); } return; }
    if (this.choice) { this.updateChoice(dt); this.hud.choosing(); return; }
    if (this.offerIn >= 0 && this.state === 'play' && !this.last && (this.offerIn -= dt) < 0) { this.offerNow(); return; }
    const real = dt; dt = this.pace(real); if (this.streak.n && this.state === 'play' && this.room.state === 'fight' && !this.last && (this.streak.t -= dt) <= 0) this.streak.n = 0; if (this.stop > 0) { this.stop -= real; dt *= 0.1; }
    if (this.away >= 0) { this.away += dt; const s = this.rooms[0].room.ship!, g = s.group.position; s.leave(this.away, this.time); if (this.away < 5) sound.engine(s.power, Math.hypot(this.rooms[0].room.x + g.x - this.camera.position.x, g.y, this.rooms[0].room.z + g.z - this.camera.position.z)); if (this.away > 7) this.away = -1; }
    this.time += dt; this.stateTime += dt; const p = this.player; this.tokens = Math.min(3, this.tokens + dt * (R.shotsPerSec + R.shotsPerLevel * this.spec.level));
    if (this.state === 'play') {
      if (this.last) this.updateFinale(real); else { this.updatePlayer(dt, real); this.coach?.update(this, real); } if (!this.stock && !this.night && !this.room.room.spec.mood && !this.coach?.holds(this)) this.clock -= dt; const c = Math.ceil(this.clock); if (c <= 10 && c !== this.lastTick && c >= 0) { this.lastTick = c; sound.play('tick'); } if (this.clock <= 0 && !this.match) { this.hud.toast('Out of time', 'warn'); this.end(false); }
    } else if (this.state === 'dead') { p.vx = p.vz = 0; if (this.stateTime > 3) { if (this.lives >= 0) this.revive(); else if (this.onLast && !this.spec.drill && !this.night) { const ask = this.onLast; this.onLast = null; ask(); } else this.end(false); } }
    else if (this.state === 'haul') { // one blow, and the vault is open: the ship outside does the rest
      const h = this.room.room.haul!, by = Math.atan2(h.x - p.x, h.z - p.z) - p.yaw, t = this.stateTime; p.vx = damp(p.vx, 0, 12, dt); p.vz = damp(p.vz, 0, 12, dt); p.sprint = p.aim = p.crouch = 0; p.yaw += Math.atan2(Math.sin(by), Math.cos(by)) * (1 - Math.exp(-dt * 5)); p.pitch = damp(p.pitch, -0.04, 3, dt); const at = (s: number) => t >= s && t - dt < s;
      if (!this.stock) { if (at(Terminal.HIT - 0.17)) this.jab = 1; if (at(Terminal.HIT)) { this.shake(0.3); this.fx.spark(new THREE.Vector3(h.x, 1.25, h.z), '#ffd88a'); sound.play('slam'); } if (at(Terminal.OPEN)) sound.play('clear'); }
      if (at(Terminal.TIME - 0.75)) this.hud.fade(true, 0.7); if (t > Terminal.TIME) this.end(true); }
    this.updateDive(dt); this.updateFeet(dt); p.throwing = Math.max(0, p.throwing - dt * 2.4);
    this.updateRooms(dt); for (const e of this.bodies) if (this.vis.has(e.room.index)) e.update(dt); this.jab = Math.max(0, this.jab - dt * 3); const stays = (e: Enemy) => { if (e.dead && e.rig.fallTime > 8) { this.scene.remove(e.rig.root); e.rig.dispose(); return false; } return true; }; this.enemies = this.enemies.filter(stays); this.allies = this.allies.filter(stays);
    const s = Math.sin(p.yaw), c = Math.cos(p.yaw); if (p.alive) { this.rig.root.position.set(p.x, p.feet, p.z); const to = p.dodge > 0 && p.roll ? Math.atan2(p.ddx, p.ddz) - p.yaw : 0; this.twist = damp(this.twist, Math.atan2(Math.sin(to), Math.cos(to)), p.dodge > 0 ? 26 : 13, dt); this.rig.root.rotation.y = p.yaw + this.twist; }
    this.pose = { vx: p.dodge > 0 || p.lay > 0.5 ? 0 : p.vx * c - p.vz * s, vz: p.dodge > 0 || p.lay > 0.5 ? 0 : p.vx * s + p.vz * c, crouch: Math.max(p.crouch, p.land * 0.7) * (1 - p.lay), lay: p.lay, layX: p.ddx * c - p.ddz * s, layZ: p.ddx * s + p.ddz * c, lift: p.lift, pitch: -p.pitch, aim: Math.max(p.aim, this.input.buttons.has(0) ? 0.6 : 0), sprint: p.sprint, reload: p.reload > 0 ? p.reload : 0, roll: p.dodge > 0 && p.roll ? 1 - p.dodge : 0, dash: p.dodge > 0 && !p.roll ? 1 - p.dodge : 0, dashX: p.ddx * c - p.ddz * s, dashZ: p.ddx * s + p.ddz * c, throwing: p.throwing, strike: Math.sin(this.jab * Math.PI), jump: p.air ? 1 : 0, rise: p.vy, dt }; this.rig.update(this.pose);
    this.updateGadgets(dt); this.night?.update(dt); this.match?.update(dt); this.updateProps(dt); this.debris.update(dt); this.updateShots(dt); this.updateStrikes(dt); this.updateSpills(dt); this.updateLoot(dt); this.fx.update(dt); this.updateCamera(real); this.updateDying(real); this.updateLight(dt, this.time < 0.1); this.hud.update(real);
  }
  render(dt: number) { this.pipe.render(this.scene, this.camera, dt); }

  /** The raid is decided. Whoever is still standing gets a ride home first. */
  end(win: boolean) {
    if (this.state === 'over' || this.state === 'ride') return; this.curtain(); sound.siren(0); this.won = win; this.seconds = this.time - this.began; if (atHome(this.spec) || !this.player.alive) this.finish(win); else { this.hud.fade(false, 0.1); this.board('pickup'); }
  }
  private finish(win: boolean) {
    this.state = 'over'; const keep = win || this.night ? 1 : R.retreatKeep, loot: Cost = {}; if (win) { for (const d of this.drops) this.found.push(d.item); this.xp += R.xpWin * this.scaleXp; if (!this.spec.drill) this.loot.gold = (this.loot.gold ?? 0) + winGold(this.spec); }
    for (const [k, v] of Object.entries(this.loot)) loot[k as Res] = Math.round(v! * keep);
    this.result = { name: this.spec.name, win, drill: this.spec.drill, rival: this.spec.rival, defend: this.spec.defend, night: this.night ? { day: this.night.night.day, survived: this.night.survived, wave: this.rooms[1].wave } : undefined, match: this.match ? { us: this.match.us, them: this.match.them } : undefined, deaths: this.match?.deaths ?? R.resurrections - this.lives, xp: Math.round(this.xp), loot, weapons: this.found, kills: this.kills, headshots: this.headshots, streak: this.streak.best, seconds: Math.round(this.seconds), rooms: this.cleared }; this.onEnd(this.result);
  }
  dispose() {
    for (const e of this.enemies) this.scene.add(e.rig.root); sound.slow(1); sound.dull(0); sound.siren(0); this.hud.stop(); this.fx.clear(); const u = this.pipe.look.uniforms; u.uDying.value = u.uBeat.value = u.uHurt.value = u.uRage.value = u.uGrey.value = u.uFrost.value = u.uDark.value = 0; release(this.scene);
  }
}
