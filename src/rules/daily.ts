import { rollPart, type ArmorPart } from './armor';
import { T } from './data';
import { partBag, playerLevel, type GameState, type JobKind } from './economy';
import { rng } from './rng';

/** What brings a player back: gold for every day in a row, three small jobs that are others tomorrow, and what a watched advertisement pays. */
const D = T.economy.daily;
export type Deed = 'raids' | 'kills' | 'heads' | 'collects' | 'jobs';
export interface Mission { deed: Deed; goal: number; text: string }
export const MISSIONS: Mission[] = [
  { deed: 'raids', goal: 2, text: 'Win 2 raids' }, { deed: 'kills', goal: 40, text: 'Take down 40 mutants' }, { deed: 'heads', goal: 12, text: 'Land 12 headshots' },
  { deed: 'collects', goal: 4, text: 'Empty your plants 4 times' }, { deed: 'jobs', goal: 3, text: 'Start 3 upgrades or research jobs' },
];
export type Offer = 'gold' | 'time';
/** `row`: days in a row up to and with today; `came`: today's gold is taken; `paid`: a bit for every job. */
export interface Daily { day: number; row: number; came: boolean; done: Partial<Record<Deed, number>>; paid: number; seen: Partial<Record<Offer, number>> }

/** Today's page, a new one on a new day. A missed day starts the row over. */
export function today(s: GameState, day: number): Daily {
  const had = s.daily; if (had?.day === day) return had;
  return s.daily = { day, row: had?.came && had.day === day - 1 ? had.row + 1 : 1, came: false, done: {}, paid: 0, seen: {} };
}
/** Three of the jobs, the same for everybody on that day. */
export function missionsOf(day: number): Mission[] { const r = rng(day * 7919 + 5), left = [...MISSIONS]; return Array.from({ length: 3 }, () => left.splice(Math.floor(r() * left.length), 1)[0]); }
export const track = (s: GameState, day: number, deed: Deed, n = 1) => { const d = today(s, day); d.done[deed] = (d.done[deed] ?? 0) + n; };
export const missionDone = (d: Daily, m: Mission) => (d.done[m.deed] ?? 0) >= m.goal;

export const loginGold = (row: number) => D.login[(row - 1) % D.login.length];
export const lastOfWeek = (row: number) => row % D.login.length === 0;
/** Gold for coming back; the seventh day in a row adds a rare piece of armor. */
export function checkIn(s: GameState, day: number): { gold: number; part?: ArmorPart } | null {
  const d = today(s, day); if (d.came) return null; d.came = true; const gold = loginGold(d.row); s.res.gold += gold;
  if (!lastOfWeek(d.row) || s.parts.length >= partBag(s)) return { gold };
  const part = rollPart(rng(s.seed + s.nextId * 7919), s.nextId++, playerLevel(s), 2, s.techs); s.parts.push(part); return { gold, part };
}
export function claimMission(s: GameState, day: number, i: number): number {
  const d = today(s, day), m = missionsOf(day)[i]; if (!m || d.paid & 1 << i || !missionDone(d, m)) return 0;
  d.paid |= 1 << i; s.res.gold += D.mission; return D.mission;
}
/** Something on the daily page waits to be taken. */
export const dailyNews = (s: GameState, day: number) => { const d = today(s, day); return !d.came || missionsOf(day).some((m, i) => !(d.paid & 1 << i) && missionDone(d, m)); };

/* ---------- advertisements: only ever a choice, and only so many a day ---------- */
export const adsLeft = (s: GameState, day: number, o: Offer) => Math.max(0, D.ads - (today(s, day).seen[o] ?? 0));
const seen = (s: GameState, day: number, o: Offer) => { const d = today(s, day); d.seen[o] = (d.seen[o] ?? 0) + 1; };
export function adGold(s: GameState, day: number): number { if (!adsLeft(s, day, 'gold')) return 0; seen(s, day, 'gold'); s.res.gold += D.adGold; return D.adGold; }
/** Takes half an hour off a wait. */
export function adTime(s: GameState, day: number, kind: JobKind): boolean { const j = s.jobs[kind]; if (!j || !adsLeft(s, day, 'time')) return false; seen(s, day, 'time'); j.start -= D.adMinutes * 60000; j.end -= D.adMinutes * 60000; return true; }
