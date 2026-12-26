import { describe, expect, it } from 'vitest';
import { rollPart } from '../src/rules/armor';
import { armor, BUILDINGS, NPC_BASES, T, weapon } from '../src/rules/data';
import { advice, buyOffer, deserialize, marketOf, newGame, scrap, scrapValue, serialize, shortOf, tick, upgradeGun, speedUpCost, storageCap, stored, type Job } from '../src/rules/economy';
import { gunLevel, gunUpgrade, MAX_GUN_LEVEL, power, rollWeapon } from '../src/rules/loot';
import { rng } from '../src/rules/rng';
import { baseSpec, reachOf, rivalBases, sumOf, totalLoot, winGold } from '../src/rules/raidspec';

const haul = (i: number, wins = 0) => sumOf(totalLoot(baseSpec(NPC_BASES[i], false, 0, wins)));
describe('what a raid is worth', () => {
  it('pays more for coming back, and the guards are ready for it', () => {
    NPC_BASES.forEach((b, i) => {
      const heads = (w: number) => baseSpec(b, false, 0, w).rooms.flatMap(r => r.waves.flat()).reduce((n, u) => n + u.count, 0);
      expect(haul(i, 1) / haul(i), b.name).toBeCloseTo(T.raid.again.loot[1], 1); expect(haul(i, 2) / haul(i)).toBeCloseTo(T.raid.again.loot[2], 1); expect(haul(i, 9)).toBe(haul(i, 2));
      expect(heads(1)).toBeGreaterThan(heads(0)); expect(heads(2)).toBeGreaterThan(heads(1)); expect(baseSpec(b, false, 0, 1).boss!.powers!.length).toBeGreaterThanOrEqual(baseSpec(b).boss!.powers?.length ?? 0);
    });
  });
  it('never lets rivals run away from the road, whatever level the player has', () => {
    for (let i = 0; i < NPC_BASES.length; i++) { const cleared = Object.fromEntries(NPC_BASES.slice(0, i).map(b => [b.name, 1])), reach = reachOf(cleared); for (const b of rivalBases(60, i, reach)) { const got = sumOf(totalLoot(baseSpec(b, true))) / reach.haul; expect(got).toBeGreaterThan(1.1); expect(got).toBeLessThan(1.9); expect(b.level).toBeLessThanOrEqual(NPC_BASES[i].level + 2); } }
  });
});
describe('what a base makes', () => {
  it('fills up in hours, and never past its store', () => {
    const s = newGame(0), forge = s.buildings.find(b => b.type === 'forge')!, l = BUILDINGS.forge[0]; expect(stored(forge, 0)).toBe(l.capacity); forge.since = 0; expect(stored(forge, 6e4)).toBeLessThan(l.capacity / 5); expect(stored(forge, 9e9)).toBe(l.capacity);
    for (const x of BUILDINGS.forge.slice(2)) { const hours = x.capacity / x.perHour; expect(hours).toBeGreaterThanOrEqual(1); expect(hours).toBeLessThanOrEqual(8); }
  });
  it('asks more for every level, but never several times what the one before cost', () => {
    for (const all of Object.values(BUILDINGS)) for (let i = 3; i < all.length; i++) { const now = sumOf(all[i].cost), was = sumOf(all[i - 1].cost); expect(now).toBeGreaterThan(was); if (all === BUILDINGS.hq) expect(now / was).toBeLessThan(3.5); }
    // the store has room for the next level of the yard
    for (let i = 1; i < 9; i++) { const s = newGame(0); s.buildings.push({ id: 90, type: 'silo', q: 9, r: 9, rot: 0, level: i, since: 0, guards: {} }); expect(storageCap(s)).toBeGreaterThanOrEqual(BUILDINGS.hq[i].cost.metal!); }
  });
});
describe('gold', () => {
  it('pays more for every star, and never enough to skip everything and empty the market too', () => {
    const b = NPC_BASES[3], pay = [0, 1, 2].map(w => winGold(baseSpec(b, false, 0, w))); expect(pay[1]).toBeGreaterThan(pay[0]); expect(pay[2]).toBeGreaterThan(pay[1]); expect(winGold(baseSpec(b, false, 0, 9))).toBe(pay[2]);
    expect(pay[0]).toBeLessThan(T.economy.market.gold['2'] / 4);
  });
  it('makes long waits cheaper by the minute', () => { const job = (min: number) => speedUpCost({ end: min * 6e4 } as Job, 0); expect(job(1)).toBe(3); expect(job(600)).toBeLessThan(400); expect(job(600)).toBeGreaterThan(job(60)); });
  it('buys each thing on the market once a day', () => {
    const s = newGame(0); s.res.gold = 2000; expect(buyOffer(s, 7, 0)).toBeTruthy(); s.cleared[T.economy.market.after] = 1; const o = marketOf(s, 7); expect(o).toEqual(marketOf(s, 7)); expect(o.every(x => x.rarity >= 2)).toBe(true);
    const had = s.weapons.length; expect(buyOffer(s, 7, 0)).toBeNull(); expect(s.weapons.length).toBe(had + 1); expect(s.res.gold).toBe(2000 - o[0].gold); expect(buyOffer(s, 7, 0)).toMatch(/Sold/); expect(marketOf(s, 8)[0].sold).toBe(false); s.res.gold = 0; expect(buyOffer(s, 8, 1)).toBe('Not enough gold');
  });
});
describe('the gunsmith', () => {
  const rich = () => { const s = newGame(0); s.res.machinery = 1e9; s.buildings.find(b => b.type === 'workshop')!.level = 9; return s; };
  it('takes a gun up level by level, each one stronger and dearer', () => {
    const s = rich(), uid = s.equipped[0]!, gun = () => s.weapons.find(w => w.uid === uid)!; let was = power(gun()), cost = 0, now = 0;
    for (let l = 1; l < MAX_GUN_LEVEL; l++) { expect(gunLevel(gun())).toBe(l); expect(gunUpgrade(gun()).cost).toBeGreaterThan(cost); cost = gunUpgrade(gun()).cost; expect(upgradeGun(s, uid, now)).toBeNull(); expect(scrap(s, uid)).toBeTruthy(); now += 1e10; tick(s, now); expect(power(gun())).toBeGreaterThan(was); was = power(gun()); }
    expect(upgradeGun(s, uid, now)).toBe('Fully upgraded'); expect(deserialize(serialize(s))!.weapons.find(w => w.uid === uid)!.level).toBe(MAX_GUN_LEVEL);
  });
  it('needs a workshop as far along as the gun, and gives most of the price back for scrap', () => {
    const s = rich(), gun = s.weapons.find(w => w.uid === s.equipped[0])!, plain = scrapValue(gun); gun.level = 5; expect(scrapValue(gun)).toBeGreaterThan(plain); s.buildings.find(b => b.type === 'workshop')!.level = 4; expect(upgradeGun(s, gun.uid, 0)).toBe('Needs Workshop level 5');
  });
  it('is what the later bases ask for', () => {
    const s = rich(); expect(shortOf(s, 1)).toBeLessThan(1); expect(shortOf(s, 7)).toBeGreaterThan(1); s.weapons.forEach(w => { w.level = 6; }); s.parts.forEach(p => { p.level = 6; }); expect(shortOf(s, 11)).toBeLessThan(1); expect(advice(s, 9)).toBe('Research better gear'); s.techs = Array.from({ length: 12 }, (_, i) => `t${i}`); expect(advice(s, 11)).toBeNull();
  });
  it('waits for the lab: raids only drop what it knows', () => {
    const r = rng(7), s = newGame(0), guns = (techs: string[]) => new Set(Array.from({ length: 200 }, () => weapon(rollWeapon(r, 0, 30, 0, techs).alias).tech)), suits = (techs: string[]) => new Set(Array.from({ length: 200 }, () => armor(rollPart(r, 0, 30, 1, techs).suit).tech));
    expect([...guns(s.techs)]).toEqual(['Research_1']); expect([...suits(s.techs)]).toEqual(['Research_A']);
    const more = [...s.techs, 'Research_2', 'Research_B']; expect([...guns(more)].every(t => more.includes(t))).toBe(true); expect([...suits(more)].every(t => more.includes(t))).toBe(true); expect(suits(more).has('Research_B')).toBe(true);
  });
});
