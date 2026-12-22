// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ calls: [] as { url: string; o: { method?: string; rawBody?: string; headers?: Record<string, string> } }[], reply: (_: string): [number, unknown] => [200, {}], opened: '' }));
vi.mock('../direct/http', () => ({ httpText: async (url: string, o: object) => { h.calls.push({ url, o }); const [status, j] = h.reply(url); return { status, ok: status < 300, text: JSON.stringify(j), headers: {} }; } }));
vi.mock('./external', () => ({ openExternal: (u: string) => (h.opened = u) }));
import { challengeOf, finishSpotifyLogin, playOnSpotify, spotifyAuth, spotifyLibrary, spotifyLogin } from './spotify';
import { setSetting } from './store';

const item = (n: number) => ({ id: `${n}`, uri: `spotify:playlist:${n}`, name: `P${n}`, owner: { display_name: 'moi' }, images: null });

it('se connecte (PKCE), refuse un retour qui ne correspond pas', async () => {
  // Exemple de la RFC 7636
  expect(await challengeOf('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  setSetting('spotifyClientId', ' abc ');
  await spotifyLogin();
  const q = new URL(h.opened).searchParams;
  expect([q.get('client_id'), q.get('redirect_uri')]).toEqual(['abc', 'mediahub://spotify']);
  await expect(finishSpotifyLogin({ code: 'c', state: 'faux', error: '' })).rejects.toThrow();
  expect(h.calls).toHaveLength(0);
  h.reply = () => [200, { access_token: 'T1', refresh_token: 'R1', expires_in: 3600 }];
  await finishSpotifyLogin({ code: 'c', state: q.get('state')!, error: '' });
  const b = new URLSearchParams(h.calls[0].o.rawBody);
  expect(await challengeOf(b.get('code_verifier')!)).toBe(q.get('code_challenge'));
  expect(spotifyAuth.get()?.token).toBe('T1');
});

it('renouvelle le jeton une seule fois et suit les pages', async () => {
  spotifyAuth.set((a) => ({ ...a!, expires: 0 }));
  h.calls.length = 0;
  h.reply = (u) => (u.includes('/api/token') ? [200, { access_token: 'T2', expires_in: 3600 }] : u.includes('offset') ? [200, { items: [item(3)], next: null }] : [200, { items: [item(1), null, item(2)], next: 'https://api.spotify.com/v1/me/playlists?offset=50' }]);
  const [a] = await Promise.all([spotifyLibrary('playlist'), spotifyLibrary('playlist')]);
  expect(a.map((x) => x.title)).toEqual(['P1', 'P2', 'P3']);
  expect(a[0].url).toBe('https://open.spotify.com/playlist/1');
  expect(h.calls.filter((c) => c.url.includes('/api/token'))).toHaveLength(1);
  expect(spotifyAuth.get()).toMatchObject({ token: 'T2', refresh: 'R1' });
});

it("joue sur l'appareil actif, sinon ouvre l'app", async () => {
  const e = { id: '1', uri: 'spotify:playlist:1', url: 'https://open.spotify.com/playlist/1', title: '', sub: '' };
  h.opened = '';
  h.reply = (u) => (u.includes('devices') ? [200, { devices: [{ id: 'd', name: 'Salon', is_active: true, is_restricted: false }] }] : [204, '']);
  expect(await playOnSpotify(e)).toBe('Salon');
  expect(h.opened).toBe('');
  h.reply = (u) => (u.includes('devices') ? [200, { devices: [] }] : [204, '']);
  expect(await playOnSpotify(e)).toBeNull();
  expect(h.opened).toBe(e.url);
});
