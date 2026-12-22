import { describe, expect, it } from 'vitest';
import type { MediaItem } from '@umh/types';
import { pickForTime, tonightPick } from './discover';

const m = (id: string, min: number, extra: Partial<MediaItem> = {}): MediaItem => ({ id, provider: 'p', type: 'movie', title: id, duration: min * 60, ...extra });

describe('découverte', () => {
  it('J\'ai 90 minutes : films qui tiennent, ni trop longs ni trop courts', () => {
    const r = pickForTime(90, [m('long', 130), m('ok', 88), m('court', 30), m('vu', 85, { watched: true })], [m('ep', 40, { type: 'episode' })]);
    expect(r.map((x) => x.id)).toEqual(['ok']);
    const r2 = pickForTime(60, [m('ok', 55), m('long', 100)], [m('ep', 40, { type: 'episode' })]);
    expect(r2.map((x) => x.id)).toEqual(['ep', 'ok']);
  });
  it('Ce soir : programme de début de soirée, sinon celui en cours', () => {
    const day = new Date(2026, 11, 22);
    const at = (h: number, mi = 0) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, mi).getTime();
    const progs = [
      { id: '1', channel: 'c', title: 'JT', start: at(20), stop: at(20, 45) },
      { id: '2', channel: 'c', title: 'Film', start: at(21, 5), stop: at(23) },
    ];
    expect(tonightPick(progs, at(18))?.title).toBe('Film');
    expect(tonightPick(progs, at(22))?.title).toBe('Film');
    expect(tonightPick([progs[0]], at(20, 10))?.title).toBe('JT');
    expect(tonightPick([progs[0]], at(23))).toBeUndefined();
  });
});
