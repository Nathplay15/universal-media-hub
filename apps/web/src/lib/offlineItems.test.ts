// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MediaItem } from '@umh/types';
import { downloadsStore, type DownloadEntry } from './downloads';
import { offlineChildren, offlineItem } from './offlineItems';
import { getChildren, getItem, nextUp } from '../direct/engine';

const ep = (n: number, season = 1): MediaItem => ({ id: `s:e${season}${n}`, provider: 's', type: 'episode', title: `Ep ${n}`, seriesTitle: 'Show', seriesId: 's:show', seasonId: `s:s${season}`, seasonNumber: season, episodeNumber: n });
const entry = (item: MediaItem, state: DownloadEntry['state'] = 'done') => [item.id, { ref: item.id, item, dmId: 1, path: '/x', state, bytes: 1, total: 1, addedAt: '' }] as const;

describe('downloads without any network', () => {
  // La source « s » n'existe pas : même effet qu'un serveur injoignable après un redémarrage
  beforeEach(() => downloadsStore.set(() => Object.fromEntries([entry(ep(3)), entry(ep(2)), entry(ep(1, 2)), entry(ep(4), 'running')])));

  it('finds a downloaded title, its season and its show', async () => {
    expect((await getItem('s:e12'))?.title).toBe('Ep 2');
    expect((await getItem('s:s1'))?.type).toBe('season');
    expect(offlineItem('s:show')).toMatchObject({ type: 'show', title: 'Show' });
    expect(await getItem('s:unknown').catch(() => null)).toBeNull();
  });

  it('lists only what is ready, in order', async () => {
    expect((await getChildren('s:s1')).map((x) => x.id)).toEqual(['s:e12', 's:e13']);
    expect(offlineChildren('s:show').map((x) => x.seasonNumber)).toEqual([1, 2]);
    await expect(getChildren('s:s9')).rejects.toThrow();
  });

  it('goes on to the next downloaded episode', async () => {
    expect((await nextUp(ep(2)))?.id).toBe('s:e13');
    expect(await nextUp(ep(3))).toBeNull();
  });

  it('does not wait for a server known to be out of reach', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    expect((await getItem('s:e13'))?.title).toBe('Ep 3');
    vi.restoreAllMocks();
  });
});
