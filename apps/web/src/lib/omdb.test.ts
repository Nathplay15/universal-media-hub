import { describe, expect, it } from 'vitest';
import { parseOmdb } from './omdb';

describe('OMDb', () => {
  it('notes lisibles, N/A ignoré', () => {
    expect(parseOmdb({ Response: 'True', imdbRating: '8.1', imdbVotes: '1,234', imdbID: 'tt1', Metascore: 'N/A', Ratings: [{ Source: 'Rotten Tomatoes', Value: '94%' }] })).toEqual({ imdb: '8.1', imdbVotes: '1,234', rt: '94%', meta: undefined, imdbId: 'tt1' });
    expect(parseOmdb({ Response: 'True', imdbRating: 'N/A', Metascore: 'N/A' })).toBeNull();
    expect(parseOmdb({ Response: 'False' })).toBeNull();
  });
});
