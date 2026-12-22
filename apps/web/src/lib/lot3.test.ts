import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { clean } from './diag';
import { usable } from './family';
import { dominant } from './posterColor';
import { fullDisk, nextState } from './serverWatch';
import { SETTINGS_INDEX, searchSettings } from './settingsIndex';
import { readTheme, themeCode } from './themeShare';
import { DEFAULT_SETTINGS } from './store';

describe('settings search', () => {
  it('only lists settings that still exist', () => {
    const src = readFileSync(new URL('../pages/SettingsPage.tsx', import.meta.url), 'utf8');
    const free = ['Trakt', 'Last.fm et ListenBrainz', 'TMDB et OMDb', 'YouTube et Spotify', 'OpenSubtitles', 'Lecteur vidéo', 'Does the Dog Die', 'Home Assistant'];
    for (const [, t] of SETTINGS_INDEX) if (!free.includes(t)) expect(src, t).toContain(`tr("${t}")`);
  });
  it('finds without accents and puts titles first', () => {
    const r = searchSettings('theme', (s) => s);
    expect(r[0].title).toBe('Thème');
    expect(searchSettings('egaliseur', (s) => s).length).toBeGreaterThan(0);
    expect(searchSettings('zzz', (s) => s)).toEqual([]);
  });
});

describe('diagnostic report', () => {
  it('hides addresses, accounts and tokens', () => {
    const t = clean('GET https://jelly.maison.fr:8920/Items/0123456789abcdef0123456789abcdef?api_key=SECRET1 par paul@exemple.fr depuis 192.168.1.12:80, token=ABCDEF');
    for (const x of ['maison', 'SECRET1', 'paul', '192.168', 'ABCDEF', '0123456789abcdef']) expect(t).not.toContain(x);
    expect(t).toContain('/Items/');
  });
});

describe('server alerts', () => {
  it('waits for two failures and tells when it is back', () => {
    const a = nextState(undefined, false);
    expect(a.tell).toBeUndefined();
    const b = nextState(a.state, false);
    expect(b.tell).toBe('down');
    expect(nextState(b.state, false).tell).toBeUndefined();
    expect(nextState(b.state, true).tell).toBe('back');
    expect(nextState(a.state, true).tell).toBeUndefined();
  });
  it('spots a nearly full disk', () => {
    expect(fullDisk([{ path: '/a', free: 500e9, total: 4000e9 }])).toBeUndefined();
    expect(fullDisk([{ path: '/a', free: 500e9, total: 4000e9 }, { path: '/b', free: 100e9, total: 4000e9 }])?.path).toBe('/b');
  });
});

describe('extra screen time', () => {
  it('is used once and expires', () => {
    const now = 1e12;
    expect(usable({ minutes: 30, at: now - 1000 }, 0, now)).toBe(true);
    expect(usable({ minutes: 30, at: now - 1000 }, now - 1000, now)).toBe(false);
    expect(usable({ minutes: 30, at: now - 4 * 3600_000 }, 0, now)).toBe(false);
    expect(usable(null, 0, now)).toBe(false);
  });
});

describe('looks', () => {
  it('round-trips a theme and refuses anything else', () => {
    const s = { ...DEFAULT_SETTINGS, theme: 'oled' as const, accent: '#12ab34' };
    expect(readTheme(`regarde : ${themeCode(s)} !`)).toMatchObject({ theme: 'oled', accent: '#12ab34' });
    expect(readTheme('MH1.zzzz')).toBeNull();
    expect(readTheme(`MH1.${btoa(JSON.stringify(['pink', 'url(x)']))}`)).toBeNull();
  });
  it('picks a vivid color from a poster and ignores grey ones', () => {
    const red = Array.from({ length: 100 }, (_, i) => (i < 30 ? [200, 30, 30, 255] : [20, 20, 22, 255])).flat();
    const c = dominant(red)!;
    expect(parseInt(c.slice(1, 3), 16)).toBeGreaterThan(parseInt(c.slice(5, 7), 16) + 60);
    expect(dominant(Array.from({ length: 100 }, () => [120, 120, 122, 255]).flat())).toBeNull();
  });
});
