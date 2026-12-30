// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MediaItem } from '@umh/types';

const data: { hits: Record<string, MediaItem[] | Error>; kids: Record<string, MediaItem[]> } = { hits: {}, kids: {} };
vi.mock('../direct/engine', async (real) => ({
  ...(await real<typeof import('../direct/engine')>()),
  getSources: async () => ['a', 'b', 'c'].map((id) => ({ id, name: id.toUpperCase(), type: 'jellyfin', enabled: true })),
  searchSource: async (id: string) => {
    const h = data.hits[id] ?? [];
    if (h instanceof Error) throw h;
    return h;
  },
  cachedItem: (r: string) => (r === 'a:show' ? { id: r, provider: 'a', type: 'show', title: 'Dark', year: 2017, extra: { tmdbId: 70523 } } : undefined),
  getChildren: async (r: string) => data.kids[r] ?? [],
}));
const { elsewhere, markFailed, sameShow } = await import('./rescue');

const movie = (id: string, x: Partial<MediaItem> = {}): MediaItem => ({ id, provider: id.split(':')[0], type: 'movie', title: 'Alien', year: 1979, ...x });

describe('same title on another server', () => {
  beforeEach(() => {
    data.hits = {};
    data.kids = {};
  });
  it('takes the same movie, never a namesake, and survives a dead server', async () => {
    data.hits = { b: new Error('down'), c: [movie('c:1', { year: 2003 }), movie('c:2')] };
    expect(await elsewhere(movie('a:1'))).toMatchObject({ item: { id: 'c:2' }, source: 'C' });
    data.hits = { c: [movie('c:1', { year: 2003 })] };
    expect(await elsewhere(movie('a:1'))).toBeNull();
  });
  it('does not bounce between two copies that both failed', async () => {
    data.hits = { b: [movie('b:1')] };
    markFailed('b:1');
    expect(await elsewhere(movie('a:1'))).toBeNull();
  });
  it('finds the same episode', async () => {
    data.hits = { b: [{ id: 'b:s', provider: 'b', type: 'show', title: 'Dark', extra: { tmdbId: 70523 } }] };
    data.kids = {
      'b:s': [1, 2].map((n) => ({ id: `b:s${n}`, provider: 'b', type: 'season' as const, title: `S${n}`, seasonNumber: n })),
      'b:s2': [3, 4].map((n) => ({ id: `b:s2e${n}`, provider: 'b', type: 'episode' as const, title: `E${n}`, seasonNumber: 2, episodeNumber: n })),
    };
    const ep: MediaItem = { id: 'a:e', provider: 'a', type: 'episode', title: 'x', seriesId: 'a:show', seriesTitle: 'Dark', seasonNumber: 2, episodeNumber: 4 };
    expect((await elsewhere(ep))?.item.id).toBe('b:s2e4');
    expect(await elsewhere({ ...ep, episodeNumber: 9 })).toBeNull();
  });
  it('tells shows apart', () => {
    const s = (x: Partial<MediaItem>): MediaItem => ({ id: 'z:1', provider: 'z', type: 'show', title: 'Ghosts', ...x });
    expect(sameShow(s({}), s({ year: 2019 }))).toBe(true);
    expect(sameShow(s({ year: 2021 }), s({ year: 2019 }))).toBe(false);
    expect(sameShow(s({ extra: { tmdbId: 1 } }), s({ extra: { tmdbId: 2 } }))).toBe(false);
  });
});
