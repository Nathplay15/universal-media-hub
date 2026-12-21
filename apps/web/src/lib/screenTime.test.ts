import { describe, expect, it } from 'vitest';
import { lockReason, pastBedtime, today } from './screenTime';
import type { Settings } from './store';

const at = (h: number, m = 0) => new Date(2026, 11, 21, h, m);
const S = (o: Partial<Settings>) => ({ kidsDailyMinutes: 0, kidsBedtime: '', ...o }) as Settings;

describe('temps d\'écran', () => {
  it('heure du coucher jusqu\'à 7 h', () => {
    expect(pastBedtime('20:30', at(20, 29))).toBe(false);
    expect(pastBedtime('20:30', at(20, 30))).toBe(true);
    expect(pastBedtime('20:30', at(2))).toBe(true);
    expect(pastBedtime('20:30', at(7))).toBe(false);
    expect(pastBedtime('', at(23))).toBe(false);
  });
  it('limite quotidienne, remise à zéro le lendemain, temps accordé', () => {
    const now = at(15);
    const used = { day: today(now), secs: 3600, bonusUntil: 0 };
    expect(lockReason(now, used, S({ kidsDailyMinutes: 60 }))).toBe('limit');
    expect(lockReason(now, used, S({ kidsDailyMinutes: 90 }))).toBeNull();
    expect(lockReason(now, { ...used, day: '2026-12-20' }, S({ kidsDailyMinutes: 60 }))).toBeNull();
    expect(lockReason(now, { ...used, bonusUntil: now.getTime() + 1000 }, S({ kidsDailyMinutes: 60 }))).toBeNull();
    expect(lockReason(at(21), { ...used, secs: 0 }, S({ kidsBedtime: '20:00' }))).toBe('bedtime');
  });
});
