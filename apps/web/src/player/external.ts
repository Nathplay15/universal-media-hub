import { Capacitor } from '@capacitor/core';
import type { MediaItem, StreamInfo } from '@umh/types';
import { ExternalPlayer } from '../plugins';
import { recordPlayStart, recordProgress, settingsStore } from '../lib/store';
import { isKids } from '../lib/profiles';
import { reportPlayback } from '../direct/engine';
import { tr } from '../i18n';

/** Lecteurs externes connus (proposés même avant la détection, dans cet ordre) */
export const KNOWN_PLAYERS: { id: string; name: string }[] = [
  { id: 'org.videolan.vlc', name: 'VLC' },
  { id: 'com.mxtech.videoplayer.ad', name: 'MX Player' },
  { id: 'com.mxtech.videoplayer.pro', name: 'MX Player Pro' },
  { id: 'com.brouken.player', name: 'Just Player' },
  { id: 'org.xbmc.kodi', name: 'Kodi' },
];

/** Les applications qui renvoient la position d'arrêt (reprise synchronisée) */
export const RETURNS_POSITION = new Set(['org.videolan.vlc', 'com.mxtech.videoplayer.ad', 'com.mxtech.videoplayer.pro', 'com.brouken.player']);

export function externalAvailable(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('ExternalPlayer');
}

/** Lecture confiée à une autre application ? Jamais en profil enfant (le temps d'écran ne serait plus compté), ni pour un fichier téléchargé. */
export function useExternalFor(offline: boolean): boolean {
  return settingsStore.get().videoPlayer === 'external' && !isKids && !offline && externalAvailable();
}

export async function listExternalPlayers(): Promise<{ id: string; name: string }[]> {
  if (!externalAvailable()) return [];
  try {
    return (await ExternalPlayer.list()).apps;
  } catch {
    return [];
  }
}

/** Position de départ : celle demandée, sinon la reprise connue (mêmes règles que le lecteur intégré) */
export function externalStart(item: MediaItem, stream: StreamInfo, startAt: number | undefined, resumeMode = settingsStore.get().resumeMode): number {
  if (startAt !== undefined) return startAt;
  const p = stream.startPosition ?? 0;
  if (resumeMode === 'never' || p <= 15) return 0;
  const d = stream.duration ?? item.duration ?? 0;
  return !d || p < d * 0.95 ? p : 0;
}

/** Résultat renvoyé par le lecteur externe → position (secondes) et durée, ou null si l'application ne dit rien */
export function externalResult(r: { positionMs: number; durationMs: number; endBy: string }, fallbackDuration: number): { position: number; duration: number } | null {
  const duration = r.durationMs > 0 ? r.durationMs / 1000 : fallbackDuration;
  if (r.endBy === 'playback_completion' && duration > 0) return { position: duration, duration };
  if (r.positionMs < 0) return null;
  return { position: r.positionMs / 1000, duration };
}

/** Ouvre la vidéo dans le lecteur externe, puis enregistre la position d'arrêt. Lève une erreur lisible si aucun lecteur n'est installé. */
export async function playExternal(item: MediaItem, stream: StreamInfo, startAt?: number): Promise<void> {
  const url = stream.url;
  if (!url) throw new Error(tr("Aucun flux disponible pour cet élément"));
  const start = externalStart(item, stream, startAt);
  const title = item.seriesTitle
    ? `${item.seriesTitle}${item.seasonNumber !== undefined && item.episodeNumber !== undefined ? ` · S${item.seasonNumber}E${item.episodeNumber}` : ''} · ${item.title}`
    : item.title;
  const subtitles = stream.subtitles.filter((s) => /^https?:/i.test(s.url)).map((s) => ({ url: s.url, name: s.label }));
  const headers = stream.extra?.headers as Record<string, string> | undefined;
  recordPlayStart(item);
  void reportPlayback(item.id, 'start', start, stream.duration ?? item.duration ?? 0);
  const openedAt = Date.now();
  let r;
  try {
    r = await ExternalPlayer.open({ url, app: settingsStore.get().externalApp || undefined, title, positionMs: Math.round(start * 1000), subtitles, headers });
  } catch (e) {
    if ((e as Error).message === 'no_player') throw new Error(tr("Aucun lecteur vidéo externe installé. Installe VLC ou MX Player, ou repasse sur le lecteur Media Hub dans Réglages → Lecture."));
    throw e;
  }
  const fallbackDuration = stream.duration ?? item.duration ?? 0;
  const res = externalResult(r, fallbackDuration);
  if (!res) return; // Kodi et les lecteurs qui ne renvoient rien : on ne touche pas à la reprise
  const watchedSecs = Math.min((Date.now() - openedAt) / 1000, Math.max(0, res.position - start));
  recordProgress(item, res.position, res.duration, watchedSecs);
  void reportPlayback(item.id, 'stop', res.position, res.duration);
}
