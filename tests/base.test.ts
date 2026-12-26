import { makeWeapon, power } from '../src/rules/loot';
import { rng } from '../src/rules/rng';
import { guide, learn } from '../src/ui/guide';
import { expect, test } from 'vitest';
import { BUILDINGS, MUTANTS, NPC_BASES, QUESTS, SKILLS, T, TECHS, WEAPONS, ARMORS, type BuildingType, type GuardRole, type SkillId } from '../src/rules/data';
import * as eco from '../src/rules/economy';
import { PART_SLOTS } from '../src/rules/armor';

const rich = (s: eco.GameState) => { s.res = { metal: 1e12, machinery: 1e12, chemical: 1e12, mineral: 1e12, gold: 1e9 }; };
let now = 0;
const finish = (s: eco.GameState) => { now += 1e10; return eco.tick(s, now); };
/** Puts a building on the first free spot, the way a player would hunt for one. */
function build(s: eco.GameState, t: BuildingType) {
  if (eco.ofType(s, t)) return;
  expect(eco.canBuild(s, t), t).toBeNull();
  for (let q = -8; q <= 8; q++) for (let r = -8; r <= 8; r++) for (let rot = 0; rot < 6; rot++) if (eco.construct(s, t, q, r, rot, now) === null) return;
  throw new Error(`no room for ${t}`);
}
function upgradeTo(s: eco.GameState, t: BuildingType, level: number) {
  while (eco.levelOfType(s, t) < level) {
    const b = eco.ofType(s, t)!, before = b.level;
    if (t !== 'hq') { const need = eco.upgradeBlock(s, b); if (need) upgradeTo(s, 'hq', Number(need.match(/\d+/)![0])); }
    expect(eco.startUpgrade(s, b, now), `${t} ${before + 1}`).toBeNull();
    expect(eco.startUpgrade(s, b, now)).toMatch(/Busy/);
    finish(s);
    expect(b.level).toBe(before + 1);
  }
}

test('every building can be placed and upgraded to the top', () => {
  const s = eco.newGame(0); rich(s);
  upgradeTo(s, 'hq', BUILDINGS.hq.length);
  for (const t of Object.keys(BUILDINGS) as BuildingType[]) { build(s, t); upgradeTo(s, t, BUILDINGS[t].length); expect(eco.upgradeBlock(s, eco.ofType(s, t)!)).toBe('Fully upgraded'); }
});

test('every tech, skill, mutant, weapon and armor piece can be had', () => {
  const s = eco.newGame(0); rich(s); s.xp = 1e12;
  for (const t of ['hq', 'lab', 'workshop', 'armory', 'mutantlab'] as BuildingType[]) { if (t === 'hq') upgradeTo(s, 'hq', BUILDINGS.hq.length); else { build(s, t); upgradeTo(s, t, BUILDINGS[t].length); } }
  for (let left = TECHS.length; TECHS.some(t => !s.techs.includes(t.alias)); left--) { expect(left).toBeGreaterThan(0); const t = TECHS.find(x => !eco.techBlock(s, x.alias))!; expect(t).toBeDefined(); expect(eco.research(s, t.alias, now)).toBeNull(); finish(s); }
  for (const id of Object.keys(SKILLS) as SkillId[]) while (eco.skillBlock(s, id) !== 'Mastered') { expect(eco.researchSkill(s, id, now), id).toBeNull(); finish(s); }
  for (const role of new Set(MUTANTS.map(m => m.role))) while (eco.mutantBlock(s, role) !== 'Fully grown') { expect(eco.researchMutant(s, role, now), role).toBeNull(); finish(s); }
  for (const w of WEAPONS) { expect(eco.produce(s, w.alias, now), w.alias).toBeNull(); finish(s); const made = s.weapons.at(-1)!; expect(made.alias).toBe(w.alias); expect(eco.scrap(s, made.uid)).toBeNull(); }
  for (const a of ARMORS) for (const slot of PART_SLOTS) { if (eco.produceBlock(s, `${a.alias}:${slot}`) === 'Owned') continue; expect(eco.produce(s, `${a.alias}:${slot}`, now), a.alias).toBeNull(); finish(s); const made = s.parts.at(-1)!; expect(eco.wear(s, made.uid)).toBeNull(); while (eco.partBlock(s, made) !== 'Fully upgraded') { expect(eco.upgradePart(s, made.uid, now)).toBeNull(); finish(s); } eco.wear(s, s.parts.find(p => p.slot === slot && p !== made)!.uid); expect(eco.scrapPart(s, made.uid)).toBeNull(); }
});

test('every prize exists', () => { for (const { name, reward: r } of QUESTS) { if (r.gun) expect(WEAPONS.some(w => w.alias === r.gun), name).toBe(true); if (r.part) expect(ARMORS.some(a => a.alias === r.suit), name).toBe(true); if (r.skill) expect(SKILLS[r.skill], name).toBeDefined(); } });
test('the quest line can be played from first to last', () => {
  const s = eco.newGame(0);
  for (const q of QUESTS) {
    expect(QUESTS[s.quest].name).toBe(q.name);
    rich(s);
    if (!eco.questDone(s)) switch (q.type) {
      case 'raid': if (q.target !== 'Drill') expect(NPC_BASES.some(b => b.name === q.target), q.target).toBe(true); s.cleared[q.target] = 1; break;
      case 'collect': now += 6e4; expect(eco.collect({ ...s, res: { ...s.res, metal: 0 } } as eco.GameState, eco.ofType(s, q.target as BuildingType)!, now)).toBeGreaterThan(0); s.progress++; break;
      case 'build': build(s, q.target as BuildingType); break;
      case 'upgrade': upgradeTo(s, q.target as BuildingType, q.goal); break;
      case 'research': while (!s.techs.includes(q.target)) { const goal = TECHS.find(t => t.alias === q.target)!, first = goal.needs && !s.techs.includes(goal.needs) ? goal.needs : q.target; expect(eco.research(s, first, now), first).toBeNull(); finish(s); } break;
      case 'mutant': expect(eco.researchMutant(s, q.target as GuardRole, now)).toBeNull(); finish(s); break;
      case 'equip': expect(eco.produce(s, q.target, now)).toBeNull(); finish(s); expect(eco.equip(s, 0, s.weapons.at(-1)!.uid)).toBeNull(); break;
      case 'guard': for (const b of s.buildings) for (let i = 1; i <= q.goal && eco.setGuards(s, b, 'Grunt', i) === null; i++); break;
    }
    expect(eco.questDone(s), q.name).toBe(true);
    const guns = s.weapons.length, parts = s.parts.length; expect(eco.claimQuest(s)).toBe(q);
    expect([s.weapons.length - guns, s.parts.length - parts]).toEqual([q.reward.gun ? 1 : 0, q.reward.part ? 1 : 0]); if (q.reward.skill) expect(s.skills[q.reward.skill]).toBe(1);
  }
});

test('an upgrade keeps what the building already made', () => {
  const s = eco.newGame(0), forge = eco.ofType(s, 'forge')!; rich(s); forge.since = 0;
  expect(eco.startUpgrade(s, forge, 5000)).toBeNull();
  const end = s.jobs.build!.end, before = eco.stored(forge, end);
  eco.tick(s, end);
  expect(eco.stored(forge, end)).toBeCloseTo(before);
});

test('every desert has room for the whole base', () => {
  for (let seed = 1; seed < 60; seed++) { const s = eco.newGame(0, seed * 7919); rich(s); upgradeTo(s, 'hq', 5); for (const t of Object.keys(BUILDINGS) as BuildingType[]) build(s, t); }
});

test('gold ends a wait, or as much of it as it can pay for', () => {
  const s = eco.newGame(0), job = (min: number) => { s.jobs.build = { kind: 'build', target: '3', label: 'x', start: 0, end: min * 60000 }; };
  const full = (min: number) => Math.ceil(T.economy.goldPerMinute * min ** T.economy.goldPower);
  job(20); s.res.gold = 60;
  expect(eco.speedUp(s, 'build', 0)).toBeNull(); expect(s.res.gold).toBe(60 - full(20)); expect(eco.tick(s, 0)).toHaveLength(1);
  s.res.gold = 20; job(180); const left = 180 - (20 / T.economy.goldPerMinute) ** (1 / T.economy.goldPower);
  expect(eco.speedUp(s, 'build', 0)).toBeNull(); expect(s.res.gold).toBe(0); expect(s.jobs.build!.end / 60000).toBeCloseTo(left); const end = s.jobs.build!.end;
  expect(eco.speedUp(s, 'build', 0)).toMatch(/No gold/); expect(s.jobs.build!.end).toBe(end);
});

test('the base lessons show each kind of quest once', () => {
  const s = eco.newGame(0), kinds = new Set<string>(); s.quest = 1;
  for (; s.quest < QUESTS.length; s.quest++) { const q = QUESTS[s.quest], first = !kinds.has(q.type); s.cleared = {}; s.buildings = s.buildings.filter(b => q.type !== 'build' || b.type !== q.target); if (eco.questDone(s)) continue; expect(guide(s).length > 0, q.name).toBe(first); learn(s); kinds.add(q.type); }
  expect(kinds.size).toBeGreaterThan(6);
});

test('a slot is called beatable only by a spare gun that shows a higher number', () => {
  const s = eco.newGame(0), gun = (alias: string, damage = 0) => { const w = { uid: s.nextId++, alias, rarity: 0, mods: { damage } }; s.weapons.push(w); return w; };
  s.weapons = []; const [a, b] = WEAPONS.filter(w => w.cls === 'Pistol').sort((x, y) => power({ uid: 0, alias: x.alias, rarity: 0, mods: {} }) - power({ uid: 0, alias: y.alias, rarity: 0, mods: {} })).filter((_, i, all) => !i || i === all.length - 1).map(w => w.alias);
  const weak = gun(a), strong = gun(b); s.equipped = [strong.uid, weak.uid, null, null];
  expect(eco.betterGuns(s, 0)).toEqual([]); expect(eco.betterGuns(s, 1)).toEqual([]); // the better one is worn already
  gun(a, 0.0001); expect(eco.betterGuns(s, 1)).toEqual([]); // the same number on both cards
  const spare = gun(b); expect(eco.betterGuns(s, 1)).toEqual([spare]); expect(eco.betterGuns(s, 0)).toEqual([]);
  s.equipped[1] = spare.uid; expect(eco.betterGuns(s, 1)).toEqual([]);
});
test('guns are only called better than their own kind', () => {
  const s = eco.newGame(0), of = (cls: string) => WEAPONS.filter(w => w.cls === cls).map(w => ({ uid: s.nextId++, alias: w.alias, rarity: 0, mods: {} })).sort((x, y) => power(x) - power(y)), smgs = of('SMG'), guns = of('Shotgun');
  s.weapons = [smgs[0], guns.at(-1)!]; s.equipped = [smgs[0].uid, null, null, null]; expect(power(guns.at(-1)!)).toBeGreaterThan(power(smgs[0]));
  expect(eco.betterGuns(s, 0)).toEqual([]); s.weapons.push(smgs.at(-1)!); expect(eco.betterGuns(s, 0)).toEqual([smgs.at(-1)]);
});
test('full racks keep the found guns the player has none of', () => {
  const s = eco.newGame(0), gun = (alias: string, damage = 0) => ({ uid: s.nextId++, alias, rarity: 0, mods: { damage } }), [a, b, c] = WEAPONS.map(w => w.alias); s.weapons = []; while (s.weapons.length < eco.bagSize(s) - 2) s.weapons.push(gun(a));
  const o = eco.applyRaid(s, { name: 'Miners 1', win: true, drill: false, rival: false, xp: 0, loot: {}, weapons: [gun(a, 9), gun(b), gun(b, 1), gun(c)], kills: 0, headshots: 0, streak: 0, deaths: 0, seconds: 1, rooms: 1 });
  expect(o.scrapped).toBe(2); expect(o.guns.map(w => w.alias).sort()).toEqual([b, c].sort()); expect(o.guns.find(w => w.alias === b)!.mods.damage).toBe(1); expect(s.weapons).toHaveLength(eco.bagSize(s));
});
test('a gun from the workshop is never weaker than its card', () => { for (const w of WEAPONS) for (let i = 1; i < 30; i++) expect(power(makeWeapon(rng(i), i, w.alias, 1))).toBeGreaterThanOrEqual(power({ uid: 0, alias: w.alias, rarity: 1, mods: {} })); });
