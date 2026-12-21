import { describe, expect, it } from 'vitest';
import type { MediaItem } from '@umh/types';
import { diffLatest, episodeKey } from './newEpisodes';

const ep = (s: number, e: number, id = `x:${s}-${e}`) => ({ id, provider: 'x', type: 'episode', title: 'Ep', seasonNumber: s, episodeNumber: e }) as MediaItem;

describe('nouveaux épisodes', () => {
  it('ordre saison / épisode', () => {
    expect(episodeKey(ep(2, 1))).toBeGreaterThan(episodeKey(ep(1, 12)));
  });
  it('première vérification : rien à signaler', () => {
    expect(diffLatest({}, 'x:s', ep(1, 3))).toBe(false);
  });
  it('épisode plus récent que le dernier connu', () => {
    const known = { 'x:s': { key: episodeKey(ep(1, 3)), id: 'x:1-3' } };
    expect(diffLatest(known, 'x:s', ep(1, 4))).toBe(true);
    expect(diffLatest(known, 'x:s', ep(1, 3))).toBe(false);
    expect(diffLatest(known, 'x:s', ep(1, 2))).toBe(false);
  });
});
