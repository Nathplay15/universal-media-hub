// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { arrange, onAir, type Slot } from './homeTv';

const show = (src: number, n: number): Slot[] => Array.from({ length: n }, (_, i) => ({ ref: `s${src}:${i}`, title: `S${src}`, duration: 100, src }));
it('grille mélangée : épisodes dans l’ordre, séries alternées, toujours la même', () => {
  const g = arrange([show(0, 20), show(1, 20), show(2, 20)], 'mix', 'x');
  expect(g).toHaveLength(60);
  for (const s of [0, 1, 2]) expect(g.filter((x) => x.src === s).map((x) => +x.ref.split(':')[1])).toEqual([...Array(20).keys()]);
  expect(g.filter((x, i) => i && g[i - 1].src === x.src).length).toBeLessThan(6);
  expect(arrange([show(0, 20), show(1, 20), show(2, 20)], 'mix', 'x')).toEqual(g);
  expect(arrange([show(0, 2), show(1, 1)], 'order', 'x').map((x) => x.ref)).toEqual(['s0:0', 's0:1', 's1:0']);
});
it('programme en cours selon l’heure, en boucle', () => {
  const g = show(0, 3);
  expect(onAir(g, 0, 130_000, 3).map((x) => [x.index, x.offset, x.start])).toEqual([[1, 30, 100_000], [2, 0, 200_000], [0, 0, 300_000]]);
  expect(onAir(g, 0, 950_000)[0]).toMatchObject({ index: 0, offset: 50 });
  expect(onAir(g, 1000_000, 0)[0].index).toBe(2);
  expect(onAir([], 0, 5)).toEqual([]);
});
