import type { MediaItem } from '@umh/types';
import { splitRef } from '@umh/types';
import { createStore } from './store';
import { navigate, routes } from './router';
import { getSources, syncApi } from '../direct/engine';
import { toast } from '../ui/toast';
import { tr } from '../i18n';

/**
 * Regarder à plusieurs (SyncPlay de Jellyfin) : lecture, pause et position partagées entre les appareils d'un
 * groupe. Le serveur décide de l'heure exacte de chaque action ; ici on cale l'horloge sur la sienne, on
 * applique ses ordres au lecteur et on lui transmet ce que fait l'utilisateur.
 */
export interface SyncApi {
  socketUrl: string;
  req<T = unknown>(method: string, path: string, body?: unknown): Promise<T>;
}
export interface SyncGroup { GroupId: string; GroupName: string; State: string; Participants: string[] }
export interface SyncState {
  source: string;
  group: { id: string; name: string; participants: string[] } | null;
  /** Titre lancé par le groupe */
  ref?: string;
  /** Le groupe attend qu'un appareil soit prêt */
  waiting?: boolean;
  /** Ce téléphone est dans le lecteur */
  attached?: boolean;
}

export const syncStore = createStore<SyncState>('umh_sync_tmp', { source: '', group: null }, false);
syncStore.set({ source: '', group: null });

const TICKS = 10_000_000;
type Cmd = { When: string; PositionTicks: number; Command: 'Unpause' | 'Pause' | 'Seek' | 'Stop'; PlaylistItemId: string };
interface Queue { ref: string; plid: string; start: number; updated: number }

let api: SyncApi | null = null;
let ws: WebSocket | null = null;
let keepAlive: number | undefined;
let clock: number | undefined;
let retry = 0;
let reconnect: number | undefined;
/** Heure du serveur − heure de l'appareil (ms) */
let offset = 0;
let queue: Queue | null = null;
let player: SyncPlayer | null = null;

const serverNow = () => Date.now() + offset;
const iso = () => new Date(serverNow()).toISOString();
const post = (path: string, body?: unknown) => api?.req('POST', `/SyncPlay/${path}`, body).catch(() => {});
const set = (p: Partial<SyncState>) => syncStore.set((s) => ({ ...s, ...p }));

/** Décalage d'horloge : la mesure la plus rapide de la série est la plus juste */
export function bestOffset(samples: { sent: number; received: number; serverIn: number; serverOut: number }[]): { offset: number; rtt: number } | null {
  let best: { offset: number; rtt: number } | null = null;
  for (const s of samples) {
    const rtt = s.received - s.sent - (s.serverOut - s.serverIn);
    if (!Number.isFinite(rtt) || rtt < 0) continue;
    if (!best || rtt < best.rtt) best = { rtt, offset: (s.serverIn - s.sent + (s.serverOut - s.received)) / 2 };
  }
  return best;
}

async function syncClock(rounds = 4): Promise<void> {
  const out = [];
  for (let i = 0; i < rounds && api; i++) {
    const sent = Date.now();
    const r = await api.req<{ RequestReceptionTime: string; ResponseTransmissionTime: string }>('GET', '/GetUtcTime').catch(() => null);
    if (r) out.push({ sent, received: Date.now(), serverIn: Date.parse(r.RequestReceptionTime), serverOut: Date.parse(r.ResponseTransmissionTime) });
  }
  const b = bestOffset(out);
  if (!b) return;
  offset = b.offset;
  void post('Ping', { Ping: Math.round(b.rtt / 2) });
}

/* ------------------------------------------------------------- Connexion */

function openSocket(): Promise<void> {
  return new Promise((resolve, reject) => {
    const s = new WebSocket(api!.socketUrl);
    ws = s;
    const t = window.setTimeout(() => s.close(), 10000);
    s.onopen = () => {
      window.clearTimeout(t);
      retry = 0;
      resolve();
    };
    s.onmessage = (e) => {
      try {
        onMessage(JSON.parse(String(e.data)) as { MessageType: string; Data: unknown });
      } catch {
        /* message inconnu */
      }
    };
    s.onclose = () => {
      window.clearTimeout(t);
      window.clearInterval(keepAlive);
      reject(new Error(tr("Connexion au serveur impossible pour regarder à plusieurs")));
      if (ws !== s) return;
      ws = null;
      if (syncStore.get().group) scheduleReconnect();
    };
  });
}

/** Réseau coupé pendant la séance : on revient dans le même groupe */
function scheduleReconnect(): void {
  window.clearTimeout(reconnect);
  if (retry >= 6) {
    toast(tr("Connexion au groupe perdue"), 'err');
    reset();
    return;
  }
  reconnect = window.setTimeout(async () => {
    const g = syncStore.get().group;
    if (!g || !api) return;
    try {
      await openSocket();
      await syncClock();
      await api.req('POST', '/SyncPlay/Join', { GroupId: g.id });
      player?.resync();
    } catch {
      /* onclose relance la tentative suivante */
    }
  }, 1000 * 2 ** retry++);
}

async function connect(source: string): Promise<void> {
  if (api && ws?.readyState === WebSocket.OPEN && syncStore.get().source === source) return;
  if (syncStore.get().group) await leaveGroup();
  reset();
  const a = await syncApi(source);
  if (!a) throw new Error(tr("Seul un serveur Jellyfin permet de regarder à plusieurs"));
  api = a;
  set({ source });
  await openSocket();
  await syncClock();
  window.clearInterval(clock);
  clock = window.setInterval(() => void syncClock(), 60_000);
}

function reset(): void {
  window.clearInterval(clock);
  window.clearInterval(keepAlive);
  window.clearTimeout(reconnect);
  const s = ws;
  ws = null;
  s?.close();
  api = null;
  queue = null;
  retry = 0;
  player?.free();
  syncStore.set({ source: '', group: null, attached: !!player });
}

/** Sources qui permettent de regarder à plusieurs */
export async function syncSources(): Promise<{ id: string; name: string }[]> {
  return (await getSources()).filter((s) => s.type === 'jellyfin' && s.enabled).map((s) => ({ id: s.id, name: s.name }));
}

export async function listGroups(source: string): Promise<SyncGroup[]> {
  const a = api && syncStore.get().source === source ? api : await syncApi(source);
  if (!a) return [];
  const l = await a.req<SyncGroup[]>('GET', '/SyncPlay/List');
  return Array.isArray(l) ? l : [];
}

const joined = () =>
  new Promise<void>((resolve, reject) => {
    if (syncStore.get().group) return resolve();
    const off = syncStore.subscribe(() => {
      if (!syncStore.get().group) return;
      done();
      resolve();
    });
    const t = window.setTimeout(() => {
      done();
      reject(new Error(tr("Le serveur n'a pas accepté l'entrée dans le groupe")));
    }, 8000);
    const done = () => {
      off();
      window.clearTimeout(t);
    };
  });

export async function createGroup(source: string, name: string): Promise<void> {
  await connect(source);
  if (syncStore.get().group) await leaveGroup(true);
  const ok = joined();
  ok.catch(() => {});
  await api!.req('POST', '/SyncPlay/New', { GroupName: name });
  await ok;
}

export async function joinGroup(source: string, id: string): Promise<void> {
  await connect(source);
  if (syncStore.get().group?.id === id) return;
  if (syncStore.get().group) await leaveGroup(true);
  const ok = joined();
  ok.catch(() => {});
  await api!.req('POST', '/SyncPlay/Join', { GroupId: id });
  await ok;
}

export async function leaveGroup(keepSocket = false): Promise<void> {
  await post('Leave');
  queue = null;
  if (keepSocket) set({ group: null, ref: undefined, waiting: false });
  else reset();
}

/** Retour dans le lecteur, là où en est le groupe */
export function rejoin(): void {
  if (queue) navigate(routes.play(queue.ref, `&start=${Math.max(0, Math.floor(player?.expected() ?? queue.start))}`));
}

/* -------------------------------------------------------------- Messages */

function onMessage(m: { MessageType: string; Data: unknown }): void {
  if (m.MessageType === 'ForceKeepAlive') {
    window.clearInterval(keepAlive);
    keepAlive = window.setInterval(() => ws?.readyState === WebSocket.OPEN && ws.send('{"MessageType":"KeepAlive"}'), Math.max(5, Number(m.Data) / 2) * 1000);
  } else if (m.MessageType === 'SyncPlayCommand') {
    const c = m.Data as Cmd;
    if (queue && c.PlaylistItemId.replace(/-/g, '') === queue.plid) player?.command(c);
  } else if (m.MessageType === 'SyncPlayGroupUpdate') {
    onUpdate(m.Data as { GroupId: string; Type: string; Data: unknown });
  }
}

function onUpdate(u: { GroupId: string; Type: string; Data: unknown }): void {
  const s = syncStore.get();
  switch (u.Type) {
    case 'GroupJoined': {
      const g = u.Data as SyncGroup;
      set({ group: { id: g.GroupId, name: g.GroupName, participants: g.Participants }, waiting: g.State === 'Waiting' });
      if (!player) void post('SetIgnoreWait', { IgnoreWait: true });
      // Déjà dans le lecteur en créant le groupe : c'est ce titre qu'on regarde ensemble
      else window.setTimeout(() => player && player.follow(), 1200);
      break;
    }
    case 'UserJoined':
    case 'UserLeft': {
      if (!s.group) break;
      const who = String(u.Data);
      const p = [...s.group.participants];
      if (u.Type === 'UserJoined') p.push(who);
      else if (p.includes(who)) p.splice(p.indexOf(who), 1);
      set({ group: { ...s.group, participants: p } });
      toast(u.Type === 'UserJoined' ? tr("{0} a rejoint le groupe", [who]) : tr("{0} a quitté le groupe", [who]), 'info');
      break;
    }
    case 'StateUpdate':
      set({ waiting: (u.Data as { State: string }).State === 'Waiting' });
      break;
    case 'PlayQueue':
      onQueue(u.Data as { LastUpdate: string; Playlist: { ItemId: string; PlaylistItemId: string }[]; PlayingItemIndex: number; StartPositionTicks: number });
      break;
    case 'GroupLeft':
    case 'NotInGroup':
    case 'GroupDoesNotExist':
      if (s.group) {
        if (u.Type !== 'GroupLeft') toast(tr("Ce groupe n'existe plus"), 'info');
        queue = null;
        set({ group: null, ref: undefined, waiting: false });
        player?.free();
      }
      break;
    case 'LibraryAccessDenied':
    case 'CreateGroupDenied':
    case 'JoinGroupDenied':
      toast(tr("Ton compte Jellyfin n'a pas le droit de faire ça (SyncPlay ou bibliothèque non autorisée)"), 'err');
      break;
  }
}

function onQueue(q: { LastUpdate: string; Playlist: { ItemId: string; PlaylistItemId: string }[]; PlayingItemIndex: number; StartPositionTicks: number }): void {
  const it = q.Playlist[q.PlayingItemIndex];
  const updated = Date.parse(q.LastUpdate);
  if (!it || (queue && updated < queue.updated)) return;
  const plid = it.PlaylistItemId.replace(/-/g, '');
  const same = queue?.plid === plid;
  queue = { ref: `${syncStore.get().source}:${it.ItemId.replace(/-/g, '')}`, plid, start: q.StartPositionTicks / TICKS, updated };
  set({ ref: queue.ref });
  if (player?.ref === queue.ref) player.newItem(queue.start);
  else if (!same) navigate(routes.play(queue.ref, `&start=${Math.floor(queue.start)}`), !!player);
}

/* --------------------------------------------------------------- Lecteur */

/** Écart à rattraper en accélérant ou ralentissant à peine (invisible) ; au-delà, on se déplace */
export function correction(diff: number): { rate?: number; seek?: boolean } {
  const a = Math.abs(diff);
  if (a > 2.5) return { seek: true };
  if (a < 0.08) return { rate: 1 };
  return { rate: 1 - Math.sign(diff) * Math.min(0.08, a / 6) };
}

export class SyncPlayer {
  private want: 'play' | 'pause' = 'pause';
  /** Chargement ou changement de titre : le serveur donnera le départ quand tout le monde sera prêt */
  private hold = true;
  private needReady = true;
  private stalled = true;
  private stalledAt = 0;
  private buffering = false;
  /** Position de référence donnée par le serveur (`at` = heure du serveur) */
  private base: { pos: number; at: number } | null = null;
  /** Actions faites par nous, à ne pas prendre pour celles de l'utilisateur */
  private quiet = 0;
  private seekAt = 0;
  private lastFix = 0;
  private timer: number | undefined;
  private tickId: number;
  private off: (() => void)[] = [];

  constructor(readonly ref: string, private el: HTMLVideoElement) {
    const on = (t: string, f: () => void) => {
      el.addEventListener(t, f);
      this.off.push(() => el.removeEventListener(t, f));
    };
    on('play', () => this.onPlay());
    on('pause', () => this.onPause());
    on('seeking', () => this.onSeek());
    on('waiting', () => {
      this.stalled = true;
      this.stalledAt = Date.now();
    });
    const ok = () => {
      this.stalled = false;
      if (this.active && this.want === 'pause' && !this.el.paused) this.ownPause();
    };
    on('playing', ok);
    on('canplay', ok);
    on('seeked', ok);
    this.stalled = el.readyState < 3;
    this.tickId = window.setInterval(() => this.tick(), 250);
  }

  private get active(): boolean {
    const s = syncStore.get();
    return !!s.group && this.ref.startsWith(`${s.source}:`);
  }

  private mine(ms = 800): void {
    this.quiet = Date.now() + ms;
  }
  private ownPause(): void {
    this.mine();
    this.el.pause();
  }
  private ownPlay(): void {
    this.mine();
    void this.el.play().catch(() => {});
  }
  private ownSeek(t: number): void {
    this.mine();
    this.seekAt = Date.now();
    this.stalled = true;
    this.stalledAt = Date.now();
    this.el.currentTime = Math.max(0, t);
  }

  /** Position où en est le groupe */
  expected(): number {
    if (!this.base) return this.el.currentTime;
    return this.want === 'play' ? this.base.pos + Math.max(0, serverNow() - this.base.at) / 1000 : this.base.pos;
  }

  private body(playing = !this.el.paused) {
    return { When: iso(), PositionTicks: Math.round(this.el.currentTime * TICKS), IsPlaying: playing, PlaylistItemId: queue?.plid };
  }

  /** Le titre de ce lecteur devient celui du groupe, ou on rejoint celui du groupe */
  follow(): void {
    if (player !== this || !syncStore.get().group) return;
    if (!queue) this.active && this.propose();
    else if (queue.ref !== this.ref) navigate(routes.play(queue.ref, `&start=${Math.floor(queue.start)}`), true);
  }

  propose(): void {
    this.hold = true;
    this.want = 'pause';
    this.needReady = false;
    this.ownPause();
    void post('SetNewQueue', { PlayingQueue: [splitRef(this.ref).localId], PlayingItemPosition: 0, StartPositionTicks: Math.round(this.el.currentTime * TICKS) });
  }

  newItem(start: number): void {
    this.hold = true;
    this.want = 'pause';
    this.base = { pos: start, at: serverNow() };
    if (this.el.readyState >= 1 && Math.abs(this.el.currentTime - start) > 1) this.ownSeek(start);
    if (!this.el.paused && this.el.readyState >= 3) this.ownPause();
    this.needReady = true;
  }

  resync(): void {
    this.needReady = true;
  }

  /** Groupe quitté : le lecteur redevient normal */
  free(): void {
    window.clearTimeout(this.timer);
    this.hold = false;
    this.needReady = false;
    this.buffering = false;
    this.base = null;
    if (this.el.playbackRate !== 1) this.el.playbackRate = 1;
  }

  command(c: Cmd): void {
    window.clearTimeout(this.timer);
    const at = Date.parse(c.When);
    const pos = c.PositionTicks / TICKS;
    const delay = at - serverNow();
    if (c.Command === 'Unpause') {
      this.hold = false;
      this.base = { pos, at };
      this.buffering = false;
      const go = () => {
        this.want = 'play';
        const target = this.expected();
        if (Math.abs(this.el.currentTime - target) > 0.5) this.ownSeek(target);
        if (this.el.paused) this.ownPlay();
      };
      if (delay > 0) {
        if (this.el.paused && Math.abs(this.el.currentTime - pos) > 0.3) this.ownSeek(pos);
        this.timer = window.setTimeout(go, delay);
      } else go();
    } else if (c.Command === 'Pause') {
      const go = () => {
        this.want = 'pause';
        this.base = { pos, at };
        this.el.playbackRate = 1;
        if (!this.el.paused) this.ownPause();
        if (Math.abs(this.el.currentTime - pos) > 0.3) this.ownSeek(pos);
      };
      if (delay > 0) this.timer = window.setTimeout(go, delay);
      else go();
    } else if (c.Command === 'Seek') {
      this.want = 'pause';
      this.hold = true;
      this.base = { pos, at };
      this.el.playbackRate = 1;
      if (!this.el.paused) this.ownPause();
      this.ownSeek(pos);
      this.needReady = true;
    } else if (!this.el.paused) {
      this.want = 'pause';
      this.ownPause();
    }
  }

  private onPlay(): void {
    if (!this.active || Date.now() < this.quiet || this.want === 'play') return;
    if (this.hold) {
      // Encore en chargement : la lecture partira avec les autres
      if (this.el.readyState >= 3) this.ownPause();
      return;
    }
    this.ownPause();
    void post('Unpause');
  }

  private onPause(): void {
    if (!this.active || Date.now() < this.quiet || this.want !== 'play' || this.hold || this.el.ended) return;
    if (this.el.duration && this.el.currentTime >= this.el.duration - 0.6) return;
    this.base = { pos: this.el.currentTime, at: serverNow() };
    this.want = 'pause';
    void post('Pause');
  }

  private onSeek(): void {
    if (!this.active || this.hold || Date.now() < this.quiet) return;
    const t = this.el.currentTime;
    if (Math.abs(t - this.expected()) < 1.2) return;
    this.mine();
    this.seekAt = Date.now();
    this.base = { pos: t, at: serverNow() };
    void post('Seek', { PositionTicks: Math.round(t * TICKS) });
  }

  private tick(): void {
    if (!this.active || !queue || queue.ref !== this.ref) return;
    const now = Date.now();
    if (this.needReady) {
      // Certains lecteurs ne préviennent pas après un déplacement dans le tampon : 3 s suffisent
      if (this.el.readyState < 3 || (this.stalled && now - this.seekAt < 3000)) return;
      if (!this.el.paused) {
        this.ownPause();
        return;
      }
      this.needReady = false;
      this.buffering = false;
      void post('Ready', this.body(false));
      return;
    }
    if (this.want !== 'play' && !this.buffering) return;
    if (this.stalled && !this.buffering && now - this.stalledAt > 1200) {
      // Ça rame ici : tout le monde attend
      this.buffering = true;
      void post('Buffering', this.body());
      return;
    }
    if (this.buffering) {
      if (this.stalled) return;
      this.buffering = false;
      void post('Ready', this.body());
      return;
    }
    if (this.stalled || this.el.paused || now < this.quiet || !this.base || serverNow() < this.base.at) return;
    const fix = correction(this.el.currentTime - this.expected());
    if (fix.seek) {
      if (now - this.lastFix < 8000) return;
      this.lastFix = now;
      this.ownSeek(this.expected() + 0.2);
    } else if (fix.rate !== undefined && Math.abs(this.el.playbackRate - fix.rate) > 0.012) this.el.playbackRate = fix.rate;
  }

  destroy(): void {
    window.clearTimeout(this.timer);
    window.clearInterval(this.tickId);
    this.off.forEach((f) => f());
  }
}

/** Le lecteur s'ouvre : suit le groupe s'il y en a un (ou s'il est créé ensuite). Renvoie de quoi le détacher. */
export function attachSync(item: MediaItem, el: HTMLVideoElement): () => void {
  const p = new SyncPlayer(item.id, el);
  player = p;
  set({ attached: true });
  let t: number | undefined;
  const st = syncStore.get();
  if (st.group && item.id.startsWith(`${st.source}:`)) {
    void post('SetIgnoreWait', { IgnoreWait: false });
    el.playbackRate = 1;
    if (queue?.ref === item.id) p.resync();
    // Autre titre choisi (ou épisode suivant) : proposé au groupe. Petit délai au hasard : si tous les appareils
    // passent à l'épisode suivant en même temps, un seul le propose.
    else t = window.setTimeout(() => player === p && syncStore.get().group && queue?.ref !== item.id && p.propose(), queue ? 200 + Math.random() * 1200 : 0);
  }
  return () => {
    window.clearTimeout(t);
    p.destroy();
    if (player !== p) return;
    player = null;
    set({ attached: false });
    // Laisse le temps à un changement d'épisode ; sinon le groupe continue sans nous attendre
    window.setTimeout(() => {
      if (!player && syncStore.get().group) void post('SetIgnoreWait', { IgnoreWait: true });
    }, 1500);
  };
}
