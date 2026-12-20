import { describe, expect, it } from 'vitest';
import { ratingAge } from './parental';

describe('ratingAge', () => {
  it('lit les classifications courantes', () => {
    expect(ratingAge('FR-12')).toBe(12);
    expect(ratingAge('-16')).toBe(16);
    expect(ratingAge('PG-13')).toBe(13);
    expect(ratingAge('TV-MA')).toBe(17);
    expect(ratingAge('US-TV-14')).toBe(14);
    expect(ratingAge('G')).toBe(0);
    expect(ratingAge('DE-16')).toBe(16);
    expect(ratingAge('16+')).toBe(16);
    expect(ratingAge('NR')).toBeNull();
    expect(ratingAge(undefined)).toBeNull();
  });
});
