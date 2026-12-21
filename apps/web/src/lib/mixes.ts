import type { MediaItem } from '@umh/types';
import { favoritesStore, historyStore } from './store';

/** Playlists intelligentes locales, calculées à partir de l'historique d'écoute et des favoris. */
export type MixKind = 'top' | 'recent' | 'forgotten';

export const MIX_KINDS: MixKind[] = ['top', 'recent', 'forgotten'];

const MONTH = 30 * 86400_000;

export function mixTracks(kind: MixKind, limit = 50): MediaItem[] {
  const hist = Object.values(historyStore.get()).filter((e) => e.item.type === 'track');
  if (kind === 'top') {
    return hist
      .filter((e) => e.plays > 0)
      .sort((a, b) => b.plays - a.plays || b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, limit)
      .map((e) => e.item);
  }
  if (kind === 'recent') {
    return hist.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, limit).map((e) => e.item);
  }
  // Favoris oubliés : titres en favoris pas écoutés depuis un mois (ou jamais)
  const last = new Map(hist.map((e) => [e.item.id, Date.parse(e.updatedAt)]));
  const now = Date.now();
  return Object.values(favoritesStore.get())
    .filter((f) => f.item.type === 'track' && now - (last.get(f.item.id) ?? 0) > MONTH)
    .sort((a, b) => (last.get(a.item.id) ?? 0) - (last.get(b.item.id) ?? 0))
    .slice(0, limit)
    .map((f) => f.item);
}
