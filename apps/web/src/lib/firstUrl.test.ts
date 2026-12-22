// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { firstUrl } from '../pages/OpenLinkPage';

describe('lien partagé', () => {
  it('extrait le premier lien, sans la ponctuation finale', () => {
    expect(firstUrl('Regarde ça : https://ex.org/v.mp4?a=1.')).toBe('https://ex.org/v.mp4?a=1');
    expect(firstUrl('http://a.b/c.m3u8')).toBe('http://a.b/c.m3u8');
    expect(firstUrl('rien')).toBeNull();
  });
});
