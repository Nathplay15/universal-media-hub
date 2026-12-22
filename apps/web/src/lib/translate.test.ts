import { describe, expect, it } from 'vitest';
import { parseGtx } from './translate';

describe('parseGtx', () => {
  it('joins segments and reads the detected language', () => {
    const t = JSON.stringify([[['Est-ce la vraie vie\n', 'Is this the real life\n'], ['Ou un fantasme', 'Or is this fantasy']], null, 'en']);
    expect(parseGtx(t)).toEqual({ out: 'Est-ce la vraie vie\nOu un fantasme', src: 'en' });
  });
  it('survives an empty answer', () => {
    expect(parseGtx(JSON.stringify([null, null, 'fr']))).toEqual({ out: '', src: 'fr' });
  });
});
