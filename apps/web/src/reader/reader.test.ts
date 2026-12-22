import { describe, expect, it } from 'vitest';
import { spreads } from '../lib/pageLayout';
import { findPanels } from './panels';
import { epubIsText, modeOf } from './prefs';

/** Planche dessinée : fond uni et rectangles */
function sheet(w: number, h: number, boxes: [number, number, number, number][], white = true) {
  const px = new Uint8ClampedArray(w * h * 4).fill(white ? 255 : 0);
  for (const [x0, y0, x1, y1] of boxes) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) px.fill((x + y) % 2 ? 90 : 120, (y * w + x) * 4, (y * w + x) * 4 + 3);
  return px;
}
const at = (p: { x: number; y: number }[]) => p.map((c) => `${Math.round(c.x * 10)},${Math.round(c.y * 10)}`);
const GRID: [number, number, number, number][] = [[10, 10, 95, 140], [105, 10, 190, 140], [10, 150, 190, 290]];

describe('cases', () => {
  it('BD : de gauche à droite', () => expect(at(findPanels(sheet(200, 300, GRID), 200, 300, false))).toEqual(['1,0', '5,0', '1,5']));
  it('manga : de droite à gauche', () => expect(at(findPanels(sheet(200, 300, GRID), 200, 300, true))).toEqual(['5,0', '1,0', '1,5']));
  it('gouttières noires', () => expect(findPanels(sheet(200, 300, GRID, false), 200, 300, false)).toHaveLength(3));
  it('colonnes de hauteurs différentes', () =>
    expect(at(findPanels(sheet(200, 300, [[10, 10, 95, 290], [105, 10, 190, 90], [105, 100, 190, 290]]), 200, 300, false))).toEqual(['1,0', '5,0', '5,3']));
  it('dessin pleine page : page entière', () => expect(findPanels(sheet(200, 300, [[0, 0, 200, 300]]), 200, 300, false)).toEqual([{ x: 0, y: 0, w: 1, h: 1 }]));
  it('page vide : page entière', () => expect(findPanels(sheet(200, 300, []), 200, 300, false)).toHaveLength(1));
});

describe('sens de lecture', () => {
  it('le choix de la série passe avant le serveur', () => {
    expect(modeOf({ mode: 'ltr' }, { direction: 'rtl' }, 'ltr')).toBe('ltr');
    expect(modeOf(undefined, { direction: 'rtl' }, 'ltr')).toBe('rtl');
    expect(modeOf(undefined, {}, 'rtl')).toBe('rtl');
  });
  it('double page décalée', () => {
    expect(spreads(5, new Set(), true)).toEqual([[0], [1, 2], [3, 4]]);
    expect(spreads(5, new Set(), true, true)).toEqual([[0, 1], [2, 3], [4]]);
  });
});

describe('EPUB : manga ou roman', () => {
  const css = `<style>${'.kavita p { color: red } '.repeat(40)}</style>`;
  it('une feuille de style longue n’en fait pas un roman', () => expect(epubIsText([1, 2, 3].map((i) => `${css}<div><img src="${i}.jpg"></div>`))).toBe(false));
  it('une page de crédits non plus', () => expect(epubIsText(['<img src="a">', `<p>${'crédits '.repeat(60)}</p>`, '<svg><image href="b"/></svg>'])).toBe(false));
  it('un roman avec couverture', () => expect(epubIsText(['<img src="a">', `<p>${'texte '.repeat(60)}</p>`, `<p>${'texte '.repeat(60)}</p>`])).toBe(true));
});
