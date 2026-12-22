import type { MediaItem } from '@umh/types';
import type { HistoryEntry } from './store';

/** Pause minimale avant de proposer un « Précédemment » (on ne le montre pas en plein marathon) */
export const RECAP_GAP_MS = 2 * 86400_000;

/** Épisode précédent dans une liste d'épisodes d'une même saison (null si c'est le premier) */
export function previousInSeason(item: MediaItem, episodes: MediaItem[]): MediaItem | null {
  if (item.episodeNumber === undefined) return null;
  const before = episodes.filter((e) => e.episodeNumber !== undefined && e.episodeNumber < item.episodeNumber!);
  if (!before.length) return null;
  return before.reduce((a, b) => (b.episodeNumber! > a.episodeNumber! ? b : a));
}

/** Dernier épisode d'une saison */
export function lastEpisode(episodes: MediaItem[]): MediaItem | null {
  const num = episodes.filter((e) => e.episodeNumber !== undefined);
  if (!num.length) return null;
  return num.reduce((a, b) => (b.episodeNumber! > a.episodeNumber! ? b : a));
}

/**
 * Faut-il montrer le résumé de `prev` avant `item` ? Oui si l'épisode précédent a été vu et que
 * la dernière fois remonte à plus de 2 jours (ou si on ne sait pas quand, mais qu'il est marqué vu
 * et que la série n'a pas été regardée récemment).
 */
export function shouldRecap(item: MediaItem, prev: MediaItem | null, history: Record<string, HistoryEntry>, now = Date.now()): boolean {
  if (!prev?.overview || item.type !== 'episode') return false;
  // Déjà commencé : on reprend, pas besoin de résumé
  const cur = history[item.id];
  if (cur && cur.position > 60 && !cur.watched) return false;
  const h = history[prev.id];
  const lastSeries = Object.values(history)
    .filter((e) => e.item.type === 'episode' && (e.item.seriesId ?? e.item.seriesTitle) === (item.seriesId ?? item.seriesTitle) && e.ref !== item.id)
    .reduce((m, e) => Math.max(m, Date.parse(e.updatedAt) || 0), 0);
  if (h) return !!(h.watched || prev.watched) && now - (Date.parse(h.updatedAt) || 0) > RECAP_GAP_MS && now - lastSeries > RECAP_GAP_MS;
  return !!prev.watched && (lastSeries === 0 || now - lastSeries > RECAP_GAP_MS);
}
