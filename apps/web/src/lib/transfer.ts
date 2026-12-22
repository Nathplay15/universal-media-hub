/** Téléchargements envoyés d'un appareil à l'autre par le Wi-Fi, sans repasser par le serveur ni par Internet */
import { splitRef, type MediaItem } from '@umh/types';
import { getSources } from '../direct/engine';
import { httpBlob } from '../direct/http';
import { Downloads, Renderer } from '../plugins';
import { toast } from '../ui/toast';
import { tr } from '../i18n';
import { downloadsStore, fmtBytes, refreshDownloads, type DownloadEntry } from './downloads';
import { askNear, knock, Reception, type Near, type Question } from './near';
import { createStore, settingsStore } from './store';
import { sourceKey } from './tvRemote';

export interface Wire {
  /** Désigne le titre pendant l'envoi */
  id: string;
  /** Même serveur sur les deux appareils : le titre garde sa place et son avancement */
  source?: string;
  localId?: string;
  item: Partial<MediaItem>;
  files: { url: string; name: string; duration?: number }[];
  art?: string;
  bytes: number;
  quality?: string;
  chapters?: DownloadEntry['chapters'];
}

/** BD rangées page par page et chaînes en plusieurs pistes : pas un simple fichier */
export const canSend = (d: DownloadEntry): boolean => d.state === 'done' && d.kind !== 'pages' && !d.path.endsWith('.m3u8');

const KEEP: (keyof MediaItem)[] = ['type', 'title', 'year', 'duration', 'artist', 'album', 'seriesTitle', 'seasonNumber', 'episodeNumber', 'genres', 'rating'];
export function wireItem(it: MediaItem): Partial<MediaItem> {
  const out: Record<string, unknown> = Object.fromEntries(KEEP.filter((k) => it[k] !== undefined).map((k) => [k, it[k]]));
  if (it.overview) out.overview = it.overview.slice(0, 700);
  return out as Partial<MediaItem>;
}

const hash = (s: string) => {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(36);
};

/* --------------------------------------------------------------- Réception */

/** Titres reçus de chaque appareil : id d'envoi → référence d'ici */
const received = new Map<string, Map<string, string>>();

async function smallArt(url: string): Promise<string | undefined> {
  const b = await httpBlob(url, { timeoutMs: 15_000 });
  const bmp = await createImageBitmap(b);
  const k = Math.min(1, 320 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.75);
}

export async function takeItem(w: Wire, me: string): Promise<{ ok: boolean; had?: boolean }> {
  const src = w.source ? (await getSources()).find((s) => sourceKey(s) === w.source) : undefined;
  const ref = src && w.localId ? `${src.id}:${w.localId}` : `rec:n${hash(me + w.id)}`;
  const mine = received.get(me) ?? new Map<string, string>();
  received.set(me, mine);
  mine.set(w.id, ref);
  if (downloadsStore.get()[ref]) return { ok: true, had: true };
  // Seulement des fichiers servis par un appareil du réseau, jamais une adresse quelconque
  if (!w.files.length || !w.files.every((f) => /^http:\/\/[\d.]+:\d+\/c\/k[0-9a-f]+\//.test(f.url))) return { ok: false };
  const done: NonNullable<DownloadEntry['parts']> = [];
  const taken = new Set(Object.values(downloadsStore.get()).flatMap((d) => [d.path, ...(d.parts ?? []).map((p) => p.path)]).map((p) => p.split('/').pop()));
  for (const f of w.files) {
    const name = taken.has(f.name) ? f.name.replace(/(\.\w+)?$/, ` (${hash(ref)})$1`) : f.name;
    const r = await Downloads.start({ url: f.url, fileName: name, title: w.item.title, wifiOnly: false, volume: settingsStore.get().downloadVolume });
    done.push({ dmId: r.id, path: r.path, duration: f.duration ?? 0 });
  }
  const item = { ...w.item, id: ref, provider: ref.split(':')[0], title: w.item.title ?? '?', type: w.item.type ?? 'video' } as MediaItem;
  downloadsStore.set((cur) => ({ ...cur, [ref]: { ref, item, dmId: done[0].dmId, path: done[0].path, state: 'queued', bytes: 0, total: w.bytes, addedAt: new Date().toISOString(), quality: w.quality, chapters: w.chapters, parts: done.length > 1 ? done : undefined } }));
  if (w.art) void smallArt(w.art).then((poster) => downloadsStore.set((cur) => (cur[ref] ? { ...cur, [ref]: { ...cur[ref], item: { ...cur[ref].item, poster } } } : cur))).catch(() => {});
  return { ok: true };
}

export interface Progress { state: DownloadEntry['state'] | 'gone'; bytes: number; total: number }
async function progress(me: string): Promise<Record<string, Progress>> {
  await refreshDownloads().catch(() => {});
  const all = downloadsStore.get();
  return Object.fromEntries([...(received.get(me) ?? [])].map(([id, ref]) => [id, all[ref] ? { state: all[ref].state, bytes: all[ref].bytes, total: all[ref].total } : { state: 'gone', bytes: 0, total: 0 }]));
}

export const inbox = new Reception(
  'files',
  (q, name) => tr("{0} veut t'envoyer {1} titre(s) ({2})", [name, Number(q.count) || 0, fmtBytes(Number(q.bytes) || 0)]),
  async (q, me) => (q.t === 'item' ? takeItem(q.item as Wire, me) : q.t === 'progress' ? progress(me) : {}),
);

/* ------------------------------------------------------------------- Envoi */

export interface Sending { to: string; step: 'ask' | 'on' | 'done'; bytes: number; total: number; done: number; failed: number; count: number }
export const sendingStore = createStore<Sending | null>('', null, false);
let run = 0;

export function stopSending(): void {
  run++;
  sendingStore.set(null);
}

export async function sendTo(n: Pick<Near, 'name' | 'url'>, list: DownloadEntry[]): Promise<void> {
  const mine = ++run;
  const alive = () => mine === run;
  const total = list.reduce((a, d) => a + (d.bytes || d.total), 0);
  sendingStore.set({ to: n.name, step: 'ask', bytes: 0, total, done: 0, failed: 0, count: list.length });
  const tokens: string[] = [];
  const lend = async (url: string) => {
    const r = await Renderer.relay({ url, mode: 'file', keep: true, title: tr("Envoi vers {0}", [n.name]), notice: tr("Envoi vers {0}", [n.name]) });
    tokens.push(r.token);
    return r.url;
  };
  const ask = <T,>(q: Question) => askNear<T>(n.url, q);
  try {
    if (!(await knock(n.url, { t: 'offer', count: list.length, bytes: total }, alive))) {
      if (alive()) throw new Error(tr("Pas de réponse de {0}", [n.name]));
      return;
    }
    const sources = await getSources();
    for (const [i, d] of list.entries()) {
      if (!alive()) return;
      const { instanceId, localId } = splitRef(d.ref);
      const s = sources.find((x) => x.id === instanceId);
      const files: Wire['files'] = [];
      for (const p of d.parts ?? [{ path: d.path, duration: undefined }]) files.push({ url: await lend(`file://${encodeURI(p.path)}`), name: p.path.split('/').pop() ?? 'media', duration: p.duration });
      const art = d.item.poster ?? d.item.thumb;
      const w: Wire = { id: String(i), source: s && sourceKey(s), localId: s && localId, item: wireItem(d.item), files, art: art && /^(https?|data):/i.test(art) && art.length < 200_000 ? await lend(art).catch(() => undefined) : undefined, bytes: d.bytes || d.total, quality: d.quality, chapters: d.chapters?.slice(0, 80) };
      const r = await ask<{ ok?: boolean }>({ t: 'item', item: w });
      if (!r.ok) throw new Error(tr("{0} n'a pas pu recevoir ce titre", [n.name]));
    }
    let misses = 0;
    while (alive()) {
      const p = await ask<Record<string, Progress>>({ t: 'progress' }).catch(() => null);
      if (!p && ++misses > 20) throw new Error(tr("{0} ne répond plus", [n.name]));
      if (p) {
        misses = 0;
        const l = Object.values(p);
        const done = l.filter((x) => x.state === 'done').length;
        const failed = l.filter((x) => x.state === 'failed' || x.state === 'gone').length;
        const over = l.length >= list.length && done + failed >= l.length;
        if (alive()) sendingStore.set((x) => x && { ...x, step: over ? 'done' : 'on', bytes: l.reduce((a, y) => a + y.bytes, 0), done, failed });
        if (over) {
          void ask({ t: 'bye' }).catch(() => {});
          toast(failed ? tr("{0} titre(s) non reçu(s)", [failed]) : tr("Tout est arrivé sur {0}", [n.name]), failed ? 'err' : 'ok');
          return;
        }
      }
      await new Promise((f) => window.setTimeout(f, 1200));
    }
  } catch (e) {
    if (alive()) sendingStore.set(null);
    throw e;
  } finally {
    for (const token of tokens) void Renderer.relayStop({ token }).catch(() => {});
  }
}
