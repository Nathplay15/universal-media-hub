import type { MediaItem } from '@umh/types';
import { getChildren, getSources, listItems, listLibraries, providerErrors, setWatched } from '../direct/engine';
import { tr } from '../i18n';

/**
 * Comparaison de ce qui est « vu » entre deux endroits (Trakt ↔ serveurs, ou un serveur vers un autre).
 * Un titre est reconnu par ses identifiants TMDB / IMDb / TVDB, sinon par son titre et son année.
 */

export interface TitleIds {
  title?: string;
  /** Titre d'origine : beaucoup de listes n'ont que lui */
  original?: string;
  year?: number;
  tmdb?: number | string | null;
  imdb?: string | null;
  tvdb?: number | string | null;
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Clés d'un titre, de la plus sûre à la moins sûre. Sans année, le titre seul ne suffit pas (homonymes). */
export function titleKeys(t: TitleIds): string[] {
  const out: string[] = [];
  if (t.tmdb) out.push(`tmdb:${t.tmdb}`);
  if (t.imdb) out.push(`imdb:${t.imdb}`);
  if (t.tvdb) out.push(`tvdb:${t.tvdb}`);
  for (const n of new Set([t.title, t.original])) if (n && t.year && norm(n)) out.push(`t:${norm(n)}|${t.year}`);
  return out;
}

export const itemKeys = (it: MediaItem): string[] =>
  titleKeys({ title: it.title, original: it.originalTitle, year: it.year, tmdb: it.extra?.tmdbId as string, imdb: it.extra?.imdbId as string, tvdb: it.extra?.tvdbId as string });

/**
 * Deux titres sont le même si un identifiant est commun. Quand les deux ont un identifiant de même nature
 * mais différent, le titre et l'année ne suffisent plus (deux films du même nom la même année).
 */
export function sameTitle(a: string[], b: string[]): boolean {
  const kind = (k: string) => k.slice(0, k.indexOf(':'));
  let conflict = false;
  for (const x of a) {
    if (x.startsWith('t:')) continue;
    if (b.includes(x)) return true;
    if (b.some((y) => kind(y) === kind(x))) conflict = true;
  }
  return !conflict && a.some((x) => x.startsWith('t:') && b.includes(x));
}

interface Entry<T> {
  keys: string[];
  v: T;
}

/** Ce qui est vu : films, et pour chaque série les épisodes « saison:épisode » */
export class WatchIndex {
  private movies = new Map<string, Entry<true>[]>();
  private shows = new Map<string, Entry<Set<string>>[]>();
  movieCount = 0;
  episodeCount = 0;

  private find<T>(m: Map<string, Entry<T>[]>, keys: string[]): Entry<T> | undefined {
    for (const k of keys) {
      const hit = m.get(k)?.find((e) => sameTitle(keys, e.keys));
      if (hit) return hit;
    }
    return undefined;
  }
  private put<T>(m: Map<string, Entry<T>[]>, e: Entry<T>): void {
    for (const k of e.keys) m.set(k, [...(m.get(k) ?? []), e]);
  }

  addMovie(keys: string[]): void {
    if (!keys.length || this.hasMovie(keys)) return;
    this.put(this.movies, { keys, v: true });
    this.movieCount++;
  }
  hasMovie(keys: string[]): boolean {
    return !!this.find(this.movies, keys);
  }
  addEpisode(showKeys: string[], season: number, episode: number): void {
    if (!showKeys.length) return;
    let e = this.find(this.shows, showKeys);
    if (!e) {
      e = { keys: showKeys, v: new Set() };
      this.put(this.shows, e);
    }
    const k = `${season}:${episode}`;
    if (!e.v.has(k)) {
      e.v.add(k);
      this.episodeCount++;
    }
  }
  episodes(showKeys: string[]): Set<string> | undefined {
    return this.find(this.shows, showKeys)?.v;
  }
}

export interface WatchedMovie {
  item: MediaItem;
  keys: string[];
}
export interface WatchedEpisode {
  item: MediaItem;
  show: MediaItem;
  showKeys: string[];
}

export interface SyncProgress {
  /** Titres examinés */
  done: number;
  total: number;
  label?: string;
}
export type OnProgress = (p: SyncProgress) => void;

const VIDEO_SOURCES = new Set(['jellyfin', 'emby', 'plex', 'kodi']);

/** Sources qui savent garder « vu / non vu » */
export async function syncableSources(): Promise<{ id: string; name: string }[]> {
  return (await getSources()).filter((s) => s.enabled && VIDEO_SOURCES.has(s.type)).map((s) => ({ id: s.id, name: s.name }));
}

async function pool<T>(list: T[], n: number, signal: AbortSignal | undefined, f: (x: T) => Promise<void>): Promise<void> {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, list.length) }, async () => {
      while (i < list.length && !signal?.aborted) await f(list[i++]);
    }),
  );
}

/** Tous les films et séries des sources données */
export async function catalog(ids: string[], signal?: AbortSignal): Promise<{ movies: MediaItem[]; shows: MediaItem[] }> {
  const all = await listLibraries(true);
  // Serveur éteint : une erreur claire plutôt que « 0 titre »
  for (const id of ids) if (!all.some((l) => l.provider === id)) throw new Error(providerErrors.get(id) ?? tr("Serveur injoignable ou sans bibliothèque"));
  const libs = all.filter((l) => ids.includes(l.provider) && (l.type === 'movie' || l.type === 'show'));
  const movies = new Map<string, MediaItem>();
  const shows = new Map<string, MediaItem>();
  for (const l of libs) {
    for (let offset = 0; !signal?.aborted; ) {
      const r = await listItems(l.provider, l.id, { offset, limit: 200, sort: 'title' });
      for (const it of r.items) {
        if (it.type === 'movie') movies.set(it.id, it);
        else if (it.type === 'show') shows.set(it.id, it);
      }
      offset += r.scanned;
      if (!r.scanned || offset >= r.total) break;
    }
  }
  return { movies: [...movies.values()], shows: [...shows.values()] };
}

export async function showEpisodes(show: MediaItem): Promise<MediaItem[]> {
  const kids = await getChildren(show.id);
  const out = kids.filter((k) => k.type === 'episode');
  for (const s of kids) if (s.type === 'season') out.push(...(await getChildren(s.id)).filter((k) => k.type === 'episode'));
  return out;
}

/**
 * Une série où rien n'est vu n'a pas besoin d'être ouverte. `childCount` ne convient pas ici : selon le serveur
 * c'est un nombre de saisons ; `extra.episodeCount` est toujours un nombre d'épisodes.
 */
export function maybeStarted(s: MediaItem): boolean {
  const n = s.extra?.episodeCount;
  return !!s.watched || !!s.progress || typeof n !== 'number' || s.unplayedCount === undefined || s.unplayedCount < n;
}

export interface Collected {
  index: WatchIndex;
  movies: WatchedMovie[];
  episodes: WatchedEpisode[];
  /** Séries illisibles (serveur qui répond mal) */
  failed: number;
}

/** Ce qui est vu dans ces sources */
export async function collectWatched(ids: string[], onProgress?: OnProgress, signal?: AbortSignal): Promise<Collected> {
  const { movies, shows } = await catalog(ids, signal);
  const index = new WatchIndex();
  const outM: WatchedMovie[] = [];
  const outE: WatchedEpisode[] = [];
  let failed = 0;
  for (const m of movies) {
    if (!m.watched) continue;
    const keys = itemKeys(m);
    index.addMovie(keys);
    outM.push({ item: m, keys });
  }
  const todo = shows.filter(maybeStarted);
  let done = 0;
  await pool(todo, 4, signal, async (s) => {
    const showKeys = itemKeys(s);
    try {
      for (const e of await showEpisodes(s)) {
        if (!e.watched || e.seasonNumber === undefined || e.episodeNumber === undefined) continue;
        index.addEpisode(showKeys, e.seasonNumber, e.episodeNumber);
        outE.push({ item: e, show: s, showKeys });
      }
    } catch {
      failed++;
    }
    onProgress?.({ done: ++done, total: todo.length, label: s.title });
  });
  return { index, movies: outM, episodes: outE, failed };
}

export interface ApplyResult {
  movies: number;
  episodes: number;
  failed: number;
}

/** Marque « vu » dans ces sources tout ce que l'index connaît (ne remet jamais rien en « non vu ») */
export async function applyWatched(index: WatchIndex, ids: string[], onProgress?: OnProgress, signal?: AbortSignal): Promise<ApplyResult> {
  const { movies, shows } = await catalog(ids, signal);
  const r: ApplyResult = { movies: 0, episodes: 0, failed: 0 };
  const mt = movies.filter((m) => !m.watched && index.hasMovie(itemKeys(m)));
  const st = shows.filter((s) => s.unplayedCount !== 0 && index.episodes(itemKeys(s)));
  const total = mt.length + st.length;
  let done = 0;
  await pool(mt, 4, signal, async (m) => {
    try {
      await setWatched(m, true, { fromSync: true });
      r.movies++;
    } catch {
      r.failed++;
    }
    onProgress?.({ done: ++done, total, label: m.title });
  });
  await pool(st, 3, signal, async (s) => {
    const seen = index.episodes(itemKeys(s))!;
    try {
      for (const e of await showEpisodes(s)) {
        if (signal?.aborted) return;
        if (e.watched || !seen.has(`${e.seasonNumber}:${e.episodeNumber}`)) continue;
        try {
          await setWatched(e, true, { fromSync: true });
          r.episodes++;
        } catch {
          r.failed++;
        }
      }
    } catch {
      r.failed++;
    }
    onProgress?.({ done: ++done, total, label: s.title });
  });
  return r;
}

/** Copie l'historique « vu » d'une source vers une autre (nouveau serveur, passage de Plex à Jellyfin…) */
export async function copyWatched(from: string, to: string, onProgress?: OnProgress, signal?: AbortSignal): Promise<ApplyResult> {
  const c = await collectWatched([from], onProgress, signal);
  if (signal?.aborted) return { movies: 0, episodes: 0, failed: 0 };
  const r = await applyWatched(c.index, [to], onProgress, signal);
  return { ...r, failed: r.failed + c.failed };
}
