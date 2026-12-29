import { pinMatches } from './pin';
import { createStore, settingsStore } from './store';
import { isKids, keyFor, listProfiles } from './profiles';

/**
 * Temps d'écran du profil enfant : minutes de lecture par jour et heure du coucher (jusqu'à 7 h).
 * Seul le temps de lecture (vidéo ou audio) compte, pas le temps passé à choisir.
 * Un parent peut accorder 30 minutes de plus avec son code.
 */
interface Usage {
  day: string;
  secs: number;
  /** Fin du temps accordé par un parent (ms) */
  bonusUntil: number;
  /** Secondes par jour, sur les 14 derniers jours (résumé de la semaine pour le parent) */
  days?: Record<string, number>;
}

export const usageStore = createStore<Usage>('umh_screen', { day: '', secs: 0, bonusUntil: 0 });

const WAKE = 7 * 60;
const TICK = 15;

export const today = (d = new Date()): string => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

/** Minutes depuis minuit */
const minutesOf = (d: Date) => d.getHours() * 60 + d.getMinutes();

/** Ajoute du temps au jour d, en ne gardant que les 14 derniers jours */
export function addDay(days: Record<string, number> | undefined, d: string, secs: number, now = new Date()): Record<string, number> {
  const keep = new Set(Array.from({ length: 14 }, (_, i) => today(new Date(now.getFullYear(), now.getMonth(), now.getDate() - i))));
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(days ?? {})) if (keep.has(k)) out[k] = v;
  out[d] = (out[d] ?? 0) + secs;
  return out;
}

/** Résumé des 7 derniers jours d'un profil enfant (lu depuis le profil du parent) */
export function weekOf(profileId: string, now = new Date()): { day: Date; minutes: number }[] {
  let u: Usage | null = null;
  try {
    u = JSON.parse(localStorage.getItem(keyFor('umh_screen', profileId)) ?? 'null') as Usage | null;
  } catch {
    u = null;
  }
  return Array.from({ length: 7 }, (_, i) => {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6 + i);
    const k = today(day);
    const secs = u?.days?.[k] ?? (u?.day === k ? u.secs : 0);
    return { day, minutes: Math.round(secs / 60) };
  });
}

export function parseHm(s: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** Heure du coucher passée (de l'heure choisie jusqu'à 7 h du matin) */
export function pastBedtime(bedtime: string, now = new Date()): boolean {
  const b = parseHm(bedtime);
  if (b === null) return false;
  const m = minutesOf(now);
  return b > WAKE ? m >= b || m < WAKE : m >= b && m < WAKE;
}

export type LockReason = 'limit' | 'bedtime';

/** Vidéo en lecture (le lecteur natif n'a pas d'élément <video> dans la page) */
let videoPlaying = false;
export const setVideoPlaying = (on: boolean): void => {
  videoPlaying = on;
};
export const isVideoPlaying = (): boolean => videoPlaying;

export function lockReason(now = new Date(), u: Usage = usageStore.get(), s = settingsStore.get()): LockReason | null {
  if (u.bonusUntil > now.getTime()) return null;
  if (pastBedtime(s.kidsBedtime, now)) return 'bedtime';
  const used = u.day === today(now) ? u.secs : 0;
  if (s.kidsDailyMinutes > 0 && used >= s.kidsDailyMinutes * 60) return 'limit';
  return null;
}

export function usedMinutes(): number {
  const u = usageStore.get();
  return u.day === today() ? Math.floor(u.secs / 60) : 0;
}

/** Un parent a mis un code : l'enfant peut lui demander de le saisir */
export const hasParentPin = (): boolean => listProfiles().some((p) => !p.kids && p.pin);

/** Code d'un des profils parents */
export async function isParentPin(pin: string): Promise<boolean> {
  for (const p of listProfiles()) if (!p.kids && (await pinMatches(pin, p.pin))) return true;
  return false;
}

export function grantBonus(minutes = 30): void {
  usageStore.set((u) => ({ ...u, bonusUntil: Date.now() + minutes * 60_000 }));
}

/** Compte le temps de lecture du profil enfant ; `onLock` est appelé quand la limite ou l'heure est atteinte */
export function startScreenTime(playing: () => boolean, onLock: (r: LockReason | null) => void): () => void {
  if (!isKids) return () => {};
  const tick = () => {
    const d = today();
    if (playing()) usageStore.set((u) => ({ ...(u.day === d ? { ...u, secs: u.secs + TICK } : { day: d, secs: TICK, bonusUntil: u.bonusUntil }), days: addDay(u.days, d, TICK) }));
    onLock(lockReason());
  };
  onLock(lockReason());
  const id = window.setInterval(tick, TICK * 1000);
  return () => window.clearInterval(id);
}
