import type { MediaItem } from '@umh/types';
import { httpText } from '../direct/http';
import { setSetting, settingsStore } from './store';
import { keysFrom, pushBatches, watchedChange, type TTitle } from './trakt';
import { WatchIndex, type Collected } from './watchSync';
import { tr } from '../i18n';

/**
 * Simkl : films, séries et anime vus. Connexion par code (simkl.com/pin). Comme pour Trakt, chacun crée sa
 * propre application (gratuite) et colle son Client ID ; aucun mot de passe n'est demandé.
 */
const API = 'https://api.simkl.com';
const cfg = () => settingsStore.get();
export const simklConnected = (): boolean => !!(cfg().simklClientId && cfg().simklToken);

async function call<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const s = cfg();
  const r = await httpText(`${API}${path}`, {
    method, body, timeoutMs: 60000,
    headers: { 'Content-Type': 'application/json', 'simkl-api-key': s.simklClientId, ...(s.simklToken ? { Authorization: `Bearer ${s.simklToken}` } : {}) },
  });
  if (r.status === 401 || r.status === 403) throw new Error(s.simklToken ? tr("Simkl : connexion expirée, reconnecte-toi") : tr("Simkl : Client ID refusé"));
  if (!r.ok) throw new Error(tr("Simkl : erreur HTTP {0}", [r.status]));
  return (r.text ? JSON.parse(r.text) : null) as T;
}

/** Affiche un code à saisir sur simkl.com/pin et attend la validation */
export async function simklLogin(onCode: (code: string, url: string) => void, signal: AbortSignal): Promise<string> {
  const id = cfg().simklClientId;
  if (!id) throw new Error(tr("Renseigne d'abord le Client ID"));
  const q = `client_id=${encodeURIComponent(id)}`;
  const d = await call<{ user_code: string; verification_url: string; expires_in: number; interval: number }>(`/oauth/pin?${q}`);
  if (!d?.user_code) throw new Error(tr("Simkl : Client ID refusé"));
  onCode(d.user_code, d.verification_url || 'https://simkl.com/pin/');
  const end = Date.now() + (d.expires_in || 900) * 1000;
  while (Date.now() < end) {
    await new Promise((r) => setTimeout(r, Math.max(5, d.interval || 5) * 1000));
    if (signal.aborted) throw new Error(tr("Annulé"));
    // Pas encore validé, ou réseau coupé un instant : on continue d'attendre
    const t = await call<{ result: string; access_token?: string }>(`/oauth/pin/${encodeURIComponent(d.user_code)}?${q}`).catch(() => null);
    if (t?.access_token) {
      setSetting('simklToken', t.access_token);
      const name = (await call<{ user?: { name?: string } }>('/users/settings', 'POST').catch(() => null))?.user?.name ?? '';
      setSetting('simklUser', name);
      return name;
    }
  }
  throw new Error(tr("Code expiré : recommence"));
}

export function simklLogout(): void {
  setSetting('simklToken', '');
  setSetting('simklUser', '');
}

/** Fin de lecture : ajouté à l'historique Simkl */
export async function simklMarkWatched(it: MediaItem): Promise<void> {
  if (!simklConnected() || !cfg().simklScrobble) return;
  const change = await watchedChange(it, new Date().toISOString());
  if (change) await call('/sync/history', 'POST', change);
}

/** « Vu / non vu » fait à la main */
export async function simklSetWatched(it: MediaItem, v: boolean): Promise<void> {
  if (!simklConnected() || !cfg().simklScrobble) return;
  const change = await watchedChange(it);
  if (change) await call(v ? '/sync/history' : '/sync/history/remove', 'POST', change);
}

type Show = { status?: string; show: TTitle; seasons?: { number: number; episodes?: { number: number }[] }[] };

/** Tout ce qui est vu sur Simkl */
export async function simklWatchedIndex(): Promise<WatchIndex> {
  const x = new WatchIndex();
  const m = await call<{ movies?: { status?: string; movie: TTitle }[] } | null>('/sync/all-items/movies/completed');
  for (const e of m?.movies ?? []) x.addMovie(keysFrom(e.movie));
  for (const kind of ['shows', 'anime'] as const) {
    const r = await call<{ shows?: Show[]; anime?: Show[] } | null>(`/sync/all-items/${kind}/?extended=full&episode_watched_at=yes`);
    for (const s of r?.[kind] ?? []) for (const se of s.seasons ?? []) for (const e of se.episodes ?? []) x.addEpisode(keysFrom(s.show), se.number, e.number);
  }
  return x;
}

export async function simklPush(c: Collected, known: WatchIndex): Promise<{ movies: number; episodes: number }> {
  const { batches, movies, episodes } = pushBatches(c, known, false);
  for (const b of batches) await call('/sync/history', 'POST', b);
  return { movies, episodes };
}
