import { describe, expect, it } from 'vitest';
import { missingParts } from './tmdb';

describe('sagas', () => {
  it('volets manquants : par identifiant TMDB ou titre + année, sans les films pas encore sortis', () => {
    const saga = { name: 'S', parts: [
      { id: 1, type: 'movie' as const, title: 'Un', year: 2001, released: true },
      { id: 2, type: 'movie' as const, title: 'Deux', year: 2004, released: true },
      { id: 3, type: 'movie' as const, title: 'Trois', year: 2008, released: true },
      { id: 4, type: 'movie' as const, title: 'Quatre', year: 2030, released: false },
    ] };
    const have = [
      { id: 'a', provider: 'p', type: 'movie' as const, title: 'Un', extra: { tmdbId: '1' } },
      { id: 'b', provider: 'p', type: 'movie' as const, title: 'Deux', year: 2004 },
    ];
    expect(missingParts(saga, have).map((x) => x.id)).toEqual([3]);
  });
});
