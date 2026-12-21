import { createStore, settingsStore } from './store';
import { isKids, listProfiles } from './profiles';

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
}

export const usageStore = createStore<Usage>('umh_screen', { day: '', secs: 0, bonusUntil: 0 });

const WAKE = 7 * 60;
const TICK = 15;

export const today = (d = new Date()): string => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

/** Minutes depuis minuit */
const minutesOf = (d: Date) => d.getHours() * 60 + d.getMinutes();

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

/** Code d'un profil parent (non enfant) : le profil principal d'abord */
export function parentPins(): string[] {
  return listProfiles().filter((p) => !p.kids && p.pin).map((p) => p.pin!);
}

export function grantBonus(minutes = 30): void {
  usageStore.set((u) => ({ ...u, bonusUntil: Date.now() + minutes * 60_000 }));
}

/** Compte le temps de lecture du profil enfant ; `onLock` est appelé quand la limite ou l'heure est atteinte */
export function startScreenTime(playing: () => boolean, onLock: (r: LockReason | null) => void): () => void {
  if (!isKids) return () => {};
  const tick = () => {
    const d = today();
    if (playing()) usageStore.set((u) => (u.day === d ? { ...u, secs: u.secs + TICK } : { day: d, secs: TICK, bonusUntil: u.bonusUntil }));
    onLock(lockReason());
  };
  onLock(lockReason());
  const id = window.setInterval(tick, TICK * 1000);
  return () => window.clearInterval(id);
}
