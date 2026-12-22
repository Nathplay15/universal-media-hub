// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { addDay, today } from './screenTime';

describe('temps d\'écran par jour', () => {
  it('cumule par jour et oublie au-delà de 14 jours', () => {
    const now = new Date(2026, 11, 22);
    const old = today(new Date(2026, 11, 1));
    let d = addDay({ [old]: 600 }, today(now), 15, now);
    d = addDay(d, today(now), 15, now);
    expect(d[today(now)]).toBe(30);
    expect(d[old]).toBeUndefined();
  });
});
