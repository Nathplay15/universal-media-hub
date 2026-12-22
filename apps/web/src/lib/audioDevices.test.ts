// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { shouldResume } from './audioDevices';

describe('reprise au branchement du casque', () => {
  it('seulement si la musique a été coupée il y a moins d\'une heure', () => {
    const now = Date.now();
    expect(shouldResume(now, now - 5 * 60_000, true, false)).toBe(true);
    expect(shouldResume(now, now - 2 * 3600_000, true, false)).toBe(false);
    expect(shouldResume(now, 0, true, false)).toBe(false);
    expect(shouldResume(now, now - 1000, false, false)).toBe(false);
    expect(shouldResume(now, now - 1000, true, true)).toBe(false);
  });
});
