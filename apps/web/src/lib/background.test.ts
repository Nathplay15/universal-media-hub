// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';

const conf: Record<string, unknown>[] = [];
let state: Record<string, unknown> = {};
vi.mock('@capacitor/core', async (o) => ({ ...(await o<object>()), Capacitor: { isNativePlatform: () => true, isPluginAvailable: () => true, getPlatform: () => 'android' } }));
vi.mock('../plugins', () => ({ Background: { configure: async (c: Record<string, unknown>) => (conf.push(JSON.parse(JSON.stringify(c))), { scheduled: true }), state: async () => state } }));
vi.mock('../direct/engine', () => ({ getChildren: async () => [], episodeProbe: async (r: string) => (r.startsWith('j') ? { url: 'http://s/x', idPrefix: 'j:', fields: {} } : null) }));

import { pullBackground, pushBackground } from './background';
import { newEpisodesStore } from './newEpisodes';
import { backupStore, decryptBackup, saveBackupConfig } from './backup';
import { favoritesStore } from './store';

const show = (id: string) => ({ item: { id, provider: id[0], type: 'show', title: id }, addedAt: '' }) as never;
beforeEach(() => { conf.length = 0; state = {}; });

it('dépose les séries déjà connues et lisibles app fermée, et la sauvegarde chiffrée une seule fois', async () => {
  favoritesStore.set({ 'j:1': show('j:1'), 'j:2': show('j:2'), 'x:3': show('x:3') });
  newEpisodesStore.set({ lastCheck: 1, known: { 'j:1': { key: 10003, id: 'j:e3' }, 'x:3': { key: 10001, id: 'x:e' } } });
  await saveBackupConfig({ url: 'http://nas/d/', user: 'é', plainPass: 'p', plainSecret: 'secret', auto: true, lastAt: '2026-01-01T00:00:00.000Z' });
  await pushBackground();
  const c = conf[0] as { episodes: { series: { ref: string; key: number }[] }; backup: { url: string; body: string; dueAt: number; headers: Record<string, string> } };
  expect(c.episodes.series.map((s) => [s.ref, s.key])).toEqual([['j:1', 10003]]);
  expect(c.backup.url).toBe('http://nas/d/mediahub-backup.umhb');
  expect(c.backup.headers.Authorization).toMatch(/^Basic /);
  expect(new Date(c.backup.dueAt).toISOString()).toBe('2026-01-08T00:00:00.000Z');
  expect((await decryptBackup(JSON.parse(c.backup.body), 'secret')).app).toBe('universal-media-hub');
  await pushBackground();
  expect('backup' in conf[1]).toBe(false);
});

it("reprend ce qui a été fait app fermée, sans revenir en arrière ni mélanger les profils", async () => {
  state = { episodes: { profile: 'main', known: { 'j:1': { key: 10004, id: 'j:e4' }, 'x:3': { key: 5, id: 'vieux' } } }, backup: { profile: 'main', doneAt: Date.parse('2026-01-09T00:00:00Z') } };
  await pullBackground();
  expect(newEpisodesStore.get().known).toEqual({ 'j:1': { key: 10004, id: 'j:e4' }, 'x:3': { key: 10001, id: 'x:e' } });
  expect(backupStore.get().lastAt).toBe('2026-01-09T00:00:00.000Z');
  state = { episodes: { profile: 'autre', known: { 'j:1': { key: 99999, id: 'z' } } } };
  await pullBackground();
  expect(newEpisodesStore.get().known['j:1'].key).toBe(10004);
});
