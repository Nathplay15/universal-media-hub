import { describe, expect, it } from 'vitest';
import { plainImageUrl, redactUrl } from './imgDiag';

describe('imgDiag', () => {
  it('retire le redimensionnement serveur mais garde le tag', () => {
    expect(plainImageUrl('http://10.0.0.2:8096/Items/a/Images/Primary?fillWidth=400&quality=90&tag=xyz')).toBe('http://10.0.0.2:8096/Items/a/Images/Primary?tag=xyz');
    expect(plainImageUrl('https://image.tmdb.org/t/p/w500/a.jpg')).toBeNull();
  });
  it('masque les jetons', () => {
    expect(redactUrl('http://h/x?X-Plex-Token=abc&w=1')).toBe('http://h/x?X-Plex-Token=…&w=1');
  });
});
