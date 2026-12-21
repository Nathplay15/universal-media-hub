import { describe, expect, it } from 'vitest';
import { decryptBackup, encryptBackup, isEncrypted } from './backup';

describe('sauvegarde chiffrée', () => {
  it('chiffre et déchiffre avec le bon mot de passe', async () => {
    const plain = JSON.stringify({ app: 'universal-media-hub', umh_history: { a: 1 }, big: 'x'.repeat(200_000) });
    const enc = await encryptBackup(plain, 'secret');
    expect(enc).not.toContain('umh_history');
    const o = JSON.parse(enc) as Record<string, unknown>;
    expect(isEncrypted(o)).toBe(true);
    expect(await decryptBackup(o, 'secret')).toEqual(JSON.parse(plain));
  });
  it('refuse un mauvais mot de passe', async () => {
    const o = JSON.parse(await encryptBackup('{"a":1}', 'bon')) as Record<string, unknown>;
    await expect(decryptBackup(o, 'mauvais')).rejects.toThrow();
  });
});
