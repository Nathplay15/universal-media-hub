import { splitRef } from '@umh/types';
import type { SyncApi } from '../lib/syncplay';
import type { EpisodeProbe } from '../plugins';
import type { Library, ListOpts, ListResult, MediaItem, ProviderStatus, StreamInfo } from '@umh/types';
import { loadSourcesCached, saveSources, loadSources, type DirectSource } from './vault';
import { makeProvider } from './providers';
import { awayUrlOf, pickAddress, resetAddresses } from './homeAway';
import type { Bookmark, DirectProvider, DownloadParts, GameInfo, GuideProgram, HomeRow, LyricLine, CastTarget, PlaybackState, PlaylistRef, ReaderInfo } from './types';
import { httpText, withTimeout } from './http';
import { hashStr, parseLrc } from './util';
import { createStore, favoritesStore, getLocalProgress, historyStore, setLocalFavorite, setLocalWatched, settingsStore, watchedStore } from '../lib/store';
import { downloadOf, localStream } from '../lib/downloads';
import { offlineChildren, offlineItem } from '../lib/offlineItems';
import { clearProgress, notePage, offlineReader, pendingProgress as pendingPages, queueProgress } from '../lib/offlineBooks';
import { allowedByParental } from '../lib/parental';
import { isKids } from '../lib/profiles';
import { tr } from '../i18n';
import { wakeSource } from '../lib/wol';

/* --------------------------------------------------------------- Fournisseurs */

const cache = new Map<string, DirectProvider>();
const listeners = new Set<() => void>();
let version = 0;

/** Notifie l'interface qu'une source a changé (ajout, suppression…). */
export function onSourcesChanged(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function bump(): void {
  version++;
  listeners.forEach((f) => f());
}

export function sourcesVersion(): number {
  return version;
}

export async function providerFor(id: string): Promise<DirectProvider> {
  const cached = cache.get(id);
  if (cached) return cached;
  // Liens ouverts depuis une autre app (« Ouvrir avec Media Hub ») : relu à chaque fois
  if (id === 'shared') return makeProvider({ id: 'shared', type: 'links', name: tr("Liens partagés"), enabled: true, urls: sharedLinksStore.get() });
  if (id === 'sound') {
    const { SoundsDirect } = await import('../lib/sounds');
    const p = new SoundsDirect({ id: 'sound', type: 'device', name: tr("Sons pour dormir"), enabled: true });
    cache.set(id, p);
    return p;
  }
  if (id === 'device') {
    const p = makeProvider({ id: 'device', type: 'device', name: tr("Fichiers du téléphone"), enabled: true });
    cache.set(id, p);
    return p;
  }
  const src = (await loadSourcesCached()).find((s) => s.id === id);
  if (!src) throw new Error(tr("Source introuvable (supprimée ?) : {0}", [id]));
  // Adresse maison ou extérieure, selon celle qui répond
  const p = makeProvider(awayUrlOf(src) ? await pickAddress(src) : src);
  // Deux appels simultanés : un seul fournisseur gardé
  const again = cache.get(id);
  if (again) return again;
  cache.set(id, p);
  return p;
}

/** Liens vidéo / audio reçus d'autres apps (les 30 derniers) */
export const sharedLinksStore = createStore<string[]>('umh_shared_links', [], false);
export function addSharedLink(url: string): string {
  sharedLinksStore.set((l) => [url, ...l.filter((x) => x !== url)].slice(0, 30));
  return `shared:${hashStr(url)}`;
}

/** Réseau changé : les serveurs à deux adresses refont leur choix */
if (typeof window !== 'undefined') {
  const reset = () => {
    resetAddresses();
    void loadSourcesCached().then((all) => all.forEach((s) => awayUrlOf(s) && cache.delete(s.id)));
  };
  window.addEventListener('online', reset);
  (navigator as Navigator & { connection?: EventTarget }).connection?.addEventListener?.('change', reset);
}

async function enabledProviders(): Promise<DirectProvider[]> {
  const srcs = (await loadSourcesCached()).filter((s) => s.enabled);
  return Promise.all(srcs.map((s) => providerFor(s.id)));
}

export async function getSources(): Promise<DirectSource[]> {
  return loadSourcesCached();
}

export async function sourceType(id: string): Promise<DirectSource['type'] | undefined> {
  if (id === 'device' || id === 'sound') return 'device';
  return (await loadSourcesCached()).find((s) => s.id === id)?.type;
}

export async function checkSource(src: DirectSource): Promise<ProviderStatus> {
  let healthy = false;
  let error: string | undefined;
  let detail: string | undefined;
  if (src.enabled) {
    try {
      if (awayUrlOf(src)) resetAddresses(src.id);
      const h = await withTimeout((async () => makeProvider(awayUrlOf(src) ? await pickAddress(src) : src).health())(), 30000, tr("Test de connexion"));
      healthy = h.ok;
      error = h.error;
      detail = h.detail;
    } catch (e) {
      error = (e as Error).message;
    }
  } else error = tr("Désactivée");
  return { id: src.id, type: src.type as ProviderStatus['type'], name: src.name, enabled: src.enabled, healthy, error, detail };
}

export async function listSourceStatuses(): Promise<ProviderStatus[]> {
  const srcs = await loadSourcesCached();
  return Promise.all(srcs.map((s) => checkSource(s)));
}

export async function saveSource(src: DirectSource): Promise<ProviderStatus> {
  const list = await loadSources();
  const i = list.findIndex((s) => s.id === src.id);
  if (i >= 0) list[i] = src;
  else list.push(src);
  await saveSources(list);
  cache.delete(src.id);
  libCache = null;
  const st = await checkSource(src);
  bump();
  return st;
}

export async function reorderSources(ids: string[]): Promise<void> {
  const list = await loadSources();
  list.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  await saveSources(list);
  libCache = null;
  bump();
}

export async function deleteSource(id: string): Promise<void> {
  const list = await loadSources();
  await saveSources(list.filter((s) => s.id !== id));
  cache.delete(id);
  libCache = null;
  bump();
}

export async function testSource(id: string): Promise<ProviderStatus> {
  cache.delete(id);
  const src = (await loadSourcesCached()).find((s) => s.id === id);
  if (!src) throw new Error(tr("Source inconnue : {0}", [id]));
  return checkSource(src);
}

/* -------------------------------------------------------- Cache des médias */

const itemCache = new Map<string, MediaItem>();

/** Applique l'état local (vu, Ma liste, progression) par-dessus les données de la source. */
export function decorate(it: MediaItem): MediaItem {
  const w = watchedStore.get()[it.id];
  const fav = !!favoritesStore.get()[it.id];
  const h = historyStore.get()[it.id];
  const out: MediaItem = { ...it };
  if (w !== undefined) {
    out.watched = w;
    if (w) out.progress = undefined;
  } else if (h?.watched && out.watched === undefined) out.watched = true;
  if (fav) out.favorite = true;
  if (out.progress === undefined && h && h.duration > 0 && h.position > 20 && !out.watched) out.progress = h.position / h.duration;
  return out;
}

function remember(items: MediaItem[]): MediaItem[] {
  for (const it of items) {
    const prev = itemCache.get(it.id);
    // Conserve les champs riches déjà connus (détails) si la liste en fournit moins
    itemCache.set(it.id, prev ? { ...prev, ...Object.fromEntries(Object.entries(it).filter(([, v]) => v !== undefined)) } : it);
  }
  return items.filter(allowedByParental).map(decorate);
}

export function cachedItem(ref: string): MediaItem | undefined {
  // Après un redémarrage sans réseau, la mémoire est vide : la fiche gardée avec le téléchargement suffit
  const c = itemCache.get(ref) ?? offlineItem(ref);
  return c ? decorate(c) : undefined;
}

/* ------------------------------------------------------------ Bibliothèques */

export const providerErrors = new Map<string, string>();
let libCache: { at: number; libs: Library[] } | null = null;

export async function listLibraries(force = false): Promise<Library[]> {
  if (!force && libCache && Date.now() - libCache.at < 5 * 60_000) return libCache.libs;
  const providers = await enabledProviders();
  const results = await Promise.all(
    providers.map(async (p) => {
      try {
        const libs = await withTimeout(p.listLibraries(), 25000, p.source.name);
        providerErrors.delete(p.source.id);
        return libs.map((l) => ({ ...l, sourceName: p.source.name, sourceType: p.source.type }));
      } catch (e) {
        providerErrors.set(p.source.id, `${p.source.name} : ${(e as Error).message}`);
        // Serveur en veille (Wake-on-LAN configuré) : on le réveille et on réessaie quand il a eu le temps de démarrer
        void wakeSource(p.source).then((sent) => {
          if (!sent) return;
          window.dispatchEvent(new CustomEvent('umh-waking', { detail: p.source.name }));
          window.setTimeout(() => {
            libCache = null;
            cache.delete(p.source.id);
            bump();
          }, 40_000);
        });
        return [];
      }
    }),
  );
  const libs = results.flat().filter(kidsAllowsLibrary);
  libCache = { at: Date.now(), libs };
  return libs;
}

/** Profil enfant : seules les bibliothèques choisies par le parent sont visibles */
export function kidsAllowsLibrary(l: { provider: string; id: string }): boolean {
  if (!isKids) return true;
  const allowed = settingsStore.get().kidsLibraries;
  return !allowed.length || allowed.includes(`${l.provider}:${l.id}`);
}

export function invalidateLibraries(): void {
  libCache = null;
}

/** scanned = éléments lus côté serveur (sert d'offset pour la page suivante), filteredLocally = le filtre a retiré des éléments ici */
export async function listItems(providerId: string, libraryId: string, opts: ListOpts = {}): Promise<ListResult & { scanned: number; filteredLocally: boolean }> {
  const r = await (await providerFor(providerId)).listItems(libraryId, opts);
  let items = remember(r.items);
  // Filtres locaux pour les sources qui ne gèrent pas l'état vu/favori
  if (opts.filter === 'unwatched') items = items.filter((i) => !i.watched);
  if (opts.filter === 'favorites') items = items.filter((i) => i.favorite);
  return { items, total: r.total, scanned: r.items.length, filteredLocally: items.length < r.items.length };
}

export async function genres(providerId: string, libraryId: string): Promise<string[]> {
  const p = await providerFor(providerId);
  return p.genres ? p.genres(libraryId).catch(() => []) : [];
}

/** Serveur muet (hors de chez soi, Wi-Fi sans Internet) : on n'attend pas la fin du délai quand on a déjà de quoi répondre */
function soonOr<T>(have: T | undefined, ask: () => Promise<T>, ms = 4000): Promise<T> {
  if (have === undefined) return ask();
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return Promise.resolve(have);
  return Promise.race([ask(), new Promise<T>((ok) => setTimeout(() => ok(have), ms))]);
}

export async function getItem(ref: string): Promise<MediaItem | null> {
  const { instanceId, localId } = splitRef(ref);
  // Chaîne enregistrée sur l'appareil : aucun serveur derrière
  if (instanceId === 'rec') return downloadOf(ref)?.item ?? null;
  try {
    const it = await soonOr(downloadOf(ref) && (itemCache.get(ref) ?? offlineItem(ref)), async () => (await providerFor(instanceId)).getItem(localId));
    if (it) return remember([it])[0];
  } catch {
    /* repli sur le cache */
  }
  return cachedItem(ref) ?? null;
}

export async function getChildren(ref: string): Promise<MediaItem[]> {
  const { instanceId, localId } = splitRef(ref);
  // La fiche en mémoire, si elle existe, est plus fraîche (état vu) que celle gardée au téléchargement
  const mine = offlineChildren(ref).map((x) => itemCache.get(x.id) ?? x);
  const all = async () => (await providerFor(instanceId)).getChildren(localId);
  if (!mine.length) return remember(await all());
  // Des épisodes ou des morceaux sont téléchargés : on les montre si le serveur ne répond pas
  return remember(await soonOr(mine, all, 6000).catch(() => mine));
}

export async function related(ref: string): Promise<MediaItem[]> {
  const { instanceId, localId } = splitRef(ref);
  const p = await providerFor(instanceId);
  if (!p.related) return [];
  return remember(await p.related(localId).catch(() => []));
}

/** Bande-annonce stockée sur le serveur, lue dans le lecteur de l'app (référence complète), ou null */
/** Adresse audio directe, ou null si la source doit d'abord être interrogée (ou si le titre est téléchargé) */
export const quickAudio = (ref: string) => (downloadOf(ref)?.state === 'done' ? Promise.resolve(null) : call<{ url: string } | null>(ref, (p, id) => p.quickAudio?.(id), null));

/** Lecture à plusieurs : null si la source ne la propose pas */
export const syncApi = async (sourceId: string): Promise<SyncApi | null> => (await providerFor(sourceId)).syncApi?.() ?? null;

/** Requête à faire app fermée pour connaître le dernier épisode d'une série (null si la source ne le permet pas) */
export const episodeProbe = (ref: string) => call<EpisodeProbe | null>(ref, (p, id) => p.episodeProbe?.(id), null);

export async function localTrailer(ref: string): Promise<string | null> {
  const { instanceId, localId } = splitRef(ref);
  const p = await providerFor(instanceId);
  if (!p.localTrailer) return null;
  const id = await p.localTrailer(localId).catch(() => null);
  return id ? `${instanceId}:${id}` : null;
}

/* --------------------------------------------------------------- Recherche */

/** Profil enfant : on ne cherche que dans les bibliothèques permises, source par source */
async function searchAllowed(p: DirectProvider, q: string, limit: number): Promise<MediaItem[]> {
  const allowed = isKids ? settingsStore.get().kidsLibraries : [];
  if (!allowed.length) return p.search(q, limit);
  const ids = allowed.filter((k) => k.startsWith(`${p.source.id}:`)).map((k) => k.slice(p.source.id.length + 1));
  if (!ids.length) return [];
  const found = p.searchIn
    ? await p.searchIn(q, limit, ids)
    : (await Promise.all(ids.map((id) => p.listItems(id, { limit: 1000 }).then((r) => r.items, () => [])))).flat().filter((i) => foldText(i.title).includes(foldText(q)));
  return [...new Map(found.map((i) => [i.id, i])).values()].slice(0, limit);
}

export const foldText = (t: string): string => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

/** Recherche dans une seule source ; échoue si elle ne répond pas */
export async function searchSource(id: string, q: string, limit = 40): Promise<MediaItem[]> {
  const p = await providerFor(id);
  return remember(await withTimeout(searchAllowed(p, q, limit), 15000, p.source.name));
}

export async function search(q: string, limit = 40, onPartial?: (items: MediaItem[], pending: number) => void): Promise<MediaItem[]> {
  const providers = await enabledProviders();
  const picked = isKids ? settingsStore.get().kidsTitles.filter((i) => foldText(i.title).includes(foldText(q))) : [];
  const out: MediaItem[] = [...picked];
  let pending = providers.length;
  await Promise.all(
    providers.map(async (p) => {
      try {
        const r = await withTimeout(searchAllowed(p, q, limit), 20000, p.source.name);
        out.push(...remember(r).filter((i) => !picked.some((k) => k.id === i.id)));
      } catch {
        /* source muette */
      } finally {
        pending--;
        onPartial?.([...out], pending);
      }
    }),
  );
  return out;
}

/* ----------------------------------------------------------------- Accueil */

/** Erreurs rencontrées lors du dernier chargement de l'accueil (nom de source → message). */
export const homeErrors = new Map<string, string>();

export async function homeRows(onPartial?: (rows: HomeRow[]) => void): Promise<HomeRow[]> {
  homeErrors.clear();
  const providers = await enabledProviders();
  const rows: HomeRow[] = [];
  await Promise.all(
    providers.map(async (p) => {
      if (!p.homeRows) return;
      try {
        const r = await withTimeout(p.homeRows(), 25000, p.source.name);
        for (const row of r) row.items = remember(row.items);
        rows.push(...r);
        onPartial?.([...rows].sort((a, b) => (a.priority ?? 5) - (b.priority ?? 5)));
      } catch (e) {
        homeErrors.set(p.source.name, (e as Error).message);
      }
    }),
  );
  const picked = isKids ? settingsStore.get().kidsTitles : [];
  if (picked.length) rows.push({ id: 'kids:picked', title: tr("Choisi pour toi"), items: picked.map(decorate), priority: -1 });
  return rows.filter(kidsRow).sort((a, b) => (a.priority ?? 5) - (b.priority ?? 5));
}

/** Profil enfant : pas de rangées « Ajouts récents » des bibliothèques non autorisées, ni de rangées vides */
function kidsRow(r: HomeRow): boolean {
  if (!isKids) return true;
  if (!r.items.length) return false;
  const m = /^([^:]+):latest:(.+)$/.exec(r.id);
  return !m || kidsAllowsLibrary({ provider: m[1], id: m[2] });
}

/** Photos de famille au hasard, toutes sources confondues */
export async function randomPhotos(limit: number): Promise<MediaItem[]> {
  const l = await Promise.all((await enabledProviders()).map((p) => (p.photos ? withTimeout(p.photos(limit), 30000).catch(() => []) : [])));
  return l.flat();
}

/* ------------------------------------------------------------ Paroles et signets */

async function call<T>(ref: string, fn: (p: DirectProvider, id: string) => Promise<T> | undefined, dflt: T): Promise<T> {
  const { instanceId, localId } = splitRef(ref);
  const p = await providerFor(instanceId);
  return (await fn(p, localId)) ?? dflt;
}
/** Prochains épisodes de toutes les sources qui le savent (Jellyfin) */
export async function upcomingEpisodes(): Promise<{ source: string; items: (MediaItem & { premiere: string })[] }[]> {
  const providers = await enabledProviders();
  const out = await Promise.all(
    providers.filter((p) => p.upcoming).map(async (p) => {
      try {
        const items = await withTimeout(p.upcoming!(), 15000, p.source.name);
        remember(items);
        return { source: p.source.name, items };
      } catch {
        return { source: p.source.name, items: [] };
      }
    }),
  );
  return out.filter((o) => o.items.length);
}

/** Radio à partir d'un titre, d'un album ou d'un artiste */
export async function instantMix(ref: string): Promise<MediaItem[]> {
  return remember(await call<MediaItem[]>(ref, (p, id) => p.instantMix?.(id), []));
}
export async function canInstantMix(it: MediaItem): Promise<boolean> {
  if (!['track', 'album', 'artist'].includes(it.type)) return false;
  try {
    return !!(await providerFor(splitRef(it.id).instanceId)).instantMix;
  } catch {
    return false;
  }
}
/** Paroles du serveur, sinon (réglage activé) celles de LRCLIB, base libre et gratuite */
export async function lyrics(ref: string, item?: MediaItem): Promise<LyricLine[]> {
  const own = await call<LyricLine[]>(ref, (p, id) => p.lyrics?.(id), []).catch(() => [] as LyricLine[]);
  if (own.length || !item || item.type !== 'track' || !settingsStore.get().onlineLyrics || !item.artist) return own;
  return lrclib(item).catch(() => []);
}

async function lrclib(item: MediaItem): Promise<LyricLine[]> {
  const q = new URLSearchParams({ artist_name: item.artist ?? '', track_name: item.title });
  if (item.album) q.set('album_name', item.album);
  if (item.duration) q.set('duration', String(Math.round(item.duration)));
  let r = await httpText(`https://lrclib.net/api/get?${q}`, { timeoutMs: 8000, headers: { 'Lrclib-Client': 'MediaHub' } });
  // Sans correspondance exacte (album ou durée différents) : recherche plus large
  if (!r.ok) {
    const s = await httpText(`https://lrclib.net/api/search?${new URLSearchParams({ artist_name: item.artist ?? '', track_name: item.title })}`, { timeoutMs: 8000 });
    const list = s.ok ? (JSON.parse(s.text) as { syncedLyrics?: string; plainLyrics?: string; duration?: number }[]) : [];
    const best = list.find((x) => x.syncedLyrics && (!item.duration || !x.duration || Math.abs(x.duration - item.duration) < 4)) ?? list.find((x) => x.plainLyrics);
    if (!best) return [];
    r = { ok: true, status: 200, text: JSON.stringify(best) } as typeof r;
  }
  const j = JSON.parse(r.text) as { syncedLyrics?: string | null; plainLyrics?: string | null; instrumental?: boolean };
  if (j.syncedLyrics) return parseLrc(j.syncedLyrics);
  if (j.plainLyrics) return j.plainLyrics.split('\n').map((text) => ({ text }));
  return [];
}
export const downloadTranscoded = (ref: string, maxBitrate: number) => call<{ url: string; ext: string; size?: number; headers?: Record<string, string> } | null>(ref, (p, id) => p.downloadTranscoded?.(id, maxBitrate), null);
export const downloadParts = (ref: string) => call<DownloadParts | null>(ref, (p, id) => p.downloadParts?.(id), null);
export const lanDownload = (ref: string, fileName: string) => call<{ id: string; path: string } | null>(ref, (p, id) => p.lanDownload?.(id, fileName), null);
/** Signets gardés sur l'appareil, pour les sources sans signets côté serveur (tout sauf Audiobookshelf) */
export const localMarks = createStore<Record<string, Bookmark[]>>('umh_bookmarks', {}, false);
async function serverMarks(ref: string): Promise<boolean> {
  try {
    return !!(await providerFor(splitRef(ref).instanceId)).bookmarks;
  } catch {
    return false;
  }
}
export const canBookmark = async (_ref: string) => true;
export const bookmarks = async (ref: string): Promise<Bookmark[]> =>
  (await serverMarks(ref)) ? call<Bookmark[]>(ref, (p, id) => p.bookmarks?.(id), []) : [...(localMarks.get()[ref] ?? [])].sort((a, b) => a.time - b.time);
export const saveBookmark = async (ref: string, b: Bookmark, isNew: boolean): Promise<void> => {
  if (await serverMarks(ref)) return call<void>(ref, (p, id) => p.saveBookmark?.(id, b, isNew), undefined);
  localMarks.set((all) => {
    const list = (all[ref] ?? []).filter((x) => Math.abs(x.time - b.time) > 0.5);
    return { ...all, [ref]: [...list, b] };
  });
};
export const deleteBookmark = async (ref: string, time: number): Promise<void> => {
  if (await serverMarks(ref)) return call<void>(ref, (p, id) => p.deleteBookmark?.(id, time), undefined);
  localMarks.set((all) => ({ ...all, [ref]: (all[ref] ?? []).filter((x) => Math.abs(x.time - time) > 0.5) }));
};

/* ------------------------------------------------------------ Playlists */

export async function canEditPlaylists(sourceId: string): Promise<boolean> {
  try {
    return !!(await providerFor(sourceId)).addToPlaylist;
  } catch {
    return false;
  }
}

/** Playlists modifiables d'une source (références complètes source:id) */
export async function editablePlaylists(sourceId: string): Promise<PlaylistRef[]> {
  const p = await providerFor(sourceId);
  return ((await p.playlists?.()) ?? []).map((pl) => ({ ...pl, id: `${sourceId}:${pl.id}` }));
}

/** Ajoute des éléments (même source) à une playlist ; playlistRef null = nouvelle playlist. Renvoie la référence de la playlist. */
export async function addToPlaylist(playlistRef: string | null, itemRefs: string[], name?: string, kind?: 'audio' | 'video'): Promise<string> {
  const sourceId = splitRef(playlistRef ?? itemRefs[0]).instanceId;
  const p = await providerFor(sourceId);
  if (!p.addToPlaylist) throw new Error(tr("Cette source ne permet pas de modifier les playlists"));
  const ids = itemRefs.map((r) => splitRef(r).localId);
  const id = await p.addToPlaylist(playlistRef ? splitRef(playlistRef).localId : null, ids, name, kind);
  return `${sourceId}:${id}`;
}

/** Retire des éléments d'une playlist ; children = contenu actuel de la playlist, dans l'ordre */
export async function removeFromPlaylist(playlistRef: string, children: MediaItem[], remove: Set<number>): Promise<void> {
  const { instanceId, localId } = splitRef(playlistRef);
  const p = await providerFor(instanceId);
  if (!p.removeFromPlaylist) throw new Error(tr("Cette source ne permet pas de modifier les playlists"));
  const entries = children
    .map((c, index) => ({ localId: splitRef(c.id).localId, index, entryId: (c.extra as { playlistItemId?: string | number } | undefined)?.playlistItemId?.toString() }))
    .filter((e) => remove.has(e.index));
  if (entries.length) await p.removeFromPlaylist(localId, entries);
}

export async function canReorderPlaylist(playlistRef: string): Promise<boolean> {
  try {
    return !!(await providerFor(splitRef(playlistRef).instanceId)).movePlaylistItem;
  } catch {
    return false;
  }
}

export async function movePlaylistItem(playlistRef: string, children: MediaItem[], from: number, to: number): Promise<void> {
  const { instanceId, localId } = splitRef(playlistRef);
  const p = await providerFor(instanceId);
  if (!p.movePlaylistItem) throw new Error(tr("Cette source ne permet pas de modifier les playlists"));
  const entries = children.map((c, index) => ({ localId: splitRef(c.id).localId, index, entryId: (c.extra as { playlistItemId?: string | number } | undefined)?.playlistItemId?.toString() }));
  await p.movePlaylistItem(localId, entries, from, to);
}

export async function deletePlaylist(playlistRef: string): Promise<void> {
  const { instanceId, localId } = splitRef(playlistRef);
  const p = await providerFor(instanceId);
  if (!p.deletePlaylist) throw new Error(tr("Cette source ne permet pas de modifier les playlists"));
  await p.deletePlaylist(localId);
}

/** Jeu rétro prêt à lancer */
export async function getGame(ref: string): Promise<GameInfo> {
  const { instanceId, localId } = splitRef(ref);
  const p = await providerFor(instanceId);
  if (!p.game) throw new Error(tr("Cette source ne propose pas de jeux"));
  return p.game(localId);
}

/* ------------------------------------------------------------ Lecteur de BD */

export async function getPages(ref: string, opts: { online?: boolean } = {}): Promise<ReaderInfo> {
  const { instanceId, localId } = splitRef(ref);
  const off = opts.online ? null : offlineReader(ref);
  if (off) {
    // Téléchargé : pages locales, et position du serveur si on la connaît (lecture sur un autre appareil)
    if (!pendingPages.get()[ref]) {
      const on = await providerFor(instanceId)
        .then((p) => withTimeout(p.getPages!(localId), 5000))
        .catch(() => null);
      if (on && on.count === off.count && on.start > 0) off.start = on.start;
    }
    return off;
  }
  const p = await providerFor(instanceId);
  if (!p.getPages) throw new Error(tr("Cette source ne propose pas de lecteur"));
  return p.getPages(localId);
}

export async function reportPage(ref: string, page: number, count: number): Promise<void> {
  notePage(ref, page);
  try {
    const { instanceId, localId } = splitRef(ref);
    const p = await providerFor(instanceId);
    await p.reportPage?.(localId, page, count);
    clearProgress(ref);
  } catch (e) {
    // Hors ligne : renvoyée au serveur au retour du réseau
    queueProgress(ref, page, count);
    throw e;
  }
}

/** Progression lue hors ligne → serveur (au démarrage et au retour du réseau) */
export async function flushOfflineProgress(): Promise<void> {
  for (const [ref, v] of Object.entries(pendingPages.get())) {
    try {
      const { instanceId, localId } = splitRef(ref);
      await (await providerFor(instanceId)).reportPage?.(localId, v.page, v.count);
      clearProgress(ref);
    } catch {
      /* toujours hors ligne */
    }
  }
}

/* ----------------------------------------------------------------- Lecture */

export interface StreamOpts {
  transcode?: boolean;
  maxBitrate?: number;
  audioIndex?: number;
  subtitleBurnIndex?: number;
  /** Lecteur natif ExoPlayer : demande le fichier d'origine (il sait tout décoder) */
  native?: boolean;
  /** Lecture sur un autre appareil : le flux est choisi pour lui, pas pour le téléphone */
  cast?: CastTarget;
  /** Cet appareil ne lit pas le format d'origine : flux converti par le serveur */
  convert?: boolean;
  /** Position de départ d'un flux converti en continu (secondes) */
  castStart?: number;
}

export async function getStream(ref: string, opts: StreamOpts = {}): Promise<StreamInfo & { ref: string }> {
  const { instanceId, localId } = splitRef(ref);
  // Titre téléchargé : lecture du fichier local, même sans réseau
  const downloaded = async (native?: boolean) => {
    const f = await localStream(ref, native).catch(() => null);
    const lp = getLocalProgress(ref);
    return f && { ref, ...f, startPosition: lp && lp.duration && lp.position < lp.duration * 0.92 ? lp.position : undefined };
  };
  // Vers un autre appareil, le serveur passe d'abord : lui seul sait convertir le format
  const offline = !opts.transcode && !opts.maxBitrate && !opts.cast ? await downloaded(opts.native) : null;
  if (offline) return offline;
  const s = settingsStore.get();
  const merged: StreamOpts = { ...opts };
  if (merged.maxBitrate === undefined && s.maxBitrate > 0) merged.maxBitrate = s.maxBitrate;
  if (merged.transcode === undefined && s.preferTranscode && !merged.cast) merged.transcode = true;
  let info: StreamInfo;
  try {
    info = await (await providerFor(instanceId)).getStreamInfo(localId, merged);
  } catch (e) {
    const f = opts.cast ? await downloaded(true) : null;
    if (f) return f;
    throw e;
  }
  const local = getLocalProgress(ref);
  if (local && local.position > 20 && local.duration && local.position < local.duration * 0.92 && (!info.startPosition || new Date(local.updatedAt).getTime() > Date.now() - 7 * 86400_000)) {
    info.startPosition = Math.max(info.startPosition ?? 0, local.position);
  }
  return { ref, ...info };
}

export async function remoteControl(ref: string, action: string, value?: number | string): Promise<unknown> {
  const { instanceId, localId } = splitRef(ref);
  const p = await providerFor(instanceId);
  if (!p.control) throw new Error(tr("Cette source ne supporte pas la télécommande"));
  return p.control(localId, action, value);
}

/** Envoie un flux vers un appareil Kodi (« Lire sur Kodi »). */
export async function sendToKodi(kodiSourceId: string, url: string): Promise<void> {
  const p = await providerFor(kodiSourceId);
  if (!p.control) throw new Error(tr("Source Kodi invalide"));
  await p.control('', 'open', url);
}

/** Positions qui n'ont pas pu être envoyées (lecture hors ligne) : renvoyées dès que le réseau revient */
const pendingProgress = createStore<Record<string, { position: number; duration: number; at: number }>>('umh_pending_progress', {}, false);

const traktSent = new Set<string>();

export async function reportPlayback(ref: string, state: PlaybackState, position: number, duration: number, ctx?: Record<string, unknown>): Promise<void> {
  const { instanceId, localId } = splitRef(ref);
  if (instanceId === 'rec') return;
  // Film ou épisode vu (90 %) : ajouté à l'historique Trakt
  if (state === 'stop' && duration > 0 && position / duration >= 0.9 && !traktSent.has(ref)) {
    const it = cachedItem(ref);
    if (it && (it.type === 'movie' || it.type === 'episode')) {
      traktSent.add(ref);
      void import('../lib/trakt').then((t) => t.traktMarkWatched(it)).catch(() => traktSent.delete(ref));
      if (settingsStore.get().simklToken) void import('../lib/simkl').then((t) => t.simklMarkWatched(it)).catch((e: Error) => console.warn(e.message));
      if (it.type === 'episode') void import('../lib/anime').then((a) => a.animeMarkWatched(it)).catch((e: Error) => console.warn(e.message));
    }
  }
  try {
    const p = await providerFor(instanceId);
    if (!p.reportPlayback) return;
    await p.reportPlayback(localId, state, position, duration, ctx);
    if (state === 'stop' && duration > 0 && position / duration >= 0.9) {
      const it = cachedItem(ref);
      if (it?.type === 'episode') void import('../lib/downloadActions').then((d) => d.afterEpisodeWatched(it));
    }
    if (pendingProgress.get()[ref]) pendingProgress.set(({ [ref]: _, ...rest }) => rest);
  } catch {
    if (state !== 'start' && position > 0) pendingProgress.set((s) => ({ ...s, [ref]: { position, duration, at: Date.now() } }));
  }
}

let flushing = false;
/** Renvoie les positions en attente (fin de lecture à la position enregistrée). */
export async function flushPendingProgress(): Promise<void> {
  if (flushing || typeof navigator !== 'undefined' && navigator.onLine === false) return;
  flushing = true;
  try {
    for (const [ref, v] of Object.entries(pendingProgress.get())) {
      // Au-delà de 30 jours, la position n'a plus d'intérêt
      if (Date.now() - v.at > 30 * 86400_000) {
        pendingProgress.set(({ [ref]: _, ...rest }) => rest);
        continue;
      }
      const { instanceId, localId } = splitRef(ref);
      try {
        const p = await providerFor(instanceId);
        await p.reportPlayback?.(localId, 'stop', v.position, v.duration);
        pendingProgress.set(({ [ref]: _, ...rest }) => rest);
      } catch {
        /* toujours hors ligne : on réessaiera */
      }
    }
    for (const [ref, w] of Object.entries(pendingWatched.get())) {
      if (typeof w !== 'object' || Date.now() - w.at > 30 * 86400_000) {
        pendingWatched.set(({ [ref]: _, ...rest }) => rest);
        continue;
      }
      const { instanceId, localId } = splitRef(ref);
      try {
        const p = await providerFor(instanceId);
        await p.setWatched?.(localId, w.v);
        pendingWatched.set(({ [ref]: _, ...rest }) => rest);
      } catch {
        /* toujours injoignable */
      }
    }
  } finally {
    flushing = false;
  }
}

/** Synchronisation différée : au retour du réseau, au retour dans l'app et au démarrage */
export function initProgressSync(): void {
  window.addEventListener('online', () => void flushPendingProgress());
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void flushPendingProgress());
  setTimeout(() => void flushPendingProgress(), 5000);
}

/** `fromSync` : changement venu d'une synchronisation, à ne pas renvoyer à Trakt */
export async function setWatched(item: MediaItem, v: boolean, opts: { fromSync?: boolean } = {}): Promise<void> {
  if (!opts.fromSync && settingsStore.get().traktTwoWay) void import('../lib/trakt').then((t) => t.traktSetWatched(item, v)).catch(() => {});
  if (!opts.fromSync && settingsStore.get().simklToken) void import('../lib/simkl').then((t) => t.simklSetWatched(item, v)).catch(() => {});
  setLocalWatched(item.id, v);
  const cur = itemCache.get(item.id);
  if (cur) itemCache.set(item.id, { ...cur, watched: v, progress: v ? undefined : cur.progress });
  const { instanceId, localId } = splitRef(item.id);
  try {
    const p = await providerFor(instanceId);
    if (p.setWatched) await p.setWatched(localId, v);
    if (pendingWatched.get()[item.id] !== undefined) pendingWatched.set(({ [item.id]: _, ...rest }) => rest);
  } catch (e) {
    // Serveur injoignable (hors ligne) : gardé et renvoyé dès que le réseau revient
    pendingWatched.set((s) => ({ ...s, [item.id]: { v, at: Date.now() } }));
    if (typeof navigator !== 'undefined' && navigator.onLine !== false) throw e;
  }
}

/** « Vu / non vu » marqués hors ligne, renvoyés au retour du réseau */
const pendingWatched = createStore<Record<string, { v: boolean; at: number }>>('umh_pending_watched', {}, false);

export async function setFavorite(item: MediaItem, v: boolean, opts: { fromSync?: boolean } = {}): Promise<void> {
  if (!opts.fromSync && settingsStore.get().plexWatchlist) void import('../lib/plexWatchlist').then((p) => p.plexWatchlistSet(item, v)).catch(() => {});
  setLocalFavorite(item, v);
  const { instanceId, localId } = splitRef(item.id);
  const p = await providerFor(instanceId);
  if (p.setFavorite) await p.setFavorite(localId, v).catch(() => undefined);
}

/** Épisode / fichier suivant : via la source si elle sait, sinon déduit de la saison ou du dossier. */
export async function nextUp(item: MediaItem): Promise<MediaItem | null> {
  const { instanceId, localId } = splitRef(item.id);
  // Source injoignable : la suite se cherche dans les téléchargements
  const p = await providerFor(instanceId).catch(() => null);
  if (p?.nextEpisode) {
    try {
      const n = await p.nextEpisode(localId);
      if (n) return remember([n])[0];
      if (item.type === 'episode') return null;
    } catch {
      /* repli générique */
    }
  }
  let siblings: MediaItem[] = [];
  if (item.seasonId) siblings = await getChildren(item.seasonId).catch(() => []);
  else if (item.albumId) siblings = await getChildren(item.albumId).catch(() => []);
  else if (typeof item.extra?.path === 'string') {
    const path = item.extra.path as string;
    const parent = path.slice(0, path.lastIndexOf('/') + 1) || '/';
    siblings = await getChildren(`${instanceId}:${encodeURIComponent(parent)}`).catch(() => []);
  }
  const playable = siblings.filter((s) => !s.isFolder && s.extra?.playable !== false);
  const i = playable.findIndex((s) => s.id === item.id);
  return i >= 0 ? playable[i + 1] ?? null : null;
}

/** Liste de lecture : éléments jouables qui suivent (album, dossier, saison). */
export async function playableSiblings(item: MediaItem): Promise<MediaItem[]> {
  let parent: string | undefined = item.albumId ?? item.seasonId;
  if (!parent && typeof item.extra?.path === 'string') {
    const path = item.extra.path as string;
    parent = `${item.provider}:${encodeURIComponent(path.slice(0, path.lastIndexOf('/') + 1) || '/')}`;
  }
  if (!parent) return [item];
  const sib = await getChildren(parent).catch(() => [] as MediaItem[]);
  const playable = sib.filter((s) => !s.isFolder && s.extra?.playable !== false);
  return playable.length ? playable : [item];
}

export async function channelList(ref: string): Promise<MediaItem[]> {
  const { instanceId } = splitRef(ref);
  const p = (await providerFor(instanceId)) as DirectProvider & { channelList?: () => Promise<MediaItem[]> };
  if (p.channelList) return p.channelList();
  // Serveurs (Jellyfin, Emby, Plex…) : les chaînes de leurs bibliothèques de télévision
  const kept = channelCache.get(instanceId);
  if (kept && Date.now() - kept.at < 5 * 60_000) return kept.items;
  const libs = (await p.listLibraries()).filter((l) => l.type === 'channel');
  const items = (await Promise.all(libs.map((l) => p.listItems(l.id, { limit: 5000 }).then((r) => r.items).catch(() => [] as MediaItem[])))).flat();
  if (items.length) channelCache.set(instanceId, { at: Date.now(), items });
  return items;
}
const channelCache = new Map<string, { at: number; items: MediaItem[] }>();

/* ------------------------------------------------------------ Personnes */

/** Titres d'une personne dans toutes les sources (l'identifiant sert pour la source d'origine). */
export async function personWorks(name: string, origin?: { provider: string; id?: string }): Promise<{ items: MediaItem[]; bio?: string; image?: string; born?: string; place?: string }> {
  const providers = (await enabledProviders()).filter((p) => p.personWorks);
  const res = await Promise.all(
    providers.map((p) =>
      withTimeout(p.personWorks!({ name, id: origin?.provider === p.source.id ? origin.id : undefined }), 20000, p.source.name).catch(() => null),
    ),
  );
  const items: MediaItem[] = [];
  const out: { items: MediaItem[]; bio?: string; image?: string; born?: string; place?: string } = { items };
  for (const r of res) {
    if (!r) continue;
    items.push(...remember(r.items));
    out.bio ??= r.bio;
    out.image ??= r.image;
    out.born ??= r.born;
    out.place ??= r.place;
  }
  return out;
}

/* ------------------------------------------------------------ Guide TV et enregistreur */

/** Programmes des chaînes (références) entre deux instants, par référence de chaîne. */
export async function tvGuide(providerId: string, channelRefs: string[], from: number, to: number): Promise<Record<string, GuideProgram[]>> {
  const p = await providerFor(providerId);
  if (!p.guide) return {};
  const local = channelRefs.map((r) => splitRef(r).localId);
  const res = await p.guide(local, from, to);
  const out: Record<string, GuideProgram[]> = {};
  channelRefs.forEach((r, i) => {
    if (res[local[i]]) out[r] = res[local[i]];
  });
  return out;
}

export async function guideFile(ref: string): Promise<{ url: string; ids: string[] } | null> {
  const { instanceId, localId } = splitRef(ref);
  return (await (await providerFor(instanceId)).guideFile?.(localId)) ?? null;
}

export async function dvr(providerId: string): Promise<DirectProvider | null> {
  const p = await providerFor(providerId).catch(() => null);
  return p?.record && p.timers ? p : null;
}

export async function listRecordings(providerId: string): Promise<MediaItem[]> {
  const p = await providerFor(providerId);
  return p.recordings ? remember(await p.recordings()) : [];
}

export type { HomeRow };
