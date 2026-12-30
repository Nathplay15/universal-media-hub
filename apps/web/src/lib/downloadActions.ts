import type { MediaItem, StreamInfo } from '@umh/types';
import { downloadParts, downloadTranscoded, getChildren, getPages, getStream, lanDownload } from '../direct/engine';
import { downloadPages, unfinishedPageDownloads } from './offlineBooks';
import { httpText } from '../direct/http';
import { saveOfflineSubs, type OfflineSub } from './offlineSubs';
import { Downloads } from '../plugins';
import { canUseDownloads, downloadOf, downloadsStore, stamp, refreshDownloads, removeDownload, type DownloadEntry } from './downloads';
import { createStore, historyStore, settingsStore, watchedStore } from './store';
import { toast } from '../ui/toast';
import { navigate } from './router';
import { tr } from '../i18n';

const VIDEO = new Set(['movie', 'episode', 'video']);
const AUDIO = new Set(['track', 'book']);

export function canDownload(it: MediaItem): boolean {
  // BD et livres : copiés page par page dans l'app (aucun fichier Android nécessaire)
  if (it.type === 'comic') return typeof indexedDB !== 'undefined';
  return canUseDownloads() && (VIDEO.has(it.type) || AUDIO.has(it.type) || it.type === 'season') && !it.isFolder;
}

/** Reprend les copies depuis un partage réseau interrompues (appli fermée) */
export async function resumeLanDownloads(): Promise<void> {
  await refreshDownloads().catch(() => {});
  for (const d of Object.values(downloadsStore.get()).filter((x) => x.lanId && x.state === 'paused' && x.fileName)) {
    const r = await lanDownload(d.ref, d.fileName!).catch(() => null);
    if (r) downloadsStore.set((cur) => (cur[d.ref] ? { ...cur, [d.ref]: { ...cur[d.ref], lanId: r.id, path: r.path, state: 'running' } } : cur));
  }
}

/** Reprend les BD dont le téléchargement a été interrompu (appli fermée, réseau coupé) */
export async function resumePageDownloads(): Promise<void> {
  for (const d of unfinishedPageDownloads()) {
    const info = await getPages(d.ref, { online: true }).catch(() => null);
    if (info) void downloadPages(d.item, info);
  }
}

function extFor(it: MediaItem, url: string, container?: unknown): string {
  const fromUrl = new URL(url).pathname.match(/\.([a-z0-9]{2,4})$/i)?.[1];
  if (fromUrl && !/^(php|aspx?)$/i.test(fromUrl)) return fromUrl.toLowerCase();
  const c = typeof container === 'string' ? container.split(',')[0].trim().toLowerCase() : '';
  if (c) return c === 'matroska' ? 'mkv' : c;
  return AUDIO.has(it.type) ? 'm4a' : 'mp4';
}

const QUALITY_LABEL: Record<number, string> = { 8_000_000: '1080p', 4_000_000: '720p', 2_000_000: '480p', 1_000_000: '360p' };

/** Sous-titres texte enregistrés avec le titre, pour les avoir hors ligne */
async function saveSubtitles(ref: string, st: StreamInfo, original: boolean): Promise<void> {
  const lang = settingsStore.get().subLang;
  const tracks = st.subtitles
    .filter((t) => !t.url.startsWith('burn:') && /^https?:/i.test(t.url))
    .sort((a, b) => Number(!!b.default) - Number(!!a.default) || Number(!!b.language?.toLowerCase().startsWith(lang)) - Number(!!a.language?.toLowerCase().startsWith(lang)))
    .slice(0, 10);
  // Fichier d'origine : ses sous-titres image (PGS…) restent lisibles par ExoPlayer
  const out: OfflineSub[] = original ? st.subtitles.filter((t) => t.url.startsWith('burn:') && t.ordinal !== undefined).map((t) => ({ id: t.id, label: t.label, language: t.language, format: t.format, ordinal: t.ordinal, text: '' })) : [];
  for (const t of tracks) {
    const r = await httpText(t.url, { headers: st.extra?.headers as Record<string, string> | undefined, timeoutMs: 30000 }).catch(() => null);
    if (r?.ok && r.text.trim()) out.push({ id: t.id, label: t.label, language: t.language, format: t.format, default: t.default, text: r.text });
  }
  if (out.length) await saveOfflineSubs(ref, out);
}

/** Téléchargements automatiques (podcasts, séries suivies) : toujours en Wi-Fi, pour ne pas manger le forfait */
async function startOne(it: MediaItem, auto = false): Promise<void> {
  const wifiOnly = () => auto || settingsStore.get().downloadWifiOnly;
  if (downloadOf(it.id)) return;
  if (it.type === 'comic') {
    const info = await getPages(it.id, { online: true });
    if (!info.count) throw new Error(tr("Aucune page dans ce tome"));
    void downloadPages(it, info);
    return;
  }
  // Partage réseau : copie native du fichier (le gestionnaire Android n'y a pas accès)
  const name = it.title.replace(/[#%?/\\]/g, ' ').slice(0, 80);
  const lanName = `${name} [${it.id.replace(/[^a-z0-9]/gi, '').slice(-8)}].${(it.extra?.ext as string | undefined) ?? (decodeURIComponent(it.id).match(/\.([a-z0-9]{2,4})$/i)?.[1] ?? 'bin')}`;
  const lan = await lanDownload(it.id, lanName);
  if (lan) {
    downloadsStore.set((cur) => ({ ...cur, [it.id]: { ref: it.id, item: { ...it, progress: undefined }, dmId: -1, path: lan.path, state: 'queued', bytes: 0, total: it.size ?? 0, ...stamp(), lanId: lan.id, fileName: lanName } }));
    return;
  }
  // Livre audio en plusieurs fichiers : chacun téléchargé, lus à la suite hors ligne
  if (AUDIO.has(it.type)) {
    const multi = await downloadParts(it.id).catch(() => null);
    if (multi && multi.parts.length > 1) {
      const base = it.title.replace(/[#%?/\\]/g, ' ').slice(0, 60);
      const tag = it.id.replace(/[^a-z0-9]/gi, '').slice(-8);
      const parts: NonNullable<DownloadEntry['parts']> = [];
      for (const [i, p] of multi.parts.entries()) {
        const r = await Downloads.start({ url: p.url, fileName: `${base} [${tag}] ${String(i + 1).padStart(3, '0')}.${p.ext}`, title: `${it.title} · ${i + 1}/${multi.parts.length}`, wifiOnly: wifiOnly(), volume: settingsStore.get().downloadVolume });
        parts.push({ dmId: r.id, path: r.path, duration: p.duration });
      }
      downloadsStore.set((cur) => ({ ...cur, [it.id]: { ref: it.id, item: { ...it, progress: undefined }, dmId: parts[0].dmId, path: parts[0].path, state: 'queued', bytes: 0, total: it.size ?? 0, ...stamp(), parts, chapters: multi.chapters.length ? multi.chapters : undefined } }));
      return;
    }
  }
  const st = await getStream(it.id, { native: true });
  const video = VIDEO.has(it.type) && !st.extra?.isAudio;
  const original = !!st.url && st.kind === 'direct' && /^https?:/i.test(st.url) && !st.isLive;
  const wanted = video ? settingsStore.get().downloadQuality : 0;
  let url = st.url ?? '';
  let ext = '';
  let headers = st.extra?.headers as Record<string, string> | undefined;
  let quality: string | undefined;
  let size = it.size ?? 0;
  if (video && (wanted || !original)) {
    // Qualité réduite, ou titre que le serveur ne sait envoyer qu'en transcodé
    const br = wanted || 4_000_000;
    const t = await downloadTranscoded(it.id, br).catch(() => null);
    if (t) {
      url = t.url;
      ext = t.ext;
      headers = t.headers ?? headers;
      quality = QUALITY_LABEL[br] ?? `${Math.round(br / 1e6)} Mb/s`;
      size = t.size ?? 0;
    } else if (!original) throw new Error(tr("ce titre n'est disponible qu'en flux transcodé"));
  } else if (!original) throw new Error(tr("ce titre n'est disponible qu'en flux transcodé"));
  const base = [it.seriesTitle, it.seasonNumber !== undefined && it.episodeNumber !== undefined ? `S${String(it.seasonNumber).padStart(2, '0')}E${String(it.episodeNumber).padStart(2, '0')}` : '', it.title].filter(Boolean).join(' - ');
  const fileName = `${base.replace(/[#%?]/g, ' ').slice(0, 80)} [${it.id.replace(/[^a-z0-9]/gi, '').slice(-8)}].${ext || extFor(it, url, st.extra?.container)}`;
  const r = await Downloads.start({ url, fileName, title: quality ? `${base || it.title} · ${quality}` : base || it.title, headers, wifiOnly: wifiOnly(), volume: settingsStore.get().downloadVolume });
  downloadsStore.set((cur) => ({ ...cur, [it.id]: { ref: it.id, item: { ...it, progress: undefined }, dmId: r.id, path: r.path, state: 'queued', bytes: 0, total: size, ...stamp(), quality, estimated: !!quality, chapters: st.chapters?.length ? st.chapters.map((c) => ({ start: c.start, title: c.title })) : undefined } }));
  if (video) void saveSubtitles(it.id, st, !quality).catch(() => {});
}

/** Conteneurs téléchargeables d'un coup : saison, série, album, playlist, collection ou série de BD */
const CONTAINERS = new Set(['season', 'show', 'album', 'playlist', 'collection']);
export const canDownloadAll = (it: MediaItem) => CONTAINERS.has(it.type) && (canUseDownloads() || typeof indexedDB !== 'undefined');

/** Titres téléchargeables d'un conteneur (sous-dossiers compris : saisons d'une série, tomes d'une BD…) */
async function collect(it: MediaItem, depth = 0, out: MediaItem[] = []): Promise<MediaItem[]> {
  for (const c of await getChildren(it.id).catch(() => [] as MediaItem[])) {
    if (out.length >= 1000) break;
    if ((c.isFolder || CONTAINERS.has(c.type)) && depth < 3) await collect(c, depth + 1, out);
    else if (canDownload(c) && c.type !== 'season') out.push(c);
  }
  return out;
}

/** Télécharge un ou plusieurs titres, ou tout le contenu d'un conteneur. */
export async function downloadItem(what: MediaItem | MediaItem[]): Promise<void> {
  try {
    const all: MediaItem[] = [];
    for (const it of [what].flat()) all.push(...(CONTAINERS.has(it.type) ? await collect(it) : [it]));
    const list = all.filter((e) => !downloadOf(e.id));
    if (!list.length) {
      toast(all.length ? tr("Tout est déjà téléchargé") : tr("Rien à télécharger ici"), 'info');
      return;
    }
    if (list.length > 25 && !window.confirm(tr("Télécharger {0} éléments ?", [list.length]))) return;
    let ok = 0;
    const errors: string[] = [];
    for (const e of list) {
      try {
        await startOne(e);
        ok++;
      } catch (err) {
        errors.push(`${e.title} : ${(err as Error).message}`);
      }
    }
    if (ok) toast(list.length > 1 ? tr("{0} téléchargement(s) lancé(s)", [ok]) : tr("Téléchargement lancé"), 'ok', { label: tr("Voir"), run: () => navigate('/downloads') });
    // Un épisode pris à la main : la suite peut se préparer toute seule (proposé une seule fois par série)
    const ep = ok ? list[0] : undefined;
    const show = ep?.type === 'episode' ? ep.seriesId : undefined;
    if (ep && show && !autoSeriesStore.get()[show] && !offeredStore.get().includes(show)) {
      offeredStore.set((l) => [...l, show].slice(-200));
      toast(tr("Garder toujours 3 épisodes d'avance de {0} ?", [ep.seriesTitle ?? tr("cette série")]), 'info', { label: tr("Oui"), run: () => setAutoSeries({ id: show, provider: ep.provider, type: 'show', title: ep.seriesTitle ?? ep.title }, 3) }, 7000);
    }
    if (errors.length) toast(tr("Impossible de télécharger {0}", [errors[0]]), 'err');
    void refreshDownloads();
  } catch (e) {
    toast((e as Error).message, 'err');
  }
}

/* ------------------------------------------------------------ Podcasts : nouveaux épisodes téléchargés tout seuls */

/** Podcasts suivis → épisodes déjà vus (seuls les épisodes publiés ensuite sont téléchargés) */
export const autoPodcastsStore = createStore<Record<string, { title: string; seen: string[] }>>('umh_auto_podcasts', {}, false);

export async function toggleAutoPodcast(it: MediaItem): Promise<void> {
  if (autoPodcastsStore.get()[it.id]) {
    autoPodcastsStore.set(({ [it.id]: _, ...rest }) => rest);
    toast(tr("Téléchargement automatique désactivé"), 'info');
    return;
  }
  try {
    const eps = await getChildren(it.id);
    autoPodcastsStore.set((s) => ({ ...s, [it.id]: { title: it.title, seen: eps.map((e) => e.id) } }));
    toast(tr("Les nouveaux épisodes seront téléchargés automatiquement"), 'ok');
  } catch (e) {
    toast((e as Error).message, 'err');
  }
}

let checking = false;
export async function checkAutoPodcasts(): Promise<void> {
  if (checking || !canUseDownloads()) return;
  checking = true;
  let count = 0;
  try {
    for (const [ref, sub] of Object.entries(autoPodcastsStore.get())) {
      try {
        const eps = await getChildren(ref);
        const fresh = eps.filter((e) => !sub.seen.includes(e.id)).slice(0, 3);
        for (const e of fresh) await startOne(e, true).then(() => count++).catch(() => {});
        const seen = Array.from(new Set([...sub.seen, ...eps.map((e) => e.id)])).slice(-500);
        autoPodcastsStore.set((s) => (s[ref] ? { ...s, [ref]: { ...s[ref], seen } } : s));
      } catch {
        /* source injoignable : on réessaiera */
      }
    }
  } finally {
    checking = false;
  }
  if (count) {
    toast(tr("{0} nouvel(s) épisode(s) en téléchargement", [count]), 'ok', { label: tr("Voir"), run: () => navigate('/downloads') });
    void refreshDownloads();
  }
}

/* ------------------------------------------------------------ Séries : les prochains épisodes toujours prêts hors ligne */

/** Séries suivies → nombre d'épisodes non vus à garder téléchargés */
export const autoSeriesStore = createStore<Record<string, { title: string; count: number }>>('umh_auto_series', {}, false);

/** Séries pour lesquelles la question a déjà été posée */
const offeredStore = createStore<string[]>('umh_auto_offered', []);

export function setAutoSeries(it: MediaItem, count: number): void {
  if (!count) {
    autoSeriesStore.set(({ [it.id]: _, ...rest }) => rest);
    toast(tr("Téléchargement automatique désactivé"), 'info');
    return;
  }
  autoSeriesStore.set((s) => ({ ...s, [it.id]: { title: it.title, count } }));
  toast(tr("Les {0} prochains épisodes non vus restent téléchargés, ceux déjà vus sont supprimés", [count]), 'ok');
  void checkAutoSeries(it.id);
}

/* ------------------------------------------------------------ Playlists gardées hors ligne et à jour */

/** Playlists suivies → titres téléchargés pour elles (ceux-là seuls sont supprimés quand ils quittent la playlist) */
export const autoPlaylistsStore = createStore<Record<string, { title: string; ids: string[] }>>('umh_auto_playlists', {}, false);

export async function toggleAutoPlaylist(it: MediaItem): Promise<void> {
  if (autoPlaylistsStore.get()[it.id]) {
    autoPlaylistsStore.set(({ [it.id]: _, ...rest }) => rest);
    toast(tr("La playlist n'est plus mise à jour ; ses titres restent téléchargés"), 'info');
    return;
  }
  autoPlaylistsStore.set((s) => ({ ...s, [it.id]: { title: it.title, ids: [] } }));
  toast(tr("Playlist gardée hors ligne : les titres ajoutés se téléchargent en Wi-Fi, les titres retirés s'effacent"), 'ok', undefined, 6000);
  await checkAutoPlaylists(it.id);
}

/** Titres à effacer : téléchargés pour cette playlist, sortis d'elle, et absents des autres playlists suivies */
export const leaving = (kept: string[], now: string[], others: string[][]): string[] => kept.filter((id) => !now.includes(id) && !others.some((o) => o.includes(id)));

let checkingLists = false;
export async function checkAutoPlaylists(only?: string): Promise<void> {
  if (checkingLists || !canUseDownloads()) return;
  checkingLists = true;
  let started = 0;
  try {
    for (const [ref, sub] of Object.entries(autoPlaylistsStore.get())) {
      if (only && ref !== only) continue;
      try {
        const songs = (await getChildren(ref)).filter((x) => AUDIO.has(x.type)).slice(0, 500);
        // Réponse vide d'une playlist remplie : serveur en vrac plutôt que playlist vidée, on ne supprime rien
        if (!songs.length && sub.ids.length) continue;
        const now = songs.map((x) => x.id);
        const others = Object.entries(autoPlaylistsStore.get()).filter(([k]) => k !== ref).map(([, o]) => o.ids);
        for (const id of leaving(sub.ids, now, others)) await removeDownload(id);
        const ids = sub.ids.filter((id) => now.includes(id));
        for (const x of songs) {
          if (!autoPlaylistsStore.get()[ref]) break;
          if (downloadOf(x.id)) continue;
          await startOne(x, true).then(() => (started++, ids.push(x.id))).catch(() => {});
        }
        autoPlaylistsStore.set((s) => (s[ref] ? { ...s, [ref]: { ...s[ref], ids: [...new Set(ids)] } } : s));
      } catch {
        /* source injoignable : on réessaiera */
      }
    }
  } finally {
    checkingLists = false;
  }
  if (started) {
    toast(tr("{0} titre(s) en téléchargement", [started]), 'ok', { label: tr("Voir"), run: () => navigate('/downloads') });
    void refreshDownloads();
  }
}

let checkingSeries = false;
export async function checkAutoSeries(only?: string): Promise<void> {
  if (checkingSeries || !canUseDownloads()) return;
  checkingSeries = true;
  let started = 0;
  try {
    for (const [ref, sub] of Object.entries(autoSeriesStore.get())) {
      if (only && ref !== only) continue;
      try {
        const seasons = (await getChildren(ref)).filter((x) => x.type === 'season' && x.seasonNumber !== 0).sort((a, b) => (a.seasonNumber ?? 0) - (b.seasonNumber ?? 0));
        const watched = new Set<string>();
        const next: MediaItem[] = [];
        for (const season of seasons) {
          const eps = (await getChildren(season.id)).filter((e) => e.type === 'episode');
          for (const e of eps) {
            if (e.watched) watched.add(e.id);
            else if (next.length < sub.count) next.push(e);
          }
        }
        // Épisodes vus : place libérée
        for (const d of Object.values(downloadsStore.get())) {
          if (d.item.seriesId === ref && watched.has(d.ref)) await removeDownload(d.ref);
        }
        for (const e of next) {
          if (downloadOf(e.id)) continue;
          await startOne(e, true).then(() => started++).catch(() => {});
        }
      } catch {
        /* source injoignable : on réessaiera */
      }
    }
  } finally {
    checkingSeries = false;
  }
  if (started) {
    toast(tr("{0} épisode(s) en téléchargement", [started]), 'ok', { label: tr("Voir"), run: () => navigate('/downloads') });
    void refreshDownloads();
  }
}

/** Films et épisodes téléchargés et vus depuis plus de N jours : supprimés pour libérer de la place */
export async function cleanWatchedDownloads(): Promise<number> {
  const days = settingsStore.get().autoDeleteWatched;
  if (!days) return 0;
  const limit = Date.now() - days * 86400000;
  const hist = historyStore.get();
  const seen = watchedStore.get();
  let n = 0;
  for (const d of Object.values(downloadsStore.get())) {
    if (d.state !== 'done' || !['movie', 'episode', 'video'].includes(d.item.type)) continue;
    const h = hist[d.ref];
    const watched = h?.watched || seen[d.ref];
    // Date de visionnage : historique local, sinon date du téléchargement
    const at = Date.parse(h?.updatedAt ?? d.addedAt);
    if (watched && at < limit) {
      await removeDownload(d.ref);
      n++;
    }
  }
  if (n) toast(tr("{0} téléchargement(s) déjà vu(s) supprimé(s)", [n]), 'info');
  return n;
}

export function initAutoPodcasts(): void {
  const check = () => {
    void checkAutoPodcasts();
    void checkAutoSeries();
    void checkAutoPlaylists();
    void cleanWatchedDownloads();
  };
  setTimeout(check, 20000);
  setInterval(check, 6 * 3600 * 1000);
  // Retour dans l'app (après un épisode regardé ailleurs, par exemple) : au plus toutes les 30 min
  let last = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - last > 30 * 60000) {
      last = Date.now();
      void checkAutoSeries();
      void checkAutoPlaylists();
    }
  });
}

/** À la fin d'un épisode : prépare la suite s'il fait partie d'une série suivie. */
export function afterEpisodeWatched(it: MediaItem): void {
  const ref = Object.keys(autoSeriesStore.get()).find((r) => r === it.seriesId);
  if (ref) setTimeout(() => void checkAutoSeries(ref), 5000);
}
