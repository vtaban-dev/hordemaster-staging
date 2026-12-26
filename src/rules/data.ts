import type { PartSlot } from './armor';
import { parseCsv } from './csv';
import weaponsCsv from '../data/weapons.csv?raw';
import mutantsCsv from '../data/mutants.csv?raw';
import buildingsCsv from '../data/building_levels.csv?raw';
import skillsCsv from '../data/skills.csv?raw';
import armorsCsv from '../data/armors.csv?raw';
import levelsCsv from '../data/player_levels.csv?raw';
import basesCsv from '../data/npc_bases.csv?raw';
import weaponTechCsv from '../data/weapon_tech.csv?raw';
import armorTechCsv from '../data/armor_tech.csv?raw';
import tuning from '../data/tuning.json';
import quests from '../data/quests.json';
import { lang, locale } from '../lang';

export const T = tuning;

export type Res = 'metal' | 'machinery' | 'chemical' | 'mineral';
export const RES: Res[] = ['metal', 'machinery', 'chemical', 'mineral'];
export type Cost = Partial<Record<Res | 'gold', number>>;

export type BuildingType =
  | 'pad' | 'hq' | 'forge' | 'junk' | 'chem' | 'mineral' | 'silo' | 'lab' | 'workshop' | 'armory' | 'mutantlab';
export type GuardRole = 'Grunt' | 'Flusher' | 'Support' | 'Sniper';
/** Mutants nobody can grow at home: bred from a Grunt of the same level, see `tuning.mutants.kin`. */
export type KinRole = keyof typeof tuning.mutants.kin;
/** What flies, and what holds a boss up there: `tuning.mutants.fly`. */
export type FlyRole = 'Canary' | 'Intern' | 'Jelly' | 'Shark' | 'Coil' | 'Cage';
export type Role = GuardRole | KinRole | FlyRole | 'Boss';
export const isFlyer = (r: Role): r is FlyRole => r === 'Canary' || r === 'Intern' || r === 'Jelly' || r === 'Shark' || r === 'Coil' || r === 'Cage';
export const isKin = (r: Role): r is KinRole => r in T.mutants.kin;
export const GUARD_ROLES: GuardRole[] = ['Grunt', 'Flusher', 'Support', 'Sniper'];
export type WeaponClass = 'Pistol' | 'SMG' | 'Shotgun' | 'Assault Rifle' | 'Rifle' | 'Machine Gun';

const n = (s: string | undefined) => (s ? Number(s) : 0);
/** The 2014 tables ask for millions from the fourth level on. Beyond the first few raids their prices are pressed together, in the same order. */
/** Later levels take their time, but nothing is stretched beyond five hours. */
const build = (t: number, level: number) => { const { times, most } = T.economy.levelTime; return Math.max(t, Math.min(t * times[level - 1], most)); };
/** The first lessons of the lab are quick. What comes later takes hours, though never longer than a night. */
const study = (t: number) => { const { from, times, most } = T.economy.tech.slow; return t <= from ? t : Math.max(t, Math.min(t * times, most)); };
export const price = (p: number) => { const { from, power } = T.economy.prices; if (p <= from) return p; const x = from * (p / from) ** power, step = 10 ** (Math.floor(Math.log10(x)) - 1); return Math.round(x / step) * step; };
const cost = (s: string | undefined) => price(n(s));

/* ---------- weapons ---------- */
export interface Weapon {
  alias: string; name: string; cls: WeaponClass; meta: number;
  damage: number; pellets: number; rate: number; accuracy: number; magazine: number; reload: number;
  burst: number; auto: boolean; recoil: number;
  tech: string; cost: number; time: number; playerLevel: number; blurb: string;
}
/** The data put these two texts on the wrong pistols (HANDOFF section 6). */
const RENAMED: Record<string, string> = {
  BurstPistol: 'Burst Pistol', BrutePistol: 'Hand Cannon', LightPistol: 'Duelist Pistol',
};
/** The sheet fires a shotgun as one to five heavy pellets, which makes it a rifle. The same charge leaves the barrel as at least this many. */
const SHOT = 8;
export const WEAPONS: Weapon[] = parseCsv(weaponsCsv).filter(r => r.in_last_flash_build === 'yes').map(r => {
  const [stem, mark] = r.alias.split('_'), split = r.class === 'Shotgun' ? Math.ceil(SHOT / n(r.pellets_per_shot)) : 1;
  const base = RENAMED[stem];
  return {
    alias: r.alias, name: base ? base + (mark === 'Mk1' ? '' : ` ${mark}`) : r.name,
    cls: r.class as WeaponClass, meta: n(r.meta_level), damage: n(r.damage_per_pellet) / split, pellets: n(r.pellets_per_shot) * split,
    rate: n(r.rate_of_fire_per_sec), accuracy: n(r.accuracy_percent) / 100, magazine: n(r.magazine),
    reload: n(r.reload_sec), burst: n(r.shots_per_burst), auto: r.full_auto === '1', recoil: n(r.recoil),
    tech: r.tech_alias, cost: cost(r.production_cost_machinery), time: n(r.production_time_sec),
    playerLevel: n(r.player_level), blurb: base ? '' : r.description,
  };
});
export const weapon = (alias: string) => WEAPONS.find(w => w.alias === alias)!;

/* ---------- mutants ---------- */
export interface Mutant {
  role: GuardRole; name: string; level: number; health: number; size: number; speed: number;
  damage: number; rate: number; accuracy: number; burstDelay: number; burst: number; meta: number;
  cost: number; time: number; labLevel: number; blurb: string;
}
export const MUTANTS: Mutant[] = parseCsv(mutantsCsv).filter(r => r.race === 'Walker').map(r => ({
  role: r.role as GuardRole, name: r.name, level: n(r.level), health: n(r.health), size: n(r.size), speed: n(r.speed),
  damage: n(r.damage_per_hit), rate: n(r.rate_of_fire_per_sec), accuracy: n(r.accuracy),
  burstDelay: n(r.burst_delay_sec), burst: n(r.burst_count), meta: n(r.meta_level_design),
  cost: cost(r.research_cost_chemical_design), time: study(n(r.research_time_sec)), labLevel: n(r.mutant_lab_level), blurb: r.description,
}));
export const mutant = (role: GuardRole, level: number) =>
  MUTANTS.find(m => m.role === role && m.level === Math.max(1, Math.min(5, level)))!;

/* ---------- buildings ---------- */
const BUILDING_ALIAS: Record<string, BuildingType> = {
  construction_yard: 'hq', sawmill: 'forge', junkyard: 'junk', oil_well: 'chem', farmhouse: 'mineral',
  warehouse: 'silo', ResearchLab: 'lab', weaponsmith: 'workshop', armory: 'armory', cloning_center: 'mutantlab',
};
export interface BuildingLevel {
  level: number; hq: number; cost: Cost; time: number; perHour: number; capacity: number; storage: number;
  weaponSlots: number; armorSlots: number; guardCap: number;
}
export const BUILDINGS = {} as Record<BuildingType, BuildingLevel[]>;
for (const r of parseCsv(buildingsCsv)) {
  const t = BUILDING_ALIAS[r.engine_alias];
  if (!t) continue;
  // the yard and everything under it: without this every level from the third on would cost four times the one before
  const cost = (s: string | undefined) => +(price(n(s)) * T.economy.levelPrice[n(r.level) - 1]).toPrecision(2);
  (BUILDINGS[t] ??= []).push({
    level: n(r.level), hq: n(r.needs_construction_yard_level),
    cost: { metal: cost(r.cost_metal), machinery: cost(r.cost_machinery), chemical: cost(r.cost_chemical), mineral: cost(r.cost_mineral) },
    time: build(n(r.build_time_sec), n(r.level)), perHour: n(r.production_per_hour) && T.economy.store[n(r.level) - 1] / T.economy.hours[n(r.level) - 1], capacity: n(r.production_capacity) && T.economy.store[n(r.level) - 1],
    storage: price(n(r.storage_capacity)), weaponSlots: n(r.weapon_slots), armorSlots: n(r.armor_slots),
    guardCap: n(r.mutant_capacity_jan2015),
  });
}
/** Rows without a documented guard capacity use the first documented one of that building, or 150. */
export const guardCapacity = (t: BuildingType, level: number) =>
  t === 'pad' ? 0 : BUILDINGS[t][level - 1]?.guardCap || BUILDINGS[t][0].guardCap || 150;

export interface BuildingInfo { name: string; job: string; host: string; line: string; color: string; makes?: Res }
export const BUILDING_INFO: Record<BuildingType, BuildingInfo> = {
  pad: { name: 'Landing Pad', job: 'Where every raid starts, yours and theirs.', host: 'Pilot', line: 'Point at the map, I point the ship.', color: '#8d97a8' },
  hq: { name: 'Construction Yard', job: 'The heart of the base. Gates every other upgrade.', host: 'Officer', line: 'We build up, or we get buried.', color: '#4aa8ff' },
  forge: { name: 'Forge', job: 'Makes Metal for construction.', host: 'Metal Worker', line: 'Careful, everything here is hot. Including me.', color: '#ff8a1f', makes: 'metal' },
  junk: { name: 'Junk Yard', job: 'Makes Machinery for weapons and armor.', host: 'Scrapper', line: 'It is not junk until I say so.', color: '#d8b24a', makes: 'machinery' },
  chem: { name: 'Chemical Plant', job: 'Makes Chemical for mutants.', host: 'Chemist', line: 'If it glows, do not drink it. Again.', color: '#5dff3b', makes: 'chemical' },
  mineral: { name: 'Mineral Plant', job: 'Makes Mineral for skills.', host: 'Miner', line: 'They sing at night. The rocks, I mean.', color: '#39c8ff', makes: 'mineral' },
  silo: { name: 'Resource Silo', job: 'Raises storage for all four resources.', host: 'Quartermaster', line: 'I count everything. Twice.', color: '#c9a37a' },
  lab: { name: 'Research Lab', job: 'Unlocks weapon, armor and skill technology. Raids only drop what it knows.', host: 'Inventor', line: 'Theoretically, it does not explode.', color: '#9b7bff' },
  workshop: { name: 'Workshop', job: 'Produces weapons and armor.', host: 'Gunsmith', line: 'You break it, you bring it back.', color: '#ff5a3c' },
  armory: { name: 'Armory', job: 'More room for weapons and armor.', host: 'Armorer', line: 'One more rack. There is always one more rack.', color: '#a8b36b' },
  mutantlab: { name: 'Mutant Lab', job: 'Grows and upgrades your guards.', host: 'Doctor', line: 'They only bite people they do not know.', color: '#4ff0b4' },
};

/* ---------- armor, skills, tech, levels ---------- */
export interface Armor {
  alias: string; name: string; meta: number; defense: number; skillSlots: number; weaponSlots: number;
  healthRegen: number; healthBonus: number; staminaRegen: number; staminaBonus: number;
  /** "Destruction" in the sheet: what the two attack suits give up defence for. */
  gunPower: number; skillPower: number;
  tech: string; cost: number; time: number; playerLevel: number;
}
export const ARMORS: Armor[] = parseCsv(armorsCsv).filter(r => r.alias.endsWith('_Mk1')).map(r => ({
  alias: r.alias, name: r.name === 'Mana Bonus Armor' ? 'Techno Armor' : r.name, meta: n(r.meta_level), defense: n(r.defense_rating),
  skillSlots: n(r.skill_slots), weaponSlots: n(r.weapon_slots),
  healthRegen: n(r.health_regen), healthBonus: n(r.max_health_bonus), staminaRegen: n(r.mana_regen), staminaBonus: n(r.max_mana_bonus),
  gunPower: n(r.kinetic_destruction), skillPower: n(r.elemental_destruction),
  tech: r.tech_alias, cost: cost(r.production_cost_machinery_design), time: n(r.production_time_sec), playerLevel: n(r.player_level),
}));
export const armor = (alias: string) => ARMORS.find(a => a.alias === alias)!;
/** Defence of a whole suit at its three marks. */
export const ARMOR_MARKS: Record<string, number[]> = {};
for (const r of parseCsv(armorsCsv)) (ARMOR_MARKS[r.alias.replace(/_Mk\d$/, '_Mk1')] ??= [])[Number(r.alias.at(-1)) - 1] = n(r.defense_rating);

export type SkillId = 'heal' | 'grenade' | 'frost' | 'fire' | 'rage' | 'shield' | 'mine' | 'dive';
export const SKILL_IDS: SkillId[] = ['heal', 'grenade', 'frost', 'fire', 'rage', 'shield', 'mine', 'dive'];
const SKILL_ALIAS: Record<string, SkillId> = {
  Skill_First_Aid: 'heal', Skill_HeGrenade: 'grenade', Skill_FrostWave: 'frost', Skill_FireWave: 'fire', Skill_Buff_Damage: 'rage', Skill_Shield: 'shield', Skill_Cluster_Mine: 'mine', Skill_Slow_Dive: 'dive',
};
export const SKILL_INFO: Record<SkillId, { name: string; blurb: string; color: string }> = {
  heal: { name: 'First Aid', blurb: 'Restores a big part of your health at once.', color: '#5fe07a' },
  grenade: { name: 'Grenade', blurb: 'Explosive area damage. Good at opening conversations.', color: '#ffb02e' },
  frost: { name: 'Frost Wave', blurb: 'Freezes every mutant near you.', color: '#5fd4ff' },
  fire: { name: 'Fireball', blurb: 'Sets a group on fire. They do not like it.', color: '#ff6a2a' },
  rage: { name: 'Rage', blurb: 'Explosive rounds and more damage for a while.', color: '#ff3b4e' },
  shield: { name: 'Shield', blurb: 'A dome that stops their bullets and lets yours out.', color: '#3df0b4' },
  mine: { name: 'Cluster Mine', blurb: 'Drop five. Wait for footsteps.', color: '#ffd23c' },
  dive: { name: 'Slow Dive', blurb: 'Leap with a full magazine while the world slows down. Kills bring it back sooner.', color: '#b98cff' },
};
export interface SkillLevel { level: number; cost: number; time: number; duration: number; value: number; stamina: number; cooldown: number; labLevel: number }
export const SKILLS = {} as Record<SkillId, SkillLevel[]>;
for (const r of parseCsv(skillsCsv)) {
  const id = SKILL_ALIAS[r.engine_alias];
  if (!id) continue;
  const level = n(r.level);
  (SKILLS[id] ??= []).push({
    level, cost: price(Math.round(n(r.research_cost_mineral_design) * T.economy.skillCostScale)), time: study(n(r.research_time_sec)),
    duration: n(r.duration_sec) * (id === 'rage' ? T.skills.rageDurationScale : 1),
    value: id === 'heal' ? T.skills.healOverride[level - 1] : n(r.value_design),
    stamina: n(r.mana_cost), cooldown: n(r.cooldown_sec), labLevel: n(r.research_lab_level),
  });
}

export interface Tech { alias: string; name: string; kind: 'weapon' | 'armor'; cost: number; time: number; labLevel: number; needs: string | null }
/** The old sheets left these without a name. */
const TECH_NAMES: Record<string, string> = { Research_9: 'Twin Feeds', Research_10: 'Heavy Barrels', Research_11: 'Smart Magazines', Research_12: 'Wide Chokes', Research_13: 'Long Range Optics', Research_14: 'Overclocked Bolts', Research_15: 'Belt Drive', Research_16: 'Black Market Blueprints', Research_F: 'Impact Gel', Research_H: 'Servo Muscles', Research_I: 'Storm Coils' };
const techs = (csv: string, kind: 'weapon' | 'armor') => parseCsv(csv).map((r, i, all): Tech => ({
  alias: r.alias, name: TECH_NAMES[r.alias] ?? r.tech, kind, cost: +(cost(r.research_cost_machinery) * T.economy.tech.price).toPrecision(2), time: study(n(r.research_time_sec)),
  // the sheet spreads them over ten labs; the road ends at about the sixth
  labLevel: Math.ceil(n(r.research_lab_level) * T.economy.tech.labs), needs: i ? all[i - 1].alias : null,
}));
export const TECHS: Tech[] = [...techs(weaponTechCsv, 'weapon'), ...techs(armorTechCsv, 'armor')]
  .filter(t => t.kind === 'weapon' ? WEAPONS.some(w => w.tech === t.alias) : ARMORS.some(a => a.tech === t.alias));

const LEVELS = parseCsv(levelsCsv).map(r => ({ total: n(r.xp_total_at_level), next: n(r.xp_to_next_level), health: n(r.max_health_design) }));
export function levelOf(xp: number) {
  let i = 0;
  while (i + 1 < LEVELS.length && LEVELS[i + 1].total <= xp) i++;
  return { level: i + 1, into: xp - LEVELS[i].total, next: LEVELS[i].next };
}
export const healthAt = (level: number) => LEVELS[Math.min(level, 100) - 1].health;
export const staminaAt = (level: number) => T.player.staminaBase + T.player.staminaPerLevel * (level - 1);

/* ---------- computer bases ---------- */
export interface WaveUnit { role: Role; level: number; count: number }
/** What a room asks of the player. Without one it is an arena: the doors lock and the mutants come in waves. In the others the doors stay open and the crew knows nothing yet: `patrol` indoors, `maze` in corridors, `yard` under the open sky. In `quiet` there is nobody. */
export type Mood = 'patrol' | 'maze' | 'yard' | 'quiet';
export interface NpcRoom { type: BuildingType; waves: WaveUnit[][]; mood?: Mood }
export interface NpcBase { name: string; faction: string; level: number; rooms: NpcRoom[]; blurb: string; /** What it holds in all, where that does not follow from its level: a rival has about what the bases on the road have by then. */ haul?: number }

const ROOM_TYPE = (s: string): BuildingType =>
  s === 'HQ' ? 'hq' : s.startsWith('Forge') ? 'forge' : s.startsWith('Junk') ? 'junk' : s.startsWith('Resource Silo') ? 'silo' : 'chem';
const ALIAS_ROLE: Record<string, GuardRole> = {
  WalkerGruntKinetic: 'Grunt', WalkerFlusherKinetic: 'Flusher', WalkerSupportKinetic: 'Support', WalkerSniperKinetic: 'Sniper',
};
const FACTION: Record<string, [string, string]> = {
  Miners: ['Miners Guild', 'Known for metal, machinery, and working prisoners to death.'],
  Mecha: ['Mecha Corp', 'More bolts than brains, but a lot of bolts.'],
  Plasma: ['Plasma Labs', 'They experiment. You are the control group.'],
};
export const NPC_BASES: NpcBase[] = [];
{
  const rooms = new Map<string, Map<string, WaveUnit[][]>>();
  for (const r of parseCsv(basesCsv)) {
    if (!rooms.has(r.base)) {
      rooms.set(r.base, new Map());
      const [faction, blurb] = FACTION[r.base.split(' ')[0]];
      NPC_BASES.push({ name: r.base, faction, blurb, level: n(r.recommended_player_level), rooms: [] });
    }
    const b = rooms.get(r.base)!;
    if (!b.has(r.room)) b.set(r.room, []);
    const waves = b.get(r.room)!;
    (waves[n(r.wave) - 1] ??= []).push({ role: ALIAS_ROLE[r.mutant_alias], level: n(r.mutant_level), count: n(r.count) });
  }
  for (const base of NPC_BASES) {
    const entries = [...rooms.get(base.name)!].map(([k, waves]): NpcRoom => ({ type: ROOM_TYPE(k), waves: waves.filter(Boolean) }));
    base.rooms = [...entries.filter(e => e.type !== 'hq'), ...entries.filter(e => e.type === 'hq')];
  }
  // The first base with ups and downs: in through the corridors, one fight behind locked doors, a breather, the yard, the finale.
  const paced = NPC_BASES.find(b => b.name === 'Miners 2')!, [forge, hq] = paced.rooms, g = (role: Role, count: number): WaveUnit => ({ role, level: 1, count });
  paced.rooms = [
    { type: 'workshop', mood: 'maze', waves: [[g('Grunt', 5)]] }, forge,
    { type: 'armory', mood: 'quiet', waves: [] },
    { type: 'silo', mood: 'yard', waves: [[g('Grunt', 2), g('Sniper', 2)]] }, hq,
  ];
  // The boss base's layout is missing from the archive (HANDOFF section 12); this one is new.
  const u = (role: Role, level: number, count: number): WaveUnit => ({ role, level, count });
  NPC_BASES.splice(5, 0, {
    name: 'The Foreman', faction: 'Miners Guild', level: 3, blurb: 'The Guild boss. Drill for an arm, no sense of humour.',
    rooms: [
      { type: 'junk', waves: [[u('Grunt', 2, 3)], [u('Flusher', 1, 2)]] },
      { type: 'forge', waves: [[u('Grunt', 2, 2), u('Support', 1, 1)], [u('Flusher', 1, 2)]] },
      { type: 'hq', waves: [[u('Boss', 2, 1), u('Grunt', 2, 1)]] },
    ],
  });
  const after = (name: string, b: NpcBase) => NPC_BASES.splice(NPC_BASES.findIndex(x => x.name === name) + 1, 0, b);
  after('Mecha 5', {
    name: 'The Chairman', faction: 'Mecha Corp', level: 5, blurb: 'Runs Mecha Corp from inside a walking boardroom. Takes no questions.',
    rooms: [
      { type: 'junk', waves: [[u('Grunt', 3, 3)], [u('Flusher', 2, 2)]] },
      { type: 'silo', waves: [[u('Grunt', 3, 2), u('Sniper', 2, 1)], [u('Flusher', 2, 2), u('Support', 2, 1)]] },
      { type: 'hq', waves: [[u('Boss', 3, 1), u('Grunt', 3, 1)]] },
    ],
  });
  after('Plasma 1', {
    name: 'Professor Ohm', faction: 'Plasma Labs', level: 6, blurb: 'A brain in a cage with a doctorate in lightning. Never stays where you aim.',
    rooms: [
      { type: 'chem', waves: [[u('Grunt', 4, 3)], [u('Support', 3, 1), u('Flusher', 3, 2)]] },
      { type: 'silo', waves: [[u('Grunt', 4, 3), u('Sniper', 3, 1)], [u('Flusher', 3, 2)]] },
      { type: 'hq', waves: [[u('Boss', 4, 1), u('Grunt', 4, 1)]] },
    ],
  });
  // Everything from here on is new. The labs go on for four more bases before the professor, then the road goes up to the casino and to whoever owns the ground under all of it.
  const ohm = NPC_BASES.findIndex(b => b.name === 'Professor Ohm'), prof = NPC_BASES.splice(ohm, 1)[0]; prof.level = 8;
  const crew = (g: number, more: [Role, number][] = []) => [u('Grunt', 5, g), ...more.map(([r, c]) => u(r, 4, c))], add = (name: string, level: number, blurb: string, ...rooms: [BuildingType, WaveUnit[][]][]) => { const casino = !name.startsWith('Plasma'); NPC_BASES.push({ name, faction: casino ? 'The House' : 'Plasma Labs', level, blurb, rooms: rooms.map(([type, waves]) => ({ type, waves })) }); };
  add('Plasma 2', 6, 'Phase two of the trial. Phase one is on the ceiling.', ['chem', [crew(2), crew(1, [['Flusher', 1]])]], ['mineral', [crew(2, [['Support', 1]]), crew(2)]], ['hq', [crew(2), crew(1, [['Sniper', 1]]), crew(2, [['Flusher', 1]])]]);
  add('Plasma 3', 6, 'The greenhouse. Whatever grows here also bites.', ['silo', [crew(2, [['Sniper', 1]]), crew(2)]], ['chem', [crew(1, [['Flusher', 2]]), crew(2)]], ['hq', [crew(2, [['Support', 1]]), crew(2), crew(2, [['Flusher', 1]])]]);
  add('Plasma 4', 7, 'They call it cold storage. It is neither.', ['mineral', [crew(2), crew(2, [['Flusher', 1]])]], ['junk', [crew(2, [['Sniper', 1]]), crew(1, [['Support', 1], ['Flusher', 1]])]], ['hq', [crew(2, [['Sniper', 1]]), crew(2, [['Flusher', 1]]), crew(3)]]);
  add('Plasma 5', 7, 'The last door before the professor. It says "Pull".', ['chem', [crew(2, [['Flusher', 1]]), crew(2, [['Support', 1]])]], ['silo', [crew(3), crew(1, [['Sniper', 1], ['Flusher', 1]])]], ['hq', [crew(2, [['Flusher', 1]]), crew(2, [['Support', 1]]), crew(2, [['Sniper', 1]])]]);
  NPC_BASES.push(prof);
  add('House 1', 8, 'Free entry. Leaving is extra.', ['silo', [crew(2, [['Flusher', 1]]), crew(3)]], ['armory', [crew(2, [['Sniper', 1]]), crew(2, [['Support', 1]])]], ['hq', [crew(2, [['Flusher', 1]]), crew(3), crew(2, [['Sniper', 1]])]]);
  add('House 2', 9, 'The kitchen feeds four hundred. Nobody asks what.', ['chem', [crew(3), crew(2, [['Flusher', 1]])]], ['forge', [crew(2, [['Support', 1]]), crew(2, [['Sniper', 1]])]], ['hq', [crew(3), crew(2, [['Flusher', 1], ['Support', 1]]), crew(2, [['Sniper', 1]])]]);
  add('Madame Roulette', 10, 'She spins, you lose. Red or black, it is your blood.', ['silo', [crew(3), crew(2, [['Flusher', 1]])]], ['mineral', [crew(2, [['Sniper', 1]]), crew(2, [['Support', 1], ['Flusher', 1]])]], ['hq', [[u('Boss', 5, 1), u('Grunt', 5, 1)]]]);
  add('House 3', 10, 'High rollers only. The stairs roll too.', ['junk', [crew(3), crew(2, [['Flusher', 1]])]], ['silo', [crew(2, [['Sniper', 1]]), crew(2, [['Support', 1]])]], ['hq', [crew(3), crew(2, [['Flusher', 2]]), crew(2, [['Sniper', 1], ['Support', 1]])]]);
  add('House 4', 11, 'The vault. All of it used to belong to people like you.', ['forge', [crew(2, [['Flusher', 2]]), crew(3)]], ['mineral', [crew(3), crew(2, [['Sniper', 1], ['Support', 1]])]], ['hq', [crew(3, [['Flusher', 1]]), crew(2, [['Sniper', 2]]), crew(3, [['Support', 1]])]]);
  add('Jackpot', 11, 'A slot machine that learned to walk. It pays out in rockets.', ['silo', [crew(3), crew(2, [['Flusher', 2]])]], ['junk', [crew(2, [['Support', 1], ['Sniper', 1]]), crew(3)]], ['hq', [[u('Boss', 5, 1), u('Grunt', 5, 1)]]]);
  add('The Landlord', 12, 'Owns the Guild, the Corp, the Labs, the House, and the ground you stand on. Rent is due.', ['armory', [crew(3), crew(2, [['Flusher', 2]])]], ['mineral', [crew(2, [['Sniper', 1], ['Support', 1]]), crew(3, [['Flusher', 1]])]], ['hq', [[u('Boss', 5, 1), u('Grunt', 5, 1)]]]);
}

/* ---------- quests ---------- */
export interface Quest {
  id: number; name: string; text: string; hint: string;
  type: 'raid' | 'collect' | 'build' | 'upgrade' | 'equip' | 'research' | 'mutant' | 'guard';
  target: string; goal: number; reward: Cost & { xp?: number; /** Something to hold: a gun by alias, a piece of a suit, or a skill. */ gun?: string; part?: PartSlot; suit?: string; rarity?: number; skill?: SkillId };
}
export const QUESTS = quests as Quest[];

/** The mark before the tenths, as the language writes it. */ export const point = (s: string) => lang === 'tr' ? s.replace('.', ',') : s;
export const short = (v: number) => {
  v = Math.floor(v);
  if (v < 10000) return v.toLocaleString(locale);
  if (v < 1e6) return point(`${+(v / 1e3).toFixed(v < 1e5 ? 1 : 0)}k`);
  return point(`${+(v / 1e6).toFixed(1)}M`);
};
export const clock = (s: number) => {
  s = Math.max(0, Math.ceil(s));
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
  return h ? lang === 'tr' ? `${h} sa ${m} dk` : `${h}h ${m}m` : `${m}:${String(s % 60).padStart(2, '0')}`;
};
