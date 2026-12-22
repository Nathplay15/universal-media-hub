import type { MediaItem } from '@umh/types';
import { navigate, routes } from './router';
import { playQueue } from '../player/audioStore';
import { playableSiblings } from '../direct/engine';
import { haptic } from './theme';
import { openPhoto } from './photos';

const DETAIL_TYPES = new Set(['movie', 'show', 'season', 'episode', 'album', 'artist', 'collection', 'playlist', 'podcast', 'book', 'game']);

export function isAudio(it: MediaItem): boolean {
  return it.type === 'track' || it.type === 'book' || (!!it.extra?.podcast && !it.extra?.isVideo);
}

/** Élément issu d'un explorateur de fichiers sans métadonnées riches. */
export function isBareFile(it: MediaItem): boolean {
  return typeof it.extra?.path === 'string' && !it.poster && !it.overview;
}

/** Ouvre la fiche, le dossier ou lance directement la lecture selon le type. */
export function openItem(it: MediaItem): void {
  haptic();
  if (it.type === 'photo') return openPhoto(it.id);
  if (it.type === 'folder' || (it.isFolder && !DETAIL_TYPES.has(it.type))) return navigate(routes.browse(it.id));
  if (it.type === 'channel') return navigate(routes.play(it.id));
  if (it.type === 'comic') return navigate(routes.read(it.id));
  if (it.type === 'track') return void playItem(it);
  if (isBareFile(it) && it.type !== 'show') return void playItem(it);
  if (DETAIL_TYPES.has(it.type) || it.overview || it.poster) return navigate(routes.item(it.id));
  return void playItem(it);
}

/** Lance la lecture : lecteur audio pour la musique / les podcasts, lecteur vidéo sinon. */
export async function playItem(it: MediaItem, context?: MediaItem[]): Promise<void> {
  haptic(12);
  if (it.type === 'book') return playQueue([it], 0);
  if (it.type === 'comic') return navigate(routes.read(it.id));
  if (it.type === 'game') return navigate(routes.game(it.id));
  if (it.type === 'photo') return openPhoto(it.id);
  if (isAudio(it)) {
    let queue = context?.filter(isAudio);
    if (!queue || !queue.length) queue = (await playableSiblings(it).catch(() => [it])).filter(isAudio);
    if (!queue.some((q) => q.id === it.id)) queue = [it, ...queue];
    playQueue(queue, queue.findIndex((q) => q.id === it.id));
    return;
  }
  navigate(routes.play(it.id));
}

export function playFromStart(it: MediaItem): void {
  navigate(routes.play(it.id, '&start=0'));
}
