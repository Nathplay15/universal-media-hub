// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';

it('shows a child only the downloads meant for them', async () => {
  localStorage.setItem('umh_profiles', JSON.stringify([{ id: 'main', name: 'P', color: '#fff' }, { id: 'kid', name: 'E', color: '#fff', kids: true }]));
  localStorage.setItem('umh_profile', 'kid');
  localStorage.setItem('umh_settings@kid', JSON.stringify({ parentalMaxAge: 10, kidsLibraries: ['s:films'], kidsTitles: [{ id: 's:pick', title: 'Choisi' }] }));
  const d = (id: string, officialRating?: string, by?: string, seriesId?: string) => [`s:${id}`, { ref: `s:${id}`, item: { id: `s:${id}`, provider: 's', type: 'movie', title: id, officialRating, seriesId }, state: 'done', by }];
  localStorage.setItem('umh_downloads', JSON.stringify(Object.fromEntries([d('adult', 'FR-18'), d('unknown'), d('ok', 'FR-6'), d('mine', undefined, 'kid'), d('pick'), d('ep', undefined, undefined, 's:pick'), d('other', undefined, 'kid2')])));
  vi.resetModules();
  const { myDownloads } = await import('./downloads');
  const { offlineItem } = await import('./offlineItems');
  expect(myDownloads().map((x) => x.item.title).sort()).toEqual(['ep', 'mine', 'ok', 'pick']);
  expect(offlineItem('s:adult')).toBeUndefined();
  expect(offlineItem('s:ok')?.title).toBe('ok');
});
