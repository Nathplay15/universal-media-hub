import type { MediaItem } from '@umh/types';
import { getItem, getStream, listItems, listLibraries, localTrailer, type StreamOpts } from '../direct/engine';
import { withTimeout } from '../direct/http';
import { nativePlayerEnabled } from '../player/nativeVideo';
import { syncStore } from './syncplay';
import { getLocalProgress, settingsStore } from './store';

export interface Trailer { item: MediaItem; stream: Awaited<ReturnType<typeof getStream>>; opts: StreamOpts }

/** Mode cinéma : seulement pour un film lancé depuis le début, seul devant l'écran */
export function cinemaWanted(item: MediaItem, start: string | null, startPosition = 0): boolean {
  if (!settingsStore.get().cinemaTrailers || item.type !== 'movie' || item.extra?.trailer || syncStore.get().group) return false;
  if (start !== null && start !== '') return parseFloat(start) < 5;
  const p = getLocalProgress(item.id);
  return settingsStore.get().resumeMode === 'never' || (startPosition < 15 && !(p && p.position > 15 && p.position < p.duration * 0.92));
}

/** Bandes-annonces de films pas encore vus, rangées sur le même serveur. Rien si le serveur n'en a pas ou tarde trop. */
export async function trailersBefore(item: MediaItem, count = settingsStore.get().cinemaTrailers): Promise<Trailer[]> {
  const out: Trailer[] = [];
  const work = async () => {
    const libs = (await listLibraries()).filter((l) => l.provider === item.provider && l.type === 'movie');
    const own = libs.find((l) => l.id === item.libraryId) ?? libs[0];
    if (!own) return;
    const all = (await listItems(own.provider, own.id, { sort: 'random', filter: 'unwatched', limit: 40 })).items.filter((m) => m.id !== item.id && !m.watched);
    // Le serveur annonce parfois lesquels en ont une : ceux-là d'abord
    all.sort((a, b) => Number(!!b.extra?.localTrailers) - Number(!!a.extra?.localTrailers));
    for (let i = 0; i < Math.min(all.length, 24) && out.length < count; i += 6) {
      await Promise.all(all.slice(i, i + 6).map(async (m) => {
        const ref = await localTrailer(m.id).catch(() => null);
        if (!ref || out.length >= count) return;
        const opts: StreamOpts = nativePlayerEnabled(ref, false) ? { native: true } : {};
        const [it, stream] = await Promise.all([getItem(ref).catch(() => null), getStream(ref, opts)]).catch(() => [null, null] as const);
        if (stream?.url && out.length < count) out.push({ item: { ...(it ?? m), id: ref, type: 'video', title: m.title, year: m.year, poster: m.poster, backdrop: m.backdrop, extra: { trailer: true } }, stream, opts });
      }));
    }
  };
  await withTimeout(work(), 6000).catch(() => {});
  return out.slice(0, count);
}
