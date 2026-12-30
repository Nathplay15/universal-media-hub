import type { MediaItem } from '@umh/types';
import { httpText } from '../direct/http';
import { settingsStore } from './store';
import { langCode, locale, tr } from '../i18n';

/**
 * Enrichissement des fiches via TMDB (clé API personnelle, gratuite sur themoviedb.org) :
 * bande-annonce, distribution, plateformes de streaming (JustWatch) et recommandations.
 */

export interface TmdbProvider { name: string; logo?: string }
export interface TmdbReco { id: number; type: 'movie' | 'tv'; title: string; year?: number; poster?: string }
export interface TmdbInfo {
  id: number;
  type: 'movie' | 'tv';
  title: string;
  trailer?: string;
  cast: { name: string; role?: string; image?: string }[];
  streaming: TmdbProvider[];
  rentBuy: TmdbProvider[];
  watchLink?: string;
  recommendations: TmdbReco[];
}

const API = 'https://api.themoviedb.org/3';
const IMG = 'https://image.tmdb.org/t/p/';
const region = (locale.split('-')[1] ?? 'US').toUpperCase();
const cache = new Map<string, Promise<TmdbInfo | null>>();

export const tmdbEnabled = () => !!settingsStore.get().tmdbKey?.trim();

async function api<T>(path: string, language = langCode): Promise<T> {
  const key = settingsStore.get().tmdbKey.trim();
  // Clé v3 (32 caractères) dans l'adresse, ou jeton v4 (long) en en-tête
  const v4 = key.length > 40;
  const url = `${API}${path}${path.includes('?') ? '&' : '?'}${v4 ? '' : `api_key=${encodeURIComponent(key)}&`}language=${language}`;
  const r = await httpText(url, { headers: { Accept: 'application/json', ...(v4 ? { Authorization: `Bearer ${key}` } : {}) }, timeoutMs: 15000 });
  if (r.status === 401) throw new Error(tr("Clé TMDB refusée"));
  if (!r.ok) throw new Error(tr("TMDB : erreur HTTP {0}", [r.status]));
  return JSON.parse(r.text) as T;
}

export async function testTmdbKey(): Promise<void> {
  await api('/configuration');
}

async function findId(it: MediaItem, type: 'movie' | 'tv'): Promise<number | null> {
  const tmdb = Number(it.extra?.tmdbId);
  if (tmdb) return tmdb;
  const imdb = it.extra?.imdbId;
  if (typeof imdb === 'string' && imdb) {
    const f = await api<{ movie_results?: { id: number }[]; tv_results?: { id: number }[] }>(`/find/${imdb}?external_source=imdb_id`);
    const hit = (type === 'movie' ? f.movie_results : f.tv_results)?.[0];
    if (hit) return hit.id;
  }
  const yearParam = it.year ? `&${type === 'movie' ? 'year' : 'first_air_date_year'}=${it.year}` : '';
  const s = await api<{ results?: { id: number }[] }>(`/search/${type}?query=${encodeURIComponent(it.originalTitle ?? it.title)}${yearParam}`);
  return s.results?.[0]?.id ?? null;
}

interface Raw {
  id: number;
  title?: string;
  name?: string;
  videos?: { results?: { key: string; site: string; type: string; official?: boolean }[] };
  credits?: { cast?: { name: string; character?: string; profile_path?: string | null }[] };
  'watch/providers'?: { results?: Record<string, { link?: string; flatrate?: { provider_name: string; logo_path?: string }[]; rent?: { provider_name: string; logo_path?: string }[]; buy?: { provider_name: string; logo_path?: string }[] }> };
  recommendations?: { results?: { id: number; media_type?: string; title?: string; name?: string; release_date?: string; first_air_date?: string; poster_path?: string | null }[] };
}

export function tmdbInfo(it: MediaItem): Promise<TmdbInfo | null> {
  const type = it.type === 'movie' ? 'movie' : it.type === 'show' ? 'tv' : null;
  if (!type || !tmdbEnabled()) return Promise.resolve(null);
  const k = `${type}:${it.id}:${String(it.extra?.tmdbId ?? '')}:${String(it.extra?.imdbId ?? '')}`;
  let p = cache.get(k);
  if (!p) {
    p = (async () => {
      const id = await findId(it, type);
      if (!id) return null;
      const d = await api<Raw>(`/${type}/${id}?append_to_response=videos,credits,watch/providers,recommendations&include_video_language=${langCode},en,null`);
      const vids = d.videos?.results?.filter((v) => v.site === 'YouTube') ?? [];
      const trailer = (vids.find((v) => v.type === 'Trailer' && v.official) ?? vids.find((v) => v.type === 'Trailer') ?? vids.find((v) => v.type === 'Teaser'))?.key;
      const wp = d['watch/providers']?.results?.[region];
      const prov = (l?: { provider_name: string; logo_path?: string }[]) => (l ?? []).map((x) => ({ name: x.provider_name, logo: x.logo_path ? `${IMG}w92${x.logo_path}` : undefined }));
      const rentBuy = [...prov(wp?.rent), ...prov(wp?.buy)].filter((x, i, a) => a.findIndex((y) => y.name === x.name) === i);
      return {
        id,
        type,
        title: d.title ?? d.name ?? it.title,
        trailer,
        cast: (d.credits?.cast ?? []).slice(0, 20).map((c) => ({ name: c.name, role: c.character, image: c.profile_path ? `${IMG}w185${c.profile_path}` : undefined })),
        streaming: prov(wp?.flatrate),
        rentBuy,
        watchLink: wp?.link,
        recommendations: (d.recommendations?.results ?? []).slice(0, 20).map((r) => ({
          id: r.id,
          type: r.media_type === 'tv' || (!r.media_type && type === 'tv') ? 'tv' : 'movie',
          title: r.title ?? r.name ?? '',
          year: Number((r.release_date ?? r.first_air_date ?? '').slice(0, 4)) || undefined,
          poster: r.poster_path ? `${IMG}w342${r.poster_path}` : undefined,
        })),
      } satisfies TmdbInfo;
    })();
    cache.set(k, p);
    p.catch(() => cache.delete(k));
  }
  return p;
}

/* ------------------------------------------------------------ Film du guide TV */

export interface TmdbMovie { id: number; year?: number; rating?: number; poster?: string }
const movies = new Map<string, Promise<TmdbMovie | null>>();

/** Film de ce nom exact (titre local ou d'origine) ; avec l'année du guide si elle est connue */
export function tmdbMovie(title: string, year?: number): Promise<TmdbMovie | null> {
  if (!tmdbEnabled()) return Promise.resolve(null);
  const k = `${title}|${year ?? ''}`;
  let p = movies.get(k);
  if (!p) {
    p = (async () => {
      const plain = (t = '') => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
      const r = await api<{ results?: { id: number; title?: string; original_title?: string; release_date?: string; vote_average?: number; vote_count?: number; poster_path?: string | null }[] }>(`/search/movie?query=${encodeURIComponent(title)}`);
      const y = (d?: string) => Number((d ?? '').slice(0, 4)) || undefined;
      const same = (r.results ?? []).filter((x) => [plain(x.title), plain(x.original_title)].includes(plain(title)) && (!year || !y(x.release_date) || Math.abs(y(x.release_date)! - year) <= 1));
      // Plusieurs films du même nom : le plus connu
      const m = same.sort((a, b) => (b.vote_count ?? 0) - (a.vote_count ?? 0))[0];
      return m ? { id: m.id, year: y(m.release_date), rating: (m.vote_count ?? 0) >= 10 && m.vote_average ? m.vote_average : undefined, poster: m.poster_path ? `${IMG}w342${m.poster_path}` : undefined } : null;
    })();
    movies.set(k, p);
    p.catch(() => movies.delete(k));
  }
  return p;
}

/* ------------------------------------------------------------ Sagas */

export interface TmdbSaga {
  name: string;
  parts: TmdbReco[];
}
const sagaCache = new Map<string, Promise<TmdbSaga | null>>();

/** Saga TMDB d'un film (tous les volets, dans l'ordre de sortie), pour repérer ceux qui manquent sur le serveur */
export function tmdbSaga(movie: MediaItem): Promise<TmdbSaga | null> {
  if (!tmdbEnabled() || movie.type !== 'movie') return Promise.resolve(null);
  const k = `${movie.id}:${String(movie.extra?.tmdbId ?? '')}`;
  let p = sagaCache.get(k);
  if (!p) {
    p = (async () => {
      const id = await findId(movie, 'movie');
      if (!id) return null;
      const d = await api<{ belongs_to_collection?: { id: number } | null }>(`/movie/${id}`);
      const cid = d.belongs_to_collection?.id;
      if (!cid) return null;
      const c = await api<{ name: string; parts?: { id: number; title?: string; release_date?: string; poster_path?: string | null }[] }>(`/collection/${cid}`);
      const parts = (c.parts ?? [])
        .map((x) => ({ id: x.id, type: 'movie' as const, title: x.title ?? '', year: Number((x.release_date ?? '').slice(0, 4)) || undefined, poster: x.poster_path ? `${IMG}w342${x.poster_path}` : undefined, released: !!x.release_date && Date.parse(x.release_date) <= Date.now() }))
        .sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999));
      return { name: c.name, parts };
    })().catch(() => null);
    sagaCache.set(k, p);
  }
  return p;
}

/** Volets de la saga absents des titres du serveur (par identifiant TMDB, sinon titre + année) */
export function missingParts(saga: TmdbSaga, have: MediaItem[]): TmdbReco[] {
  const ids = new Set(have.map((h) => String(h.extra?.tmdbId ?? '')).filter(Boolean));
  const names = new Set(have.map((h) => `${h.title.toLowerCase()}|${h.year ?? ''}`));
  return saga.parts.filter((p) => !ids.has(String(p.id)) && !names.has(`${p.title.toLowerCase()}|${p.year ?? ''}`) && (p as { released?: boolean }).released !== false);
}

/* ------------------------------------------------------------ Personnes */

export interface TmdbPerson {
  bio?: string;
  image?: string;
  born?: string;
  place?: string;
  credits: TmdbReco[];
}

const personCache = new Map<string, Promise<TmdbPerson | null>>();

/** Biographie et films connus d'une personne (par son nom). */
export function tmdbPerson(name: string): Promise<TmdbPerson | null> {
  if (!tmdbEnabled()) return Promise.resolve(null);
  let p = personCache.get(name);
  if (!p) {
    p = (async () => {
      const s = await api<{ results?: { id: number; name: string }[] }>(`/search/person?query=${encodeURIComponent(name)}`);
      const id = s.results?.find((x) => x.name.toLowerCase() === name.toLowerCase())?.id ?? s.results?.[0]?.id;
      if (!id) return null;
      type Credit = { id: number; media_type: string; title?: string; name?: string; release_date?: string; first_air_date?: string; poster_path?: string; popularity?: number; vote_count?: number; character?: string };
      let d = await api<{ biography?: string; profile_path?: string; birthday?: string; place_of_birth?: string; combined_credits?: { cast?: Credit[]; crew?: Credit[] } }>(`/person/${id}?append_to_response=combined_credits`);
      // Biographie absente dans la langue de l'app : version anglaise
      if (!d.biography && langCode !== 'en') {
        const en = await api<{ biography?: string }>(`/person/${id}`, 'en').catch(() => null);
        if (en?.biography) d = { ...d, biography: en.biography };
      }
      const seen = new Set<string>();
      const credits = [...(d.combined_credits?.cast ?? []), ...(d.combined_credits?.crew ?? [])]
        .filter((c) => (c.media_type === 'movie' || c.media_type === 'tv') && c.poster_path && (c.vote_count ?? 0) > 20)
        .sort((a, b) => (b.vote_count ?? 0) - (a.vote_count ?? 0))
        .filter((c) => !seen.has(`${c.media_type}${c.id}`) && !!seen.add(`${c.media_type}${c.id}`))
        .slice(0, 30)
        .map((c) => ({ id: c.id, type: c.media_type as 'movie' | 'tv', title: c.title ?? c.name ?? '', year: parseInt((c.release_date ?? c.first_air_date ?? '').slice(0, 4), 10) || undefined, poster: `${IMG}w342${c.poster_path}` }));
      return { bio: d.biography || undefined, image: d.profile_path ? `${IMG}h632${d.profile_path}` : undefined, born: d.birthday, place: d.place_of_birth, credits };
    })().catch(() => null);
    personCache.set(name, p);
  }
  return p;
}

/** Résumé de chaque saison (numéro → texte), quand le serveur n'en a pas */
export async function seasonOverviews(show: MediaItem, seasons: number[]): Promise<Record<number, string>> {
  if (!tmdbEnabled() || !seasons.length) return {};
  const id = await findId(show, 'tv');
  if (!id) return {};
  const d = await api<{ seasons?: { season_number: number; overview?: string }[] }>(`/tv/${id}`);
  return Object.fromEntries((d.seasons ?? []).filter((s) => s.overview && seasons.includes(s.season_number)).map((s) => [s.season_number, s.overview!]));
}
