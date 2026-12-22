import type { MediaItem } from '@umh/types';
import { getStream } from '../direct/engine';
import { NativeAudio, nativeMusicAvailable } from '../player/nativeAudio';
import { audioStore } from '../player/audioStore';
import { castControl, castStore, isAudioItem, sentAudio } from './cast';
import { createStore, settingsStore } from './store';
import { toast } from '../ui/toast';
import { tr } from '../i18n';

/**
 * Écoute privée : l'image reste sur la télé, coupée, et le son sort du téléphone (casque, écouteurs).
 * Le téléphone lit le même titre de son côté et se cale en continu sur la position annoncée par la télé.
 */
export const privateStore = createStore<{ on: boolean; busy: boolean; delay: number; lang: string; langs: { code: string; label: string }[] }>('', { on: false, busy: false, delay: 0, lang: '', langs: [] }, false);
/** Décalage choisi à l'oreille, retenu par télé (millisecondes) */
const delays = createStore<Record<string, number>>('umh_private_delay', {}, false);

/**
 * Horloge de la télé. Les positions reçues sont en retard (réseau) et souvent arrondies à la seconde inférieure :
 * la plus avancée des dernières mesures est la plus proche de la vérité.
 */
export class TvClock {
  private seen: number[] = [];
  /** position et heure de réception, en secondes */
  add(position: number, at: number): void {
    const o = position - at;
    const best = this.offset();
    // Saut dans le film, ou télé qui a rechargé : on oublie le passé
    if (best !== null && Math.abs(o - best) > 2.5) this.seen = [];
    this.seen.push(o);
    if (this.seen.length > 12) this.seen.shift();
  }
  reset(): void {
    this.seen = [];
  }
  private offset(): number | null {
    return this.seen.length ? Math.max(...this.seen) : null;
  }
  now(at: number): number | null {
    const o = this.offset();
    return o === null ? null : o + at;
  }
  get steady(): boolean {
    return this.seen.length >= 3;
  }
}

/** Que faire d'un écart (téléphone − télé, en secondes) : sauter, ou accélérer / ralentir sans que ça s'entende */
export function correct(drift: number): { seek?: boolean; rate: number } {
  const d = Math.abs(drift);
  if (d > 1.2) return { seek: true, rate: 1 };
  if (d < 0.04) return { rate: 1 };
  const k = Math.min(0.06, Math.max(0.01, d * 0.12));
  return { rate: drift > 0 ? 1 - k : 1 + k };
}

export const privateReady = (it: MediaItem | undefined, live: boolean, photo: boolean): boolean => nativeMusicAvailable() && !!it && !live && !photo && !isAudioItem(it);

const secs = () => performance.now() / 1000;
const clock = new TvClock();
let audio: NativeAudio | null = null;
let timer = 0;
let unsub: (() => void)[] = [];
let ref = '';
let loud: number | undefined;
let run = 0;
let sought = 0;

function tick(): void {
  const c = castStore.get();
  const a = audio;
  if (!a || !privateStore.get().on) return;
  if (!c.device || c.item?.id !== ref) return void stopPrivate();
  if (c.state !== 'playing') {
    if (!a.paused) a.pause();
    clock.reset();
    return;
  }
  const tv = clock.now(secs());
  if (tv === null || a.readyState < 1) return;
  const want = tv + privateStore.get().delay / 1000;
  if (a.paused) {
    if (Math.abs(a.currentTime - want) > 0.3) a.currentTime = want;
    void a.play();
    return;
  }
  // Après un saut, le temps de remplir le tampon
  if (!clock.steady || secs() - sought < 3) return;
  const { seek, rate } = correct(a.currentTime - want);
  if (seek) {
    sought = secs();
    a.currentTime = want + 0.15;
  }
  if (Math.abs(a.playbackRate - rate) > 0.004) a.playbackRate = rate;
}

export async function startPrivate(lang?: string): Promise<void> {
  const c = castStore.get();
  if (!c.device || !c.item) return;
  const mine = ++run;
  const item = c.item;
  privateStore.set((s) => ({ ...s, busy: true }));
  try {
    const st = await getStream(item.id, { native: true });
    if (mine !== run || castStore.get().item?.id !== item.id) return;
    if (!st.url) throw new Error(tr("Son indisponible sur le téléphone"));
    const chosen = st.audioTracks.find((t) => t.id === String(sentAudio() ?? '')) ?? st.audioTracks.find((t) => t.default) ?? st.audioTracks[0];
    const code = lang ?? chosen?.language ?? '';
    const langs = [...new Map(st.audioTracks.filter((t) => t.language).map((t) => [t.language!, { code: t.language!, label: t.label }])).values()];
    if (audioStore.get().playing) audioStore.set((s) => ({ ...s, playing: false }));
    const first = !privateStore.get().on;
    audio ??= new NativeAudio('p');
    ref = item.id;
    clock.reset();
    audio.meta = { title: c.title, artist: c.device.name, artwork: c.image, hls: st.kind === 'hls', headers: st.extra?.headers as Record<string, string> | undefined, lang: code };
    audio.startAt = Math.max(0, castStore.get().position);
    audio.playbackRate = 1;
    audio.src = st.url;
    void audio.play();
    sought = secs();
    if (first) {
      loud = c.volume;
      await castControl('volume', 0);
      if (mine !== run) return;
      unsub = [
        castStore.subscribe(onCast),
        // Musique relancée dans l'app : elle a pris la place
        audioStore.subscribe(() => audioStore.get().playing && privateStore.get().on && void stopPrivate(true)),
        on(audio, 'error', () => {
          toast(tr("Le téléphone n'arrive pas à lire le son de ce titre"), 'err');
          void stopPrivate();
        }),
      ];
      timer = window.setInterval(tick, 700);
    }
    privateStore.set({ on: true, busy: false, delay: delays.get()[c.device.id] ?? 0, lang: code, langs });
  } catch (e) {
    if (mine === run) await stopPrivate();
    throw e;
  } finally {
    if (mine === run) privateStore.set((s) => ({ ...s, busy: false }));
  }
}

const on = (a: EventTarget, t: string, f: () => void) => {
  a.addEventListener(t, f);
  return () => a.removeEventListener(t, f);
};

let lastPos = -1;
function onCast(): void {
  const c = castStore.get();
  if (c.item && c.device && c.item.id !== ref) {
    // Épisode suivant : le son suit
    if (c.state === 'playing' && !privateStore.get().busy) void startPrivate(privateStore.get().lang).catch((e: Error) => toast(e.message, 'err'));
    return;
  }
  if (c.state === 'playing' && c.position !== lastPos) {
    lastPos = c.position;
    clock.add(c.position, secs());
  } else if (c.state !== 'playing') tick();
}

export async function stopPrivate(taken = false): Promise<void> {
  run++;
  window.clearInterval(timer);
  unsub.forEach((f) => f());
  unsub = [];
  const was = privateStore.get().on;
  privateStore.set((s) => ({ ...s, on: false, busy: false }));
  if (audio) {
    audio.playbackRate = 1;
    if (!taken) audio.removeAttribute('src');
    else audio.forget();
  }
  if (!was) return;
  // Le lecteur de musique recharge son titre : l'écoute privée a pris sa place
  if (audioStore.get().queue.length) audioStore.set((s) => ({ ...s, nonce: s.nonce + 1 }));
  if (castStore.get().device) await castControl('volume', loud || 0.3).catch(() => {});
}

export function setPrivateDelay(ms: number): void {
  const d = castStore.get().device;
  privateStore.set((s) => ({ ...s, delay: ms }));
  if (d) delays.set((x) => ({ ...x, [d.id]: ms }));
}

// Lecteur Android désactivé en cours de route
settingsStore.subscribe(() => privateStore.get().on && !nativeMusicAvailable() && void stopPrivate());
