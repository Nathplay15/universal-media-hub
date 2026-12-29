import { settingsStore, setSetting } from './store';
import { listProfiles, saveProfiles } from './profiles';

/**
 * Codes à 4 chiffres : gardés sous forme d'empreinte (jamais en clair) et protégés des essais à la chaîne.
 * Les codes des versions précédentes sont convertis au démarrage.
 */
const ITER = 60_000;
const PLAIN = /^\d{4}$/;
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));

async function derive(pin: string, salt: Uint8Array<ArrayBuffer>, iter: number): Promise<string> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  return b64(new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, 256)));
}

export async function hashPin(pin: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(12));
  return `p1:${ITER}:${b64(salt)}:${await derive(pin, salt, ITER)}`;
}

export async function pinMatches(pin: string, stored?: string): Promise<boolean> {
  if (!stored) return false;
  const [v, iter, salt, sum] = stored.split(':');
  if (v !== 'p1' || !sum) return pin === stored;
  return (await derive(pin, Uint8Array.from(atob(salt), (c) => c.charCodeAt(0)), Number(iter) || ITER)) === sum;
}

/** Codes en clair d'une ancienne version (ou reçus d'un appareil pas à jour) */
export async function protectPins(): Promise<void> {
  for (const p of listProfiles().filter((x) => PLAIN.test(x.pin ?? ''))) {
    const pin = await hashPin(p.pin!);
    // La liste est relue : elle a pu changer pendant le calcul
    saveProfiles(listProfiles().map((x) => (x.id === p.id && x.pin === p.pin ? { ...x, pin } : x)));
  }
  const plain = settingsStore.get().parentalPin;
  if (PLAIN.test(plain)) {
    const pin = await hashPin(plain);
    if (settingsStore.get().parentalPin === plain) setSetting('parentalPin', pin);
  }
}

/* ------------------------------------------------------------ Essais ratés */

const FREE = 5;
const WAITS = [30, 60, 120, 300, 900];
/** Commun à tous les profils et écrit aussitôt : relancer l'app ou changer de profil ne remet pas à zéro */
const KEY = 'umh_pin_tries';
type Tries = Record<string, { n: number; until: number }>;
function tries(): Tries {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? '{}') as Tries | null) ?? {};
  } catch {
    return {};
  }
}

/** Secondes à attendre avant le prochain essai (0 = essai permis) */
export function pinWait(guard: string, now = Date.now()): number {
  const t = tries()[guard];
  if (!t) return 0;
  // Heure de l'appareil reculée : jamais plus que l'attente la plus longue
  return Math.max(0, Math.min(WAITS[WAITS.length - 1], Math.ceil((t.until - now) / 1000)));
}

export function pinFailed(guard: string, now = Date.now()): void {
  const all = tries();
  const n = (all[guard]?.n ?? 0) + 1;
  const wait = n < FREE ? 0 : WAITS[Math.min(n - FREE, WAITS.length - 1)];
  localStorage.setItem(KEY, JSON.stringify({ ...all, [guard]: { n, until: now + wait * 1000 } }));
}

export function pinPassed(guard: string): void {
  const { [guard]: _, ...rest } = tries();
  localStorage.setItem(KEY, JSON.stringify(rest));
}
