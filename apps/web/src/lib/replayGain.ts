import type { MediaItem } from '@umh/types';
import { settingsStore } from './store';

/**
 * Normalisation du volume : le serveur donne un gain en dB pour chaque titre (Jellyfin : NormalizationGain,
 * calculé pour viser −18 LUFS). Un élément audio ne peut que baisser le son (volume ≤ 1) : les titres trop forts
 * sont baissés, les titres plus faibles restent au maximum.
 */
export function gainFactor(db: number | undefined): number {
  if (typeof db !== 'number' || !Number.isFinite(db)) return 1;
  // On garde une marge : on ne baisse jamais de plus de 15 dB (valeur aberrante = fichier mal analysé)
  const d = Math.max(-15, Math.min(0, db));
  return Math.round(Math.pow(10, d / 20) * 1000) / 1000;
}

export function trackGain(item: MediaItem | undefined): number {
  if (!item || !settingsStore.get().normalizeVolume || item.extra?.radio) return 1;
  return gainFactor(item.extra?.normGain as number | undefined);
}
