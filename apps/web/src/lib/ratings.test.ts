// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { mergeRatings, ratingOf } from './ratings';

const film = { id: 'a:1', provider: 'a', type: 'movie' as const, title: 'Film', year: 2020, extra: { tmdbId: '5' } };

describe('ratings', () => {
  it('shows a rating received for the same id on another server', () => {
    const r = mergeRatings({}, [{ type: 'movie', keys: ['tmdb:5'], n: 8, at: 10 }]);
    expect(ratingOf(r, film)).toBe(8);
    expect(ratingOf(r, { ...film, type: 'show' })).toBe(0);
  });
  it('keeps the most recent rating, including a removal', () => {
    let r = mergeRatings({}, [{ type: 'movie', keys: ['tmdb:5'], n: 8, at: 10 }]);
    r = mergeRatings(r, [{ type: 'movie', keys: ['tmdb:5'], n: 3, at: 5 }]);
    expect(ratingOf(r, film)).toBe(8);
    r = mergeRatings(r, [{ type: 'movie', keys: ['tmdb:5'], n: 0, at: 20 }]);
    expect(ratingOf(r, film)).toBe(0);
  });
});
