import type { MediaItem } from '@umh/types';
import { navigate } from './router';
import { locale } from '../i18n';

/** Photos affichées à côté de celle qu'on ouvre (dossier, album, chronologie) : on y navigue d'un geste */
let set: MediaItem[] = [];
export function notePhotos(items: MediaItem[]): void {
  const l = items.filter((i) => i.type === 'photo');
  if (l.length) set = l;
}
export const photosAround = (ref: string): MediaItem[] => (set.some((i) => i.id === ref) ? set : []);
export const openPhoto = (ref: string, show = false): void => navigate(`/photo?ref=${encodeURIComponent(ref)}${show ? '&show=1' : ''}`);

/** Date et lieu de la prise de vue */
export const photoCaption = (it: MediaItem): string => {
  const d = new Date(String(it.extra?.takenAt ?? ''));
  return [Number.isNaN(+d) ? '' : d.toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }), it.extra?.place].filter(Boolean).join(' · ');
};
