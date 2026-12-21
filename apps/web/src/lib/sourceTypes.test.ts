import { describe, expect, it } from 'vitest';
import { completeServerUrl } from './sourceTypes';

describe('completeServerUrl', () => {
  it('ajoute http:// et le port habituel aux adresses locales', () => {
    expect(completeServerUrl('192.168.1.10', 'jellyfin')).toBe('http://192.168.1.10:8096');
    expect(completeServerUrl(' 192.168.1.10/ ', 'plex')).toBe('http://192.168.1.10:32400');
    expect(completeServerUrl('nas.local', 'kodi')).toBe('http://nas.local:8080');
    expect(completeServerUrl('nas', 'subsonic')).toBe('http://nas:4533');
  });
  it('garde un port, un chemin, https ou un nom de domaine tels quels', () => {
    expect(completeServerUrl('192.168.1.10:9000', 'jellyfin')).toBe('http://192.168.1.10:9000');
    expect(completeServerUrl('https://jf.exemple.fr', 'jellyfin')).toBe('https://jf.exemple.fr');
    expect(completeServerUrl('jf.exemple.fr', 'jellyfin')).toBe('http://jf.exemple.fr');
    expect(completeServerUrl('192.168.1.10/jellyfin', 'jellyfin')).toBe('http://192.168.1.10/jellyfin');
  });
});
