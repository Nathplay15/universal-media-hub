import { Capacitor } from '@capacitor/core';
import { NativePlayer, type NativePlayerEvent, type NativeTrack, type Picture } from '../plugins';
import { settingsStore } from '../lib/store';
import { tr } from '../i18n';
import { claimNativeForVideo, releaseNativeVideo } from './nativeRadio';

const OFF_KEY = 'umh_native_off';

/**
 * Le lecteur natif est-il utilisable ici (app Android + réglage activé, sans échec récent pour ce titre) ?
 * `offline` : fichier téléchargé. Pas de transcodage possible pour lui, donc ExoPlayer est utilisé même
 * si le réglage est désactivé (il lit MKV, HEVC, E-AC-3… que la WebView refuse).
 */
export function nativePlayerEnabled(ref?: string, offline = false): boolean {
  if ((!settingsStore.get().nativePlayer && !offline) || !Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('NativePlayer')) return false;
  if (ref) {
    try {
      if ((JSON.parse(sessionStorage.getItem(OFF_KEY) ?? '[]') as string[]).includes(ref)) return false;
    } catch {
      /* rien */
    }
  }
  return true;
}

/** Après un échec, ce titre repasse sur le lecteur classique jusqu'au prochain lancement de l'app. */
export function disableNativeFor(ref: string): void {
  try {
    const l = JSON.parse(sessionStorage.getItem(OFF_KEY) ?? '[]') as string[];
    if (!l.includes(ref)) sessionStorage.setItem(OFF_KEY, JSON.stringify([...l, ref]));
  } catch {
    /* rien */
  }
}

/** URL lisible par ExoPlayer (pas les blob: du navigateur ni les fichiers choisis dans la WebView) */
export function nativeCanPlay(url?: string): boolean {
  return !!url && /^(https?|file|content|rtsp):/i.test(url);
}

/**
 * Imite un HTMLVideoElement au-dessus d'ExoPlayer : le lecteur web garde exactement le même code
 * (événements play/pause/timeupdate…, currentTime, volume…) et pilote la vidéo native affichée
 * derrière la WebView.
 */
export class NativeVideo extends EventTarget {
  private pos = 0;
  private stamp = 0;
  private _dur = NaN;
  private _buf = 0;
  private _paused = true;
  private _playing = false;
  private _rate = 1;
  private _volume = 1;
  /** Le volume est celui de l'appareil (comme ses touches) ; faux : appareil à volume fixe, réglé dans le lecteur */
  private sys = true;
  private volAt = 0;
  /** Déplacements à la seconde exacte (lecture à plusieurs), sinon à l'image clé la plus proche */
  exact = false;
  private _muted = false;
  private sub: { remove: () => Promise<void> } | null = null;
  readyState = 0;
  /** Première image vidéo affichée par ExoPlayer (diagnostic) */
  firstFrame = false;
  /** Faux pour un fichier sans index (certains MKV) : ExoPlayer ne peut que repartir du début */
  seekable = true;
  /** Position demandée quand le fichier ne permet pas de s'y rendre (événement « unseekable ») */
  seekTarget = 0;
  private wantStart = 0;
  /** Nombre d'événements reçus du natif (diagnostic) */
  events = 0;
  inPip = false;
  /** Réglage de l'image, appliqué à l'ouverture */
  picture?: Picture;
  /** Empreinte sonore reçue pendant la lecture */
  onPrints: ((at: number, prints: number[]) => void) | null = null;
  /** Dernier code d'erreur d'ExoPlayer */
  code = 0;
  videoWidth = 0;
  videoHeight = 0;
  error: { code: number; message: string } | null = null;
  tracks: { audio: NativeTrack[]; text: NativeTrack[]; videoCodec?: string; audioCodec?: string } = { audio: [], text: [] };
  /** Pas de pistes de texte côté WebView : les sous-titres sont dessinés par l'interface */
  readonly textTracks = { length: 0 } as unknown as TextTrackList;

  constructor() {
    super();
    claimNativeForVideo();
    void NativePlayer.addListener('event', (e) => this.onEvent(e)).then((h) => (this.sub = h));
    document.documentElement.classList.add('native-video');
    void NativePlayer.systemVolume({})
      .then((r) => {
        this.sys = r.supported;
        if (r.supported) this._volume = r.value;
        this.fire('volumechange');
      })
      .catch(() => (this.sys = false));
  }

  private fire(type: string) {
    this.dispatchEvent(new Event(type));
  }

  private onEvent(e: NativePlayerEvent) {
    this.events++;
    switch (e.type) {
      case 'firstFrame':
        this.firstFrame = true;
        break;
      case 'time':
        if (e.position !== undefined) {
          this.pos = e.position;
          this.stamp = performance.now();
        }
        if (e.duration && e.duration > 0 && e.duration !== this._dur) {
          this._dur = e.duration;
          this.fire('durationchange');
        }
        if (e.buffered !== undefined) this._buf = e.buffered;
        // Touches de volume du téléphone (sauf juste après un geste, le temps qu'il soit appliqué)
        if (this.sys && e.volume !== undefined && Math.abs(e.volume - this._volume) > 0.04 && performance.now() - this.volAt > 1200) {
          this._volume = e.volume;
          this.fire('volumechange');
        }
        this.fire('timeupdate');
        break;
      case 'ready':
        this.error = null;
        this.seekable = e.seekable !== false;
        if (!this.seekable && this.wantStart > 2 && this.readyState < 4) {
          this.seekTarget = this.wantStart;
          this.wantStart = 0;
          queueMicrotask(() => this.fire('unseekable'));
        }
        if (e.duration && e.duration > 0) this._dur = e.duration;
        if (e.width) this.videoWidth = e.width;
        if (e.height) this.videoHeight = e.height;
        if (this.readyState < 4) {
          this.readyState = 4;
          this.fire('loadedmetadata');
          this.fire('durationchange');
        }
        this.fire('canplay');
        break;
      case 'size':
        this.videoWidth = e.width ?? 0;
        this.videoHeight = e.height ?? 0;
        break;
      case 'play':
        this._paused = false;
        this.stamp = performance.now();
        this.fire('play');
        break;
      case 'pause':
        this._paused = true;
        this._playing = false;
        this.fire('pause');
        break;
      case 'playing':
        this._playing = true;
        this.stamp = performance.now();
        this.fire('playing');
        break;
      case 'waiting':
        this._playing = false;
        this.fire('waiting');
        break;
      case 'ended':
        this._playing = false;
        this._paused = true;
        this.fire('pause');
        this.fire('ended');
        break;
      case 'tracks':
        this.tracks = { audio: e.audio ?? [], text: e.text ?? [], videoCodec: e.videoCodec, audioCodec: e.audioCodec };
        this.fire('tracks');
        break;
      case 'print':
        if (e.prints && e.position !== undefined) this.onPrints?.(e.position, e.prints);
        break;
      case 'pip':
        this.inPip = !!e.on;
        this.fire(e.on ? 'enterpictureinpicture' : 'leavepictureinpicture');
        break;
      case 'error':
        this.code = e.code ?? 0;
        // Codes 4xxx (décodage) et 3xxx (format) : le fichier n'est pas lisible ; 2xxx : réseau
        this.error = { code: e.code && e.code >= 2000 && e.code < 3000 ? 2 : 4, message: nativeErrorText(e.code ?? 0, this.local) };
        this._playing = false;
        this.fire('error');
        break;
    }
  }

  /** Fichier de l'appareil (téléchargement) : aucun serveur en cause dans les erreurs */
  private local = false;

  load(url: string, kind: string, at: number, opts: { headers?: Record<string, string>; audioOrdinal?: number; textOrdinal?: number; title?: string; subtitle?: string; artwork?: string; live?: boolean; shift?: boolean; fromStart?: boolean } = {}): void {
    this.local = url.startsWith('file:');
    this.readyState = 0;
    this.firstFrame = false;
    this.seekable = true;
    this.wantStart = at;
    this.error = null;
    this.pos = at;
    this.stamp = performance.now();
    void NativePlayer.load({ url, kind, startMs: Math.round(at * 1000), headers: opts.headers, audioOrdinal: opts.audioOrdinal, textOrdinal: opts.textOrdinal, matchFrameRate: settingsStore.get().matchFrameRate, background: settingsStore.get().backgroundPlay, pip: settingsStore.get().autoPip, title: opts.title, subtitle: opts.subtitle, artwork: opts.artwork, live: opts.live, shift: opts.shift, fromStart: opts.fromStart, passthrough: settingsStore.get().audioPassthrough, picture: this.picture }).catch((err: Error) => {
      this.error = { code: 4, message: err.message };
      this.fire('error');
    });
    void NativePlayer.setRate({ rate: this._rate }).catch(() => {});
    this.applyVolume();
  }

  /** Le lecteur joue toujours à plein volume quand c'est l'appareil qui règle : jamais de vidéo muette par un vieux réglage */
  private applyVolume(): void {
    void NativePlayer.setVolume({ volume: this._muted ? 0 : this.sys ? 1 : this._volume }).catch(() => {});
  }

  get currentTime(): number {
    if (this._playing) return this.pos + ((performance.now() - this.stamp) / 1000) * this._rate;
    return this.pos;
  }

  set currentTime(t: number) {
    const v = Math.max(0, t);
    if (!this.seekable && this.readyState >= 4) {
      this.seekTarget = v;
      this.fire('unseekable');
      return;
    }
    this.pos = v;
    this.stamp = performance.now();
    void NativePlayer.seek({ ms: Math.round(v * 1000), exact: this.exact }).catch(() => {});
    this.fire('seeking');
    this.fire('timeupdate');
  }

  get duration(): number {
    return this._dur;
  }

  get paused(): boolean {
    return this._paused;
  }

  get buffered(): TimeRanges {
    const end = this._buf;
    return { length: end > 0 ? 1 : 0, start: () => 0, end: () => end } as TimeRanges;
  }

  play(): Promise<void> {
    this._paused = false;
    return NativePlayer.play().catch(() => {});
  }

  /** Pause d'une chaîne : la connexion est libérée, la dernière image reste affichée */
  hold(): Promise<void> {
    this._paused = true;
    return NativePlayer.hold();
  }

  pause(): void {
    this._paused = true;
    void NativePlayer.pause().catch(() => {});
  }

  get playbackRate(): number {
    return this._rate;
  }

  set playbackRate(r: number) {
    this.pos = this.currentTime;
    this.stamp = performance.now();
    this._rate = r;
    void NativePlayer.setRate({ rate: r }).catch(() => {});
    this.fire('ratechange');
  }

  get volume(): number {
    return this._volume;
  }

  set volume(v: number) {
    this._volume = Math.max(0, Math.min(1, v));
    this.volAt = performance.now();
    if (this.sys) {
      void NativePlayer.systemVolume({ value: this._volume })
        .then((r) => {
          if (r.supported) return;
          this.sys = false;
          this.applyVolume();
        })
        .catch(() => {});
    } else this.applyVolume();
    this.fire('volumechange');
  }

  get muted(): boolean {
    return this._muted;
  }

  set muted(m: boolean) {
    this._muted = m;
    this.applyVolume();
    this.fire('volumechange');
  }

  selectTrack(type: 'audio' | 'text', ordinal: number): void {
    void NativePlayer.selectTrack({ type, ordinal }).catch(() => {});
  }

  /** Plein écran géré par Android (barres système masquées + paysage selon la vidéo) */
  enterPip(): Promise<void> {
    return NativePlayer.enterPip();
  }

  setFullscreen(on: boolean): void {
    void NativePlayer.setFullscreen({ on }).catch(() => {});
  }

  getVideoPlaybackQuality(): undefined {
    return undefined;
  }

  destroy(): void {
    void this.sub?.remove();
    this.sub = null;
    document.documentElement.classList.remove('native-video');
    releaseNativeVideo();
    void NativePlayer.release().catch(() => {});
  }
}

/** Message lisible pour un code d'erreur ExoPlayer (PlaybackException), le code reste visible pour le dépannage */
export function nativeErrorText(code: number, local = false): string {
  let t: string;
  if (code === 1003 || code === 2002) t = tr("Le serveur met trop de temps à envoyer la vidéo (transcodage trop lent ou réseau saturé). Réessaie, ou choisis une qualité plus basse.");
  else if (code === 2001) t = tr("Impossible de joindre le serveur. Vérifie ton Wi-Fi.");
  else if (code === 2004) t = tr("Le serveur a refusé la vidéo (session expirée ou fichier introuvable).");
  else if (local && code >= 2000 && code < 3000) t = tr("Le fichier téléchargé n'est plus sur l'appareil. Supprime-le des téléchargements, puis télécharge-le à nouveau.");
  else if (code === 2005 || code === 2008) t = tr("Fichier introuvable sur le serveur.");
  else if (code >= 2000 && code < 3000) t = tr("Erreur réseau pendant la lecture");
  else if (code >= 3000 && code < 4000) t = tr("Format ou codec non pris en charge par cet appareil");
  else if (code >= 4000 && code < 5000) t = tr("Ce fichier ne peut pas être décodé par l'appareil (codec non pris en charge)");
  else if (code >= 5000 && code < 6000) t = tr("La piste audio de ce fichier n'est pas prise en charge par l'appareil");
  else if (code >= 6000 && code < 7000) t = tr("Contenu protégé non lisible sur cet appareil");
  else t = tr("Erreur de lecture");
  return code ? `${t} (${tr("code {0}", [code])})` : t;
}
