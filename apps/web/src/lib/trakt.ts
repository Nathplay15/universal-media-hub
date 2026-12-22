import type { MediaItem } from '@umh/types';
import { httpText, type HttpResult } from '../direct/http';
import { createStore, historyStore, setSetting, settingsStore } from './store';
import { itemKeys, showEpisodes, titleKeys, sameTitle, WatchIndex, type Collected } from './watchSync';
import { applyRatings } from './ratings';
import { tr } from '../i18n';

/**
 * Trakt : connexion par code (trakt.tv/activate), « vu » envoyé automatiquement en fin de lecture,
 * liste de suivi et agenda des séries suivies.
 * Trakt exige une « application » par client : l'utilisateur crée la sienne (gratuit) et colle son
 * Client ID et son Client Secret dans les réglages.
 */

const API = 'https://api.trakt.tv';

export interface TraktEntry {
  type: 'movie' | 'show' | 'episode';
  title: string;
  year?: number;
  sub?: string;
  date?: string;
  tmdb?: number;
}

const cfg = () => settingsStore.get();
export const traktConnected = () => !!(cfg().traktClientId && cfg().traktToken);

async function request(path: string, method: string, body: unknown, auth: boolean): Promise<HttpResult> {
  const s = cfg();
  if (auth && s.traktExpires && Date.now() > s.traktExpires - 86400000) await refresh();
  const headers: Record<string, string> = { 'Content-Type': 'application/json', 'trakt-api-version': '2', 'trakt-api-key': s.traktClientId };
  if (auth) headers.Authorization = `Bearer ${cfg().traktToken}`;
  const r = await httpText(`${API}${path}`, { method, body, headers, timeoutMs: 30000 });
  if (r.status === 401 && auth) throw new Error(tr("Trakt : connexion expirée, reconnecte-toi"));
  if (!r.ok && r.status !== 400 && r.status !== 429) throw new Error(tr("Trakt : erreur HTTP {0}", [r.status]));
  if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status });
  return r;
}

async function call<T>(path: string, method = 'GET', body?: unknown, auth = true): Promise<T> {
  const r = await request(path, method, body, auth);
  return (r.text ? JSON.parse(r.text) : {}) as T;
}

/** Liste complète, page par page quand Trakt découpe la réponse (en-tête X-Pagination-Page-Count) */
async function callAll<T>(path: string): Promise<T[]> {
  const out: T[] = [];
  for (let page = 1; page <= 200; page++) {
    const r = await request(`${path}${path.includes('?') ? '&' : '?'}page=${page}&limit=250`, 'GET', undefined, true);
    out.push(...(JSON.parse(r.text || '[]') as T[]));
    const h = Object.entries(r.headers).find(([k]) => k.toLowerCase() === 'x-pagination-page-count')?.[1];
    if (!h || page >= Number(h)) break;
  }
  return out;
}

function saveTokens(t: { access_token: string; refresh_token: string; created_at: number; expires_in: number }) {
  setSetting('traktToken', t.access_token);
  setSetting('traktRefresh', t.refresh_token);
  setSetting('traktExpires', (t.created_at + t.expires_in) * 1000);
}

async function refresh(): Promise<void> {
  const s = cfg();
  if (!s.traktRefresh) return;
  const t = await call<{ access_token: string; refresh_token: string; created_at: number; expires_in: number }>('/oauth/token', 'POST', {
    refresh_token: s.traktRefresh, client_id: s.traktClientId, client_secret: s.traktSecret, redirect_uri: 'urn:ietf:wg:oauth:2.0:oob', grant_type: 'refresh_token',
  }, false);
  saveTokens(t);
}

/** Connexion : affiche un code à saisir sur trakt.tv/activate et attend la validation */
export async function traktLogin(onCode: (code: string, url: string) => void, signal: AbortSignal): Promise<string> {
  const s = cfg();
  if (!s.traktClientId || !s.traktSecret) throw new Error(tr("Renseigne d'abord le Client ID et le Client Secret"));
  const d = await call<{ device_code: string; user_code: string; verification_url: string; expires_in: number; interval: number }>('/oauth/device/code', 'POST', { client_id: s.traktClientId }, false);
  onCode(d.user_code, d.verification_url);
  const end = Date.now() + d.expires_in * 1000;
  while (Date.now() < end) {
    await new Promise((r) => setTimeout(r, Math.max(5, d.interval) * 1000));
    if (signal.aborted) throw new Error(tr("Annulé"));
    try {
      const t = await call<{ access_token: string; refresh_token: string; created_at: number; expires_in: number }>('/oauth/device/token', 'POST', { code: d.device_code, client_id: s.traktClientId, client_secret: s.traktSecret }, false);
      if (t.access_token) {
        saveTokens(t);
        const me = await call<{ user?: { username?: string } }>('/users/settings').catch(() => null);
        const name = me?.user?.username ?? '';
        setSetting('traktUser', name);
        return name;
      }
    } catch (e) {
      // 400 = pas encore validé, 429 = trop rapide : on continue d'attendre
      const st = (e as { status?: number }).status;
      if (st !== 400 && st !== 429) throw e;
    }
  }
  throw new Error(tr("Code expiré : recommence"));
}

export function traktLogout(): void {
  setSetting('traktToken', '');
  setSetting('traktRefresh', '');
  setSetting('traktExpires', 0);
  setSetting('traktUser', '');
}

function ids(it: MediaItem): Record<string, string | number> | null {
  const out: Record<string, string | number> = {};
  if (it.extra?.tmdbId) out.tmdb = Number(it.extra.tmdbId);
  if (typeof it.extra?.imdbId === 'string' && it.extra.imdbId) out.imdb = it.extra.imdbId;
  if (it.extra?.tvdbId) out.tvdb = Number(it.extra.tvdbId);
  return Object.keys(out).length ? out : null;
}

/** Ajoute un film ou un épisode à l'historique Trakt (fin de lecture) */
export async function traktMarkWatched(it: MediaItem): Promise<void> {
  if (!traktConnected() || !cfg().traktScrobble) return;
  const i = ids(it);
  const watched_at = new Date().toISOString();
  if (it.type === 'movie') {
    await call('/sync/history', 'POST', { movies: [i ? { ids: i, watched_at } : { title: it.title, year: it.year, watched_at }] });
  } else if (it.type === 'episode') {
    if (i) await call('/sync/history', 'POST', { episodes: [{ ids: i, watched_at }] });
    else if (it.seriesTitle && it.seasonNumber !== undefined && it.episodeNumber !== undefined)
      await call('/sync/history', 'POST', { shows: [{ title: it.seriesTitle, seasons: [{ number: it.seasonNumber, episodes: [{ number: it.episodeNumber, watched_at }] }] }] });
  }
}

type WItem = { type: string; movie?: { title: string; year?: number; ids?: { tmdb?: number } }; show?: { title: string; year?: number; ids?: { tmdb?: number } } };

export async function traktWatchlist(): Promise<TraktEntry[]> {
  const l = await call<WItem[]>('/sync/watchlist?sort=added,desc');
  return l
    .filter((w) => w.movie || w.show)
    .map((w) => {
      const m = (w.movie ?? w.show)!;
      return { type: w.movie ? 'movie' : 'show', title: m.title, year: m.year, tmdb: m.ids?.tmdb };
    });
}

/** Épisodes des séries suivies dans les 30 prochains jours */
export async function traktCalendar(): Promise<TraktEntry[]> {
  const start = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const l = await call<{ first_aired: string; episode: { season: number; number: number; title?: string }; show: { title: string } }[]>(`/calendars/my/shows/${start}/31`);
  return l.map((e) => ({
    type: 'episode',
    title: e.show.title,
    date: e.first_aired,
    sub: `S${String(e.episode.season).padStart(2, '0')}E${String(e.episode.number).padStart(2, '0')}${e.episode.title ? ` · ${e.episode.title}` : ''}`,
  }));
}

/* ------------------------------------------------- Synchronisation dans les deux sens */

interface TIds { trakt?: number; tmdb?: number; imdb?: string; tvdb?: number }
export interface TTitle { title: string; year?: number; ids?: TIds }
interface TEpisode { season: number; number: number; ids?: TIds }

export const keysFrom = (t: TTitle) => titleKeys({ title: t.title, year: t.year, ...t.ids });
/** Titre envoyé à Trakt : identifiants si on les a, sinon titre et année */
const titleFor = (it: MediaItem) => {
  const i = ids(it);
  return i ? { ids: i } : { title: it.title, year: it.year };
};

/** Tout ce qui est vu sur Trakt */
export async function traktWatchedIndex(): Promise<WatchIndex> {
  const x = new WatchIndex();
  for (const m of await callAll<{ movie: TTitle }>('/sync/watched/movies')) x.addMovie(keysFrom(m.movie));
  for (const s of await callAll<{ show: TTitle; seasons?: { number: number; episodes: { number: number }[] }[] }>('/sync/watched/shows')) {
    const k = keysFrom(s.show);
    for (const se of s.seasons ?? []) for (const e of se.episodes) x.addEpisode(k, se.number, e.number);
  }
  return x;
}

/** Date de visionnage connue sur ce téléphone, sinon la date de sortie (« released » est une valeur prévue par Trakt) */
const watchedAt = (it: MediaItem) => {
  const h = historyStore.get()[it.id];
  return h?.watched ? h.updatedAt : typeof it.extra?.watchedAt === 'string' ? it.extra.watchedAt : 'released';
};

/** Ce qui est vu sur les serveurs et inconnu du service, en envois de taille raisonnable (même format chez Trakt et Simkl) */
export function pushBatches(c: Collected, known: WatchIndex, released = true): { batches: unknown[]; movies: number; episodes: number } {
  const done = new WatchIndex();
  const batches: unknown[] = [];
  const at = (it: MediaItem) => {
    const d = watchedAt(it);
    return d === 'released' && !released ? {} : { watched_at: d };
  };
  const movies = c.movies.filter((m) => {
    if (!m.keys.length || known.hasMovie(m.keys) || done.hasMovie(m.keys)) return false;
    done.addMovie(m.keys);
    return true;
  });
  for (let i = 0; i < movies.length; i += 100) batches.push({ movies: movies.slice(i, i + 100).map((m) => ({ ...titleFor(m.item), ...at(m.item) })) });
  // Épisodes regroupés par série et saison : l'identifiant de la série suffit
  const shows = new Map<string, { show: MediaItem; eps: { s: number; e: number; item: MediaItem }[] }>();
  let episodes = 0;
  for (const e of c.episodes) {
    const s = e.item.seasonNumber!;
    const n = e.item.episodeNumber!;
    const k = `${s}:${n}`;
    if (!e.showKeys.length || known.episodes(e.showKeys)?.has(k) || done.episodes(e.showKeys)?.has(k)) continue;
    done.addEpisode(e.showKeys, s, n);
    const g = shows.get(e.show.id) ?? { show: e.show, eps: [] };
    g.eps.push({ s, e: n, item: e.item });
    shows.set(e.show.id, g);
    episodes++;
  }
  const list = [...shows.values()];
  for (let i = 0; i < list.length; i += 20) {
    batches.push({
      shows: list.slice(i, i + 20).map((g) => ({
        ...titleFor(g.show),
        seasons: [...new Set(g.eps.map((x) => x.s))].map((s) => ({ number: s, episodes: g.eps.filter((x) => x.s === s).map((x) => ({ number: x.e, ...at(x.item) })) })),
      })),
    });
  }
  return { batches, movies: movies.length, episodes };
}

/** Envoie à Trakt ce qui est vu sur les serveurs et que Trakt ne connaît pas encore */
export async function traktPush(c: Collected, known: WatchIndex): Promise<{ movies: number; episodes: number }> {
  const { batches, movies, episodes } = pushBatches(c, known);
  for (const b of batches) await call('/sync/history', 'POST', b);
  return { movies, episodes };
}

/** Titre à marquer vu ou non vu, au format commun à Trakt et Simkl (null si on ne sait pas le désigner) */
export async function watchedChange(it: MediaItem, watched_at?: string): Promise<unknown> {
  const when = watched_at ? { watched_at } : {};
  if (it.type === 'movie') return { movies: [{ ...titleFor(it), ...when }] };
  if (it.type === 'show') return { shows: [{ ...titleFor(it), ...when }] };
  if ((it.type === 'episode' && it.episodeNumber !== undefined) || it.type === 'season') {
    if (it.seasonNumber === undefined) return null;
    const { getItem } = await import('../direct/engine');
    const show = it.seriesId ? await getItem(it.seriesId).catch(() => null) : null;
    const base = show ? titleFor(show) : it.seriesTitle ? { title: it.seriesTitle } : null;
    if (!base) return null;
    return { shows: [{ ...base, seasons: [{ number: it.seasonNumber, ...(it.type === 'episode' ? { episodes: [{ number: it.episodeNumber, ...when }] } : when) }] }] };
  }
  return null;
}

/** « Vu / non vu » fait à la main dans l'app, reporté sur Trakt */
export async function traktSetWatched(it: MediaItem, v: boolean): Promise<void> {
  if (!traktConnected()) return;
  const change = await watchedChange(it);
  if (change) await call(v ? '/sync/history' : '/sync/history/remove', 'POST', change);
}

const syncState = createStore<{ since: string; at: number }>('umh_trakt_sync', { since: '', at: 0 });

/** Films et épisodes vus ailleurs depuis la dernière fois (petite liste : chaque titre est cherché sur les serveurs) */
async function pullRecent(): Promise<number> {
  const started = new Date().toISOString();
  // 3 jours de recouvrement : un serveur éteint la dernière fois est rattrapé (ce qui est déjà vu est ignoré)
  const last = syncState.get().since;
  const since = new Date(last ? Date.parse(last) - 3 * 86400_000 : Date.now() - 7 * 86400_000).toISOString();
  const l = await callAll<{ type: string; movie?: TTitle; show?: TTitle; episode?: TEpisode }>(`/sync/history?start_at=${encodeURIComponent(since)}`);
  const { search, setWatched } = await import('../direct/engine');
  let n = 0;
  const groups = new Map<string, { t: TTitle; eps: Set<string> | null }>();
  for (const h of l) {
    const t = h.movie ?? h.show;
    if (!t) continue;
    const k = `${h.movie ? 'm' : 's'}${t.ids?.trakt ?? t.title}`;
    const g = groups.get(k) ?? { t, eps: h.movie ? null : new Set<string>() };
    if (h.episode) g.eps?.add(`${h.episode.season}:${h.episode.number}`);
    groups.set(k, g);
  }
  for (const g of groups.values()) {
    const keys = keysFrom(g.t);
    const found = (await search(g.t.title, 30).catch(() => [])).filter((x) => x.type === (g.eps ? 'show' : 'movie') && sameTitle(itemKeys(x), keys));
    for (const x of found) {
      if (!g.eps) {
        if (x.watched) continue;
        await setWatched(x, true, { fromSync: true }).catch(() => {});
        n++;
        continue;
      }
      for (const e of await showEpisodes(x).catch(() => [])) {
        if (e.watched || !g.eps.has(`${e.seasonNumber}:${e.episodeNumber}`)) continue;
        await setWatched(e, true, { fromSync: true }).catch(() => {});
        n++;
      }
    }
  }
  syncState.set((s) => ({ ...s, since: started }));
  return n;
}

/* ---- Notes ---- */

type TRating = { rating: number; rated_at: string; type: string; movie?: TTitle; show?: TTitle };

export async function traktPullRatings(): Promise<void> {
  const l = [...(await callAll<TRating>('/sync/ratings/movies')), ...(await callAll<TRating>('/sync/ratings/shows'))];
  applyRatings(l.filter((r) => r.movie || r.show).map((r) => ({ type: r.movie ? ('movie' as const) : ('show' as const), keys: keysFrom((r.movie ?? r.show)!), n: r.rating, at: Date.parse(r.rated_at) || 0 })));
}

export async function traktSendRating(it: MediaItem, n: number): Promise<void> {
  if (!traktConnected() || !cfg().traktTwoWay || (it.type !== 'movie' && it.type !== 'show')) return;
  const t = { ...titleFor(it), ...(n ? { rating: n } : {}) };
  await call(n ? '/sync/ratings' : '/sync/ratings/remove', 'POST', it.type === 'movie' ? { movies: [t] } : { shows: [t] });
}

/** Au lancement : reprend ce qui a été vu et noté ailleurs, au plus toutes les 3 h */
export function maybeTraktSync(): void {
  if (!traktConnected() || !cfg().traktTwoWay || Date.now() - syncState.get().at < 3 * 3600_000) return;
  window.setTimeout(() => {
    void (async () => {
      await pullRecent();
      await traktPullRatings();
      syncState.set((s) => ({ ...s, at: Date.now() }));
    })().catch(() => {});
  }, 12_000);
}

/** Après une synchronisation complète, l'automatique repart de maintenant */
export function traktSyncDone(): void {
  syncState.set({ since: new Date().toISOString(), at: Date.now() });
}
