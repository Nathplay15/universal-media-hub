import { describe, expect, it } from 'vitest';
import { pairPageHtml, sourceFromPair } from './pairPage';

describe('jumelage téléphone → TV', () => {
  it('page autonome avec les types de source', () => {
    const h = pairPageHtml('TV');
    expect(h).toContain('<option value="jellyfin">');
    expect(h).toContain('<option value="smb">');
    expect(h).not.toMatch(/<script[^>]+src=/);
  });
  it('champs reçus → source', () => {
    const s = sourceFromPair({ type: 'jellyfin', baseUrl: '192.168.1.20', username: 'nath', password: 'pw', host: 'ignoré' })!;
    expect(s.type).toBe('jellyfin');
    expect(s.baseUrl).toBe('http://192.168.1.20:8096');
    expect(s.username).toBe('nath');
    expect((s as unknown as Record<string, unknown>).host).toBeUndefined();
    const smb = sourceFromPair({ type: 'smb', host: 'nas', port: '445', share: 'films', name: 'Mon NAS' })!;
    expect(smb.port).toBe(445);
    expect(smb.name).toBe('Mon NAS');
    expect(sourceFromPair({ type: '' })).toBeNull();
  });
});
