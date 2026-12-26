import { NPC_BASES, T, type NpcBase } from './data';
import { pace } from './pace';
import { goldShare } from './raidspec';
import type { RaidResult } from './economy';

/** Gold for a new goal of this base. */
export const goalGold = (name: string) => Math.max(3, Math.round(T.economy.goldPerGoal * goldShare(name, 1)));

/** Every base of the road has two goals besides the stars: take it without dying, and one thing of its own. Each pays gold once. */
export interface Aim { text: string; done: (r: RaidResult) => boolean }
export function aims(b: NpcBase): Aim[] {
  const i = NPC_BASES.indexOf(b), way = pace(b, i), time = way.length * 45, row = 8 + Math.floor(i / 2), heads = way.filter(r => !r.mood).length * 3 + (i >> 1);
  const own: Aim[] = [
    { text: `Finish within ${Math.floor(time / 60)}:${String(time % 60).padStart(2, '0')}`, done: r => r.seconds <= time },
    { text: `${row} kills in a row`, done: r => r.streak >= row },
    { text: `${heads} headshots`, done: r => r.headshots >= heads },
  ];
  return [{ text: 'Finish without dying', done: r => r.deaths === 0 }, own[i % 3]];
}
/** Which goals this raid met, one bit each. */
export const earned = (r: RaidResult): number => { const b = NPC_BASES.find(x => x.name === r.name); return b && r.win ? aims(b).reduce((m, a, i) => m | (a.done(r) ? 1 << i : 0), 0) : 0; };
export const goalCount = (mask: number) => [1, 2].filter(b => mask & b).length;
