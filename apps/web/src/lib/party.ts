/**
 * La même musique sur plusieurs téléphones (ou la télé) : un appareil mène, les autres lisent le même fichier, servi par
 * lui, et se calent sur sa position en permanence. Tout reste sur le Wi-Fi.
 */
import { audioStore } from '../player/audioStore';
import { AdvancedEvent, NativeAudio, nativeAudio, nativeMusicAvailable, type TrackMeta } from '../player/nativeAudio';
import { Pair, Renderer } from '../plugins';
import { toast } from '../ui/toast';
import { tr } from '../i18n';
import { askNear, knock, nearAvailable, Reception, type Near } from './near';
import { createStore } from './store';

export interface Shared { token: string; url: string; title: string; artist?: string; album?: string; art?: string; hls?: boolean; gain?: number }
interface HostState { cur?: Shared; next?: Shared; playing?: boolean; radio?: boolean; no?: boolean }

export const partyAvailable = (): boolean => nearAvailable() && nativeMusicAvailable();

/* ------------------------------------------------------ Celui qui mène */

const lent = new Map<string, { shared: Shared; tokens: string[] }>();

async function lend(t: { token: string; url: string; meta: TrackMeta }): Promise<Shared> {
  const had = lent.get(t.token);
  if (had) return had.shared;
  const { meta } = t;
  const notice = tr("Écoute à plusieurs");
  const opt = { keep: true, notice, title: meta.title };
  const a = await Renderer.relay({ ...opt, url: t.url, mode: meta.hls ? 'hls' : 'file', headers: meta.headers });
  const art = meta.artwork && /^(https?|file|content):/i.test(meta.artwork) ? await Renderer.relay({ ...opt, url: meta.artwork, mode: 'file' }).catch(() => null) : null;
  const shared: Shared = { token: t.token, url: a.url, title: meta.title, artist: meta.artist, album: meta.album, art: art?.url, hls: meta.hls, gain: meta.gain };
  lent.set(t.token, { shared, tokens: [a.token, ...(art ? [art.token] : [])] });
  return shared;
}

function takeBack(keep: string[]): void {
  for (const [k, v] of lent) {
    if (keep.includes(k)) continue;
    lent.delete(k);
    for (const token of v.tokens) void Renderer.relayStop({ token }).catch(() => {});
  }
}

let working: Promise<HostState> | null = null;
async function hostState(): Promise<HostState> {
  const s = audioStore.get();
  if (s.queue[s.index]?.extra?.radio) return { radio: true };
  const now = nativeAudio().sharing();
  if (!now) return {};
  const cur = await lend(now);
  const next = now.next && (await lend(now.next));
  takeBack([now.token, ...(now.next ? [now.next.token] : [])]);
  return { cur, next, playing: !nativeAudio().paused };
}

export const host = new Reception(
  'music',
  (_q, name) => tr("{0} veut écouter avec toi", [name]),
  // Plusieurs invités demandent en même temps : une seule préparation
  async () => (working ??= hostState().finally(() => (working = null))),
);

export async function stopHost(): Promise<void> {
  takeBack([]);
  await host.close();
}

/* ---------------------------------------------------------- Un invité */

export interface Guest { name: string; step: 'ask' | 'on'; now?: Shared; playing: boolean; held: boolean; drift: number | null; radio?: boolean }
export const partyStore = createStore<Guest | null>('', null, false);
/** Retard ajouté à la main (ms) : une enceinte Bluetooth arrive toujours après les autres */
export const partyDelay = createStore<number>('umh_party_delay', 0, false);

/** Que faire d'un écart (ici − l'autre, en ms) : sauter, ou accélérer / ralentir sans que ça s'entende */
export function steer(drift: number): { seek?: boolean; rate: number } {
  const d = Math.abs(drift);
  if (d > 350) return { seek: true, rate: 1 };
  if (d < 12) return { rate: 1 };
  const k = Math.min(0.04, Math.max(0.004, d / 4000));
  return { rate: drift > 0 ? 1 - k : 1 + k };
}

let audio: NativeAudio | null = null;
let run = 0;
let home = '';
let stops: (() => void)[] = [];
/** Titre chargé ici, désigné comme chez celui qui mène */
let loaded = '';
let movedAt = 0;
/** Temps que met un saut à faire effet sur cet appareil (ms), appris à l'usage */
let lead = 250;
let sought = 0;
let learning = false;
/** Début d'un titre : on préfère un petit saut tout de suite à dix secondes de rattrapage */
let hops = 0;

const metaFor = (s: Shared): TrackMeta => ({ title: s.title, artist: s.artist, album: s.album, artwork: s.art, hls: s.hls, gain: s.gain, exact: true });
const set = (p: Partial<Guest>) => partyStore.set((s) => s && { ...s, ...p });

export async function joinParty(n: Pick<Near, 'name' | 'url'>): Promise<void> {
  await leaveParty();
  if (host.store.get()) await stopHost();
  const mine = ++run;
  home = n.url;
  partyStore.set({ name: n.name, step: 'ask', playing: false, held: false, drift: null });
  try {
    if (!(await knock(n.url, { t: 'join' }, () => mine === run))) {
      if (mine === run) {
        partyStore.set(null);
        toast(tr("Pas de réponse de {0}", [n.name]), 'info');
      }
      return;
    }
  } catch (e) {
    if (mine === run) partyStore.set(null);
    throw e;
  }
  if (mine !== run) return;
  if (audioStore.get().playing) audioStore.set((s) => ({ ...s, playing: false }));
  audio ??= new NativeAudio('g');
  const a = audio;
  loaded = '';
  const on = (t: string, f: (e: Event) => void) => {
    a.addEventListener(t, f);
    stops.push(() => a.removeEventListener(t, f));
  };
  on('advanced', (e) => {
    loaded = (e as AdvancedEvent).next.id;
    movedAt = Date.now();
    void poll(mine);
  });
  // Pause depuis la notification ou l'écran verrouillé : seulement ici, les autres continuent
  on('pause', () => partyStore.get()?.playing && !busy && set({ held: true }));
  on('play', () => set({ held: false }));
  on('error', () => set({ drift: null }));
  // Musique relancée dans l'app : elle prend la place
  stops.push(audioStore.subscribe(() => audioStore.get().playing && void leaveParty(true)));
  const i = window.setInterval(() => void poll(mine), 1500);
  const j = window.setInterval(() => void align(mine), 1000);
  stops.push(() => window.clearInterval(i), () => window.clearInterval(j));
  set({ step: 'on' });
  await poll(mine);
}

/** Vrai pendant une pause voulue par le programme, à ne pas prendre pour celle de la personne */
let busy = false;
const quietly = (f: () => void) => {
  busy = true;
  f();
  window.setTimeout(() => (busy = false), 600);
};

let misses = 0;
let polling = false;
async function poll(mine: number): Promise<void> {
  if (mine !== run || polling) return;
  polling = true;
  try {
    const s = await askNear<HostState>(home, { t: 'state' });
    if (mine !== run || !audio) return;
    misses = 0;
    if (s.no) {
      toast(tr("{0} a arrêté l'écoute à plusieurs", [partyStore.get()?.name ?? '']), 'info');
      return void leaveParty();
    }
    set({ playing: !!s.playing, radio: s.radio });
    if (!s.cur) {
      if (!audio.paused) quietly(() => audio!.pause());
      return;
    }
    if (loaded !== s.cur.token) {
      // Enchaînement déjà fait ici, pas encore là-bas (à quelques dixièmes près) : on attend
      if (s.next?.token === loaded && Date.now() - movedAt < 4000) return;
      await load(s.cur, mine);
      if (mine !== run) return;
    }
    if (partyStore.get()?.now?.token !== s.cur.token) set({ now: s.cur });
    if (s.next) audio.setUpcoming([{ id: s.next.token, index: 0, url: s.next.url, meta: metaFor(s.next) }]);
  } catch {
    if (mine === run && ++misses > 8) {
      toast(tr("{0} ne répond plus", [partyStore.get()?.name ?? '']), 'info');
      void leaveParty();
    }
  } finally {
    polling = false;
  }
}

async function load(t: Shared, mine: number): Promise<void> {
  const c = await Pair.sync({ url: home }).catch(() => null);
  if (mine !== run || !audio) return;
  const a = audio;
  const ready = a.sharing()?.next?.url === t.url;
  loaded = t.token;
  a.meta = metaFor(t);
  // Déjà préparé : on y passe tout de suite, l'écart se règle ensuite
  a.startAt = !ready && c?.token === t.token ? Math.max(0, (c.there + (c.playing ? 600 : 0)) / 1000) : 0;
  quietly(() => (a.src = t.url));
  sought = Date.now();
  learning = false;
  hops = 2;
  if (partyStore.get()?.playing && !partyStore.get()?.held) void a.play().catch(() => {});
}

let aligning = false;
async function align(mine: number): Promise<void> {
  const g = partyStore.get();
  const a = audio;
  if (mine !== run || !a || !g || g.step !== 'on' || !loaded || a.readyState < 1 || aligning) return;
  aligning = true;
  try {
    const c = await Pair.sync({ url: home });
    if (mine !== run || c.token !== loaded) return;
    if (!c.playing) {
      if (!a.paused) {
        quietly(() => a.pause());
        a.currentTime = c.there / 1000;
      }
      return;
    }
    if (g.held) return;
    const target = c.there + partyDelay.get() * -1;
    if (a.paused) {
      a.currentTime = Math.max(0, (target + lead) / 1000);
      sought = Date.now();
      learning = true;
      hops = 2;
      void a.play().catch(() => {});
      return;
    }
    // Juste après un saut, ou réponse trop lente pour être précise
    if (!c.active || c.rtt > 150 || Date.now() - sought < 1500) return;
    const drift = c.here - target;
    set({ drift: Math.round(drift) });
    if (learning && Math.abs(drift) < 3000) lead = Math.max(0, Math.min(2500, lead - drift));
    learning = false;
    const { seek, rate } = steer(drift);
    if (seek || (hops > 0 && Math.abs(drift) > 90)) {
      hops--;
      a.currentTime = Math.max(0, (target + lead) / 1000);
      sought = Date.now();
      learning = true;
    }
    else hops = 0;
    const want = c.rate * rate;
    if (Math.abs(a.playbackRate - want) > 0.002) a.playbackRate = want;
  } catch {
    /* mesure perdue : la suivante arrive dans une seconde */
  } finally {
    aligning = false;
  }
}

/** Pause ou reprise de cet appareil seulement */
export function holdParty(held: boolean): void {
  set({ held });
  if (held) quietly(() => audio?.pause());
}

export async function leaveParty(taken = false): Promise<void> {
  const g = partyStore.get();
  run++;
  stops.forEach((f) => f());
  stops = [];
  loaded = '';
  misses = 0;
  if (!g) return;
  partyStore.set(null);
  void askNear(home, { t: 'bye' }).catch(() => {});
  if (!audio) return;
  audio.playbackRate = 1;
  if (taken) audio.forget();
  else audio.removeAttribute('src');
  // Le lecteur de musique recharge son titre : l'écoute à plusieurs avait pris sa place
  if (audioStore.get().queue.length) audioStore.set((s) => ({ ...s, nonce: s.nonce + 1 }));
}
