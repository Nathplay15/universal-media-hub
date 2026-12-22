import { Capacitor } from '@capacitor/core';
import type { MediaItem } from '@umh/types';
import { createStore } from './store';
import { fmtClock } from './format';
import { HomeWidget } from '../plugins';
import { tr } from '../i18n';

/** Un moment gardé dans une vidéo (signet) */
export interface Moment {
  id: string;
  ref: string;
  /** Secondes depuis le début */
  t: number;
  title: string;
  seriesTitle?: string;
  code?: string;
  image?: string;
  tmdbId?: string;
  imdbId?: string;
  type: MediaItem['type'];
  at: number;
}

export const momentsStore = createStore<Moment[]>('umh_moments', [], false);

export function momentsOf(ref: string, all = momentsStore.get()): Moment[] {
  return all.filter((m) => m.ref === ref).sort((a, b) => a.t - b.t);
}

/** Garde un moment ; un moment à moins de 5 s d'un autre déjà enregistré le remplace. */
export function addMoment(item: MediaItem, t: number): Moment {
  const code = item.type === 'episode' && item.seasonNumber !== undefined && item.episodeNumber !== undefined ? `S${item.seasonNumber}E${item.episodeNumber}` : undefined;
  const m: Moment = {
    id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    ref: item.id,
    t: Math.max(0, Math.floor(t)),
    title: item.title,
    seriesTitle: item.seriesTitle,
    code,
    image: item.thumb ?? item.backdrop ?? item.poster,
    tmdbId: item.extra?.tmdbId as string | undefined,
    imdbId: item.extra?.imdbId as string | undefined,
    type: item.type,
    at: Date.now(),
  };
  momentsStore.set((l) => [m, ...l.filter((x) => !(x.ref === m.ref && Math.abs(x.t - m.t) < 5))].slice(0, 500));
  return m;
}

export function removeMoment(id: string): void {
  momentsStore.set((l) => l.filter((m) => m.id !== id));
}

/** Texte partagé : titre, minutage et lien public (jamais l'adresse du serveur) */
export function momentText(m: Moment): string {
  const name = m.seriesTitle ? `${m.seriesTitle}${m.code ? ` · ${m.code}` : ''} · ${m.title}` : m.title;
  const link = m.tmdbId && m.type === 'movie' ? `https://www.themoviedb.org/movie/${m.tmdbId}` : m.imdbId && /^tt\d+$/.test(m.imdbId) ? `https://www.imdb.com/title/${m.imdbId}/` : '';
  return [tr("{0} — à {1}", [name, fmtClock(m.t)]), link].filter(Boolean).join('\n');
}

export async function shareMoment(m: Moment): Promise<'shared' | 'copied' | 'failed'> {
  const text = momentText(m);
  try {
    if (Capacitor.isNativePlatform()) {
      await HomeWidget.share({ text, title: m.title });
      return 'shared';
    }
    if (navigator.share) {
      await navigator.share({ text, title: m.title });
      return 'shared';
    }
  } catch (e) {
    // Partage annulé par l'utilisateur : rien d'autre à faire
    if ((e as Error).name === 'AbortError') return 'failed';
  }
  try {
    await navigator.clipboard.writeText(text);
    return 'copied';
  } catch {
    return 'failed';
  }
}
