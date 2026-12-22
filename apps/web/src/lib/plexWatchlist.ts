import type { MediaItem } from '@umh/types';
import { httpText, type HttpResult } from '../direct/http';
import { deviceId, deviceName } from '../direct/caps';
import { getSources, search, setFavorite } from '../direct/engine';
import { createStore, favoritesStore, settingsStore } from './store';
import { itemKeys, sameTitle, titleKeys } from './watchSync';
import { tr } from '../i18n';

/**
 * Liste de suivi du compte Plex (celle d'app.plex.tv, commune à tous les serveurs), tenue avec « Ma liste » :
 * un titre ajouté ou retiré ici l'est aussi chez Plex, et ce qui est ajouté chez Plex arrive dans Ma liste
 * s'il existe sur l'une de tes sources.
 */
const API = 'https://discover.provider.plex.tv';

export interface PlexWatch {
  /** Identifiant chez Plex (la fin de « plex://movie/… ») */
  key: string;
  type: 'movie' | 'show';
  title: string;
  year?: number;
  keys: string[];
}

interface DMeta {
  ratingKey: string;
  type: string;
  title: string;
  year?: number;
  Guid?: { id: string }[];
}

export async function plexToken(): Promise<string | null> {
  return (await getSources()).find((s) => s.type === 'plex' && s.enabled && s.token)?.token ?? null;
}

async function api(path: string, method = 'GET'): Promise<HttpResult> {
  const token = await plexToken();
  if (!token) throw new Error(tr("Ajoute d'abord un serveur Plex"));
  const r = await httpText(`${API}${path}`, {
    method,
    headers: { Accept: 'application/json', 'X-Plex-Token': token, 'X-Plex-Client-Identifier': deviceId(), 'X-Plex-Product': 'MediaHub', 'X-Plex-Platform': deviceName() },
    timeoutMs: 15000,
  });
  if (r.status === 401 || r.status === 403) throw new Error(tr("Plex refuse ce jeton pour la liste de suivi : reconnecte le serveur Plex avec un code (plex.tv/link)"));
  if (!r.ok) throw new Error(tr("Liste de suivi Plex : erreur HTTP {0}", [r.status]));
  return r;
}

export function toWatch(m: DMeta): PlexWatch | null {
  if (m.type !== 'movie' && m.type !== 'show') return null;
  const g = (p: string) => m.Guid?.find((x) => x.id.startsWith(`${p}://`))?.id.slice(p.length + 3);
  return { key: m.ratingKey, type: m.type, title: m.title, year: m.year, keys: titleKeys({ title: m.title, year: m.year, tmdb: g('tmdb'), imdb: g('imdb'), tvdb: g('tvdb') }) };
}

export async function plexWatchlist(): Promise<PlexWatch[]> {
  const out: PlexWatch[] = [];
  for (let start = 0; start < 2000; start += 100) {
    const r = await api(`/library/sections/watchlist/all?sort=watchlistedAt%3Adesc&includeGuids=1&X-Plex-Container-Start=${start}&X-Plex-Container-Size=100`);
    const mc = (JSON.parse(r.text) as { MediaContainer?: { Metadata?: DMeta[]; totalSize?: number } }).MediaContainer;
    const l = mc?.Metadata ?? [];
    out.push(...l.map(toWatch).filter((x): x is PlexWatch => !!x));
    if (l.length < 100 || start + l.length >= (mc?.totalSize ?? 0)) break;
  }
  return out;
}

/** Identifiant Plex d'un titre : donné par un serveur Plex, sinon cherché par titre et année */
async function plexKey(it: MediaItem): Promise<string | null> {
  const guid = it.extra?.plexGuid;
  if (typeof guid === 'string') return guid.split('/').pop() || null;
  const r = await api(`/library/search?query=${encodeURIComponent(it.title)}&limit=10&searchTypes=${it.type === 'movie' ? 'movies' : 'tv'}&searchProviders=discover&includeMetadata=1&includeGuids=1`);
  const groups = (JSON.parse(r.text) as { MediaContainer?: { SearchResults?: { SearchResult?: { Metadata?: DMeta }[] }[] } }).MediaContainer?.SearchResults ?? [];
  const mine = itemKeys(it);
  for (const g of groups)
    for (const x of g.SearchResult ?? []) {
      const w = x.Metadata && toWatch(x.Metadata);
      if (w && w.type === it.type && sameTitle(mine, w.keys)) return w.key;
    }
  return null;
}

export async function plexWatchlistSet(it: MediaItem, on: boolean): Promise<void> {
  if (it.type !== 'movie' && it.type !== 'show') return;
  const key = await plexKey(it);
  if (key) await api(`/actions/${on ? 'addToWatchlist' : 'removeFromWatchlist'}?ratingKey=${encodeURIComponent(key)}`, 'PUT');
}

/** Titres déjà vus dans la liste de suivi lors du dernier passage : seuls les nouveaux entrent dans Ma liste */
const seenStore = createStore<{ at: number; keys: string[] }>('umh_plex_watch', { at: 0, keys: [] });

/** Au lancement (au plus toutes les 3 h) : nouveautés de la liste de suivi Plex → Ma liste */
export async function pullPlexWatchlist(force = false): Promise<number> {
  const st = seenStore.get();
  if (!settingsStore.get().plexWatchlist || (!force && Date.now() - st.at < 3 * 3600_000) || !(await plexToken())) return 0;
  const list = await plexWatchlist();
  let n = 0;
  for (const w of list) {
    if (st.keys.includes(w.key)) continue;
    const favs = Object.values(favoritesStore.get());
    if (favs.some((f) => f.item.type === w.type && sameTitle(itemKeys(f.item), w.keys))) continue;
    const hit = (await search(w.title, 20).catch(() => [])).find((x) => x.type === w.type && sameTitle(itemKeys(x), w.keys));
    if (!hit) continue;
    await setFavorite(hit, true, { fromSync: true });
    n++;
  }
  seenStore.set({ at: Date.now(), keys: list.map((w) => w.key) });
  return n;
}

export function maybePlexWatchlist(): void {
  if (settingsStore.get().plexWatchlist) window.setTimeout(() => void pullPlexWatchlist().catch(() => {}), 15_000);
}
