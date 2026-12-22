/**
 * Mode voyage : sur les données mobiles, les vidéos des serveurs sont lues en qualité réduite
 * (Jellyfin, Emby, Plex savent convertir), et les données utilisées sont estimées mois par mois.
 */
import { Capacitor } from '@capacitor/core';
import { Wake } from '../plugins';
import { createStore, settingsStore } from './store';
import { isVideoPlaying } from './screenTime';

/** Réseau mobile (facturé au volume) */
export async function onMobileData(): Promise<boolean> {
  if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Wake')) {
    try {
      const n = await Wake.network();
      return n.online && n.cellular && n.metered;
    } catch {
      /* ancien code natif : repli sur l'API du navigateur */
    }
  }
  const c = (navigator as Navigator & { connection?: { type?: string } }).connection;
  return c?.type === 'cellular';
}

/** Mo utilisés sur les données mobiles, par mois (« 2026-12 ») */
export const mobileDataStore = createStore<Record<string, number>>('umh_mobile_data', {}, false);
export const monthKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

/** Estimation : débit (bits/s) × secondes → Mo */
export const megabytes = (bitrate: number, seconds: number) => (bitrate * seconds) / 8 / 1e6;

let timer: ReturnType<typeof setInterval> | null = null;
/** Compte les Mo pendant la lecture d'une vidéo sur les données mobiles ; renvoie la fonction d'arrêt */
export function meterMobileVideo(bitrate: number): () => void {
  if (timer) clearInterval(timer);
  const STEP = 15;
  timer = setInterval(() => {
    if (!isVideoPlaying()) return;
    const k = monthKey();
    mobileDataStore.set((m) => ({ ...Object.fromEntries(Object.entries(m).filter(([key]) => key >= monthKey(new Date(Date.now() - 365 * 86400_000)))), [k]: (m[k] ?? 0) + megabytes(bitrate, STEP) }));
  }, STEP * 1000);
  return () => {
    if (timer) clearInterval(timer);
    timer = null;
  };
}

/** Plafond de débit à appliquer (0 = pas de limite) */
export const mobileCap = () => {
  const { mobileMaxBitrate: m, maxBitrate: g } = settingsStore.get();
  // Le débit maximal général reste la limite s'il est plus bas
  return m && g ? Math.min(m, g) : m;
};
