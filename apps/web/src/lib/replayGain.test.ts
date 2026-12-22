import { describe, expect, it } from 'vitest';
import { gainFactor } from './replayGain';

describe('gainFactor', () => {
  it('baisse les titres trop forts, ne monte jamais au-dessus de 1', () => {
    expect(gainFactor(undefined)).toBe(1);
    expect(gainFactor(0)).toBe(1);
    expect(gainFactor(4)).toBe(1);
    expect(gainFactor(-6)).toBeCloseTo(0.501, 3);
    expect(gainFactor(-40)).toBeCloseTo(0.178, 3);
    expect(gainFactor(NaN)).toBe(1);
  });
});
