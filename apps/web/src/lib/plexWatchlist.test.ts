// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { toWatch } from './plexWatchlist';

describe('toWatch', () => {
  it('reads ids from Plex guids', () => {
    const w = toWatch({ ratingKey: '5d77', type: 'movie', title: 'Film', year: 2020, Guid: [{ id: 'imdb://tt1' }, { id: 'tmdb://5' }] });
    expect(w).toEqual({ key: '5d77', type: 'movie', title: 'Film', year: 2020, keys: ['tmdb:5', 'imdb:tt1', 't:film|2020'] });
  });
  it('ignores what is neither a movie nor a show', () => {
    expect(toWatch({ ratingKey: '1', type: 'season', title: 'Saison 1' })).toBeNull();
  });
});
