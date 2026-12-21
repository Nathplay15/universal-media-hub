import { Capacitor } from '@capacitor/core';
import type { MediaItem, StreamInfo } from '@umh/types';
import { Downloads } from '../plugins';
import { createStore } from './store';
import { tr } from '../i18n';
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
  pages?: number;
  pagesDone?: number;
  /** Dernière page lue sur l'appareil */
  lastPage?: number;
}

export const downloadsStore = createStore<Record<string, DownloadEntry>>('umh_downloads', {}, false);

export const canUseDownloads = () => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Downloads');

export function downloadOf(ref: string): DownloadEntry | undefined {
  return downloadsStore.get()[ref];
}

/** Met à jour l'état des téléchargements en cours auprès d'Android. */
export async function refreshDownloads(): Promise<void> {
  const all = downloadsStore.get();
  const pending = Object.values(all).filter((d) => d.kind !== 'pages' && d.state !== 'done' && d.state !== 'failed');
  if (!pending.length || !canUseDownloads()) return;
  const { items } = await Downloads.status({ ids: pending.map((d) => d.dmId) });
  const byId = new Map(items.map((s) => [s.id, s]));
  downloadsStore.set((cur) => {
    const next = { ...cur };
    for (const d of pending) {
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
  const file = `file://${encodeURI(d.path)}`;
  return {
    kind: 'direct',
    url: native ? file : Capacitor.convertFileSrc(file),
    duration: d.item.duration,
    subtitles: await offlineSubtitleTracks(ref).catch(() => []),
    audioTracks: [],
    qualities: [],
    extra: { playMethod: d.quality ? tr("Hors ligne · {0}", [d.quality]) : tr("Hors ligne"), offline: true, isAudio: d.item.type === 'track' || d.item.type === 'book' },
  };
}

export function fmtBytes(n: number): string {
  if (n >= 1e9) return tr("{0} Go", [(n / 1e9).toFixed(1).replace('.', ',')]);
  if (n >= 1e6) return tr("{0} Mo", [Math.round(n / 1e6)]);
  return tr("{0} Ko", [Math.max(0, Math.round(n / 1e3))]);
}
