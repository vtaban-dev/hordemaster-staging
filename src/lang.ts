/** The game is written in English, and its rules compare those English words. What reaches the screen goes through here last and comes out in the language of the player. */
import { sdk } from './portal';
export type Lang = 'en' | 'tr';
const KEY = 'hordemaster-lang', page = typeof document !== 'undefined';
const chosen = (): Lang => { try { const v = localStorage.getItem(KEY); if (v === 'en' || v === 'tr') return v; } catch { /* private window */ } return (sdk?.user.systemInfo.locale ?? navigator.language).toLowerCase().startsWith('tr') ? 'tr' : 'en'; };
export const lang: Lang = page ? chosen() : 'en';
export const LANGS: [Lang, string][] = [['en', 'English'], ['tr', 'Türkçe']];
/** Numbers and dates. */ export const locale = lang === 'tr' ? 'tr-TR' : 'en-US';
/** The words are in place once, before anything is drawn, so another language starts the page anew. */
export function speak(l: Lang) { try { localStorage.setItem(KEY, l); } catch { return; } location.reload(); }

/** Looks a text up as it stands, then piece by piece, then as a sentence with gaps ("Wave {} of {}"). Undefined when nothing fits. */
export function translator(words: Record<string, string>): (text: string) => string | undefined {
  const size = (k: string) => k.replaceAll('{}', '').length, gaps = Object.keys(words).filter(k => k.includes('{}') && k[0] !== '@').sort((a, b) => size(b) - size(a))
    .map(k => ({ like: new RegExp(`^${k.split('{}').map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(.+?)')}$`), out: words[k].split('{}') }));
  const known = (s: string): string | undefined => {
    if (Object.hasOwn(words, s)) return words[s]; if (!/\p{L}/u.test(s)) return s;
    for (const by of [': ', ', ']) if (s.includes(by)) { const all = s.split(by).map(known); if (all.every(x => x !== undefined)) return all.join(by); }
    const many = /^(.+) (\d+)$/.exec(s); if (many && Object.hasOwn(words, many[1])) return `${words[many[1]]} ${many[2]}`;
    for (const { like, out } of gaps) { const m = like.exec(s); if (m) return out.reduce((a, x, i) => a + (known(m[i]) ?? m[i]) + x); }
    if (s.startsWith('the ')) return known(`The ${s.slice(4)}`);
    return undefined;
  };
  return known;
}
let find: ReturnType<typeof translator> = () => undefined; const cache = new Map<string, string>();
/** Texts nobody has translated yet; the test page reads them. */ export const misses = new Set<string>();
export async function learnWords() { if (lang === 'tr') find = translator((await import('./data/tr.json')).default); }
/** `place` picks another word for the same English one, such as on a button. */
export function tr(text: string, place = ''): string {
  if (lang === 'en' || !/\p{L}/u.test(text)) return text; const key = place + text, had = cache.get(key); if (had !== undefined) return had;
  const [, a, s, z] = /^(\s*)(.*?)(,?\s*)$/s.exec(text)!, word = (place && find(place + s)) || find(s) || (z.includes(',') ? find(s + z.trim()) : undefined);
  if (word === undefined) misses.add(s); const out = word === undefined ? text : a + word + z; if (cache.size > 5000) cache.clear(); cache.set(key, out); cache.set(place + out, out); return out;
}
/** Big letters: Turkish has two kinds of i. */ export const upper = (s: string) => s.toLocaleUpperCase(locale);

const NAMES = ['aria-label', 'title'];
/** Every text in this piece of the page. */
export function localize(root: Node) {
  if (lang === 'en') return; if (root instanceof Text) { const t = root.data, now = tr(t, root.parentElement?.closest('.btn') ? '@btn ' : ''); if (now !== t) root.data = now; return; }
  if (root instanceof Element) for (const n of NAMES) { const v = root.getAttribute(n); if (v) { const now = tr(v); if (now !== v) root.setAttribute(n, now); } }
  root.childNodes.forEach(localize);
}
/** Keeps `root` in the player's language, whoever writes to it: this runs before the browser paints. */
export function keepLocal(root: Node) {
  if (lang === 'en') return; document.documentElement.lang = lang;
  new MutationObserver(all => { for (const m of all) if (m.type === 'characterData') localize(m.target); else m.addedNodes.forEach(localize); }).observe(root, { childList: true, characterData: true, subtree: true });
}
