/** What the game tells its makers, by way of PostHog in Europe: how far somebody gets, what they build, where they stop, what breaks. A random number stands for the player; no name, no cookie, no address. */
const TO = 'https://eu.i.posthog.com/i/v0/e/', KEY = 'phc_D2FAMsosq2ncRc9Rz8qNgg9PQPrLka4G8X4GbGum3TRy'; // the key only lets events in, and every visitor can read it
declare const __BUILD__: string;
import { PORTAL } from './portal';

const QUIET = 'hordemaster-quiet', MARK = 'hordemaster-open', WHO = 'hordemaster-player', SEEN = 'hordemaster-seen', here = typeof window !== 'undefined';
const keep = <V>(f: () => V): V | null => { try { return f(); } catch { return null; } }; // a private window may refuse to remember
const local = here && ['localhost', '127.0.0.1'].includes(location.hostname), staging = here && location.pathname.includes('-staging');

export const reports = {
  get on() { return keep(() => localStorage.getItem(QUIET)) !== '1'; },
  set on(v: boolean) { keep(() => v ? localStorage.removeItem(QUIET) : localStorage.setItem(QUIET, '1')); },
};
export type Facts = Record<string, string | number | boolean | undefined>;

/** The kind of machine, as far as a browser says. An iPad calls itself a Mac, but no Mac has a touch screen. */
export function machine(ua: string, fingers: number, width: number, height: number) {
  const ios = /iPhone|iPod/.test(ua), pad = /iPad/.test(ua) || (/Macintosh/.test(ua) && fingers > 1), droid = /Android/.test(ua), held = ios || pad || droid;
  const os = ios || pad ? 'iOS' : droid ? 'Android' : /Windows/.test(ua) ? 'Windows' : /CrOS/.test(ua) ? 'Chrome OS' : /Macintosh/.test(ua) ? 'Mac OS X' : /Linux/.test(ua) ? 'Linux' : 'Other';
  const browser = /Edg(e|A|iOS)?\//.test(ua) ? 'Microsoft Edge' : /OPR\/|OPT\//.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'Other';
  return { $device_type: !held ? 'Desktop' : pad || (droid && Math.min(width, height) >= 600) ? 'Tablet' : 'Mobile', $os: os, $browser: browser, $screen_width: width, $screen_height: height };
}
/** A number that starts with the time, which is how PostHog wants to know a visit. */
export function visitId(now: number) { const t = now.toString(16).padStart(12, '0'), r = Array.from(crypto.getRandomValues(new Uint8Array(10)), b => b.toString(16).padStart(2, '0')).join(''); return `${t.slice(0, 8)}-${t.slice(8)}-7${r.slice(1, 4)}-${'89ab'[parseInt(r[4], 16) % 4]}${r.slice(5, 8)}-${r.slice(8, 20)}`; }

const on = here ? machine(navigator.userAgent, navigator.maxTouchPoints, screen.width, screen.height) : null;
const who = here ? keep(() => { let id = localStorage.getItem(WHO); if (!id) localStorage.setItem(WHO, id = visitId(Date.now())); return id; }) ?? visitId(Date.now()) : '';
/** What the privacy page needs to show them their number. */ export const privacy = () => `${import.meta.env.BASE_URL}privacy.html#${who}`;
let card: () => Facts = () => ({}), visit = '', spoke = 0;
/** What is true of the player right now; it goes along with everything told, and stands on their card. */
export const about = (f: () => Facts) => { card = f; };
/** Everything told since the page was opened, on a developer's machine only. */ export const told: { event: string; properties: Record<string, unknown> }[] = [];

export function tell(event: string, facts: Record<string, unknown> = {}) {
  if (!here) return; const now = Date.now(), me = keep(card) ?? {}; if (!visit || now - spoke > 30 * 60_000) visit = visitId(now); spoke = now;
  const properties = { ...on, ...me, ...facts, site: staging ? 'staging' : PORTAL ? 'crazygames' : location.hostname, version: __BUILD__, $session_id: visit, $lib: 'hordemaster', $ip: null, $geoip_disable: true, $set: { ...me, $os: on!.$os, $browser: on!.$browser, $device_type: on!.$device_type } };
  if (import.meta.env.DEV) told.push({ event, properties });
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean }; if (local || !reports.on || nav.webdriver || nav.globalPrivacyControl || nav.doNotTrack === '1') return;
  void fetch(TO, { method: 'POST', body: JSON.stringify({ api_key: KEY, event, distinct_id: who, timestamp: new Date(now).toISOString(), properties }), keepalive: true, credentials: 'omit', referrerPolicy: 'no-referrer' }).catch(() => undefined); // a blocker or no network: the game goes on
}

/** One line for an error of ours: what it said and where, without addresses. Null for anything that is not ours, such as a browser extension. */
export function errorName(e: { message?: string; stack?: string } | null | undefined, home: string, file = ''): string | null {
  const at = `${e?.stack ?? ''}\n${file}`.split('\n').find(l => l.includes(home) && /\.(js|ts)/.test(l)); if (!at || !e?.message || e.message.startsWith('ResizeObserver')) return null;
  const spot = at.slice(at.indexOf(home) + home.length).match(/([\w.-]+\.(?:js|ts))(?:\?[^:]*)?((?::\d+){0,2})/); return `${e.message.replace(/https?:\S+/g, '').replace(/\s+/g, ' ').slice(0, 90)} @ ${spot ? spot[1] + spot[2] : '?'}`;
}
const MOST = 5, known = new Set<string>();
const broke = (e: { name?: string; message?: string; stack?: string } | null | undefined, file = '') => {
  const name = errorName(e, location.origin, file); if (!name || known.has(name) || known.size >= MOST) return; known.add(name);
  tell('$exception', { $exception_list: [{ type: e?.name ?? 'Error', value: name, mechanism: { handled: false, synthetic: false } }], $exception_level: 'error' });
};

export interface Mark { tab: string; at: number; where: string }
/** A page that closes takes its mark away. One left behind by this very tab, or by one that has long gone silent, belongs to a page that died. */
export const died = (m: Mark | null, tab: string, now: number) => !!m && (m.tab === tab || now - m.at > 60_000);

/** When somebody last had the game open in this browser; read before `watchOver` starts. */ export const lastSeen = () => Number(keep(() => localStorage.getItem(SEEN))) || 0;
/** Starts keeping the mark. `where` says what the player is doing. */
export function watchOver(where: () => string) {
  const tab = keep(() => sessionStorage.getItem(MARK)) ?? Math.random().toString(36).slice(2); keep(() => sessionStorage.setItem(MARK, tab));
  const old = keep(() => JSON.parse(localStorage.getItem(MARK) ?? 'null') as Mark | null); if (died(old, tab, Date.now())) tell('crash', { where: old!.where });
  const mark = () => { if (document.hidden) return; keep(() => localStorage.setItem(SEEN, String(Date.now()))); keep(() => localStorage.setItem(MARK, JSON.stringify({ tab, at: Date.now(), where: where() } satisfies Mark))); }, leave = () => { keep(() => { if ((JSON.parse(localStorage.getItem(MARK) ?? 'null') as Mark | null)?.tab === tab) localStorage.removeItem(MARK); }); };
  mark(); setInterval(mark, 5000); addEventListener('pagehide', leave); document.addEventListener('visibilitychange', () => document.hidden ? leave() : mark()); // a phone may end a hidden page whenever it likes
}
if (here) {
  addEventListener('error', e => { if (e instanceof ErrorEvent) broke(e.error ?? { message: e.message }, `${e.filename}:${e.lineno}:${e.colno}`); });
  addEventListener('unhandledrejection', e => { broke(e.reason as Error); });
}
