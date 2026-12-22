import { Capacitor } from '@capacitor/core';
import { Music, type MusicEvent, type MusicItem } from '../plugins';
import { settingsStore } from '../lib/store';

/**
 * Musique, podcasts et livres audio sur ExoPlayer (Android) : enchaînement sans blanc, écran éteint, notification,
 * montre et voiture. Cette classe imite un élément <audio> : le lecteur de l'app garde le même code et ne change
 * que d'élément (voir AudioPlayer), et peut toujours revenir à l'élément du navigateur.
 */
export const nativeMusicAvailable = (): boolean => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Music') && settingsStore.get().nativePlayer;

export type TrackMeta = Omit<MusicItem, 'token' | 'url'>;
export interface Upcoming { id: string; index: number; url: string; meta: TrackMeta; duration?: number }
/** Événement « advanced » : ExoPlayer est passé tout seul (ou par la notification) au titre préparé */
export class AdvancedEvent extends Event {
  constructor(readonly next: Upcoming, readonly auto: boolean, readonly leftAt: number, readonly leftDuration: number) {
    super('advanced');
  }
}

export class NativeAudio extends EventTarget {
  /** La boucle est faite par ExoPlayer (`meta.loop`), sans blanc */
  loop = false;
  private seq = 0;
  private token = '';
  private _src = '';
  private pos = 0;
  private stamp = 0;
  private _dur = NaN;
  private _paused = true;
  private live = false;
  private _rate = 1;
  private _volume = 1;
  private upcoming: (Upcoming & { token: string })[] = [];
  /** Infos du prochain `src` (titre, pochette, en-têtes) et position de départ */
  meta: TrackMeta = { title: '' };
  startAt = 0;
  /** Titre chargé, avec ses vraies infos (celles de `meta` peuvent déjà être celles du suivant) */
  private now: TrackMeta = { title: '' };
  readyState = 0;
  ended = false;
  error: { message: string } | null = null;
  crossOrigin: string | null = null;
  /** File lancée depuis la voiture : l'app suit, sans la piloter */
  car = false;

  /** `tag` : jetons distincts quand deux lecteurs se partagent ExoPlayer (écoute privée) */
  constructor(private readonly tag = '') {
    super();
    void Music.addListener('event', (e) => this.onEvent(e));
    let sig = '';
    const eq = () => {
      const { eqEnabled, eqGains, eqPreamp } = settingsStore.get();
      const s = JSON.stringify([eqEnabled, eqGains, eqPreamp]);
      if (s === sig) return;
      sig = s;
      void Music.setEq({ on: eqEnabled, gains: eqGains, preamp: eqPreamp }).catch(() => {});
    };
    eq();
    settingsStore.subscribe(eq);
  }

  private fire(t: string) {
    this.dispatchEvent(new Event(t));
  }
  private at(p: number) {
    this.pos = p;
    this.stamp = performance.now();
  }

  private onEvent(e: MusicEvent) {
    if (e.type === 'next' || e.type === 'prev') return this.fire(e.type);
    if (e.type === 'car') {
      this.car = true;
      this.token = e.token;
      return this.fire('car');
    }
    if (e.type === 'item') {
      const i = this.upcoming.findIndex((u) => u.token === e.token);
      if (this.car) {
        this.token = e.token;
        this.at(e.position ?? 0);
        this._dur = e.duration || NaN;
        this.dispatchEvent(new CustomEvent('carItem', { detail: e.index ?? 0 }));
        return;
      }
      if (i < 0) {
        // Passage demandé par l'app (voir src) : le titre préparé est prêt, souvent déjà en train de jouer
        if (e.token !== this.token || this.readyState) return;
        this.readyState = 4;
        this._dur = e.duration || NaN;
        this.at(e.position ?? 0);
        this.fire('loadedmetadata');
        this.fire('canplay');
        if (e.playing) {
          this.live = true;
          this._paused = false;
          this.fire('playing');
        }
        return;
      }
      const u = this.upcoming[i];
      const left = this._dur;
      this.upcoming = this.upcoming.slice(i + 1);
      this.token = u.token;
      this._src = u.url;
      this.now = u.meta;
      this._dur = e.duration || u.duration || NaN;
      this.ended = false;
      this._volume = u.meta.gain ?? 1;
      this.at(e.position ?? 0);
      this.dispatchEvent(new AdvancedEvent(u, !!e.auto, e.left ?? 0, left));
      return;
    }
    // Reste d'un titre qui n'est plus celui en cours
    if (e.token !== this.token) return;
    if (e.duration) this._dur = e.duration;
    if (e.position !== undefined) this.at(e.position);
    switch (e.type) {
      case 'ready': {
        const first = this.readyState < 4;
        this.readyState = 4;
        if (first) this.fire('loadedmetadata');
        this.fire('canplay');
        break;
      }
      case 'time':
        if (e.playing === false) this.live = false;
        if (this.readyState) this.fire('timeupdate');
        break;
      case 'playing':
        this.live = true;
        this._paused = false;
        this.ended = false;
        this.fire('playing');
        break;
      case 'waiting':
        this.at(this.currentTime);
        this.live = false;
        this.fire('waiting');
        break;
      case 'play':
        this._paused = false;
        this.fire('play');
        break;
      case 'pause':
        this.at(this.currentTime);
        this.live = false;
        this._paused = true;
        this.fire('pause');
        break;
      case 'ended':
        this.live = false;
        this.ended = true;
        this._paused = true;
        this.fire('ended');
        break;
      case 'error':
        this.live = false;
        this.error = { message: e.message ?? '' };
        this.fire('error');
        break;
    }
  }

  get src(): string {
    return this._src;
  }

  set src(url: string) {
    const next = this.upcoming[0];
    const old = this.upcoming;
    this._src = url;
    this.now = { ...this.meta };
    this.car = false;
    this.error = null;
    this.ended = false;
    this.live = false;
    this._dur = NaN;
    this.readyState = 0;
    this._paused = true;
    this.at(this.startAt);
    const ms = Math.round(this.startAt * 1000);
    this.startAt = 0;
    const load = () => Music.load({ ...this.meta, token: this.token, url, startMs: ms, play: false });
    const fail = (e: Error) => {
      this.error = { message: e.message };
      this.fire('error');
    };
    if (next && next.url === url && !ms) {
      // Déjà préparé par ExoPlayer : on y passe tout de suite
      this.token = next.token;
      this.upcoming = old.slice(1);
      const t = next.token;
      void Music.advance({ token: t, volume: this._volume })
        .then((r) => {
          if (r.ok || this.token !== t) return;
          this.upcoming = [];
          return load().then(() => (this._paused ? undefined : Music.play()));
        })
        .catch(fail);
    } else {
      this.upcoming = [];
      this.token = `${this.tag}t${++this.seq}`;
      void load().catch(fail);
    }
    void Music.setRate({ rate: this._rate }).catch(() => {});
  }

  getAttribute(n: string): string | null {
    return n === 'src' ? this._src || null : null;
  }

  removeAttribute(n: string): void {
    if (n !== 'src') return;
    const had = !!this._src || this.car;
    this._src = '';
    this.token = '';
    this.car = false;
    this.upcoming = [];
    this.live = false;
    this._paused = true;
    this.readyState = 0;
    if (had) void Music.stop().catch(() => {});
  }

  /** Un autre lecteur a pris ExoPlayer : on lâche sans rien arrêter */
  forget(): void {
    this._src = '';
    this.token = '';
    this.upcoming = [];
    this.live = false;
    this._paused = true;
    this.readyState = 0;
  }

  /** Titre en cours et suivant déjà préparé, pour les donner à un autre téléphone */
  sharing(): { token: string; url: string; meta: TrackMeta; next?: { token: string; url: string; meta: TrackMeta } } | null {
    if (!this._src || this.car) return null;
    const n = this.upcoming[0];
    return { token: this.token, url: this._src, meta: this.now, next: n && { token: n.token, url: n.url, meta: n.meta } };
  }

  load(): void {
    /* rien : le changement de src suffit */
  }

  /** Reprend la main sur une lecture lancée en voiture */
  adopt(playing: boolean, position: number): void {
    this.car = true;
    this._paused = !playing;
    this.live = playing;
    this.readyState = 4;
    this.at(position);
  }

  setUpcoming(list: Upcoming[]): void {
    if (this.car || !this._src) return;
    this.upcoming = list.map((u) => ({ ...u, token: this.upcoming.find((o) => o.id === u.id && o.url === u.url)?.token ?? `${this.tag}t${++this.seq}` }));
    void Music.setNext({ items: this.upcoming.map((u) => ({ ...u.meta, token: u.token, url: u.url })) }).catch(() => {});
  }

  play(): Promise<void> {
    this._paused = false;
    return Music.play();
  }

  pause(): void {
    this.at(this.currentTime);
    this.live = false;
    this._paused = true;
    void Music.pause().catch(() => {});
  }

  get paused(): boolean {
    return this._paused;
  }

  get currentTime(): number {
    const t = this.live ? this.pos + ((performance.now() - this.stamp) / 1000) * this._rate : this.pos;
    return this._dur > 0 ? Math.min(t, this._dur) : t;
  }

  set currentTime(t: number) {
    this.at(Math.max(0, t));
    this.ended = false;
    void Music.seek({ ms: Math.round(Math.max(0, t) * 1000) }).catch(() => {});
    this.fire('timeupdate');
  }

  get duration(): number {
    return this._dur;
  }

  get playbackRate(): number {
    return this._rate;
  }

  set playbackRate(r: number) {
    this.at(this.currentTime);
    this._rate = r;
    void Music.setRate({ rate: r }).catch(() => {});
  }

  get volume(): number {
    return this._volume;
  }

  set volume(v: number) {
    if (v === this._volume) return;
    this._volume = v;
    void Music.setVolume({ volume: v }).catch(() => {});
  }

  /** Fondu fait par Android : régulier même écran éteint, quand les minuteries de la page ralentissent */
  fade(to: number, secs: number): void {
    this._volume = to;
    void Music.setVolume({ volume: to, fadeMs: Math.round(secs * 1000) }).catch(() => {});
  }
}

let shared: NativeAudio | null = null;
export const nativeAudio = (): NativeAudio => (shared ??= new NativeAudio());
