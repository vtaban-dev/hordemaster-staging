import { PORTAL } from './portal';
import { el } from './ui/dom';

/** Advertisements. The test site and a developer's machine show a stand-in; anywhere else there are none yet, and nothing in the game offers one. A portal's own player takes the place of `play` here. */
const STAND_IN = !PORTAL && (location.pathname.includes('-staging') || ['localhost', '127.0.0.1'].includes(location.hostname));
export const ads = {
  on: STAND_IN,
  /** When the last one ended. The page counts as one, so nobody is met by an advertisement. */ last: performance.now(),
  /** Runs one, and says whether it was watched to the end. */
  async show(): Promise<boolean> { if (!this.on) return false; const seen = await play(); this.last = performance.now(); return seen; },
};
function play(): Promise<boolean> {
  return new Promise(done => {
    let left = 4; const box = el('dialog', 'steps ad', '<h2>Test ad</h2><p>A real advertisement plays here later.</p><b></b>'), count = box.querySelector('b')!; count.textContent = String(left);
    box.addEventListener('cancel', e => e.preventDefault()); document.getElementById('ui')!.append(box); box.showModal();
    const t = setInterval(() => { count.textContent = String(--left); if (left > 0) return; clearInterval(t); box.close(); box.remove(); done(true); }, 1000);
  });
}
