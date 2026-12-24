import type { MediaItem } from '@umh/types';
import { downloadsStore } from './downloads';
import { tr } from '../i18n';

const ready = (): MediaItem[] => Object.values(downloadsStore.get()).filter((d) => d.state === 'done').map((d) => d.item);

/** Fiche connue grâce aux téléchargements : le titre lui-même, ou sa saison, sa série, son album */
export function offlineItem(ref: string): MediaItem | undefined {
  const own = downloadsStore.get()[ref]?.item;
  if (own) return own;
  const all = ready();
  const base = (from: MediaItem) => ({ id: ref, provider: from.provider, year: from.year, genres: from.genres, poster: from.type === 'track' ? from.poster : undefined, backdrop: from.backdrop, isFolder: true });
  const ep = all.find((x) => x.type === 'episode' && (x.seasonId === ref || x.seriesId === ref));
  if (ep?.seasonId === ref) return { ...base(ep), type: 'season', title: tr("Saison {0}", [ep.seasonNumber ?? 1]), seasonNumber: ep.seasonNumber, seriesId: ep.seriesId, seriesTitle: ep.seriesTitle };
  if (ep) return { ...base(ep), type: 'show', title: ep.seriesTitle ?? ep.title };
  const song = all.find((x) => x.albumId === ref);
  return song && { ...base(song), type: 'album', title: song.album ?? song.title, artist: song.artist };
}

/** Contenu téléchargé d'une saison, d'une série ou d'un album */
export function offlineChildren(ref: string): MediaItem[] {
  const all = ready();
  const inside = all.filter((x) => x.seasonId === ref || x.albumId === ref);
  if (inside.length) return inside.sort((a, b) => (a.episodeNumber ?? 0) - (b.episodeNumber ?? 0));
  const seasons = new Set(all.filter((x) => x.type === 'episode' && x.seriesId === ref && x.seasonId).map((x) => x.seasonId!));
  return [...seasons].map((s) => offlineItem(s)!).sort((a, b) => (a.seasonNumber ?? 0) - (b.seasonNumber ?? 0));
}
