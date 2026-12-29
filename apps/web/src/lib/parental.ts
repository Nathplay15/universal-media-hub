import type { MediaItem } from '@umh/types';
import { settingsStore } from './store';
import { isKids } from './profiles';
import { pinMatches } from './pin';

/** Contrôle parental : âge minimal déduit de la classification (France, États-Unis, Royaume-Uni, PEGI…). */
const NAMED: Record<string, number> = {
  G: 0, U: 0, TP: 0, 'ALL': 0, 'TV-Y': 0, 'TV-G': 0, APPROVED: 0, E: 0,
  'TV-Y7': 7, 'TV-Y7-FV': 7, PG: 8, 'TV-PG': 10, '12A': 12, 'PG-13': 13, 'TV-14': 14,
  R: 17, 'TV-MA': 17, 'NC-17': 18, X: 18, XXX: 18, R18: 18, AO: 18,
};

/** Âge minimal d'une classification, ou null si inconnue (« NR », « Unrated »…). */
export function ratingAge(rating?: string): number | null {
  if (!rating) return null;
  const full = rating.trim().toUpperCase();
  if (full in NAMED) return NAMED[full];
  // Préfixe de pays (« FR-12 », « US-TV-14 », « DE/16 »)
  const r = full.replace(/^[A-Z]{2}[-/:\s]+(?=[A-Z0-9-])/, '');
  if (r in NAMED) return NAMED[r];
  const n = r.match(/(\d{1,2})\s*\+?$/);
  return n ? Math.min(18, parseInt(n[1], 10)) : null;
}

/** Faux si le titre dépasse l'âge maximal réglé (le filtre est désactivé à 0). */
export function allowedByParental(it: MediaItem): boolean {
  const s = settingsStore.get();
  if (isKids && s.kidsTitles.some((k) => k.id === it.id || k.id === it.seriesId)) return true;
  if (!s.parentalMaxAge) return true;
  // Les dossiers, chaînes, musiques et podcasts n'ont généralement pas de classification
  if (['folder', 'track', 'album', 'artist', 'channel', 'podcast', 'playlist', 'book'].includes(it.type)) return true;
  const age = ratingAge(it.officialRating);
  if (age === null) return !s.parentalHideUnrated;
  return age <= s.parentalMaxAge;
}

let unlocked = false;
export const isLocked = () => !!settingsStore.get().parentalPin && !unlocked;
export async function unlock(pin: string): Promise<boolean> {
  if (await pinMatches(pin, settingsStore.get().parentalPin)) unlocked = true;
  return unlocked;
}
export const relock = () => (unlocked = false);
