import type { MediaItem } from '@umh/types';
import { itemKeys, sameTitle } from './watchSync';

/**
 * Un même film (ou une même série) présent plusieurs fois : sur plusieurs serveurs, ou en deux fichiers.
 * Une seule affiche reste dans les listes ; les autres versions se choisissent sur la fiche.
 */
const RES: Record<string, number> = { '4K': 5, '2160p': 5, '1440p': 4, '1080p': 3, '720p': 2, '576p': 1, '480p': 1 };
export const resRank = (it: MediaItem): number => RES[it.mediaInfo?.resolution ?? ''] ?? 0;

const groupable = (it: MediaItem) => it.type === 'movie' || it.type === 'show';

interface Group {
  members: string[][];
  list: MediaItem[];
}

export function groupVersions(items: MediaItem[]): MediaItem[] {
  const byKey = new Map<string, Group[]>();
  const order: (Group | MediaItem)[] = [];
  for (const it of items) {
    if (!groupable(it)) {
      order.push(it);
      continue;
    }
    // Un film et une série du même nom ne se mélangent pas
    const keys = itemKeys(it);
    const near = keys.flatMap((k) => byKey.get(`${it.type}/${k}`) ?? []);
    // Même titre que chacune des versions déjà réunies : deux homonymes ne se rejoignent pas par une fiche sans identifiant
    let g = near.find((x) => x.members.every((m) => sameTitle(keys, m)));
    if (!g) {
      g = { members: [], list: [] };
      order.push(g);
    }
    if (g.list.some((x) => x.id === it.id)) continue;
    g.list.push(it);
    g.members.push(keys);
    for (const k of keys) {
      const l = byKey.get(`${it.type}/${k}`) ?? [];
      if (!l.includes(g)) byKey.set(`${it.type}/${k}`, [...l, g]);
    }
  }
  return order.map((x) => {
    if (!('list' in x)) return x;
    if (x.list.length === 1) return x.list[0];
    // La version commencée passe d'abord, sinon la meilleure image ; à égalité, l'ordre des sources
    const best = [...x.list].sort((a, b) => Number(!!b.progress) - Number(!!a.progress) || resRank(b) - resRank(a))[0];
    return { ...best, watched: best.watched || x.list.some((v) => v.watched), extra: { ...best.extra, versions: x.list.map((v) => v.id) } };
  });
}

/** Autres versions d'un titre dans toutes les sources (la version ouverte comprise, la meilleure image d'abord) */
export async function findVersions(it: MediaItem): Promise<MediaItem[]> {
  if (!groupable(it)) return [];
  const { search } = await import('../direct/engine');
  const keys = itemKeys(it);
  const hits = (await search(it.title, 30)).filter((x) => x.type === it.type && x.id !== it.id && sameTitle(itemKeys(x), keys));
  if (!hits.length) return [];
  return [it, ...hits].sort((a, b) => resRank(b) - resRank(a));
}
