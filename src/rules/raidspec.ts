import { GUARD_ROLES, isFlyer, NPC_BASES, T, type BuildingType, type Cost, type FlyRole, type KinRole, type Mood, type NpcBase, type WaveUnit } from './data';
import type { GameState } from './economy';
import { DIRS, key, links } from './layout';
import { pace } from './pace';
import { hash, pick, rng } from './rng';

export interface RoomSpec { type: BuildingType; q: number; r: number; links: { side: number; to: number }[]; waves: WaveUnit[][]; loot: Cost; /** What has to be done here besides fighting. `overload`: break the parts that keep the big machine in the middle calm, and it takes the room with it. */ goal?: 'overload'; /** What stands along the walls and takes scrap. */ machines?: MachineKind[]; mood?: Mood; /** Which corridors, where the mood is a maze. */ path?: Path; /** An open field for two teams: both ends are the same. */ court?: boolean }
import { pathOf, type Path } from './maze';
import type { MachineKind, Night } from './night';
import type { Match } from './match';
import { BOSSES, CHAMPIONS, rivalBoss, type BossDef } from './bosses';
export interface RaidSpec { /** They have been raided before and took measures: 1 after the first time, 2 from then on. */ alert?: number; /** What a room of it holds; the small crates have a share of that. */ worth?: number; name: string; faction: string; level: number; rooms: RoomSpec[]; seed: number; drill: boolean; rival: boolean; /** Somebody attacks the player's base; the hero stays and holds it. */ defend?: boolean; /** The daily Night Shift. */ night?: Night; /** Who comes with the last wave of the last room. */ boss?: BossDef; /** Two teams of four. */ match?: Match; /** Whose sign hangs there, where `faction` says something else. */ clan?: string }
export const atHome = (s: RaidSpec) => s.drill || !!s.defend || !!s.night || !!s.match;

/** What one room holds at this level: more than twice as much with every level at first, later a third more. */
export const roomWorth = (level: number) => { const { lootPerRoomBase, lootLevelGrowth, lootEasesAt, lootLateGrowth } = T.raid, early = Math.min(level, lootEasesAt); return Math.round(lootPerRoomBase * lootLevelGrowth ** (early - 1) * lootLateGrowth ** (level - early)); };
function roomLoot(type: BuildingType, level: number): Cost {
  const x = roomWorth(level);
  switch (type) {
    case 'pad': return {};
    case 'forge': return { metal: x };
    case 'junk': return { machinery: x };
    case 'chem': return { chemical: x };
    case 'mineral': return { mineral: x };
    case 'hq': { const h = x * T.raid.hqLootScale; return { metal: h / 2, machinery: h / 2, ...(level >= 3 ? { chemical: h / 4, mineral: h / 4 } : {}) }; }
    default: return { metal: x / 2, machinery: x / 2 };
  }
}
export function totalLoot(spec: RaidSpec): Cost {
  const sum: Cost = {};
  for (const r of spec.rooms) for (const [k, v] of Object.entries(r.loot)) sum[k as 'metal'] = (sum[k as 'metal'] ?? 0) + v;
  return sum;
}

/** A value from a list along the road. Whoever is not on it counts as the first base of the same level. */
const along = (list: number[], name: string, level: number) => { const own = NPC_BASES.findIndex(b => b.name === name), at = own < 0 ? NPC_BASES.findIndex(b => b.level >= level) : own; return list[at < 0 ? list.length - 1 : Math.min(list.length - 1, at)]; };
/** The first bases are generous with gold; further down the road it has to come from quests, the daily jobs and the market of the player's patience. */
export const goldShare = (name: string, level: number) => along(T.economy.goldRoad, name, level);
/** How many levels past the easy ones a base fights. From the fifth base on it takes better guns and armor: levels alone do not carry anybody through the middle of the road. */
export const climbOf = (s: Pick<RaidSpec, 'name' | 'level'>) => Math.max(0, s.level - T.raid.climb.after) + along(T.raid.climb.extra, s.name, s.level);
/** Gold for winning it: more for every star, twice for a horde master. */
export const winGold = (s: RaidSpec) => Math.round(T.economy.goldPerRaid[s.alert ?? 0] * goldShare(s.name, s.level) * (s.rival || s.defend ? 2 : 1));
export const sumOf = (c: Cost) => Object.values(c).reduce((a, v) => a + v, 0);
/** The furthest base within reach. Rivals are about as strong and hold a little more, however far the player's own level has run ahead. */
export interface Reach { level: number; haul: number }
export function reachOf(cleared: Record<string, number>): Reach { const i = NPC_BASES.findIndex(b => !cleared[b.name]), b = NPC_BASES[i < 0 ? NPC_BASES.length - 1 : i]; return { level: b.level, haul: sumOf(totalLoot(baseSpec(b))) }; }

/** The 2014 demo "greatly increased" mutant numbers; the tables still hold the small ones. */
const crowd = (waves: WaveUnit[][]): WaveUnit[][] => waves.map(w => w.map(u => ({
  ...u, count: u.role === 'Grunt' ? u.count * T.raid.countScale + T.raid.countBonus : u.role === 'Flusher' ? u.count + T.raid.countBonus : u.count,
})));

/** New kinds of mutant join one at a time, each taking the place of a Grunt. The latest one is sure to be in the first room. */
const KIN: KinRole[] = ['Bomber', 'Shield', 'Splitter'];
function mix(waves: WaveUnit[][], known: number, late: KinRole[], first: boolean, r: () => number): WaveUnit[][] {
  const kinds = [...KIN.slice(0, known), ...late];
  return waves.map((w, n) => {
    const grunt = w.find(u => u.role === 'Grunt'); if (!grunt || !kinds.length) return w;
    const picks = kinds.filter((_, i) => first && !n && i === kinds.length - 1 || r() < 0.42).slice(-2).slice(0, grunt.count - 1);
    // behind a Doorman somebody patches him up, and it is a question whom to shoot first
    if (known > 5 && picks.includes('Shield') && !w.some(u => u.role === 'Support') && grunt.count > picks.length + 1) return [...w.map(u => u === grunt ? { ...u, count: u.count - picks.length - 1 } : u), ...picks.map((role): WaveUnit => ({ role, level: grunt.level, count: 1 })), { role: 'Support', level: Math.max(1, grunt.level - 1), count: 1 }];
    return [...w.map(u => u === grunt ? { ...u, count: u.count - picks.length } : u), ...picks.map((role): WaveUnit => ({ role, level: grunt.level, count: 1 }))];
  });
}

/** Every gang keeps something that flies; rivals have whatever they could catch. */
export const flyerOf = (faction: string, name: string): FlyRole => faction.startsWith('Miners') ? 'Canary' : faction.startsWith('Mecha') ? 'Intern' : faction.startsWith('Plasma') ? 'Jelly' : faction === 'The House' ? 'Shark' : (['Canary', 'Intern', 'Jelly'] as const)[hash(name) % 3];
/** None in the first two bases. The third shows a single one, and from then on a few of them take the place of a Grunt here and there. */
function wings(waves: WaveUnit[][], role: FlyRole, known: number, first: boolean, r: () => number): WaveUnit[][] {
  if (known < 2 || known === 2 && !first) return waves; const birds = role === 'Canary' || role === 'Shark', many = known === 2 ? 1 : birds ? (known > 4 ? 3 : 2) : known > 6 ? 2 : 1;
  const alone = waves.findIndex((w, n) => w.some(u => u.role === 'Grunt') && (n > 0 || !waves.slice(1).some(x => x.some(u => u.role === 'Grunt'))));
  return waves.map((w, n) => { const grunt = w.find(u => u.role === 'Grunt'); if (!grunt || (known === 2 ? n !== alone : !(first && !n) && r() > 0.5)) return w; return [...w.map(u => u === grunt && u.count > 1 ? { ...u, count: u.count - 1 } : u), { role, level: grunt.level, count: many }]; });
}

/** `roll` lays the same base out anew: other turns on the way, other corridors, other cover. Who waits there, what there is to take and what it looks like stay the same. */
/** A base can be taken three times for a star each, every time against better guards and for more loot. It stays at the third step after that. */
export const alertOf = (wins: number) => Math.min(wins, T.raid.again.loot.length - 1);
/** What the poster says about each step of that. */
export const WELCOME = ['Three wins, three stars. Every time they are better prepared', 'More guards, and a boss who has learned. Loot x1.5 and a rare gun', 'Everybody is waiting for you. Loot x2 and an epic gun'];
/** The answer to an earlier visit: one more on every patrol, somebody special in every fight, two of them later on. */
function braced(waves: WaveUnit[][], alert: number, calm: boolean, kinds: KinRole[], r: () => number): WaveUnit[][] {
  return waves.map((w, n) => { const g = w.find(u => u.role === 'Grunt'); if (!g || w.some(u => u.role === 'Boss')) return w; if (calm) return w.map(u => u === g ? { ...u, count: u.count + Math.min(2, alert) } : u);
    const extra = n < alert ? pick(r, kinds) : null, had = extra && w.find(u => u.role === extra); return had ? w.map(u => u === had ? { ...u, count: u.count + 1 } : u) : extra ? [...w, { role: extra, level: g.level, count: 1 }] : w; });
}
/** A boss who has lost once comes with one more power, and gets up again after the second time. */
const wiser = (b: BossDef, alert: number): BossDef => { const has = b.powers ?? [], more = (['wave', 'volley', 'dome', 'dark'] as const).filter(p => !has.includes(p)); return { ...b, powers: has.length < 2 ? [...has, more[hash(b.name) % more.length]] : has, ...(alert > 1 ? b.inside || b.rises ? { floor: true } : { rises: true } : {}) }; };
/** Which way the chain of rooms turns at every step. A walk that shuts itself in starts over. */
function wind(steps: number, r: () => number): number[] {
  for (;;) {
    const used = new Set([key(0, 0)]), way: number[] = []; let q = 0, s = 0, dir = 0;
    while (way.length < steps) {
      const free = [0, 1, 5, 2, 4].map(d => (dir + d) % 6).filter(d => !used.has(key(q + DIRS[d][0], s + DIRS[d][1]))); if (!free.length) break;
      dir = way.length ? pick(r, free.slice(0, 3)) : 0; q += DIRS[dir][0]; s += DIRS[dir][1]; used.add(key(q, s)); way.push(dir);
    }
    if (way.length === steps) return way;
  }
}
export function baseSpec(b: NpcBase, rival = false, roll = 0, wins = 0): RaidSpec {
  const own = hash(b.name + b.level), seed = roll ? hash(`${b.name}${b.level} ${roll}`) : own, r = rng(seed), dice = rng(own + 1), sky = rng(own + 2), known = rival ? b.level - 1 : NPC_BASES.findIndex(x => x.name === b.name), alert = rival ? 0 : alertOf(wins), late: KinRole[] = rival ? b.level > 11 ? ['Tanker', 'Dealer'] : b.level > 8 ? ['Tanker'] : [] : b.faction === 'The House' ? ['Tanker', 'Dealer'] : known > 12 ? ['Tanker'] : [];
  // A winding chain of hexes that starts at the pad and never crosses itself.
  const plan = pace(b, rival ? b.level : Math.max(0, known)), types: BuildingType[] = ['pad', ...plan.map(x => x.type)]; let fights = 0, ways = 0;
  const rooms: RoomSpec[] = [], way = wind(types.length - 1, r); let q = 0, s = 0, dir = 0; const arena = plan.findIndex(x => !x.mood) + 1;
  types.forEach((type, i) => {
    if (i) {
      dir = way[i - 1];
      q += DIRS[dir][0]; s += DIRS[dir][1];
      rooms[i - 1].links.push({ side: dir, to: i });
    }
    const own = plan[i - 1], mood = own?.mood, loot = roomLoot(type, b.level); if (mood) for (const k of Object.keys(loot) as (keyof Cost)[]) loot[k] = mood === 'yard' ? 0 : loot[k]! / 2; // a yard has no chest
    rooms.push({ type, q, r: s, links: i ? [{ side: (dir + 3) % 6, to: i - 1 }] : [], waves: !i ? [] : mood ? own.waves : wings(mix(crowd(own.waves), known, late, i === arena, dice), flyerOf(b.faction, b.name), known, i === arena, sky), loot, ...(!mood && type !== 'hq' && i && fights++ % 2 === 0 ? { goal: 'overload' as const } : {}), ...(mood ? { mood } : {}), ...(mood === 'maze' ? { path: pathOf(roll ? Math.floor(r() * 12) : Math.max(0, known) + ways++ * 5) } : {}) });
  });
  const boss = rival ? rivalBoss(b.name, b.level) : BOSSES[b.name] ?? CHAMPIONS[b.name], waves = rooms[rooms.length - 1].waves, last = waves[waves.length - 1];
  // the boss takes the place of half of the last crowd
  if (boss?.champ && last) waves[waves.length - 1] = [{ role: 'Boss', level: Math.max(...last.map(u => u.level)), count: 1 }, ...last.map(u => ({ ...u, count: Math.floor(u.count / 2) })).filter(u => u.count)];
  const spec: RaidSpec = { name: b.name, faction: b.faction, level: b.level, rooms, seed, drill: false, rival, worth: roomWorth(b.level), ...(alert ? { alert } : {}), ...(boss ? { boss: alert ? wiser(boss, alert) : boss } : {}) };
  if (alert) { const kinds = [...KIN.slice(0, Math.max(2, known)), ...late], extra = rng(own + 3); for (const x of rooms) x.waves = braced(x.waves, alert, !!x.mood, kinds, extra); }
  const part = T.raid.again.loot[alert] * (b.haul ? b.haul / sumOf(totalLoot(spec)) : 1); if (part !== 1) { spec.worth! *= part; for (const x of rooms) for (const k of Object.keys(x.loot) as (keyof Cost)[]) x.loot[k] = Math.round(x.loot[k]! * part); }
  return spec;
}

/** Drill: the player's own base, with the guards the player put in it. */
export function playerSpec(s: GameState): RaidSpec {
  const list = [...s.buildings].sort((a, b) => +(b.type === 'pad') - +(a.type === 'pad'));
  return {
    name: 'Drill', faction: 'Your base', level: 1, seed: s.seed, drill: true, rival: false,
    rooms: list.map(b => {
      const units = GUARD_ROLES.filter(r => b.guards[r]).map((role): WaveUnit => ({ role, level: s.mutants[role] ?? 1, count: b.guards[role]! }));
      return {
        type: b.type, q: b.q, r: b.r, loot: {},
        links: links(b, s.buildings).map(l => ({ side: l.side, to: list.findIndex(x => x.id === l.to.id) })),
        waves: units.length ? [units] : [],
      };
    }),
  };
}

/** A rival horde master at the player's own HQ, with the best of the crew that guards their rooms. */
export function revengeSpec(b: NpcBase, seed: number): RaidSpec {
  const waves = baseSpec(b, true).rooms.filter(r => !r.mood).flatMap(r => r.waves).map(w => w.filter(u => u.role !== 'Boss' && !isFlyer(u.role))).filter(w => w.length).slice(-Math.min(5, 3 + Math.floor(b.level / 4)));
  return { name: b.name, faction: 'Defend your base', level: b.level, seed, drill: false, rival: false, defend: true, worth: roomWorth(b.level), rooms: [
    { type: 'pad', q: 0, r: 0, links: [{ side: 0, to: 1 }], waves: [], loot: {} }, { type: 'hq', q: DIRS[0][0], r: DIRS[0][1], links: [{ side: 3, to: 0 }], waves, loot: b.haul ? { metal: b.haul / 5, machinery: b.haul / 5 } : roomLoot('hq', Math.min(b.level, T.raid.lootEasesAt)) },
  ] };
}

const NAMES = ['Rustjaw', 'Lady Bolt', 'Old Smelter', 'Kessel', 'Doc Marrow', 'The Accountant', 'Grin', 'Mother Clamp', 'Pike', 'Vulture', 'Sister Diesel', 'Moss'];
/** How far along a mutant of this kind should be against a player of this level. Slower than the player: levels come fast, the guns and armor to go with them do not. */
const META = { Grunt: 10, Flusher: 20, Support: 30, Sniper: 40 };
export const fitting = (level: number, role: keyof typeof META) => Math.max(1, Math.min(5, Math.round((1 + (level - 1) * T.mutants.rivalGrowth) * 10 / META[role])));
/** Stand-ins for other players: fresh horde masters around the player's level. */
export function rivalBases(playerLevel: number, seed: number, reach?: Reach): NpcBase[] {
  const r = rng(seed * 104729 + 7);
  return [0, 1, 2].map(i => {
    const level = Math.max(1, Math.min(playerLevel, reach ? reach.level + 1 : Infinity) - 1 + i);
    const count = 2 + Math.min(3, Math.floor(level / 3)) + (i === 2 ? 1 : 0);
    const wave = (hard: number): WaveUnit[] => {
      const out: WaveUnit[] = [{ role: 'Grunt', level: fitting(level, 'Grunt'), count: 1 + Math.floor(r() * 2) }];
      const extra: (keyof typeof META)[] = level > 1 ? ['Flusher'] : [];
      if (level > 2) extra.push('Support');
      if (level > 3) extra.push('Sniper');
      if (extra.length && r() < 0.5 + hard * 0.2) {
        const role = pick(r, extra);
        out.push({ role, level: fitting(level, role), count: 1 + (r() < 0.3 + level * 0.03 ? 1 : 0) });
      }
      return out;
    };
    const kinds: BuildingType[] = ['forge', 'junk', 'chem', 'mineral', 'silo'];
    const rooms = Array.from({ length: count }, (_, k) => {
      const last = k === count - 1;
      const type = last ? 'hq' as const : kinds.splice(Math.floor(r() * kinds.length), 1)[0];
      return { type, waves: Array.from({ length: last ? 3 : 2 }, (_, h) => wave(h)) };
    });
    const at = (seed * 3 + i) % NAMES.length;
    return { name: NAMES[at], faction: 'Rival horde master', level, rooms, ...(reach ? { haul: Math.round(reach.haul * T.economy.rivalLoot[i]) } : {}), blurb: 'Another horde master. Their base is as good as their patience.' };
  });
}

/** How a raid gets to the gate when it has to fight its way there: on the back of a buggy, in the ship, or across the water in a gunboat. */
export type Approach = 'buggy' | 'gunship' | 'boat';
/** Where a base is on the road through the region; what the way there looks like depends on it. */
export const placeOf = (s: RaidSpec) => s.rival ? s.level : NPC_BASES.findIndex(b => b.name === s.name);
/** The first base is a quiet landing, then come a drive, a flight and a crossing, and it starts over. */
export function approach(s: RaidSpec): Approach | null {
  if (atHome(s)) return null; return ([null, 'buggy', 'gunship', 'boat'] as const)[placeOf(s) % 4] ?? null;
}
