// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { megabytes, monthKey } from './travel';

describe('mode voyage', () => {
  it('estimation des données', () => {
    expect(megabytes(4_000_000, 3600)).toBe(1800);
    expect(monthKey(new Date(2026, 0, 5))).toBe('2026-01');
  });
});
