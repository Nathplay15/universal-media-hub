// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';

vi.mock('../direct/engine', () => ({}));
import { bestOffset, correction } from './syncplay';

it("garde la mesure d'horloge au plus petit aller-retour", () => {
  const r = bestOffset([
    { sent: 0, received: 400, serverIn: 5390, serverOut: 5390 },
    { sent: 1000, received: 1040, serverIn: 6020, serverOut: 6020 },
    { sent: 2000, received: 1990, serverIn: 9000, serverOut: 9000 },
    { sent: 0, received: 1, serverIn: NaN, serverOut: 1 },
  ]);
  expect(r).toEqual({ rtt: 40, offset: 5000 });
  expect(bestOffset([])).toBeNull();
});

it('rattrape un petit écart par la vitesse, un grand par un saut', () => {
  expect(correction(0.05)).toEqual({ rate: 1 });
  expect(correction(0.3).rate).toBeCloseTo(0.95); // en avance : ralentit
  expect(correction(-0.3).rate).toBeCloseTo(1.05);
  expect(correction(-2).rate).toBeCloseTo(1.08);
  expect(correction(3)).toEqual({ seek: true });
  expect(correction(-3)).toEqual({ seek: true });
});
