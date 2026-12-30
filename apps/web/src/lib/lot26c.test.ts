// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { addReading, learn, minutesLeft, streak, type Reading } from './reading';
import { byTime, type RowKind } from './homeTime';
import { genresFor, isMixKind, momentsFor } from './mixes';
import { toMarkdown, toReadwise, type Highlight } from './highlights';
import { keyLabel } from './remoteKeys';

const r = (o: Partial<Reading> = {}): Reading => ({ goal: 10, days: {}, cpm: 1000, spp: 30, ...o });

describe('reading goal', () => {
  it('says once that the goal is reached', () => {
    const a = addReading(r({ days: { '2026-01-02': 595 } }), 5, '2026-01-02');
    expect(a.reached).toBe(true);
    expect(addReading(a.next, 5, '2026-01-02').reached).toBe(false);
    expect(addReading(r({ goal: 0 }), 9999, 'x').reached).toBe(false);
  });
  it('counts days in a row, today still open', () => {
    const days = { '2026-02-27': 600, '2026-02-28': 700, '2026-03-01': 60 };
    expect(streak(r({ days }), new Date(2026, 2, 1))).toBe(2);
    expect(streak(r({ days: { ...days, '2026-03-01': 600 } }), new Date(2026, 2, 1))).toBe(3);
    expect(streak(r({ days }), new Date(2026, 2, 3))).toBe(0);
  });
  it('learns slowly and ignores jumps', () => {
    expect(learn(1000, 2000, 250, 4000)).toBe(1150);
    expect(learn(1000, 90000, 250, 4000)).toBe(1000);
    expect(minutesLeft(r(), { chars: 5200 })).toBe(5);
    expect(minutesLeft(r(), { chars: 10 })).toBe(1);
    expect(minutesLeft(r(), { pages: 0 })).toBe(0);
    expect(minutesLeft(r(), { pages: 10 })).toBe(5);
  });
});

it('brings the rows of the moment first and keeps the chosen order', () => {
  const rows = ['continue', 'films', 'mix', 'x', 'pod'].map((key) => ({ key }));
  const kind = (k: string): RowKind => (({ continue: 'resume', films: 'video', mix: 'music', pod: 'spoken' }) as Record<string, RowKind>)[k] ?? 'other';
  expect(byTime(rows, 8, kind).map((x) => x.key)).toEqual(['pod', 'mix', 'continue', 'films', 'x']);
  expect(byTime(rows, 21, kind).map((x) => x.key)).toEqual(['continue', 'films', 'mix', 'x', 'pod']);
  expect(byTime(rows, 14, kind)).toEqual(rows);
});

it('picks genres for a moment', () => {
  expect(genresFor('focus', ['Classique', 'Metal', 'Ambient', 'Bande Originale'])).toEqual(['Classique', 'Ambient', 'Bande Originale']);
  expect(genresFor('sport', ['Rap français', 'Trap', 'Hip-Hop', 'Jazz'])).toEqual(['Rap français', 'Hip-Hop']);
  expect(momentsFor(7)[0]).toBe('morning');
  expect(momentsFor(23)[0]).toBe('evening');
  expect(new Set(momentsFor(12)).size).toBe(5);
  expect(isMixKind('moment-party')).toBe(true);
  expect(isMixKind('moment-x')).toBe(false);
});

it('exports passages by book and chapter, without the erased ones', () => {
  const h = (o: Partial<Highlight>): Highlight => ({ ref: 'a', title: 'Livre', ch: 0, from: { b: 0, o: 0 }, to: { b: 0, o: 5 }, text: 't', color: 'yellow', at: 0, ...o });
  const all = { 1: h({ ch: 1, text: 'deux\nlignes' }), 2: h({ text: 'un "mot"' }), 3: h({ gone: true, text: '' }), 4: h({ ref: 'b', title: 'Autre' }) };
  expect(toMarkdown(all, (n) => `Ch ${n}`, 'a')).toBe('# Livre\n\n## Ch 1\n\n> un "mot"\n\n## Ch 2\n\n> deux\n> lignes\n');
  expect(toMarkdown(all, String).match(/^# /gm)).toHaveLength(2);
  expect(toReadwise(all, 'a').split('\r\n')[1]).toBe('"un ""mot""","Livre","","","","1","1970-01-01 00:00:00"');
});

it('names remote buttons', () => {
  expect(keyLabel('KEYCODE_PROG_RED')).toBe('Rouge');
  expect(keyLabel('KEYCODE_5')).toBe('Touche 5');
  expect(keyLabel('KEYCODE_TV_INPUT')).toBe('tv input');
});
