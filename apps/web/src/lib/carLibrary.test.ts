// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';

vi.mock('../direct/engine', () => ({}));
import { carTracks, carTree } from './carLibrary';
import type { MediaItem } from '@umh/types';

const it_ = (id: string, x: Partial<MediaItem> = {}) => ({ id, provider: 'j', type: 'track', title: id, ...x }) as MediaItem;

it('numérote les titres lisibles sans trou et écarte le reste', async () => {
  const l = await carTracks('al0', [it_('a'), it_('film', { type: 'movie' }), it_('panne'), it_('blob'), it_('b')], async (i) => {
    if (i.id === 'panne') throw new Error('x');
    return { url: i.id === 'blob' ? 'blob:x' : `http://s/${i.id}`, hls: i.id === 'b' };
  });
  expect(l.map((x) => [x.id, x.ref, x.hls])).toEqual([['al0#0', 'a', undefined], ['al0#1', 'b', true]]);
});

it("retire les dossiers vides de l'arbre", () => {
  const t = { id: 'al1#0', title: 't', url: 'http://s' };
  const node = (id: string) => ({ id, title: id, folder: true });
  const tree = carTree([
    { id: 'recent', title: 'R', tracks: [] },
    { id: 'albums', title: 'A', folders: [{ node: node('al0'), tracks: [] }, { node: node('al1'), tracks: [t] }] },
    { id: 'podcasts', title: 'P', folders: [{ node: node('po0'), tracks: [] }] },
  ]);
  expect(Object.keys(tree)).toEqual(['root', 'albums', 'al1']);
  expect(tree.root.map((x) => x.id)).toEqual(['albums']);
  expect(tree.albums.map((x) => x.id)).toEqual(['al1']);
});
