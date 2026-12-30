import { jukeAvailable } from '../lib/jukebox';
import { useBackClose } from '../lib/backClose';
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MediaItem } from '@umh/types';
import type { default as Hls, HlsConfig } from 'hls.js';
import { Capacitor } from '@capacitor/core';
import { bookmarks as listBookmarks, canBookmark, deleteBookmark, getStream, lyrics as fetchLyrics, reportPlayback, saveBookmark } from '../direct/engine';
import type { Bookmark, LyricLine } from '../direct/types';
import { recordPlayStart, recordProgress, setSetting, settingsStore, useSettings, useStore } from '../lib/store';
import { corsOk, isRouted, resumeEq, routeThroughEq } from '../lib/equalizer';
import { trackGain } from '../lib/replayGain';
import { fmtClock } from '../lib/format';
import { haptic } from '../lib/theme';
import { Icon } from '../ui/icons';
import { Img } from '../ui/Img';
import { Sheet, SheetItem } from '../ui/Sheet';
import { toast } from '../ui/toast';
import { nativeAudio, nativeMusicAvailable, type AdvancedEvent, type TrackMeta, type Upcoming } from './nativeAudio';
import { nativeCanPlay } from './nativeVideo';
import { audioStore, closeAudio, jumpTo, nextIndexes, onAudioCmd, peekNext, removeFromQueue, skip, sleepStore } from './audioStore';
type StreamInfo = Awaited<ReturnType<typeof getStream>>;
import { useImageSrc } from '../lib/nativeImage';
import { tr } from '../i18n';
import { Cast, castCancelled, Music } from '../plugins';
import { castAvailable, castItem, endCurrentCast } from '../lib/cast';
import { showCastPicker } from '../ui/CastUi';
import { endStory } from '../lib/bedtime';
import { isSong, noteSong } from '../lib/heard';
import { navigate } from '../lib/router';
import { nativeRadioAvailable, pauseNativeRadio, playNativeRadio, radioOwnsNative, resumeNativeRadio, stopNativeRadio } from './nativeRadio';

const TranscriptSheet = lazy(() => import('./TranscriptSheet').then((m) => ({ default: m.TranscriptSheet })));
const EqualizerSheet = lazy(() => import('../ui/Equalizer').then((m) => ({ default: m.EqualizerSheet })));
const Karaoke = lazy(() => import('./Karaoke').then((m) => ({ default: m.Karaoke })));

const RATES = [0.75, 1, 1.25, 1.5, 1.75, 2];
const SLEEP = [15, 30, 45, 60, 90];

/** Livre audio ou podcast : sauts de 15/30 s, reprise de la position serveur */
const spoken = (it?: { type: string; extra?: Record<string, unknown> }) => !!it && (it.type === 'book' || it.type === 'podcast' || it.type === 'episode' || !!it.extra?.podcast);

/** Ce qu'affichent la notification, la montre et la voiture */
const metaOf = (it: MediaItem, hls: boolean, headers?: Record<string, string>): TrackMeta => ({ title: it.title, artist: it.artist ?? it.seriesTitle ?? '', album: it.album ?? '', artwork: (it.poster ?? it.thumb)?.replace(/^https?:\/\/localhost\/_capacitor_content_\//, 'content://'), hls, headers, gain: trackGain(it), loop: !!it.extra?.ambient });

export function AudioPlayer({ hidden }: { hidden?: boolean }) {
  const st = useStore(audioStore);
  const web = useRef<HTMLAudioElement>(null);
  /** Élément en service : celui du navigateur, ou ExoPlayer sur Android */
  const el = useRef<HTMLAudioElement | null>(null);
  const [engine, setEngine] = useState<'native' | 'web'>(() => (nativeMusicAvailable() ? 'native' : 'web'));
  /** Titres qu'ExoPlayer n'a pas su lire : laissés au navigateur */
  const webOnly = useRef(new Set<string>());
  const hls = useRef<Hls | null>(null);
  /** Adresses de secours du flux en cours (radios) : essayées tour à tour si le flux ne démarre pas */
  const alts = useRef<string[]>([]);
  /** Radio lue par ExoPlayer (Android) : adresses et infos pour (re)démarrer le lecteur natif */
  const native = useRef<{ urls: string[]; info: { title?: string; subtitle?: string; artwork?: string } } | null>(null);
  const startNative = () => {
    const n = native.current;
    if (!n) return;
    audioStore.set((s) => ({ ...s, buffering: true, error: undefined }));
    void playNativeRadio(
      n.urls,
      n.info,
      (e) => {
        if (e.type === 'playing') audioStore.set((s) => ({ ...s, buffering: false, playing: true }));
        else if (e.type === 'waiting') audioStore.set((s) => ({ ...s, buffering: true }));
        else if (e.type === 'song' && e.title) {
          const s = audioStore.get();
          const it = s.queue[s.index];
          if (!it?.extra?.radio || !isSong(e.title, it.title)) return audioStore.set((x) => ({ ...x, song: undefined }));
          audioStore.set((x) => ({ ...x, song: e.title }));
          noteSong(it, e.title);
        }
        // Pause / lecture depuis la notification ou l'écran verrouillé
        else if (e.type === 'pause') audioStore.set((s) => (s.playing ? { ...s, playing: false, buffering: false } : s));
        else if (e.type === 'play') audioStore.set((s) => (s.playing ? s : { ...s, playing: true }));
        else if (e.type === 'error') {
          audioStore.set((s) => ({ ...s, buffering: false, playing: false, error: tr("Cette radio ne répond pas") }));
          toast(tr("Impossible de lire cette radio"), 'err', { label: tr("Suivant"), run: () => skip(1) });
        }
      },
      () => audioStore.set((s) => ({ ...s, playing: false, buffering: false })),
    );
  };
  const nextAlt = (a: HTMLAudioElement): boolean => {
    const n = alts.current.shift();
    if (!n) return false;
    a.src = n;
    if (audioStore.get().playing) void a.play().catch(() => {});
    return true;
  };
  /** Clé de l'élément <audio> : changée pour repartir d'un élément neuf, non branché sur l'égaliseur */
  const [elKey, setElKey] = useState(0);
  useLayoutEffect(() => {
    el.current = engine === 'native' ? (nativeAudio() as unknown as HTMLAudioElement) : web.current;
  }, [engine, elKey]);
  /** Change d'élément et recharge le titre en cours sur le nouveau */
  const switchTo = (to: 'native' | 'web') => {
    const a = el.current;
    a?.pause();
    a?.removeAttribute('src');
    a?.load();
    hls.current?.destroy();
    hls.current = null;
    loadedNonce.current = -1;
    setEngine(to);
  };
  const [eqOpen, setEqOpen] = useState(false);
  /** Pochette absente (morceau du téléphone sans image) */
  const [noArt, setNoArt] = useState<string>();
  const [textOpen, setTextOpen] = useState(false);
  const eqOn = useSettings().eqEnabled;
  const skipSilence = useSettings().skipSilence;
  const loadedNonce = useRef(-1);
  const engineRef = useRef(engine);
  engineRef.current = engine;
  const lastTick = useRef(0);
  /** Livre en plusieurs fichiers (hors ligne) : fichiers lus à la suite, positions comptées sur la durée totale */
  const parts = useRef<{ url: string; start: number; duration: number }[] | null>(null);
  const part = useRef(0);
  const switching = useRef(false);
  /** Fondu enchaîné : minuterie du fondu, fondu de sortie en cours, fondu d'entrée à faire */
  const fadeTimer = useRef<number | undefined>(undefined);
  const fadingOut = useRef(false);
  const fadeIn = useRef(false);
  /** Volume du titre en cours après normalisation (1 = inchangé) */
  const gain = useRef(1);
  /** Flux du titre suivant résolu à l'avance (enchaînement sans attente) */
  const prefetch = useRef<{ id: string; p: Promise<StreamInfo> } | null>(null);
  const ramp = (a: HTMLAudioElement, to: number, secs: number, done?: () => void) => {
    window.clearInterval(fadeTimer.current);
    if (engineRef.current === 'native') {
      nativeAudio().fade(to, secs);
      fadeTimer.current = window.setTimeout(() => done?.(), secs * 1000);
      return;
    }
    const from = a.volume;
    const t0 = performance.now();
    fadeTimer.current = window.setInterval(() => {
      const k = Math.min(1, (performance.now() - t0) / Math.max(1, secs * 1000));
      a.volume = Math.max(0, Math.min(1, from + (to - from) * k));
      if (k >= 1) {
        window.clearInterval(fadeTimer.current);
        done?.();
      }
    }, 40);
  };
  const timeOf = (a: HTMLAudioElement) => (parts.current ? parts.current[part.current].start : 0) + a.currentTime;
  const durationOf = (a: HTMLAudioElement) => {
    const ps = parts.current;
    return ps ? ps[ps.length - 1].start + ps[ps.length - 1].duration : a.duration;
  };
  const setTime = (t: number) => {
    const a = el.current;
    if (!a) return;
    const ps = parts.current;
    if (!ps) {
      a.currentTime = Math.max(0, t);
      return;
    }
    t = Math.max(0, Math.min(t, durationOf(a) - 0.5));
    let i = ps.length - 1;
    while (i > 0 && ps[i].start > t) i--;
    const off = t - ps[i].start;
    if (i === part.current) {
      a.currentTime = off;
      return;
    }
    part.current = i;
    switching.current = true;
    const wasPlaying = audioStore.get().playing;
    a.src = ps[i].url;
    a.addEventListener('loadedmetadata', () => {
      a.currentTime = off;
      switching.current = false;
      if (wasPlaying) void a.play().catch(() => {});
    }, { once: true });
  };
  const [queueOpen, setQueueOpen] = useState(false);
  const [drag, setDrag] = useState<number | null>(null);
  const [chapters, setChapters] = useState<{ start: number; title: string }[]>([]);
  const [panel, setPanel] = useState<'chapters' | 'sleep' | null>(null);
  /** Minuterie : heure d'arrêt (ms) ou fin du chapitre en cours */
  const sleepAt = useStore(sleepStore);
  const setSleepAt = sleepStore.set;
  const sleepRef = useRef(sleepAt);
  sleepRef.current = sleepAt;
  const [lyrics, setLyrics] = useState<LyricLine[]>([]);
  const [showLyrics, setShowLyrics] = useState(false);
  const [karaoke, setKaraoke] = useState(false);
  // Minuterie annulée pendant la baisse du son : volume rétabli
  useEffect(() => {
    if (sleepAt === null && el.current && !fadingOut.current && el.current.volume < gain.current) el.current.volume = gain.current;
  }, [sleepAt]);
  const posFn = useRef(() => (el.current ? timeOf(el.current) : 0));
  const [marks, setMarks] = useState<Bookmark[] | null>(null);
  const lyricsBox = useRef<HTMLDivElement>(null);
  const chaptersRef = useRef(chapters);
  chaptersRef.current = chapters;
  const cur = st.queue[st.index];
  const art = useImageSrc(cur?.poster);

  // Mini-lecteur visible → réserve de la place en bas de page
  useEffect(() => {
    document.documentElement.style.setProperty('--mini-h', cur && !hidden ? '80px' : '0px');
  }, [cur, hidden]);

  // Paroles (musique) ou signets (livre audio) de la piste en cours
  useEffect(() => {
    setLyrics([]);
    setMarks(null);
    if (!cur) return;
    let alive = true;
    if (spoken(cur)) void canBookmark(cur.id).then((ok) => ok && listBookmarks(cur.id).then((b) => alive && setMarks(b))).catch(() => alive && setMarks([]));
    else if (!spoken(cur)) void fetchLyrics(cur.id, cur).then((l) => alive && setLyrics(l.filter((x) => x.text.trim() || x.start !== undefined))).catch(() => {});
    return () => { alive = false; };
  }, [cur?.id]);

  /* ------------------------------------------------------------ Chargement */
  useEffect(() => {
    const a = el.current;
    if (!a || !cur || loadedNonce.current === st.nonce) return;
    // Titre suivant après un repli : ExoPlayer reprend la main
    if (engine === 'web' && nativeMusicAvailable() && !webOnly.current.has(cur.id)) return switchTo('native');
    loadedNonce.current = st.nonce;
    const native_ = engine === 'native';
    let alive = true;
    native.current = null;
    stopNativeRadio();
    audioStore.set((s) => ({ ...s, buffering: true, error: undefined, song: undefined }));
    const pre = prefetch.current?.id === cur.id ? prefetch.current.p : null;
    prefetch.current = null;
    // Fondu : le nouveau titre démarre en silence puis monte, sinon volume normal
    window.clearInterval(fadeTimer.current);
    fadingOut.current = false;
    gain.current = trackGain(cur);
    a.volume = fadeIn.current ? 0 : gain.current;
    (pre ?? getStream(cur.id, { native: native_ }))
      .catch(() => getStream(cur.id, { native: native_ }))
      .then(async (stream) => {
        if (!alive || !stream.url) throw new Error(tr("Aucun flux audio"));
        if (cur.extra?.radio && nativeRadioAvailable()) {
          // Android : radio confiée à ExoPlayer, l'élément audio de la page reste vide
          hls.current?.destroy();
          hls.current = null;
          a.removeAttribute('src');
          a.load();
          setChapters([]);
          parts.current = null;
          native.current = { urls: [stream.url, ...((stream.extra?.alts as string[] | undefined) ?? [])], info: { title: cur.title, subtitle: cur.artist ?? '', artwork: cur.poster } };
          recordPlayStart(cur);
          if (audioStore.get().playing) startNative();
          else audioStore.set((s) => ({ ...s, buffering: false }));
          return;
        }
        const headers = stream.extra?.headers as Record<string, string> | undefined;
        if (native_ && !nativeCanPlay(stream.url)) {
          webOnly.current.add(cur.id);
          return switchTo('web');
        }
        const isHls = stream.kind === 'hls' || /\.m3u8/i.test(stream.url);
        const lib = !native_ && isHls ? await Promise.all([import('hls.js'), import('../lib/nativeHlsLoader')]) : null;
        if (!alive) return;
        const viaMse = !!lib && lib[0].default.isSupported() && (!!headers || !a.canPlayType('application/vnd.apple.mpegurl'));
        // Égaliseur : seulement si le flux peut passer par Web Audio sans devenir muet
        const wantEq = !native_ && settingsStore.get().eqEnabled && !spoken(cur);
        const safe = viaMse || ((wantEq || isRouted(a)) && (await corsOk(stream.url)));
        if (!alive) return;
        if (isRouted(a) && !safe) {
          // Élément déjà branché et source incompatible : on repart d'un élément audio neuf
          loadedNonce.current = -1;
          setElKey((k) => k + 1);
          return;
        }
        if (wantEq && safe && !isRouted(a) && !routeThroughEq(a)) toast(tr("Égaliseur indisponible sur cet appareil"), 'err');
        if (isRouted(a) && !viaMse) a.crossOrigin = 'anonymous';
        else a.removeAttribute('crossorigin');
        hls.current?.destroy();
        hls.current = null;
        setChapters(stream.chapters ?? []);
        const resume = audioStore.get().position;
        const startAt = resume > 3 ? resume : stream.startPosition && spoken(cur) ? stream.startPosition : 0;
        const ps = stream.extra?.parts as { url: string; start: number; duration: number }[] | undefined;
        parts.current = ps && ps.length > 1 ? ps : null;
        part.current = 0;
        if (viaMse) {
          const Lib = lib[0].default;
          const h = new Lib(Capacitor.isNativePlatform()
            ? { loader: lib[1].nativeLoader(headers) as unknown as HlsConfig['loader'] }
            : headers ? { xhrSetup: (x) => Object.entries(headers).forEach(([k, v]) => x.setRequestHeader(k, v)) } : {});
          // Erreur définitive du flux : la signaler au lieu de laisser tourner le chargement
          h.on(Lib.Events.ERROR, (_e, d) => {
            if (!d.fatal || !alive) return;
            audioStore.set((s) => ({ ...s, buffering: false, playing: false, error: tr("Flux illisible ({0})", [d.details]) }));
            toast(tr("Impossible de lire ce morceau"), 'err');
          });
          h.loadSource(stream.url);
          h.attachMedia(a);
          hls.current = h;
        } else {
          if (native_) {
            nativeAudio().meta = metaOf(cur, isHls, headers);
            nativeAudio().startAt = parts.current ? 0 : startAt;
          }
          a.src = stream.url;
        }
        a.loop = !!cur.extra?.ambient;
        alts.current = viaMse ? [] : ((stream.extra?.alts as string[] | undefined) ?? []).filter((u) => u !== stream.url);
        a.playbackRate = audioStore.get().rate;
        if (startAt > 0) {
          // La position n'est prise en compte qu'une fois les métadonnées chargées
          const go = () => {
            if (timeOf(a) < startAt - 2) setTime(startAt);
          };
          if (a.readyState >= 1) go();
          else a.addEventListener('loadedmetadata', go, { once: true });
        }
        // Rien après 30 s (12 s s'il reste une adresse de secours) : adresse suivante, sinon message clair
        let t0 = 0;
        const arm = () => {
          t0 = window.setTimeout(() => {
            if (!alive || a.readyState >= 2 || !audioStore.get().playing) return;
            if (nextAlt(a)) return arm();
            stalled();
          }, alts.current.length ? 12000 : 30000);
        };
        const stalled = () => {
          audioStore.set((s) => ({ ...s, buffering: false, playing: false, error: tr("Le serveur ne répond pas") }));
          toast(tr("Le flux audio ne démarre pas"), 'err', { label: tr("Réessayer"), run: () => audioStore.set((s) => ({ ...s, playing: true, nonce: s.nonce + 1 })) });
        };
        arm();
        a.addEventListener('canplay', () => clearTimeout(t0), { once: true });
        recordPlayStart(cur);
        void reportPlayback(cur.id, 'start', 0, stream.duration ?? cur.duration ?? 0);
        if (audioStore.get().playing) {
          resumeEq();
          void a.play().catch(() => audioStore.set((s) => ({ ...s, playing: false })));
        }
      })
      .catch((e: Error) => {
        if (!alive) return;
        audioStore.set((s) => ({ ...s, buffering: false, error: e.message, playing: false }));
        toast(e.message, 'err');
      });
    return () => {
      alive = false;
    };
  }, [cur, st.nonce, elKey, engine]); // eslint-disable-line react-hooks/exhaustive-deps

  /* --------------------------------------------- ExoPlayer : titres suivants */
  // Donnés à l'avance : l'enchaînement est sans blanc, et continue même si Android endort la page
  useEffect(() => {
    if (engine !== 'native' || !cur || native.current || nativeAudio().car) return;
    let alive = true;
    const t = window.setTimeout(async () => {
      const list: Upcoming[] = [];
      for (const i of nextIndexes(3)) {
        const it = audioStore.get().queue[i];
        if (!it || spoken(it) || it.extra?.radio) break;
        const s = await getStream(it.id, { native: true }).catch(() => null);
        if (!alive) return;
        if (!s?.url || !nativeCanPlay(s.url) || s.extra?.parts) break;
        if (!list.length) prefetch.current = { id: it.id, p: Promise.resolve(s) };
        const isHls = s.kind === 'hls' || /\.m3u8/i.test(s.url);
        list.push({ id: it.id, index: i, url: s.url, duration: s.duration ?? it.duration, meta: metaOf(it, isHls, s.extra?.headers as Record<string, string> | undefined) });
      }
      if (alive && !parts.current) nativeAudio().setUpcoming(list);
    }, 1200);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [engine, cur, st.nonce, st.queue, st.shuffle, st.repeat]);

  // Commandes de la notification, de la montre et de la voiture
  useEffect(() => {
    if (!nativeMusicAvailable()) return;
    const n = nativeAudio();
    const next = () => skip(1);
    const prev = () => skip(-1);
    const advanced = (e: Event) => {
      const { next: u, auto, leftAt, leftDuration } = e as AdvancedEvent;
      const s = audioStore.get();
      const old = s.queue[s.index];
      const dur = leftDuration > 0 ? leftDuration : s.duration;
      if (old && dur > 0) {
        const p = auto ? dur : leftAt;
        recordProgress(old, p, dur, Math.max(0, Math.min(15, p - lastTick.current)));
        void reportPlayback(old.id, 'stop', p, dur);
      }
      lastTick.current = 0;
      fadingOut.current = false;
      window.clearInterval(fadeTimer.current);
      const i = s.queue[u.index]?.id === u.id ? u.index : s.queue.findIndex((q) => q.id === u.id);
      if (i < 0) return skip(1); // retiré de la file entre-temps
      const it = s.queue[i];
      gain.current = trackGain(it);
      fadeIn.current = false;
      alts.current = [];
      setChapters([]);
      audioStore.set((x) => ({ ...x, index: i, position: 0, duration: u.duration ?? 0, buffering: false, error: undefined, shuffleNext: undefined }));
      recordPlayStart(it);
      void reportPlayback(it.id, 'start', 0, u.duration ?? 0);
    };
    const adopt = async () => {
      const r = await Music.state().catch(() => null);
      if (r?.mode !== 'car' || !r.items?.length) return;
      stopNativeRadio();
      native.current = null;
      parts.current = null;
      n.adopt(r.playing, r.position);
      const queue = r.items.map((x) => ({ id: x.ref ?? x.token, provider: (x.ref ?? '').split(':')[0], type: (x.kind ?? 'track') as MediaItem['type'], title: x.title ?? '', artist: x.artist, album: x.album, poster: x.art }) as MediaItem);
      loadedNonce.current = audioStore.get().nonce;
      setEngine('native');
      audioStore.set((x) => ({ ...x, queue, index: r.index, playing: r.playing, position: r.position, duration: 0, buffering: false, error: undefined, shuffle: false, repeat: 'off' }));
    };
    const carItem = (e: Event) => audioStore.set((x) => ({ ...x, index: Math.min((e as CustomEvent<number>).detail, x.queue.length - 1), position: 0, duration: 0 }));
    const onCar = () => void adopt();
    n.addEventListener('next', next);
    n.addEventListener('prev', prev);
    n.addEventListener('advanced', advanced);
    n.addEventListener('car', onCar);
    n.addEventListener('carItem', carItem);
    void adopt(); // la voiture jouait déjà quand l'app s'est ouverte
    return () => {
      n.removeEventListener('next', next);
      n.removeEventListener('prev', prev);
      n.removeEventListener('advanced', advanced);
      n.removeEventListener('car', onCar);
      n.removeEventListener('carItem', carItem);
    };
  }, []);

  // Égaliseur activé en cours de morceau : rechargement à la même position pour le brancher
  useEffect(() => {
    const a = el.current;
    if (engine === 'web' && eqOn && a && cur && !spoken(cur) && !isRouted(a) && a.getAttribute('src')) audioStore.set((s) => ({ ...s, nonce: s.nonce + 1 }));
  }, [eqOn]); // eslint-disable-line react-hooks/exhaustive-deps

  // Minuterie de sommeil pour une radio lue par ExoPlayer (pas d'événements de l'élément audio)
  useEffect(() => {
    if (typeof sleepAt !== 'number' || !native.current) return;
    const t = window.setTimeout(() => {
      if (!native.current) return;
      setSleepAt(null);
      audioStore.set((x) => ({ ...x, playing: false }));
      toast(tr("Minuterie : lecture en pause"), 'info');
    }, Math.max(0, sleepAt - Date.now()));
    return () => window.clearTimeout(t);
  }, [sleepAt, st.index]);

  // Play/pause piloté par le store
  useEffect(() => {
    if (native.current) {
      if (!st.playing) pauseNativeRadio();
      else if (radioOwnsNative()) resumeNativeRadio();
      else startNative(); // pas encore lancée, ou la vidéo a pris le lecteur natif entre-temps
      return;
    }
    const a = el.current;
    if (!a || (!a.src && !(engine === 'native' && nativeAudio().car))) return;
    if (st.playing && a.paused) {
      resumeEq();
      void a.play().catch(() => {});
    }
    if (!st.playing && !a.paused) a.pause();
  }, [st.playing]);

  useEffect(() => {
    if (el.current) el.current.playbackRate = st.rate;
  }, [st.rate]);

  // Podcasts et livres audio : blancs entre les phrases raccourcis par ExoPlayer
  useEffect(() => {
    if (engine === 'native' && cur) void Music.setSkipSilence({ on: skipSilence && spoken(cur) }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, cur?.id, skipSilence]);

  // Commandes externes
  useEffect(
    () =>
      onAudioCmd((c) => {
        const a = el.current;
        if (!a) return;
        if (c.type === 'toggle') audioStore.set((s) => ({ ...s, playing: !s.playing }));
        else if (c.type === 'seek') setTime(c.to);
        else if (c.type === 'seekBy') setTime(Math.max(0, timeOf(a) + c.by));
        else if (c.type === 'stop') {
          native.current = null;
          stopNativeRadio();
          a.pause();
          a.removeAttribute('src');
          a.load();
          hls.current?.destroy();
          hls.current = null;
          loadedNonce.current = -1;
        }
      }),
    [],
  );

  /* ------------------------------------------------------------ Événements */
  useEffect(() => {
    const a = el.current;
    if (!a) return;
    let lastSave = 0;
    const onTime = () => {
      const s = audioStore.get();
      const item = s.queue[s.index];
      const now = timeOf(a);
      const dur = durationOf(a);
      audioStore.set((x) => ({ ...x, position: now, duration: isFinite(dur) ? dur : x.duration }));
      // Musique : titre suivant préparé 30 s avant la fin, puis fondu enchaîné si activé
      if (item && !spoken(item) && !parts.current && isFinite(dur) && dur > 20 && !a.paused) {
        const left = dur - now;
        const ni = left < 30 && s.repeat !== 'one' ? peekNext() : null;
        const next = ni !== null ? s.queue[ni] : undefined;
        if (next && prefetch.current?.id !== next.id) {
          const p = getStream(next.id, { native: engine === 'native' });
          p.catch(() => {});
          prefetch.current = { id: next.id, p };
        }
        const cf = settingsStore.get().crossfade;
        if (cf > 0 && next && left <= cf && !fadingOut.current) {
          fadingOut.current = true;
          ramp(a, 0, Math.max(0.3, left - 0.1), () => {
            if (!fadingOut.current) return;
            fadeIn.current = true;
            finish();
          });
        } else if (fadingOut.current && left > cf + 1) {
          // Retour en arrière pendant le fondu : on l'annule
          fadingOut.current = false;
          window.clearInterval(fadeTimer.current);
          a.volume = gain.current;
        }
      }
      const sl = sleepRef.current;
      if (sl !== null && !a.paused) {
        const chs = chaptersRef.current;
        const nextCh = chs.find((c) => c.start > now + 0.5);
        const due = sl === 'chapter' ? !!nextCh && now >= nextCh.start - 0.4 : Date.now() >= sl;
        // Les 15 dernières secondes : le son baisse doucement au lieu de couper d'un coup
        const left = sl === 'chapter' ? (nextCh ? nextCh.start - 0.4 - now : Infinity) : (sl - Date.now()) / 1000;
        if (!fadingOut.current && left < 15 && left > 0) a.volume = Math.max(0.05, left / 15) * gain.current;
        if (due) {
          setSleepAt(null);
          audioStore.set((x) => ({ ...x, playing: false }));
          window.setTimeout(() => { if (!fadingOut.current) a.volume = gain.current; }, 400);
          if (!(item && endStory(item.id)) && !item?.extra?.ambient) toast(tr("Minuterie : lecture en pause"), 'info');
        }
      }
      if (item && Date.now() - lastSave > 10000 && dur && isFinite(dur)) {
        lastSave = Date.now();
        const delta = Math.max(0, Math.min(15, now - lastTick.current));
        lastTick.current = now;
        recordProgress(item, now, dur, delta);
        void reportPlayback(item.id, 'progress', now, dur, { paused: a.paused });
      }
    };
    const onEnded = () => {
      const ps = parts.current;
      if (ps && part.current < ps.length - 1) {
        setTime(ps[part.current + 1].start);
        return;
      }
      if (fadingOut.current) return;
      finish();
    };
    /** Titre terminé (ou fondu de sortie fini) : progression enregistrée, titre suivant */
    const finish = () => {
      const s = audioStore.get();
      const item = s.queue[s.index];
      const dur = durationOf(a);
      if (item) {
        recordProgress(item, dur, dur, 0);
        void reportPlayback(item.id, 'stop', dur, dur);
      }
      if (item && endStory(item.id)) {
        if (audioStore.get().index === s.index && audioStore.get().nonce === s.nonce) audioStore.set((x) => ({ ...x, playing: false }));
      } else if (s.repeat === 'one') {
        setTime(0);
        void a.play();
      } else skip(1);
    };
    const onPlaying = () => {
      audioStore.set((s) => ({ ...s, buffering: false, playing: true }));
      if (fadeIn.current) {
        fadeIn.current = false;
        ramp(a, gain.current, Math.min(3, Math.max(1, settingsStore.get().crossfade)));
      }
    };
    const onWaiting = () => audioStore.set((s) => ({ ...s, buffering: true }));
    const onPause = () => {
      if (!a.ended && !switching.current) audioStore.set((s) => ({ ...s, playing: false }));
      // Pause pendant un fondu : volume rétabli, pas de passage au titre suivant
      if (fadingOut.current && !a.ended) {
        fadingOut.current = false;
        window.clearInterval(fadeTimer.current);
        a.volume = gain.current;
      }
    };
    const onError = () => {
      if (!a.getAttribute('src') && !hls.current) return;
      if (nextAlt(a)) return;
      const bad = audioStore.get().queue[audioStore.get().index];
      if (engine === 'native' && bad && !nativeAudio().car && !webOnly.current.has(bad.id)) {
        // ExoPlayer n'y arrive pas : on essaie avec le navigateur avant de baisser les bras
        webOnly.current.add(bad.id);
        return switchTo('web');
      }
      audioStore.set((s) => ({ ...s, buffering: false, playing: false, error: tr("Format audio non pris en charge") }));
      toast(tr("Impossible de lire ce morceau"), 'err', { label: tr("Suivant"), run: () => skip(1) });
    };
    a.addEventListener('timeupdate', onTime);
    a.addEventListener('ended', onEnded);
    a.addEventListener('playing', onPlaying);
    a.addEventListener('waiting', onWaiting);
    a.addEventListener('pause', onPause);
    a.addEventListener('error', onError);
    a.addEventListener('play', resumeEq);
    return () => {
      a.removeEventListener('play', resumeEq);
      a.removeEventListener('timeupdate', onTime);
      a.removeEventListener('ended', onEnded);
      a.removeEventListener('playing', onPlaying);
      a.removeEventListener('waiting', onWaiting);
      a.removeEventListener('pause', onPause);
      a.removeEventListener('error', onError);
    };
  }, [elKey, engine]);

  /* --------------------------------------------------------- Media Session */
  useEffect(() => {
    const ms = navigator.mediaSession;
    if (!ms || !cur) return;
    const art = cur.poster ?? cur.thumb;
    ms.metadata = new MediaMetadata({ title: cur.title, artist: cur.artist ?? cur.seriesTitle ?? '', album: cur.album ?? '', artwork: art ? [{ src: art, sizes: '512x512' }] : [] });
    ms.setActionHandler('play', () => audioStore.set((s) => ({ ...s, playing: true })));
    ms.setActionHandler('pause', () => audioStore.set((s) => ({ ...s, playing: false })));
    ms.setActionHandler('nexttrack', () => skip(1));
    ms.setActionHandler('previoustrack', () => skip(-1));
    ms.setActionHandler('seekto', (d) => {
      if (d.seekTime !== undefined) setTime(d.seekTime);
    });
    ms.setActionHandler('seekbackward', () => el.current && setTime(timeOf(el.current) - 15));
    ms.setActionHandler('seekforward', () => el.current && setTime(timeOf(el.current) + 30));
  }, [cur]);

  useEffect(() => {
    if (navigator.mediaSession) navigator.mediaSession.playbackState = st.playing ? 'playing' : 'paused';
  }, [st.playing]);

  /** Envoie la file (à partir du titre en cours) au Chromecast, qui enchaîne les titres seul */
  const castQueue = async () => {
    await Cast.pick();
    endCurrentCast();
    const s = audioStore.get();
    const list = s.queue.slice(s.index, s.index + 40);
    toast(tr("Préparation de la file pour le Chromecast…"), 'info');
    const out: Parameters<typeof Cast.castQueue>[0]['items'] = [];
    for (let i = 0; i < list.length; i += 4) {
      const got = await Promise.all(list.slice(i, i + 4).map((it) => getStream(it.id).then((st) => ({ it, st })).catch(() => null)));
      for (const g of got) {
        const url = g?.st.url;
        if (!g || !url || url.startsWith('blob:') || /127\.0\.0\.1|localhost|^capacitor|^file:/.test(url)) continue;
        const hlsS = g.st.kind === 'hls' || /\.m3u8/i.test(url);
        out.push({ url, contentType: hlsS ? 'application/x-mpegURL' : g.st.mimeType ?? 'audio/mpeg', title: g.it.title, artist: g.it.artist, album: g.it.album, image: g.it.poster ?? g.it.thumb });
      }
    }
    try {
      if (!out.length) throw new Error(tr("Ces titres ne sont pas accessibles depuis un autre appareil"));
      await Cast.castQueue({ items: out, start: 0 });
      audioStore.set((x) => ({ ...x, playing: false }));
      toast(tr("{0} titre(s) envoyé(s) au Chromecast", [out.length]), 'ok');
    } catch (e) {
      if (!castCancelled(e)) toast((e as Error).message, 'err');
    }
  };
  const openCast = () => {
    if (!cur) return;
    showCastPicker({
      item: cur,
      position: st.position,
      pick: (d) => (d.kind === 'chromecast' && !spoken(cur) ? castQueue() : castItem(cur, d, { start: audioStore.get().position })),
    });
  };
  const toggle = () => {
    haptic(10);
    audioStore.set((s) => ({ ...s, playing: !s.playing }));
  };
  const setExpanded = (v: boolean) => audioStore.set((s) => ({ ...s, expanded: v }));
  // Retour ferme le lecteur plein écran ; ouvrir une autre page (raccourci, widget, lien) le réduit
  useBackClose(!!cur && st.expanded, () => setExpanded(false));
  // Télécommande : à l'ouverture du plein écran, le focus va sur Lecture / Pause (sinon il reste sur la page derrière)
  useEffect(() => {
    if (!st.expanded || !document.body.classList.contains('tv-nav')) return;
    const t = window.setTimeout(() => document.querySelector<HTMLElement>('.np .play')?.focus({ preventScroll: true }), 80);
    return () => window.clearTimeout(t);
  }, [st.expanded]);
  useEffect(() => {
    const collapse = () => audioStore.set((s) => (s.expanded ? { ...s, expanded: false } : s));
    window.addEventListener('hashchange', collapse);
    return () => window.removeEventListener('hashchange', collapse);
  }, []);
  const isPodcast = spoken(cur);
  const chIndex = chapters.reduce((acc, c, i) => (c.start <= (drag ?? st.position) + 0.5 ? i : acc), -1);
  const seek = (t: number) => setTime(t);
  const synced = lyrics.some((l) => l.start !== undefined);
  const lyIndex = synced ? lyrics.reduce((acc, l, i) => (l.start !== undefined && l.start <= st.position + 0.3 ? i : acc), -1) : -1;
  useEffect(() => {
    const box = lyricsBox.current;
    const line = box?.children[lyIndex] as HTMLElement | undefined;
    if (box && line) box.scrollTo({ top: line.offsetTop - box.clientHeight / 2 + line.clientHeight / 2, behavior: 'smooth' });
  }, [lyIndex, showLyrics]);
  const addMark = async () => {
    if (!cur) return;
    const time = Math.round(st.position);
    const title = chIndex >= 0 ? `${chapters[chIndex].title} · ${fmtClock(time)}` : tr("Signet {0}", [fmtClock(time)]);
    try { await saveBookmark(cur.id, { time, title }, true); setMarks(await listBookmarks(cur.id)); toast(tr("Signet ajouté"), 'ok'); } catch { toast(tr("Impossible d'ajouter le signet"), 'err'); }
  };
  const renameMark = async (b: Bookmark) => {
    if (!cur) return;
    const title = window.prompt(tr("Nom du signet"), b.title)?.trim();
    if (!title || title === b.title) return;
    try { await saveBookmark(cur.id, { ...b, title }, false); setMarks(await listBookmarks(cur.id)); } catch { toast(tr("Impossible de renommer le signet"), 'err'); }
  };
  const removeMark = async (b: Bookmark) => {
    if (!cur) return;
    try { await deleteBookmark(cur.id, b.time); setMarks((m) => m?.filter((x) => x.time !== b.time) ?? null); } catch { toast(tr("Impossible de supprimer le signet"), 'err'); }
  };
  const pos = drag ?? st.position;
  const pct = st.duration ? (pos / st.duration) * 100 : 0;
  const sub = cur ? st.song ?? cur.artist ?? cur.seriesTitle ?? cur.album ?? '' : '';

  return (
    <>
      <audio key={elKey} ref={web} preload="auto" />
      {cur && !hidden && !st.expanded && (
        <div className="mini" role="region" aria-label={tr("Lecteur audio")}>
          <button style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1, minWidth: 0 }} onClick={() => setExpanded(true)}>
            {cur.poster && noArt !== art ? <img src={art} alt="" onError={() => setNoArt(art)} /> : <div className="ph"><Icon name="music" size={20} /></div>}
            <div className="b">
              <div className="t">{cur.title}</div>
              <div className="s">{st.error ?? sub}</div>
            </div>
          </button>
          <button className="icon-btn" onClick={toggle} aria-label={st.playing ? tr("Pause") : tr("Lecture")}>
            {st.buffering && st.playing ? <div className="spinner sm" /> : <Icon name={st.playing ? 'pause' : 'play'} size={24} />}
          </button>
          <button className="icon-btn" onClick={() => skip(1)} aria-label={tr("Suivant")}><Icon name="skip-fwd" size={22} /></button>
          <div className="prog"><div style={{ width: `${pct}%` }} /></div>
        </div>
      )}

      {cur && !hidden && st.expanded && (
        <div className="np" role="dialog" aria-label={tr("En cours de lecture")}>
          <div className="np-bg" style={{ backgroundImage: art ? `url("${art}")` : undefined }} />
          <div className="np-top">
            <button className="pbtn" onClick={() => setExpanded(false)} aria-label={tr("Réduire")}><Icon name="chevron-down" size={28} /></button>
            <div className="k">{cur.type === 'book' ? tr("Livre audio") : isPodcast ? tr("Podcast") : tr("En cours de lecture")}<div style={{ textTransform: 'none', letterSpacing: 0, fontWeight: 650, opacity: 0.85, marginTop: 2 }}>{st.index + 1} / {st.queue.length}</div></div>
            <button className="pbtn" onClick={closeAudio} aria-label={tr("Fermer")}><Icon name="x" size={24} /></button>
          </div>
          <div className="np-body">
            {showLyrics && lyrics.length ? (
              <div className={`np-lyrics ${synced ? 'synced' : ''}`} ref={lyricsBox}>
                {lyrics.map((l, i) => (
                  <p key={i} className={i === lyIndex ? 'on' : i < lyIndex ? 'past' : ''} onClick={() => l.start !== undefined && seek(l.start)}>{l.text || '♪'}</p>
                ))}
              </div>
            ) : (
              <div className={`np-art ${st.playing ? '' : 'paused'}`}>
                <Img src={cur.poster ?? cur.thumb} fallback={<Icon name={isPodcast ? 'podcast' : 'music'} size={80} />} />
              </div>
            )}
            <div className="np-info">
              <div className="t">{cur.title}</div>
              <div className="a">{chIndex >= 0 ? `${chapters[chIndex].title} · ${sub}` : sub}</div>
            </div>
            {!isFinite(st.duration) || (!st.duration && !!cur?.extra?.radio) ? (
              <div className="np-time" style={{ justifyContent: 'center' }}><span className="badge">{tr("● En direct")}</span></div>
            ) : cur.extra?.ambient ? null : <div>
              <input
                type="range"
                className="np-range"
                min={0}
                max={st.duration || 1}
                step={0.5}
                value={pos}
                onChange={(e) => setDrag(+e.target.value)}
                onPointerUp={() => {
                  if (drag !== null) setTime(drag);
                  setDrag(null);
                }}
                onKeyUp={() => {
                  if (drag !== null) setTime(drag);
                  setDrag(null);
                }}
                style={{ width: '100%', ['--pct' as string]: `${pct}%` }}
                aria-label={tr("Position")}
              />
              <div className="np-time">
                <span>{fmtClock(pos)}</span>
                <span>-{fmtClock(Math.max(0, st.duration - pos))}</span>
              </div>
            </div>}
            <div className="np-ctrl">
              {isPodcast ? (
                <button className="pbtn" onClick={() => el.current && setTime(timeOf(el.current) - 15)} aria-label={tr("-15 s")}><Icon name="rotate-ccw" size={26} /></button>
              ) : (
                <button className={`pbtn ${st.shuffle ? 'on' : ''}`} onClick={() => audioStore.set((s) => ({ ...s, shuffle: !s.shuffle }))} aria-label={tr("Aléatoire")}><Icon name="shuffle" size={22} /></button>
              )}
              <button className="pbtn" onClick={() => skip(-1)} aria-label={tr("Précédent")}><Icon name="skip-back" size={30} /></button>
              <button className="play" onClick={toggle} aria-label={st.playing ? tr("Pause") : tr("Lecture")}>
                {st.buffering && st.playing ? <div className="spinner" style={{ borderTopColor: '#000' }} /> : <Icon name={st.playing ? 'pause' : 'play'} size={34} />}
              </button>
              <button className="pbtn" onClick={() => skip(1)} aria-label={tr("Suivant")}><Icon name="skip-fwd" size={30} /></button>
              {isPodcast ? (
                <button className="pbtn" onClick={() => el.current && setTime(timeOf(el.current) + 30)} aria-label={tr("+30 s")}><Icon name="rotate-cw" size={26} /></button>
              ) : (
                <button className={`pbtn ${st.repeat !== 'off' ? 'on' : ''}`} onClick={() => audioStore.set((s) => ({ ...s, repeat: s.repeat === 'off' ? 'all' : s.repeat === 'all' ? 'one' : 'off' }))} aria-label={tr("Répéter")}>
                  <Icon name={st.repeat === 'one' ? 'repeat-one' : 'repeat'} size={22} />
                </button>
              )}
            </div>
          </div>
          <div className="np-extra">
            <button className="pbtn" onClick={() => { const i = RATES.indexOf(st.rate); audioStore.set((s) => ({ ...s, rate: RATES[(i + 1) % RATES.length] })); }} aria-label={tr("Vitesse")} style={{ fontWeight: 800, fontSize: '.9rem', width: 'auto', padding: '0 12px' }}>
              {st.rate}×
            </button>
            {lyrics.length > 0 && <button className={`pbtn ${showLyrics ? 'on' : ''}`} onClick={() => setShowLyrics((v) => !v)} aria-label={tr("Paroles")}><Icon name="mic" size={22} /></button>}
            {showLyrics && synced && <button className="pbtn" onClick={() => setKaraoke(true)} aria-label={tr("Paroles en plein écran")}><Icon name="maximize" size={22} /></button>}
            {(chapters.length > 1 || marks) && <button className="pbtn" onClick={() => setPanel('chapters')} aria-label={tr("Chapitres et signets")}><Icon name={chapters.length > 1 ? 'list' : 'bookmark'} size={24} /></button>}
            {spoken(cur) && engine === 'native' && <button className={`pbtn ${skipSilence ? 'on' : ''}`} onClick={() => { setSetting('skipSilence', !skipSilence); toast(skipSilence ? tr("Silences gardés") : tr("Silences raccourcis"), 'ok'); }} aria-pressed={skipSilence} aria-label={tr("Raccourcir les silences")}><Icon name="zap" size={22} /></button>}
            {!spoken(cur) && <button className={`pbtn ${eqOn ? 'on' : ''}`} onClick={() => setEqOpen(true)} aria-label={tr("Égaliseur")}><Icon name="sliders" size={22} /></button>}
            {(cur.extra?.podcast || (cur.type === 'episode' && spoken(cur))) && <button className="pbtn" onClick={() => setTextOpen(true)} aria-label={tr("Texte de l'épisode")}><Icon name="cc" size={22} /></button>}
            <button className={`pbtn ${sleepAt !== null ? 'on' : ''}`} onClick={() => setPanel('sleep')} aria-label={tr("Minuterie de sommeil")}><Icon name="moon" size={22} /></button>
            {!!cur.extra?.radio && <button className="pbtn" onClick={() => navigate('/heard')} aria-label={tr("Entendu à la radio")}><Icon name="history" size={22} /></button>}
            {castAvailable() && <button className="pbtn" onClick={openCast} aria-label={tr("Lire sur un autre appareil")}><Icon name="cast" size={22} /></button>}
            <button className="pbtn" onClick={() => setQueueOpen(true)} aria-label={tr("File d'attente")}><Icon name="queue" size={24} /></button>
          </div>
        </div>
      )}

      {cur && !hidden && karaoke && synced && (
        <Suspense fallback={null}><Karaoke trackId={cur.id} lines={lyrics} time={posFn.current} title={cur.title} sub={sub} art={art} playing={st.playing} onSeek={seek} onToggle={toggle} onClose={() => setKaraoke(false)} /></Suspense>
      )}

      {panel === 'chapters' && (
        <Sheet onClose={() => setPanel(null)} label={tr("Chapitres et signets")} wide>
          {marks && <>
            <div className="sheet-title">{tr("Signets ·")} {marks.length}</div>
            <SheetItem icon={<Icon name="plus" />} label={tr("Ajouter un signet à {0}", [fmtClock(st.position)])} onClick={() => void addMark()} />
            {marks.map((b) => (
              <div key={b.time} style={{ display: 'flex', alignItems: 'center' }}>
                <div style={{ flex: 1, minWidth: 0 }}><SheetItem icon={<Icon name="bookmark-fill" />} label={b.title} right={fmtClock(b.time)} onClick={() => { seek(b.time); setPanel(null); }} /></div>
                <button className="icon-btn" onClick={() => void renameMark(b)} aria-label={tr("Renommer")}><Icon name="sliders" size={18} /></button>
                <button className="icon-btn" onClick={() => void removeMark(b)} aria-label={tr("Supprimer")} style={{ marginRight: 10 }}><Icon name="trash" size={18} /></button>
              </div>
            ))}
          </>}
          {chapters.length > 1 && <>
            <div className="sheet-title">{tr("Chapitres ·")} {chapters.length}</div>
            {chapters.map((c, i) => (
              <SheetItem key={`${c.start}-${i}`} icon={<Icon name="bookmark" />} active={i === chIndex} label={c.title || tr("Chapitre {0}", [i + 1])} right={fmtClock(c.start)} onClick={() => { seek(c.start); setPanel(null); }} />
            ))}
          </>}
        </Sheet>
      )}

      {panel === 'sleep' && (
        <Sheet onClose={() => setPanel(null)} label={tr("Minuterie de sommeil")}>
          <div className="sheet-title">{tr("Minuterie de sommeil")}</div>
          <SheetItem icon={<Icon name={sleepAt === null ? 'check' : 'x'} />} active={sleepAt === null} label={tr("Désactivée")} onClick={() => { setSleepAt(null); setPanel(null); }} />
          {SLEEP.map((m) => (
            <SheetItem key={m} icon={<Icon name="timer" />} label={`${m} minutes`} onClick={() => { setSleepAt(Date.now() + m * 60000); setPanel(null); toast(tr("Pause dans {0} min", [m]), 'ok'); }} />
          ))}
          {chapters.length > 1 && <SheetItem icon={<Icon name={sleepAt === 'chapter' ? 'check' : 'moon'} />} active={sleepAt === 'chapter'} label={tr("À la fin du chapitre")} onClick={() => { setSleepAt('chapter'); setPanel(null); toast(tr("Pause à la fin du chapitre"), 'ok'); }} />}
          {typeof sleepAt === 'number' && <div className="section-sub" style={{ padding: '10px 18px' }}>{tr("Pause dans")} {Math.max(1, Math.round((sleepAt - Date.now()) / 60000))} min</div>}
        </Sheet>
      )}

      {textOpen && cur && <Suspense fallback={null}><TranscriptSheet item={cur} time={st.position} onSeek={seek} onClose={() => setTextOpen(false)} /></Suspense>}
      {eqOpen && <Suspense fallback={null}><EqualizerSheet onClose={() => setEqOpen(false)} /></Suspense>}

      {queueOpen && (
        <Sheet onClose={() => setQueueOpen(false)} label={tr("File d'attente")} wide>
          <div className="sheet-title">{tr("File d'attente ·")} {st.queue.length}</div>
          {jukeAvailable() && !spoken(cur) && <SheetItem icon={<Icon name="users" />} label={tr("File de soirée")} right={tr("Les invités votent")} onClick={() => { setQueueOpen(false); setExpanded(false); navigate('/jukebox'); }} />}
          {st.queue.map((q, i) => (
            <div key={`${q.id}-${i}`} className={`list-item ${i === st.index ? 'playing' : ''}`} style={{ margin: 0, borderRadius: 0, padding: '8px 18px' }}>
              <button style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1, minWidth: 0, textAlign: 'left' }} onClick={() => jumpTo(i)}>
                <div className="list-thumb sq"><Img src={q.poster} fallback={<Icon name="music" size={18} />} /></div>
                <div className="list-body">
                  <div className="list-title" style={{ color: i === st.index ? 'var(--accent-2)' : undefined }}>{q.title}</div>
                  <div className="list-sub">{q.artist ?? q.seriesTitle ?? ''}{q.duration ? ` · ${fmtClock(q.duration)}` : ''}</div>
                </div>
              </button>
              {i !== st.index && <button className="icon-btn" onClick={() => removeFromQueue(i)} aria-label={tr("Retirer")}><Icon name="x" size={18} /></button>}
            </div>
          ))}
        </Sheet>
      )}
    </>
  );
}
