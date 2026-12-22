// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { pickAddress, resetAddresses } from './homeAway';
import type { DirectSource } from './vault';

const src = (id: string): DirectSource => ({ id, type: 'jellyfin', name: 'J', enabled: true, baseUrl: 'http://192.168.1.10:8096', options: { awayUrl: 'https://media.example.org/' } });

describe('adresse maison / extérieure', () => {
  it("à la maison : l'adresse locale", async () => {
    const r = await pickAddress(src('a'), async (u) => u.startsWith('http://192.168'));
    expect(r.baseUrl).toBe('http://192.168.1.10:8096');
  });
  it("dehors : l'adresse publique, gardée 10 minutes puis refaite au changement de réseau", async () => {
    let calls = 0;
    const probe = async (u: string) => (calls++, u.startsWith('https://media'));
    expect((await pickAddress(src('b'), probe)).baseUrl).toBe('https://media.example.org');
    const n = calls;
    expect((await pickAddress(src('b'), probe)).baseUrl).toBe('https://media.example.org');
    expect(calls).toBe(n);
    resetAddresses();
    await pickAddress(src('b'), async (u) => u.startsWith('http://192'));
    expect((await pickAddress(src('b'))).baseUrl).toBe('http://192.168.1.10:8096');
  });
  it('sans adresse extérieure : rien ne change', async () => {
    const s = { ...src('c'), options: {} };
    expect(await pickAddress(s, async () => false)).toBe(s);
  });
});
