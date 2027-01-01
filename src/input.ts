import { touch } from './mobile';
import { PORTAL } from './portal';

/** Keyboard, mouse and thumbs (ui/touch.ts). `pressed` holds the keys that went down since the last frame. */
export class Input {
  readonly down = new Set<string>(); readonly pressed = new Set<string>(); readonly buttons = new Set<number>(); readonly clicked = new Set<number>();
  dx = 0; dy = 0; wheel = 0; active = false;
  /** The thumb stick: right and forward, up to 1. */ readonly stick = { x: 0, y: 0 };
  /** A game controller is in their hands (pad.ts). */ pad = false; /** Shakes it: the heavy motor, the light one, milliseconds. */ rumble: (strong: number, weak: number, ms: number) => void = () => undefined;
  onUnlock: () => void = () => undefined;
  constructor(private el: HTMLElement) {
    addEventListener('keydown', e => {
      if (!this.active) return;
      // macOS sends no keyup for keys let go while Cmd is held, so Cmd drops everything
      if (e.metaKey) { this.release(); return; }
      if (/^(Key|Digit|Space|Tab|Alt|Control)/.test(e.code)) e.preventDefault(); // Ctrl + S and friends are only moves here
      if (PORTAL && e.code.startsWith('Control')) return; // crouching with Ctrl and walking with W would close the tab; C does it there
      if (!e.repeat) { this.down.add(e.code); this.pressed.add(e.code); }
    });
    addEventListener('keyup', e => { if (this.active && e.code === 'AltLeft') e.preventDefault(); this.down.delete(e.code); });
    // Ctrl + W cannot be kept from the browser, so it has to ask before it closes a raid
    if (!PORTAL) addEventListener('beforeunload', e => { if (this.active) e.preventDefault(); });
    addEventListener('blur', () => this.release()); document.addEventListener('visibilitychange', () => this.release());
    addEventListener('mousemove', e => { if (this.locked) { this.dx += e.movementX; this.dy += e.movementY; } });
    addEventListener('mousedown', e => { if (this.locked) { this.buttons.add(e.button); this.clicked.add(e.button); e.preventDefault(); } });
    addEventListener('mouseup', e => this.buttons.delete(e.button));
    addEventListener('wheel', e => { if (this.locked) this.wheel += Math.sign(e.deltaY); }, { passive: true });
    addEventListener('contextmenu', e => { if (this.active) e.preventDefault(); });
    document.addEventListener('pointerlockchange', () => { if (!this.captured && this.active) { this.release(); this.onUnlock(); } });
  }
  /** Some browsers and embedded views refuse pointer lock; the plain mouse then steers. */
  private free = false;
  get captured() { return document.pointerLockElement === this.el; }
  get locked() { return this.captured || (this.free && this.active); }
  async lock() { if (this.captured || touch) return; if (this.pad) { this.free = true; return; } /* browsers only hand the mouse over to a click */ try { await this.el.requestPointerLock(); this.free = false; } catch { this.free = true; } }
  /** Lets go of everything held. */
  release() { this.down.clear(); this.buttons.clear(); this.pressed.clear(); this.clicked.clear(); this.stick.x = this.stick.y = 0; }
  unlock() { this.free = false; this.release(); if (this.captured) document.exitPointerLock(); }
  endFrame() { this.pressed.clear(); this.clicked.clear(); this.dx = this.dy = this.wheel = 0; }
}
