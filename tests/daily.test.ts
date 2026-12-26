import { describe, expect, it } from 'vitest';
import words from '../src/data/tr.json';
import { translator } from '../src/lang';
import { adGold, adsLeft, adTime, checkIn, claimMission, dailyNews, MISSIONS, missionsOf, today, track } from '../src/rules/daily';
import { NPC_BASES, QUESTS, T } from '../src/rules/data';
import { deserialize, newGame, serialize } from '../src/rules/economy';
import { baseSpec, climbOf, goldShare, winGold } from '../src/rules/raidspec';

const D = T.economy.daily;
describe('the daily page', () => {
  it('pays for every day in a row once, and starts over after a missed one', () => {
    const s = newGame(0), had = s.res.gold; expect(dailyNews(s, 10)).toBe(true); expect(checkIn(s, 10)!.gold).toBe(D.login[0]); expect(checkIn(s, 10)).toBeNull(); expect(s.res.gold).toBe(had + D.login[0]);
    for (let d = 11; d < 16; d++) expect(checkIn(s, d)!.part).toBeUndefined(); const seventh = checkIn(s, 16)!; expect(today(s, 16).row).toBe(7); expect(seventh.gold).toBe(D.login[6]); expect(seventh.part!.rarity).toBeGreaterThanOrEqual(2); expect(checkIn(s, 17)!.gold).toBe(D.login[0]);
    checkIn(s, 19); expect(today(s, 19).row).toBe(1); today(s, 20); expect(today(s, 21).row).toBe(1); expect(deserialize(serialize(s))!.daily).toEqual(s.daily);
  });
  it('has three different jobs a day, and pays each once when it is done', () => {
    for (let d = 0; d < 40; d++) expect(new Set(missionsOf(d).map(m => m.deed)).size).toBe(3);
    const s = newGame(0), m = missionsOf(5)[1]; expect(claimMission(s, 5, 1)).toBe(0); track(s, 5, m.deed, m.goal - 1); expect(claimMission(s, 5, 1)).toBe(0); track(s, 5, m.deed); expect(claimMission(s, 5, 1)).toBe(D.mission); expect(claimMission(s, 5, 1)).toBe(0); expect(today(s, 6).done).toEqual({});
    const tr = translator(words); for (const x of MISSIONS) expect(tr(x.text), x.text).toBeDefined();
  });
  it('lets advertisements pay only so often', () => {
    const s = newGame(0), had = s.res.gold; for (let i = 0; i < D.ads; i++) expect(adGold(s, 3)).toBe(D.adGold); expect(adGold(s, 3)).toBe(0); expect(adsLeft(s, 3, 'time')).toBe(D.ads); expect(s.res.gold).toBe(had + D.ads * D.adGold); expect(adsLeft(s, 4, 'gold')).toBe(D.ads);
    expect(adTime(s, 3, 'build')).toBe(false); expect(adsLeft(s, 3, 'time')).toBe(D.ads); s.jobs.build = { kind: 'build', target: '1', label: 'x', start: 0, end: 36e5 }; expect(adTime(s, 3, 'build')).toBe(true); expect(s.jobs.build.end).toBe(36e5 - D.adMinutes * 6e4);
  });
});
describe('gold along the road', () => {
  it('is generous for the first bases and scarce later, but never nothing', () => {
    const pay = NPC_BASES.map(b => winGold(baseSpec(b))); expect(pay[0]).toBe(T.economy.goldPerRaid[0]); expect(pay[2]).toBe(pay[0]); expect(pay[4]).toBeLessThan(pay[0] / 2); for (let i = 1; i < pay.length; i++) expect(pay[i]).toBeLessThanOrEqual(pay[i - 1]); expect(pay.at(-1)).toBeGreaterThan(0); expect(goldShare('Team Fight', 99)).toBe(T.economy.goldRoad.at(-1));
  });
  it('comes with every quest, the most of it early', () => { expect(QUESTS.every(q => q.reward.gold! > 0)).toBe(true); const small = QUESTS.filter(q => q.reward.gold! < 25); expect(small[0].reward.gold!).toBeGreaterThan(small.at(-1)!.reward.gold!); });
});
describe('the road', () => {
  it('starts easy, and asks for gear before the middle of it', () => {
    const climb = NPC_BASES.map(climbOf); expect(T.raid.climb.extra).toHaveLength(NPC_BASES.length); expect(climb.slice(0, 3)).toEqual([0, 0, 0]); for (const c of climb.slice(5)) expect(c).toBeGreaterThanOrEqual(5); expect(climb.at(-1)).toBe(Math.max(...climb));
    expect(climbOf({ name: 'Somebody', level: NPC_BASES[7].level })).toBe(climb[7]); expect(climbOf({ name: 'Drill', level: 1 })).toBe(0);
  });
});
