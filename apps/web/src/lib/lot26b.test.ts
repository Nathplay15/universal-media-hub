// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { MediaItem } from '@umh/types';
import type { GuideProgram } from '../direct/types';
import { choose, matches } from './keywords';
import { evening, filmLike, filmTitle, yearIn } from './tonight';
import { byVotes, toggleVote, toggleWish } from './wishes';
import { before, lastLines, pointOf } from './whereWas';
import { historyStore } from './store';

const H = 3600_000;
const prog = (o: Partial<GuideProgram>): GuideProgram => ({ id: 'x', channel: '1', title: 'T', start: 0, stop: 2 * H, ...o });
const ch = (id: string): MediaItem => ({ id, provider: 's', type: 'channel', title: id });
const ep = (n: number, o: Partial<MediaItem> = {}): MediaItem => ({ id: `e${n}`, provider: 's', type: 'episode', title: `E${n}`, seasonNumber: 2, episodeNumber: n, duration: 1000, ...o });

describe('recordings by keyword', () => {
  it('matches whole words, in summaries only when asked', () => {
    expect(matches({ word: 'OM', desc: false }, prog({ title: 'Comme par magie' }))).toBe(false);
    expect(matches({ word: 'louis de funes', desc: false }, prog({ title: 'La grande vadrouille', desc: 'Avec Louis de Funès.' }))).toBe(false);
    expect(matches({ word: 'louis de funes', desc: true }, prog({ title: 'La grande vadrouille', desc: 'Avec Louis de Funès.' }))).toBe(true);
    expect(matches({ word: '!', desc: true }, prog({}))).toBe(false);
  });
  it('takes each show once: not twice on two channels, no rerun, nothing already planned', () => {
    const a = { channel: ch('a'), program: prog({ title: 'Volley', desc: 'Finale', start: 0 }) };
    const b = { channel: ch('b'), program: prog({ title: 'Volley', desc: 'Finale en direct', start: 5 * 60_000 }) };
    const rerun = { channel: ch('a'), program: prog({ title: 'Volley', desc: 'Finale', start: 30 * H }) };
    const other = { channel: ch('a'), program: prog({ title: 'Volley', desc: 'Demi-finale', start: 50 * H }) };
    expect(choose({ had: [] }, [other, rerun, b, a])).toEqual([a, other]);
    expect(choose({ had: ['volley|Finale'] }, [a, other])).toEqual([other]);
  });
});

describe('movies tonight', () => {
  it('tells a movie from a show', () => {
    expect(filmLike(prog({ category: 'Film policier' }))).toBe('sure');
    expect(filmLike(prog({ category: 'Cinéma', stop: 1.2 * H }))).toBe('sure');
    expect(filmLike(prog({ category: 'Série policière' }))).toBeUndefined();
    expect(filmLike(prog({}))).toBe('maybe');
    expect(filmLike(prog({ title: 'Lost S01E02' }))).toBeUndefined();
    expect(filmLike(prog({ stop: 0.7 * H, category: 'Film' }))).toBeUndefined();
  });
  it('reads the year and the clean title', () => {
    expect(yearIn(prog({ title: 'Alien (1979)', desc: 'Remake de 2020' }))).toBe(1979);
    expect(yearIn(prog({ desc: 'Film de Ridley Scott, 1979. En 2122…' }))).toBe(1979);
    expect(filmTitle('Film : Alien (1979)')).toBe('Alien');
    expect(filmTitle('(2012)')).toBe('(2012)');
  });
  it('covers the evening, even after midnight', () => {
    const at = (d: number, h: number) => new Date(2026, 2, d, h).getTime();
    expect(evening(at(10, 12))).toEqual([at(10, 18), at(11, 1)]);
    expect(evening(at(10, 21))).toEqual([at(10, 21), at(11, 1)]);
    expect(evening(at(11, 0))).toEqual([at(11, 0), at(11, 1)]);
  });
});

describe('family wishes', () => {
  const m = (id: string, title: string): MediaItem => ({ id, provider: 's', type: 'movie', title, year: 2000 });
  it('one wish per title, votes from everyone', () => {
    let l = toggleWish([], m('a:1', 'Été'), 'papa', 1);
    l = toggleWish(l, m('b:9', 'ete'), 'lea', 2);
    expect(l).toHaveLength(1);
    expect(l[0].votes).toEqual(['papa', 'lea']);
    l = toggleWish(l, m('a:2', 'B'), 'lea', 3);
    expect(byVotes(l).map((w) => w.item.title)).toEqual(['Été', 'B']);
    l = toggleVote(l, l[0].key, 'lea');
    expect(l[0].votes).toEqual(['papa']);
    expect(toggleWish(l, m('a:1', 'Été'), 'papa')).toHaveLength(1);
  });
});

describe('where was I', () => {
  it('stops exactly where the person stopped', () => {
    const cues = [10, 100, 200, 299, 301].map((s) => ({ start: s, end: s + 2, text: `l${s}` }));
    expect(lastLines(cues, 301.2).map((c) => c.text)).toEqual(['l100', 'l200', 'l299']);
  });
  it('trusts the device, unless the server went further', () => {
    const h = (position: number) => historyStore.set({ e3: { ref: 'e3', item: ep(3), position, duration: 1000, updatedAt: '2026-01-01T00:00:00Z', plays: 1, watchedSeconds: 1 } });
    h(412);
    expect(pointOf(ep(3, { progress: 0.4 })).at).toBe(412);
    expect(pointOf(ep(3, { progress: 0.8 })).at).toBe(800);
    expect(pointOf(ep(3, { progress: 0.99 })).at).toBe(0);
  });
  it('never tells an episode that was not watched', async () => {
    const l = [ep(1, { watched: true }), ep(2, { watched: true }), ep(3), ep(4, { watched: true })];
    expect((await before(l[2], [], l)).map((e) => e.id)).toEqual(['e1', 'e2']);
  });
});
