// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { correct, TvClock } from './privateAudio';

it('horloge de la télé : arrondis et retards réseau absorbés, saut suivi tout de suite', () => {
  const c = new TvClock();
  // Télé DLNA : seconde entière, reçue avec 0 à 90 ms de retard, vraie position = t + 100
  for (let i = 0; i < 30; i++) {
    const t = i * 1.07;
    c.add(Math.floor(t + 100), t + (i % 4) * 0.03);
  }
  expect(Math.abs(c.now(40)! - 140)).toBeLessThan(0.2);
  c.add(500, 41);
  expect(c.now(41)).toBe(500);
  expect(c.steady).toBe(false);
});

it('un écart se résorbe sans saut ni oscillation', () => {
  let phone = 0.9;
  let tv = 0;
  for (let i = 0; i < 60; i++) {
    const { rate, seek } = correct(phone - tv);
    expect(seek).toBeFalsy();
    phone += 0.7 * rate;
    tv += 0.7;
  }
  expect(Math.abs(phone - tv)).toBeLessThan(0.05);
  expect(correct(-3).seek).toBe(true);
});
