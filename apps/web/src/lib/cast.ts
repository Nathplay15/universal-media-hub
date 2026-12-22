import { Capacitor } from '@capacitor/core';
import type { MediaItem } from '@umh/types';
import { Cast, Renderer, castCancelled, type RemoteStatus, type RendererDevice } from '../plugins';
import { getStream, nextUp, reportPlayback, sendToKodi, type StreamOpts } from '../direct/engine';
import type { CastTarget, ReaderInfo } from '../direct/types';
import { authFor } from './nativeImage';
import { castMime, castPlan, phoneOnly, tvMime, tvReads, type CastAttempt } from './castPlan';
import { createStore, historyStore, recordPlayStart, recordProgress, settingsStore } from './store';
import { setVideoPlaying } from './screenTime';
import { haMoment, haWants } from './homeAssistant';
import { navigate, routes } from './router';
import { audioCmd, audioStore } from '../player/audioStore';
import { toast } from '../ui/toast';
import { tr } from '../i18n';

export type CastDevice = { id: 'chromecast'; kind: 'chromecast'; name: string; host?: undefined } | RendererDevice;
export const CHROMECAST: CastDevice = { id: 'chromecast', kind: 'chromecast', name: 'Chromecast' };

export interface CastState {
  device: CastDevice | null;
  /** Titre de l'app en cours (absent si le Chromecast lisait déjà quelque chose) */
  item?: MediaItem;
  title: string;
  subtitle?: string;
  image?: string;
  state: RemoteStatus['state'];
  position: number;
  duration: number;
  volume?: number;
  live: boolean;
  photo: boolean;
  /** Nombre de titres dans la file du Chromecast */
  queue: number;
}

const EMPTY: CastState = { device: null, title: '', state: 'idle', position: 0, duration: 0, live: false, photo: false, queue: 0 };
export const castStore = createStore<CastState>('', EMPTY, false);

export const castAvailable = (): boolean => Capacitor.isNativePlatform() && (Capacitor.isPluginAvailable('Cast') || Capacitor.isPluginAvailable('Renderer'));
const renderers = () => Capacitor.isPluginAvailable('Renderer');
export const isAudioItem = (it: MediaItem) => ['track', 'book', 'podcast', 'station'].includes(it.type) || !!it.extra?.podcast || !!it.extra?.isAudio;

export async function discoverRenderers(): Promise<RendererDevice[]> {
  return renderers() ? (await Renderer.discover()).devices : [];
}

/* ------------------------------------------------------------------- Suivi */

/** Lecture en cours : change à chaque envoi, pour ignorer les nouvelles de la précédente */
let round = 0;
/** Un envoi est en cours d'essai : les erreurs passagères ne concernent pas l'utilisateur */
let trying = false;
/** Flux converti en continu : la télé compte à partir de zéro, et ne sait pas s'y déplacer */
let offset = 0;
let converting = false;
let sentOpts: CastOptions = {};
/** Piste audio demandée à la télé */
export const sentAudio = (): number | undefined => sentOpts.audioIndex;
let reported = 0;
let started = false;
const waiters = new Set<(s: RemoteStatus) => void>();

function onStatus(kind: CastDevice['kind'], s: RemoteStatus): void {
  const cur = castStore.get();
  if (kind === 'chromecast') {
    // Chromecast retrouvé à la réouverture de l'app, ou piloté depuis un autre téléphone
    if (!cur.device && !trying) {
      if (!s.url || !['playing', 'paused', 'buffering'].includes(s.state)) return;
      castStore.set({ ...EMPTY, device: { ...CHROMECAST, name: s.device ?? 'Chromecast' } as CastDevice, title: s.title ?? '', live: !!s.live });
    } else if (cur.device && cur.device.kind !== 'chromecast') return;
  } else if (!cur.device || cur.device.kind === 'chromecast') return;
  for (const w of [...waiters]) w(s);
  const now = castStore.get();
  if (!now.device || trying) {
    if (now.device && s.volume !== undefined) castStore.set({ ...now, volume: s.volume });
    return;
  }
  if (s.state === 'disconnected') {
    finish('stop');
    return;
  }
  const known = !now.item && kind === 'chromecast';
  castStore.set({
    ...now,
    device: kind === 'chromecast' && s.device ? ({ ...now.device, name: s.device } as CastDevice) : now.device,
    state: s.state,
    position: s.position + offset,
    duration: converting || !s.duration ? now.item?.duration ?? s.duration : s.duration,
    volume: s.volume ?? now.volume,
    queue: s.queue ?? 0,
    ...(known ? { title: s.title || now.title, subtitle: s.subtitle, image: s.image } : {}),
  });
  follow(s);
  watchGroup();
}

/** Reprise, historique et « vu » : comme si la lecture avait lieu sur le téléphone */
function follow(s: RemoteStatus): void {
  const c = castStore.get();
  const it = c.item;
  setVideoPlaying(s.state === 'playing' && !c.photo && !!it && !isAudioItem(it));
  if (c.photo) return;
  if (haWants(it) && !c.live && (s.state === 'playing' || s.state === 'paused')) haMoment(s.state === 'playing' ? 'play' : 'pause');
  if (it && !c.live && !it.extra?.trailer) {
    if (s.state === 'playing' && !started) {
      started = true;
      reported = Date.now();
      recordPlayStart(it);
      void reportPlayback(it.id, 'start', c.position, c.duration);
    } else if (started && (s.state === 'playing' || s.state === 'paused') && Date.now() - reported > 10000) {
      const delta = s.state === 'playing' ? Math.min(15, (Date.now() - reported) / 1000) : 0;
      reported = Date.now();
      if (c.duration > 0) recordProgress(it, c.position, c.duration, delta);
      void reportPlayback(it.id, 'progress', c.position, c.duration, { paused: s.state === 'paused' });
    }
  }
  if (s.state === 'error') {
    toast(s.message ? tr("Lecture interrompue sur {0} : {1}", [c.device!.name, s.message]) : tr("Lecture interrompue sur {0}", [c.device!.name]), 'err');
    finish('stop');
  } else if (s.state === 'ended') void ended();
  else if (s.state === 'idle' && started) finish('stop');
}

/** Dernière position enregistrée, puis plus rien en cours */
function finish(why: 'stop' | 'ended', keepGroup = false): void {
  const c = castStore.get();
  if (!keepGroup) endGroup();
  if (haWants(c.item)) haMoment('stop');
  if (c.item && started && !c.live && c.duration > 0 && !c.item.extra?.trailer) {
    const at = why === 'ended' ? c.duration : c.position;
    recordProgress(c.item, at, c.duration, 0);
    void reportPlayback(c.item.id, 'stop', at, c.duration);
  }
  setVideoPlaying(false);
  started = false;
  offset = 0;
  converting = false;
  round++;
  castStore.set(EMPTY);
  if (c.photo) pageDeviceStore.set(null);
  if (renderers()) void Renderer.relayStop({}).catch(() => {});
}

async function ended(): Promise<void> {
  const { item, device, queue } = castStore.get();
  // File de musique : le Chromecast enchaîne lui-même
  if (!item && queue > 1) return;
  finish('ended', true);
  if (!item || !device) return endGroup();
  // Musique et podcasts envoyés un par un : la file du téléphone continue
  if (isAudioItem(item)) {
    const a = audioStore.get();
    const i = a.queue.findIndex((x) => x.id === item.id);
    const n = i >= 0 ? a.queue[i + 1] : undefined;
    if (!n) return endGroup();
    audioStore.set((x) => ({ ...x, index: i + 1, playing: false }));
    return castItem(n, device, { start: 0 }).catch((e: Error) => toast(e.message, 'err'));
  }
  if (item.type !== 'episode' || !settingsStore.get().autoplayNext) return endGroup();
  const mine = round;
  const next = await nextUp(item).catch(() => null);
  if (!next) return endGroup();
  if (mine === round) await castItem(next, device, { start: 0 }).catch((e: Error) => toast(e.message, 'err'));
}

let listening = false;
export function initCast(): void {
  if (listening || !castAvailable()) return;
  listening = true;
  if (Capacitor.isPluginAvailable('Cast')) void Cast.addListener('status', (s) => onStatus('chromecast', s));
  if (renderers()) void Renderer.addListener('status', (s) => onStatus('dlna', s));
  // Profil enfant : fin du temps d'écran
  window.addEventListener('umh-screen-lock', () => {
    if (castStore.get().device) void castControl('pause').catch(() => {});
  });
}

/* ------------------------------------------------------------------- Envoi */

export interface CastOptions {
  /** Position de départ (secondes) ; absente = reprise connue */
  start?: number;
  audioIndex?: number;
  subtitleBurnIndex?: number;
  /** Langue ou piste de sous-titres affichée au départ (identifiant de la piste) */
  subtitle?: string;
}

/** La lecture a-t-elle vraiment démarré sur l'appareil ? */
function startsWithin(ms: number, mine: number): Promise<{ ok: boolean; message?: string }> {
  return new Promise((resolve) => {
    const began = Date.now();
    const end = (r: { ok: boolean; message?: string }) => {
      waiters.delete(on);
      window.clearTimeout(t);
      resolve(r);
    };
    // Toujours en chargement au bout du délai : l'appareil travaille, on le laisse faire
    const t = window.setTimeout(() => end({ ok: true }), ms);
    const on = (s: RemoteStatus) => {
      if (mine !== round) return end({ ok: false, message: 'annulé' });
      if (s.state === 'playing' || s.state === 'paused') end({ ok: true });
      else if (s.state === 'disconnected') end({ ok: false, message: s.message });
      // Les premières secondes, on reçoit encore l'état d'avant
      else if ((s.state === 'error' || s.state === 'idle' || s.state === 'ended') && Date.now() - began > (s.state === 'error' ? 1500 : 5000)) end({ ok: false, message: s.message });
    };
    waiters.add(on);
  });
}

const headersOf = (st: { extra?: Record<string, unknown> }) => st.extra?.headers as Record<string, string> | undefined;

async function urlFor(a: CastAttempt, device: CastDevice, title: string, headers?: Record<string, string>): Promise<{ url: string; audio?: string; video?: string; token?: string }> {
  if (!a.relay) return { url: a.url };
  if (!renderers()) throw new Error(tr("Ce média n'est pas accessible depuis un autre appareil"));
  return Renderer.relay({ url: a.url, mode: a.relay, mime: a.mime, title, notice: tr("Envoi vers {0}", [device.name]), host: device.host, headers });
}

/** Lance un titre sur un appareil, en essayant tour à tour les façons de le lui donner. */
export async function castItem(item: MediaItem, device: CastDevice, opts: CastOptions = {}): Promise<void> {
  initCast();
  if (item.type === 'comic') throw new Error(tr("Ouvre d'abord la BD, puis touche l'icône de diffusion"));
  // Le Chromecast se choisit avant tout : inutile de préparer un flux si l'utilisateur renonce
  if (device.kind === 'chromecast') await Cast.pick();
  const before = castStore.get();
  if (before.device) {
    if (before.device.id !== device.id) await stopCast();
    else finish('stop', true);
  }
  const others = groupStore.get().map((x) => x.device).filter((d) => d.id !== device.id);
  const mine = ++round;
  const audio = isAudioItem(item);
  trying = true;
  offset = 0;
  converting = false;
  sentOpts = opts;
  if (audioStore.get().playing) audioCmd({ type: 'toggle' });
  const title = item.type === 'episode' && item.seriesTitle ? item.seriesTitle : item.title;
  const subtitle = item.type === 'episode' && item.seriesTitle
    ? `${item.seasonNumber !== undefined && item.episodeNumber !== undefined ? `S${item.seasonNumber}E${item.episodeNumber} · ` : ''}${item.title}`
    : item.artist ?? (item.extra?.nowTitle as string | undefined) ?? (item.year ? String(item.year) : undefined);
  const image = [item.poster, item.thumb, item.backdrop].find((u) => /^https?:/i.test(u ?? ''));
  castStore.set({ ...EMPTY, device, item, title, subtitle, image, state: 'buffering', live: item.type === 'channel', duration: item.duration ?? 0, volume: before.device?.id === device.id ? before.volume : undefined });
  try {
    let why = '';
    for (const step of await prepare(item, device, opts, audio)) {
      if (mine !== round) return;
      const { attempts, stream, start } = await step();
      if (mine !== round) return;
      const live = !!stream.isLive || item.type === 'channel';
      castStore.set((c) => ({ ...c, position: start, live, duration: stream.duration ?? c.duration }));
      converting = stream.extra?.castOffset !== undefined;
      offset = Number(stream.extra?.castOffset ?? 0);
      for (const a of attempts) {
        try {
          const got = await urlFor(a, device, title, headersOf(stream));
          if (mine !== round) return;
          if (device.kind === 'chromecast' && got.audio && !['aac', 'latm'].includes(got.audio)) toast(tr("Le son de cette chaîne ({0}) n'est pas lu par tous les Chromecast. S'il manque, essaie en DLNA.", [got.audio.toUpperCase()]), 'info', undefined, 8000);
          const began = startsWithin(device.kind === 'chromecast' ? 15000 : 20000, mine);
          if (device.kind === 'chromecast') {
            const subs = audio || live ? [] : (stream.subtitles ?? []).filter((x) => /^https?:/i.test(x.url) && x.format === 'vtt').slice(0, 20);
            const want = opts.subtitle !== undefined ? subs.findIndex((x) => x.id === opts.subtitle) : subs.findIndex((x) => x.default);
            await Cast.cast({ url: got.url, contentType: a.mime, title, subtitle, image, live, start, tracks: subs.map((x) => ({ url: x.url, name: x.label, language: x.language })), track: want });
          } else {
            const srt = stream.subtitles?.find((x) => (opts.subtitle !== undefined ? x.id === opts.subtitle : x.default) && /^http:/i.test(x.url));
            await Renderer.play({ id: device.id, url: got.url, mime: a.mime, title: subtitle ? `${title} · ${subtitle}` : title, image, start: converting ? 0 : start, live: live || a.relay === 'hls2ts' || converting, headers: a.relay ? undefined : headersOf(stream), subtitles: srt?.url.replace(/\/Stream\.vtt/i, '/Stream.srt') });
          }
          const r = await began;
          if (mine !== round) return;
          if (!r.ok) throw new Error(r.message ?? '');
          trying = false;
          if (device.kind === 'chromecast') void Cast.control({ action: 'status' }).catch(() => {});
          for (const d of others) void joinCast(d).catch(() => {});
          return;
        } catch (e) {
          if (mine !== round) return;
          why = (e as Error).message ?? '';
          // Plus d'appareil : inutile d'insister
          if (castCancelled(e) || /Pas de session Cast|Appareil introuvable/.test(why)) throw e;
          waiters.clear();
          if (renderers()) await Renderer.relayStop({}).catch(() => {});
        }
      }
      if (device.kind === 'dlna') refused.add(`${device.id}|${item.id}`);
    }
    throw new Error(unreadable(device, why));
  } catch (e) {
    if (mine === round) {
      endGroup();
      castStore.set(EMPTY);
      if (renderers()) void Renderer.relayStop({}).catch(() => {});
    }
    throw e;
  } finally {
    if (mine === round) trying = false;
  }
}

const unreadable = (device: CastDevice, why: string) => {
  const detail = why.replace(/^CAST_LOAD ?/, '').trim();
  return `${tr("{0} n'a pas pu lire ce titre", [device.name])}${detail ? ` (${detail})` : ''}`;
};

interface Prepared {
  attempts: CastAttempt[];
  stream: Awaited<ReturnType<typeof getStream>>;
  start: number;
}

/** Étapes à essayer dans l'ordre : le titre tel quel puis, pour une télé DLNA, converti par le serveur */
async function prepare(item: MediaItem, device: CastDevice, opts: CastOptions, audio: boolean): Promise<(() => Promise<Prepared>)[]> {
  const target: CastTarget = device.kind;
  const base: StreamOpts = { cast: target, audioIndex: opts.audioIndex, subtitleBurnIndex: opts.subtitleBurnIndex };
  // DLNA et FCast : fichier d'origine, sauf piste audio ou sous-titres à incruster (choisis par le serveur)
  const stream = await getStream(item.id, target === 'chromecast' ? base : { cast: target, native: true });
  if (!stream.url || stream.kind === 'remote' || stream.url.startsWith('blob:')) throw new Error(tr("Ce média n'est pas accessible depuis un autre appareil"));
  const live = !!stream.isLive || item.type === 'channel';
  const known = stream.startPosition ?? historyStore.get()[item.id]?.position ?? 0;
  const length = stream.duration ?? item.duration ?? 0;
  const start = live ? 0 : Math.floor(opts.start ?? (known > 15 && (!length || known < length * 0.95) ? known : 0));
  if (target !== 'dlna') return [async () => ({ attempts: castPlan(target, stream, audio), stream, start })];
  const { mimes } = await Renderer.formats({ id: device.id }).catch(() => ({ mimes: [] as string[] }));
  const named = (l: CastAttempt[]) => l.map((a) => ({ ...a, mime: tvMime(mimes, a.mime) }));
  const plain = async () => ({ attempts: named(castPlan('dlna', stream, audio)), stream, start });
  if (audio || live || !stream.qualities.length) return [plain];
  const convert = async () => {
    const st = await getStream(item.id, { ...base, convert: true, castStart: start });
    return { attempts: named(castPlan('dlna', st, audio)), stream: st, start };
  };
  const chosen = opts.audioIndex !== undefined || opts.subtitleBurnIndex !== undefined;
  return chosen || refused.has(`${device.id}|${item.id}`) || !tvReads(mimes, castMime(stream)) ? [convert] : [plain, convert];
}

/** Titres déjà refusés tels quels par une télé (en mémoire, le temps de la session) */
const refused = new Set<string>();

/** Une autre lecture va prendre la place (file de musique) : la position du titre en cours est enregistrée */
export function endCurrentCast(): void {
  initCast();
  if (castStore.get().device) finish('stop');
}

/** Kodi lit tout, il lui faut seulement une adresse qu'il peut ouvrir */
export async function castToKodi(item: MediaItem, sourceId: string): Promise<void> {
  const st = await getStream(item.id, { native: true });
  if (!st.url || st.url.startsWith('blob:') || (phoneOnly(st.url) && !renderers())) throw new Error(tr("Ce média n'est pas accessible depuis un autre appareil"));
  let url = st.url;
  const h = headersOf(st);
  if (phoneOnly(url)) {
    const mime = castMime(st);
    url = (await Renderer.relay({ url, mode: st.kind === 'hls' ? 'hls' : 'file', mime, title: item.title, notice: tr("Envoi vers {0}", ['Kodi']) })).url;
  } else if (h) url += `|${new URLSearchParams(h)}`;
  await sendToKodi(sourceId, url);
}

/* ---------------------------------------------------------------- Commandes */

export async function castControl(action: 'play' | 'pause' | 'seek' | 'volume' | 'next' | 'prev', value?: number): Promise<void> {
  const c = castStore.get();
  if (!c.device) return;
  if (action === 'play' || action === 'pause') castStore.set({ ...c, state: action === 'play' ? 'playing' : 'paused' });
  if (action === 'volume') castStore.set({ ...c, volume: value });
  if (action === 'seek') {
    // Flux converti en continu : on le redemande au serveur à partir de là
    if (converting && c.item) return castItem(c.item, c.device, { ...sentOpts, start: value });
    castStore.set({ ...c, position: value ?? 0 });
  }
  if (action === 'play' || action === 'pause' || action === 'seek') for (const x of groupStore.get()) {
    if (action === 'seek' && x.converting) void joinCast(x.device).catch(() => {});
    else void Renderer.control({ action, value: action === 'seek' ? (value ?? 0) : undefined, id: x.device.id }).catch(() => {});
  }
  if (c.device.kind === 'chromecast') return Cast.control({ action, value });
  if (action === 'next' || action === 'prev') return;
  return Renderer.control({ action, value });
}

export async function stopCast(): Promise<void> {
  const { device } = castStore.get();
  if (!device) return;
  finish('stop');
  trying = false;
  waiters.clear();
  if (device.kind === 'chromecast') await Cast.control({ action: 'disconnect' }).catch(() => {});
  else await Renderer.control({ action: 'stop' }).catch(() => {});
}

/* ----------------------------------------------- Plusieurs appareils à la fois */

/** Appareil DLNA ou FCast qui joue la même chose que le principal */
export interface GroupDevice { device: CastDevice; state: 'joining' | 'playing'; volume?: number; converting?: boolean; fixes: number }
export const groupStore = createStore<GroupDevice[]>('', [], false);
const patchGroup = (id: string, p: Partial<GroupDevice>) => groupStore.set((l) => l.map((x) => (x.device.id === id ? { ...x, ...p } : x)));

function endGroup(): void {
  for (const x of groupStore.get()) void Renderer.control({ action: 'stop', id: x.device.id }).catch(() => {});
  if (groupStore.get().length) groupStore.set([]);
}

export function leaveCast(id: string): void {
  groupStore.set((l) => l.filter((x) => x.device.id !== id));
  void Renderer.control({ action: 'stop', id }).catch(() => {});
}

export function groupVolume(id: string, value: number): void {
  patchGroup(id, { volume: value });
  void Renderer.control({ action: 'volume', value, id }).catch(() => {});
}

/** Ajoute un appareil à la lecture en cours, à la même position */
export async function joinCast(device: CastDevice): Promise<void> {
  const c = castStore.get();
  if (!c.item || !c.device || c.photo || device.kind === 'chromecast' || device.id === c.device.id) return;
  const item = c.item;
  const mine = round;
  groupStore.set((l) => [...l.filter((x) => x.device.id !== device.id), { device, state: 'joining', fixes: 0 }]);
  const here = () => mine === round && groupStore.get().some((x) => x.device.id === device.id);
  const title = c.subtitle ? `${c.title} · ${c.subtitle}` : c.title;
  let why = '';
  try {
    // Le temps de démarrer, le principal aura avancé
    for (const step of await prepare(item, device, { ...sentOpts, start: castStore.get().position + 3 }, isAudioItem(item))) {
      const { attempts, stream, start } = await step();
      const conv = stream.extra?.castOffset !== undefined;
      for (const a of attempts) {
        if (!here()) return;
        const got = await urlFor(a, device, c.title, headersOf(stream));
        try {
          const srt = stream.subtitles?.find((x) => (sentOpts.subtitle !== undefined ? x.id === sentOpts.subtitle : x.default) && /^http:/i.test(x.url));
          const s = await Renderer.also({ id: device.id, url: got.url, mime: a.mime, title, image: c.image, start: conv ? 0 : start, live: c.live || a.relay === 'hls2ts' || conv, headers: a.relay ? undefined : headersOf(stream), subtitles: srt?.url.replace(/\/Stream\.vtt/i, '/Stream.srt') });
          if (!here()) return;
          patchGroup(device.id, { state: 'playing', volume: s.volume, converting: conv });
          if (castStore.get().state === 'paused') void Renderer.control({ action: 'pause', id: device.id }).catch(() => {});
          return;
        } catch (e) {
          why = (e as Error).message ?? '';
          if (got.token) await Renderer.relayStop({ token: got.token }).catch(() => {});
        }
      }
    }
    throw new Error(unreadable(device, why));
  } catch (e) {
    if (here()) leaveCast(device.id);
    throw e;
  }
}

let checked = 0;
/** Rattrape les écarts entre appareils (deux secondes et plus), quelques fois au maximum : chaque saut s'entend */
function watchGroup(): void {
  if (!groupStore.get().length || Date.now() - checked < 8000) return;
  checked = Date.now();
  for (const x of groupStore.get()) {
    if (x.state !== 'playing') continue;
    void Renderer.where({ id: x.device.id }).then((s) => {
      const c = castStore.get();
      if (s.volume !== undefined) patchGroup(x.device.id, { volume: s.volume });
      if (s.state === 'idle' || s.state === 'ended' || s.state === 'error') {
        // Télé éteinte ou reprise à la main ; en toute fin de titre, le suivant arrive
        if (!c.duration || c.duration - c.position > 20) leaveCast(x.device.id);
        return;
      }
      if (c.live || x.converting || c.state !== 'playing' || s.state !== 'playing' || x.fixes >= 4) return;
      if (Math.abs(s.position - c.position) < 2) return;
      patchGroup(x.device.id, { fixes: x.fixes + 1 });
      void Renderer.control({ action: 'seek', value: Math.round(c.position + 1), id: x.device.id }).catch(() => {});
    }).catch(() => {});
  }
}

/* ----------------------------------------------- D'un appareil à l'autre */

/** Continue sur un autre appareil, au même endroit et avec les mêmes pistes */
export async function moveCast(device: CastDevice): Promise<void> {
  const c = castStore.get();
  if (!c.item) return;
  await castItem(c.item, device, { ...sentOpts, start: c.live ? undefined : c.position });
}

/** Reprend sur le téléphone ce que jouait la télé */
export async function bringBack(): Promise<void> {
  const { item, position, live, photo } = castStore.get();
  await stopCast();
  if (!item || photo) return;
  if (isAudioItem(item)) {
    const a = audioStore.get();
    const i = a.queue.findIndex((x) => x.id === item.id);
    if (i < 0) audioStore.set((x) => ({ ...x, queue: [item], index: 0, playing: true, position: 0, nonce: x.nonce + 1 }));
    else audioStore.set((x) => ({ ...x, index: i, playing: true }));
    window.setTimeout(() => audioCmd({ type: 'seek', to: position }), 900);
    return;
  }
  navigate(routes.play(item.id, live ? undefined : `&start=${Math.floor(position)}`));
}

/* --------------------------------------------------------------- BD, mangas */

/** Appareil qui montre les pages pendant la lecture d'une BD (choisi avant ou pendant la lecture) */
export const pageDeviceStore = createStore<CastDevice | null>('', null, false);

let photoTurn: Promise<void> = Promise.resolve();
let photoLast = 0;

const toDataUrl = (b: Blob) => new Promise<string>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result));
  r.onerror = () => reject(new Error(tr("Ce média n'est pas accessible depuis un autre appareil")));
  r.readAsDataURL(b);
});

/** Affiche une page de BD sur la télé. Les pages tournées très vite sont sautées : seule la dernière part. */
export function castPage(item: MediaItem | null, info: ReaderInfo, page: number, device: CastDevice): Promise<void> {
  const want = ++photoLast;
  photoTurn = photoTurn.catch(() => {}).then(async () => {
    if (want !== photoLast) return;
    const cur = castStore.get();
    const first = !cur.photo || cur.device?.id !== device.id;
    if (first) {
      initCast();
      if (device.kind === 'chromecast') await Cast.pick();
      if (cur.device) {
        if (cur.device.id !== device.id) await stopCast();
        else finish('stop');
      }
      round++;
      offset = 0;
      converting = false;
      pageDeviceStore.set(device);
    }
    const title = item?.title ?? tr("Lecture");
    castStore.set({ ...EMPTY, device: first ? device : cur.device, volume: first ? undefined : cur.volume, item: item ?? undefined, title, subtitle: tr("Page {0} / {1}", [page + 1, info.count]), image: item?.poster, state: 'paused', photo: true });
    const send = async (url: string, relay: boolean) => {
      const u = relay ? (await Renderer.relay({ url, mode: 'file', mime: undefined, title, notice: tr("Envoi vers {0}", [device.name]), host: device.host, headers: authFor(url) })).url : url;
      if (device.kind === 'chromecast') await Cast.cast({ url: u, contentType: 'image/jpeg', title, subtitle: `${page + 1} / ${info.count}` });
      else await Renderer.play({ id: device.id, url: u, mime: 'image/jpeg', title: `${title} · ${page + 1}` });
    };
    let url = info.resolveUrl ? await info.resolveUrl(page) : info.pageUrl(page);
    // Page téléchargée : elle n'existe que dans la mémoire de l'app
    if (url.startsWith('blob:')) url = await fetch(url).then((r) => r.blob()).then(toDataUrl);
    // Clé dans l'adresse (Kavita) : la télé ouvre l'image seule. Identifiants dans un en-tête : le téléphone la repasse.
    const open = !phoneOnly(url) && (/[?&]apiKey=/i.test(url) || !authFor(url));
    const tries: [string, boolean][] = [...(open && (device.kind === 'chromecast' || /^http:/i.test(url)) ? ([[url, false]] as [string, boolean][]) : []), [url, true], ...(info.altUrl ? ([[info.altUrl(page), true]] as [string, boolean][]) : [])];
    let last: Error | null = null;
    for (const [u, relay] of tries) {
      try {
        if (relay && !renderers()) continue;
        await send(u, relay);
        return;
      } catch (e) {
        last = e as Error;
        if (castCancelled(e)) break;
      }
    }
    castStore.set(EMPTY);
    pageDeviceStore.set(null);
    throw castCancelled(last) ? last! : new Error(unreadable(device, last?.message ?? ''));
  });
  return photoTurn;
}
