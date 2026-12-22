import type { MediaItem } from '@umh/types';
import { fetchJson } from '../direct/http';
import { setFavorite } from '../direct/engine';
import { blobSource, openZip } from './bookFile';
import { parseCsv } from './playlistFile';
import { applyRatings } from './ratings';
import { settingsStore, isFavorite } from './store';
import { catalog, itemKeys, titleKeys, WatchIndex, type Collected } from './watchSync';
import { tr } from '../i18n';

/**
 * Export Letterboxd (Settings → Data → Export) : l'archive ZIP entière, ou un de ses fichiers CSV.
 * Films vus, notes et liste « à voir ». Letterboxd n'ouvre pas son API au public : c'est la voie prévue.
 */
interface Film { title: string; year?: number; rating?: number; at: number }
export interface Letterboxd { seen: Film[]; later: Film[] }

/** Un CSV de l'export : [films, avec notes éventuelles] */
export function readLetterboxd(text: string): Film[] {
  const [head, ...rows] = parseCsv(text);
  const col = (n: string) => (head ?? []).findIndex((h) => h.replace(/^\uFEFF/, '').trim().toLowerCase() === n);
  const [name, year, rating, date, watched] = ['name', 'year', 'rating', 'date', 'watched date'].map(col);
  if (name < 0 || year < 0) throw new Error(tr("Ce n'est pas un export Letterboxd"));
  return rows.filter((r) => r[name]?.trim()).map((r) => ({
    title: r[name].trim(),
    year: Number(r[year]) || undefined,
    rating: rating >= 0 && Number(r[rating]) > 0 ? Math.round(Number(r[rating]) * 2) : undefined,
    at: Date.parse(r[watched] || r[date] || '') || Date.now(),
  }));
}

export async function openLetterboxd(files: File[]): Promise<Letterboxd> {
  const texts: [string, string][] = [];
  for (const f of files) {
    if (/\.zip$/i.test(f.name)) {
      const z = await openZip(blobSource(f));
      // Seulement la racine de l'archive : « deleted » et « orphaned » contiennent ce qui a été effacé
      for (const n of z.names.filter((x) => /^(watched|diary|ratings|watchlist)\.csv$/i.test(x))) texts.push([n, new TextDecoder().decode(await z.data(n))]);
    } else texts.push([f.name, await f.text()]);
  }
  const out: Letterboxd = { seen: [], later: [] };
  for (const [n, t] of texts) (/watchlist/i.test(n) ? out.later : out.seen).push(...readLetterboxd(t));
  if (!out.seen.length && !out.later.length) throw new Error(tr("Aucun film dans ce fichier"));
  // Le même film est dans plusieurs fichiers : une seule fois, avec la note et la date les plus récentes
  const one = new Map<string, Film>();
  for (const f of out.seen.sort((a, b) => a.at - b.at)) {
    const k = `${f.title}|${f.year}`;
    one.set(k, { ...f, rating: f.rating ?? one.get(k)?.rating });
  }
  return { seen: [...one.values()], later: out.later };
}

/** Letterboxd donne le titre anglais ou d'origine : avec une clé TMDB, l'identifiant du film règle la question */
async function tmdbId(f: Film): Promise<number | undefined> {
  const key = settingsStore.get().tmdbKey?.trim();
  if (!key) return undefined;
  const bearer = key.length > 40;
  const u = `https://api.themoviedb.org/3/search/movie?query=${encodeURIComponent(f.title)}${f.year ? `&year=${f.year}` : ''}${bearer ? '' : `&api_key=${key}`}`;
  const r = await fetchJson<{ results?: { id: number }[] }>(u, { headers: bearer ? { Authorization: `Bearer ${key}` } : {}, timeoutMs: 15000 }).catch(() => null);
  return r?.results?.[0]?.id;
}

/** Films reconnus par le titre ; ceux qu'on ne trouve pas sur le serveur passent par TMDB */
export async function letterboxdSeen(l: Letterboxd, server: string | null, onProgress: (done: number, total: number) => void, signal: AbortSignal): Promise<{ seen: Collected; later: number }> {
  const items = server ? (await catalog([server], signal)).movies : [];
  const here = new WatchIndex();
  for (const m of items) here.addMovie(itemKeys(m));
  const index = new WatchIndex();
  const movies: Collected['movies'] = [];
  const wanted = new WatchIndex();
  const todo = [...l.seen.map((f) => ({ f, later: false })), ...l.later.map((f) => ({ f, later: true }))];
  let next = 0;
  let done = 0;
  await Promise.all(Array.from({ length: 5 }, async () => {
    while (next < todo.length && !signal.aborted) {
      const { f, later } = todo[next++];
      let keys = titleKeys({ title: f.title, year: f.year });
      if (!here.hasMovie(keys)) {
        const tmdb = await tmdbId(f);
        if (tmdb) keys = titleKeys({ title: f.title, year: f.year, tmdb });
      }
      onProgress(++done, todo.length);
      if (!keys.length) continue;
      if (later) {
        wanted.addMovie(keys);
        continue;
      }
      index.addMovie(keys);
      const id = keys.find((k) => k.startsWith('tmdb:'))?.slice(5);
      movies.push({ keys, item: { id: `letterboxd:${keys[0]}`, provider: 'letterboxd', type: 'movie', title: f.title, year: f.year, extra: { watchedAt: new Date(f.at).toISOString(), ...(id ? { tmdbId: id } : {}) } } as MediaItem });
      if (f.rating) applyRatings([{ type: 'movie', keys, n: f.rating, at: f.at }]);
    }
  }));
  let added = 0;
  if (!signal.aborted) for (const m of items) {
    if (!wanted.hasMovie(itemKeys(m)) || m.watched || isFavorite(m.id)) continue;
    await setFavorite(m, true, { fromSync: true }).catch(() => {});
    added++;
  }
  // Une note posée sous le titre vaut aussi pour les identifiants du serveur
  return { seen: { index, movies, episodes: [], failed: 0 }, later: added };
}
