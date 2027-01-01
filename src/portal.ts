/** The build for CrazyGames (`npm run build:crazygames`), which runs in a frame on their pages. Everywhere else `PORTAL` is false and nothing in here does anything. */
export const PORTAL = import.meta.env.MODE === 'crazygames';
type Store = Pick<Storage, 'getItem' | 'setItem'>;
/** The part of their SDK (v3) that the game uses; https://docs.crazygames.com/sdk/intro/ */
interface Sdk {
  init(): Promise<void>; readonly environment: string; readonly data: Store;
  readonly game: { readonly settings: { muteAudio: boolean }; addSettingsChangeListener(f: () => void): void; gameplayStart(): void; gameplayStop(): void; loadingStart(): void; loadingStop(): void; inviteLink(params: Record<string, string>): string };
  readonly user: { readonly systemInfo: { locale?: string }; addAuthListener(f: () => void): void };
}
type Host = { CrazyGames?: { SDK: Sdk } };

/** On a phone the game runs in a second frame inside the first (mobile.ts), and the outer page keeps the SDK. */
export const INNER = 'hordemaster-inner', inner = PORTAL && window.name === INNER;
const late = (ms: number) => new Promise<never>((_, no) => { setTimeout(() => no(new Error('late')), ms); });
/** Null when it is blocked, or when the page is not on CrazyGames: the game then plays as it does on its own site. */
async function connect(): Promise<Sdk | null> {
  const host = (inner ? window.parent : window) as unknown as Host;
  try {
    if (!inner) {
      await Promise.race([late(10000), new Promise<void>((ok, no) => { const e = document.createElement('script'); e.src = 'https://sdk.crazygames.com/crazygames-sdk-v3.js'; e.onload = () => ok(); e.onerror = () => no(new Error('blocked')); document.head.append(e); })]);
      await Promise.race([late(10000), host.CrazyGames!.SDK.init()]);
    }
    const sdk = host.CrazyGames!.SDK; if (sdk.environment !== 'crazygames' && sdk.environment !== 'local') return null;
    if (!inner) sdk.game.loadingStart(); return sdk;
  } catch { return null; }
}
export const sdk = PORTAL ? await connect() : null;

/** Their store follows the player's account from one machine to the next. It throws while it is switched off in the submission form. */
const cloud = (() => { try { sdk?.data.getItem('hordemaster-save'); return sdk?.data; } catch { return undefined; } })();
/** Where the save lives. */ export const store = (): Store => cloud ?? localStorage;

let on = false;
/** Told all the time; CrazyGames hears of it when a fight or a ride begins and when it stops. */
export function playing(now: boolean) { if (!sdk || now === on) return; on = now; if (now) sdk.game.gameplayStart(); else sdk.game.gameplayStop(); }
