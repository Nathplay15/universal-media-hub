import { pkey } from './profiles';
import { useSyncExternalStore } from 'react';
import type { MediaItem } from '@umh/types';
import { tr, langCode, type Lang } from '../i18n';

/* ------------------------------------------------------------ Store générique */

export interface Store<T> {
  get(): T;
  set(next: T | ((prev: T) => T)): void;
  subscribe(fn: () => void): () => void;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Donnée abîmée sur l'appareil : écartée une par une, au lieu d'empêcher toute l'app de s'afficher */
function heal<T>(parsed: unknown, initial: T, ok?: (entry: never) => boolean): T {
  const good = (v: unknown) => v !== null && v !== undefined && (!ok || ok(v as never));
  if (Array.isArray(initial)) return (Array.isArray(parsed) ? parsed.filter(good) : initial) as T;
  if (!isObj(initial)) return parsed as T;
  if (!isObj(parsed)) return initial;
  // Dictionnaire (vide au départ) : ses entrées. Objet à champs fixes : tel quel.
  return (Object.keys(initial).length ? parsed : Object.fromEntries(Object.entries(parsed).filter(([, v]) => good(v)))) as T;
}

/** Fiche utilisable : l'écran a au moins besoin de son identifiant, de son type et de son titre */
export const goodItem = (it: unknown): boolean => isObj(it) && typeof it.id === 'string' && typeof it.type === 'string' && typeof it.title === 'string';

/** Clé vide : état gardé en mémoire seulement, jamais écrit sur l'appareil. `ok` : contrôle de chaque entrée relue. */
export function createStore<T>(rawKey: string, initial: T, merge = true, ok?: (entry: never) => boolean): Store<T> {
  const key = pkey(rawKey);
  let state: T = initial;
  try {
    const raw = rawKey ? localStorage.getItem(key) : null;
    if (raw) {
      const parsed = heal(JSON.parse(raw), initial, ok);
      state = merge && typeof initial === 'object' && !Array.isArray(initial) && initial !== null ? { ...initial, ...parsed } : parsed;
    }
  } catch {
    /* stockage corrompu : valeurs par défaut */
  }
  const subs = new Set<() => void>();
  let saveTimer: number | undefined;
  return {
    get: () => state,
    set(next) {
      state = typeof next === 'function' ? (next as (p: T) => T)(state) : next;
      if (rawKey) {
        window.clearTimeout(saveTimer);
        saveTimer = window.setTimeout(() => {
          try {
            localStorage.setItem(key, JSON.stringify(state));
          } catch {
            /* quota dépassé */
          }
        }, 150);
      }
      subs.forEach((f) => f());
    },
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
  };
}

export function useStore<T, S = T>(store: Store<T>, selector?: (s: T) => S): S {
  return useSyncExternalStore(store.subscribe, () => (selector ? selector(store.get()) : (store.get() as unknown as S)));
}

/* ------------------------------------------------------------------ Réglages */

export type ThemeName = 'dark' | 'oled' | 'light' | 'auto';

export interface Settings {
  theme: ThemeName;
  accent: string;
  /** Couleur d'accent prise sur le fond d'écran (Material You) */
  accentFromWallpaper: boolean;
  cardSize: 'sm' | 'md' | 'lg';
  reduceMotion: boolean;
  haptics: boolean;
  showRatings: boolean;
  blurSpoilers: boolean;
  heroAutoplay: boolean;
  /** Tablette : fiche ouverte à droite de la liste */
  twoPanes: boolean;
  /** Android Auto : copie de la bibliothèque musicale gardée pour la voiture */
  carLibrary: boolean;
  /** Aperçu muet de la bande-annonce dans la bannière (Wi-Fi) */
  heroTrailer: boolean;
  /** Podcasts et livres audio : silences raccourcis */
  skipSilence: boolean;
  /** Mode cinéma : bandes-annonces de la bibliothèque avant un film (0 = aucune) */
  cinemaTrailers: number;
  autoplayNext: boolean;
  autoplayCountdown: number;
  /** « Tu regardes toujours ? » après N épisodes enchaînés sans toucher l'écran (0 = jamais) */
  stillWatching: number;
  skipIntro: 'button' | 'auto' | 'off';
  seekStep: number;
  subLang: string;
  audioLang: string;
  subSize: number;
  subColor: string;
  subBg: number;
  subBottom: number;
  /** Toucher un sous-titre : le comprendre */
  tapSubs: boolean;
  subBold: boolean;
  defaultSpeed: number;
  maxBitrate: number;
  preferTranscode: boolean;
  /** Lecteur natif ExoPlayer (app Android uniquement, bêta) */
  nativePlayer: boolean;
  /** Lecteur vidéo : Media Hub (ExoPlayer) ou une application externe (VLC, MX Player…) ; `externalApp` vide = choisir à chaque fois */
  videoPlayer: 'app' | 'external';
  externalApp: string;
  /** Lecteur natif : lecture qui continue en arrière-plan (notification), image dans l'image en quittant l'app */
  backgroundPlay: boolean;
  autoPip: boolean;
  /** Trakt : application personnelle (Client ID/Secret), jetons, envoi automatique des « vu » */
  traktClientId: string;
  traktSecret: string;
  traktToken: string;
  traktRefresh: string;
  traktExpires: number;
  /** OpenSubtitles.com : clé d'API personnelle, compte facultatif (mot de passe chiffré sur l'appareil) */
  osApiKey: string;
  osUser: string;
  osPass: string;
  /** Lecteur natif : mode nuit (écarts de volume réduits) et voix plus claires */
  nightMode: boolean;
  /** Notification quand un nouvel épisode d'une série suivie arrive sur un serveur */
  newEpisodeAlerts: boolean;
  dialogBoost: boolean;
  /** Choisir la piste d'audiodescription quand elle existe (accessibilité) */
  preferAudioDescription: boolean;
  /** Décalage du son par rapport à l'image (ms, positif = son plus tard), lecteur ExoPlayer */
  audioDelayMs: number;
  /** « Précédemment » : résumé de l'épisode précédent avant de lancer le suivant après une pause de quelques jours */
  recapPrevious: boolean;
  traktUser: string;
  traktScrobble: boolean;
  /** Trakt dans les deux sens : « vu » et notes faits ailleurs repris ici, et inversement */
  traktTwoWay: boolean;
  /** Simkl : application personnelle (Client ID), jeton, envoi des « vu » */
  simklClientId: string;
  simklToken: string;
  simklUser: string;
  simklScrobble: boolean;
  /** « Ma liste » et liste de suivi Plex tenues ensemble */
  plexWatchlist: boolean;
  /** Livres (EPUB) : taille du texte en % */
  bookFont: number;
  /** Livres lus à voix haute : vitesse de la voix */
  bookVoiceRate: number;
  /** Clé API TMDB personnelle (fiches enrichies) */
  tmdbKey: string;
  /** Clé OMDb (notes IMDb, Rotten Tomatoes, Metacritic) */
  omdbKey: string;
  /** YouTube : clé Google personnelle (recherche) ; Spotify : Client ID de l'application personnelle */
  youtubeKey: string;
  spotifyClientId: string;
  /** Scrobbling Last.fm (clé et secret de l'application créée par l'utilisateur, session) */
  lastfmKey: string;
  lastfmSecret: string;
  lastfmSession: string;
  lastfmUser: string;
  /** Scrobbling ListenBrainz (jeton personnel) */
  listenbrainzToken: string;
  /** Version des réglages (migrations) */
  settingsRev: number;
  /** Android TV : caler la fréquence de l'écran sur celle du film */
  matchFrameRate: boolean;
  /** Android TV : son Dolby / DTS envoyé tel quel à la TV ou à l'ampli */
  audioPassthrough: boolean;
  /** TV en direct : versions d'une chaîne (SD, HD, 4K) réunies, minutes gardées pour revenir en arrière (0 = seulement en pause) */
  groupChannels: boolean;
  liveRewind: number;
  /** Effets de flou : automatique selon la puissance de l'appareil */
  glass: 'auto' | 'on' | 'off';
  /** Téléchargements uniquement en Wi-Fi */
  downloadWifiOnly: boolean;
  /** Emplacement des téléchargements : 0 = téléphone, 1+ = carte SD */
  downloadVolume: number;
  /** Films et épisodes téléchargés supprimés N jours après avoir été vus (0 = jamais) */
  autoDeleteWatched: number;
  /** Débit des vidéos téléchargées (0 = fichier d'origine) */
  downloadQuality: number;
  /** Mode voyage : débit maximal des vidéos sur les données mobiles (0 = pas de limite) */
  mobileMaxBitrate: number;
  /** Heures calmes des notifications (« 22:00 » → « 08:00 » ; vide = désactivé) */
  quietFrom: string;
  /** Accessibilité : taille du texte et contraste renforcé */
  textSize: 'normal' | 'large' | 'xlarge';
  highContrast: boolean;
  quietTo: string;
  /** Égaliseur audio (musique) : 10 bandes en dB, préampli en dB */
  eqEnabled: boolean;
  /** Fondu enchaîné entre deux titres (secondes, 0 = désactivé) */
  crossfade: number;
  /** TV : télécommande depuis le navigateur du téléphone (petit serveur sur le Wi-Fi) */
  phoneRemote: boolean;
  /** TV : économiseur d'écran après N minutes sans activité (0 = jamais) */
  screensaverMin: number;
  /** Économiseur : images des bibliothèques, photos de famille, ou les deux */
  saverShows: 'library' | 'photos' | 'both';
  /** Ville de la météo de l'économiseur (vide = pas de météo) */
  weatherCity: string;
  /** Téléphone : adresse de la TV pour « Lire sur la TV » (http://ip:port/?k=code) */
  tvAddress: string;
  /** Téléphone : historique et Ma liste synchronisés avec la TV au lancement */
  tvSync: boolean;
  /** Normalisation du volume entre les titres (ReplayGain / LUFS du serveur) */
  normalizeVolume: boolean;
  /** Paroles cherchées sur LRCLIB quand le serveur n'en a pas */
  onlineLyrics: boolean;
  eqPreset: string;
  eqGains: number[];
  /** Égaliseur retenu pour chaque casque / enceinte (nom de l'appareil ; '' = haut-parleur du téléphone) */
  eqPerDevice: boolean;
  eqByDevice: Record<string, { eqEnabled: boolean; eqPreset: string; eqGains: number[]; eqPreamp: number }>;
  /** Reprendre la musique quand le casque Bluetooth ou la voiture se reconnecte */
  resumeOnHeadset: boolean;
  eqPreamp: number;
  /** Recherche automatique des mises à jour de l'app (GitHub) */
  autoUpdateCheck: boolean;
  /** Proposer aussi les versions bêta */
  betaUpdates: boolean;
  resumeMode: 'auto' | 'ask' | 'never';
  keepScreenOn: boolean;
  hiddenRows: string[];
  /** Ordre des rangées de l'accueil (clés) ; les rangées absentes suivent dans l'ordre par défaut */
  homeOrder: string[];
  /** Rangées de l'accueil créées depuis une bibliothèque filtrée (« Comédies non vues »…) */
  pinnedRows: PinnedRow[];
  homeHero: boolean;
  /** Lecteur de BD : gauche → droite, manga (droite → gauche) ou défilement vertical (webtoon) */
  readerMode: 'ltr' | 'rtl' | 'vertical';
  /** BD : deux pages côte à côte sur un écran large, bords unis rognés */
  readerDouble: boolean;
  readerCrop: boolean;
  /** Page entière, ou toute la largeur (on descend dans la page) */
  readerFit: 'page' | 'width';
  readerBg: 'black' | 'gray' | 'white';
  readerFilter: 'none' | 'sepia' | 'night' | 'gray';
  /** Assombrissement en % */
  readerDim: number;
  /** Appui à gauche / à droite : selon le sens de lecture, toujours « suivante » à droite, ou aucun effet */
  readerTaps: 'sides' | 'always' | 'off';
  /** Glissement animé d'une page à l'autre */
  readerAnim: boolean;
  /** Case par case */
  readerPanels: boolean;
  /** Nom de cet appareil pour les autres téléphones de la maison (vide : son modèle) */
  nearName: string;
  /** Mangas lus envoyés à AniList et MyAnimeList (s'ils sont connectés) */
  mangaSync: boolean;
  /** Défilement : largeur des pages en %, et espace entre elles */
  readerWidth: number;
  readerGap: boolean;
  /** Touches de volume pour tourner les pages (Android) */
  readerVolume: boolean;
  bookTheme: 'app' | 'light' | 'sepia' | 'black';
  bookFace: 'serif' | 'sans';
  bookLine: number;
  /** Contrôle parental : âge maximal (0 = désactivé), code à 4 chiffres, titres sans classification */
  parentalMaxAge: number;
  parentalPin: string;
  parentalHideUnrated: boolean;
  /** Profil enfant : bibliothèques autorisées (`source:id`), vide = toutes */
  kidsLibraries: string[];
  /** Profil enfant : minutes de lecture par jour (0 = illimité) et heure du coucher « HH:MM » ('' = aucune) */
  kidsDailyMinutes: number;
  kidsBedtime: string;
  language: 'auto' | Lang;
  startPage: 'home' | 'libraries' | 'mylist' | 'live' | 'downloads' | 'requests';
  homeShowLibraries: boolean;
  /** Mode simple : seulement regarder, écouter et chercher */
  simpleMode: boolean;
  /** Jaquettes des jeux du téléphone cherchées sur Internet */
  gameArt: boolean;
  /** Rangées du moment en premier (matin : podcasts, musique ; soir : films, séries, télé) */
  homeByTime: boolean;
  onboarded: boolean;
  /** Couleurs de la fiche tirées de l'affiche */
  posterColors: boolean;
  /** Prévenir quand un serveur ne répond plus ou que son disque est presque plein */
  serverAlerts: boolean;
  /** Profil enfant : titres autorisés un par un, en plus des bibliothèques et de l'âge */
  kidsTitles: MediaItem[];
  /** Un titre présent plusieurs fois (serveurs, qualités) : une seule affiche, versions sur la fiche */
  groupDuplicates: boolean;
  /** Rappel du dimanche soir : nouveautés de la semaine */
  weeklyDigest: boolean;
  /** Does the Dog Die : clé personnelle (avertissements de contenu) */
  dddKey: string;
  /** Animés : épisodes hors de l'histoire signalés, avancement envoyé à AniList et MyAnimeList */
  animeFiller: boolean;
  anilistClientId: string;
  anilistToken: string;
  anilistUser: string;
  malClientId: string;
  malToken: string;
  malRefresh: string;
  malExpires: number;
  malUser: string;
  lastVolume: number;
  playerAspect: 'contain' | 'cover' | 'fill' | 'crop';
  /** Publicités des enregistrements TV repérées par le serveur */
  skipAds: 'auto' | 'button' | 'off';
  /** Reconnaître les génériques à l'oreille quand le serveur ne les a pas repérés */
  learnIntros: boolean;
  /** Gestes du lecteur vidéo */
  gestureLeft: 'br' | 'vol' | 'none';
  gestureRight: 'br' | 'vol' | 'none';
  gestureSwipe: boolean;
  gestureHold: number;
  gestureCenter: 'fs' | 'pause' | 'zoom' | 'none';
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'dark',
  accent: '#7c5cff',
  accentFromWallpaper: false,
  cardSize: 'md',
  reduceMotion: false,
  haptics: true,
  showRatings: true,
  blurSpoilers: false,
  heroAutoplay: true,
  twoPanes: true,
  carLibrary: true,
  heroTrailer: true,
  skipSilence: false,
  cinemaTrailers: 0,
  autoplayNext: true,
  autoplayCountdown: 10,
  stillWatching: 3,
  skipIntro: 'button',
  seekStep: 10,
  subLang: langCode,
  audioLang: langCode,
  subSize: 100,
  subColor: '#ffffff',
  subBg: 0.35,
  subBottom: 8,
  tapSubs: false,
  subBold: false,
  defaultSpeed: 1,
  maxBitrate: 0,
  preferTranscode: false,
  nativePlayer: true,
  videoPlayer: 'app',
  externalApp: '',
  backgroundPlay: false,
  autoPip: true,
  settingsRev: 2,
  tmdbKey: '',
  omdbKey: '',
  youtubeKey: '',
  spotifyClientId: '',
  lastfmKey: '',
  lastfmSecret: '',
  lastfmSession: '',
  lastfmUser: '',
  listenbrainzToken: '',
  bookFont: 100,
  bookVoiceRate: 1,
  traktClientId: '',
  traktSecret: '',
  traktToken: '',
  traktRefresh: '',
  traktExpires: 0,
  osApiKey: '',
  osUser: '',
  osPass: '',
  nightMode: false,
  newEpisodeAlerts: true,
  dialogBoost: false,
  preferAudioDescription: false,
  audioDelayMs: 0,
  recapPrevious: true,
  traktUser: '',
  traktScrobble: true,
  traktTwoWay: false,
  simklClientId: '',
  simklToken: '',
  simklUser: '',
  simklScrobble: true,
  plexWatchlist: false,
  matchFrameRate: true,
  audioPassthrough: true,
  groupChannels: true,
  liveRewind: 0,
  glass: 'auto',
  downloadWifiOnly: true,
  downloadVolume: 0,
  autoDeleteWatched: 0,
  downloadQuality: 0,
  mobileMaxBitrate: 4_000_000,
  quietFrom: '',
  textSize: 'normal',
  highContrast: false,
  quietTo: '',
  eqEnabled: false,
  crossfade: 0,
  phoneRemote: true,
  screensaverMin: 10,
  saverShows: 'library',
  weatherCity: '',
  tvAddress: '',
  tvSync: false,
  normalizeVolume: true,
  onlineLyrics: true,
  eqPreset: 'flat',
  eqPerDevice: true,
  eqByDevice: {},
  resumeOnHeadset: true,
  eqGains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  eqPreamp: 0,
  autoUpdateCheck: true,
  betaUpdates: false,
  resumeMode: 'auto',
  keepScreenOn: true,
  hiddenRows: [],
  homeOrder: [],
  pinnedRows: [],
  homeHero: true,
  readerMode: 'ltr',
  readerDouble: true,
  readerCrop: false,
  readerFit: 'page',
  readerBg: 'black',
  readerFilter: 'none',
  readerDim: 0,
  readerTaps: 'sides',
  readerAnim: true,
  readerPanels: false,
  nearName: '',
  mangaSync: true,
  readerWidth: 100,
  readerGap: false,
  readerVolume: false,
  bookTheme: 'app',
  bookFace: 'serif',
  bookLine: 1.65,
  parentalMaxAge: 0,
  parentalPin: '',
  parentalHideUnrated: false,
  kidsLibraries: [],
  kidsDailyMinutes: 0,
  kidsBedtime: '',
  language: 'auto',
  startPage: 'home',
  homeShowLibraries: true,
  simpleMode: false,
  gameArt: true,
  homeByTime: false,
  onboarded: false,
  posterColors: true,
  serverAlerts: true,
  kidsTitles: [],
  groupDuplicates: true,
  weeklyDigest: true,
  dddKey: '',
  animeFiller: true,
  anilistClientId: '',
  anilistToken: '',
  anilistUser: '',
  malClientId: '',
  malToken: '',
  malRefresh: '',
  malExpires: 0,
  malUser: '',
  lastVolume: 1,
  playerAspect: 'contain',
  skipAds: 'auto',
  learnIntros: true,
  gestureLeft: 'br',
  gestureRight: 'vol',
  gestureSwipe: true,
  gestureHold: 2,
  gestureCenter: 'fs',
};

export const settingsStore = createStore<Settings>('umh_settings', DEFAULT_SETTINGS);
// 1.1 : le lecteur natif ExoPlayer devient le lecteur par défaut
if ((settingsStore.get().settingsRev ?? 0) < 1) settingsStore.set((s) => ({ ...s, nativePlayer: true, settingsRev: 1 }));
// 2.0 : l'interrupteur ExoPlayer disparaît, ExoPlayer est toujours utilisé sur Android (le lecteur web reste un secours automatique)
if ((settingsStore.get().settingsRev ?? 0) < 2) settingsStore.set((s) => ({ ...s, nativePlayer: true, settingsRev: 2 }));

export function useSettings(): Settings {
  return useStore(settingsStore);
}

export function setSetting<K extends keyof Settings>(k: K, v: Settings[K]): void {
  settingsStore.set((s) => ({ ...s, [k]: v }));
}

export const ACCENTS = [
  { name: tr("Violet"), value: '#7c5cff' },
  { name: tr("Indigo"), value: '#5b7cff' },
  { name: tr("Cyan"), value: '#22b8e6' },
  { name: 'Jellyfin', value: '#aa5cc3' },
  { name: tr("Émeraude"), value: '#1fbf8f' },
  { name: tr("Ambre"), value: '#f5a524' },
  { name: tr("Corail"), value: '#ff6b5b' },
  { name: tr("Rouge"), value: '#e50914' },
  { name: tr("Rose"), value: '#ec4899' },
];

/* ---------------------------------------------- Snapshots légers des médias */

/** Version compacte d'un MediaItem conservée localement (historique, Ma liste). */
export function snapshot(it: MediaItem): MediaItem {
  return {
    id: it.id,
    provider: it.provider,
    type: it.type,
    title: it.title,
    year: it.year,
    poster: it.poster,
    backdrop: it.backdrop,
    thumb: it.thumb,
    logo: it.logo,
    duration: it.duration,
    rating: it.rating,
    genres: it.genres?.slice(0, 4),
    overview: it.overview?.slice(0, 400),
    seriesTitle: it.seriesTitle,
    seriesId: it.seriesId,
    seasonId: it.seasonId,
    seasonNumber: it.seasonNumber,
    episodeNumber: it.episodeNumber,
    artist: it.artist,
    album: it.album,
    albumId: it.albumId,
    isFolder: it.isFolder,
    channelNumber: it.channelNumber,
    // Identifiants du titre : notes, avis et recommandations le retrouvent sur un autre serveur
    extra: it.extra?.url || it.extra?.tmdbId || it.extra?.imdbId ? { url: it.extra.url, tmdbId: it.extra.tmdbId, imdbId: it.extra.imdbId } : undefined,
  };
}

/* -------------------------------------------------------------- Historique */

export interface PinnedRow {
  id: string;
  title: string;
  provider: string;
  libId: string;
  sort: 'title' | 'dateAdded' | 'rating' | 'duration' | 'year' | 'random';
  order: 'asc' | 'desc';
  filter: 'all' | 'unwatched' | 'watched' | 'favorites';
  genre?: string;
}

export interface HistoryEntry {
  ref: string;
  item: MediaItem;
  position: number;
  duration: number;
  updatedAt: string;
  watched?: boolean;
  plays: number;
  /** Secondes réellement regardées (statistiques) */
  watchedSeconds: number;
}

export const historyStore = createStore<Record<string, HistoryEntry>>('umh_history', {}, false, (e: HistoryEntry) => goodItem(e.item) && Number.isFinite(e.position) && Number.isFinite(e.duration) && typeof e.updatedAt === 'string');

// Migration de l'ancien format (umh_progress)
try {
  const old = localStorage.getItem(pkey('umh_progress'));
  if (old && !localStorage.getItem(pkey('umh_history'))) {
    const m = JSON.parse(old) as Record<string, { position: number; duration: number; updatedAt: string }>;
    const next: Record<string, HistoryEntry> = {};
    for (const [ref, e] of Object.entries(m)) {
      next[ref] = { ref, item: { id: ref, provider: ref.split(':')[0], type: 'video', title: tr("Média") }, position: e.position, duration: e.duration, updatedAt: e.updatedAt, plays: 1, watchedSeconds: e.position };
    }
    historyStore.set(next);
  }
} catch {
  /* rien à migrer */
}

/** Temps passé par jour (secondes) : vidéo, musique, livres audio / podcasts. Statistiques locales. */
export type StatKind = 'video' | 'music' | 'spoken';
export const dailyStore = createStore<Record<string, Partial<Record<StatKind, number>>>>('umh_daily', {}, false);

export function statKind(it: MediaItem): StatKind {
  if (it.type === 'track') return 'music';
  if (it.type === 'book' || it.type === 'podcast' || !!it.extra?.podcast) return 'spoken';
  return 'video';
}

/** Jour local au format AAAA-MM-JJ */
export function dayKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function addDaily(item: MediaItem, secs: number): void {
  if (secs <= 0 || item.type === 'channel') return;
  const day = dayKey();
  const k = statKind(item);
  dailyStore.set((d) => {
    const next = { ...d, [day]: { ...d[day], [k]: (d[day]?.[k] ?? 0) + secs } };
    // On garde un an
    const keys = Object.keys(next);
    if (keys.length > 400) for (const old of keys.sort().slice(0, keys.length - 400)) delete next[old];
    return next;
  });
}

export function recordProgress(item: MediaItem, position: number, duration: number, deltaWatched = 0): void {
  if (item.extra?.trailer) return; // bande-annonce : ni historique ni reprise
  addDaily(item, Math.max(0, deltaWatched));
  historyStore.set((h) => {
    const prev = h[item.id];
    const watched = duration > 0 && position / duration > 0.92;
    const entry: HistoryEntry = {
      ref: item.id,
      item: snapshot(item),
      position: watched ? 0 : position,
      duration,
      updatedAt: new Date().toISOString(),
      watched: watched || prev?.watched,
      plays: prev?.plays ?? 1,
      watchedSeconds: (prev?.watchedSeconds ?? 0) + Math.max(0, deltaWatched),
    };
    return { ...h, [item.id]: entry };
  });
  if (duration > 0 && position / duration > 0.92) setLocalWatched(item.id, true);
}

export function recordPlayStart(item: MediaItem): void {
  if (item.extra?.trailer) return;
  historyStore.set((h) => {
    const prev = h[item.id];
    return {
      ...h,
      [item.id]: {
        ref: item.id,
        item: snapshot(item),
        position: prev?.position ?? 0,
        duration: prev?.duration ?? item.duration ?? 0,
        updatedAt: new Date().toISOString(),
        watched: prev?.watched,
        plays: (prev?.plays ?? 0) + 1,
        watchedSeconds: prev?.watchedSeconds ?? 0,
      },
    };
  });
}

export function getLocalProgress(ref: string): HistoryEntry | undefined {
  return historyStore.get()[ref];
}

export function removeHistory(ref: string): void {
  historyStore.set((h) => {
    const n = { ...h };
    delete n[ref];
    return n;
  });
}

export function clearHistory(): void {
  historyStore.set({});
}

export function continueEntries(limit = 30): HistoryEntry[] {
  return Object.values(historyStore.get())
    .filter((e) => e.duration > 0 && e.position > 20 && e.position < e.duration * 0.92 && e.item.type !== 'channel')
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, limit);
}

/* --------------------------------------------------------- Vus / favoris */

export const watchedStore = createStore<Record<string, boolean>>('umh_watched', {}, false);

export function setLocalWatched(ref: string, v: boolean): void {
  watchedStore.set((w) => ({ ...w, [ref]: v }));
  if (!v) {
    historyStore.set((h) => (h[ref] ? { ...h, [ref]: { ...h[ref], watched: false, position: 0 } } : h));
  }
}

export interface FavEntry {
  item: MediaItem;
  addedAt: string;
}

export const favoritesStore = createStore<Record<string, FavEntry>>('umh_favorites', {}, false, (e: FavEntry) => goodItem(e.item) && typeof e.addedAt === 'string');

export function isFavorite(ref: string): boolean {
  return !!favoritesStore.get()[ref];
}

export function setLocalFavorite(item: MediaItem, v: boolean): void {
  favoritesStore.set((f) => {
    const n = { ...f };
    if (v) n[item.id] = { item: snapshot(item), addedAt: new Date().toISOString() };
    else delete n[item.id];
    return n;
  });
}

/* ------------------------------------------------------ Recherches récentes */

export const recentSearchStore = createStore<string[]>('umh_recent_searches', [], false);

export function pushRecentSearch(q: string): void {
  const t = q.trim();
  if (t.length < 2) return;
  recentSearchStore.set((r) => [t, ...r.filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, 12));
}

/* ---------------------------------------------- Sauvegarde / restauration */

export const BACKUP_KEYS = ['umh_settings', 'umh_history', 'umh_watched', 'umh_favorites', 'umh_recent_searches', 'umh_show_prefs', 'umh_moments', 'umh_bookmarks', 'umh_ratings', 'umh_notes', 'umh_highlights', 'umh_heard', 'umh_yt_channels', 'umh_words', 'umh_skips'];
