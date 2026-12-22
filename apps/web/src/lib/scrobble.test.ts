// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { lastfmSig, scrobbleDue } from './scrobble';
import { md5 } from './md5';

describe('scrobbling', () => {
  it('moitié du morceau ou 4 minutes, pas les morceaux de moins de 30 s', () => {
    expect(scrobbleDue(100, 200)).toBe(true);
    expect(scrobbleDue(99, 200)).toBe(false);
    expect(scrobbleDue(240, 900)).toBe(true);
    expect(scrobbleDue(25, 25)).toBe(false);
  });
  it('signature Last.fm : paramètres triés, sans format', () => {
    expect(lastfmSig({ method: 'auth.getMobileSession', username: 'u', password: 'p', api_key: 'k', format: 'json' }, 's')).toBe(md5('api_keykmethodauth.getMobileSessionpasswordpusernameus'));
  });
});
