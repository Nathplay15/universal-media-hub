import type { MediaItem } from '@umh/types';
import { httpText } from '../direct/http';
import { settingsStore } from './store';
import { tr } from '../i18n';

/**
 * Notes IMDb, Rotten Tomatoes et Metacritic via OMDb (clé personnelle gratuite : 1 000 requêtes par jour).
 * Résultats gardés 7 jours sur l'appareil pour ne pas user la clé.
 */
export interface OmdbRatings {
  imdb?: string;
  imdbVotes?: string;
  rt?: string;
  meta?: string;
  imdbId?: string;
}

const KEY = 'umh_omdb_cache';
const TTL = 7 * 86400_000;
const mem = new Map<string, Promise<OmdbRatings | null>>();

export const omdbEnabled = () => !!settingsStore.get().omdbKey?.trim();

function readCache(): Record<string, { at: number; r: OmdbRatings | null }> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    return {};
  }
}

/** Réponse OMDb → notes affichables (« N/A » ignoré) */
export function parseOmdb(j: { Response?: string; imdbRating?: string; imdbVotes?: string; imdbID?: string; Metascore?: string; Ratings?: { Source: string; Value: string }[] }): OmdbRatings | null {
  if (j.Response !== 'True') return null;
  const ok = (v?: string) => (v && v !== 'N/A' ? v : undefined);
  const rt = j.Ratings?.find((r) => r.Source === 'Rotten Tomatoes')?.Value;
  const out: OmdbRatings = { imdb: ok(j.imdbRating), imdbVotes: ok(j.imdbVotes), rt: ok(rt), meta: ok(j.Metascore), imdbId: ok(j.imdbID) };
  return out.imdb || out.rt || out.meta ? out : null;
}

async function query(q: string): Promise<OmdbRatings | null> {
  const key = settingsStore.get().omdbKey.trim();
  const r = await httpText(`https://www.omdbapi.com/?apikey=${encodeURIComponent(key)}&${q}`, { timeoutMs: 12000 });
  if (r.status === 401) throw new Error(tr("Clé OMDb refusée"));
  if (!r.ok) throw new Error(tr("OMDb : erreur HTTP {0}", [r.status]));
  return parseOmdb(JSON.parse(r.text));
}

export async function testOmdbKey(): Promise<void> {
  const r = await query('i=tt0111161');
  if (!r) throw new Error(tr("Clé OMDb refusée"));
}

/** Notes d'un film ou d'une série (par identifiant IMDb, sinon titre + année) */
export function omdbRatings(it: MediaItem): Promise<OmdbRatings | null> {
  if (!omdbEnabled() || (it.type !== 'movie' && it.type !== 'show')) return Promise.resolve(null);
  const imdb = typeof it.extra?.imdbId === 'string' ? it.extra.imdbId : '';
  const q = imdb ? `i=${encodeURIComponent(imdb)}` : `t=${encodeURIComponent(it.originalTitle ?? it.title)}${it.year ? `&y=${it.year}` : ''}&type=${it.type === 'show' ? 'series' : 'movie'}`;
  let p = mem.get(q);
  if (!p) {
    const c = readCache()[q];
    p =
      c && Date.now() - c.at < TTL
        ? Promise.resolve(c.r)
        : query(q)
            .then((r) => {
              const all = readCache();
              // On ne garde que les 400 plus récents
              const entries = Object.entries({ ...all, [q]: { at: Date.now(), r } }).sort((a, b) => b[1].at - a[1].at).slice(0, 400);
              localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(entries)));
              return r;
            })
            .catch(() => null);
    mem.set(q, p);
  }
  return p;
}
