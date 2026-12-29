// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { hashPin, pinFailed, pinMatches, pinPassed, pinWait, protectPins } from './pin';
import { listProfiles } from './profiles';

describe('profile codes', () => {
  beforeEach(() => localStorage.clear());
  it('never keeps the code itself, and still checks the old ones', async () => {
    const h = await hashPin('1234');
    expect(h).not.toContain('1234:');
    expect(h).not.toBe(await hashPin('1234'));
    expect(await pinMatches('1234', h)).toBe(true);
    expect(await pinMatches('1235', h)).toBe(false);
    expect(await pinMatches('1234', '1234')).toBe(true);
    expect(await pinMatches('1234', undefined)).toBe(false);
  });
  it('converts the codes of an older version', async () => {
    localStorage.setItem('umh_profiles', JSON.stringify([{ id: 'main', name: 'A', color: '#fff', pin: '4321' }, { id: 'b', name: 'B', color: '#fff' }]));
    await protectPins();
    const [a, b] = listProfiles();
    expect(a.pin).toMatch(/^p1:/);
    expect(await pinMatches('4321', a.pin)).toBe(true);
    expect(b.pin).toBeUndefined();
    const kept = a.pin;
    await protectPins();
    expect(listProfiles()[0].pin).toBe(kept);
  });
  it('makes repeated tries wait longer and longer', () => {
    const t = 1_000_000;
    for (let i = 0; i < 4; i++) pinFailed('x', t);
    expect(pinWait('x', t)).toBe(0);
    pinFailed('x', t);
    expect(pinWait('x', t)).toBe(30);
    expect(pinWait('y', t)).toBe(0);
    pinFailed('x', t);
    expect(pinWait('x', t)).toBe(60);
    for (let i = 0; i < 20; i++) pinFailed('x', t);
    expect(pinWait('x', t)).toBe(900);
    expect(pinWait('x', t - 10_000_000)).toBe(900);
    expect(pinWait('x', t + 901_000)).toBe(0);
    pinPassed('x');
    expect(pinWait('x', t)).toBe(0);
  });
});
