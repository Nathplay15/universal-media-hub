// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { maybeStarted, sameTitle, titleKeys, WatchIndex } from './watchSync';

describe('titleKeys / sameTitle', () => {
  it('matches on a shared id even when titles differ', () => {
    expect(sameTitle(titleKeys({ title: 'Le Voyage', year: 2001, tmdb: 129 }), titleKeys({ title: 'The Trip', year: 2002, tmdb: '129' }))).toBe(true);
  });
  it('falls back to title and year, ignoring accents and punctuation', () => {
    expect(sameTitle(titleKeys({ title: 'Amélie : la suite', year: 2001 }), titleKeys({ title: 'Amelie, La Suite', year: 2001, imdb: 'tt1' }))).toBe(true);
  });
  it('does not merge two different films with the same title and year', () => {
    expect(sameTitle(titleKeys({ title: 'Home', year: 2015, tmdb: 1 }), titleKeys({ title: 'Home', year: 2015, tmdb: 2 }))).toBe(false);
  });
  it('never matches on a title without a year', () => {
    expect(titleKeys({ title: 'Home' })).toEqual([]);
  });
});

describe('maybeStarted', () => {
  const show = (x: object) => ({ id: 'a:1', provider: 'a', type: 'show' as const, title: 'S', ...x });
  it('opens a started show even when it has more unwatched episodes than seasons', () => {
    expect(maybeStarted(show({ childCount: 3, unplayedCount: 30, extra: { episodeCount: 32 } }))).toBe(true);
  });
  it('skips a show nobody started', () => {
    expect(maybeStarted(show({ childCount: 3, unplayedCount: 32, extra: { episodeCount: 32 } }))).toBe(false);
  });
  it('opens the show when the server gives no count', () => {
    expect(maybeStarted(show({}))).toBe(true);
  });
});

describe('WatchIndex', () => {
  it('finds movies and counts each once', () => {
    const x = new WatchIndex();
    x.addMovie(titleKeys({ title: 'A', year: 2000, tmdb: 1 }));
    x.addMovie(titleKeys({ title: 'A', year: 2000, tmdb: 1, imdb: 'tt9' }));
    expect(x.movieCount).toBe(1);
    expect(x.hasMovie(['tmdb:1'])).toBe(true);
    expect(x.hasMovie(['tmdb:2'])).toBe(false);
  });
  it('keeps episodes per show', () => {
    const x = new WatchIndex();
    const s = titleKeys({ title: 'Show', year: 2010, tvdb: 5 });
    x.addEpisode(s, 1, 1);
    x.addEpisode(s, 1, 2);
    x.addEpisode(s, 1, 2);
    expect(x.episodeCount).toBe(2);
    expect(x.episodes(['tvdb:5'])?.has('1:2')).toBe(true);
    expect(x.episodes(['tvdb:6'])).toBeUndefined();
  });
});
