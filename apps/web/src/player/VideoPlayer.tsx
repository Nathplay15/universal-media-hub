import { sendToTv } from '../lib/tvRemote';
import { moveFocus } from '../lib/spatial';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type Hls from 'hls.js';
import { Capacitor } from '@capacitor/core';
import type { MediaItem, StreamInfo } from '@umh/types';
import { cachedItem, channelList, getChildren, getStream, nextUp, reportPlayback, tvGuide, type StreamOpts } from '../direct/engine';
import { recordPlayStart, recordProgress, setSetting, settingsStore, useSettings } from '../lib/store';
import { endsAt, epCode, fmtClock } from '../lib/format';
import { navigate, routes } from '../lib/router';
import { showTogether, useCanTogether } from '../ui/Together';
import { attachSync, syncStore } from '../lib/syncplay';
import { isKids } from '../lib/profiles';
import { Icon } from '../ui/icons';
import { Img } from '../ui/Img';
import { afterSlot } from '../lib/homeTv';
import { RecordSheet, useRecordsHere } from '../ui/Recordings';
import { Extra } from '../ui/Extra';
import { addSkip, removeSkip, skipsStore } from '../lib/skips';
import { LearnSheet } from './LearnSheet';
import { marathonAfter, marathonStore } from '../lib/marathon';
import { randomEpisode, shufflePath } from '../lib/randomEpisode';
import { listenAndRun, voiceReady } from '../lib/voice';
import type { VoiceCmd } from '../lib/voiceCmd';
import { Sheet, SheetItem } from '../ui/Sheet';
import { toast, Toasts } from '../ui/toast';
import { showCastPicker } from '../ui/CastUi';
import { readableError } from '../direct/http';
import { castAvailable, castItem } from '../lib/cast';
import { Cast, Renderer } from '../plugins';
import { canRescue, elsewhere, markFailed, RETRY_MS } from '../lib/rescue';
import { channelByNumber, channelOpened, channelQuality, nextVersion, pickVersion, previousChannel, qualityName, versionsOf, versionWorks, visibleChannels } from '../lib/liveTv';
import { cropZoom } from './zoom';
import { translateWhilePlaying } from './subTranslate';
import { IntroEar } from '../lib/intro';
import { earReady, listenWhilePlaying, type Voice } from './listen';
import { langName, ListenSheet } from './ListenSheet';
import { Downloads } from '../plugins';
import { applyCues, loadCues, parseSubtitles, type Cue } from './subs';
import { NativePlayer, type NativeTrack, type Picture } from '../plugins';
import { NativeVideo, disableNativeFor, nativeCanPlay, nativePlayerEnabled } from './nativeVideo';
import { noteHlsHost } from '../direct/util';
import { bedtimeStore, endStory } from '../lib/bedtime';
import { CastSheet, DialogueSheet } from './InfoSheets';
import { TrickThumb } from './TrickThumb';
import { osDownload, osSearch, type OsResult } from '../lib/opensubtitles';
import { setVideoPlaying } from '../lib/screenTime';
import { haMoment, haWants } from '../lib/homeAssistant';
import { videoNow } from '../lib/nowPlaying';
import { useStore } from '../lib/store';
import { isPlain, langCode, pickAudio, pickSub as prefSub, pictureKey, pictureStore, setPicture, setShowPrefs, showKey, showPrefsFor, showPrefsStore } from './showPrefs';
import { historyStore } from '../lib/store';
import { lastEpisode, previousInSeason, shouldRecap } from '../lib/recap';
import { addMoment, momentsOf, momentsStore, removeMoment, shareMoment } from '../lib/moments';
import { langCode as appLang, locale, tr } from '../i18n';

type Stream = StreamInfo & { ref: string };
type SheetKind = 'settings' | 'subs' | 'subStyle' | 'audio' | 'quality' | 'speed' | 'sleep' | 'chapters' | 'episodes' | 'aspect' | 'os' | 'show' | 'moments' | 'audioDelay' | 'versions' | 'sync' | 'clip' | 'dialogue' | 'cast' | 'record' | 'picture' | 'listen' | 'learn' | 'skips' | null;

interface SubOption {
  id: string;
  label: string;
  url?: string;
  format?: string;
  cues?: Cue[];
  burn?: number;
  language?: string;
  default?: boolean;
  ordinal?: number;
  /** Créés à l'écoute, dans cette langue : `cues` se remplit pendant la lecture */
  voice?: Voice;
  /** Traduction automatique de la piste portant cet identifiant */
  from?: string;
}

const PLAIN: Picture = {};
const SPEEDS = [0.5, 0.75, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];

interface Props {
  item: MediaItem;
  initial: Stream;
  /** Options du flux déjà demandées (piste audio choisie côté serveur…) */
  initialOpts?: StreamOpts;
  startAt?: number;
  onExit: () => void;
  /** Mode cinéma : bande-annonce avant le film ; `skip` = la suite, `movie` = directement le film */
  before?: { label: string; skip: () => void; movie?: () => void };
}

/** Épisodes enchaînés automatiquement sans aucune action (remis à zéro au moindre geste) */
let autoChain = 0;
if (typeof window !== 'undefined') {
  const reset = () => { autoChain = 0; };
  window.addEventListener('pointerdown', reset, true);
  window.addEventListener('keydown', reset, true);
}

export default function VideoPlayer({ item, initial, initialOpts, startAt, onExit, before }: Props) {
  const s = useSettings();
  const onTv = document.documentElement.classList.contains('tv');
  const wrap = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const hls = useRef<Hls | null>(null);
  /** Numéro du dernier chargement : un plus ancien, encore en attente, ne doit pas prendre sa place */
  const attachNo = useRef(0);
  const mpeg = useRef<{ destroy(): void; unload(): void; detachMediaElement(): void } | null>(null);
  const hideTimer = useRef<number | undefined>(undefined);
  const usedFallback = useRef(false);
  const started = useRef(false);
  const lastTick = useRef<number>(0);
  const wakeLock = useRef<{ release(): Promise<void> } | null>(null);
  /** Délai de garde : si rien ne démarre, on bascule sur le transcodage au lieu de tourner à l'infini */
  const watchdog = useRef<number | undefined>(undefined);
  const g = useRef<{ x: number; y: number; t: number; vol: number; br: number; time: number; mode: 'none' | 'seek' | 'vol' | 'br'; moved: boolean; longTimer?: number } | null>(null);

  /** Lecteur natif ExoPlayer (bêta) : un faux élément vidéo qui pilote la vidéo affichée derrière la WebView */
  const [nativeEl] = useState(() => (nativePlayerEnabled(item.id, !!initial.extra?.offline) && nativeCanPlay(initial.url) ? new NativeVideo() : null));
  /** Piste audio par défaut du fichier, et celle à utiliser (préférence de la série, audiodescription) */
  const defAudio = Math.max(0, initial.audioTracks.findIndex((a) => a.default));
  const [nativeAudio, setNativeAudio] = useState(() => {
    if (!nativeEl) return defAudio;
    const p = pickAudio(initial.audioTracks, showPrefsFor(item), settingsStore.get().preferAudioDescription);
    return p >= 0 ? p : defAudio;
  });
  /** Luminosité réglée par geste : gardée le temps de la session (d'une vidéo à l'autre) */
  const storedBrightness = (() => {
    const v = parseFloat(sessionStorage.getItem('umh_brightness') ?? '');
    return Number.isFinite(v) ? Math.max(0.25, Math.min(1.6, v)) : null;
  })();
  const brightnessTouched = useRef(storedBrightness !== null);
  const sKey = showKey(item);
  const showPrefs = useStore(showPrefsStore, (all) => (sKey ? all[sKey] : undefined)) ?? {};
  /** Langue des sous-titres traduits */
  const langNow = s.subLang || appLang;
  const skipMode = showPrefs.skipIntro ?? s.skipIntro;
  const allMoments = useStore(momentsStore);
  const moments = useMemo(() => momentsOf(item.id, allMoments), [allMoments, item.id]);

  const [stream, setStream] = useState<Stream>(initial);
  /** Générique reconnu à l'oreille quand le serveur ne l'a pas repéré */
  const [heard, setHeard] = useState<{ type: 'intro'; start: number; end: number } | null>(null);
  /** Scènes marquées à la main, pour tous ou pour les enfants */
  const mySkips = useStore(skipsStore, (all) => all[item.id]);
  const segments = useMemo(() => {
    const scenes = (mySkips ?? []).filter((x) => !x.kids || isKids).map((x) => ({ type: 'scene' as const, start: x.start, end: x.end }));
    return heard || scenes.length ? [...scenes, ...(stream.segments ?? []), ...(heard ? [heard] : [])] : stream.segments;
  }, [stream.segments, heard, mySkips]);
  const [skipFrom, setSkipFrom] = useState<number | null>(null);
  const [streamOpts, setStreamOpts] = useState<StreamOpts>(() => initialOpts ?? (nativeEl ? { native: true } : {}));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  // Temps d'écran (profil enfant) : la lecture compte, et l'écran de fin met la vidéo en pause
  useEffect(() => {
    setVideoPlaying(playing);
    return () => setVideoPlaying(false);
  }, [playing]);
  // Home Assistant (scène au lancement, à la pause, à l'arrêt) et reprise sur un autre appareil
  useEffect(() => {
    if (haWants(item)) haMoment(playing ? 'play' : 'pause');
  }, [playing, item]);
  useEffect(() => {
    videoNow.set({ item, position: () => v()?.currentTime ?? 0, live: item.type === 'channel' });
    return () => {
      videoNow.set(null);
      if (haWants(item)) haMoment('stop');
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item]);
  useEffect(() => {
    const stop = () => v()?.pause();
    window.addEventListener('umh-screen-lock', stop);
    return () => window.removeEventListener('umh-screen-lock', stop);
  }, []);
  const [time, setTime] = useState(0);
  /** Dernière position dessinée, et ce qui doit être à l'écran à un instant donné (intro, générique, à suivre) */
  const shown = useRef(0);
  const quiet = useRef(false);
  const markAt = useRef<(t: number) => string>(() => '');
  /** Pistes audio trouvées par ExoPlayer (chaînes : le serveur ne les annonce pas) */
  const [fileAudio, setFileAudio] = useState<NativeTrack[]>([]);
  const muteTold = useRef(false);
  const [dur, setDur] = useState(initial.duration ?? item.duration ?? 0);
  const [buffered, setBuffered] = useState(0);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(s.lastVolume);
  // Une chaîne en direct se lit toujours à vitesse normale (plus vite, elle n'a plus rien à montrer)
  const [rate, setRate] = useState(initial.isLive || item.type === 'channel' ? 1 : s.defaultSpeed);
  const [ui, setUi] = useState(true);
  const [locked, setLocked] = useState(false);
  const [sheet, setSheet] = useState<SheetKind>(null);
  /** Résultats OpenSubtitles : null = pas encore cherché, chaîne = message d'erreur */
  const [osRes, setOsRes] = useState<OsResult[] | 'loading' | string | null>(null);
  const [osBusy, setOsBusy] = useState<number | null>(null);
  const [fs, setFs] = useState(false);
  const nativeFs = useRef(false);
  const [pip, setPip] = useState(false);
  const [aspect, setAspect] = useState(s.playerAspect);
  const [subs, setSubs] = useState<SubOption[]>([]);
  const [subIdx, setSubIdx] = useState(-1);
  const [subDelay, setSubDelay] = useState(0);
  const [levels, setLevels] = useState<{ height?: number; bitrate?: number }[]>([]);
  const [level, setLevel] = useState(-1);
  const [hlsAudio, setHlsAudio] = useState<{ name: string; lang?: string }[]>([]);
  const [hlsAudioIdx, setHlsAudioIdx] = useState(0);
  const [seekDrag, setSeekDrag] = useState<number | null>(null);
  const [seekHover, setSeekHover] = useState<{ x: number; t: number } | null>(null);
  const [flash, setFlash] = useState<{ id: number; side: 'l' | 'r' | 'c'; icon: string; text?: string } | null>(null);
  const [gesture, setGesture] = useState<{ icon: string; text: string; pct?: number } | null>(null);
  const [brightness, setBrightness] = useState(storedBrightness ?? 1);
  const [sub2Idx, setSub2Idx] = useState(-1);
  const [cues2, setCues2] = useState<Cue[] | null>(null);
  const [next, setNext] = useState<MediaItem | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [upNextDismissed, setUpNextDismissed] = useState(false);
  const [sleepAt, setSleepAt] = useState<number | 'end' | null>(null);
  const [showStats, setShowStats] = useState(false);
  const [episodes, setEpisodes] = useState<MediaItem[] | null>(null);
  const [channels, setChannels] = useState<MediaItem[]>([]);
  const [showChannels, setShowChannels] = useState(false);
  const [tempFast, setTempFast] = useState(false);
  const [nativeCues, setNativeCues] = useState<Cue[] | null>(null);

  const v = () => (nativeEl as unknown as HTMLVideoElement | null) ?? video.current;
  /** Même accès, mais stable d'un rendu à l'autre (pour les composants qui interrogent la position) */
  const getMedia = useCallback(() => (nativeEl as unknown as HTMLVideoElement | null) ?? video.current, [nativeEl]);
  const isLive = !!stream.isLive || item.type === 'channel';

  /* -------------------------------------------- Direct : pause, retour en arrière */
  /** Enregistrement de la chaîne sur l'appareil ; `loaded` : c'est lui qui est affiché, plus le direct */
  const shift = useRef<{ token: string; url: string; loaded: boolean } | null>(null);
  const shiftBusy = useRef(false);
  const wantPlay = useRef(false);
  /** Chaîne coupée par une pause sans enregistrement possible */
  const held = useRef(false);
  /** Au moins une minute et demie en mémoire (serveur ou appareil) : on peut s'y déplacer */
  const movable = isLive && !!nativeEl && (!!shift.current?.loaded || dur >= 90);
  const fixed = isLive && !movable;
  /** Retard sur le direct, en secondes */
  const behind = movable ? Math.max(0, dur - time) : 0;
  const dropShift = useCallback(() => {
    const t = shift.current?.token;
    shift.current = null;
    if (t) void Renderer.relayStop({ token: t }).catch(() => {});
  }, []);
  useEffect(() => dropShift, [dropShift]);
  const title = item.type === 'episode' && item.seriesTitle ? item.seriesTitle : item.title;
  const subtitle = item.type === 'episode' ? `${epCode(item)} · ${item.title}` : item.type === 'channel' ? (item.extra?.nowTitle as string | undefined) : item.year ? String(item.year) : undefined;

  /* ------------------------------------------------------------ UI auto-hide */
  const poke = useCallback(() => {
    setUi(true);
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => {
      if (!v()?.paused && !g.current) {
        setUi(false);
        // Les commandes disparaissent : le focus les quitte aussi (les flèches reviennent à l'avance rapide)
        const a = document.activeElement as HTMLElement | null;
        if (a?.closest('.player')) a.blur();
      }
    }, 4500);
  }, []);

  // Les commandes réapparaissent : la position affichée n'a pas suivi pendant qu'elles étaient cachées
  useEffect(() => {
    const el = v();
    if (!ui || !el) return;
    shown.current = el.currentTime;
    setTime(el.currentTime);
    if (el.buffered.length) setBuffered(el.buffered.end(el.buffered.length - 1));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ui]);

  useEffect(() => {
    if (sheet) {
      window.clearTimeout(hideTimer.current);
      setUi(true);
    } else poke();
  }, [sheet, poke]);

  /* ------------------------------------------------------------ Chargement */
  const attach = useCallback(
    async (url: string, kind: StreamInfo['kind'], at: number, mpegts = false) => {
      const el = v();
      if (!el) return;
      const no = ++attachNo.current;
      setError(null);
      setLoading(true);
      hls.current?.destroy();
      hls.current = null;
      if (mpeg.current) {
        try {
          mpeg.current.unload();
          mpeg.current.detachMediaElement();
          mpeg.current.destroy();
        } catch {
          /* déjà détruit */
        }
        mpeg.current = null;
      }
      setLevels([]);
      setHlsAudio([]);
      window.clearTimeout(watchdog.current);
      const armedAt = Date.now();
      // Retour au vrai direct : l'enregistrement de la pause ne sert plus
      if (shift.current && url !== shift.current.url) dropShift();
      const check = () => {
        const cur = v();
        if (!cur || cur !== el) return;
        const started = cur.readyState >= 3 && (cur.currentTime > at + 0.2 || !cur.paused);
        if (started) return;
        if (switchVersion.current()) return;
        if (cur.paused && cur.readyState >= 2 && Date.now() - armedAt > 3000) return; // en pause volontaire, prêt à lire
        if (stream.fallback && !usedFallback.current && url !== stream.fallback.url) {
          usedFallback.current = true;
          if (!isLive) toast(tr("Le fichier ne démarre pas : passage en transcodage"), 'info');
          void attach(stream.fallback.url, stream.fallback.kind, at || cur.currentTime);
        } else if (!cur.error && !autoTranscode.current()) {
          setLoading(false);
          setError(tr("La lecture ne démarre pas. Le serveur est peut-être lent ou le format non pris en charge."));
        }
      };
      watchdog.current = window.setTimeout(check, isLive && versions.current.length > 1 ? 12000 : nativeEl ? 20000 : kind === 'hls' || /\.m3u8/i.test(url) ? 25000 : 9000);
      const seekStart = () => {
        if (at > 0 && !isLive) {
          try {
            el.currentTime = at;
          } catch {
            /* pas encore prêt */
          }
        }
      };
      const isHls = kind === 'hls' || /\.m3u8(\?|$)/i.test(url);
      if (nativeEl) {
        nativeEl.load(url, isHls ? 'hls' : 'direct', isLive ? 0 : at, {
          audioOrdinal: nativeAudio !== defAudio ? nativeAudio : undefined,
          title: item.seriesTitle ? `${item.seriesTitle}${item.seasonNumber !== undefined && item.episodeNumber !== undefined ? ` · S${item.seasonNumber}E${item.episodeNumber}` : ''}` : item.title,
          subtitle: item.seriesTitle ? item.title : item.year ? String(item.year) : '',
          artwork: item.backdrop ?? item.poster,
          live: isLive,
          shift: !!shift.current,
          fromStart: !!shift.current,
          headers: stream.extra?.headers as Record<string, string> | undefined,
        });
        return;
      }
      if (mpegts) {
        const mod = (await import('mpegts.js')).default;
        if (mod.getFeatureList().mseLivePlayback) {
          const p = mod.createPlayer({ type: 'mpegts', isLive: true, url }, { enableWorker: true, liveBufferLatencyChasing: true, lazyLoad: false });
          p.attachMediaElement(el);
          p.load();
          p.on(mod.Events.ERROR, () => {
            if (stream.fallback && !usedFallback.current) {
              usedFallback.current = true;
              void attach(stream.fallback.url, stream.fallback.kind, 0);
            } else setError(tr("Flux TV illisible (format non pris en charge ou serveur indisponible)"));
          });
          mpeg.current = p as unknown as typeof mpeg.current;
          void el.play().catch(() => {});
          return;
        }
      }
      const Lib = isHls ? (await import('hls.js')).default : null;
      if (no !== attachNo.current || v() !== el) return;
      if (Lib?.isSupported()) {
        const h = new Lib({
          enableWorker: true,
          startPosition: at > 0 ? at : -1,
          maxBufferLength: 40,
          maxMaxBufferLength: 90,
          backBufferLength: 60,
          lowLatencyMode: isLive,
          capLevelToPlayerSize: true,
          startFragPrefetch: true,
          // Le premier segment d'un transcodage Jellyfin peut mettre plusieurs secondes à arriver
          manifestLoadingTimeOut: 20000,
          fragLoadingTimeOut: 40000,
          fragLoadingMaxRetry: 6,
          fragLoadingMaxRetryTimeout: 64000,
        });
        hls.current = h;
        h.on(Lib.Events.MANIFEST_PARSED, () => {
          setLevels(h.levels.map((l) => ({ height: l.height, bitrate: l.bitrate })));
          setHlsAudio(h.audioTracks.map((a) => ({ name: a.name, lang: a.lang })));
          void el.play().catch(() => {});
        });
        h.on(Lib.Events.AUDIO_TRACKS_UPDATED, () => setHlsAudio(h.audioTracks.map((a) => ({ name: a.name, lang: a.lang }))));
        let netRetries = 0;
        // Un segment est arrivé : le réseau / le transcodage a rattrapé son retard
        h.on(Lib.Events.FRAG_LOADED, () => {
          netRetries = 0;
        });
        h.on(Lib.Events.ERROR, (_e, d) => {
          if (!d.fatal) return;
          if (d.type === Lib.ErrorTypes.NETWORK_ERROR && netRetries++ < 6) {
            // Transcodage plus lent que la lecture ou Wi-Fi qui décroche : on patiente et on reprend au même endroit
            setLoading(true);
            window.setTimeout(() => h.startLoad(el.currentTime), 1500 * netRetries);
          } else if (d.type === Lib.ErrorTypes.MEDIA_ERROR) {
            h.recoverMediaError();
          } else {
            setLoading(false);
            setError(/timeout/i.test(d.details)
              ? tr("Le serveur met trop de temps à envoyer la vidéo (transcodage trop lent ou réseau saturé). Réessaie, ou choisis une qualité plus basse.")
              : d.type === Lib.ErrorTypes.NETWORK_ERROR ? tr("Erreur réseau pendant la lecture") : tr("Erreur de lecture"));
          }
        });
        h.loadSource(url);
        h.attachMedia(el);
        return;
      }
      el.src = url;
      el.load();
      const onMeta = () => {
        seekStart();
        el.removeEventListener('loadedmetadata', onMeta);
      };
      el.addEventListener('loadedmetadata', onMeta);
      void el.play().catch(() => {});
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isLive, stream.fallback],
  );

  /** Enregistre la chaîne sur l'appareil ; faux si elle ne s'y prête pas (chaîne protégée, format inconnu) */
  const record = useCallback(async (): Promise<boolean> => {
    const url = stream.url;
    if (!url || shift.current) return !!shift.current;
    const isHls = stream.kind === 'hls' || /\.m3u8(\?|$)/i.test(url);
    const r = await Renderer.relay({
      url,
      mode: isHls ? 'shift-hls' : 'shift',
      minutes: settingsStore.get().liveRewind || 60,
      title: item.title,
      notice: tr("Chaîne en pause : la suite est enregistrée"),
      headers: stream.extra?.headers as Record<string, string> | undefined,
    }).catch(() => null);
    if (!r) return false;
    if (gone.current) {
      void Renderer.relayStop({ token: r.token }).catch(() => {});
      return false;
    }
    shift.current = { token: r.token, url: r.url, loaded: false };
    return true;
  }, [item.title, stream.extra?.headers, stream.kind, stream.url]);
  const playShift = useCallback(() => {
    if (!shift.current) return;
    shift.current.loaded = true;
    void attach(shift.current.url, 'hls', 0);
  }, [attach]);

  /** Pause d'une chaîne : le flux est coupé (beaucoup d'abonnements n'acceptent qu'une connexion) puis enregistré */
  const pauseLive = useCallback(async () => {
    if (!nativeEl || shiftBusy.current) return;
    shiftBusy.current = true;
    wantPlay.current = false;
    window.clearTimeout(watchdog.current);
    await nativeEl.hold().catch(() => {});
    const ok = await record();
    shiftBusy.current = false;
    if (gone.current) return;
    held.current = !ok;
    if (!ok) toast(tr("Cette chaîne ne peut pas être enregistrée : elle reprendra au direct"), 'info');
    if (wantPlay.current) resumeLive.current();
  }, [nativeEl, record]);
  const resumeLive = useRef<() => void>(() => {});
  resumeLive.current = () => {
    if (shiftBusy.current) {
      wantPlay.current = true;
      setLoading(true);
    } else if (shift.current) playShift();
    else void attach(stream.url!, stream.kind, 0, !!stream.extra?.mpegts);
  };
  /** Revient au présent */
  const goLive = useCallback(() => {
    const el = v();
    if (!el) return;
    if (shift.current && !settingsStore.get().liveRewind) void attach(stream.url!, stream.kind, 0, !!stream.extra?.mpegts);
    else {
      el.currentTime = Math.max(0, el.duration - 7);
      if (el.paused) void el.play();
    }
  }, [attach, stream.url, stream.kind, stream.extra?.mpegts]);
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);

  // Premier chargement
  useEffect(() => {
    const el = v();
    if (!el || !initial.url) return;
    // Un volume laissé à zéro par un ancien geste rendait toutes les vidéos suivantes muettes
    if (!nativeEl) el.volume = s.lastVolume < 0.05 ? 1 : s.lastVolume;
    el.playbackRate = rate;
    let start = startAt ?? 0;
    if (startAt === undefined && initial.startPosition && s.resumeMode !== 'never' && initial.startPosition > 15) {
      const d = initial.duration ?? item.duration ?? 0;
      if (!d || initial.startPosition < d * 0.95) start = initial.startPosition;
    }
    if (start > 0) toast(tr("Reprise à {0}", [fmtClock(start)]), 'info', { label: tr("Depuis le début"), run: () => { const x = v(); if (x) x.currentTime = 0; } }, 4000);
    const direct = () => void attach(initial.url!, initial.kind, start, !!initial.extra?.mpegts);
    if (isLive) channelOpened(item.id);
    // Retour en arrière toujours possible (réglage) : la chaîne passe dès le départ par l'enregistrement
    if (nativeEl && isLive && s.liveRewind) void record().then((ok) => !gone.current && (ok ? playShift() : direct()));
    else direct();
    recordPlayStart(item);
    return () => {
      window.clearTimeout(watchdog.current);
      hls.current?.destroy();
      try {
        mpeg.current?.destroy();
      } catch {
        /* rien */
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ------------------------------------------------- Lecteur natif (réglages) */
  useEffect(() => () => nativeEl?.destroy(), [nativeEl]);
  useEffect(() => {
    if (nativeEl) void NativePlayer.setResizeMode({ mode: aspect === 'crop' ? 'contain' : aspect }).catch(() => {});
  }, [nativeEl, aspect]);
  useEffect(() => {
    if (nativeEl && brightnessTouched.current) void NativePlayer.setBrightness({ value: (brightness - 0.25) / 1.35 }).catch(() => {});
    if (brightnessTouched.current) sessionStorage.setItem('umh_brightness', String(brightness));
  }, [nativeEl, brightness]);
  useEffect(() => {
    if (nativeEl) void NativePlayer.setSubtitleStyle({ scale: s.subSize / 100, bottom: Math.max(0.02, s.subBottom / 100) }).catch(() => {});
  }, [nativeEl, s.subSize, s.subBottom]);

  /* ------------------------------------------------ Générique reconnu à l'oreille */
  const learns = !!nativeEl && !!sKey && s.learnIntros && !item.extra?.trailer && !stream.segments?.some((x) => x.type === 'intro');
  useEffect(() => {
    if (!nativeEl || !learns || !sKey) return;
    const ear = new IntroEar(sKey, item.id, (seg) => setHeard({ type: 'intro', ...seg }));
    let on = true;
    void NativePlayer.setPrints({ on: true }).catch(() => {});
    nativeEl.onPrints = (at, prints) => {
      if (!on) return;
      ear.feed(at, prints);
      if (ear.wants(at)) return;
      on = false;
      void NativePlayer.setPrints({ on: false }).catch(() => {});
    };
    return () => {
      nativeEl.onPrints = null;
      setHeard(null);
      if (on) void NativePlayer.setPrints({ on: false }).catch(() => {});
      // Après la sortie du lecteur : le calcul ne doit pas la ralentir
      window.setTimeout(() => ear.done(), 1500);
    };
  }, [nativeEl, learns, sKey, item.id]);

  /* ------------------------------------------------------- Réglage de l'image */
  const picKey = pictureKey(item);
  const pic = useStore(pictureStore, (all) => all[picKey]) ?? PLAIN;
  if (nativeEl) nativeEl.picture = isPlain(pic) ? undefined : pic;

  /** Recharge le flux avec d'autres options (qualité, piste audio, transcodage) en gardant la position. */
  const reload = useCallback(
    async (opts: StreamOpts, label?: string) => {
      const el = v();
      const at = el?.currentTime ?? 0;
      setLoading(true);
      try {
        const merged = { ...streamOpts, ...opts };
        const st = await getStream(item.id, merged);
        setStreamOpts(merged);
        setStream(st);
        usedFallback.current = false;
        await attach(st.url!, st.kind, at, !!st.extra?.mpegts);
        if (label) toast(label, 'ok');
      } catch (e) {
        setLoading(false);
        toast((e as Error).message, 'err');
      }
    },
    [attach, item.id, streamOpts],
  );

  const firstPic = useRef(true);
  useEffect(() => {
    if (!nativeEl) return;
    // À l'ouverture, le réglage part avec la vidéo
    if (firstPic.current) {
      firstPic.current = false;
      return;
    }
    const t = window.setTimeout(() => {
      void NativePlayer.setPicture(pic)
        .then((r) => {
          if (r.reload) void reload({});
        })
        .catch(() => {});
    }, 200);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nativeEl, pic]);
  // Appareil incapable de retoucher cette vidéo : l'image d'origine d'abord
  useEffect(() => {
    if (!nativeEl) return;
    const bad = () => {
      if (nativeEl.code >= 7000 && !isPlain(pictureStore.get()[picKey])) setPicture(picKey, {});
    };
    nativeEl.addEventListener('error', bad);
    return () => nativeEl.removeEventListener('error', bad);
  }, [nativeEl, picKey]);

  /** Dernier recours automatique (une fois par titre) : demander au serveur un transcodage complet. */
  const muteCheck = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(muteCheck.current), []);
  const triedTranscode = useRef(false);
  const autoTranscode = useRef<() => boolean>(() => false);
  autoTranscode.current = () => {
    if (nativeEl || triedTranscode.current || streamOpts.transcode || stream.qualities.length === 0) return false;
    triedTranscode.current = true;
    toast(tr("Le fichier ne démarre pas : passage en transcodage"), 'info');
    void reload({ transcode: true });
    return true;
  };

  /* ------------------------------------------------------- Événements vidéo */
  useEffect(() => {
    const el = v();
    if (!el) return;
    const onTime = () => {
      // Commandes cachées : on ne redessine le lecteur que si quelque chose doit apparaître (intro, à suivre…)
      const t = el.currentTime;
      if (quiet.current && markAt.current(t) === markAt.current(shown.current) && Math.abs(t - shown.current) < 60) return;
      shown.current = t;
      setTime(t);
      if (el.buffered.length) setBuffered(el.buffered.end(el.buffered.length - 1));
    };
    const onDur = () => {
      if (isFinite(el.duration) && el.duration > 0) setDur(el.duration);
    };
    const onPlay = () => {
      setPlaying(true);
      lastTick.current = el.currentTime;
      if (!started.current) {
        started.current = true;
        if (!item.extra?.trailer) void reportPlayback(item.id, 'start', el.currentTime, el.duration || dur);
      }
      if (s.keepScreenOn) {
        (navigator as unknown as { wakeLock?: { request(t: string): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen').then((w) => {
          // Pause ou nouvelle demande entre-temps : ne jamais laisser l'écran allumé pour rien
          void wakeLock.current?.release().catch(() => {});
          wakeLock.current = null;
          if (el.paused) void w.release().catch(() => {});
          else wakeLock.current = w;
        }).catch(() => {});
      }
    };
    const onPause = () => {
      setPlaying(false);
      setUi(true);
      if (!item.extra?.trailer) void reportPlayback(item.id, 'pause', el.currentTime, el.duration || dur, { paused: true });
      void wakeLock.current?.release().catch(() => {});
      wakeLock.current = null;
    };
    const onWaiting = () => setLoading(true);
    const onPlaying = () => {
      window.clearTimeout(watchdog.current);
      setLoading(false);
      setError(null);
      if (isLive) {
        versionWorks(item.id);
        if (usedFallback.current && stream.fallback?.kind === 'hls' && stream.fallback.url === stream.url) noteHlsHost(stream.url);
        window.clearTimeout(muteCheck.current);
        muteCheck.current = window.setTimeout(() => {
          const x = v();
          if (!x || x.paused || muteTold.current) return;
          const silent = nativeEl ? !nativeEl.tracks.audio.length : (x as HTMLVideoElement & { webkitAudioDecodedByteCount?: number }).webkitAudioDecodedByteCount === 0;
          if (!silent) return;
          muteTold.current = true;
          toast(nativeEl ? tr("Cette chaîne n'envoie aucun son en ce moment") : tr("Le son de cette chaîne n'est pas lisible par ce lecteur"), 'info', undefined, 7000);
        }, 7000);
      }
    };
    const onCanPlay = () => setLoading(false);
    const onError = () => {
      const err = el.error;
      if (!err) return;
      // « Réessayer » repart d'ici, même si les commandes étaient cachées
      if (el.currentTime > 0) setTime(el.currentTime);
      if (switchVersion.current()) return;
      if (nativeEl && err.code === 2 && (!stream.fallback || usedFallback.current || isLive)) {
        // Coupure réseau : le lecteur classique n'y ferait rien, et il ne sait pas lire le son de beaucoup de chaînes
        setError((err as { message?: string }).message || tr("Erreur réseau pendant la lecture"));
        setLoading(false);
        return;
      }
      if (nativeEl && (!stream.fallback || usedFallback.current)) {
        // ExoPlayer n'y arrive pas, même en transcodage : retour au lecteur classique pour ce titre
        disableNativeFor(item.id);
        toast(tr("Lecteur natif en échec : passage au lecteur classique"), 'info');
        navigate(routes.play(item.id, `&start=${Math.floor(el.currentTime || (startAt ?? 0))}`), true);
        return;
      }
      if (stream.fallback && !usedFallback.current) {
        usedFallback.current = true;
        const at = el.currentTime || (startAt ?? stream.startPosition ?? 0);
        // Chaîne : simple autre façon de lire la même adresse, rien n'est converti
        if (!isLive) toast(tr("Format non lisible directement : passage en transcodage"), 'info');
        void attach(stream.fallback.url, stream.fallback.kind, at);
        return;
      }
      if (!nativeEl && autoTranscode.current()) return;
      const msg: Record<number, string> = {
        1: tr("Lecture interrompue"),
        2: tr("Erreur réseau pendant la lecture"),
        3: tr("Ce fichier ne peut pas être décodé par l'appareil (codec non pris en charge)"),
        4: tr("Format ou codec non pris en charge par cet appareil"),
      };
      setError(nativeEl && 'message' in err && (err as { message: string }).message ? (err as { message: string }).message : msg[err.code] ?? tr("Erreur de lecture ({0})", [err.code]));
      setLoading(false);
    };
    const onVol = () => {
      setVolume(el.volume);
      setMuted(el.muted);
    };
    el.addEventListener('timeupdate', onTime);
    el.addEventListener('durationchange', onDur);
    el.addEventListener('loadedmetadata', onDur);
    el.addEventListener('play', onPlay);
    el.addEventListener('pause', onPause);
    el.addEventListener('waiting', onWaiting);
    el.addEventListener('playing', onPlaying);
    el.addEventListener('canplay', onCanPlay);
    el.addEventListener('error', onError);
    el.addEventListener('volumechange', onVol);
    // Fichier sans index (certains MKV) : ExoPlayer ne sait que repartir du début → flux HLS du serveur
    const onUnseekable = () => {
      const t = nativeEl?.seekTarget ?? 0;
      if (stream.fallback && !usedFallback.current) {
        usedFallback.current = true;
        toast(tr("Ce fichier ne permet pas de se déplacer en lecture directe : passage en transcodage"), 'info');
        void attach(stream.fallback.url, stream.fallback.kind, t);
      } else toast(tr("Impossible de se déplacer dans ce fichier"), 'err');
    };
    el.addEventListener('unseekable', onUnseekable);
    const onTracks = () => {
      const a = nativeEl?.tracks.audio ?? [];
      setFileAudio(a);
      if (!a.length || a.some((x) => x.supported)) return;
      // Image lisible mais aucun son décodable : mieux vaut la version convertie qu'une vidéo muette
      if (stream.fallback && !usedFallback.current) {
        usedFallback.current = true;
        if (!isLive) toast(tr("Son non lisible directement : passage en transcodage"), 'info');
        void attach(stream.fallback.url, stream.fallback.kind, el.currentTime || (startAt ?? stream.startPosition ?? 0));
      } else if (!muteTold.current) {
        muteTold.current = true;
        toast(tr("Le son de cette vidéo est dans un format que cet appareil ne sait pas lire ({0})", [(a[0].mime ?? '?').replace('audio/', '')]), 'err', undefined, 7000);
      }
    };
    el.addEventListener('tracks', onTracks);
    return () => {
      el.removeEventListener('tracks', onTracks);
      el.removeEventListener('unseekable', onUnseekable);
      el.removeEventListener('timeupdate', onTime);
      el.removeEventListener('durationchange', onDur);
      el.removeEventListener('loadedmetadata', onDur);
      el.removeEventListener('play', onPlay);
      el.removeEventListener('pause', onPause);
      el.removeEventListener('waiting', onWaiting);
      el.removeEventListener('playing', onPlaying);
      el.removeEventListener('canplay', onCanPlay);
      el.removeEventListener('error', onError);
      el.removeEventListener('volumechange', onVol);
    };
  }, [attach, dur, isLive, item.id, s.keepScreenOn, startAt, stream.fallback, stream.startPosition]);

  /* ------------------------------------------------ Progression / reporting */
  useEffect(() => {
    if (isLive) return;
    const save = (state: 'progress' | 'stop') => {
      const el = v();
      if (!el || !el.duration || !isFinite(el.duration)) return;
      const delta = Math.max(0, Math.min(15, el.currentTime - lastTick.current));
      lastTick.current = el.currentTime;
      recordProgress(item, el.currentTime, el.duration, delta);
      if (!item.extra?.trailer) void reportPlayback(item.id, state, el.currentTime, el.duration, { paused: el.paused });
    };
    const id = window.setInterval(() => {
      if (!v()?.paused) save('progress');
    }, 10000);
    const onHide = () => {
      if (document.visibilityState === 'hidden') save('progress');
    };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onHide);
      save('stop');
      void wakeLock.current?.release().catch(() => {});
    };
  }, [isLive, item]);

  /* ----------------------------------------------------------- Sous-titres */
  useEffect(() => {
    const list: SubOption[] = (stream.subtitles ?? []).map((t) =>
      t.url.startsWith('burn:') ? { id: t.id, label: t.label, burn: parseInt(t.url.slice(5), 10), language: t.language, default: t.default, ordinal: t.ordinal } : { id: t.id, label: t.label, url: t.url, format: t.format, language: t.language, default: t.default, ordinal: t.ordinal },
    );
    setSubs((prev) => [...list, ...prev.filter((p) => p.cues || (p.from && list.some((l) => l.id === p.from)))]);
    let idx = list.findIndex((t) => t.default && (!t.burn || !!nativeEl));
    if (idx < 0) idx = list.findIndex((t) => !t.burn && t.language?.toLowerCase().startsWith(s.subLang) && /forc/i.test(t.label));
    // Choix mémorisé pour cette série (les sous-titres image ne sont lisibles qu'avec ExoPlayer, sinon il faudrait transcoder)
    const pref = prefSub(list, showPrefsFor(item));
    if (pref !== undefined && (pref < 0 || list[pref].burn === undefined || !!nativeEl)) idx = pref;
    setSubIdx(idx);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stream.subtitles]);

  const lines = useRef<Cue[]>([]);
  useEffect(() => {
    const el = v();
    if (!el) return;
    lines.current = [];
    const opt = subs[subIdx];
    if (nativeEl) {
      // Sous-titres image (PGS…) : dessinés par ExoPlayer ; texte : dessinés par l'interface
      nativeEl.selectTrack('text', opt?.burn !== undefined && opt.ordinal !== undefined ? opt.ordinal : -1);
      if (!opt || opt.burn !== undefined) {
        setNativeCues(null);
        return;
      }
    } else if (!opt || opt.burn !== undefined) {
      applyCues(el, null, 0, 0);
      return;
    }
    let cancelled = false;
    if (opt.from) {
      const src = subs.find((x) => x.id === opt.from);
      let stop = () => {};
      if (!nativeEl) applyCues(el, null, 0, 0);
      void Promise.resolve(src?.cues ?? (src?.url ? loadCues(src.url, src.format) : []))
        .then((orig) => {
          if (cancelled) return;
          // À l'écoute, la liste d'origine continue de se remplir : elle est traduite sur place
          const cues = src?.voice ? orig : orig.map((c) => ({ ...c }));
          lines.current = cues;
          setNativeCues(cues);
          const fail = (msg: string, kind: 'info' | 'err') => {
            toast(msg, kind);
            setSubIdx(subs.findIndex((x) => x.id === opt.from));
          };
          stop = translateWhilePlaying(cues, opt.language ?? langNow, () => v()?.currentTime ?? 0, {
            same: () => fail(tr("Ces sous-titres sont déjà dans ta langue"), 'info'),
            error: (e) => toast(tr("Traduction indisponible : {0}", [readableError(e.message)]), 'err'),
          });
        })
        .catch((e: Error) => !cancelled && toast(tr("Sous-titres indisponibles : {0}", [readableError(e.message)]), 'err'));
      return () => {
        cancelled = true;
        stop();
        if (!nativeEl) setNativeCues(null);
      };
    }
    const go = (cues: Cue[]) => {
      if (cancelled) return;
      lines.current = cues;
      if (nativeEl) setNativeCues(cues);
      else applyCues(el, cues, subDelay, s.subBottom);
    };
    if (opt.cues) go(opt.cues);
    else if (opt.url)
      loadCues(opt.url, opt.format)
        .then(go)
        .catch((e: Error) => {
          if (cancelled) return;
          // Lecteur natif : la piste est dans le fichier, ExoPlayer peut l'afficher lui-même sans attendre le serveur
          if (nativeEl && opt.ordinal !== undefined) {
            nativeEl.selectTrack('text', opt.ordinal);
            return;
          }
          // La vidéo n'a rien : on dit clairement que seuls les sous-titres manquent
          toast(tr("Sous-titres indisponibles : {0}", [readableError(e.message)]), 'err');
        });
    return () => {
      cancelled = true;
    };
  }, [subIdx, subs, subDelay, s.subBottom]);

  // Deuxième sous-titre (deux langues à la fois) : toujours dessiné par l'interface, en haut de l'image
  useEffect(() => {
    const opt = subs[sub2Idx];
    if (!opt || opt.burn !== undefined || opt.from) {
      setCues2(null);
      return;
    }
    let cancelled = false;
    if (opt.cues) setCues2(opt.cues);
    else if (opt.url)
      loadCues(opt.url, opt.format)
        .then((c) => !cancelled && setCues2(c))
        .catch((e: Error) => !cancelled && toast(tr("Sous-titres indisponibles : {0}", [readableError(e.message)]), 'err'));
    return () => {
      cancelled = true;
    };
  }, [sub2Idx, subs]);

  /** Choix fait par l'utilisateur : appliqué et mémorisé pour les autres épisodes de la série */
  const chooseSub = (i: number) => {
    pickSub(i);
    const opt = subs[i];
    if (sKey && !opt?.from && !opt?.voice) setShowPrefs(item, i < 0 ? { subLang: 'off', subForced: undefined } : { subLang: langCode(opt?.language) || undefined, subForced: opt ? /forc/i.test(opt.label) : undefined });
  };
  const pickSub = (i: number) => {
    const opt = subs[i];
    if (nativeEl) {
      if (opt?.burn !== undefined && opt.ordinal === undefined) toast(tr("Piste introuvable dans le fichier"), 'err');
      setSubIdx(i);
      return;
    }
    if (opt?.burn !== undefined) {
      void reload({ subtitleBurnIndex: opt.burn }, tr("Sous-titres incrustés par le serveur"));
      setSubIdx(i);
      return;
    }
    if (streamOpts.subtitleBurnIndex !== undefined) void reload({ subtitleBurnIndex: undefined });
    setSubIdx(i);
  };

  /** Traduit la piste choisie (ou la première lisible) dans la langue préférée des sous-titres */
  const translateSub = () => {
    setSheet(null);
    const usable = (x?: SubOption) => !!x && x.burn === undefined && !x.from && !!(x.cues || x.url);
    const src = usable(subs[subIdx]) ? subs[subIdx] : subs.find((x) => usable(x) && !/forc/i.test(x.label)) ?? subs.find(usable);
    if (!src) return;
    const id = `tr-${src.id}`;
    const has = subs.findIndex((x) => x.id === id);
    if (has >= 0) return setSubIdx(has);
    let name = langNow;
    try {
      name = new Intl.DisplayNames([locale], { type: 'language' }).of(langNow) ?? langNow;
    } catch {
      /* langue inconnue du téléphone : son code suffit */
    }
    setSubs([...subs, { id, from: src.id, label: tr("{0} (traduction automatique)", [name]), language: langNow }]);
    setSubIdx(subs.length);
    toast(tr("Traduction en cours : elle suit la lecture"), 'info');
  };

  /** Une seule écoute à la fois, tant que ses sous-titres (ou leur traduction) sont affichés */
  const voiceSub = (() => {
    const o = subs[subIdx];
    return o?.voice ? o : o?.from ? subs.find((x) => x.id === o.from && x.voice) : undefined;
  })();
  useEffect(() => {
    if (!voiceSub?.voice || !stream.url) return;
    // Repart d'une liste vide : après une traduction, les phrases ne sont plus dans la langue d'origine
    voiceSub.cues!.length = 0;
    return listenWhilePlaying({ url: stream.url, kind: stream.kind, headers: stream.extra?.headers as Record<string, string> | undefined, track: nativeAudio, voice: voiceSub.voice }, voiceSub.cues!, () => v()?.currentTime ?? 0, (e) => toast(tr("Écoute impossible : {0}", [e]), 'err'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voiceSub, subIdx, stream.url, nativeAudio]);
  const startListening = (voice: Voice) => {
    setSheet(null);
    const id = `ear-${voice.id}`;
    const has = subs.findIndex((x) => x.id === id);
    if (has < 0) setSubs([...subs, { id, voice, cues: [], language: voice.lang, label: tr("{0} (créés à l'écoute)", [langName(voice.lang)]) }]);
    setSubIdx(has < 0 ? subs.length : has);
    toast(tr("Les sous-titres arrivent dans quelques secondes"), 'info');
  };

  const searchOs = () => {
    setSheet('os');
    if (Array.isArray(osRes) && osRes.length) return;
    setOsRes('loading');
    osSearch(item)
      .then((r) => setOsRes(r.length ? r : tr("Aucun sous-titre trouvé sur OpenSubtitles")))
      .catch((e: Error) => setOsRes(e.message));
  };
  const pickOs = (r: OsResult) => {
    setOsBusy(r.fileId);
    osDownload(r.fileId)
      .then(({ cues, remaining }) => {
        setSubs((p) => {
          const n = [...p.filter((x) => x.id !== `os-${r.fileId}`), { id: `os-${r.fileId}`, label: `${r.language.toUpperCase()} · ${r.release}`, cues, language: r.language }];
          setSubIdx(n.length - 1);
          return n;
        });
        setSheet(null);
        toast(remaining !== undefined ? tr("Sous-titres chargés · {0} téléchargements restants aujourd'hui", [remaining]) : tr("{0} sous-titres chargés", [cues.length]), 'ok');
      })
      .catch((e: Error) => toast(e.message, 'err'))
      .finally(() => setOsBusy(null));
  };

  // Décalage audio (synchronisation des lèvres) : appliqué par ExoPlayer
  useEffect(() => {
    if (!nativeEl) return;
    void NativePlayer.setAudioDelay({ ms: s.audioDelayMs }).catch(() => {});
  }, [nativeEl, s.audioDelayMs]);

  // Mode nuit / voix plus claires : effets audio du lecteur natif
  useEffect(() => {
    if (!nativeEl) return;
    void NativePlayer.setAudioFx({ night: s.nightMode, dialog: s.dialogBoost }).catch(() => {});
  }, [nativeEl, s.nightMode, s.dialogBoost]);

  const loadExternalSub = (f: File) => {
    void f.text().then((txt) => {
      const cues = parseSubtitles(txt, f.name.split('.').pop());
      if (!cues.length) return toast(tr("Fichier de sous-titres illisible"), 'err');
      setSubs((p) => {
        const n = [...p, { id: `file-${f.name}`, label: f.name, cues }];
        setSubIdx(n.length - 1);
        return n;
      });
      toast(tr("{0} sous-titres chargés", [cues.length]), 'ok');
    });
  };

  /* --------------------------------------------------- Regarder à plusieurs */
  const sync = useStore(syncStore);
  if (nativeEl) nativeEl.exact = !!sync.group;

  /* ----------------------------------------------- Lire sur un autre appareil */
  const openCast = () => {
    const el = v();
    const at = el?.currentTime ?? 0;
    showCastPicker({
      item,
      position: at,
      container: wrap.current,
      leave: onExit,
      pick: async (device) => {
        // Le Chromecast se choisit avant de quitter la vidéo : renoncer ne doit rien interrompre
        if (device.kind === 'chromecast') await Cast.pick();
        el?.pause();
        const track = nativeEl && nativeAudio !== defAudio ? parseInt(stream.audioTracks[nativeAudio]?.id ?? '', 10) : NaN;
        const sub = subs[subIdx];
        // On quitte d'abord la lecture : beaucoup d'abonnements TV n'acceptent qu'un appareil à la fois
        onExit();
        await new Promise((r) => window.setTimeout(r, 700));
        await castItem(item, device, {
          start: isLive ? undefined : at,
          audioIndex: Number.isFinite(track) ? track : streamOpts.audioIndex,
          subtitleBurnIndex: sub?.burn,
          subtitle: sub && sub.burn === undefined ? sub.id : '',
        });
      },
    });
  };
  const canTogether = useCanTogether(item.provider) && !isKids && !isLive && !item.extra?.trailer;
  useEffect(() => {
    const el = getMedia();
    if (!el || isLive || item.extra?.trailer) return;
    return attachSync(item, el);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id, getMedia, isLive]);

  /* ------------------------------------------------------ Précédemment… */
  const [recap, setRecap] = useState<MediaItem | null>(null);
  useEffect(() => {
    // Pas de résumé quand on reprend en cours d'épisode
    const resuming = startAt !== undefined ? startAt > 0 : (initial.startPosition ?? 0) > 60 && s.resumeMode !== 'never';
    if (!s.recapPrevious || item.type !== 'episode' || !item.seasonId || resuming) return;
    let alive = true;
    (async () => {
      const eps = await getChildren(item.seasonId!).catch(() => [] as MediaItem[]);
      let prev = previousInSeason(item, eps);
      // Premier épisode d'une saison : le dernier de la saison d'avant
      if (!prev && item.seriesId && (item.seasonNumber ?? 0) > 1) {
        const seasons = await getChildren(item.seriesId).catch(() => [] as MediaItem[]);
        const before = seasons.find((x) => x.seasonNumber === item.seasonNumber! - 1);
        if (before) prev = lastEpisode(await getChildren(before.id).catch(() => [] as MediaItem[]));
      }
      if (alive && shouldRecap(item, prev, historyStore.get())) setRecap(prev);
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id]);
  useEffect(() => {
    if (!recap) return;
    const t = window.setTimeout(() => setRecap(null), 20000);
    return () => window.clearTimeout(t);
  }, [recap]);

  /* ---------------------------------------------- Épisode suivant / chaînes */
  /** Chaîne maison : on enchaîne sur la grille, pas sur l'épisode suivant */
  const homeTv = item.extra?.homeTv as { id: string; n: number } | undefined;
  const homeNext = useRef('');
  /** Épisodes au hasard, ou marathon */
  const chain = item.extra?.chain as 'shuffle' | 'marathon' | undefined;
  useEffect(() => {
    if (isLive) {
      channelList(item.id).then((l) => setChannels(visibleChannels(l, settingsStore.get().groupChannels))).catch(() => {});
      return;
    }
    if (homeTv) void afterSlot(homeTv.id, homeTv.n).then((x) => {
      if (!x) return;
      homeNext.current = x.path;
      setNext(x.item);
    }).catch(() => {});
    else if (chain === 'marathon') {
      const n = marathonAfter(item.id);
      if (!n) return;
      homeNext.current = `/marathon?after=${encodeURIComponent(item.id)}`;
      setNext(cachedItem(n.ref) ?? { id: n.ref, provider: n.ref.split(':')[0], type: 'movie', title: n.title, poster: n.poster, duration: n.duration });
    } else if (chain === 'shuffle' && item.seriesId) void randomEpisode(item.seriesId, item.id).then((n) => {
      if (!n) return;
      homeNext.current = shufflePath(n.id);
      setNext(n);
    }).catch(() => {});
    else if (!item.extra?.trailer) nextUp(item).then(setNext).catch(() => {});
  }, [item, isLive]);

  const goNext = useCallback(() => {
    if (next) navigate(homeNext.current || routes.play(next.id, '&start=0'), true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [next]);
  const [still, setStill] = useState(false);
  /** Passage automatique à l'épisode suivant, sauf après trop d'épisodes sans aucune action */
  const autoNext = useCallback(() => {
    const limit = settingsStore.get().stillWatching;
    if (limit > 0 && autoChain >= limit) {
      v()?.pause();
      setCountdown(null);
      setUpNextDismissed(true);
      setStill(true);
      return;
    }
    autoChain++;
    goNext();
  }, [goNext]);

  const me = useMemo(() => channels.find((c) => c.id === item.id || versionsOf(c).includes(item.id)), [channels, item.id]);
  /** Autres versions de la même chaîne (SD, HD, 4K…) : prises d'office quand celle-ci ne répond pas */
  const versions = useRef<string[]>([]);
  versions.current = me ? versionsOf(me) : [];
  const switchVersion = useRef<() => boolean>(() => false);
  switchVersion.current = () => {
    if (!isLive || versions.current.length < 2) return false;
    // Chaîne qui marchait : deux reconnexions avant de changer de version
    if (steady.current && tries.current < 2) return false;
    const n = nextVersion(item.id, versions.current);
    if (!n) return false;
    const names = me?.extra?.versionNames as string[] | undefined;
    toast(tr("{0} ne répond pas : passage à {1}", [item.title, names?.[versions.current.indexOf(n)] ?? '']), 'info');
    navigate(routes.play(n), true);
    return true;
  };

  /* ------------------------------------------------ Coupure : chaîne reprise, titre continué sur un autre serveur */
  /** Reconnexions depuis la dernière lecture stable */
  const tries = useRef(0);
  /** La chaîne a tenu quelques secondes : une coupure est passagère, sinon c'est la chaîne qui ne va pas */
  const steady = useRef(false);
  const [rescue, setRescue] = useState<string | null>(null);
  useEffect(() => {
    if (!playing || loading || error) return;
    setRescue(null);
    const t = window.setTimeout(() => {
      steady.current = true;
      tries.current = 0;
    }, 8000);
    return () => window.clearTimeout(t);
  }, [playing, loading, error]);
  useEffect(() => {
    if (!error) return;
    const again = () => void attach(stream.url!, stream.kind, isLive ? 0 : shown.current || (startAt ?? 0), !!stream.extra?.mpegts);
    // Plus de réseau du tout : on reprend dès qu'il revient
    if (navigator.onLine === false && /^https?:/i.test(stream.url ?? '')) {
      setRescue(tr("Pas de réseau : la lecture reprendra toute seule"));
      window.addEventListener('online', again, { once: true });
      return () => window.removeEventListener('online', again);
    }
    if (isLive) {
      const wait = steady.current ? RETRY_MS[tries.current] : undefined;
      if (wait === undefined) return setRescue(null);
      setRescue(tr("La chaîne a coupé : reconnexion…"));
      const t = window.setTimeout(() => {
        tries.current++;
        again();
      }, wait);
      return () => window.clearTimeout(t);
    }
    // À plusieurs, changer de serveur ferait quitter le groupe
    if (sync.group || !canRescue(item)) return setRescue(null);
    let off = false;
    setRescue(tr("Lecture interrompue : recherche sur tes autres serveurs…"));
    markFailed(item.id);
    const at = Math.floor(shown.current || (startAt ?? stream.startPosition ?? 0));
    void elsewhere(item).catch(() => null).then((r) => {
      if (off) return;
      if (!r) return setRescue(null);
      toast(tr("La lecture continue depuis {0}", [r.source]), 'ok', undefined, 5000);
      navigate(routes.play(r.item.id, `&start=${at}`), true);
    });
    return () => {
      off = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [error]);

  const lastChannel = isLive ? previousChannel(item.id, versions.current) : undefined;

  /** Numéro tapé sur la télécommande : la chaîne s'ouvre après une courte attente ; 0 seul revient à la chaîne d'avant */
  const [digits, setDigits] = useState('');
  useEffect(() => {
    if (!digits) return;
    const t = window.setTimeout(() => {
      setDigits('');
      if (/^0+$/.test(digits)) {
        if (lastChannel) navigate(routes.play(lastChannel), true);
        return;
      }
      const c = channelByNumber(channels, parseInt(digits, 10));
      if (!c) toast(tr("Aucune chaîne {0}", [digits]), 'info');
      else if (c !== me) navigate(routes.play(c.id), true);
    }, digits.length >= 4 ? 300 : 1500);
    return () => window.clearTimeout(t);
  }, [digits, channels, me, lastChannel]);

  const zap = useCallback(
    (d: number) => {
      if (!channels.length) return;
      const i = me ? channels.indexOf(me) : -1;
      const n = channels[(i + d + channels.length) % channels.length];
      if (n) navigate(routes.play(n.id), true);
    },
    [channels, me],
  );

  const outro = segments?.find((x) => x.type === 'outro');
  const upNextAt = (t: number) => (outro ? t >= outro.start : dur - t > 0 && dur - t <= Math.max(25, s.autoplayCountdown + 8));
  const upNextWindow = upNextAt(time);
  quiet.current = !ui && !sheet && !showStats && !loading;
  markAt.current = (t) => `${segments?.map((x) => +(t >= x.start && t < x.end - 1)).join('') ?? ''}|${+upNextAt(t)}`;
  const showUpNext = !!next && !homeTv && !isLive && dur > 60 && upNextWindow && !upNextDismissed && sleepAt !== 'end';

  useEffect(() => {
    if (!showUpNext || !s.autoplayNext) {
      setCountdown(null);
      return;
    }
    setCountdown((c) => (c === null ? s.autoplayCountdown : c));
  }, [showUpNext, s.autoplayNext, s.autoplayCountdown]);

  // TV : la carte « À suivre » prend le focus dès qu'elle apparaît (OK = épisode suivant, flèches = Annuler)
  useEffect(() => {
    if (!showUpNext || !onTv) return;
    const t = window.setTimeout(() => document.querySelector<HTMLElement>('.player .p-upnext .btn-primary')?.focus({ preventScroll: true }), 60);
    return () => window.clearTimeout(t);
  }, [showUpNext]);

  useEffect(() => {
    if (countdown === null || !playing) return;
    if (countdown <= 0) {
      autoNext();
      return;
    }
    const t = window.setTimeout(() => setCountdown((c) => (c === null ? null : c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [countdown, playing, autoNext]);

  useEffect(() => {
    const el = v();
    if (!el) return;
    const onEnded = () => {
      if (before) return before.skip();
      recordProgress(item, el.duration || dur, el.duration || dur, 0);
      if (endStory(item.id)) return;
      if (sleepAt === 'end') {
        setSleepAt(null);
        onExit();
        return;
      }
      if (chain === 'marathon' && !next) marathonStore.set(null);
      if (next && (homeTv || chain === 'marathon' || s.autoplayNext)) autoNext();
      else setUi(true);
    };
    el.addEventListener('ended', onEnded);
    return () => el.removeEventListener('ended', onEnded);
  }, [dur, autoNext, item, next, onExit, s.autoplayNext, sleepAt, before]);

  // Bande-annonce illisible : le film ne doit pas attendre
  useEffect(() => {
    if (before && error) before.skip();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [error]);

  /* ------------------------------------------------------------- Intro skip */
  const segMode = (type: string) => (type === 'scene' ? 'auto' : type === 'ads' ? s.skipAds : skipMode);
  const activeSeg = segments?.find((x) => x.type !== 'outro' && time >= x.start && time < x.end - 1);
  useEffect(() => {
    if (activeSeg && segMode(activeSeg.type) === 'auto' && v()) {
      v()!.currentTime = activeSeg.end;
      toast(activeSeg.type === 'scene' ? tr("Scène passée") : activeSeg.type === 'ads' ? tr("Publicité passée") : activeSeg.type === 'intro' ? tr("Générique d'ouverture passé") : tr("Résumé passé"), 'info');
    }
  }, [activeSeg, skipMode, s.skipAds]);

  /* ------------------------------------------- Générique de fin (par série) */
  const creditsDone = useRef(false);
  const inCredits = !!outro && time >= outro.start && time < outro.end - 1;
  useEffect(() => {
    if (!inCredits || !showPrefs.skipCredits || !next || homeTv || creditsDone.current || isLive) return;
    creditsDone.current = true;
    toast(tr("Générique passé"), 'info');
    goNext();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inCredits, showPrefs.skipCredits, next, goNext, isLive]);

  /* ------------------------------------------------------- Minuterie sommeil */
  useEffect(() => {
    if (typeof sleepAt !== 'number') return;
    const t = window.setInterval(() => {
      if (Date.now() >= sleepAt) {
        v()?.pause();
        setSleepAt(null);
        toast(tr("Minuterie : lecture mise en pause"), 'info');
      }
    }, 1000);
    return () => window.clearInterval(t);
  }, [sleepAt]);

  /* ---------------------------------------------------------- Commandes */
  const togglePlay = useCallback(() => {
    const el = v();
    if (!el) return;
    if (nativeEl && isLive && !shift.current?.loaded && !el.paused && el.readyState >= 3 && (el.duration || 0) < 90) return void pauseLive();
    if (nativeEl && isLive && (shiftBusy.current || (el.paused && shift.current && !shift.current.loaded) || (el.paused && held.current))) {
      held.current = false;
      return resumeLive.current();
    }
    if (el.paused) void el.play().catch(() => {});
    else el.pause();
  }, [isLive, nativeEl, pauseLive]);

  const seekTo = useCallback(
    (t: number) => {
      const el = v();
      if (!el || fixed) return;
      // Durée encore inconnue (NaN côté lecteur natif au démarrage) : on ne borne pas, sinon la cible devient 0
      const d = [el.duration, dur, stream.duration, item.duration].find((x): x is number => !!x && Number.isFinite(x) && x > 0);
      el.currentTime = Math.max(0, d ? Math.min(t, d - (isLive ? 6 : 0.5)) : t);
      setTime(el.currentTime);
    },
    [dur, isLive, fixed, stream.duration, item.duration],
  );

  const tapAcc = useRef<{ side: 'l' | 'r'; total: number; at: number } | null>(null);
  const seekBy = useCallback(
    (delta: number, side?: 'l' | 'r') => {
      const el = v();
      if (!el || fixed) return;
      seekTo(el.currentTime + delta);
      const sd = side ?? (delta < 0 ? 'l' : 'r');
      const acc = tapAcc.current && tapAcc.current.side === sd && Date.now() - tapAcc.current.at < 900 ? tapAcc.current.total + delta : delta;
      tapAcc.current = { side: sd, total: acc, at: Date.now() };
      setFlash({ id: Date.now(), side: sd, icon: delta < 0 ? 'replay' : 'forward', text: `${acc > 0 ? '+' : ''}${acc} s` });
    },
    [fixed, seekTo],
  );

  const setVol = (nv: number) => {
    if (nativeEl) {
      // Volume de l'appareil, comme ses touches
      nativeEl.volume = nv;
      if (nativeEl.muted) nativeEl.muted = false;
      return;
    }
    const el = v();
    if (!el) return;
    el.volume = Math.max(0, Math.min(1, nv));
    el.muted = false;
    setSetting('lastVolume', el.volume);
  };

  const toggleFs = useCallback(async () => {
    if (nativeEl) {
      // Pas de requestFullscreen : la WebView poserait un calque noir opaque devant la vidéo native
      nativeFs.current = !nativeFs.current;
      nativeEl.setFullscreen(nativeFs.current);
      setFs(nativeFs.current);
      return;
    }
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        (screen.orientation as unknown as { unlock?: () => void })?.unlock?.();
      } else {
        await wrap.current?.requestFullscreen({ navigationUI: 'hide' });
        if (v() && v()!.videoWidth > v()!.videoHeight) await (screen.orientation as unknown as { lock?: (o: string) => Promise<void> })?.lock?.('landscape').catch(() => {});
      }
    } catch {
      /* plein écran refusé */
    }
  }, []);

  const togglePip = useCallback(async () => {
    const el = v();
    if (!el) return;
    if (nativeEl) {
      void nativeEl.enterPip().catch(() => toast(tr("Picture-in-Picture indisponible"), 'err'));
      return;
    }
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await el.requestPictureInPicture();
    } catch {
      toast(tr("Picture-in-Picture indisponible"), 'err');
    }
  }, []);

  useEffect(() => {
    const onFs = () => !nativeEl && setFs(!!document.fullscreenElement);
    const el = v();
    const onPipIn = () => setPip(true);
    const onPipOut = () => setPip(false);
    document.addEventListener('fullscreenchange', onFs);
    el?.addEventListener('enterpictureinpicture', onPipIn);
    el?.addEventListener('leavepictureinpicture', onPipOut);
    nativeEl?.addEventListener('enterpictureinpicture', onPipIn);
    nativeEl?.addEventListener('leavepictureinpicture', onPipOut);
    // Plein écran automatique sur mobile
    if (Capacitor.isNativePlatform() || window.matchMedia('(pointer: coarse)').matches) void toggleFs();
    return () => {
      document.removeEventListener('fullscreenchange', onFs);
      el?.removeEventListener('enterpictureinpicture', onPipIn);
      el?.removeEventListener('leavepictureinpicture', onPipOut);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      (screen.orientation as unknown as { unlock?: () => void })?.unlock?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ------------------------------------------------------- Media Session */
  useEffect(() => {
    const ms = navigator.mediaSession;
    if (!ms) return;
    const art = item.thumb ?? item.backdrop ?? item.poster;
    ms.metadata = new MediaMetadata({ title: item.type === 'episode' ? `${epCode(item)} · ${item.title}` : item.title, artist: item.seriesTitle ?? '', album: '', artwork: art ? [{ src: art, sizes: '512x512' }] : [] });
    ms.setActionHandler('play', () => v()?.paused && togglePlay());
    ms.setActionHandler('pause', () => !v()?.paused && togglePlay());
    ms.setActionHandler('seekbackward', () => seekBy(-s.seekStep));
    ms.setActionHandler('seekforward', () => seekBy(s.seekStep));
    ms.setActionHandler('seekto', (d) => d.seekTime !== undefined && seekTo(d.seekTime));
    ms.setActionHandler('nexttrack', next ? goNext : isLive ? () => zap(1) : null);
    ms.setActionHandler('previoustrack', isLive ? () => zap(-1) : null);
    return () => {
      for (const a of ['play', 'pause', 'seekbackward', 'seekforward', 'seekto', 'nexttrack', 'previoustrack'] as MediaSessionAction[]) {
        try {
          ms.setActionHandler(a, null);
        } catch {
          /* non supporté */
        }
      }
    };
  }, [goNext, isLive, item, next, s.seekStep, seekBy, seekTo, togglePlay, zap]);

  /** Sous-titres dans la langue à apprendre : ceux à l'écran, sinon les premiers dans une autre langue que la sienne */
  const learnFrom = () => {
    const ok = subs.filter((x) => x.burn === undefined && !x.from && (x.cues || x.url) && !/forc/i.test(x.label));
    return ok.includes(subs[subIdx]) ? subs[subIdx] : ok.find((x) => x.language && langCode(x.language) !== langCode(appLang)) ?? ok[0];
  };
  /** Vrai : reprendre la lecture en fermant la fenêtre */
  const learnPause = useRef(false);
  const learn = () => {
    const el = v();
    learnPause.current = !!el && !el.paused;
    el?.pause();
    setSheet('learn');
  };
  useEffect(() => {
    if (sheet === 'learn' || !learnPause.current) return;
    learnPause.current = false;
    void v()?.play().catch(() => {});
  }, [sheet]);

  /** Commandes à la voix (voir lib/voice) */
  const voiceDo = useRef<(c: VoiceCmd) => void>(() => {});
  voiceDo.current = (c) => {
    const el = v();
    if (!el) return;
    if (c.do === 'pause') spokePause.current = true;
    if (c.do === 'pause' || c.do === 'resume') return void (el.paused === (c.do === 'resume') && togglePlay());
    if (c.do === 'seek') return seekBy(c.by);
    if (c.do === 'jump') return seekTo(c.to);
    if (c.do === 'next') return isLive ? zap(1) : next ? goNext() : toast(tr("Rien à suivre"), 'info');
    if (c.do === 'subs') {
      if (c.lang === 'off') return chooseSub(-1);
      const fit = subs.map((x, i) => ({ x, i })).filter(({ x }) => !c.lang || langCode(x.language) === c.lang);
      const pick = fit.find(({ x }) => !/forc/i.test(x.label)) ?? fit[0];
      if (!pick) return toast(tr("Pas de sous-titres dans cette langue"), 'info');
      chooseSub(pick.i);
      return toast(tr("Sous-titres : {0}", [pick.x.label]), 'ok');
    }
    if (c.do === 'audio') {
      const i = audioOptions.findIndex((_, n) => langCode(audioLangOf(n)) === c.lang);
      if (i < 0) return toast(tr("Pas de piste audio dans cette langue"), 'info');
      chooseAudio(i);
    }
  };
  useEffect(() => {
    const on = (e: Event) => voiceDo.current((e as CustomEvent<VoiceCmd>).detail);
    window.addEventListener('umh-voice', on);
    return () => window.removeEventListener('umh-voice', on);
  }, []);
  const [canTalk, setCanTalk] = useState(false);
  useEffect(() => void voiceReady().then(setCanTalk), []);
  const talk = () => {
    setSheet(null);
    const el = v();
    const was = !!el && !el.paused;
    if (was) el.pause();
    void listenAndRun().finally(() => {
      // « Pause » dite à la voix : on reste en pause
      if (was && !spokePause.current && v()?.paused) void v()!.play().catch(() => {});
      spokePause.current = false;
    });
  };
  const spokePause = useRef(false);

  /** Programme en cours repris depuis son début (chaînes avec replay) */
  const startOver = async () => {
    try {
      const now = Date.now();
      const g = await tvGuide(item.provider, [item.id], now - 6 * 3600_000, now);
      const p = g[item.id]?.find((x) => x.start <= now && x.stop > now);
      if (!p?.replay) throw new Error(tr("Le guide ne dit pas quand ce programme a commencé"));
      navigate(routes.play(p.replay, '&start=0'), true);
    } catch (e) {
      toast((e as Error).message, 'err');
    }
  };

  /* ------------------------------------------------------ Moments (signets) */
  const keepMoment = useCallback(() => {
    const el = v();
    if (!el || isLive) return;
    const m = addMoment(item, el.currentTime);
    toast(tr("Moment gardé à {0}", [fmtClock(m.t)]), 'ok', { label: tr("Partager"), run: () => void shareMoment(m).then((r) => r === 'copied' && toast(tr("Copié"), 'ok')) });
  }, [isLive, item]);

  /* ------------------------------------------------ Image, extrait, passage en boucle */
  const fileName = () => `${item.seriesTitle ? `${item.seriesTitle} ` : ''}${item.title} ${fmtClock(v()?.currentTime ?? 0)}`.replace(/[^\p{L}\p{N} _.-]+/gu, '-').slice(0, 90);
  const saved = (r: { uri: string }, mime: string, msg: string) => toast(msg, 'ok', { label: tr("Partager"), run: () => void Downloads.shareFile({ uri: r.uri, mime, title: item.title }).catch((e: Error) => toast(e.message, 'err')) });
  const takePicture = () => {
    setSheet(null);
    NativePlayer.snapshot({ name: fileName() })
      .then((r) => saved(r, 'image/jpeg', tr("Image enregistrée dans la galerie")))
      .catch((e: Error) => toast(e.message, 'err'));
  };
  const clipping = useRef(false);
  const takeClip = (from: number, to: number) => {
    setSheet(null);
    if (clipping.current) return toast(tr("Un extrait est déjà en préparation"), 'info');
    clipping.current = true;
    toast(tr("Préparation de l'extrait… tu peux continuer à regarder"), 'info');
    NativePlayer.clip({ url: stream.url!, kind: stream.kind, headers: stream.extra?.headers as Record<string, string> | undefined, startMs: Math.round(Math.max(0, from) * 1000), endMs: Math.round(to * 1000), name: fileName() })
      .then((r) => saved(r, 'video/mp4', tr("Extrait enregistré dans la galerie")))
      .catch((e: Error) => toast(tr("Extrait impossible : {0}", [readableError(e.message)]), 'err'))
      .finally(() => {
        clipping.current = false;
      });
  };
  const [loop, setLoop] = useState<{ a: number; b?: number } | null>(null);
  useEffect(() => {
    const el = v();
    if (!el || loop?.b === undefined) return;
    const b = loop.b;
    const back = () => {
      if (el.currentTime >= b || el.currentTime < loop.a - 3) el.currentTime = loop.a;
    };
    el.addEventListener('timeupdate', back);
    return () => el.removeEventListener('timeupdate', back);
  }, [loop]);
  const endLoop = () => {
    const b = v()?.currentTime ?? 0;
    if (!loop || b < loop.a + 1) return toast(tr("La fin doit être après le début du passage"), 'info');
    setLoop({ a: loop.a, b });
  };

  // Zoom sans bandes noires : les bandes sont mesurées dans l'image, puis revérifiées (certains films changent de format)
  useEffect(() => {
    if (!nativeEl || aspect !== 'crop' || pip) {
      if (nativeEl) void NativePlayer.setZoom({ zoom: 1 }).catch(() => {});
      return;
    }
    let seen = { vertical: 0, horizontal: 0 };
    let sure = 0;
    const apply = () => {
      const r = wrap.current?.getBoundingClientRect();
      if (sure && r) void NativePlayer.setZoom({ zoom: cropZoom({ w: r.width, h: r.height }, { w: nativeEl.videoWidth, h: nativeEl.videoHeight }, seen) }).catch(() => {});
    };
    const measure = async () => {
      if (nativeEl.paused && sure) return;
      const m = await NativePlayer.measureBars().catch(() => null);
      if (!m?.sure) return;
      sure++;
      // Une scène sombre cache une partie de l'image : seule la plus grande image vue fait foi
      seen = { vertical: Math.max(seen.vertical, m.vertical), horizontal: Math.max(seen.horizontal, m.horizontal) };
      apply();
    };
    void measure();
    const t = window.setInterval(() => void measure(), 5000);
    window.addEventListener('resize', apply);
    return () => {
      window.clearInterval(t);
      window.removeEventListener('resize', apply);
    };
  }, [nativeEl, aspect, pip, item.id]);

  /* --------------------------------------------------------------- Clavier */
  const inPlayer = () => {
    const a = document.activeElement as HTMLElement | null;
    return !!a && a !== document.body && !!a.closest('.player');
  };
  const focusMain = () => window.setTimeout(() => document.querySelector<HTMLElement>('.player .p-big:not(.sm)')?.focus({ preventScroll: true }), 30);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (sheet || showChannels) {
        if (e.key === 'Escape' || e.key === 'Backspace') {
          setShowChannels(false);
        }
        return;
      }
      // Message d'erreur : les flèches vont d'un bouton à l'autre (haut / bas changent toujours de chaîne en direct)
      if (error) {
        const dir = ({ ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' } as Record<string, 'left' | 'right' | 'up' | 'down'>)[e.key];
        if (dir) {
          e.preventDefault();
          if (isLive && (dir === 'up' || dir === 'down')) zap(dir === 'up' ? -1 : 1);
          else moveFocus(dir);
        } else if (e.key === 'ChannelUp' || e.key === 'ChannelDown') zap(e.key === 'ChannelUp' ? -1 : 1);
        else if (e.key === 'Escape' || e.key === 'Backspace' || e.key === 'GoBack') {
          e.preventDefault();
          onExit();
        }
        return;
      }
      const el = v();
      // Focus sur la carte « À suivre » : OK active le bouton choisi, gauche / droite passent de Lire à Annuler
      const inUpNext = !!(document.activeElement as HTMLElement | null)?.closest('.p-upnext');
      if (inUpNext && e.key === 'Enter') return;
      if (inUpNext && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        e.preventDefault();
        moveFocus(e.key === 'ArrowLeft' ? 'left' : 'right');
        return;
      }
      switch (e.key) {
        case ' ':
        case 'k':
        case 'MediaPlayPause':
          e.preventDefault();
          togglePlay();
          break;
        case 'MediaPlay':
          e.preventDefault();
          if (el?.paused) togglePlay();
          break;
        case 'MediaPause':
          e.preventDefault();
          if (el && !el.paused) togglePlay();
          break;
        case 'MediaFastForward':
          e.preventDefault();
          seekBy(s.seekStep);
          break;
        case 'MediaRewind':
          e.preventDefault();
          seekBy(-s.seekStep);
          break;
        case 'j':
          e.preventDefault();
          seekBy(-10);
          break;
        case 'l':
          e.preventDefault();
          seekBy(10);
          break;
        case 'Enter':
          if (!ui || !inPlayer()) {
            e.preventDefault();
            // Carte « À suivre » affichée : OK lance l'épisode suivant
            const upnext = document.querySelector<HTMLButtonElement>('.player .p-upnext .btn-primary');
            if (upnext) {
              upnext.click();
              return;
            }
            // « Passer l'intro » affiché : OK le déclenche directement, comme sur les lecteurs de salon
            const skip = document.querySelector<HTMLButtonElement>('.player .p-skip');
            if (skip && !ui) {
              skip.click();
              return;
            }
            // Commandes cachées : OK les affiche et place le focus sur Lecture / Pause
            poke();
            focusMain();
            return;
          }
          poke();
          return;
        case 'ArrowLeft':
        case 'ArrowRight':
        case 'ArrowUp':
        case 'ArrowDown': {
          // Télécommande : commandes cachées → gauche / droite avancent ou reculent, haut / bas les affichent
          // (ou changent de chaîne en direct) ; commandes affichées → les flèches passent d'un bouton à l'autre
          e.preventDefault();
          document.body.classList.add('tv-nav');
          const dir = ({ ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' } as const)[e.key];
          const horiz = dir === 'left' || dir === 'right';
          const onSeek = (document.activeElement as HTMLElement | null)?.classList.contains('seek');
          if (!ui || !inPlayer()) {
            if (horiz && !fixed) seekBy(dir === 'left' ? -s.seekStep : s.seekStep);
            else if (isLive && !ui) zap(dir === 'up' ? -1 : 1);
            else {
              poke();
              focusMain();
              return;
            }
            break;
          }
          if (onSeek && horiz) {
            seekBy(dir === 'left' ? -s.seekStep : s.seekStep);
            break;
          }
          moveFocus(dir);
          break;
        }
        case 'ChannelUp':
          zap(-1);
          break;
        case 'ChannelDown':
          zap(1);
          break;
        case 'f':
          void toggleFs();
          break;
        case 'm':
          if (el) el.muted = !el.muted;
          break;
        case 'c':
          setSubIdx((i) => (i + 1 >= subs.length ? -1 : i + 1));
          break;
        case 'n':
        case 'MediaTrackNext':
          goNext();
          break;
        case 'p':
          void togglePip();
          break;
        case 'i':
          setShowStats((x) => !x);
          break;
        case 'b':
          keepMoment();
          break;
        case '0':
        case '1':
        case '2':
        case '3':
        case '4':
        case '5':
        case '6':
        case '7':
        case '8':
        case '9': {
          // Touches chiffrées de la télécommande : numéro de chaîne en direct, sinon 3 → 30 % de la vidéo
          if (isLive) {
            setDigits((x) => (x + e.key).slice(0, 4));
            return;
          }
          if (!dur) return;
          const n = parseInt(e.key, 10);
          seekTo((dur * n) / 10);
          setFlash({ id: Date.now(), side: 'c', icon: 'forward', text: `${n * 10} % · ${fmtClock((dur * n) / 10)}` });
          break;
        }
        case 'Escape':
        case 'Backspace':
        case 'GoBack':
          e.preventDefault();
          if (ui) onExit();
          else setUi(true);
          return;
        default:
          return;
      }
      poke();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dur, error, fixed, goNext, isLive, keepMoment, onExit, poke, s.seekStep, seekBy, seekTo, sheet, showChannels, subs.length, togglePip, togglePlay, toggleFs, ui, zap]);

  // Télécommande : « Réessayer » est prêt dès que le message s'affiche
  useEffect(() => {
    if (error) document.querySelector<HTMLElement>('.player .p-error button')?.focus({ preventScroll: true });
  }, [error]);

  /* --------------------------------------------------------------- Gestes */
  const lastTap = useRef<{ t: number; x: number } | null>(null);
  const tapTimer = useRef<number | undefined>(undefined);

  /** Les feuilles (portails) remontent leurs événements React jusqu'ici : on les ignore. */
  const isControl = (e: React.PointerEvent) => {
    const t = e.target as HTMLElement;
    return !wrap.current?.contains(t) || !!t.closest('.p-ui, .p-recap, .sheet, .scrim, .p-panel, button, input, label, a, [role="slider"]');
  };

  const onDown = (e: React.PointerEvent) => {
    if (isControl(e)) {
      poke();
      return;
    }
    if (locked) {
      poke();
      return;
    }
    const el = v();
    g.current = { x: e.clientX, y: e.clientY, t: Date.now(), vol: el?.volume ?? 1, br: brightness, time: el?.currentTime ?? 0, mode: 'none', moved: false };
    g.current.longTimer = window.setTimeout(() => {
      if (s.gestureHold && g.current && !g.current.moved && el && !el.paused && !isLive && !syncStore.get().group) {
        setTempFast(true);
        el.playbackRate = s.gestureHold;
      }
    }, 550);
  };

  const onMove = (e: React.PointerEvent) => {
    const st = g.current;
    if (!st || locked) return;
    const dx = e.clientX - st.x;
    const dy = e.clientY - st.y;
    const w = wrap.current?.clientWidth ?? 1;
    const h = wrap.current?.clientHeight ?? 1;
    if (!st.moved && Math.hypot(dx, dy) > 14) {
      st.moved = true;
      window.clearTimeout(st.longTimer);
      if (Math.abs(dx) > Math.abs(dy)) st.mode = fixed || !s.gestureSwipe ? 'none' : 'seek';
      else st.mode = st.x > w / 2 ? s.gestureRight : s.gestureLeft;
    }
    if (st.mode === 'seek' && dur) {
      const target = Math.max(0, Math.min(dur, st.time + (dx / w) * Math.min(dur, 600)));
      setGesture({ icon: dx > 0 ? 'forward' : 'replay', text: `${fmtClock(target)}  (${dx > 0 ? '+' : '−'}${fmtClock(Math.abs(target - st.time))})`, pct: target / dur });
    } else if (st.mode === 'vol') {
      const nv = Math.max(0, Math.min(1, st.vol - dy / (h * 0.6)));
      setVol(nv);
      setGesture({ icon: nv === 0 ? 'volume-x' : 'volume', text: `${Math.round(nv * 100)} %`, pct: nv });
    } else if (st.mode === 'br') {
      const nb = Math.max(0.25, Math.min(1.6, st.br - dy / (h * 0.6)));
      brightnessTouched.current = true;
      setBrightness(nb);
      setGesture({ icon: 'sun', text: `${Math.round(nb * 100)} %`, pct: (nb - 0.25) / 1.35 });
    }
  };

  const onUp = (e: React.PointerEvent) => {
    const st = g.current;
    g.current = null;
    if (!st || isControl(e)) {
      setGesture(null);
      return;
    }
    window.clearTimeout(st.longTimer);
    if (tempFast) {
      setTempFast(false);
      if (v()) v()!.playbackRate = rate;
      return;
    }
    if (st.mode === 'seek' && dur) {
      const w = wrap.current?.clientWidth ?? 1;
      seekTo(st.time + ((e.clientX - st.x) / w) * Math.min(dur, 600));
    }
    setGesture(null);
    if (st.moved) return;
    const w = wrap.current?.clientWidth ?? 1;
    const now = Date.now();
    const side: 'l' | 'r' | 'c' = e.clientX < w * 0.35 ? 'l' : e.clientX > w * 0.65 ? 'r' : 'c';
    if (lastTap.current && now - lastTap.current.t < 300 && side !== 'c') {
      window.clearTimeout(tapTimer.current);
      seekBy(side === 'l' ? -s.seekStep : s.seekStep, side);
      lastTap.current = { t: now, x: e.clientX };
      return;
    }
    if (lastTap.current && now - lastTap.current.t < 300 && side === 'c') {
      window.clearTimeout(tapTimer.current);
      lastTap.current = null;
      if (s.gestureCenter === 'pause') togglePlay();
      else if (s.gestureCenter === 'zoom') setAspect((a) => (a === 'contain' ? 'cover' : 'contain'));
      else if (s.gestureCenter === 'fs') void toggleFs();
      return;
    }
    lastTap.current = { t: now, x: e.clientX };
    window.clearTimeout(tapTimer.current);
    tapTimer.current = window.setTimeout(() => {
      if (e.pointerType === 'mouse') {
        togglePlay();
        poke();
      } else if (ui && !v()?.paused) {
        window.clearTimeout(hideTimer.current);
        setUi(false);
      } else poke();
    }, 260);
  };

  /* --------------------------------------------------------- Barre de temps */
  const seekRef = useRef<HTMLDivElement>(null);
  const pctAt = (clientX: number) => {
    const r = seekRef.current!.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - r.left) / r.width));
  };
  const chapterAt = (t: number) => {
    const ch = stream.chapters;
    if (!ch?.length) return undefined;
    let cur = ch[0];
    for (const c of ch) if (c.start <= t) cur = c;
    return cur.title;
  };

  /* -------------------------------------------------------------- Stats */
  const stats = useMemo(() => {
    if (!showStats) return null;
    const el = v();
    const q = el?.getVideoPlaybackQuality?.();
    const host = (() => {
      try {
        return new URL(stream.url ?? '').host;
      } catch {
        return '?';
      }
    })();
    return [
      tr("Résolution : {0}×{1}", [el?.videoWidth, el?.videoHeight]),
      tr("Méthode : {0}{1}{2}", [nativeEl ? `ExoPlayer natif (${nativeEl.firstFrame ? tr("image OK") : tr("pas d’image")}${nativeEl.seekable ? '' : tr(", sans index")}, ${nativeEl.events} évts) · ` : '', String(stream.extra?.playMethod ?? (hls.current ? 'HLS' : mpeg.current ? 'MPEG-TS' : tr("Direct"))), usedFallback.current ? ' (repli)' : '']),
      ...(nativeEl ? [tr("Flux natif : {0} / {1}", [nativeEl.tracks.videoCodec ?? '?', nativeEl.tracks.audioCodec ?? '?'])] : []),
      tr("Conteneur : {0}", [String(stream.extra?.container ?? item.mediaInfo?.container ?? '?')]),
      tr("Codecs : {0} / {1}", [item.mediaInfo?.videoCodec ?? '?', item.mediaInfo?.audioCodec ?? '?']),
      tr("Tampon : {0} s", [Math.max(0, buffered - time).toFixed(1)]),
      tr("Images perdues : {0} / {1}", [q?.droppedVideoFrames ?? 0, q?.totalVideoFrames ?? 0]),
      tr("Niveau HLS : {0}{1}", [level < 0 ? 'auto' : level, hls.current ? ` (${hls.current.currentLevel})` : '']),
      tr("Serveur : {0}", [host]),
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showStats, time]);

  // Chaîne ou fichier sans fiche : les pistes que le lecteur a trouvées lui-même
  const found = nativeEl && !stream.audioTracks.length ? fileAudio : [];
  const audioOptions = found.length ? found.map((a, i) => ({ id: String(i), label: trackName(a, i), language: a.language })) : nativeEl ? stream.audioTracks : hlsAudio.length > 1 ? hlsAudio.map((a, i) => ({ id: String(i), label: a.name || a.lang || tr("Piste {0}", [i + 1]) })) : stream.audioTracks;
  const recHere = useRecordsHere(item.id);
  const curAudioId = found.length ? String(Math.max(0, found.findIndex((a) => a.selected))) : nativeEl && stream.audioTracks[nativeAudio] ? stream.audioTracks[nativeAudio].id : hlsAudio.length > 1 ? String(hlsAudioIdx) : String(streamOpts.audioIndex ?? stream.audioTracks.find((a) => a.default)?.id ?? stream.audioTracks[0]?.id);
  const audioLangOf = (i: number) => (nativeEl ? (audioOptions[i] as { language?: string })?.language : hlsAudio.length > 1 ? hlsAudio[i]?.lang : stream.audioTracks.find((t) => t.id === audioOptions[i]?.id)?.language);
  const chooseAudio = (i: number) => {
    const a = audioOptions[i];
    if (sKey) setShowPrefs(item, { audioLang: langCode(audioLangOf(i)) || undefined, audioLabel: a.label });
    if (nativeEl && (streamOpts.native || found.length)) {
      nativeEl.selectTrack('audio', i);
      setNativeAudio(i);
      toast(tr("Piste audio : {0}", [a.label]), 'ok');
    } else if (hlsAudio.length > 1 && hls.current) {
      hls.current.audioTrack = i;
      setHlsAudioIdx(i);
    } else void reload({ audioIndex: parseInt(a.id, 10) }, tr("Piste audio : {0}", [a.label]));
  };
  const qualityLabel = level >= 0 && levels[level]?.height ? `${levels[level].height}p` : streamOpts.maxBitrate ? stream.qualities.find((q) => q.bitrate === streamOpts.maxBitrate)?.label ?? tr("Personnalisée") : tr("Auto");
  const allStreams = (stream.extra?.allStreams as { index: number; label: string; url: string }[] | undefined) ?? [];
  const shownTime = seekDrag !== null ? seekDrag * dur : time;
  const pct = dur ? (shownTime / dur) * 100 : 0;
  const sleepLabel = sleepAt === 'end' ? tr("Fin de l'épisode") : typeof sleepAt === 'number' ? `${Math.max(1, Math.round((sleepAt - Date.now()) / 60000))} min` : tr("Désactivée");

  const subStyle = {
    ['--sub-size' as string]: String(s.subSize),
    ['--sub-color' as string]: s.subColor,
    ['--sub-bg' as string]: String(s.subBg),
    ['--sub-weight' as string]: s.subBold ? '800' : '600',
  };

  return (
    <div
      ref={wrap}
      className={`player ${nativeEl ? 'native' : ''} ${ui || sheet ? '' : 'ui-hidden'} ${pip && nativeEl ? 'in-pip' : ''}`}
      style={subStyle}
      onPointerDown={onDown}
      onPointerMove={(e) => {
        if (!wrap.current?.contains(e.target as Node)) return;
        onMove(e);
        if (e.pointerType === 'mouse') poke();
      }}
      onPointerUp={onUp}
      onPointerCancel={() => {
        g.current = null;
        setGesture(null);
      }}
    >
      {/* En plein écran, seul le lecteur est affiché : il porte ses propres notifications */}
      {(fs || nativeEl) && <Toasts />}
      {nativeCues && <NativeCues el={getMedia} cues={nativeCues} delay={subDelay} bottom={s.subBottom} onTap={s.tapSubs && !locked && learnFrom() ? learn : undefined} />}
      {cues2 && <NativeCues el={getMedia} cues={cues2} delay={subDelay} top />}
      {!nativeEl && <video ref={video} playsInline crossOrigin={stream.url?.startsWith('blob:') ? undefined : 'anonymous'} className={aspect === 'cover' ? 'fit-cover' : aspect === 'fill' ? 'fit-fill' : ''} style={{ filter: brightness !== 1 || !isPlain(pic) ? `brightness(${brightness * (1 + (pic.brightness ?? 0) * 0.5)}) contrast(${1 + (pic.contrast ?? 0) * 0.5}) saturate(${1 + (pic.saturation ?? 0)})` : undefined }} />}

      {flash && (
        <div key={flash.id} className={`p-flash ${flash.side}`}>
          <div className="ring"><Icon name={flash.icon} size={30} /></div>
          {flash.text}
        </div>
      )}
      {gesture && (
        <div className="p-gesture">
          <Icon name={gesture.icon} size={20} />
          {gesture.pct !== undefined && <div className="bar"><div style={{ width: `${gesture.pct * 100}%` }} /></div>}
          <span>{gesture.text}</span>
        </div>
      )}
      {sync.group && sync.waiting && !error && <div className="p-gesture p-wait"><Icon name="users" size={18} /> {tr("En attente des autres…")}</div>}
      {digits && <div className="p-gesture p-digits">{digits}</div>}
      {tempFast && <div className="p-gesture"><Icon name="forward" size={18} /> {tr("Vitesse ×{0}", [String(s.gestureHold).replace('.', ',')])}</div>}
      {loop && !locked && (
        <div className="p-loop p-ui">
          <Icon name="repeat" size={16} />
          <span>{fmtClock(loop.a)} – {loop.b !== undefined ? fmtClock(loop.b) : '…'}</span>
          {loop.b === undefined && <button className="btn btn-primary btn-sm" onClick={endLoop}>{tr("Fin du passage ici")}</button>}
          <button className="icon-btn" aria-label={tr("Arrêter la boucle")} onClick={() => setLoop(null)}><Icon name="x" size={16} /></button>
        </div>
      )}
      {stats && <div className="p-stats">{stats.map((l) => <div key={l}>{l}</div>)}</div>}

      {loading && !error && (
        <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', zIndex: 4, pointerEvents: 'none' }}>
          <div className="spinner" style={{ width: 56, height: 56 }} />
        </div>
      )}

      {!before && activeSeg && segMode(activeSeg.type) !== 'off' && !locked && (
        <button className="p-skip p-ui" onClick={() => seekTo(activeSeg.end)}>
          <Icon name="skip-intro" size={20} /> {activeSeg.type === 'ads' ? tr("Passer la publicité") : activeSeg.type === 'intro' ? tr("Passer l'intro") : tr("Passer le résumé")}
        </button>
      )}

      {bedtimeStore.get()?.ref === item.id && dur > 0 && dur - time < 180 && <div className="p-dusk" style={{ opacity: Math.min(0.6, ((180 - (dur - time)) / 180) * 0.6) }} />}
      {before && !locked && (
        <div className="p-before p-ui">
          {before.movie && <button className="btn btn-glass btn-sm" onClick={before.movie}>{tr("Passer au film")}</button>}
          <button className="btn btn-primary btn-sm" onClick={before.skip}><Icon name="skip-fwd" size={16} /> {before.label}</button>
        </div>
      )}
      {!playing && !loading && !error && !sheet && !still && !locked && started.current && !isLive && !before && (item.type === 'movie' || item.type === 'episode') && !item.extra?.trailer && (
        <button className="p-pill p-who p-ui" onClick={() => setSheet('cast')}><Icon name="user" size={16} /> {tr("C'est qui ?")}</button>
      )}

      {recap && !error && (
        <div className="p-recap" role="note">
          <div className="k">{tr("Précédemment")} · {epCode(recap)}</div>
          <div className="t">{recap.title}</div>
          <p>{recap.overview}</p>
          <button className="btn btn-glass btn-sm" onClick={() => setRecap(null)}>{tr("Masquer")}</button>
        </div>
      )}

      {still && (
        <div className="p-still" role="dialog" aria-label={tr("Tu regardes toujours ?")}>
          <div className="t">{tr("Tu regardes toujours ?")}</div>
          <div className="s">{next ? (next.type === 'episode' ? `${epCode(next)} · ${next.title}` : next.title) : item.title}</div>
          <div className="a">
            <button className="btn btn-primary" autoFocus onClick={() => { setStill(false); if (next) goNext(); else void v()?.play(); }}><Icon name="play" size={18} /> {tr("Continuer")}</button>
            <button className="btn btn-glass" onClick={() => { setStill(false); onExit(); }}>{tr("Arrêter")}</button>
          </div>
        </div>
      )}

      {showUpNext && next && (
        <div className="p-upnext p-ui">
          <div className="img">
            <Img src={next.thumb ?? next.backdrop ?? next.poster} />
            {countdown !== null && (
              <div className="ring-wrap">
                <svg width="64" height="64" viewBox="0 0 64 64">
                  <circle cx="32" cy="32" r="28" stroke="rgba(255,255,255,.25)" strokeWidth="4" fill="none" />
                  <circle cx="32" cy="32" r="28" stroke="#fff" strokeWidth="4" fill="none" strokeDasharray={`${(countdown / s.autoplayCountdown) * 176} 176`} transform="rotate(-90 32 32)" strokeLinecap="round" style={{ transition: 'stroke-dasharray 1s linear' }} />
                  <text x="32" y="38" textAnchor="middle" fill="#fff" fontSize="18" fontWeight="800">{countdown}</text>
                </svg>
              </div>
            )}
          </div>
          <div className="b">
            <div className="k">{tr("À suivre")}</div>
            <div className="t">{next.type === 'episode' ? `${epCode(next)} · ${next.title}` : next.title}</div>
            <div className="a">
              <button className="btn btn-primary btn-sm" onClick={goNext}><Icon name="play" size={16} /> {tr("Lire")}</button>
              <button className="btn btn-glass btn-sm" onClick={() => { setUpNextDismissed(true); setCountdown(null); }}>{tr("Annuler")}</button>
            </div>
          </div>
        </div>
      )}

      {error && rescue && (
        <div className="p-rescue" role="status">
          <div className="spinner" />
          <p>{rescue}</p>
          <button className="btn btn-glass btn-sm" onClick={onExit}>{tr("Retour")}</button>
        </div>
      )}
      {error && !rescue && (
        <div className="p-error p-ui">
          <div className="box">
            <Icon name="alert" size={40} />
            <h3>{tr("Lecture impossible")}</h3>
            <p>{error}</p>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
              <button className="btn btn-primary btn-sm" onClick={() => void attach(stream.url!, stream.kind, time, !!stream.extra?.mpegts)}><Icon name="refresh" size={16} /> {tr("Réessayer")}</button>
              {(stream.fallback || stream.qualities.length > 0) && (
                <button className="btn btn-glass btn-sm" onClick={() => (stream.fallback ? void attach(stream.fallback.url, stream.fallback.kind, time) : void reload({ transcode: true }, tr("Transcodage activé")))}>
                  <Icon name="zap" size={16} /> {tr("Forcer le transcodage")}
                </button>
              )}
              {castAvailable() && <button className="btn btn-glass btn-sm" onClick={openCast}><Icon name="cast" size={16} /> {tr("Lire sur un autre appareil")}</button>}
              <button className="btn btn-glass btn-sm" onClick={onExit}>{tr("Retour")}</button>
            </div>
          </div>
        </div>
      )}

      {showChannels && (
        <div className="p-channels p-ui">
          <div className="sheet-title" style={{ color: '#fff' }}>{tr("Chaînes")}</div>
          {channels.map((c) => (
            <button key={c.id} className={`list-item ${c === me ? 'playing' : ''}`} style={{ margin: 0, width: '100%' }} onClick={() => navigate(routes.play(c.id), true)}>
              <div className="list-thumb" style={{ width: 52, height: 38, background: 'rgba(255,255,255,.08)' }}><Img src={c.poster} fallback={<Icon name="live" size={18} />} /></div>
              <div className="list-body">
                <div className="list-title" style={{ color: c === me ? 'var(--accent-2)' : '#fff' }}>{c.channelNumber ? `${c.channelNumber}. ` : ''}{c.title}</div>
                {typeof c.extra?.nowTitle === 'string' && <div className="list-sub">{c.extra.nowTitle as string}</div>}
              </div>
            </button>
          ))}
        </div>
      )}

      {locked ? (
        <div className="p-layer">
          <button className="p-pill p-locked p-ui" onClick={() => { setLocked(false); poke(); }}>
            <Icon name="unlock" size={18} /> {tr("Déverrouiller")}
          </button>
        </div>
      ) : (
        <div className="p-layer">
          <div className="p-top p-ui">
            <button className="pbtn" onClick={onExit} aria-label={tr("Retour")}><Icon name="arrow-left" size={24} /></button>
            <div className="p-titles">
              <div className="p-title">{title}</div>
              {subtitle && <div className="p-subtitle">{subtitle}</div>}
            </div>
            {sleepAt !== null && <span className="sleep-badge"><Icon name="moon" size={11} /> {sleepLabel}</span>}
            {castAvailable() && !item.extra?.trailer && <button className="pbtn" onClick={openCast} aria-label={tr("Lire sur un autre appareil")}><Icon name="cast" size={22} /></button>}
            {canTogether && <button className={`pbtn ${sync.group ? 'on' : ''}`} onClick={() => showTogether({ item, source: item.provider, container: wrap.current })} aria-label={tr("Regarder à plusieurs")}><Icon name="users" size={22} />{sync.group && <span className="p-count">{sync.group.participants.length}</span>}</button>}
            {!onTv && <button className="pbtn" onClick={() => setLocked(true)} aria-label={tr("Verrouiller l'écran")}><Icon name="lock" size={21} /></button>}
            <button className="pbtn" onClick={() => setSheet('settings')} aria-label={tr("Réglages de lecture")}><Icon name="settings" size={22} /></button>
          </div>

          <div className="p-center p-ui">
            {fixed ? (
              <button className="p-big sm" onClick={() => zap(-1)} aria-label={tr("Chaîne précédente")}><Icon name="chevron-up" size={30} /></button>
            ) : (
              <button className="p-big sm" onClick={() => seekBy(-s.seekStep)} aria-label={tr("Reculer de {0} s", [s.seekStep])}><Icon name="replay" size={28} /></button>
            )}
            <button className="p-big" onClick={togglePlay} aria-label={playing ? tr("Pause") : tr("Lecture")}>
              <Icon name={playing ? 'pause' : 'play'} size={36} />
            </button>
            {fixed ? (
              <button className="p-big sm" onClick={() => zap(1)} aria-label={tr("Chaîne suivante")}><Icon name="chevron-down" size={30} /></button>
            ) : (
              <button className="p-big sm" onClick={() => seekBy(s.seekStep)} aria-label={tr("Avancer de {0} s", [s.seekStep])}><Icon name="forward" size={28} /></button>
            )}
          </div>

          <div className="p-bottom p-ui">
            {!fixed ? (
              <div className="p-timeline">
                {movable ? <button className={`badge live ${behind > 25 ? 'late' : ''}`} style={{ height: 24 }} onClick={goLive} aria-label={tr("Revenir au direct")}>{tr("EN DIRECT")}</button> : <span className="t">{fmtClock(shownTime)}</span>}
                <div
                  ref={seekRef}
                  className={`seek ${seekDrag !== null ? 'drag' : ''}`}
                  tabIndex={0}
                  role="slider"
                  aria-valuemin={0}
                  aria-valuemax={Math.round(dur)}
                  aria-valuenow={Math.round(time)}
                  aria-label={tr("Position")}
                  onPointerDown={(e) => {
                    if (!dur) return;
                    e.stopPropagation();
                    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                    setSeekDrag(pctAt(e.clientX));
                    if (seekRef.current) setSeekHover({ x: e.clientX - seekRef.current.getBoundingClientRect().left, t: pctAt(e.clientX) * dur });
                  }}
                  onPointerMove={(e) => {
                    if (!dur || !seekRef.current) return;
                    const p = pctAt(e.clientX);
                    if (seekDrag !== null) setSeekDrag(p);
                    const r = seekRef.current.getBoundingClientRect();
                    setSeekHover({ x: e.clientX - r.left, t: p * dur });
                  }}
                  onPointerUp={(e) => {
                    e.stopPropagation();
                    if (seekDrag !== null) seekTo(seekDrag * dur);
                    setSeekDrag(null);
                    setSeekHover(null);
                    poke();
                  }}
                  onPointerLeave={() => seekDrag === null && setSeekHover(null)}
                >
                  <div className="seek-track">
                    <div className="seek-buf" style={{ width: `${dur ? (buffered / dur) * 100 : 0}%` }} />
                    {segments?.map((sg, i) => <div key={i} className="seek-seg" style={{ left: `${(sg.start / dur) * 100}%`, width: `${((sg.end - sg.start) / dur) * 100}%` }} />)}
                    <div className="seek-fill" style={{ width: `${pct}%` }} />
                    {dur > 0 && stream.chapters?.map((c, i) => (c.start > 1 ? <div key={i} className="seek-chap" style={{ left: `${(c.start / dur) * 100}%` }} /> : null))}
                    <div className="seek-knob" style={{ left: `${pct}%` }} />
                  </div>
                  {seekHover && (
                    <div className={`seek-tip ${stream.trickplay ? 'has-thumb' : ''}`} style={{ left: stream.trickplay && seekRef.current ? Math.min(Math.max(seekHover.x, 96), seekRef.current.clientWidth - 96) : seekHover.x }}>
                      {stream.trickplay && <TrickThumb tp={stream.trickplay} t={seekDrag !== null ? seekDrag * dur : seekHover.t} />}
                      {fmtClock(seekDrag !== null ? seekDrag * dur : seekHover.t)}
                      {chapterAt(seekDrag !== null ? seekDrag * dur : seekHover.t) && <div className="c">{chapterAt(seekDrag !== null ? seekDrag * dur : seekHover.t)}</div>}
                    </div>
                  )}
                </div>
                <span className="t">{movable && dur - shownTime < 25 ? '' : dur ? `-${fmtClock(dur - shownTime)}` : '--:--'}</span>
              </div>
            ) : (
              <div className="p-timeline"><span className="badge live" style={{ height: 24 }}>{tr("EN DIRECT")}</span><span style={{ opacity: 0.8 }}>{(item.extra?.nowTitle as string) ?? ''}</span></div>
            )}
            <div className="p-controls">
              <button className="pbtn" onClick={togglePlay} aria-label={playing ? tr("Pause") : tr("Lecture")}><Icon name={playing ? 'pause' : 'play'} size={24} /></button>
              {next && !isLive && <button className="pbtn" onClick={goNext} aria-label={tr("Suivant")}><Icon name="skip-fwd" size={22} /></button>}
              {!onTv && <button className="pbtn hide-mobile" onClick={() => { if (v()) v()!.muted = !v()!.muted; }} aria-label={tr("Muet")}><Icon name={muted || volume === 0 ? 'volume-x' : 'volume'} size={22} /></button>}
              {!isLive && dur > 0 && <span style={{ fontSize: '.78rem', opacity: 0.7, marginLeft: 6, whiteSpace: 'nowrap' }}>{tr("Fin à")} {endsAt((dur - time) / (rate || 1))}</span>}
              <div className="grow" />
              {lastChannel && <button className="pbtn" onClick={() => navigate(routes.play(lastChannel), true)} aria-label={tr("Revenir à la chaîne d'avant")}><Icon name="history" size={22} /></button>}
              {isLive && channels.length > 0 && <button className="p-pill" onClick={() => setShowChannels(true)}><Icon name="list" size={16} /> {tr("Chaînes")}</button>}
              {item.seasonId && <button className="pbtn" onClick={() => { setSheet('episodes'); if (!episodes) getChildren(item.seasonId!).then(setEpisodes).catch(() => setEpisodes([])); }} aria-label={tr("Épisodes")}><Icon name="list" size={22} /></button>}
              {stream.chapters && stream.chapters.length > 1 && <button className="pbtn" onClick={() => setSheet('chapters')} aria-label={tr("Chapitres")}><Icon name="bookmark" size={22} /></button>}
              <button className={`pbtn ${subIdx >= 0 ? 'on' : ''}`} onClick={() => setSheet('subs')} aria-label={tr("Sous-titres")}><Icon name="cc" size={23} /></button>
              {(audioOptions.length > 1) && <button className="pbtn" onClick={() => setSheet('audio')} aria-label={tr("Audio")}><Icon name="music" size={21} /></button>}
              {(nativeEl ? window.matchMedia('(pointer: coarse)').matches : document.pictureInPictureEnabled) && <button className={`pbtn ${pip ? 'on' : ''}`} onClick={togglePip} aria-label={tr("Picture-in-Picture")}><Icon name="pip" size={22} /></button>}
              {!onTv && <button className="pbtn" onClick={toggleFs} aria-label={tr("Plein écran")}><Icon name={fs ? 'minimize' : 'maximize'} size={21} /></button>}
            </div>
          </div>
        </div>
      )}

      {/* ---------------------------------------------------------- Feuilles */}
      {sheet === 'settings' && (
        <Sheet container={wrap.current} onClose={() => setSheet(null)} label={tr("Réglages de lecture")}>
          <div className="sheet-title">{tr("Lecture")}</div>
          {canTalk && <SheetItem icon={<Icon name="mic" />} label={tr("Commander à la voix")} right={tr("« avance de 5 minutes »")} onClick={talk} />}
          <SheetItem icon={<Icon name="cc" />} label={tr("Sous-titres")} right={subIdx >= 0 ? subs[subIdx]?.label : tr("Désactivés")} onClick={() => setSheet('subs')} />
          {audioOptions.length > 1 && <SheetItem icon={<Icon name="music" />} label={tr("Piste audio")} right={audioOptions.find((a) => a.id === curAudioId)?.label} onClick={() => setSheet('audio')} />}
          {!!item.extra?.catchup && <SheetItem icon={<Icon name="rotate-ccw" />} label={tr("Revoir le programme depuis le début")} onClick={() => { setSheet(null); void startOver(); }} />}
          {isLive && recHere && <SheetItem icon={<span className="rec-dot big" />} label={tr("Enregistrer sur cet appareil")} onClick={() => setSheet('record')} />}
          {isLive && versions.current.length > 1 && <SheetItem icon={<Icon name="layers" />} label={tr("Version de la chaîne")} right={qualityName(channelQuality(item.title)) || item.title} onClick={() => setSheet('versions')} />}
          {(levels.length > 1 || stream.qualities.length > 0 || allStreams.length > 1) && <SheetItem icon={<Icon name="layers" />} label={tr("Qualité")} right={qualityLabel} onClick={() => setSheet('quality')} />}
          <Extra>{!isLive && subs.some((t) => t.burn === undefined && (t.cues || t.url)) && <SheetItem icon={<Icon name="search" />} label={tr("Chercher une réplique")} onClick={() => setSheet('dialogue')} />}</Extra>
          {(item.type === 'movie' || item.type === 'episode') && !item.extra?.trailer && <SheetItem icon={<Icon name="user" />} label={tr("C'est qui ?")} onClick={() => setSheet('cast')} />}
          <Extra>{!isLive && subs.some((t) => t.burn === undefined && (t.cues || t.url)) && <SheetItem icon={<Icon name="globe" />} label={tr("Comprendre cette phrase")} onClick={learn} />}</Extra>
          <Extra>{!isLive && !isKids && !sync.group && !item.extra?.trailer && <SheetItem icon={<Icon name="skip-intro" />} label={tr("Scènes à passer")} right={skipFrom !== null ? tr("début : {0}", [fmtClock(skipFrom)]) : mySkips?.length ? String(mySkips.length) : undefined} active={skipFrom !== null} onClick={() => setSheet('skips')} />}</Extra>
          {!isLive && !sync.group && <SheetItem icon={<Icon name="gauge" />} label={tr("Vitesse")} right={rate === 1 ? tr("Normale") : `${rate}×`} onClick={() => setSheet('speed')} />}
          <SheetItem icon={<Icon name="aspect" />} label={tr("Format d'image")} right={aspect === 'contain' ? tr("Adapter") : aspect === 'cover' ? tr("Remplir (zoom)") : aspect === 'crop' ? tr("Sans bandes noires") : tr("Étirer")} onClick={() => setSheet('aspect')} />
          <Extra><SheetItem icon={<Icon name="sliders" />} label={tr("Réglage de l'image")} right={isPlain(pic) ? tr("D'origine") : tr("Ajustée")} onClick={() => setSheet('picture')} /></Extra>
          <Extra>{nativeEl && <SheetItem icon={<Icon name="image" />} label={tr("Capturer l'image")} onClick={takePicture} />}</Extra>
          <Extra>{nativeEl && !isLive && stream.url && !sync.group && <SheetItem icon={<Icon name="share" />} label={tr("Partager un extrait")} onClick={() => setSheet('clip')} />}</Extra>
          <Extra>{!isLive && !sync.group && <SheetItem icon={<Icon name="repeat" />} label={loop ? tr("Arrêter la boucle") : tr("Répéter un passage")} active={!!loop} onClick={() => { setLoop(loop ? null : { a: v()?.currentTime ?? 0 }); setSheet(null); }} />}</Extra>
          <SheetItem icon={<Icon name="moon" />} label={tr("Minuterie de sommeil")} right={sleepLabel} onClick={() => setSheet('sleep')} />
          <Extra><SheetItem icon={<Icon name="sliders" />} label={tr("Style des sous-titres")} onClick={() => setSheet('subStyle')} /></Extra>
          {nativeEl && <SheetItem icon={<Icon name="moon" />} label={tr("Mode nuit")} right={s.nightMode ? tr("Activé") : tr("Désactivé")} active={s.nightMode} onClick={() => { setSetting('nightMode', !s.nightMode); toast(!s.nightMode ? tr("Mode nuit : explosions moins fortes, voix plus audibles") : tr("Mode nuit désactivé"), 'info'); }} />}
          {nativeEl && <SheetItem icon={<Icon name="mic" />} label={tr("Voix plus claires")} right={s.dialogBoost ? tr("Activé") : tr("Désactivé")} active={s.dialogBoost} onClick={() => setSetting('dialogBoost', !s.dialogBoost)} />}
          <Extra>{nativeEl && <SheetItem icon={<Icon name="clock" />} label={tr("Décalage audio")} right={s.audioDelayMs ? `${s.audioDelayMs > 0 ? '+' : ''}${s.audioDelayMs} ms` : tr("Aucun")} onClick={() => setSheet('audioDelay')} />}</Extra>
          <Extra>{!isLive && <SheetItem icon={<Icon name="bookmark" />} label={tr("Garder ce moment")} right={moments.length ? (moments.length === 1 ? tr("1 gardé") : tr("{0} gardés", [moments.length])) : undefined} onClick={() => { keepMoment(); setSheet(moments.length ? 'moments' : null); }} />}</Extra>
          <Extra>{moments.length > 0 && <SheetItem icon={<Icon name="bookmark-fill" />} label={tr("Mes moments")} right={String(moments.length)} onClick={() => setSheet('moments')} />}</Extra>
          {!isLive && s.tvAddress && !item.extra?.trailer && (
            <SheetItem
              icon={<Icon name="tv" />}
              label={tr("Continuer sur la TV")}
              onClick={() => {
                setSheet(null);
                const el = v();
                const at = el?.currentTime ?? 0;
                // La TV reprend au même endroit ; le téléphone se met en pause et quitte la lecture
                void sendToTv(item, at)
                  .then(() => {
                    el?.pause();
                    toast(tr("Envoyé à la TV"), 'ok');
                    onExit();
                  })
                  .catch((e: Error) => toast(e.message, 'err'));
              }}
            />
          )}
          <Extra>{sKey && <SheetItem icon={<Icon name="tv" />} label={tr("Pour cette série")} right={item.seriesTitle} onClick={() => setSheet('show')} />}</Extra>
          <Extra><SheetItem icon={<Icon name="bug" />} label={tr("Statistiques de lecture")} right={showStats ? tr("Affichées") : tr("Masquées")} onClick={() => { setShowStats(!showStats); setSheet(null); }} /></Extra>
        </Sheet>
      )}
      {sheet === 'subs' && (
        <Sheet container={wrap.current} onClose={() => setSheet(null)} label={tr("Sous-titres")}>
          <div className="sheet-title">{tr("Sous-titres")}</div>
          <SheetItem icon={<Icon name={subIdx === -1 ? 'check' : 'x'} />} active={subIdx === -1} label={tr("Désactivés")} onClick={() => { chooseSub(-1); setSheet(null); }} />
          {subs.map((t, i) => (
            <SheetItem key={t.id} icon={<Icon name={subIdx === i ? 'check' : 'cc'} />} active={subIdx === i} label={t.label} right={t.burn !== undefined && !nativeEl ? tr("Transcodage") : t.cues ? tr("Fichier") : undefined} onClick={() => { chooseSub(i); setSheet(null); }} />
          ))}
          {subs.some((t) => t.burn === undefined && !t.from && (t.cues || t.url)) && <SheetItem icon={<Icon name="globe" />} label={tr("Traduire automatiquement")} right={langNow.slice(0, 2).toUpperCase()} onClick={translateSub} />}
          {!isLive && <SheetItem icon={<Icon name="search" />} label={tr("Chercher sur OpenSubtitles")} onClick={searchOs} />}
          {nativeEl && !isLive && earReady() && <SheetItem icon={<Icon name="mic" />} label={tr("Créer des sous-titres à l'écoute")} onClick={() => setSheet('listen')} />}
          <label className="sheet-item" style={{ cursor: 'pointer' }}>
            <Icon name="upload" />
            <span>{tr("Charger un fichier (.srt, .vtt, .ass)…")}</span>
            <input type="file" accept=".srt,.vtt,.ass,.ssa,text/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) loadExternalSub(f); setSheet(null); }} />
          </label>
          {subIdx >= 0 && lines.current.length > 0 && <SheetItem icon={<Icon name="timer" />} label={tr("Synchroniser au toucher")} onClick={() => setSheet('sync')} />}
          {subIdx >= 0 && (
            <div style={{ padding: '10px 22px 4px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontWeight: 650 }}>
                <span>{tr("Décalage")}</span>
                <span className="muted">{subDelay > 0 ? '+' : ''}{subDelay.toFixed(1)} s</span>
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                {[-1, -0.1, 0, 0.1, 1].map((d) => (
                  <button key={d} className="btn btn-soft btn-sm" style={{ flex: 1 }} onClick={() => setSubDelay(d === 0 ? 0 : Math.round((subDelay + d) * 10) / 10)}>
                    {d === 0 ? tr("Réinit.") : `${d > 0 ? '+' : ''}${d}`}
                  </button>
                ))}
              </div>
            </div>
          )}
          {subs.some((t) => t.burn === undefined) && (
            <>
              <div className="sheet-title" style={{ fontSize: '.9rem', paddingTop: 14 }}>{tr("Deuxième langue (en haut de l'image)")}</div>
              <SheetItem icon={<Icon name={sub2Idx === -1 ? 'check' : 'x'} />} active={sub2Idx === -1} label={tr("Aucune")} onClick={() => { setSub2Idx(-1); setSheet(null); }} />
              {subs.map((t, i) => (t.burn !== undefined || i === subIdx ? null : <SheetItem key={`2-${t.id}`} icon={<Icon name={sub2Idx === i ? 'check' : 'cc'} />} active={sub2Idx === i} label={t.label} onClick={() => { setSub2Idx(i); setSheet(null); }} />))}
            </>
          )}
        </Sheet>
      )}
      {sheet === 'cast' && <CastSheet item={item} container={wrap.current} onClose={() => setSheet(null)} onOpen={(w) => { v()?.pause(); setSheet(null); navigate(routes.item(w.id)); }} />}
      {sheet === 'learn' && (
        <LearnSheet
          item={item}
          container={wrap.current}
          time={(v()?.currentTime ?? time) - subDelay}
          spoken={learnFrom()?.language}
          load={async () => {
            const src = learnFrom();
            return src ? src.cues ?? loadCues(src.url!, src.format) : [];
          }}
          onReplay={(t) => { learnPause.current = true; setSheet(null); seekTo(Math.max(0, t + subDelay - 0.3)); }}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === 'skips' && (
        <Sheet container={wrap.current} onClose={() => setSheet(null)} label={tr("Scènes à passer")}>
          <div className="sheet-title">{tr("Scènes à passer")}</div>
          {skipFrom === null ? (
            <SheetItem icon={<Icon name="plus" />} label={tr("La scène commence ici ({0})", [fmtClock(time)])} onClick={() => { setSkipFrom(time); setSheet(null); toast(tr("À la fin de la scène, rouvre ce menu"), 'info'); }} />
          ) : (
            <>
              {Math.abs(time - skipFrom) >= 1 && [false, true].map((kids) => <SheetItem key={String(kids)} icon={<Icon name={kids ? 'shield' : 'check'} />} label={kids ? tr("Finit ici : passer pour les enfants seulement") : tr("Finit ici : passer pour tout le monde")} right={`${fmtClock(Math.min(skipFrom, time))} – ${fmtClock(Math.max(skipFrom, time))}`} onClick={() => { addSkip(item.id, { start: skipFrom, end: time, ...(kids ? { kids } : {}) }); setSkipFrom(null); setSheet(null); toast(tr("Cette scène sera passée les prochaines fois"), 'ok'); }} />)}
              <SheetItem icon={<Icon name="x" />} label={tr("Annuler")} onClick={() => setSkipFrom(null)} />
            </>
          )}
          {mySkips?.map((x) => <SheetItem key={`${x.start}${x.kids}`} icon={<Icon name="trash" size={18} />} label={`${fmtClock(x.start)} – ${fmtClock(x.end)}`} right={x.kids ? tr("Enfants") : tr("Tout le monde")} onClick={() => { removeSkip(item.id, x); toast(tr("Scène gardée"), 'ok'); }} />)}
          <p className="page-sub" style={{ padding: '4px 22px 14px', margin: 0, fontSize: '.85rem' }}>{tr("Une scène trop dure ou inutile : marque son début et sa fin, elle est passée toute seule ensuite.")}</p>
        </Sheet>
      )}
      {sheet === 'dialogue' && (
        <DialogueSheet
          container={wrap.current}
          onClose={() => setSheet(null)}
          load={async () => {
            if (lines.current.length) return lines.current;
            const usable = subs.filter((x) => x.burn === undefined && !x.from && (x.cues || x.url) && !/forc/i.test(x.label));
            const src = usable.find((x) => x.language?.toLowerCase().startsWith(langNow.slice(0, 2))) ?? usable[0] ?? subs.find((x) => x.cues || x.url);
            return src ? src.cues ?? loadCues(src.url!, src.format) : [];
          }}
          onPick={(t) => {
            setSheet(null);
            seekTo(Math.max(0, t + subDelay - 0.5));
          }}
        />
      )}
      {sheet === 'sync' && (
        <Sheet container={wrap.current} onClose={() => setSheet(null)} label={tr("Synchroniser au toucher")}>
          <div className="sheet-title">{tr("Synchroniser au toucher")}</div>
          <p className="page-sub" style={{ padding: '0 22px 8px', margin: 0, fontSize: '.85rem' }}>{tr("Touche la phrase au moment où tu l'entends commencer.")}</p>
          {lines.current.filter((c) => c.start + subDelay > time - 25 && c.start + subDelay < time + 45).slice(0, 14).map((c) => (
            <SheetItem key={c.start} icon={<Icon name="cc" size={18} />} active={Math.abs(c.start + subDelay - time) < 1.5} label={c.text.replace(/<[^>]+>/g, '').replace(/\n/g, ' ')} right={fmtClock(c.start)} onClick={() => {
              // 0,25 s : le temps de reconnaître la phrase et d'appuyer
              const d = Math.round(((v()?.currentTime ?? time) - 0.25 - c.start) * 10) / 10;
              setSubDelay(d);
              setSheet(null);
              toast(tr("Sous-titres décalés de {0} s", [`${d > 0 ? '+' : ''}${d.toFixed(1)}`]), 'ok');
            }} />
          ))}
          <div style={{ display: 'flex', gap: 8, padding: '10px 22px 4px' }}>
            {[-20, 20].map((d) => <button key={d} className="btn btn-soft btn-sm" style={{ flex: 1 }} onClick={() => setSubDelay(Math.round((subDelay - d) * 10) / 10)}>{d < 0 ? tr("Phrases d'avant") : tr("Phrases d'après")}</button>)}
          </div>
        </Sheet>
      )}
      {sheet === 'clip' && (
        <Sheet container={wrap.current} onClose={() => setSheet(null)} label={tr("Partager un extrait")}>
          <div className="sheet-title">{tr("Partager un extrait")}</div>
          {loop?.b !== undefined && <SheetItem icon={<Icon name="repeat" />} label={tr("Le passage répété")} right={`${fmtClock(loop.a)} – ${fmtClock(Math.min(loop.b, loop.a + 60))}`} onClick={() => takeClip(loop.a, Math.min(loop.b!, loop.a + 60))} />}
          {[10, 20, 30, 60].filter((n) => time > n / 2).map((n) => <SheetItem key={n} icon={<Icon name="timer" />} label={tr("Les {0} dernières secondes", [n])} onClick={() => takeClip((v()?.currentTime ?? time) - n, v()?.currentTime ?? time)} />)}
          <p className="page-sub" style={{ padding: '8px 22px 0', margin: 0, fontSize: '.82rem' }}>{tr("Pour choisir le début et la fin : Répéter un passage, puis Partager un extrait. 60 secondes au plus.")}</p>
        </Sheet>
      )}
      {sheet === 'subStyle' && (
        <Sheet container={wrap.current} onClose={() => setSheet(null)} label={tr("Style des sous-titres")}>
          <div className="sheet-title">{tr("Style des sous-titres")}</div>
          <div className="form">
            <div className="field"><label>{tr("Taille ·")} {s.subSize} %</label><input type="range" min={60} max={200} step={10} value={s.subSize} onChange={(e) => setSetting('subSize', +e.target.value)} /></div>
            <div className="field"><label>{tr("Opacité du fond ·")} {Math.round(s.subBg * 100)} %</label><input type="range" min={0} max={1} step={0.05} value={s.subBg} onChange={(e) => setSetting('subBg', +e.target.value)} /></div>
            <div className="field"><label>{tr("Hauteur ·")} {s.subBottom} %</label><input type="range" min={2} max={40} step={1} value={s.subBottom} onChange={(e) => setSetting('subBottom', +e.target.value)} /></div>
            <div className="field">
              <label>{tr("Couleur")}</label>
              <div style={{ display: 'flex', gap: 10 }}>
                {['#ffffff', '#ffe14d', '#7df9ff', '#b6ff8a', '#ffb0d0'].map((c) => (
                  <button key={c} className={`swatch ${s.subColor === c ? 'active' : ''}`} style={{ background: c }} onClick={() => setSetting('subColor', c)} aria-label={c} />
                ))}
              </div>
            </div>
            <button className="setting" style={{ padding: '8px 0' }} onClick={() => setSetting('subBold', !s.subBold)}>
              <div className="b"><div className="t">{tr("Texte gras")}</div></div>
              <span className={`switch ${s.subBold ? 'on' : ''}`} />
            </button>
          </div>
        </Sheet>
      )}
      {sheet === 'audio' && (
        <Sheet container={wrap.current} onClose={() => setSheet(null)} label={tr("Piste audio")}>
          <div className="sheet-title">{tr("Piste audio")}</div>
          {audioOptions.map((a, i) => (
            <SheetItem
              key={a.id}
              icon={<Icon name={curAudioId === a.id ? 'check' : 'music'} />}
              active={curAudioId === a.id}
              label={a.label}
              onClick={() => { setSheet(null); chooseAudio(i); }}
            />
          ))}
        </Sheet>
      )}
      {sheet === 'quality' && (
        <Sheet container={wrap.current} onClose={() => setSheet(null)} label={tr("Qualité")}>
          <div className="sheet-title">{tr("Qualité")}</div>
          {levels.length > 1 && (
            <>
              <SheetItem icon={<Icon name={level === -1 ? 'check' : 'sparkles'} />} active={level === -1} label={tr("Automatique")} onClick={() => { setLevel(-1); if (hls.current) hls.current.currentLevel = -1; setSheet(null); }} />
              {levels.map((l, i) => (
                <SheetItem key={i} icon={<Icon name={level === i ? 'check' : 'layers'} />} active={level === i} label={l.height ? `${l.height}p` : tr("Niveau {0}", [i + 1])} right={l.bitrate ? `${(l.bitrate / 1e6).toFixed(1)} Mb/s` : undefined} onClick={() => { setLevel(i); if (hls.current) hls.current.currentLevel = i; setSheet(null); }} />
              ))}
            </>
          )}
          {levels.length <= 1 && stream.qualities.map((q) => {
            const active = q.bitrate ? streamOpts.maxBitrate === q.bitrate : !streamOpts.maxBitrate;
            return (
              <SheetItem
                key={q.id}
                icon={<Icon name={active ? 'check' : 'layers'} />}
                active={active}
                label={q.label}
                onClick={() => {
                  setSheet(null);
                  void reload(q.bitrate ? { maxBitrate: q.bitrate, transcode: true } : { maxBitrate: undefined, transcode: false }, tr("Qualité : {0}", [q.label]));
                }}
              />
            );
          })}
          {allStreams.length > 1 && (
            <>
              <div className="sheet-title" style={{ fontSize: '.9rem', paddingTop: 14 }}>{tr("Sources du flux")}</div>
              {allStreams.map((st) => (
                <SheetItem key={st.index} icon={<Icon name={st.url === stream.url ? 'check' : 'link'} />} active={st.url === stream.url} label={st.label} onClick={() => { setSheet(null); setStream({ ...stream, url: st.url }); void attach(st.url, /\.m3u8/i.test(st.url) ? 'hls' : 'direct', time); }} />
              ))}
            </>
          )}
        </Sheet>
      )}
      {sheet === 'versions' && (
        <Sheet container={wrap.current} onClose={() => setSheet(null)} label={tr("Version de la chaîne")}>
          <div className="sheet-title">{tr("Version de la chaîne")}</div>
          {versions.current.map((r, i) => (
            <SheetItem key={r} icon={<Icon name={r === item.id ? 'check' : 'tv'} />} active={r === item.id} label={(me?.extra?.versionNames as string[] | undefined)?.[i] ?? r} onClick={() => { setSheet(null); if (me) pickVersion(me, r); if (r !== item.id) navigate(routes.play(r), true); }} />
          ))}
        </Sheet>
      )}
      {sheet === 'speed' && (
        <Sheet container={wrap.current} onClose={() => setSheet(null)} label={tr("Vitesse")}>
          <div className="sheet-title">{tr("Vitesse de lecture")}</div>
          {SPEEDS.map((sp) => (
            <SheetItem key={sp} icon={<Icon name={rate === sp ? 'check' : 'gauge'} />} active={rate === sp} label={sp === 1 ? tr("Normale") : `${sp}×`} onClick={() => { setRate(sp); if (v()) v()!.playbackRate = sp; setSheet(null); }} />
          ))}
        </Sheet>
      )}
      {sheet === 'aspect' && (
        <Sheet container={wrap.current} onClose={() => setSheet(null)} label={tr("Format d'image")}>
          <div className="sheet-title">{tr("Format d'image")}</div>
          {([['contain', tr("Adapter à l'écran")], ...(nativeEl ? [['crop', tr("Sans bandes noires, rien de coupé")] as const] : []), ['cover', tr("Remplir (zoom)")], ['fill', tr("Étirer")]] as const).map(([k, l]) => (
            <SheetItem key={k} icon={<Icon name={aspect === k ? 'check' : 'aspect'} />} active={aspect === k} label={l} onClick={() => { setAspect(k); setSetting('playerAspect', k); setSheet(null); }} />
          ))}
        </Sheet>
      )}
      {sheet === 'picture' && (
        <Sheet container={wrap.current} onClose={() => setSheet(null)} label={tr("Réglage de l'image")}>
          <div className="sheet-title">{tr("Réglage de l'image")}</div>
          <p className="page-sub" style={{ padding: '0 22px 8px', margin: 0, fontSize: '.85rem' }}>{sKey ? tr("Gardé pour tous les épisodes de la série.") : tr("Gardé pour cette vidéo.")}</p>
          <SheetItem icon={<Icon name={isPlain(pic) ? 'check' : 'rotate-ccw'} />} active={isPlain(pic)} label={tr("Image d'origine")} onClick={() => setPicture(picKey, {})} />
          <SheetItem icon={<Icon name="moon" />} label={tr("Éclaircir les scènes sombres")} onClick={() => setPicture(picKey, { brightness: 0.4, contrast: 0.1, saturation: 0.1 })} />
          <SheetItem icon={<Icon name="sparkles" />} label={tr("Couleurs vives")} onClick={() => setPicture(picKey, { brightness: 0, contrast: 0.2, saturation: 0.5 })} />
          <div className="form see-through">
            {([['brightness', tr("Luminosité")], ['contrast', tr("Contraste")], ['saturation', tr("Couleurs")]] as const).map(([k, l]) => (
              <div key={k} className="field">
                <label>{l} · {Math.round((pic[k] ?? 0) * 100)}</label>
                <input type="range" min={-1} max={1} step={0.1} value={pic[k] ?? 0} onChange={(e) => setPicture(picKey, { ...pic, [k]: Math.round(+e.target.value * 10) / 10 })} />
              </div>
            ))}
          </div>
        </Sheet>
      )}
      {sheet === 'listen' && <ListenSheet container={wrap.current} spoken={langCode(stream.audioTracks[nativeAudio]?.language ?? fileAudio[nativeAudio]?.language)} onClose={() => setSheet(null)} onPick={startListening} />}
      {sheet === 'os' && (
        <Sheet container={wrap.current} onClose={() => setSheet(null)} label="OpenSubtitles">
          <div className="sheet-title">OpenSubtitles</div>
          {osRes === 'loading' || osRes === null ? (
            <div className="found-row muted" style={{ margin: '6px 18px' }}><div className="spinner sm" /> {tr("Recherche…")}</div>
          ) : typeof osRes === 'string' ? (
            <div className="form-msg err" style={{ margin: '6px 18px 12px' }}>{osRes}</div>
          ) : (
            osRes.slice(0, 40).map((r) => (
              <SheetItem
                key={r.fileId}
                icon={osBusy === r.fileId ? <div className="spinner sm" /> : <span className="os-lang">{r.language.slice(0, 2).toUpperCase()}</span>}
                label={r.release}
                right={[r.hearingImpaired ? tr("SME") : '', r.machine ? tr("Traduction auto") : '', `⇣ ${r.downloads}`].filter(Boolean).join(' · ')}
                onClick={() => osBusy === null && pickOs(r)}
              />
            ))
          )}
        </Sheet>
      )}
      {sheet === 'show' && sKey && (
        <Sheet container={wrap.current} onClose={() => setSheet(null)} label={tr("Pour cette série")}>
          <div className="sheet-title">{item.seriesTitle ?? tr("Pour cette série")}</div>
          <p className="page-sub" style={{ padding: '0 22px 8px', margin: 0, fontSize: '.85rem' }}>{tr("Ces choix s'appliquent à tous les épisodes de la série. La langue audio et les sous-titres choisis pendant la lecture sont aussi retenus.")}</p>
          {([['auto', tr("Passer l'intro et le résumé automatiquement")], ['button', tr("Bouton « Passer »")], ['off', tr("Ne rien faire")], [undefined, tr("Comme le réglage général")]] as const).map(([k, l]) => (
            <SheetItem key={String(k)} icon={<Icon name={showPrefs.skipIntro === k ? 'check' : 'skip-intro'} />} active={showPrefs.skipIntro === k} label={l} onClick={() => setShowPrefs(item, { skipIntro: k })} />
          ))}
          <SheetItem icon={<Icon name={showPrefs.skipCredits ? 'check' : 'skip-fwd'} />} active={!!showPrefs.skipCredits} label={tr("Passer le générique de fin")} right={showPrefs.skipCredits ? tr("Activé") : tr("Désactivé")} onClick={() => setShowPrefs(item, { skipCredits: showPrefs.skipCredits ? undefined : true })} />
          {(showPrefs.audioLang || showPrefs.subLang) && (
            <SheetItem
              icon={<Icon name="rotate-ccw" />}
              label={tr("Oublier la langue et les sous-titres")}
              right={[showPrefs.audioLabel, showPrefs.subLang === 'off' ? tr("Sans sous-titres") : showPrefs.subLang?.toUpperCase()].filter(Boolean).join(' · ')}
              onClick={() => setShowPrefs(item, { audioLang: undefined, audioLabel: undefined, subLang: undefined, subForced: undefined })}
            />
          )}
        </Sheet>
      )}
      {sheet === 'moments' && (
        <Sheet container={wrap.current} onClose={() => setSheet(null)} label={tr("Mes moments")}>
          <div className="sheet-title">{tr("Mes moments")}</div>
          {moments.length === 0 && <p className="page-sub" style={{ padding: '0 22px 14px' }}>{tr("Aucun moment gardé dans cette vidéo.")}</p>}
          {moments.map((m) => (
            <div key={m.id} className="moment-row">
              <button className="sheet-item" style={{ flex: 1 }} onClick={() => { seekTo(m.t); setSheet(null); }}>
                <Icon name="bookmark" />
                <span>{fmtClock(m.t)}</span>
                {chapterAt(m.t) && <span className="r">{chapterAt(m.t)}</span>}
              </button>
              <button className="icon-btn" aria-label={tr("Partager")} onClick={() => void shareMoment(m).then((r) => r === 'copied' && toast(tr("Copié"), 'ok'))}><Icon name="share" size={18} /></button>
              <button className="icon-btn" aria-label={tr("Supprimer")} onClick={() => removeMoment(m.id)}><Icon name="trash" size={18} /></button>
            </div>
          ))}
          {!isLive && <SheetItem icon={<Icon name="plus" />} label={tr("Garder ce moment ({0})", [fmtClock(time)])} onClick={keepMoment} />}
        </Sheet>
      )}
      {sheet === 'audioDelay' && (
        <Sheet container={wrap.current} onClose={() => setSheet(null)} label={tr("Décalage audio")}>
          <div className="sheet-title">{tr("Décalage audio")}</div>
          <p className="page-sub" style={{ padding: '0 22px 8px', margin: 0, fontSize: '.85rem' }}>{tr("Si les voix arrivent avant ou après les lèvres (casque Bluetooth, barre de son), décale le son. Le réglage est gardé sur cet appareil.")}</p>
          <div style={{ padding: '8px 22px 16px' }}>
            <div style={{ textAlign: 'center', fontSize: '1.6rem', fontWeight: 800, marginBottom: 10 }}>{s.audioDelayMs > 0 ? '+' : ''}{s.audioDelayMs} ms</div>
            <div style={{ display: 'flex', gap: 8 }}>
              {[-100, -25, 0, 25, 100].map((d) => (
                <button key={d} className="btn btn-soft btn-sm" style={{ flex: 1 }} onClick={() => setSetting('audioDelayMs', d === 0 ? 0 : Math.max(-2000, Math.min(2000, s.audioDelayMs + d)))}>
                  {d === 0 ? tr("Réinit.") : `${d > 0 ? '+' : ''}${d}`}
                </button>
              ))}
            </div>
            <p className="page-sub" style={{ margin: '10px 0 0', fontSize: '.8rem', textAlign: 'center' }}>{tr("+ : le son arrive plus tard · − : le son arrive plus tôt")}</p>
          </div>
        </Sheet>
      )}
      {sheet === 'record' && <RecordSheet ch={item} container={wrap.current} onClose={() => setSheet(null)} />}
      {sheet === 'sleep' && (
        <Sheet container={wrap.current} onClose={() => setSheet(null)} label={tr("Minuterie")}>
          <div className="sheet-title">{tr("Minuterie de sommeil")}</div>
          <SheetItem icon={<Icon name={sleepAt === null ? 'check' : 'x'} />} active={sleepAt === null} label={tr("Désactivée")} onClick={() => { setSleepAt(null); setSheet(null); }} />
          {[10, 15, 30, 45, 60, 90].map((m) => (
            <SheetItem key={m} icon={<Icon name="timer" />} label={`${m} minutes`} onClick={() => { setSleepAt(Date.now() + m * 60000); setSheet(null); toast(tr("Pause dans {0} min", [m]), 'ok'); }} />
          ))}
          {!isLive && <SheetItem icon={<Icon name={sleepAt === 'end' ? 'check' : 'moon'} />} active={sleepAt === 'end'} label={tr("À la fin de cette vidéo")} onClick={() => { setSleepAt('end'); setSheet(null); }} />}
        </Sheet>
      )}
      {sheet === 'chapters' && stream.chapters && (
        <Sheet container={wrap.current} onClose={() => setSheet(null)} label={tr("Chapitres")}>
          <div className="sheet-title">{tr("Chapitres")}</div>
          {stream.chapters.map((c, i) => (
            <SheetItem key={i} icon={<Icon name="bookmark" />} active={chapterAt(time) === c.title && c.start <= time} label={c.title || tr("Chapitre {0}", [i + 1])} right={fmtClock(c.start)} onClick={() => { seekTo(c.start); setSheet(null); }} />
          ))}
        </Sheet>
      )}
      {sheet === 'episodes' && (
        <Sheet container={wrap.current} onClose={() => setSheet(null)} label={tr("Épisodes")} wide>
          <div className="sheet-title">{tr("Épisodes · Saison")} {item.seasonNumber ?? ''}</div>
          {!episodes && <div className="center" style={{ padding: 30 }}><div className="spinner sm" /></div>}
          {episodes?.map((e) => (
            <button key={e.id} className={`list-item ${e.id === item.id ? 'playing' : ''}`} style={{ margin: 0, width: '100%', padding: '10px 18px', borderRadius: 0 }} onClick={() => { setSheet(null); if (e.id !== item.id) navigate(routes.play(e.id), true); }}>
              <div className="list-thumb wide"><Img src={e.thumb ?? e.poster} fallback={<Icon name="tv" size={20} />} /></div>
              <div className="list-body">
                <div className="list-title">{e.episodeNumber !== undefined ? `${e.episodeNumber}. ` : ''}{e.title}</div>
                <div className="list-sub">{e.id === item.id ? tr("En cours de lecture") : e.watched ? tr("Vu") : e.duration ? fmtClock(e.duration) : ''}</div>
              </div>
            </button>
          ))}
        </Sheet>
      )}
    </div>
  );
}

/** « Français · 5.1 » : langue lisible d'une piste trouvée dans le flux */
function trackName(a: NativeTrack, i: number): string {
  let lang = a.language && a.language !== 'und' ? a.language : '';
  try {
    if (lang) lang = new Intl.DisplayNames([locale], { type: 'language' }).of(lang) ?? lang;
  } catch {
    /* code de langue inconnu (« qaa » : version originale) */
    if (/^qa/.test(lang)) lang = tr("Version originale");
  }
  const ch = a.channels ? (a.channels > 5 ? '5.1' : a.channels === 1 ? 'mono' : a.channels === 2 ? tr("Stéréo") : String(a.channels)) : '';
  return [a.label || lang.replace(/^./, (c) => c.toUpperCase()) || tr("Piste {0}", [i + 1]), ch].filter(Boolean).join(' · ');
}

/** Sous-titres texte affichés par-dessus la vidéo native (même style que ceux du lecteur classique). */
function NativeCues({ el, cues, delay, bottom, top, onTap }: { el: NativeVideo | (() => HTMLVideoElement | null); cues: Cue[]; delay: number; bottom?: number; top?: boolean; onTap?: () => void }) {
  const [text, setText] = useState('');
  useEffect(() => {
    let last = '';
    const id = window.setInterval(() => {
      const media = typeof el === 'function' ? el() : el;
      if (!media) return;
      const t = media.currentTime - delay;
      let cur = '';
      for (const c of cues) {
        if (c.start <= t && t < c.end) cur = cur ? `${cur}\n${c.text}` : c.text;
      }
      if (cur !== last) {
        last = cur;
        setText(cur);
      }
    }, 120);
    return () => window.clearInterval(id);
  }, [el, cues, delay]);
  if (!text) return null;
  return (
    <div className={`p-cues ${top ? 'second' : ''} ${onTap ? 'tap' : ''}`} style={top ? undefined : { bottom: `${bottom ?? 8}%` }} onClick={onTap && ((e) => { e.stopPropagation(); onTap(); })} onPointerDown={onTap && ((e) => e.stopPropagation())} onTouchStart={onTap && ((e) => e.stopPropagation())} onTouchEnd={onTap && ((e) => e.stopPropagation())}>
      {text.split('\n').map((l, i) => (
        <span key={i}>{l.replace(/<[^>]+>/g, '')}</span>
      ))}
    </div>
  );
}
