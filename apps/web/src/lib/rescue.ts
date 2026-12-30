import { splitRef, type MediaItem } from '@umh/types';
import { cachedItem, foldText, getChildren, getItem, getSources, searchSource } from '../direct/engine';
import { resRank } from './dupes';
import { downloadOf } from './downloads';
import { itemKeys, sameTitle } from './watchSync';

/**
 * Serveur en panne ou fichier illisible : le même titre est cherché sur les autres sources, et la lecture continue là-bas.
 */
const SERVERS = new Set(['jellyfin', 'emby', 'plex', 'kodi']);

/** Titres qui viennent d'échouer : deux serveurs malades ne se renvoient pas le film sans fin */
const failed = new Map<string, number>();
const TRY_AGAIN = 10 * 60_000;
export const markFailed = (ref: string): void => void failed.set(ref, Date.now());
const lately = (ref: string) => Date.now() - (failed.get(ref) ?? 0) < TRY_AGAIN;

/** Même série : identifiants d'abord ; sans eux, le nom exact et une année qui ne dit pas le contraire */
export function sameShow(a: MediaItem, b: MediaItem): boolean {
  const ka = itemKeys(a);
  const kb = itemKeys(b);
  if (sameTitle(ka, kb)) return true;
  const ids = (l: string[]) => l.some((k) => !k.startsWith('t:'));
  if (ids(ka) && ids(kb)) return false;
  return foldText(a.title) === foldText(b.title) && (!a.year || !b.year || Math.abs(a.year - b.year) <= 1);
}

async function on(source: string, it: MediaItem, show: MediaItem | undefined): Promise<MediaItem | undefined> {
  if (it.type === 'movie') {
    const keys = itemKeys(it);
    const hits = (await searchSource(source, it.title, 20)).filter((x) => x.type === 'movie' && !lately(x.id) && sameTitle(itemKeys(x), keys));
    return hits.sort((a, b) => resRank(b) - resRank(a))[0];
  }
  if (!show || it.seasonNumber === undefined || it.episodeNumber === undefined) return undefined;
  const other = (await searchSource(source, show.title, 20)).find((x) => x.type === 'show' && sameShow(x, show));
  if (!other) return undefined;
  const kids = await getChildren(other.id);
  const season = kids.find((k) => k.type === 'season' && k.seasonNumber === it.seasonNumber);
  const eps = season ? await getChildren(season.id) : kids;
  return eps.find((e) => e.type === 'episode' && e.seasonNumber === it.seasonNumber && e.episodeNumber === it.episodeNumber && !lately(e.id));
}

/** Le même film ou épisode sur une autre source : la première qui répond. Null si aucune. */
export async function elsewhere(it: MediaItem): Promise<{ item: MediaItem; source: string } | null> {
  if (it.type !== 'movie' && it.type !== 'episode') return null;
  const own = splitRef(it.id).instanceId;
  const others = (await getSources()).filter((s) => s.enabled && s.id !== own && SERVERS.has(s.type));
  if (!others.length) return null;
  let show: MediaItem | undefined;
  if (it.type === 'episode') {
    show = it.seriesId ? cachedItem(it.seriesId) : undefined;
    // Le serveur est peut-être muet : on ne l'attend pas longtemps, le nom de la série suffit
    if (!show && it.seriesId) show = (await Promise.race([getItem(it.seriesId).catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), 3000))])) ?? undefined;
    if (!show && it.seriesTitle) show = { id: '', provider: own, type: 'show', title: it.seriesTitle };
  }
  return new Promise((ok) => {
    let left = others.length;
    const stop = setTimeout(() => ok(null), 25_000);
    const end = (r: { item: MediaItem; source: string } | null) => {
      if (r || --left === 0) {
        clearTimeout(stop);
        ok(r);
      }
    };
    for (const s of others) void on(s.id, it, show).then((item) => end(item ? { item, source: s.name } : null), () => end(null));
  });
}

/** Peut-on chercher ailleurs ? (pas un téléchargement, ni une bande-annonce, ni une chaîne maison) */
export const canRescue = (it: MediaItem): boolean => (it.type === 'movie' || it.type === 'episode') && !it.extra?.trailer && downloadOf(it.id)?.state !== 'done';

/** Attentes entre deux reconnexions d'une chaîne coupée */
export const RETRY_MS = [1000, 2000, 4000, 8000, 15000, 20000, 30000];
