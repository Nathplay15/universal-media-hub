/**
 * File de soirée : les invités scannent un code, cherchent un titre dans la musique de la maison, l'ajoutent et votent
 * pour le suivant. Page servie par l'appareil sur le Wi-Fi, comme le mode invité ; rien d'autre n'est accessible.
 */
import type { MediaItem } from '@umh/types';
import { search } from '../direct/engine';
import { audioStore, enqueue, skip } from '../player/audioStore';
import { Pair } from '../plugins';
import { toast } from '../ui/toast';
import { tr } from '../i18n';
import { guestAvailable, guestRows, type GuestRow } from './guest';
import { jukeboxPageHtml } from './jukeboxPage';
import { createStore } from './store';

export interface Wish { item: MediaItem; name: string; by: string; /** Ordre d'arrivée */ at: number; votes: string[] }
export const jukeStore = createStore<{ url: string; list: Wish[] } | null>('', null, false);
export const jukeAvailable = guestAvailable;

const HOURS = 12;
/** Titres en attente par personne */
const MINE = 3;
const shown = new Map<string, MediaItem>();
let turn = 0;

/** Les plus demandés d'abord ; à égalité, le premier arrivé */
export const byVotes = (l: Wish[]): Wish[] => [...l].sort((a, b) => b.votes.length - a.votes.length || a.at - b.at);

/** La file de lecture avec les demandes juste après le titre en cours */
export function placed(queue: MediaItem[], index: number, list: Wish[]): MediaItem[] {
  const ids = new Set(list.map((w) => w.item.id));
  return [...queue.slice(0, index + 1), ...byVotes(list).map((w) => w.item), ...queue.slice(index + 1).filter((x) => !ids.has(x.id))];
}

function apply(list: Wish[]): void {
  const s = jukeStore.get();
  if (!s) return;
  jukeStore.set({ ...s, list: byVotes(list) });
  const a = audioStore.get();
  if (a.queue.length) audioStore.set((x) => ({ ...x, queue: placed(x.queue, x.index, list), shuffleNext: undefined }));
}

const clean = (s: unknown, n: number) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
/** Demande ou vote reçu de la page ; renvoie ce qui a été refusé (exporté pour les tests) */
export function jukeSubmit(f: Record<string, string>): string | null {
  const s = jukeStore.get();
  const item = shown.get(clean(f.i, 12));
  const by = clean(f.c, 24);
  if (!s || !item || by.length < 6) return 'no';
  window.dispatchEvent(new Event('umh-activity'));
  const had = s.list.find((w) => w.item.id === item.id);
  if (had) {
    // Un vote par personne ; un second appui le retire
    const votes = had.votes.includes(by) ? had.votes.filter((v) => v !== by) : [...had.votes, by];
    if (had.by === by) return 'mine';
    apply(s.list.map((w) => (w === had ? { ...w, votes } : w)));
    return null;
  }
  if (s.list.filter((w) => w.by === by).length >= MINE) return 'many';
  if (s.list.length >= 60) return 'full';
  const name = clean(f.n, 30) || tr("Un invité");
  const a = audioStore.get();
  if (a.playing && a.queue[a.index]?.id === item.id) return 'now';
  // Silence : le titre commence tout de suite
  const over = !a.playing && a.index >= a.queue.length - 1 && a.duration > 0 && a.position >= a.duration - 3;
  if (!a.queue.length) enqueue([item]);
  else {
    apply([...s.list, { item, name, by, at: ++turn, votes: [by] }]);
    if (over) skip(1);
  }
  toast(tr("{0} ajoute « {1} »", [name, item.title]), 'info');
  return null;
}
export const dropWish = (w: Wish): void => {
  const s = jukeStore.get();
  if (!s) return;
  jukeStore.set({ ...s, list: s.list.filter((x) => x !== w) });
  audioStore.set((a) => ({ ...a, queue: a.queue.filter((x, i) => i <= a.index || x.id !== w.item.id) }));
};

interface JukeRow extends GuestRow { v?: number; me?: boolean; own?: boolean; by?: string }
async function answer(rid: string, q: string): Promise<void> {
  const rows = (items: MediaItem[]) => {
    const r = guestRows(items);
    r.rows.forEach((x, n) => shown.set(x.i, items[n]));
    return r;
  };
  if (q.startsWith('~')) {
    const me = q.slice(1, 25);
    const a = audioStore.get();
    const now = a.queue[a.index];
    const list = jukeStore.get()?.list ?? [];
    const n = rows([...(now ? [now] : []), ...list.map((w) => w.item)].filter((x) => x.type === 'track'));
    const own = n.rows.slice(now?.type === 'track' ? 1 : 0).map((x, i): JukeRow => ({ ...x, v: list[i].votes.length, me: list[i].votes.includes(me), own: list[i].by === me, by: list[i].name }));
    return Pair.reply({ id: 'queue', rid, body: JSON.stringify({ now: now?.type === 'track' ? n.rows[0] : null, list: own }), images: n.images });
  }
  const text = q.trim().slice(0, 80);
  const items = text.length > 1 ? (await search(text, 80).catch(() => [] as MediaItem[])).filter((x) => x.type === 'track' && !x.extra?.radio && !x.extra?.podcast) : [];
  const r = rows(items.slice(0, 40));
  await Pair.reply({ id: 'queue', rid, body: JSON.stringify({ items: r.rows }), images: r.images });
}

let undo: (() => void)[] = [];
export async function startJuke(): Promise<void> {
  if (jukeStore.get()) return;
  const a = await Pair.addListener('ask', (e) => e.id === 'queue' && void answer(e.rid, e.q).catch(() => {}));
  const b = await Pair.addListener('submit', (e) => {
    if (e.id === 'queue') jukeSubmit(e.fields);
  });
  undo = [() => void a.remove(), () => void b.remove()];
  try {
    const r = await Pair.start({ id: 'queue', page: jukeboxPageHtml(MINE), done: 'OK' });
    // L'ordre vient des votes
    audioStore.set((s) => ({ ...s, shuffle: false, shuffleNext: undefined }));
    jukeStore.set({ url: r.url, list: [] });
  } catch (e) {
    undo.forEach((f) => f());
    throw e;
  }
  // Un titre demandé commence : sa demande est servie
  undo.push(audioStore.subscribe(() => {
    const s = jukeStore.get();
    const x = audioStore.get();
    const cur = x.queue[x.index]?.id;
    if (s && cur && s.list.some((w) => w.item.id === cur)) jukeStore.set({ ...s, list: s.list.filter((w) => w.item.id !== cur) });
  }));
  const t = window.setTimeout(() => void stopJuke(), HOURS * 3600_000);
  undo.push(() => window.clearTimeout(t));
}
export async function stopJuke(): Promise<void> {
  jukeStore.set(null);
  shown.clear();
  undo.forEach((f) => f());
  undo = [];
  await Pair.stop({ id: 'queue' }).catch(() => {});
}
