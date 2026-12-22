import type { MediaItem } from '@umh/types';
import { createStore } from './store';
import { itemKeys } from './watchSync';

/**
 * « Ma note » (1 à 10) sur les films et séries. Rangée sous chaque identifiant du titre (TMDB, IMDb…) :
 * la même note s'affiche sur tous les serveurs qui ont ce titre. n = 0 : note retirée.
 */
export type Ratings = Record<string, { n: number; at: number }>;
export const ratingsStore = createStore<Ratings>('umh_ratings', {}, false);

type Kind = 'movie' | 'show';
export interface RatingIn {
  type: Kind;
  keys: string[];
  n: number;
  at: number;
}

const storeKeys = (type: Kind, keys: string[]) => keys.map((k) => `${type}/${k}`);

/** La note la plus récente parmi les identifiants du titre */
export function ratingOf(r: Ratings, it: MediaItem): number {
  if (it.type !== 'movie' && it.type !== 'show') return 0;
  let best: { n: number; at: number } | undefined;
  for (const k of storeKeys(it.type, itemKeys(it))) if (r[k] && (!best || r[k].at > best.at)) best = r[k];
  return best?.n ?? 0;
}

/** Fusionne des notes reçues : la plus récente gagne */
export function mergeRatings(cur: Ratings, list: RatingIn[]): Ratings {
  const next = { ...cur };
  for (const x of list) for (const k of storeKeys(x.type, x.keys)) if (!next[k] || x.at > next[k].at) next[k] = { n: x.n, at: x.at };
  return next;
}

export function applyRatings(list: RatingIn[]): void {
  if (list.length) ratingsStore.set((r) => mergeRatings(r, list));
}

export async function rate(it: MediaItem, n: number): Promise<void> {
  if (it.type !== 'movie' && it.type !== 'show') return;
  applyRatings([{ type: it.type, keys: itemKeys(it), n, at: Date.now() }]);
  await (await import('./trakt')).traktSendRating(it, n);
}
