import { beforeEach, expect, it, vi } from 'vitest';

const request = vi.fn();
vi.mock('@capacitor/core', () => ({ CapacitorHttp: { request: (o: unknown) => request(o) } }));
const { nativeHttp } = await import('./nativeHttp');

const go = (status: number, to?: string) => ({ status, headers: to ? { Location: to } : {}, data: '', url: '' });
const headers = { 'X-Emby-Token': 't', Authorization: 'a', Accept: 'json' };
beforeEach(() => request.mockReset());

it('keeps credentials on their own server', async () => {
  request.mockResolvedValueOnce(go(302, '/b')).mockResolvedValueOnce(go(302, 'https://cdn.other/c')).mockResolvedValueOnce(go(200));
  expect((await nativeHttp({ url: 'http://nas:8096/a', headers })).status).toBe(200);
  const sent = request.mock.calls.map(([o]) => [o.url, Object.keys(o.headers).length, o.disableRedirects]);
  expect(sent).toEqual([['http://nas:8096/a', 3, true], ['http://nas:8096/b', 3, true], ['https://cdn.other/c', 1, true]]);
});

it('never downgrades nor hands a password over', async () => {
  request.mockResolvedValueOnce(go(301, 'http://nas/a')).mockResolvedValueOnce(go(200));
  await nativeHttp({ url: 'https://nas/a', headers });
  expect(request.mock.calls[1][0].headers).toEqual({ Accept: 'json' });
  request.mockReset();
  request.mockResolvedValueOnce(go(307, 'https://evil/login'));
  expect((await nativeHttp({ url: 'https://nas/login', method: 'POST', data: '{"Pw":"x"}' })).status).toBe(307);
  expect(request).toHaveBeenCalledTimes(1);
  request.mockReset();
  request.mockResolvedValueOnce(go(302, 'https://evil/login')).mockResolvedValueOnce(go(200));
  await nativeHttp({ url: 'https://nas/login', method: 'POST', data: '{"Pw":"x"}' });
  expect(request.mock.calls[1][0].data).toBeUndefined();
});

it('signs in through an http to https redirect, and leaves public requests alone', async () => {
  request.mockResolvedValueOnce(go(301, 'https://nas/login')).mockResolvedValueOnce(go(200));
  await nativeHttp({ url: 'http://nas/login', method: 'POST', data: 'x' });
  expect(request.mock.calls[1][0]).toMatchObject({ url: 'https://nas/login', method: 'POST', data: 'x' });
  request.mockReset();
  request.mockResolvedValueOnce(go(200));
  await nativeHttp({ url: 'https://pub/feed', headers: { Accept: 'xml' } });
  expect(request.mock.calls[0][0].disableRedirects).toBeUndefined();
});
