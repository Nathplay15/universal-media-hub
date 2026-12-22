// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { webcrypto } from 'node:crypto';
import { applyPayload, matchProfile, MERGES, remap, type SyncPayload } from './deviceSync';
import { agree, newKeyPair, open, seal } from './deviceLink';
import { historyStore } from './store';

if (!globalThis.crypto?.subtle) Object.defineProperty(globalThis, 'crypto', { value: webcrypto });
beforeEach(() => localStorage.clear());

describe('liaison chiffrée', () => {
  it('both sides get the same key and code, a third party does not', async () => {
    const tv = await newKeyPair();
    const phone = await newKeyPair();
    const a = await agree(tv, phone.pub, tv.pub, phone.pub);
    const b = await agree(phone, tv.pub, tv.pub, phone.pub);
    expect(a).toEqual(b);
    expect(a.code).toMatch(/^\d{6}$/);
    const spy = await agree(await newKeyPair(), tv.pub, tv.pub, phone.pub);
    expect(spy.key).not.toBe(a.key);
    const msg = await seal(a.key, 'phone', { hello: 'é' });
    expect(await open(b.key, 'phone', msg)).toEqual({ hello: 'é' });
    await expect(open(b.key, 'tv', msg)).rejects.toThrow();
    await expect(open(spy.key, 'phone', msg)).rejects.toThrow();
  });
});

describe('fusion', () => {
  it('swaps crossed source ids and drops unknown servers', () => {
    const out = remap({ umh_watched: { 'jf-a:1': true, 'jf-b:2': true, 'jf-z:3': true }, umh_ratings: { 'movie/tmdb:1': { n: 5, at: 1 } } }, { 'jf-a': 'jf-b', 'jf-b': 'jf-a' });
    expect(out).toEqual({ umh_watched: { 'jf-b:1': true, 'jf-a:2': true }, umh_ratings: { 'movie/tmdb:1': { n: 5, at: 1 } } });
  });
  it('keeps the newest history entry and never loses a watched mark', () => {
    const h = MERGES.umh_history as unknown as (a: object, b: object) => object;
    expect(h({ x: { updatedAt: '2026-01-02' } }, { x: { updatedAt: '2026-01-01' }, y: { updatedAt: '2026-01-01' } })).toEqual({ x: { updatedAt: '2026-01-02' }, y: { updatedAt: '2026-01-01' } });
    const w = MERGES.umh_watched as unknown as (a: object, b: object) => object;
    expect(w({ x: true }, { x: false, y: true })).toEqual({ x: true, y: true });
  });
  it('matches profiles by id, then by name, never the main one by name', () => {
    const p = (id: string, name: string, kids = false) => ({ id, name, color: '#fff', kids });
    expect(matchProfile(p('main', ''), [p('main', '')])?.id).toBe('main');
    expect(matchProfile(p('a', 'Léa'), [p('main', 'Léa'), p('b', 'léa ')])?.id).toBe('b');
    expect(matchProfile(p('a', 'Léa', true), [p('b', 'Léa')])).toBeUndefined();
  });
});

describe('applyPayload', () => {
  const payload = (full: boolean): SyncPayload => ({
    v: 1,
    at: 1,
    full,
    profiles: [{ id: 'main', name: 'Moi', color: '#fff' }, { id: 'kid1', name: 'Zoé', color: '#fff', kids: true }],
    byProfile: {
      main: {
        srcKeys: { 'jellyfin-p': 'jellyfin|http://nas:8096|nath' },
        data: { umh_history: { 'jellyfin-p:1': { ref: 'jellyfin-p:1', updatedAt: '2026-01-01' } } },
        ...(full ? { sources: [{ id: 'jellyfin-p', type: 'jellyfin' as const, name: 'NAS', enabled: true, baseUrl: 'http://nas:8096', username: 'nath', password: 'secret' }], settings: { theme: 'oled', textSize: 'xlarge' } } : {}),
      },
      kid1: { srcKeys: {}, data: {} },
    },
  });
  it('full: accounts are encrypted, device settings stay, profiles are added', async () => {
    localStorage.setItem('umh_settings', JSON.stringify({ textSize: 'normal', screensaverMin: 5 }));
    const w = Object.fromEntries(await applyPayload(payload(true)));
    expect(JSON.parse(w.umh_settings)).toEqual({ theme: 'oled', textSize: 'normal', screensaverMin: 5 });
    expect(w.umh_direct_sources).toContain('jellyfin-p');
    expect(w.umh_direct_sources).not.toContain('"secret"');
    expect(JSON.parse(w.umh_profiles).map((p: { id: string }) => p.id)).toEqual(['main', 'kid1']);
    expect(Object.keys(historyStore.get())).toEqual(['jellyfin-p:1']);
  });
  it('history only: nothing from a server this device does not have, no new profile', async () => {
    historyStore.set({});
    expect(await applyPayload(payload(false))).toEqual([]);
    expect(historyStore.get()).toEqual({});
  });
});
