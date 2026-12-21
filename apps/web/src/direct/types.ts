import type { Library, ListOpts, ListResult, MediaItem, StreamInfo } from '@umh/types';
import type { DirectSource } from './vault';

export interface HomeRow {
  id: string;
  title: string;
  items: MediaItem[];
  /** Forme des cartes : affiche (2:3), paysage (16:9) ou carré (musique, chaînes) */
  shape?: 'poster' | 'landscape' | 'square';
  /** Priorité d'affichage (plus petit = plus haut) */
  priority?: number;
}

export interface HealthResult {
  ok: boolean;
  error?: string;
  detail?: string;
}

export type PlaybackState = 'start' | 'progress' | 'pause' | 'stop';

export interface DirectProvider {
  source: DirectSource;
  health(): Promise<HealthResult>;
  listLibraries(): Promise<Library[]>;
  listItems(libraryId: string, opts?: ListOpts): Promise<ListResult>;
  getItem(localId: string): Promise<MediaItem | null>;
  getChildren(localId: string): Promise<MediaItem[]>;
  search(q: string, limit?: number): Promise<MediaItem[]>;
  getStreamInfo(localId: string, opts?: { transcode?: boolean; maxBitrate?: number; audioIndex?: number }): Promise<StreamInfo>;
  control?(localId: string, action: string, value?: number | string): Promise<unknown>;
  /** Rangées spécifiques à la source pour l'accueil (Reprendre, À suivre, Ajouts récents…) */
  homeRows?(): Promise<HomeRow[]>;
  setWatched?(localId: string, watched: boolean): Promise<void>;
  setFavorite?(localId: string, favorite: boolean): Promise<void>;
  reportPlayback?(localId: string, state: PlaybackState, position: number, duration: number, ctx?: Record<string, unknown>): Promise<void>;
  related?(localId: string): Promise<MediaItem[]>;
  /** Épisode suivant (sinon déduit génériquement des enfants de la saison) */
  nextEpisode?(localId: string): Promise<MediaItem | null>;
  genres?(libraryId: string): Promise<string[]>;
  /** Lecteur de BD : pages d'un tome ou chapitre */
  getPages?(localId: string): Promise<ReaderInfo>;
  reportPage?(localId: string, page: number, count: number): Promise<void>;
  /** Paroles d'une piste (start en secondes si synchronisées) */
  lyrics?(localId: string): Promise<LyricLine[]>;
  /** Vidéo transcodée par le serveur pour un téléchargement plus léger (MPEG-TS : lisible et navigable hors ligne) */
  downloadTranscoded?(localId: string, maxBitrate: number): Promise<{ url: string; ext: string; size?: number; headers?: Record<string, string> }>;
  /** Signets d'un livre audio */
  bookmarks?(localId: string): Promise<Bookmark[]>;
  saveBookmark?(localId: string, b: Bookmark, isNew: boolean): Promise<void>;
  deleteBookmark?(localId: string, time: number): Promise<void>;
}

export interface LyricLine { start?: number; text: string }
export interface Bookmark { time: number; title: string }

export interface ReaderInfo {
  count: number;
  /** Adresse de la page (0 = première) */
  pageUrl: (i: number) => string;
  /** Page où reprendre (0 = début) */
  start: number;
  /** Adresse de secours si la page ne s'affiche pas (ex. conversion JPEG côté serveur) */
  altUrl?: (i: number) => string;
  /** Adresse calculée à la demande (ex. image contenue dans une page EPUB) */
  resolveUrl?: (i: number) => Promise<string>;
  /** Livre (EPUB texte) : chaque « page » est un chapitre en HTML, adresses relatives à `base` */
  book?: (i: number) => Promise<{ html: string; base: string }>;
}
