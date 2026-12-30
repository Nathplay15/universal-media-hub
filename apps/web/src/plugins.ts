import { registerPlugin } from '@capacitor/core';

export interface LanFileEntry {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
}

export interface LanConn {
  type: 'smb' | 'ftp' | 'sftp' | 'http';
  host?: string;
  port?: number;
  domain?: string;
  share?: string;
  user?: string;
  pass?: string;
  path?: string;
  url?: string;
  auth?: string;
}

export interface LanFilesPlugin {
  ping(req: LanConn): Promise<{ ok: boolean; error?: string; size?: number }>;
  browse(req: LanConn): Promise<{ items: LanFileEntry[] }>;
  /** SFTP : la nouvelle identité du serveur sera retenue à la prochaine connexion */
  forgetHost(req: { host: string; port: number }): Promise<void>;
  /** Dossier WebDAV : méthode refusée par la pile HTTP ordinaire d'Android */
  propfind(req: { url: string; headers: Record<string, string>; body: string; timeoutMs?: number }): Promise<{ status: number; xml: string }>;
  openStream(req: LanConn): Promise<{ id: string; url: string }>;
  closeStream(req: { id: string }): Promise<void>;
  /** Copie un fichier dans le dossier de l'app (reprise si le fichier partiel existe) */
  download(req: LanConn & { fileName: string; volume?: number }): Promise<{ id: string; path: string }>;
  downloadStatus(req: { ids: string[] }): Promise<{ items: { id: string; state: 'queued' | 'running' | 'done' | 'failed'; bytes: number; total: number }[] }>;
  cancelDownload(req: { id?: string; path?: string }): Promise<void>;
}

export interface DlnaDevice {
  id: string;
  name: string;
  location: string;
}

export interface DlnaItem {
  id: string;
  title: string;
  isDir: boolean;
  url?: string;
  mime?: string;
  size?: number;
}

export interface DlnaPlugin {
  discover(): Promise<{ devices: DlnaDevice[] }>;
  browse(req: { deviceId: string; objectId?: string }): Promise<{ items: DlnaItem[] }>;
  discoverJellyfin(): Promise<{ servers: { id: string; name: string; address: string; emby?: boolean }[] }>;
  /** Serveurs Plex (GDM) et Kodi (Zeroconf) annoncés sur le Wi-Fi */
  discoverServers(): Promise<{ servers: { type: 'plex' | 'kodi'; name: string; address: string }[] }>;
}

/** État d'une lecture sur un autre appareil, le même pour toutes les technologies */
export interface RemoteStatus {
  state: 'playing' | 'paused' | 'buffering' | 'idle' | 'ended' | 'error' | 'disconnected';
  position: number;
  duration: number;
  /** 0 à 1 */
  volume?: number;
  message?: string;
  live?: boolean;
  /** Chromecast : ce qu'il lit (utile quand l'app vient d'être rouverte) */
  device?: string;
  title?: string;
  subtitle?: string;
  image?: string;
  url?: string;
  queue?: number;
}

export interface CastPlugin {
  isAvailable(): Promise<{ available: boolean; state: number }>;
  state(): Promise<{ state: number; connected: boolean }>;
  cast(req: { url: string; contentType?: string; title?: string; subtitle?: string; image?: string; live?: boolean; start?: number; tracks?: { url: string; name: string; language?: string }[]; track?: number }): Promise<{ ok: boolean }>;
  /** File de titres musicaux enchaînés par le Chromecast */
  castQueue(req: { items: { url: string; contentType?: string; title: string; artist?: string; album?: string; image?: string }[]; start?: number }): Promise<{ ok: boolean }>;
  control(req: { action: 'play' | 'pause' | 'seek' | 'volume' | 'next' | 'prev' | 'status' | 'disconnect'; value?: number }): Promise<void>;
  stop(): Promise<{ ok: boolean }>;
  /** Sélecteur d'appareils Chromecast (cast et castQueue l'ouvrent d'eux-mêmes sans connexion) */
  pick(): Promise<{ connected: boolean }>;
  addListener(event: 'status', fn: (s: RemoteStatus) => void): Promise<{ remove: () => Promise<void> }>;
}

export interface RendererDevice {
  id: string;
  kind: 'dlna' | 'fcast';
  name: string;
  model?: string;
  host: string;
}

/** Télés et enceintes DLNA, récepteurs FCast, et relais du téléphone (sert aussi au Chromecast) */
export interface RendererPlugin {
  discover(): Promise<{ devices: RendererDevice[] }>;
  formats(req: { id: string }): Promise<{ mimes: string[] }>;
  play(req: { id: string; url: string; mime: string; title: string; image?: string; subtitles?: string; start?: number; live?: boolean; headers?: Record<string, string> }): Promise<void>;
  control(req: { action: 'play' | 'pause' | 'seek' | 'volume' | 'stop'; value?: number; /** Seulement cet appareil supplémentaire */ id?: string }): Promise<void>;
  /** Joue aussi sur cet appareil ; répond quand la lecture a démarré */
  also(req: Parameters<RendererPlugin['play']>[0]): Promise<RemoteStatus>;
  where(req: { id: string }): Promise<RemoteStatus>;
  relay(req: { url: string; mode: 'file' | 'hls' | 'ts2hls' | 'hls2ts' | 'shift' | 'shift-hls'; /** Pause du direct : minutes gardées */ minutes?: number; mime?: string; title?: string; notice?: string; host?: string; service?: boolean; /** Garde l'adresse quand une diffusion s'arrête */ keep?: boolean; headers?: Record<string, string> }): Promise<{ url: string; token: string; video?: string; audio?: string }>;
  relayStop(req: { token?: string }): Promise<void>;
  /** Une adresse répond-elle ? Lit le début puis referme (status 0 : injoignable) */
  probe(req: { url: string; headers?: Record<string, string>; timeoutMs?: number }): Promise<{ status: number; bytes?: number; url?: string; mime?: string; head?: string; error?: string }>;
  /** Réglages Android de recopie d'écran (Miracast, Smart View…) */
  mirror(): Promise<void>;
  addListener(event: 'status', fn: (s: RemoteStatus) => void): Promise<{ remove: () => Promise<void> }>;
}

/** Sélecteur Chromecast fermé sans choisir d'appareil : pas un message d'erreur */
export const castCancelled = (e: unknown): boolean => /Aucun Chromecast choisi/.test((e as Error)?.message ?? '');

export interface NativeTrack {
  ordinal: number;
  language?: string;
  label?: string;
  mime?: string;
  channels?: number;
  selected: boolean;
  supported: boolean;
}

export interface NativePlayerEvent {
  type: 'ready' | 'play' | 'pause' | 'playing' | 'waiting' | 'ended' | 'error' | 'time' | 'tracks' | 'size' | 'firstFrame' | 'pip' | /** Radio : titre annoncé dans le flux */ 'song' | /** Empreinte sonore (voir lib/intro) */ 'print';
  prints?: number[];
  title?: string;
  on?: boolean;
  position?: number;
  duration?: number;
  buffered?: number;
  /** Volume de l'appareil (0 à 1) */
  volume?: number;
  seekable?: boolean;
  width?: number;
  height?: number;
  message?: string;
  name?: string;
  code?: number;
  audio?: NativeTrack[];
  text?: NativeTrack[];
  videoCodec?: string;
  audioCodec?: string;
}

/** -1 à 1, 0 = image d'origine */
export interface Picture {
  brightness?: number;
  contrast?: number;
  saturation?: number;
}

/** Ce que l'appareil sait décoder et afficher */
export interface Abilities {
  video: { name: string; height: number; hard: boolean }[];
  hdr: string[];
  screen: number;
  rates: number[];
  sound: string[];
  channels: number;
}

export interface NativePlayerPlugin {
  abilities(): Promise<Abilities>;
  isAvailable(): Promise<{ available: boolean; tv: boolean }>;
  load(req: { url: string; kind?: string; startMs?: number; headers?: Record<string, string>; audioOrdinal?: number; textOrdinal?: number; matchFrameRate?: boolean; background?: boolean; pip?: boolean; title?: string; subtitle?: string; artwork?: string; audioOnly?: boolean; live?: boolean; /** Chaîne lue depuis l'enregistrement en cours (pause, retour en arrière) */ shift?: boolean; fromStart?: boolean; passthrough?: boolean; picture?: Picture }): Promise<void>;
  /** Coupe la connexion en gardant la dernière image */
  hold(): Promise<void>;
  /** Agrandit l'image (1 = normale) */
  setZoom(req: { zoom: number }): Promise<void>;
  /** Part utile de l'image quand des bandes noires y sont dessinées (1 = aucune bande) */
  measureBars(): Promise<{ sure: boolean; vertical: number; horizontal: number }>;
  snapshot(req: { name: string }): Promise<{ uri: string; location: string }>;
  clip(req: { url: string; kind: string; headers?: Record<string, string>; startMs: number; endMs: number; name: string }): Promise<{ uri: string; location: string }>;
  enterPip(): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  seek(req: { ms: number; exact?: boolean }): Promise<void>;
  /** Volume de l'appareil (0 à 1) ; sans valeur : lecture seule */
  systemVolume(req: { value?: number }): Promise<{ supported: boolean; value: number }>;
  setRate(req: { rate: number }): Promise<void>;
  setVolume(req: { volume: number }): Promise<void>;
  selectTrack(req: { type: 'audio' | 'text'; ordinal: number }): Promise<void>;
  setResizeMode(req: { mode: 'contain' | 'cover' | 'fill' }): Promise<void>;
  setBrightness(req: { value: number }): Promise<void>;
  /** Réglage de l'image ; `reload` : à rouvrir pour que ça s'applique */
  setPicture(req: Picture): Promise<{ reload: boolean }>;
  /** Empreinte sonore au fil de la lecture */
  setPrints(req: { on: boolean }): Promise<void>;
  setSubtitleStyle(req: { scale: number; bottom: number }): Promise<void>;
  setFullscreen(req: { on: boolean }): Promise<void>;
  /** Mode nuit et voix plus claires (Android 9+) */
  setAudioFx(req: { night: boolean; dialog: boolean }): Promise<{ supported: boolean }>;
  /** Décalage du son par rapport à l'image (ms, positif = son plus tard) */
  setAudioDelay(req: { ms: number }): Promise<void>;
  release(): Promise<void>;
  addListener(event: 'event', fn: (e: NativePlayerEvent) => void): Promise<{ remove: () => Promise<void> }>;
}

export interface DownloadStatus {
  id: number;
  state: 'queued' | 'running' | 'paused' | 'done' | 'failed';
  bytes: number;
  total: number;
  reason?: number;
}

export interface DownloadsPlugin {
  start(req: { url: string; fileName: string; title?: string; headers?: Record<string, string>; wifiOnly?: boolean; folder?: 'updates'; volume?: number }): Promise<{ id: number; path: string }>;
  status(req: { ids: number[] }): Promise<{ items: DownloadStatus[] }>;
  remove(req: { id?: number; path?: string }): Promise<void>;
  space(req?: { volume?: number }): Promise<{ free: number; used: number }>;
  /** Emplacements possibles : 0 = mémoire du téléphone, puis cartes SD */
  volumes(): Promise<{ items: { index: number; removable: boolean; mounted: boolean; free: number; total: number }[] }>;
  /** Ouvre l'installeur Android (mise à jour de l'app) */
  install(req: { path: string }): Promise<{ needsPermission: boolean }>;
  /** Enregistre un fichier texte dans Téléchargements/MediaHub (Android 10+), sinon dans le dossier de l'app */
  saveFile(req: { name: string; text: string; mime?: string }): Promise<{ uri: string; location: string; public: boolean }>;
  /** Range une image (JPEG ou PNG en base64) dans la galerie */
  savePicture(req: { name: string; data: string; mime: string }): Promise<{ uri: string; location: string }>;
  /** Menu de partage Android pour un fichier enregistré par saveFile */
  shareFile(req: { uri: string; mime?: string; title?: string }): Promise<void>;
  /** Ouvre le fichier avec l'app qui sait le lire (agenda pour un .ics…) */
  openFile(req: { uri: string; mime?: string; title?: string }): Promise<void>;
}

export interface PairPlugin {
  /** Démarre une page servie par l'appareil sur le Wi-Fi (« pair » : ajout de source ; « remote » : télécommande) */
  /** `name` : l'appareil s'annonce aussi sur le Wi-Fi sous ce nom */
  start(req: { id?: 'pair' | 'remote' | 'guest' | 'music' | 'files' | 'pad' | 'queue'; page: string; done: string; token?: string; info?: string; name?: string }): Promise<{ url: string; ip: string; port: number; token: string }>;
  /** État renvoyé par GET /info (serveur « remote ») */
  setInfo(req: { id?: 'remote'; info: string }): Promise<void>;
  stop(req?: { id?: 'pair' | 'remote' | 'guest' | 'music' | 'files' | 'pad' | 'queue' }): Promise<void>;
  /** Cherche les appareils qui s'annoncent (événements « near ») */
  browse(): Promise<void>;
  browseStop(): Promise<void>;
  /** Position (ms) de la musique ici et chez l'autre, ramenées au même instant */
  sync(req: { url: string }): Promise<{ rtt: number; playing: boolean; token: string; mine: string; active: boolean; rate: number; there: number; here: number }>;
  addListener(event: 'near', fn: (e: { id: string; lost?: boolean; kind?: string; name?: string; url?: string }) => void): Promise<{ remove: () => Promise<void> }>;
  /** Réponse à une question « ask » ; images : nom court → adresse, servies par l'appareil */
  reply(req: { id?: 'guest' | 'music' | 'files' | 'queue'; rid: string; body: string; images?: Record<string, string> }): Promise<void>;
  addListener(event: 'ask', fn: (e: { id: string; rid: string; q: string }) => void): Promise<{ remove: () => Promise<void> }>;
  addListener(event: 'submit', fn: (e: { id?: string; fields: Record<string, string> }) => void): Promise<{ remove: () => Promise<void> }>;
}

export const NativePlayer = registerPlugin<NativePlayerPlugin>('NativePlayer');
export const Pair = registerPlugin<PairPlugin>('Pair');

export interface ExternalPlayerPlugin {
  list(): Promise<{ apps: { id: string; name: string }[] }>;
  open(o: { url: string; app?: string; title?: string; positionMs?: number; subtitles?: { url: string; name: string }[]; headers?: Record<string, string> }): Promise<{ positionMs: number; durationMs: number; endBy: string; ok: boolean }>;
}
export const ExternalPlayer = registerPlugin<ExternalPlayerPlugin>('ExternalPlayer');

export interface PickedFile { uri: string; name: string; size: number; mime?: string }
export interface MediaPickerPlugin {
  pick(o?: { books?: boolean; games?: boolean }): Promise<{ files: PickedFile[] }>;
  check(o: { uri: string }): Promise<{ ok: boolean }>;
  release(o: { uri: string }): Promise<void>;
  /** Musique déjà sur l'appareil ; `ask` : demander l'autorisation si elle manque */
  music(o: { ask: boolean }): Promise<{ allowed: boolean; tracks: PhoneTrack[] }>;
}
export interface PhoneTrack { id: string; title: string; artist: string; artistId: string; album: string; albumId: string; duration: number; track: number; year: number; added: number }
export const MediaPicker = registerPlugin<MediaPickerPlugin>('MediaPicker');
/** Livres en un seul fichier : lecture par morceaux et pages de PDF */
export interface BooksPlugin {
  prepare(o: { uri: string }): Promise<{ uri: string; size: number }>;
  fetch(o: { url: string; headers: Record<string, string>; key: string }): Promise<{ uri: string; size: number }>;
  read(o: { uri: string; offset: number; length: number }): Promise<{ data: string }>;
  pdfOpen(o: { uri: string }): Promise<{ count: number }>;
  pdfPage(o: { uri: string; page: number; width: number }): Promise<{ data: string }>;
}
export const Books = registerPlugin<BooksPlugin>('Books');

/** Enregistrement d'une chaîne sur l'appareil ; heures en millisecondes */
export interface NativeRecording {
  id: number;
  ref: string;
  profile: string;
  title: string;
  channel: string;
  desc?: string;
  image?: string;
  /** Début du programme ; `start` et `stop` comprennent les marges, `asked` = moment de la demande */
  from: number;
  asked: number;
  start: number;
  stop: number;
  ended?: number;
  state: 'planned' | 'running' | 'done' | 'failed';
  error?: 'space' | 'format' | 'network' | 'blocked' | 'missed';
  path: string;
  bytes: number;
}
export interface RecorderPlugin {
  add(r: Omit<NativeRecording, 'state' | 'path' | 'bytes'> & { url: string; hls: boolean; headers: Record<string, string>; volume: number; notice: string; stopLabel: string }): Promise<{ list: NativeRecording[]; exact: boolean }>;
  list(): Promise<{ list: NativeRecording[]; exact: boolean }>;
  finish(o: { id: number }): Promise<void>;
  forget(o: { id: number; file?: boolean }): Promise<void>;
}
export const Recorder = registerPlugin<RecorderPlugin>('Recorder');
export const Downloads = registerPlugin<DownloadsPlugin>('Downloads');
export const LanFiles = registerPlugin<LanFilesPlugin>('LanFiles');
export const Dlna = registerPlugin<DlnaPlugin>('Dlna');
export const Cast = registerPlugin<CastPlugin>('Cast');
export const Renderer = registerPlugin<RendererPlugin>('Renderer');

/** Mosaïque : 2 à 4 chaînes affichées ensemble derrière l'interface */
export interface MultiviewPlugin {
  open(req: { items: { url: string; kind: string; headers?: Record<string, string> }[]; sound: number }): Promise<void>;
  sound(req: { index: number }): Promise<void>;
  close(): Promise<void>;
  addListener(event: 'state', fn: (e: { index: number; state: 'playing' | 'waiting' | 'error'; error?: string }) => void): Promise<{ remove: () => Promise<void> }>;
}
export const Multiview = registerPlugin<MultiviewPlugin>('Multiview');

export interface WidgetItem {
  title: string;
  sub?: string;
  /** Route interne ouverte par un appui (#/item?ref=…) */
  route: string;
  image?: string;
  progress?: number;
}

export interface HomeWidgetPlugin {
  /** Met à jour le widget « Reprendre » de l'écran d'accueil */
  update(req: { items: WidgetItem[]; title: string; empty: string; kind?: 'resume' | 'upcoming' }): Promise<void>;
  /** Route demandée par le widget au démarrage à froid */
  consumeLaunch(): Promise<{ route?: string }>;
  /** Couleur Material You du fond d'écran (Android 12+), absente sinon */
  systemAccent(): Promise<{ color?: string }>;
  /** Feuille de partage Android */
  share(req: { text: string; title?: string }): Promise<void>;
  addListener(event: 'open', fn: (e: { route: string }) => void): Promise<{ remove: () => Promise<void> }>;
  /** Widget « En cours » : titre, artiste, état et pochette du lecteur audio */
  nowPlaying(req: { title: string; sub: string; playing: boolean; image?: string }): Promise<void>;
  addListener(event: 'command', fn: (e: { cmd: 'toggle' | 'prev' | 'next' }) => void): Promise<{ remove: () => Promise<void> }>;
}

export const HomeWidget = registerPlugin<HomeWidgetPlugin>('HomeWidget');

export interface LiveUpdatePlugin {
  info(): Promise<{ nativeApi: number; bundle: string }>;
  /** Télécharge, vérifie et applique une nouvelle interface (la page se recharge) */
  install(req: { url: string; version: string; sha256: string; sig: string }): Promise<void>;
  /** L'interface a démarré correctement */
  ready(): Promise<void>;
  /** Revient à l'interface fournie avec l'APK */
  reset(): Promise<void>;
  addListener(event: 'progress', fn: (e: { progress: number }) => void): Promise<{ remove: () => Promise<void> }>;
}

export const LiveUpdate = registerPlugin<LiveUpdatePlugin>('LiveUpdate');

export interface VoicePlugin {
  available(): Promise<{ available: boolean }>;
  listen(o: { lang?: string; prompt?: string }): Promise<{ text: string }>;
}
export const Voice = registerPlugin<VoicePlugin>('Voice');

export interface WatchNextItem { key: string; title: string; subtitle: string; image?: string; route: string; kind: 'movie' | 'episode'; positionMs: number; durationMs: number; updatedAt: number }
export interface WatchNextPlugin {
  /** Remplace la rangée « Continuer à regarder » de l'accueil Android TV par ces titres */
  publish(o: { items: WatchNextItem[] }): Promise<{ supported: boolean }>;
}
export const WatchNext = registerPlugin<WatchNextPlugin>('WatchNext');

export interface WakePlugin {
  wake(o: { mac: string; broadcast?: string }): Promise<{ sent: number }>;
  network(): Promise<{ online: boolean; metered: boolean; cellular: boolean }>;
  /** Touches de volume données à la page (événement « umh-volume », detail 1 = bas, -1 = haut) */
  volumeKeys(o: { on: boolean }): Promise<void>;
  /** Boutons de la télécommande donnés à la page en appui long (événement « umh-key ») ; `learn` : le prochain bouton, quel qu'il soit */
  remoteKeys(o: { codes: number[]; learn: boolean }): Promise<void>;
}
export const Wake = registerPlugin<WakePlugin>('Wake');

export interface AudioDevice { name: string; bluetooth: boolean }
export interface AudioDevicesPlugin {
  current(): Promise<{ devices: AudioDevice[] }>;
  addListener(event: 'change', fn: (e: { added?: AudioDevice[]; removed?: AudioDevice[] }) => void): Promise<{ remove: () => Promise<void> }>;
}
export const AudioDevices = registerPlugin<AudioDevicesPlugin>('AudioDevices');

export interface MusicItem { token: string; url: string; title: string; artist?: string; album?: string; artwork?: string; hls?: boolean; headers?: Record<string, string>; gain?: number; loop?: boolean; /** Langue préférée quand il y a plusieurs pistes */ lang?: string; /** Positions exactes, au prix d'un départ plus lent */ exact?: boolean }
export interface MusicEvent {
  type: 'ready' | 'time' | 'playing' | 'waiting' | 'play' | 'pause' | 'ended' | 'error' | 'item' | 'next' | 'prev' | 'car';
  token: string;
  position?: number;
  duration?: number;
  index?: number;
  /** Titre suivant atteint de lui-même (et non par le bouton « suivant ») ; `left` = position où le précédent a été quitté */
  auto?: boolean;
  /** Le son sort déjà (enchaînement sans attente) */
  playing?: boolean;
  left?: number;
  message?: string;
}
export interface CarNode { id: string; title: string; artist?: string; album?: string; art?: string; folder?: boolean; url?: string; hls?: boolean; ref?: string; kind?: string }
export interface MusicPlugin {
  load(o: MusicItem & { startMs: number; play: boolean }): Promise<void>;
  setNext(o: { items: MusicItem[] }): Promise<void>;
  advance(o: { token: string; volume: number }): Promise<{ ok: boolean }>;
  play(): Promise<void>;
  pause(): Promise<void>;
  seek(o: { ms: number }): Promise<void>;
  setRate(o: { rate: number }): Promise<void>;
  setVolume(o: { volume: number; fadeMs?: number }): Promise<void>;
  setEq(o: { on: boolean; gains: number[]; preamp: number }): Promise<void>;
  setSkipSilence(o: { on: boolean }): Promise<void>;
  /** Range un son fabriqué par l'app (WAV en base64) dans son cache ; rend une adresse file:// */
  saveSound(o: { name: string; data: string }): Promise<{ url: string }>;
  stop(): Promise<void>;
  state(): Promise<{ mode: '' | 'app' | 'car'; playing: boolean; position: number; index: number; items?: { token: string; ref?: string; title?: string; artist?: string; album?: string; art?: string; kind?: string }[] }>;
  setLibrary(o: { tree: Record<string, CarNode[]> | null }): Promise<void>;
  addListener(event: 'event', fn: (e: MusicEvent) => void): Promise<{ remove: () => Promise<void> }>;
}
export const Music = registerPlugin<MusicPlugin>('Music');

/** Où lire le dernier épisode d'une série dans la réponse du serveur (chemins « a.b.c ») */
export interface EpisodeProbe {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  /** Ajouté devant l'identifiant du serveur pour former la référence de l'app */
  idPrefix: string;
  fields: { list: string; id: string; season: string; episode: string; title: string; watched: string };
}
export interface BackgroundSeries extends EpisodeProbe { ref: string; notifTitle: string; key: number; id: string }
/** Série à enregistrer app fermée (voir ShowPlanner.java) */
export interface BackgroundShow { channel: string; title: string; name: string; guide: string; ids: string[]; seen: number[]; had: string[]; record: Record<string, unknown> }
export interface BackgroundPlugin {
  configure(o: {
    episodes?: { profile: string; quietFrom: string; quietTo: string; channel: string; series: BackgroundSeries[] } | null;
    backup?: { profile: string; url: string; headers: Record<string, string>; body: string; preparedAt: number; dueAt: number } | null;
    shows?: { profile: string; shows: BackgroundShow[] } | null;
  }): Promise<{ scheduled: boolean }>;
  state(): Promise<{ episodes?: { profile?: string; known?: Record<string, { key: number; id: string }> }; backup?: { profile?: string; doneAt?: number; error?: string }; shows?: { profile?: string; shows?: { channel: string; title: string; learned: { start: number; episode: string }[] }[] } }>;
}
export const Background = registerPlugin<BackgroundPlugin>('Background');

/** Voix de synthèse d'Android (livres lus à voix haute) */
export interface TtsPlugin {
  speak(o: { items: { id: string; text: string }[]; lang?: string; rate: number; flush: boolean; title: string; text: string }): Promise<void>;
  stop(): Promise<void>;
  addListener(event: 'tts', fn: (e: { type: 'start' | 'done' | 'error' | 'interrupted'; id?: string }) => void): Promise<{ remove: () => Promise<void> }>;
}
export const Tts = registerPlugin<TtsPlugin>('Tts');

export interface AlarmTrack { url: string; hls?: boolean; headers?: Record<string, string> }
/** Réveil tel qu'Android le garde ; jours : 0 = dimanche, vide = une seule fois */
export interface NativeAlarm { id: number; on: boolean; hour: number; minute: number; days: number[]; radio: boolean; title: string; tracks: AlarmTrack[]; channel: string; stop: string; snooze: string }
export interface AlarmPlugin {
  save(o: { list: NativeAlarm[] }): Promise<{ list: NativeAlarm[]; exact: boolean }>;
  state(): Promise<{ list: NativeAlarm[]; exact: boolean }>;
  allow(): Promise<void>;
}
export const Alarm = registerPlugin<AlarmPlugin>('Alarm');

export interface BiometricPlugin {
  available(): Promise<{ available: boolean }>;
  verify(o: { title: string; subtitle?: string; cancel?: string }): Promise<{ ok: boolean; error?: string }>;
}
export const Biometric = registerPlugin<BiometricPlugin>('Biometric');

export interface HeardWord {
  word: string;
  start: number;
  end: number;
}
export interface EarPlugin {
  /** Volume au fil du fichier (dB sous le maximum, un octet par mesure, en base64) */
  levels(o: { url: string; kind: string }): Promise<{ step: number; data: string }>;
  voices(): Promise<{ list: string[] }>;
  fetchVoice(o: { lang: string; url: string }): Promise<void>;
  removeVoice(o: { lang: string }): Promise<void>;
  listen(o: { url: string; kind: string; headers: Record<string, string>; track: number; lang: string; startMs: number }): Promise<void>;
  /** Jusqu'où écouter (s) */
  ahead(o: { to: number }): Promise<void>;
  hush(): Promise<void>;
  addListener(event: 'voice', fn: (e: { percent: number }) => void): Promise<{ remove: () => Promise<void> }>;
  addListener(event: 'words', fn: (e: { from?: number; words?: HeardWord[]; over?: boolean; error?: string }) => void): Promise<{ remove: () => Promise<void> }>;
}
export const Ear = registerPlugin<EarPlugin>('Ear');

export interface OcrBlock {
  text: string;
  lines: number;
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface OcrPlugin {
  /** Texte d'une image JPEG (base64). « model » : le modèle est en cours d'installation */
  read(o: { image: string; script: string }): Promise<{ blocks: OcrBlock[] }>;
}
export const Ocr = registerPlugin<OcrPlugin>('Ocr');

/** Affiches gardées sur l'appareil : les images passent par « /_umh_img?u=… » */
export interface PicturesPlugin {
  auth(o: { origin: string; headers: Record<string, string> }): Promise<void>;
}
export const Pictures = registerPlugin<PicturesPlugin>('Pictures');
