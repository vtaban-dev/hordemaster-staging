import { isBossBase } from './bosses';
import {
  type Quest, armor, BUILDINGS, BUILDING_INFO, GUARD_ROLES, guardCapacity, healthAt, levelOf, MUTANTS, mutant, QUESTS, RES, SKILLS, SKILL_INFO,
  staminaAt, T, TECHS, weapon, type BuildingType, type Cost, type GuardRole, type Res, type SkillId, NPC_BASES, type NpcBase,
} from './data';
import { gearOf, MAX_PART_LEVEL, PART_NAME, PART_SLOTS, partCost, partName, partScrap, partUpgrade, rollPart, type ArmorPart, type Look, type PartSlot } from './armor';
import { fits, makeTerrain, type Placed } from './layout';
import { gunLevel, gunUpgrade, invested, itemName, makeWeapon, MAX_GUN_LEVEL, power, rollWeapon, stats, type WeaponItem } from './loot';
import { rivalBases, reachOf } from './raidspec';
import { rng } from './rng';
import { nightGold, PRIZE_WAVE, rowAfter, type NightLog } from './night';
import { earned, goalCount, goalGold } from './stars';
import { type Daily } from './daily';

export interface Building extends Placed { level: number; since: number; guards: Partial<Record<GuardRole, number>> }
export type JobKind = 'build' | 'research' | 'workshop' | 'mutant';
export interface Job { kind: JobKind; target: string; label: string; start: number; end: number }

export type View = 'behind' | 'shoulder' | 'wide' | 'first';
/** Camera views of a raid, in the order the view key goes through them. */
export const VIEWS: { id: View; name: string }[] = [{ id: 'behind', name: 'Behind' }, { id: 'shoulder', name: 'Shoulder' }, { id: 'wide', name: 'Wide' }, { id: 'first', name: 'FPS' }];
export interface GameState {
  v: 2; seed: number; nextId: number; xp: number;
  res: Record<Res | 'gold', number>;
  buildings: Building[];
  weapons: WeaponItem[]; equipped: (number | null)[];
  parts: ArmorPart[]; worn: Record<PartSlot, number>;
  skills: Partial<Record<SkillId, number>>;
  techs: string[]; mutants: Partial<Record<GuardRole, number>>;
  jobs: Partial<Record<JobKind, Job>>;
  /** What is gone from today's black market. */ market?: { day: number; sold: number[] };
  quest: number; progress: number; cleared: Record<string, number>; rivalSeed: number; /** Lessons of the first raid already learned; bases from before there were any have none. */ taught?: string[]; /** Special mutants already met, so each is introduced once. */ met?: string[]; /** A horde master on the way to the player's base. */ revenge?: NpcBase; /** The last Night Shift that counted. */ night?: NightLog; /** Goals met in the bases of the road, a bit each. */ goals?: Record<string, number>;
  /** Today's jobs, the days in a row, and what the advertisements have paid. */ daily?: Daily;
  settings: { music: number; sfx: number; sensitivity: number; quality: 'high' | 'low'; /** Phones: pictures a second; 30 keeps it cool and saves the battery. */ frames?: 60 | 30; view?: View; /** Phones: pull the aim to the nearest mutant (on unless switched off), and shoot by itself when it is there. */ aimAssist?: boolean; autoFire?: boolean; /** Controller: how fast the stick turns the view, and whether it shakes. */ padSpeed?: number; rumble?: boolean };
}

export function newGame(now: number, seed = 20140925): GameState {
  const b = (id: number, type: BuildingType, q: number, r: number, rot: number): Building => ({ id, type, q, r, rot, level: 1, since: now, guards: {} });
  const r = rng(seed);
  return {
    v: 2, seed, nextId: 20, xp: 0, res: { ...T.economy.startResources },
    // pad -> forge -> HQ, with the workshop and the lab hanging off the sides
    buildings: [b(1, 'pad', -1, 0, 0), { ...b(2, 'forge', 0, 0, 1), /* it has been running all night */ since: now - 36e5 }, b(3, 'hq', 0, 1, 0), b(4, 'workshop', -1, 1, 0), b(5, 'lab', 1, -1, 2)],
    weapons: [makeWeapon(r, 10, 'BalancedSMG_Mk1', 0), makeWeapon(r, 11, 'BalancedPistol_Mk1', 1)], equipped: [10, 11, null, null],
    ...suitUp(['BalancedProtection_Mk1'], 'BalancedProtection_Mk1', 12),
    skills: { heal: 1, grenade: 1, frost: 1, shield: 1, dive: 1 }, techs: ['Research_1', 'Research_A'], mutants: {}, jobs: {},
    quest: 0, progress: 0, cleared: {}, rivalSeed: 1, taught: [],
    settings: { music: 0.5, sfx: 0.8, sensitivity: 1, quality: 'high' },
  };
}

/** Whole suits as loose parts, one of them worn. Uses four uids for each suit. */
function suitUp(suits: string[], on: string, uid: number): Pick<GameState, 'parts' | 'worn'> {
  const parts = suits.flatMap((suit, i) => PART_SLOTS.map((slot, k): ArmorPart => ({ uid: uid + i * 4 + k, slot, suit, level: 1, rarity: 0 })));
  return { parts, worn: Object.fromEntries(PART_SLOTS.map(x => [x, parts.find(p => p.slot === x && p.suit === on)!.uid])) as GameState['worn'] };
}

export const serialize = (s: GameState) => JSON.stringify(s);
export function deserialize(text: string | null): GameState | null {
  if (!text) return null;
  try {
    // a base from before the quests were rebalanced starts over
    const s = JSON.parse(text) as Partial<GameState>;
    return s?.v === 2 && Array.isArray(s.buildings) && s.res && Array.isArray(s.weapons) ? s as GameState : null;
  } catch { return null; }
}

/* ---------- reading ---------- */
export const playerLevel = (s: GameState) => levelOf(s.xp).level;
export const ofType = (s: GameState, t: BuildingType) => s.buildings.find(b => b.type === t);
export const levelOfType = (s: GameState, t: BuildingType) => ofType(s, t)?.level ?? 0;
export const storageCap = (s: GameState) =>
  s.buildings.reduce((a, b) => a + (b.type === 'silo' ? BUILDINGS.silo[b.level - 1].storage : 0), T.economy.baseStorage);
export const wornPart = (s: GameState, slot: PartSlot) => s.parts.find(p => p.uid === s.worn[slot])!;
export const gear = (s: GameState) => gearOf(PART_SLOTS.map(x => wornPart(s, x)));
export const lookOf = (s: GameState) => Object.fromEntries(PART_SLOTS.map(x => { const p = wornPart(s, x); return [x, { suit: p.suit, level: p.level }]; })) as Look;
export const partBag = (s: GameState) => T.armor.bag + (levelOfType(s, 'armory') ? BUILDINGS.armory[levelOfType(s, 'armory') - 1].armorSlots : 0);
export const maxHealth = (s: GameState) => Math.round(healthAt(playerLevel(s)) * (1 + gear(s).healthBonus));
export const maxStamina = (s: GameState) => Math.round(staminaAt(playerLevel(s)) * (1 + gear(s).staminaBonus));
export const weaponSlots = (s: GameState) => gear(s).weaponSlots;
/** Kinds of guns, as the workshop shelves them. Only guns of one kind are compared: a shotgun is no better pistol. */
export const GUN_KINDS: [id: string, name: string, has: string[]][] = [['pistol', 'Pistols', ['Pistol']], ['smg', 'SMGs', ['SMG']], ['shotgun', 'Shotguns', ['Shotgun']], ['rifle', 'Rifles', ['Assault Rifle', 'Rifle', 'Machine Gun']]];
export const sameKind = (a: WeaponItem, b: WeaponItem) => { const of = (w: WeaponItem) => GUN_KINDS.findIndex(k => k[2].includes(stats(w).cls)); return of(a) === of(b); };
/** Guns in the racks, on no slot, of the same kind as the one in this slot and stronger, the best first. An empty slot is beaten by all of them. */
export function betterGuns(s: GameState, slot: number) { const on = s.weapons.find(w => w.uid === s.equipped[slot]), than = on ? power(on) : 0; return s.weapons.filter(w => !s.equipped.includes(w.uid) && (!on || sameKind(w, on)) && power(w) > than).sort((x, y) => power(y) - power(x)); }
/** How far the gunsmith has taken the guns at hand and the armor, and how far he should have for a base of this level. */
const mean = (all: number[]) => all.reduce((a, b) => a + b, 0) / Math.max(1, all.length);
export const gunsAt = (s: GameState) => mean(s.weapons.filter(w => s.equipped.includes(w.uid)).map(gunLevel).sort((a, b) => b - a).slice(0, 2));
export const armorAt = (s: GameState) => mean(PART_SLOTS.map(x => wornPart(s, x).level));
/** Levels still missing for a fair fight; below zero there are some to spare. */
export const shortOf = (s: GameState, level: number, alert = 0) => 1 + 0.45 * level + 0.4 * alert - (gunsAt(s) + armorAt(s)) / 2;
/** What to see to at home before a base of this level, if anything: the lab first, for levels on old gear only go so far. */
export const advice = (s: GameState, level: number, alert = 0, slack = 1) => level - s.techs.length > 2 ? 'Research better gear' : shortOf(s, level, alert) > slack ? `Upgrade your ${gunsAt(s) < armorAt(s) ? 'guns' : 'armor'}` : null;
export const bagSize = (s: GameState) => 8 + (levelOfType(s, 'armory') ? BUILDINGS.armory[levelOfType(s, 'armory') - 1].weaponSlots : 0);
export const seconds = (dataSeconds: number) => Math.max(1, dataSeconds * T.economy.timeScale);
export const terrainOf = (s: GameState) => makeTerrain(s.seed, newGame(0, s.seed).buildings);

const perMs = (b: Building) => BUILDINGS[b.type as 'forge'][b.level - 1].perHour / 3600 / 1000;
export function stored(b: Building, now: number): number {
  const l = BUILDINGS[b.type as 'forge']?.[b.level - 1];
  if (!l?.perHour) return 0;
  return Math.min(l.capacity, l.perHour / 3600 * Math.max(0, now - b.since) / 1000);
}

export function missing(s: GameState, cost: Cost): string | null {
  for (const k of [...RES, 'gold'] as const) if ((cost[k] ?? 0) > s.res[k]) return `Not enough ${k}`;
  return null;
}
const pay = (s: GameState, cost: Cost) => { for (const k of [...RES, 'gold'] as const) s.res[k] -= cost[k] ?? 0; };
export const grant = (s: GameState, gain: Cost) => { for (const k of [...RES, 'gold'] as const) s.res[k] += Math.round(gain[k] ?? 0); };

/* ---------- jobs ---------- */
function startJob(s: GameState, kind: JobKind, target: string, label: string, dataSeconds: number, cost: Cost, now: number): string | null {
  const busy = s.jobs[kind];
  if (busy) return `Busy: ${busy.label}`;
  const no = missing(s, cost);
  if (no) return no;
  pay(s, cost);
  s.jobs[kind] = { kind, target, label, start: now, end: now + seconds(dataSeconds) * 1000 };
  return null;
}

function finish(s: GameState, j: Job): void {
  if (j.kind === 'build') { const b = s.buildings.find(x => x.id === +j.target); if (b) { const have = stored(b, j.end); b.level++; if (have) b.since = j.end - have / perMs(b); } }
  if (j.kind === 'research') {
    if (j.target.startsWith('skill:')) { const id = j.target.slice(6) as SkillId; s.skills[id] = (s.skills[id] ?? 0) + 1; }
    else s.techs.push(j.target);
  }
  if (j.kind === 'workshop') {
    const [suit, slot] = j.target.split(':');
    if (suit === 'gun') { const w = s.weapons.find(x => x.uid === +slot); if (w) w.level = gunLevel(w) + 1; }
    else if (suit === 'part') { const p = s.parts.find(x => x.uid === +slot); if (p) p.level++; }
    else if (slot) s.parts.push({ uid: s.nextId++, suit, slot: slot as PartSlot, level: 1, rarity: T.economy.producedRarity });
    else {
      const uid = s.nextId++;
      s.weapons.push(makeWeapon(rng(uid * 7919 + s.seed), uid, j.target, T.economy.producedRarity));
    }
  }
  if (j.kind === 'mutant') { const r = j.target as GuardRole; s.mutants[r] = (s.mutants[r] ?? 0) + 1; }
}

/** Finishes everything that is due. Returns the finished jobs, for messages. */
export function tick(s: GameState, now: number): Job[] {
  const done = Object.values(s.jobs).filter(j => j.end <= now);
  for (const j of done) { delete s.jobs[j.kind]; finish(s, j); }
  return done;
}
/** The first minute costs two gold, and the longer the wait, the less every further minute. */
export const speedUpCost = (j: Job, now: number) => Math.max(1, Math.ceil(T.economy.goldPerMinute * Math.max(0, (j.end - now) / 60000) ** T.economy.goldPower));
/** What the gold at hand buys: `gold` to pay and the milliseconds it saves. Short of gold, it pays for part of the wait. */
export function speedUpOffer(s: GameState, j: Job, now: number): { gold: number; saves: number; ends: boolean } {
  const full = speedUpCost(j, now), gold = Math.min(full, Math.floor(s.res.gold)), ends = gold >= full;
  return { gold, ends, saves: ends ? Math.max(0, j.end - now) : Math.min(Math.max(0, j.end - now), (gold / T.economy.goldPerMinute) ** (1 / T.economy.goldPower) * 60000) };
}
export const NO_GOLD = 'No gold left. Quests and daily jobs bring some';
export function speedUp(s: GameState, kind: JobKind, now: number): string | null {
  const j = s.jobs[kind];
  if (!j) return 'Nothing to speed up';
  const o = speedUpOffer(s, j, now);
  if (!o.gold) return NO_GOLD;
  pay(s, { gold: o.gold });
  j.start -= o.saves;
  j.end -= o.saves;
  return null;
}

/* ---------- base ---------- */
export function collect(s: GameState, b: Building, now: number): number {
  const kind = BUILDING_INFO[b.type].makes;
  if (!kind) return 0;
  const have = stored(b, now), room = Math.max(0, storageCap(s) - s.res[kind]);
  const take = Math.floor(Math.min(have, room));
  if (take <= 0) return 0;
  s.res[kind] += take;
  b.since = now - (have - take) / perMs(b);
  if (questOf(s)?.type === 'collect' && questOf(s)!.target === b.type) s.progress++;
  return take;
}

const SAME_LEVEL_AS_HQ: BuildingType[] = ['lab', 'workshop', 'armory', 'mutantlab', 'silo'];
export function canBuild(s: GameState, t: BuildingType): string | null {
  if (t === 'pad' || t === 'hq' || ofType(s, t)) return 'Already built';
  const l = BUILDINGS[t][0];
  if (levelOfType(s, 'hq') < l.hq) return `Needs Construction Yard level ${l.hq}`;
  return missing(s, l.cost);
}
export function construct(s: GameState, t: BuildingType, q: number, r: number, rot: number, now: number): string | null {
  const no = canBuild(s, t);
  if (no) return no;
  const b: Building = { id: s.nextId, type: t, q, r, rot, level: 1, since: now, guards: {} };
  if (!fits(s.buildings, b, terrainOf(s))) return 'Buildings are not connected';
  pay(s, BUILDINGS[t][0].cost);
  s.nextId++;
  s.buildings.push(b);
  return null;
}
export function move(s: GameState, id: number, q: number, r: number, rot: number): string | null {
  const b = s.buildings.find(x => x.id === id)!;
  if (!fits(s.buildings, { ...b, q, r, rot }, terrainOf(s))) return 'Buildings are not connected';
  Object.assign(b, { q, r, rot });
  return null;
}

export function upgradeBlock(s: GameState, b: Building): string | null {
  if (b.type === 'pad') return 'The Landing Pad has no upgrades';
  const next = BUILDINGS[b.type][b.level];
  if (!next) return 'Fully upgraded';
  const hq = levelOfType(s, 'hq'), needs = SAME_LEVEL_AS_HQ.includes(b.type) ? Math.max(next.hq, b.level + 1) : next.hq;
  return b.type !== 'hq' && hq < needs ? `Needs Construction Yard level ${needs}` : null;
}
export function startUpgrade(s: GameState, b: Building, now: number): string | null {
  const no = upgradeBlock(s, b);
  if (no) return no;
  const next = BUILDINGS[b.type as 'hq'][b.level];
  return startJob(s, 'build', String(b.id), `${BUILDING_INFO[b.type].name} ${b.level + 1}`, next.time, next.cost, now);
}

/* ---------- research and production ---------- */
export function techBlock(s: GameState, alias: string): string | null {
  const t = TECHS.find(x => x.alias === alias)!;
  if (s.techs.includes(alias)) return 'Researched';
  if (t.needs && TECHS.some(x => x.alias === t.needs) && !s.techs.includes(t.needs)) return `Needs ${TECHS.find(x => x.alias === t.needs)!.name}`;
  return levelOfType(s, 'lab') < t.labLevel ? `Needs Research Lab level ${t.labLevel}` : null;
}
export function research(s: GameState, alias: string, now: number) {
  const t = TECHS.find(x => x.alias === alias)!;
  return techBlock(s, alias) ?? startJob(s, 'research', alias, t.name, t.time, { machinery: t.cost }, now);
}
export function skillBlock(s: GameState, id: SkillId): string | null {
  const next = SKILLS[id][s.skills[id] ?? 0];
  if (!next) return 'Mastered';
  return levelOfType(s, 'lab') < next.labLevel ? `Needs Research Lab level ${next.labLevel}` : null;
}
export function researchSkill(s: GameState, id: SkillId, now: number) {
  const no = skillBlock(s, id);
  if (no) return no;
  const next = SKILLS[id][s.skills[id] ?? 0];
  return startJob(s, 'research', `skill:${id}`, `${SKILL_INFO[id].name} ${next.level}`, next.time, { mineral: next.cost }, now);
}
export function mutantBlock(s: GameState, role: GuardRole): string | null {
  const next = MUTANTS.find(m => m.role === role && m.level === (s.mutants[role] ?? 0) + 1);
  if (!next) return 'Fully grown';
  const lab = levelOfType(s, 'mutantlab');
  return lab < next.labLevel ? (lab ? `Needs Mutant Lab level ${next.labLevel}` : 'Build a Mutant Lab first') : null;
}
export function researchMutant(s: GameState, role: GuardRole, now: number) {
  const no = mutantBlock(s, role);
  if (no) return no;
  const next = mutant(role, (s.mutants[role] ?? 0) + 1);
  return startJob(s, 'mutant', role, `${next.name} ${next.level}`, next.time, { chemical: next.cost }, now);
}
export function produceBlock(s: GameState, alias: string): string | null {
  const [suit, slot] = alias.split(':'), item = slot ? armor(suit) : weapon(alias);
  if (!s.techs.includes(item.tech)) return `Needs ${TECHS.find(t => t.alias === item.tech)?.name ?? 'research'}`;
  if (playerLevel(s) < item.playerLevel) return `Needs player level ${item.playerLevel}`;
  if (slot) return s.parts.some(p => p.suit === suit && p.slot === slot) ? 'Owned' : s.parts.length >= partBag(s) ? 'Armor racks are full: scrap something' : null;
  return s.weapons.length >= bagSize(s) ? 'Weapon racks are full: scrap something' : null;
}
export function produce(s: GameState, alias: string, now: number) {
  const no = produceBlock(s, alias), [suit, slot] = alias.split(':') as [string, PartSlot?];
  if (no) return no;
  const { cost, time } = slot ? partCost(suit, slot) : weapon(alias);
  return startJob(s, 'workshop', alias, slot ? partName({ uid: 0, suit, slot, level: 1, rarity: 0 }) : weapon(alias).name, time, { machinery: cost }, now);
}

/* ---------- loadout ---------- */
export function equip(s: GameState, slot: number, uid: number | null): string | null {
  if (slot >= weaponSlots(s)) return 'Better armor opens this slot';
  const from = uid === null ? -1 : s.equipped.indexOf(uid);
  const old = s.equipped[slot];
  if (uid === null && s.equipped.filter(x => x !== null).length <= 1) return 'Keep at least one weapon';
  if (from >= 0) s.equipped[from] = old;
  s.equipped[slot] = uid;
  return null;
}
export function wear(s: GameState, uid: number): string | null {
  const p = s.parts.find(x => x.uid === uid);
  if (!p) return 'Not found';
  s.worn[p.slot] = uid;
  for (let i = weaponSlots(s); i < 4; i++) s.equipped[i] = null;
  if (!s.equipped.some(e => e !== null)) s.equipped[0] = s.weapons[0].uid;
  return null;
}
export function partBlock(s: GameState, p: ArmorPart): string | null {
  if (p.level >= MAX_PART_LEVEL) return 'Fully upgraded';
  const { workshop } = partUpgrade(p);
  return levelOfType(s, 'workshop') < workshop ? `Needs Workshop level ${workshop}` : null;
}
export function upgradePart(s: GameState, uid: number, now: number): string | null {
  const p = s.parts.find(x => x.uid === uid);
  if (!p) return 'Not found';
  const { cost, time } = partUpgrade(p);
  return partBlock(s, p) ?? startJob(s, 'workshop', `part:${uid}`, `${PART_NAME[p.slot]} level ${p.level + 1}`, time, { machinery: cost }, now);
}
export function scrapPart(s: GameState, uid: number): string | null {
  const p = s.parts.find(x => x.uid === uid);
  if (!p) return 'Not found';
  if (s.worn[p.slot] === uid) return 'Take it off first';
  if (s.jobs.workshop?.target === `part:${uid}`) return 'The gunsmith is working on it';
  s.res.machinery += partScrap(p);
  s.parts = s.parts.filter(x => x !== p);
  return null;
}
export function gunBlock(s: GameState, w: WeaponItem): string | null {
  if (gunLevel(w) >= MAX_GUN_LEVEL) return 'Fully upgraded';
  const { workshop } = gunUpgrade(w);
  return levelOfType(s, 'workshop') < workshop ? `Needs Workshop level ${workshop}` : null;
}
export function upgradeGun(s: GameState, uid: number, now: number): string | null {
  const w = s.weapons.find(x => x.uid === uid);
  if (!w) return 'Not found';
  const { cost, time } = gunUpgrade(w);
  return gunBlock(s, w) ?? startJob(s, 'workshop', `gun:${uid}`, `${itemName(w)} level ${gunLevel(w) + 1}`, time, { machinery: cost }, now);
}
/** Most of what the gunsmith got comes back, so a better gun is never bad news. */
export const scrapValue = (w: WeaponItem) => Math.round(60 * Math.pow(weapon(w.alias).meta / 10, 1.6) * (1 + w.rarity) + invested(w) * T.guns.refund);
export function scrap(s: GameState, uid: number): string | null {
  if (s.equipped.includes(uid)) return 'Unequip it first';
  if (s.jobs.workshop?.target === `gun:${uid}`) return 'The gunsmith is working on it';
  const i = s.weapons.findIndex(w => w.uid === uid);
  if (i < 0) return 'Not found';
  s.res.machinery += scrapValue(s.weapons[i]);
  s.weapons.splice(i, 1);
  return null;
}

/* ---------- the black market ---------- */
/** Three things for gold, other ones every day: two guns and a piece of armor, never worse than rare. It opens once the first big boss is out of the way. */
export type Offer = { id: number; gold: number; sold: boolean; rarity: number } & ({ gun: WeaponItem } | { part: ArmorPart });
export const marketOpen = (s: GameState) => !!s.cleared[T.economy.market.after];
export function marketOf(s: GameState, day: number): Offer[] {
  const { gold, odds } = T.economy.market, r = rng(s.seed * 31 + day * 7919), level = playerLevel(s), sold = s.market?.day === day ? s.market.sold : [];
  return [0, 1, 2].map((id): Offer => {
    const luck = r(), rarity = 2 + odds.filter(o => luck > o).length, dice = rng(Math.floor(r() * 2 ** 31)), more = { id, rarity, gold: gold[String(rarity) as '2'], sold: sold.includes(id) };
    if (id < 2) { const { alias } = rollWeapon(dice, 0, level, 0, s.techs); return { ...more, gun: makeWeapon(dice, 0, alias, rarity) }; }
    return { ...more, part: { ...rollPart(dice, 0, level, 1, s.techs), rarity } };
  });
}
export function marketBlock(s: GameState, o: Offer): string | null {
  if (o.sold) return 'Sold. New goods tomorrow';
  if ('gun' in o ? s.weapons.length >= bagSize(s) : s.parts.length >= partBag(s)) return 'Your racks are full: scrap something';
  return missing(s, { gold: o.gold });
}
export function buyOffer(s: GameState, day: number, id: number): string | null {
  const o = marketOf(s, day)[id]; if (!marketOpen(s) || !o) return 'The market is closed';
  const no = marketBlock(s, o); if (no) return no;
  pay(s, { gold: o.gold }); s.market = { day, sold: [...(s.market?.day === day ? s.market.sold : []), id] };
  if ('gun' in o) s.weapons.push({ ...o.gun, uid: s.nextId++ }); else s.parts.push({ ...o.part, uid: s.nextId++ });
  return null;
}
/* ---------- guards ---------- */
export const guardLoad = (b: Building) => GUARD_ROLES.reduce((a, r) => a + (b.guards[r] ?? 0) * mutant(r, 1).size, 0);
export const defence = (s: GameState) => s.buildings.reduce((a, b) => a + guardLoad(b), 0);
export function setGuards(s: GameState, b: Building, role: GuardRole, count: number): string | null {
  if (!s.mutants[role]) return 'Research this mutant first';
  if (count < 0) return null;
  const old = b.guards[role] ?? 0;
  b.guards[role] = count;
  if (count > old && guardLoad(b) > guardCapacity(b.type, b.level)) { b.guards[role] = old; return 'This room is full'; }
  return null;
}

/* ---------- raids and quests ---------- */
export interface RaidResult { name: string; win: boolean; drill: boolean; rival: boolean; xp: number; loot: Cost; weapons: WeaponItem[]; kills: number; headshots: number; /** Most kills in a row. */ streak: number; seconds: number; rooms: number; deaths: number; defend?: boolean; night?: { day: number; survived: number; wave: number }; /** Team Fight: the score. */ match?: { us: number; them: number } }
export interface RaidOutcome { levelBefore: number; levelAfter: number; scrapped: number; parts: ArmorPart[]; /** The guns that fitted in the racks. */ guns: WeaponItem[]; /** What the attackers got away with. */ lost?: Cost; /** Stars of this base now, and whether one is new. */ stars?: { now: number; fresh: boolean }; /** Its goals met by now, and the new ones: a bit each. */ goals?: { now: number; fresh: number }; /** Night Shift: gold for the waves, nights in a row, a new best. */ night?: { gold: number; row: number; record: boolean } }
/** The night counts from its first finished wave on: closing the page after that does not bring it back. */
export function clockIn(s: GameState, day: number) { if (s.night?.day !== day) s.night = { day, wave: 0, kills: 0, row: rowAfter(s.night, day), best: s.night?.best ?? 0 }; }
export const nightLeft = (s: GameState, day: number) => s.night?.day !== day;
/** One for every time the base was taken, up to three. */
export const starsOf = (s: GameState, name: string) => Math.min(T.raid.again.loot.length, s.cleared[name] ?? 0);
/** The goals of a base that were met, one bit each. Every new one pays gold. */
export const goalsOf = (s: GameState, name: string) => s.goals?.[name] ?? 0;
/** Attackers who win, or are paid off, take a share of everything but gold. */
export function plunder(s: GameState): Cost { const out: Cost = {}; delete s.revenge; for (const k of RES) { const n = Math.floor(s.res[k] * T.raid.defend.plunder); if (n) { s.res[k] -= n; out[k] = n; } } return out; }
export function applyRaid(s: GameState, r: RaidResult): RaidOutcome {
  const levelBefore = playerLevel(s), first = !s.cleared[r.name], at = NPC_BASES.findIndex(b => b.name === r.name);
  let scrapped = 0; const parts: ArmorPart[] = [], guns: WeaponItem[] = [];
  // a night without one finished wave can be played again, so it pays nothing
  if (r.night && !r.night.survived) return { levelBefore, levelAfter: levelBefore, scrapped, parts, guns, night: { gold: 0, row: 0, record: false } };
  if (!r.drill) {
    s.xp += Math.round(r.xp);
    grant(s, r.loot);
    // the racks fill with guns the player has none of first, the strongest first; second copies get what room is left
    const own = new Set(s.weapons.map(w => w.alias)), haul = [...r.weapons].sort((a, b) => power(b) - power(a)), fresh = haul.filter(w => !own.has(w.alias) && own.add(w.alias));
    for (const w of [...fresh, ...haul.filter(w => !fresh.includes(w))]) {
      const item = { ...w, uid: s.nextId++ };
      if (s.weapons.length < bagSize(s)) { s.weapons.push(item); guns.push(item); }
      else { s.res.machinery += scrapValue(item); scrapped++; }
    }
    // a base taken for the first time and every rival hold a piece of armor; the rest only sometimes
    const sure = r.rival || r.defend || !s.cleared[r.name] && !r.night && !r.match, dice = rng(s.seed + s.nextId * 104729 + s.xp);
    if (r.win && (sure || dice() < T.armor.dropChance)) {
      const p = rollPart(dice, s.nextId++, playerLevel(s), isBossBase(r.name) ? 2 : 1, s.techs);
      if (s.parts.length < partBag(s)) { s.parts.push(p); parts.push(p); } else { s.res.machinery += partScrap(p); scrapped++; }
    }
    // a beaten rival comes to visit, and so does somebody after every third base of the road
    if (r.win && !r.defend && !s.revenge && (r.rival || (first && at % 3 === 2))) { const all = rivalBases(levelBefore, s.rivalSeed, reachOf(s.cleared)); s.revenge = all.find(b => b.name === r.name) ?? all[1]; }
    if (r.win && r.rival) s.rivalSeed++;
  }
  if (r.night) {
    const { day, survived, wave } = r.night, had = s.night?.best ?? 0;
    const row = rowAfter(s.night, day), gold = nightGold(survived, row); s.res.gold += gold; s.night = { day, wave, kills: r.kills, row, best: Math.max(had, wave) };
    if (survived >= PRIZE_WAVE) { const p = rollPart(rng(s.seed + s.nextId * 7919), s.nextId++, playerLevel(s), 2, s.techs); if (s.parts.length < partBag(s)) { s.parts.push(p); parts.push(p); } else { s.res.machinery += partScrap(p); scrapped++; } }
    return { levelBefore, levelAfter: playerLevel(s), scrapped, parts, guns, night: { gold, row, record: wave > had } };
  }
  if (r.defend) { const lost = r.win ? undefined : plunder(s); delete s.revenge; return { levelBefore, levelAfter: playerLevel(s), scrapped, parts, guns, lost }; }
  if (r.match) return { levelBefore, levelAfter: playerLevel(s), scrapped, parts, guns };
  let stars: RaidOutcome['stars'], goals: RaidOutcome['goals']; const before = starsOf(s, r.name);
  if (r.win) s.cleared[r.name] = (s.cleared[r.name] ?? 0) + 1;
  if (r.win && !r.rival && at >= 0) {
    const had = goalsOf(s, r.name), now = had | earned(r), fresh = now & ~had, all = starsOf(s, r.name); (s.goals ??= {})[r.name] = now; goals = { now, fresh }; stars = { now: all, fresh: all > before }; s.res.gold += goalCount(fresh) * goalGold(r.name);
    // the third star comes with a piece of armor nobody throws away
    if (stars.fresh && all === T.raid.again.loot.length) { const p = rollPart(rng(s.seed + s.nextId * 7919), s.nextId++, playerLevel(s), 2, s.techs); if (s.parts.length < partBag(s)) { s.parts.push(p); parts.push(p); } else { s.res.machinery += partScrap(p); scrapped++; } }
  }
  return { levelBefore, levelAfter: playerLevel(s), scrapped, parts, guns, stars, goals };
}

export const questOf = (s: GameState) => QUESTS[s.quest] as Quest | undefined;
export function questProgress(s: GameState): number {
  const q = questOf(s);
  if (!q) return 0;
  switch (q.type) {
    case 'raid': return s.cleared[q.target] ?? 0;
    case 'build': return levelOfType(s, q.target as BuildingType) ? 1 : 0;
    case 'upgrade': return levelOfType(s, q.target as BuildingType);
    case 'research': return s.techs.includes(q.target) ? 1 : 0;
    case 'mutant': return s.mutants[q.target as GuardRole] ?? 0;
    case 'equip': return s.weapons.some(w => s.equipped.includes(w.uid) && w.alias === q.target) ? 1 : 0;
    case 'guard': return s.buildings.reduce((a, b) => a + GUARD_ROLES.reduce((x, r) => x + (b.guards[r] ?? 0), 0), 0);
    default: return s.progress;
  }
}
export const questDone = (s: GameState) => { const q = questOf(s); return !!q && questProgress(s) >= q.goal; };
export function claimQuest(s: GameState) {
  const q = questOf(s); if (!q || !questDone(s)) return null;
  const { gun, part, suit, rarity = 0, skill, xp = 0 } = q.reward;
  grant(s, q.reward); s.xp += xp; s.quest++; s.progress = 0;
  // a prize is never scrapped, not even when the racks are full
  if (gun) { const uid = s.nextId++; s.weapons.push(makeWeapon(rng(s.seed + uid), uid, gun, rarity)); }
  if (part) s.parts.push({ uid: s.nextId++, slot: part, suit: suit!, level: Math.min(T.armor.dropLevel, 1 + Math.floor((playerLevel(s) - 1) / 3)) + 1, rarity });
  if (skill) s.skills[skill] ??= 1;
  return q;
}
