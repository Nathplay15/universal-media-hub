import type { Library, ListOpts, ListResult, MediaItem, StreamInfo } from '@umh/types';
import type { DirectSource } from './vault';
import type { EpisodeProbe } from '../plugins';
import type { SyncApi } from '../lib/syncplay';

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

/** Fiche d'une personne et ses titres dans une source */
export interface PersonInfo {
  items: MediaItem[];
  bio?: string;
  image?: string;
  born?: string;
  place?: string;
}

/** Programme du guide TV (heures en millisecondes) */
export interface GuideProgram {
  id: string;
  /** Identifiant local de la chaîne */
  channel: string;
  title: string;
  start: number;
  stop: number;
  desc?: string;
  episodeTitle?: string;
  category?: string;
  isSeries?: boolean;
  /** Enregistrement programmé (DVR) */
  timerId?: string;
  seriesTimerId?: string;
  /** Déjà commencé ou terminé, et encore disponible chez le fournisseur : référence à lire */
  replay?: string;
}

/** Enregistrement programmé sur le serveur */
export interface LiveTimer {
  id: string;
  title: string;
  channelName?: string;
  start: number;
  stop: number;
  series?: boolean;
  status?: string;
}

/** Famille d'appareil distant (formats acceptés) */
export type CastTarget = 'chromecast' | 'dlna' | 'fcast';

export type PlaybackState = 'start' | 'progress' | 'pause' | 'stop';

export interface DirectProvider {
  source: DirectSource;
  health(): Promise<HealthResult>;
  listLibraries(): Promise<Library[]>;
  listItems(libraryId: string, opts?: ListOpts): Promise<ListResult>;
  getItem(localId: string): Promise<MediaItem | null>;
  getChildren(localId: string): Promise<MediaItem[]>;
  search(q: string, limit?: number): Promise<MediaItem[]>;
  /** Recherche limitée à certaines bibliothèques (profil enfant) */
  searchIn?(q: string, limit: number, libraryIds: string[]): Promise<MediaItem[]>;
  getStreamInfo(localId: string, opts?: { transcode?: boolean; maxBitrate?: number; audioIndex?: number; native?: boolean; cast?: CastTarget; convert?: boolean; castStart?: number }): Promise<StreamInfo>;
  control?(localId: string, action: string, value?: number | string): Promise<unknown>;
  /** Rangées spécifiques à la source pour l'accueil (Reprendre, À suivre, Ajouts récents…) */
  homeRows?(): Promise<HomeRow[]>;
  setWatched?(localId: string, watched: boolean): Promise<void>;
  setFavorite?(localId: string, favorite: boolean): Promise<void>;
  reportPlayback?(localId: string, state: PlaybackState, position: number, duration: number, ctx?: Record<string, unknown>): Promise<void>;
  related?(localId: string): Promise<MediaItem[]>;
  /** Bande-annonce stockée sur le serveur (identifiant local d'un élément lisible), null s'il n'y en a pas */
  localTrailer?(localId: string): Promise<string | null>;
  /** Épisode suivant (sinon déduit génériquement des enfants de la saison) */
  nextEpisode?(localId: string): Promise<MediaItem | null>;
  /** Requête simple donnant les derniers épisodes d'une série (vérification app fermée) */
  episodeProbe?(seriesId: string): Promise<EpisodeProbe>;
  /** Lecture à plusieurs (SyncPlay de Jellyfin) */
  syncApi?(): Promise<SyncApi>;
  /** Adresse d'un titre audio sans interroger le serveur (préparation de la voiture) */
  quickAudio?(localId: string): Promise<{ url: string } | null>;
  genres?(libraryId: string): Promise<string[]>;
  /** Lecteur de BD : pages d'un tome ou chapitre */
  getPages?(localId: string): Promise<ReaderInfo>;
  reportPage?(localId: string, page: number, count: number): Promise<void>;
  /** Jeu rétro : fichier, BIOS et sauvegardes */
  game?(localId: string): Promise<GameInfo>;
  /** Quelques photos au hasard (économiseur d'écran) */
  photos?(limit: number): Promise<MediaItem[]>;
  /** Paroles d'une piste (start en secondes si synchronisées) */
  lyrics?(localId: string): Promise<LyricLine[]>;
  /** « Radio » : titres dans le même esprit qu'un titre, un album ou un artiste */
  instantMix?(localId: string): Promise<MediaItem[]>;
  /** Prochains épisodes des séries de la bibliothèque (date de diffusion dans premiere) */
  upcoming?(): Promise<(MediaItem & { premiere: string })[]>;
  /** Films et séries d'une personne (acteur, réalisateur…) dans cette source */
  personWorks?(person: { name: string; id?: string }): Promise<PersonInfo | null>;
  /** Playlists modifiables : liste, ajout (création si playlistId est null), retrait, suppression */
  playlists?(): Promise<PlaylistRef[]>;
  addToPlaylist?(playlistId: string | null, itemIds: string[], name?: string, kind?: 'audio' | 'video'): Promise<string>;
  removeFromPlaylist?(playlistId: string, entries: PlaylistEntry[]): Promise<void>;
  deletePlaylist?(playlistId: string): Promise<void>;
  /** Déplace l'élément `from` à la position `to` (entries = contenu actuel, dans l'ordre) */
  movePlaylistItem?(playlistId: string, entries: PlaylistEntry[], from: number, to: number): Promise<void>;
  /** Guide TV : programmes des chaînes entre deux instants */
  guide?(channels: string[], from: number, to: number): Promise<Record<string, GuideProgram[]>>;
  /** Fichier du guide (XMLTV) et noms possibles de la chaîne dedans, pour le relire app fermée */
  guideFile?(channel: string): Promise<{ url: string; ids: string[] } | null>;
  /** Enregistreur (DVR) : enregistrements, programmation, annulation */
  recordings?(): Promise<MediaItem[]>;
  timers?(): Promise<LiveTimer[]>;
  record?(programId: string, series: boolean): Promise<void>;
  cancelTimer?(id: string, series: boolean): Promise<void>;
  /** Vidéo transcodée par le serveur pour un téléchargement plus léger (MPEG-TS : lisible et navigable hors ligne) */
  downloadTranscoded?(localId: string, maxBitrate: number): Promise<{ url: string; ext: string; size?: number; headers?: Record<string, string> }>;
  /** Partages réseau (SMB, FTP, SFTP, WebDAV protégé) : copie native du fichier (null = téléchargement Android classique) */
  lanDownload?(localId: string, fileName: string): Promise<{ id: string; path: string } | null>;
  /** Livre audio en plusieurs fichiers : chaque fichier à télécharger (null = un seul fichier) */
  downloadParts?(localId: string): Promise<DownloadParts | null>;
  /** Administration du serveur (Jellyfin, comptes administrateurs) */
  isAdmin?(): Promise<boolean>;
  adminSessions?(): Promise<AdminSession[]>;
  adminStop?(sessionId: string): Promise<void>;
  adminMessage?(sessionId: string, text: string): Promise<void>;
  adminScan?(): Promise<void>;
  /** Corriger une fiche (titre, affiche, identification) */
  fixer?(): ItemFixer;
  /** Espace des disques du serveur */
  disks?(): Promise<DiskSpace[]>;
  /** Films et épisodes jamais vus avec leur taille */
  unwatchedSizes?(onPage?: (done: number) => void): Promise<SizedItem[]>;
  /** Petite boîte aux lettres partagée par les appareils du même compte (temps d'écran des enfants) */
  familyBox?(): FamilyBox;
  /** Signets d'un livre audio */
  bookmarks?(localId: string): Promise<Bookmark[]>;
  saveBookmark?(localId: string, b: Bookmark, isNew: boolean): Promise<void>;
  deleteBookmark?(localId: string, time: number): Promise<void>;
}

export interface DiskSpace { path: string; free: number; total: number }
export interface SizedItem { item: MediaItem; bytes: number; /** Épisodes regroupés */ count?: number; addedAt?: string }
export interface FamilyBox {
  read(): Promise<Record<string, string>>;
  write(key: string, value: string): Promise<void>;
}
/** Résultat d'identification proposé par le serveur */
export interface IdentifyHit { name: string; year?: number; image?: string; overview?: string; raw: unknown }
export interface ItemFixer {
  identify(localId: string, kind: 'movie' | 'show', name: string, year?: number): Promise<IdentifyHit[]>;
  apply(localId: string, hit: IdentifyHit): Promise<void>;
  images(localId: string): Promise<{ url: string; thumb: string; lang?: string }[]>;
  setImage(localId: string, url: string): Promise<void>;
  rename(localId: string, title: string, year?: number): Promise<void>;
  refresh(localId: string): Promise<void>;
}

export interface AdminSession {
  id: string;
  user: string;
  client: string;
  device: string;
  /** Lecture en cours */
  title?: string;
  paused?: boolean;
  position?: number;
  duration?: number;
  transcoding?: boolean;
  canStop: boolean;
}

export interface LyricLine { start?: number; text: string }
export interface Bookmark { time: number; title: string }

export interface ReaderInfo {
  count: number;
  /** Libère ce que le livre ouvert garde en mémoire */
  close?: () => void;
  /** Adresse de la page (0 = première) */
  pageUrl: (i: number) => string;
  /** Page où reprendre (0 = début) */
  start: number;
  /** Adresse de secours si la page ne s'affiche pas (ex. conversion JPEG côté serveur) */
  altUrl?: (i: number) => string;
  /** Adresse calculée à la demande (ex. image contenue dans une page EPUB) */
  resolveUrl?: (i: number) => Promise<string>;
  /** Vignette d'une page (grille des pages) ; à défaut, la page elle-même */
  thumbUrl?: (i: number) => string;
  /** Sens de lecture annoncé par le serveur */
  direction?: 'ltr' | 'rtl' | 'vertical';
  /** EPUB : l'autre façon de le lire (images au lieu de texte, ou l'inverse) */
  other?: ReaderInfo;
  /** Livre (EPUB texte) : chaque « page » est un chapitre en HTML, adresses relatives à `base` */
  book?: (i: number) => Promise<{ html: string; base: string }>;
}

export interface PlaylistRef {
  id: string;
  title: string;
  count?: number;
  kind?: 'audio' | 'video';
}

/** Élément d'une playlist : identifiant local, position et identifiant d'entrée propre au serveur */
export interface PlaylistEntry {
  localId: string;
  index: number;
  entryId?: string;
}

export interface DownloadParts {
  parts: { url: string; duration: number; ext: string }[];
  chapters: { start: number; title: string }[];
}

export interface GameFile {
  /** Fichier de l'appareil : lu directement */
  local?: () => Promise<Blob>;
  name: string;
  size: number;
  url: string;
  headers: Record<string, string>;
}
/** Tout ce qu'il faut pour lancer un jeu, et pour ranger sa sauvegarde sur le serveur */
export interface GameInfo {
  item: MediaItem;
  /** Console, telle que le serveur la nomme */
  slug: string;
  rom: GameFile;
  bios: GameFile[];
  /** Plus récentes d'abord ; `at` : date chez le serveur, `emulator` : programme qui l'a écrite */
  saves: (GameFile & { at: string; emulator?: string })[];
  states: (GameFile & { at: string; emulator?: string })[];
  saveName: string;
  /** Envoi d'une sauvegarde : rend sa date chez le serveur */
  putSave(data: Uint8Array, core: string, fileName: string): Promise<string | undefined>;
  putState(data: Uint8Array, core: string, fileName: string): Promise<string | undefined>;
  played(): Promise<void>;
}
