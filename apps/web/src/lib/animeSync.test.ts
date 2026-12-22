// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

const calls: { url: string; method?: string; body: string }[] = [];
let list: { progress?: number; status?: string } | null = null;
vi.mock('../direct/http', () => ({
  httpText: async (url: string, o: { method?: string; body?: unknown; rawBody?: string }) => {
    calls.push({ url, method: o.method, body: o.rawBody ?? JSON.stringify(o.body ?? '') });
    const media = { id: 1, idMal: 9, episodes: 12, format: 'TV', startDate: { year: 2020 }, relations: { edges: [] }, mediaListEntry: list };
    const j = url.includes('anilist') ? { data: { Page: { media: [media] }, Media: media } } : { my_list_status: { num_episodes_watched: 3, status: 'watching' } };
    return { ok: true, status: 200, text: JSON.stringify(j), headers: {} };
  },
}));
vi.mock('../direct/engine', () => ({ getItem: async () => ({ id: 'a:s', provider: 'a', type: 'show', title: 'X', year: 2020, genres: ['Anime'] }) }));

describe('anime progress', () => {
  it('goes forward only, on both services', async () => {
    const { settingsStore } = await import('./store');
    const { animeMarkWatched } = await import('./anime');
    settingsStore.set((s) => ({ ...s, anilistToken: 't', malToken: 'm' }));
    const ep = (n: number) => ({ id: `a:${n}`, provider: 'a', type: 'episode' as const, title: 'e', seriesId: 'a:s', seasonNumber: 1, episodeNumber: n });
    list = { progress: 4, status: 'CURRENT' };
    await animeMarkWatched(ep(3));
    expect(calls.some((c) => c.body.includes('mutation') || c.method === 'PATCH')).toBe(false);
    await animeMarkWatched(ep(12));
    expect(calls.find((c) => c.body.includes('mutation'))!.body).toContain('"p":12,"s":"COMPLETED"');
    expect(calls.find((c) => c.method === 'PATCH')).toMatchObject({ url: 'https://api.myanimelist.net/v2/anime/9/my_list_status', body: 'num_watched_episodes=12&status=completed' });
  });
});
