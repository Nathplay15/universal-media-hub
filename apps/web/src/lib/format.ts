import type { MediaItem } from '@umh/types';
import { tr, locale } from '../i18n';

export function fmtClock(sec: number): string {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

export function fmtDuration(sec?: number): string {
  if (!sec || !isFinite(sec)) return '';
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  if (h > 0) return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`;
  return `${Math.max(1, m)} min`;
}

export function fmtRemaining(pos: number, dur: number): string {
  const r = Math.max(0, dur - pos);
  return r < 60 ? tr("Bientôt fini") : `${fmtDuration(r)} restantes`;
}

export function endsAt(sec: number): string {
  const d = new Date(Date.now() + sec * 1000);
  return d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
}

export function typeLabel(t: string): string {
  return (
    {
      movie: tr("Film"), show: tr("Série"), season: tr("Saison"), episode: tr("Épisode"), track: tr("Titre"), channel: tr("Chaîne"), video: tr("Vidéo"), folder: tr("Dossier"),
      album: tr("Album"), artist: tr("Artiste"), podcast: tr("Podcast"), playlist: tr("Playlist"), collection: 'Collection', book: tr("Livre audio"), comic: tr("Tome"), photo: tr("Photo"), game: tr("Jeu"),
    } as Record<string, string>
  )[t] ?? t;
}

export function epCode(it: MediaItem): string {
  if (it.seasonNumber === undefined && it.episodeNumber === undefined) return '';
  const s = it.seasonNumber !== undefined ? `S${String(it.seasonNumber).padStart(2, '0')}` : '';
  const e = it.episodeNumber !== undefined ? `E${String(it.episodeNumber).padStart(2, '0')}` : '';
  return `${s}${e}`;
}

/** Ligne secondaire courte pour une carte. */
export function subLine(it: MediaItem): string {
  switch (it.type) {
    case 'episode':
      return [epCode(it), it.seriesTitle].filter(Boolean).join(' · ');
    case 'album':
      return [it.artist, it.year].filter(Boolean).join(' · ');
    case 'track':
      return [it.artist, it.album].filter(Boolean).join(' · ');
    case 'channel':
      return (it.extra?.nowTitle as string) ?? (it.channelNumber ? tr("Chaîne {0}", [it.channelNumber]) : tr("En direct"));
    case 'season':
      return it.childCount ? tr("{0} épisodes", [it.childCount]) : '';
    case 'show':
      return [it.year, it.childCount ? tr("{0} saison{1}", [it.childCount, it.childCount > 1 ? 's' : '']) : ''].filter(Boolean).join(' · ');
    case 'folder':
      return it.childCount ? tr("{0} éléments", [it.childCount]) : tr("Dossier");
    case 'book':
      return [it.artist, it.duration ? fmtDuration(it.duration) : ''].filter(Boolean).join(' · ');
    case 'game':
      return [it.extra?.console, it.year].filter(Boolean).join(' · ');
    case 'podcast':
      return [it.artist, it.childCount ? tr("{0} épisodes", [it.childCount]) : ''].filter(Boolean).join(' · ');
    default:
      return [it.year, it.duration ? fmtDuration(it.duration) : ''].filter(Boolean).join(' · ');
  }
}

export function relDate(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(+d)) return '';
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return tr("à l'instant");
  if (diff < 3600) return tr("il y a {0} min", [Math.round(diff / 60)]);
  if (diff < 86400) return tr("il y a {0} h", [Math.round(diff / 3600)]);
  if (diff < 86400 * 7) return tr("il y a {0} j", [Math.round(diff / 86400)]);
  return d.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: diff > 86400 * 300 ? 'numeric' : undefined });
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('');
}

/** Couleur stable dérivée d'une chaîne (tuiles, avatars). */
export function hueOf(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return h;
}

export function gradientFor(s: string): string {
  const h = hueOf(s);
  return `linear-gradient(135deg, hsl(${h} 70% 52%), hsl(${(h + 40) % 360} 75% 40%))`;
}
