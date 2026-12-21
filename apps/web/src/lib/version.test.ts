import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { REQUIRED_NATIVE } from './version';

describe('mise à jour rapide', () => {
  it('REQUIRED_NATIVE suit LiveUpdatePlugin.NATIVE_API', () => {
    const java = readFileSync(new URL('../../android/app/src/main/java/app/universalmediahub/plugins/LiveUpdatePlugin.java', import.meta.url), 'utf8');
    expect(Number(/NATIVE_API = (\d+)/.exec(java)?.[1])).toBe(REQUIRED_NATIVE);
  });
});
