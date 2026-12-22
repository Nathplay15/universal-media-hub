import { describe, expect, it, vi } from 'vitest';
import type { MediaItem } from '@umh/types';
import { groupVersions } from './dupes';
import { isPlain, matches, parsePlain } from './plainSearch';
import { diary } from './notes';
import { isAnime, place, readCode, readToken } from './anime';
import { confirmed, pickHit } from './dogdie';
import { buildChallenges, countryCode } from './challenges';
import { newThisWeek } from './digest';

const movie = (id: string, o: Partial<MediaItem> = {}): MediaItem => ({ id, provider: id.split(':')[0], type: 'movie', title: 'Dune', year: 2021, ...o });

describe('versions', () => {
  it('merges the same title and keeps the best picture', () => {
    const l = groupVersions([movie('a:1', { mediaInfo: { resolution: '1080p' }, extra: { tmdbId: '5' } }), movie('a:9', { title: 'Heat', year: 1995 }), movie('b:1', { title: 'Dune : Première partie', mediaInfo: { resolution: '4K' }, watched: true, extra: { tmdbId: 5 } })]);
    expect(l.map((x) => x.id)).toEqual(['b:1', 'a:9']);
    expect(l[0].extra?.versions).toEqual(['a:1', 'b:1']);
    expect(l[0].watched).toBe(true);
  });
  it('never mixes namesakes, or a movie with a show', () => {
    expect(groupVersions([movie('a:1'), movie('a:2', { type: 'show' }), movie('a:3', { year: 1984 }), movie('a:4', { extra: { tmdbId: '1' } }), movie('b:4', { extra: { tmdbId: '2' } })])).toHaveLength(4);
  });
});

describe('plain search', () => {
  const now = new Date(2026, 0, 1);
  const p = (t: string) => parsePlain(t, now);
  it('understands the usual sentences', () => {
    expect(p("film d'action de moins de 2 h des années 90")).toMatchObject({ type: 'movie', genres: ['action'], maxMin: 120, from: 1990, to: 1999 });
    expect(p('action movie under 2 hours from the 90s')).toMatchObject({ type: 'movie', genres: ['action'], maxMin: 120, from: 1990, to: 1999 });
    expect(p('comédie non vue de moins de 1h30')).toMatchObject({ genres: ['comedy'], maxMin: 90, watched: false });
    expect(p('série science-fiction après 2015 bien notée')).toMatchObject({ type: 'show', genres: ['scifi'], from: 2015, minRating: 7 });
    expect(p('film entre 1970 et 1985')).toMatchObject({ from: 1970, to: 1985 });
    expect(p("dessin animé d'aventure")).toMatchObject({ genres: ['animation', 'adventure'] });
    expect(p('película de terror de los años 80')).toMatchObject({ type: 'movie', genres: ['horror'], from: 1980, to: 1989 });
    expect(p('Krimi unter 100 Minuten')).toMatchObject({ genres: ['crime'], maxMin: 100 });
    expect(p('films des années quatre-vingt')).toMatchObject({ from: 1980, to: 1989 });
    expect(p('90年代 动作 电影')).toMatchObject({ type: 'movie', genres: ['action'], from: 1990 });
    expect(p('film français de plus de 90 minutes')).toMatchObject({ minMin: 90 });
    expect(p('film de moins de deux heures')).toMatchObject({ maxMin: 120 });
  });
  it('leaves ordinary titles alone', () => {
    for (const t of ['1917', 'Dune', 'Action', 'Le Parrain', '24', 'Inception', 'Blade Runner 2049', 'Star Wars', 'The Office', 'Friends', 'Wonder Woman 1984', '12 Angry Men', 'Les 4 Fantastiques']) expect(isPlain(p(t)), t).toBe(false);
  });
  it('filters items', () => {
    const it = movie('a:1', { year: 1995, genres: ['Action', 'Science-Fiction'], duration: 6000, rating: 8 });
    expect(matches(it, p("film d'action de moins de 2 h des années 90"))).toBe(true);
    expect(matches(it, p('film de moins de 90 min'))).toBe(false);
    expect(matches({ ...it, genres: undefined }, p('film action'))).toBe(false);
  });
});

describe('diary', () => {
  it('groups episodes of a day and keeps notes', () => {
    const ep = (n: number): MediaItem => ({ id: `a:e${n}`, provider: 'a', type: 'episode', title: `E${n}`, seriesId: 'a:s', seriesTitle: 'S' });
    const e = (item: MediaItem, at: string, watched = true) => ({ ref: item.id, item, position: 1, duration: 1, updatedAt: at, watched }) as never;
    const m = movie('a:1', { extra: { tmdbId: '5' } });
    const d = diary({ 1: e(ep(1), '2026-01-02T12:00:00'), 2: e(ep(2), '2026-01-02T13:00:00'), 3: e(m, '2026-01-03T12:00:00'), 4: e(movie('a:x'), '2026-01-03T12:00:00', false) }, { 'movie/tmdb:5': { text: 'Super', at: 1, item: m }, 'a:z': { text: 'Vu au cinéma', at: Date.parse('2026-01-05T12:00:00'), item: movie('a:z') } }, { 'movie/tmdb:5': { n: 9, at: 1 } });
    expect(d.map((x) => x.day)).toEqual(['2026-01-05', '2026-01-03', '2026-01-02']);
    expect(d[1].entries).toHaveLength(1);
    expect(d[1].entries[0]).toMatchObject({ note: 'Super', rating: 9 });
    expect(d[2].entries[0].count).toBe(2);
  });
  it('syncs with the source ids of the other device', async () => {
    vi.stubGlobal('window', { setTimeout: () => 0, clearTimeout: () => {}, addEventListener: () => {} });
    const { remap } = await import('./deviceSync');
    const out = remap({ umh_notes: { 'movie/tmdb:5': { text: 'x', at: 1, item: movie('a:1') }, 'q:1': { text: 'y', at: 1, item: movie('q:1') } } }, { a: 'b' }) as { umh_notes: Record<string, { item: MediaItem }> };
    expect(Object.keys(out.umh_notes)).toEqual(['movie/tmdb:5']);
    expect(out.umh_notes['movie/tmdb:5'].item.id).toBe('b:1');
  });
});

describe('anime', () => {
  const chain = [{ id: 1, episodes: 25 }, { id: 2, episodes: 12 }, { id: 3, episodes: 10 }, { id: 4 }];
  it('finds the right sheet and episode', () => {
    expect(place(chain, 1, 25)).toMatchObject({ entry: { id: 1 }, episode: 25 });
    expect(place(chain, 1, 30)).toMatchObject({ entry: { id: 2 }, episode: 5 });
    expect(place(chain, 2, 13)).toMatchObject({ entry: { id: 3 }, episode: 1 });
    expect(place(chain, 4, 99)).toMatchObject({ entry: { id: 4 }, episode: 99 });
    expect(place(chain, 0, 1)).toBeNull();
    expect(place(chain.slice(0, 1), 1, 26)).toBeNull();
  });
  it('recognizes anime only', () => {
    expect(isAnime(movie('a:1', { type: 'show', genres: ['Animation'], originalTitle: '進撃の巨人' }))).toBe(true);
    expect(isAnime(movie('a:1', { type: 'show', genres: ['Anime'] }))).toBe(true);
    expect(isAnime(movie('a:1', { type: 'show', genres: ['Animation', 'Comédie'] }))).toBe(false);
  });
  it('reads pasted codes', () => {
    expect(readToken('https://x/#access_token=abc.def&token_type=Bearer')).toBe('abc.def');
    expect(readToken(' abc ')).toBe('abc');
    expect(readCode('http://localhost/?code=def50&state=1')).toBe('def50');
  });
});

describe('content warnings', () => {
  it('keeps clear votes and the right title', () => {
    expect(confirmed([{ yesSum: 10, noSum: 2, topic: { name: 'a' } }, { yesSum: 5, noSum: 9, topic: { name: 'b' } }, { yesSum: 1, noSum: 0, topic: { name: 'c' } }]).map((w) => w.name)).toEqual(['a']);
    expect(pickHit([{ id: 1, name: 'Dune', releaseYear: '1984', itemType: { name: 'Movie' } }, { id: 2, name: 'Dune', releaseYear: '2021', itemType: { name: 'Movie' } }], movie('a:1'))?.id).toBe(2);
  });
});

describe('challenges and digest', () => {
  it('counts countries whatever their language', () => {
    expect(['United States of America', 'États-Unis', 'USA', 'Japon', 'South Korea', 'Allemagne', 'Germany'].map(countryCode)).toEqual(['US', 'US', 'US', 'JP', 'KR', 'DE', 'DE']);
    const all = [...Array.from({ length: 30 }, (_, i) => movie(`a:u${i}`, { title: `U${i}`, countries: ['USA'], watched: true })), ...Array.from({ length: 12 }, (_, i) => movie(`a:j${i}`, { title: `J${i}`, countries: [i % 2 ? 'Japan' : 'Japon'], watched: i < 4 }))];
    const l = buildChallenges(all, [{ item: movie('a:c', { title: 'Saga' }), parts: [movie('a:p1', { watched: true }), movie('a:p2')] }], { movies: 3, year: 2026 });
    expect(l.find((c) => c.id === 'country:JP')).toMatchObject({ seen: 4, goal: 10 });
    expect(l.find((c) => c.id === 'country:US')).toBeUndefined();
    expect(l.find((c) => c.id === 'saga:a:c')).toMatchObject({ seen: 1, goal: 2 });
  });
  it('keeps the last seven days', () => {
    const now = Date.parse('2026-01-10T12:00:00Z');
    expect(newThisWeek([movie('a:1', { dateAdded: '2026-01-02T12:00:00Z' }), movie('a:2', { dateAdded: '2026-01-05T12:00:00Z' }), movie('a:3'), movie('a:4', { dateAdded: '2026-01-09T12:00:00Z' })], now).map((x) => x.id)).toEqual(['a:4', 'a:2']);
  });
});
