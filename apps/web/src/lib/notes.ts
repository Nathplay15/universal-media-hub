import type { MediaItem } from '@umh/types';
import { createStore, type HistoryEntry } from './store';
import { itemKeys } from './watchSync';
import { ratingOf, type Ratings } from './ratings';

/** Notes personnelles sur un titre (films, séries, épisodes) ; un texte vide = note effacée, gardée pour la synchronisation */
export interface Note {
  text: string;
  at: number;
  item: MediaItem;
}
export type Notes = Record<string, Note>;
export const notesStore = createStore<Notes>('umh_notes', {}, false);

/** Une note suit le titre d'un serveur à l'autre quand il a un identifiant (TMDB, IMDb…) */
export const noteKey = (it: MediaItem): string => (it.type === 'movie' || it.type === 'show' ? (itemKeys(it)[0] ? `${it.type}/${itemKeys(it)[0]}` : it.id) : it.id);

/** Le même titre peut arriver avec plus ou moins d'identifiants selon le serveur : tous sont essayés */
const find = (n: Notes, it: MediaItem): string | undefined => [noteKey(it), ...(it.type === 'movie' || it.type === 'show' ? itemKeys(it).map((k) => `${it.type}/${k}`) : []), it.id].find((k) => n[k]);

export const noteOf = (n: Notes, it: MediaItem): string => n[find(n, it) ?? '']?.text ?? '';

export function saveNote(it: MediaItem, text: string): void {
  const slim: MediaItem = { id: it.id, provider: it.provider, type: it.type, title: it.title, year: it.year, poster: it.poster, thumb: it.thumb, seriesTitle: it.seriesTitle, seriesId: it.seriesId, seasonNumber: it.seasonNumber, episodeNumber: it.episodeNumber, extra: { tmdbId: it.extra?.tmdbId, imdbId: it.extra?.imdbId, tvdbId: it.extra?.tvdbId } };
  notesStore.set((n) => ({ ...n, [find(n, it) ?? noteKey(it)]: { text: text.trim().slice(0, 4000), at: Date.now(), item: slim } }));
}

export interface DiaryDay {
  day: string;
  entries: { item: MediaItem; at: number; count: number; rating: number; note: string }[];
}

const dayOf = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * Journal : ce qui a été vu jour par jour, avec la note et l'avis. Les épisodes d'une même série le même jour
 * tiennent sur une ligne ; un avis écrit sur un titre jamais lu ici apparaît le jour où il a été écrit.
 */
export function diary(history: Record<string, HistoryEntry>, notes: Notes, ratings: Ratings): DiaryDay[] {
  const days = new Map<string, DiaryDay['entries']>();
  const noted = new Set<string>();
  const add = (at: number, item: MediaItem, group: string) => {
    const day = dayOf(at);
    const l = days.get(day) ?? days.set(day, []).get(day)!;
    const same = l.find((e) => (e.item.type === 'episode' ? `e:${e.item.seriesId ?? e.item.seriesTitle}` : noteKey(e.item)) === group);
    const note = noteOf(notes, item);
    noted.add(find(notes, item) ?? noteKey(item));
    if (same) {
      same.count++;
      if (note) same.note = same.note ? `${same.note}\n${note}` : note;
      return;
    }
    l.push({ item, at, count: 1, rating: ratingOf(ratings, item), note });
  };
  for (const e of Object.values(history)) {
    if (!e.watched || !['movie', 'episode', 'video'].includes(e.item.type)) continue;
    const at = Date.parse(e.updatedAt);
    if (at) add(at, e.item, e.item.type === 'episode' ? `e:${e.item.seriesId ?? e.item.seriesTitle}` : noteKey(e.item));
  }
  for (const [k, n] of Object.entries(notes)) if (n.text && !noted.has(k)) add(n.at, n.item, k);
  return [...days].map(([day, entries]) => ({ day, entries: entries.sort((a, b) => b.at - a.at) })).sort((a, b) => b.day.localeCompare(a.day));
}
