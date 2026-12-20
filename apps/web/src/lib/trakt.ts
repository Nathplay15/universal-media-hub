import type { MediaItem } from '@umh/types';
import { httpText } from '../direct/http';
import { setSetting, settingsStore } from './store';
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

async function call<T>(path: string, method = 'GET', body?: unknown, auth = true): Promise<T> {
  const s = cfg();
  if (auth && s.traktExpires && Date.now() > s.traktExpires - 86400000) await refresh();
  const headers: Record<string, string> = { 'Content-Type': 'application/json', 'trakt-api-version': '2', 'trakt-api-key': s.traktClientId };
  if (auth) headers.Authorization = `Bearer ${cfg().traktToken}`;
  const r = await httpText(`${API}${path}`, { method, body, headers, timeoutMs: 15000 });
  if (r.status === 401 && auth) throw new Error(tr("Trakt : connexion expirée, reconnecte-toi"));
  if (!r.ok && r.status !== 400 && r.status !== 429) throw new Error(tr("Trakt : erreur HTTP {0}", [r.status]));
  if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status });
  return (r.text ? JSON.parse(r.text) : {}) as T;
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
