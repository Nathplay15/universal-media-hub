import { describe, expect, it } from 'vitest';
import { broadcastFor, normalizeMac } from './wol';

describe('Wake-on-LAN', () => {
  it('adresse MAC', () => {
    expect(normalizeMac('aa-bb-cc-dd-ee-ff')).toBe('AA:BB:CC:DD:EE:FF');
    expect(normalizeMac('AABBCCDDEEFF')).toBe('AA:BB:CC:DD:EE:FF');
    expect(normalizeMac('aa:bb:cc')).toBeNull();
  });
  it('adresse de diffusion du réseau du serveur', () => {
    expect(broadcastFor({ id: 'x', type: 'jellyfin', name: '', enabled: true, baseUrl: 'http://192.168.1.20:8096' })).toBe('192.168.1.255');
    expect(broadcastFor({ id: 'x', type: 'smb', name: '', enabled: true, host: '10.0.0.5' })).toBe('10.0.0.255');
    expect(broadcastFor({ id: 'x', type: 'jellyfin', name: '', enabled: true, baseUrl: 'https://jf.exemple.fr' })).toBeUndefined();
  });
});
