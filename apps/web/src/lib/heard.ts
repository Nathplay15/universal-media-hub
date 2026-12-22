import type { MediaItem } from '@umh/types';
import { createStore } from './store';

/** Titres annoncés par les radios écoutées, du plus récent au plus ancien */
export interface Heard { title: string; station: string; ref: string; poster?: string; at: number }
export const heardStore = createStore<Heard[]>('umh_heard', [], false);

const tidy = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** Beaucoup de radios annoncent leur nom, leur slogan ou une adresse entre deux titres */
export function isSong(title: string, station: string): boolean {
  const t = tidy(title);
  if (t.length < 4 || /https?:|www\.|\.(com|fr|net|org)\b/i.test(title)) return false;
  if (/^(unknown|advert|commercial|publicit|pub$|jingle|news|live$|onair|nowplaying)/.test(t)) return false;
  return t !== tidy(station) && !tidy(station).includes(t);
}

/** Ajoute un titre entendu ; faux s'il n'en est pas un, ou s'il vient d'être noté */
export function noteSong(it: MediaItem, title: string, now = Date.now()): boolean {
  if (!isSong(title, it.title)) return false;
  const last = heardStore.get().find((h) => h.ref === it.id);
  if (last && tidy(last.title) === tidy(title) && now - last.at < 20 * 60_000) return false;
  heardStore.set((l) => [{ title, station: it.title, ref: it.id, poster: it.poster, at: now }, ...l].slice(0, 500));
  return true;
}
