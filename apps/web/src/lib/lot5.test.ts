// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { spreads, trimBox } from './pageLayout';
import { blockEls, guessLang, pieces, rangeOf, spotOf } from './bookText';
import { inside } from './highlights';
import { parseWiki } from './dictionary';
import { heardStore, isSong, noteSong } from './heard';
import { daysText, nextRing } from './alarms';
import { leaving } from './downloadActions';
import { seconds } from '../direct/providers/immich';
import { fileToItem } from '../direct/util';

describe('double page', () => {
  it('keeps the cover and wide plates alone', () => {
    expect(spreads(6, new Set(), true)).toEqual([[0], [1, 2], [3, 4], [5]]);
    expect(spreads(6, new Set([3]), true)).toEqual([[0], [1, 2], [3], [4, 5]]);
    expect(spreads(6, new Set([2]), true)).toEqual([[0], [1], [2], [3, 4], [5]]);
    expect(spreads(2, new Set(), false)).toEqual([[0], [1]]);
  });
});

const page = (w: number, h: number, box: [number, number, number, number], bg = 255) => {
  const px = new Uint8ClampedArray(w * h * 4).fill(bg);
  for (let y = box[1]; y < box[3]; y++) for (let x = box[0]; x < box[2]; x++) px.set([20, 90, 160], (y * w + x) * 4);
  return px;
};
describe('borders', () => {
  it('finds white and black borders, leaves full pages alone', () => {
    const t = trimBox(page(100, 200, [10, 20, 90, 180]), 100, 200)!;
    expect(t.left).toBeCloseTo(9.2, 1);
    expect(t.top).toBeCloseTo(9.2, 1);
    expect(trimBox(page(100, 200, [10, 20, 90, 180], 0), 100, 200)).not.toBeNull();
    expect(trimBox(page(100, 200, [0, 0, 100, 200]), 100, 200)).toBeNull();
    expect(trimBox(page(100, 200, [0, 0, 50, 200]), 100, 200)).toBeNull();
  });
  it('never crops more than a quarter of an almost empty page', () => {
    const t = trimBox(page(100, 200, [4, 98, 52, 102]), 100, 200)!;
    expect(Math.max(t.left, t.right, t.top, t.bottom)).toBeLessThanOrEqual(25);
  });
});

describe('book text', () => {
  const root = document.createElement('article');
  root.innerHTML = '<h1><b>Titre</b></h1><div><p>Il était <i>une</i> fois.</p><p> </p><p>La suite de l’histoire.</p></div>';
  it('lists paragraphs once', () => expect(blockEls(root).map((b) => b.textContent)).toEqual(['Titre', 'Il était une fois.', 'La suite de l’histoire.']));
  it('cuts long paragraphs at sentence ends without losing text', () => {
    const t = Array.from({ length: 80 }, (_, i) => `Phrase numéro ${i} du texte.`).join(' ');
    const p = pieces(t, 300);
    expect(p.every((x) => x.length <= 300 && x.endsWith('.'))).toBe(true);
    expect(p.join(' ')).toBe(t);
    expect(pieces('* * *')).toEqual([]);
    expect(pieces('a'.repeat(1000), 300).join('')).toHaveLength(1000);
  });
  it('guesses the language', () => {
    expect(guessLang('Il était une fois une petite fille qui vivait dans les bois avec sa mère et que tout le monde aimait')).toBe('fr');
    expect(guessLang('It was the best of times and it was the worst of times for all that they had')).toBe('en');
    expect(guessLang('123')).toBeUndefined();
  });
  it('finds a selection again after a reload', () => {
    const b = blockEls(root);
    const i = root.querySelector('i')!.firstChild!;
    const last = b[2].firstChild!;
    const r = rangeOf(b, spotOf(b, i, 0)!, spotOf(b, last, 8)!)!;
    expect(r.toString()).toBe('une fois. La suite');
    const h = { from: { b: 1, o: 9 }, to: { b: 2, o: 8 } } as Parameters<typeof inside>[0];
    expect(inside(h, { b: 1, o: 8 })).toBe(false);
    expect(inside(h, { b: 1, o: 12 })).toBe(true);
    expect(inside(h, { b: 2, o: 9 })).toBe(false);
  });
});

describe('dictionary', () => {
  it('keeps the right language and the definitions only', () => {
    const x = '== Français ==\n=== Étymologie ===\nDu latin.\n\n=== Nom commun ===\nchat \\ʃa\\ masculin\n\nMammifère carnivore.\n\n==== Traductions ====\nAnglais : cat\n\n== Anglais ==\n=== Nom commun ===\nDiscussion.';
    expect(parseWiki(x, 'fr')).toEqual([{ head: 'Nom commun', lines: ['chat \\ʃa\\ masculin', 'Mammifère carnivore.'] }]);
  });
});

describe('radio songs', () => {
  it('ignores station names, slogans and addresses', () => {
    expect(isSong('Daft Punk - One More Time', 'Radio FG')).toBe(true);
    for (const t of ['Radio FG', 'FG', 'www.radiofg.com', 'Publicité', '-', 'https://x.y']) expect(isSong(t, 'Radio FG')).toBe(false);
  });
  it('notes a song once until it plays again later', () => {
    const it0 = { id: 'r:1', provider: 'r', type: 'track' as const, title: 'FIP' };
    expect(noteSong(it0, 'A - Bleu', 1e12)).toBe(true);
    expect(noteSong(it0, 'A – BLEU', 1e12 + 60_000)).toBe(false);
    expect(noteSong(it0, 'B - Vert', 1e12 + 120_000)).toBe(true);
    expect(heardStore.get().map((h) => h.title)).toEqual(['B - Vert', 'A - Bleu']);
  });
});

describe('alarms', () => {
  const now = new Date(2026, 11, 22, 8, 0); // mardi
  it('finds the next ring', () => {
    expect(nextRing({ hour: 7, minute: 30, days: [] }, now)).toEqual(new Date(2026, 11, 23, 7, 30));
    expect(nextRing({ hour: 9, minute: 0, days: [] }, now)).toEqual(new Date(2026, 11, 22, 9, 0));
    expect(nextRing({ hour: 7, minute: 0, days: [2] }, now)).toEqual(new Date(2026, 11, 29, 7, 0));
    expect(nextRing({ hour: 7, minute: 0, days: [6, 0] }, now)).toEqual(new Date(2026, 11, 26, 7, 0));
  });
  it('names the days', () => {
    expect([daysText([]), daysText([5, 4, 3, 2, 1]), daysText([0, 6])].every((x) => x.length > 3)).toBe(true);
    expect(daysText([1, 0]).split(' ')).toHaveLength(2);
  });
});

describe('kept playlists and photos', () => {
  it('only removes songs no other kept playlist needs', () => expect(leaving(['a', 'b', 'c'], ['a'], [['c']])).toEqual(['b']));
  it('reads Immich durations', () => expect([seconds('0:01:02.500'), seconds('0:00:00.00000'), seconds(null)]).toEqual([62.5, undefined, undefined]));
  it('recognises photos in folders', () => {
    expect(fileToItem('x', { name: 'IMG_1.HEIC', path: '/IMG_1.HEIC', isDir: false, size: 1 }).type).toBe('photo');
    expect(fileToItem('x', { name: 'a.jpg', path: '/a.jpg', isDir: true, size: 0 }).type).toBe('folder');
  });
});
