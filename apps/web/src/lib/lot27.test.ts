// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import type { MediaItem } from '@umh/types';
import { canMarathon, marathonAfter, marathonStore, mealSpot, planOf, takeBreak, toTitle } from './marathon';
import { monthOf } from './monthCard';
import { pickRandom } from './randomEpisode';
import { bestMatch } from './voice';

const it_ = (id: string, p: Partial<MediaItem> = {}): MediaItem => ({ id, provider: 'a', type: 'episode', title: id, ...p }) as MediaItem;
const at = (h: number, m = 0) => new Date(2026, 5, 10, h, m).getTime();

describe('marathon', () => {
  beforeEach(() => marathonStore.set(null));
  const two = { duration: 7200 };
  it('heures et pauses', () => {
    const p = planOf([two, two, two], at(14), 10, 1, 45);
    expect(p[0]).toEqual({ start: at(14), end: at(16), pause: 10 });
    expect(p[1]).toEqual({ start: at(16, 10), end: at(18, 10), pause: 45 });
    expect(p[2]).toEqual({ start: at(18, 55), end: at(20, 55), pause: 0 });
  });
  it('le repas tombe à midi ou le soir, jamais après le dernier', () => {
    expect(mealSpot([two, two, two], at(14, 30), 10)).toBe(1);
    expect(mealSpot([two, two], at(10), 10)).toBe(0);
    expect(mealSpot([two, two], at(14), 10)).toBe(-1);
    expect(mealSpot([two], at(11), 10)).toBe(-1);
  });
  it("s'enchaîne, puis s'efface à la fin", () => {
    marathonStore.set({ title: 'x', list: ['a', 'b', 'c'].map((r) => ({ ref: r, title: r, duration: 100 })), gap: 10, mealAfter: 1, meal: 45, at: 0 });
    expect(marathonAfter('a')?.ref).toBe('b');
    expect(marathonAfter('z')).toBeNull();
    expect(takeBreak('a', 1000)).toBe(true);
    expect(marathonStore.get()).toMatchObject({ at: 1, until: 601_000 });
    expect(takeBreak('b', 0)).toBe(true);
    expect(marathonStore.get()!.until).toBe(45 * 60_000);
    expect(takeBreak('c')).toBe(false);
    expect(marathonStore.get()).toBeNull();
  });
  it('durée inconnue : une durée plausible', () => {
    expect(toTitle(it_('m', { type: 'movie' })).duration).toBe(6600);
    expect(canMarathon(it_('s', { type: 'show' }))).toBe(false);
  });
});

describe('épisode au hasard', () => {
  const now = Date.now();
  const eps = [it_('s0', { seasonNumber: 0 }), it_('a', { seasonNumber: 1 }), it_('b', { seasonNumber: 1 }), it_('c', { seasonNumber: 2 })];
  it("ni l'épisode en cours, ni un bonus, ni un épisode vu récemment", () => {
    for (let r = 0; r < 1; r += 0.09) expect(pickRandom(eps, 'a', (id) => (id === 'b' ? now - 1000 : 0), now, () => r)?.id).toBe('c');
  });
  it('tout vu récemment : il y en a quand même un', () => expect(pickRandom(eps, 'a', () => now, now, () => 0)?.id).toBe('b'));
  it('un seul épisode, déjà en cours : rien', () => expect(pickRandom([eps[1]], 'a', () => 0)).toBeNull());
});

describe('titre dit à la voix', () => {
  const items = [it_('1', { type: 'movie', title: 'Arte, une histoire' }), it_('2', { type: 'channel', title: 'Arte HD' }), it_('3', { type: 'show', title: 'Le Bureau des Légendes' }), it_('4', { type: 'channel', title: 'TF1 FHD' }), it_('5', { type: 'channel', title: 'TF1 Séries Films' })];
  it.each([['arte', '2'], ['tf1', '4'], ['bureau des legendes', '3'], ['tf1 séries', '5']])('%s', (w, id) => expect(bestMatch(items, w)?.id).toBe(id));
  it('aucun assez proche', () => expect(bestMatch(items, 'canal')).toBeNull());
});

describe('bilan du mois', () => {
  it('ne compte que le mois demandé', () => {
    const e = (id: string, d: string, watched: boolean, p: Partial<MediaItem>) => ({ item: it_(id, p), position: 1, duration: 2, watched, updatedAt: new Date(d).toISOString() });
    const h = { m: e('m', '2026-05-12T12:00', true, { type: 'movie', poster: 'p' }), e1: e('e1', '2026-05-13T12:00', true, { seriesTitle: 'Dark' }), n: e('n', '2026-05-14T12:00', false, { type: 'movie' }), t: e('t', '2026-05-14T12:00', false, { type: 'track', artist: 'Air' }), o: e('o', '2026-06-01T12:00', true, { type: 'movie' }) };
    const m = monthOf({ '2026-05-12': { video: 3600 }, '2026-05-14': { music: 60 }, '2026-06-01': { video: 999 } }, h as never, 2026, 4);
    expect(m).toMatchObject({ secs: 3660, active: 2, movies: 1, episodes: 1, tracks: 1, show: 'Dark', artist: 'Air', posters: ['p'] });
  });
  it('janvier moins un : décembre', () => expect(monthOf({ '2025-12-31': { video: 5 } }, {}, 2026, -1).secs).toBe(5));
});
