// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';

it('drops only the damaged entries kept on the device', async () => {
  const item = { id: 's:1', provider: 's', type: 'movie', title: 'Bon' };
  const good = { item, position: 10, duration: 100, updatedAt: '2026-01-01T00:00:00Z' };
  localStorage.setItem('umh_history', JSON.stringify({ 's:1': good, a: null, b: { item: null, position: 1 }, c: { ...good, duration: null }, d: 'x' }));
  localStorage.setItem('umh_favorites', JSON.stringify([1, 2]));
  localStorage.setItem('umh_recent_searches', JSON.stringify({ not: 'a list' }));
  localStorage.setItem('umh_downloads', JSON.stringify({ 's:1': { ref: 's:1', item, state: 'done' }, z: { ref: 'z' } }));
  localStorage.setItem('umh_settings', '"oops"');
  vi.resetModules();
  const st = await import('./store');
  const { downloadsStore } = await import('./downloads');
  expect(st.historyStore.get()).toEqual({ 's:1': good });
  expect(st.favoritesStore.get()).toEqual({});
  expect(st.recentSearchStore.get()).toEqual([]);
  expect(Object.keys(downloadsStore.get())).toEqual(['s:1']); // sans date : réparé, pas perdu
  expect(st.settingsStore.get().theme).toBe(st.DEFAULT_SETTINGS.theme);
});
