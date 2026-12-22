import type { MediaItem } from '@umh/types';
import { listItems, listLibraries, onSourcesChanged } from '../direct/engine';

/**
 * Films et séries de toutes les bibliothèques, lus une fois puis gardés dix minutes en mémoire : recherche en
 * langage simple, choix à deux, résumé de la semaine et défis travaillent sur cette liste.
 */
const PAGE = 500;
const MAX_PER_LIB = 6000;
const TTL = 10 * 60_000;
let memo: { at: number; p: Promise<MediaItem[]> } | null = null;
onSourcesChanged(() => (memo = null));

export function catalog(onProgress?: (n: number) => void): Promise<MediaItem[]> {
  if (memo && Date.now() - memo.at < TTL) return memo.p;
  const p = (async () => {
    const libs = (await listLibraries()).filter((l) => l.type === 'movie' || l.type === 'show');
    let n = 0;
    const lists = await Promise.all(
      libs.map(async (l) => {
        const out: MediaItem[] = [];
        for (let offset = 0; offset < MAX_PER_LIB; ) {
          const r = await listItems(l.provider, l.id, { offset, limit: PAGE, sort: 'title', order: 'asc' }).catch(() => null);
          if (!r || !r.scanned) break;
          out.push(...r.items.filter((i) => i.type === 'movie' || i.type === 'show'));
          offset += r.scanned;
          onProgress?.((n += r.scanned));
          if (offset >= r.total) break;
        }
        return out;
      }),
    );
    // Un titre rangé dans deux bibliothèques du même serveur n'apparaît qu'une fois
    return [...new Map(lists.flat().map((i) => [i.id, i])).values()];
  })();
  memo = { at: Date.now(), p };
  p.catch(() => (memo = null));
  return p;
}
export const forgetCatalog = () => void (memo = null);
