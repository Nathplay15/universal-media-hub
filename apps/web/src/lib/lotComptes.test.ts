// @vitest-environment jsdom
import { webcrypto } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { applyChanges, noteGone, type SyncPayload } from './deviceSync';
import { parseListing } from './cloudSync';
import { readLetterboxd } from './letterboxd';
import { favoritesStore, historyStore, watchedStore } from './store';
import { momentsStore } from './moments';
import { packSources } from '../direct/vault';
import { itemKeys, sameTitle, titleKeys, WatchIndex } from './watchSync';
import { pushBatches } from './trakt';

if (!globalThis.crypto?.subtle) Object.defineProperty(globalThis, 'crypto', { value: webcrypto });
const src = (id: string) => ({ id, type: 'jellyfin' as const, name: 'NAS', enabled: true, baseUrl: 'http://nas:8096', username: 'nath' });
const from = (data: Record<string, unknown>, srcKeys: Record<string, string> = { 'jf-p': 'jellyfin|http://nas:8096|nath' }): SyncPayload => ({ v: 1, at: 1, full: false, profiles: [{ id: 'main', name: 'Moi', color: '#fff' }], byProfile: { main: { srcKeys, data } } });
const fav = (id: string) => ({ item: { id, provider: id.split(':')[0], type: 'movie' as const, title: id }, addedAt: '2026-01-01' });

describe('appareils tenus à jour', () => {
  beforeEach(async () => {
    localStorage.clear();
    favoritesStore.set({});
    historyStore.set({});
    watchedStore.set({});
    momentsStore.set([]);
    localStorage.setItem('umh_direct_sources', await packSources([src('jf-t')]));
  });
  it('reprend les ajouts puis les retraits, sans faire revenir ce qui est retiré ici', async () => {
    const both = { umh_favorites: { 'jf-p:1': fav('jf-p:1'), 'jf-p:2': fav('jf-p:2') } };
    const a = await applyChanges(from(both), {});
    expect(Object.keys(favoritesStore.get())).toEqual(['jf-t:1', 'jf-t:2']);
    expect(a.changed).toBe(2);
    favoritesStore.set(({ 'jf-t:1': _, ...r }) => r);
    const b = await applyChanges(from(both), a.sums);
    expect([b.changed, Object.keys(favoritesStore.get())]).toEqual([0, ['jf-t:2']]);
    const c = await applyChanges(from({ umh_favorites: { 'jf-p:1': fav('jf-p:1') } }), b.sums);
    expect([c.changed, Object.keys(favoritesStore.get())]).toEqual([1, []]);
  });
  it('retiré là-bas avant notre premier passage : retiré ici aussi, sauf si remis depuis', async () => {
    const before = from({ umh_favorites: { 'jf-p:1': fav('jf-p:1'), 'jf-p:2': fav('jf-p:2') } });
    const now = from({ umh_favorites: {} });
    noteGone(before, now);
    favoritesStore.set({ 'jf-t:1': fav('jf-t:1'), 'jf-t:2': { ...fav('jf-t:2'), addedAt: '2026-05-05' } });
    await applyChanges(now, {});
    expect(Object.keys(favoritesStore.get())).toEqual(['jf-t:2']);
    const later = from({ umh_favorites: { 'jf-p:1': fav('jf-p:1') } });
    noteGone(now, later);
    expect(Object.keys(later.byProfile.main.gone!.umh_favorites as object)).toEqual(['jf-p:2']);
  });
  it('« non vu » voyage aussi, et un conflit garde « vu »', async () => {
    const a = await applyChanges(from({ umh_watched: { 'jf-p:1': true } }), {});
    const b = await applyChanges(from({ umh_watched: { 'jf-p:1': false } }), a.sums);
    expect(watchedStore.get()).toEqual({ 'jf-t:1': false });
    watchedStore.set({ 'jf-t:1': true });
    await applyChanges(from({ umh_watched: { 'jf-p:1': false, 'jf-p:9': true } }), b.sums);
    expect(watchedStore.get()).toEqual({ 'jf-t:1': true, 'jf-t:9': true });
  });
  it('serveur retiré sur l’autre appareil, ou historique vidé d’un coup : rien n’est effacé ici', async () => {
    const h = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`jf-p:${i}`, { ref: `jf-p:${i}`, updatedAt: '2026-01-01' }]));
    const a = await applyChanges(from({ umh_history: h }), {});
    const b = await applyChanges(from({ umh_history: {} }, {}), a.sums);
    expect(Object.keys(historyStore.get())).toHaveLength(30);
    await applyChanges(from({ umh_history: {} }), b.sums);
    expect(Object.keys(historyStore.get())).toHaveLength(30);
  });
  it('liste du dossier : les autres appareils seulement', () => {
    const r = (f: string, t: string) => `<d:response><d:href>/dav/moi/${f}</d:href><d:propstat><d:prop><d:getetag>${t}</d:getetag></d:prop></d:propstat></d:response>`;
    expect(parseListing(`<d:multistatus xmlns:d="DAV:">${r('', '')}${r('mediahub-sync-aaaaaaaa.umhb', '"1"')}${r('mediahub-sync-bbbbbbbb.umhb', '"2"')}${r('mediahub-backup.umhb', '"3"')}</d:multistatus>`, 'http://n/dav/moi', 'aaaaaaaa')).toEqual([['bbbbbbbb', 'http://n/dav/moi/mediahub-sync-bbbbbbbb.umhb', '"2"']]);
  });
});

describe('Letterboxd', () => {
  it('lit films, notes sur 5 et dates', () => {
    const l = readLetterboxd('\uFEFFDate,Name,Year,Letterboxd URI,Rating\n2024-03-02,"Good, the Bad, The",1966,https://boxd.it/x,4.5\n2024-03-03,Heat,1995,https://boxd.it/y,\n');
    expect(l.map((f) => [f.title, f.year, f.rating])).toEqual([['Good, the Bad, The', 1966, 9], ['Heat', 1995, undefined]]);
    expect(() => readLetterboxd('a,b\n1,2')).toThrow();
  });
  it('reconnaît un film français par son titre d’origine', () => {
    const it = { id: 'x:1', provider: 'x', type: 'movie' as const, title: 'Le Parrain', originalTitle: 'The Godfather', year: 1972, extra: { tmdbId: 238 } };
    expect(sameTitle(titleKeys({ title: 'The Godfather', year: 1972 }), itemKeys(it))).toBe(true);
    expect(sameTitle(titleKeys({ title: 'The Godfather', year: 1972, tmdb: 1 }), itemKeys(it))).toBe(false);
  });
});

it('envoi d’historique : groupé, sans doublon, sans date inventée pour Simkl', () => {
  const show = { id: 'x:s', provider: 'x', type: 'show' as const, title: 'Dark', year: 2017, extra: { tmdbId: 5 } };
  const ep = (n: number) => ({ item: { id: `x:e${n}`, provider: 'x', type: 'episode' as const, title: 'e', seasonNumber: 1, episodeNumber: n }, show, showKeys: itemKeys(show) });
  const known = new WatchIndex();
  known.addEpisode(['tmdb:5'], 1, 1);
  const r = pushBatches({ index: new WatchIndex(), movies: [], episodes: [ep(1), ep(2), ep(2), ep(3)], failed: 0 }, known, false);
  expect(r).toEqual({ movies: 0, episodes: 2, batches: [{ shows: [{ ids: { tmdb: 5 }, seasons: [{ number: 1, episodes: [{ number: 2 }, { number: 3 }] }] }] }] });
});
