import { describe, expect, it } from 'vitest';
import type { MediaItem } from '@umh/types';
import type { HistoryEntry } from './store';
import { lastEpisode, previousInSeason, shouldRecap } from './recap';

const ep = (n: number, extra: Partial<MediaItem> = {}): MediaItem => ({ id: `jf:e${n}`, type: 'episode', title: `Ép ${n}`, episodeNumber: n, seasonNumber: 1, seriesId: 'jf:s', seriesTitle: 'Série', overview: `Résumé ${n}`, ...extra } as MediaItem);
const h = (it: MediaItem, daysAgo: number, watched = true): HistoryEntry => ({ ref: it.id, item: it, position: 0, duration: 1500, updatedAt: new Date(Date.now() - daysAgo * 86400_000).toISOString(), watched, plays: 1, watchedSeconds: 1500 } as HistoryEntry);

describe('Précédemment', () => {
  const eps = [ep(1), ep(2), ep(3)];
  it('épisode précédent', () => {
    expect(previousInSeason(eps[2], eps)?.id).toBe('jf:e2');
    expect(previousInSeason(eps[0], eps)).toBeNull();
    expect(lastEpisode(eps)?.id).toBe('jf:e3');
  });
  it('après une pause', () => {
    expect(shouldRecap(eps[2], eps[1], { [eps[1].id]: h(eps[1], 5) })).toBe(true);
    // Marathon : vu hier
    expect(shouldRecap(eps[2], eps[1], { [eps[1].id]: h(eps[1], 0.5) })).toBe(false);
    // Pas vu
    expect(shouldRecap(eps[2], eps[1], { [eps[1].id]: h(eps[1], 5, false) })).toBe(false);
    // Vu sur le serveur, rien en local
    expect(shouldRecap(eps[2], ep(2, { watched: true }), {})).toBe(true);
    // Sans résumé
    expect(shouldRecap(eps[2], ep(2, { overview: undefined, watched: true }), {})).toBe(false);
    // Épisode déjà commencé
    expect(shouldRecap(eps[2], eps[1], { [eps[1].id]: h(eps[1], 5), [eps[2].id]: { ...h(eps[2], 4, false), position: 300 } })).toBe(false);
  });
});
