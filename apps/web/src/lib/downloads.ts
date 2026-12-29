import { Capacitor } from '@capacitor/core';
import type { MediaItem, StreamInfo } from '@umh/types';
import { Downloads, LanFiles } from '../plugins';
import { createStore, goodItem, settingsStore } from './store';
import { currentProfileId, isKids } from './profiles';
import { allowedByParental, ratingAge } from './parental';
import { tr } from '../i18n';
import { breaksStore } from './ads';
import { deleteOfflineSubs, offlineSubtitleTracks } from './offlineSubs';
import { deletePages } from './bookPages';

/** Téléchargements hors ligne (fichiers dans le dossier de l'app, gérés par Android). */
export interface DownloadEntry {
  ref: string;
  item: MediaItem;
  dmId: number;
  path: string;
  state: 'queued' | 'running' | 'paused' | 'done' | 'failed';
  bytes: number;
  total: number;
  addedAt: string;
  /** Qualité réduite choisie au téléchargement (absent = fichier d'origine) */
  quality?: string;
  /** Taille estimée (téléchargement transcodé : le serveur ne l'annonce pas) */
  estimated?: boolean;
  /** « pages » : BD ou livre enregistré page par page dans l'app (pas de fichier Android) */
  kind?: 'file' | 'pages';
  mode?: 'images' | 'book';
  /** Sens de lecture annoncé par le serveur */
  direction?: 'ltr' | 'rtl' | 'vertical';
  pages?: number;
  pagesDone?: number;
  /** Dernière page lue sur l'appareil */
  lastPage?: number;
  /** Livre audio en plusieurs fichiers : une entrée Android par fichier, lus à la suite */
  parts?: { dmId: number; path: string; duration: number; state?: DownloadEntry['state']; bytes?: number; total?: number }[];
  /** Copie native depuis un partage réseau (SMB, FTP, SFTP, WebDAV) */
  lanId?: string;
  fileName?: string;
  /** Chapitres gardés pour la lecture hors ligne */
  chapters?: { start: number; title: string }[];
  /** Profil enfant qui l'a demandé : il y avait accès, il le garde */
  by?: string;
}

/** Un fichier est déjà sur l'appareil : on répare l'entrée tant qu'elle reste lisible, on ne l'écarte pas pour une date */
function goodDownload(d: DownloadEntry): boolean {
  if (typeof d.addedAt !== 'string') d.addedAt = '';
  return goodItem(d.item) && typeof d.ref === 'string';
}

export const downloadsStore = createStore<Record<string, DownloadEntry>>('umh_downloads', {}, false, goodDownload);

/** Date et profil d'un nouveau téléchargement */
export const stamp = (): { addedAt: string; by?: string } => ({ addedAt: new Date().toISOString(), by: isKids ? currentProfileId : undefined });

/**
 * Les fichiers sont communs à tous les profils : un profil enfant ne voit que ce qu'il a demandé lui-même, ce qu'un
 * parent a choisi pour lui, et les films et épisodes dont l'âge est connu et permis.
 */
export function mayUse(d: DownloadEntry): boolean {
  if (!isKids || d.by === currentProfileId) return true;
  const { kidsTitles, kidsLibraries, parentalMaxAge } = settingsStore.get();
  if (kidsTitles.some((k) => k.id === d.ref || k.id === d.item.seriesId)) return true;
  // Bibliothèque d'origine inconnue ici : sans âge connu, on ne montre rien
  if (kidsLibraries.length || parentalMaxAge) return ratingAge(d.item.officialRating) !== null && allowedByParental(d.item);
  return true;
}
export const myDownloads = (all: Record<string, DownloadEntry> = downloadsStore.get()): DownloadEntry[] => (isKids ? Object.values(all).filter(mayUse) : Object.values(all));

export const canUseDownloads = () => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Downloads');

export function downloadOf(ref: string): DownloadEntry | undefined {
  return downloadsStore.get()[ref];
}

/** Met à jour l'état des téléchargements en cours auprès d'Android. */
/** Copies depuis un partage réseau : état donné par le plugin ; inconnue (appli relancée) = en pause, reprise plus tard */
async function refreshLan(): Promise<void> {
  const lan = Object.values(downloadsStore.get()).filter((d) => d.lanId && (d.state === 'queued' || d.state === 'running'));
  if (!lan.length) return;
  const { items } = await LanFiles.downloadStatus({ ids: lan.map((d) => d.lanId!) });
  const byId = new Map(items.map((s) => [s.id, s]));
  downloadsStore.set((cur) => {
    const next = { ...cur };
    for (const d of lan) {
      const s = byId.get(d.lanId!);
      if (!next[d.ref]) continue;
      next[d.ref] = s ? { ...next[d.ref], state: s.state, bytes: s.bytes, total: s.total > 0 ? s.total : d.total } : { ...next[d.ref], state: 'paused' };
    }
    return next;
  });
}

export async function refreshDownloads(): Promise<void> {
  if (canUseDownloads()) await refreshLan().catch(() => {});
  const all = downloadsStore.get();
  const pending = Object.values(all).filter((d) => d.kind !== 'pages' && !d.lanId && d.state !== 'done' && d.state !== 'failed');
  if (!pending.length || !canUseDownloads()) return;
  const ids = pending.flatMap((d) => (d.parts ? d.parts.map((p) => p.dmId) : [d.dmId]));
  const { items } = await Downloads.status({ ids });
  const byId = new Map(items.map((s) => [s.id, s]));
  downloadsStore.set((cur) => {
    const next = { ...cur };
    for (const d of pending) {
      if (d.parts) {
        // Plusieurs fichiers : état d'ensemble (terminé quand tous le sont)
        const parts = d.parts.map((p) => {
          const st = byId.get(p.dmId);
          return st ? { ...p, state: st.state, bytes: st.bytes, total: st.state === 'done' ? st.bytes : st.total } : { ...p, state: 'failed' as const };
        });
        const states = parts.map((p) => p.state);
        const state: DownloadEntry['state'] = states.includes('failed') ? 'failed' : states.every((x) => x === 'done') ? 'done' : states.includes('running') ? 'running' : states.includes('paused') ? 'paused' : 'queued';
        const bytes = parts.reduce((a, p) => a + (p.bytes ?? 0), 0);
        const known = parts.filter((p) => (p.total ?? 0) > 0);
        // Taille totale estimée d'après la durée tant que tous les fichiers ne l'annoncent pas
        const total = state === 'done' ? bytes : known.length === parts.length ? known.reduce((a, p) => a + (p.total ?? 0), 0) : Math.max(d.total, bytes);
        next[d.ref] = { ...d, parts, state, bytes, total };
        continue;
      }
      const s = byId.get(d.dmId);
      // Absent du gestionnaire : annulé depuis la notification
      next[d.ref] = s ? { ...d, state: s.state, bytes: s.bytes, total: s.state === 'done' ? s.bytes : s.total > 0 ? s.total : Math.max(d.total, s.bytes) } : { ...d, state: 'failed' };
    }
    return next;
  });
}

export async function removeDownload(ref: string): Promise<void> {
  const d = downloadOf(ref);
  if (!d) return;
  if (d.kind === 'pages') void deletePages(ref);
  else if (d.lanId) await LanFiles.cancelDownload({ id: d.lanId, path: d.path }).catch(() => {});
  else if (d.parts) for (const p of d.parts) await Downloads.remove({ id: p.dmId, path: p.path }).catch(() => {});
  else await Downloads.remove({ id: d.dmId, path: d.path }).catch(() => {});
  void deleteOfflineSubs(ref);
  downloadsStore.set((cur) => {
    const next = { ...cur };
    delete next[ref];
    return next;
  });
}

/** Flux local d'un titre téléchargé (ExoPlayer lit le fichier, la WebView passe par Capacitor). */
export async function localStream(ref: string, native?: boolean): Promise<StreamInfo | null> {
  let d = downloadOf(ref);
  if (!d) return null;
  if (d.state !== 'done') {
    await refreshDownloads().catch(() => {});
    d = downloadOf(ref);
    if (d?.state !== 'done') return null;
  }
  const fileUrl = (path: string) => {
    const f = `file://${encodeURI(path)}`;
    return native ? f : Capacitor.convertFileSrc(f);
  };
  let start = 0;
  const parts = d.parts?.map((p) => {
    const part = { url: fileUrl(p.path), start, duration: p.duration };
    start += p.duration;
    return part;
  });
  return {
    // Chaîne enregistrée en plusieurs pistes : une petite liste HLS à côté des fichiers
    kind: d.path.endsWith('.m3u8') ? 'hls' : 'direct',
    segments: breaksStore.get()[ref]?.map((b) => ({ type: 'ads' as const, ...b })),
    url: parts ? parts[0].url : fileUrl(d.path),
    duration: parts ? start : d.item.duration,
    chapters: d.chapters,
    subtitles: await offlineSubtitleTracks(ref).catch(() => []),
    audioTracks: [],
    qualities: [],
    extra: { playMethod: d.quality ? tr("Hors ligne · {0}", [d.quality]) : tr("Hors ligne"), offline: true, isAudio: d.item.type === 'track' || d.item.type === 'book', parts },
  };
}

export function fmtBytes(n: number): string {
  if (n >= 1e9) return tr("{0} Go", [(n / 1e9).toFixed(1).replace('.', ',')]);
  if (n >= 1e6) return tr("{0} Mo", [Math.round(n / 1e6)]);
  return tr("{0} Ko", [Math.max(0, Math.round(n / 1e3))]);
}
