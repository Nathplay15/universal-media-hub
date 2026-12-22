import type { MediaItem } from '@umh/types';
import { getChildren, getItem } from '../direct/engine';
import { createStore } from './store';
import { showEpisodes } from './watchSync';

/**
 * Chaînes TV maison : des séries et des films de ses serveurs qui défilent comme à la télé. La grille se calcule à
 * partir de l'heure : tout le monde, sur chaque appareil rouvert, tombe sur le programme en cours.
 */
export interface HomeSource { ref: string; type: MediaItem['type']; title: string; poster?: string }
export interface HomeChannel { id: string; name: string; order: 'mix' | 'order'; sources: HomeSource[]; anchor: number }
/** Programme : `src` = rang de la source dont il vient */
export interface Slot { ref: string; title: string; sub?: string; duration: number; src: number }

export const homeTvStore = createStore<HomeChannel[]>('umh_home_tv', [], false);
const grids = createStore<Record<string, { sig: string; at: number; slots: Slot[] }>>('umh_home_tv_grid', {}, false);
const PER_SOURCE = 150;
const MAX = 600;

/** Tirage reproductible */
export function dice(seed: string): () => number {
  let a = 2166136261;
  for (const c of seed) a = Math.imul(a ^ c.charCodeAt(0), 16777619);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Mélange les sources comme une vraie chaîne : les épisodes restent dans l'ordre, jamais deux fois la même série de suite si on peut l'éviter */
export function arrange(lists: Slot[][], order: HomeChannel['order'], seed: string): Slot[] {
  if (order === 'order') return lists.flat().slice(0, MAX);
  const rnd = dice(seed);
  const left = lists.map((l) => {
    // Une longue série ne commence pas toujours au premier épisode
    const from = l.length > PER_SOURCE ? Math.floor(rnd() * l.length) : 0;
    return [...l.slice(from), ...l.slice(0, from)].slice(0, PER_SOURCE);
  });
  const out: Slot[] = [];
  let last = -1;
  while (out.length < MAX) {
    const open = left.map((l, i) => ({ n: l.length, i })).filter((x) => x.n);
    if (!open.length) break;
    const choice = open.length > 1 ? open.filter((x) => x.i !== last) : open;
    // Une source plus fournie revient plus souvent : elles finissent à peu près ensemble
    let r = rnd() * choice.reduce((a, x) => a + x.n, 0);
    const pick = choice.find((x) => (r -= x.n) < 0) ?? choice[choice.length - 1];
    out.push(left[pick.i].shift()!);
    last = pick.i;
  }
  return out;
}

export interface OnAir { index: number; slot: Slot; /** Secondes déjà passées */ offset: number; start: number }

/** Ce qui passe à cet instant, puis les suivants (heures en millisecondes) */
export function onAir(slots: Slot[], anchor: number, now: number, count = 1): OnAir[] {
  const total = slots.reduce((a, s) => a + s.duration, 0);
  if (!total) return [];
  let t = (((now - anchor) / 1000) % total + total) % total;
  let i = 0;
  while (t >= slots[i].duration) t -= slots[i++].duration;
  const out: OnAir[] = [];
  let start = now - t * 1000;
  for (let n = 0; n < count; n++) {
    const slot = slots[(i + n) % slots.length];
    out.push({ index: (i + n) % slots.length, slot, offset: n ? 0 : t, start });
    start += slot.duration * 1000;
  }
  return out;
}

async function slotsOf(s: HomeSource, src: number): Promise<Slot[]> {
  let items: MediaItem[];
  if (s.type === 'movie' || s.type === 'video' || s.type === 'episode') items = [await getItem(s.ref)].filter((x): x is MediaItem => !!x);
  else if (s.type === 'show') items = (await showEpisodes({ id: s.ref } as MediaItem)).filter((e) => e.seasonNumber !== 0);
  else items = (await getChildren(s.ref)).filter((x) => ['movie', 'episode', 'video'].includes(x.type));
  return items.map((it) => ({
    ref: it.id,
    title: it.seriesTitle ?? (s.type === 'show' ? s.title : it.title),
    sub: it.type === 'episode' ? `${it.seasonNumber !== undefined && it.episodeNumber !== undefined ? `S${it.seasonNumber}E${it.episodeNumber} · ` : ''}${it.title}` : it.year ? String(it.year) : undefined,
    duration: Math.round(it.duration && it.duration > 30 ? it.duration : it.type === 'movie' ? 6000 : 1500),
    src,
  }));
}

const building = new Map<string, Promise<Slot[]>>();
/** Grille de la chaîne ; refaite quand la chaîne change, et chaque semaine pour les nouveaux épisodes */
export function gridOf(ch: HomeChannel): Promise<Slot[]> {
  const sig = `${ch.order}|${ch.sources.map((s) => s.ref).join('|')}`;
  const have = grids.get()[ch.id];
  if (have?.sig === sig && Date.now() - have.at < 7 * 86400_000) return Promise.resolve(have.slots);
  const key = `${ch.id}|${sig}`;
  let p = building.get(key);
  if (!p) {
    p = (async () => {
      const got = await Promise.allSettled(ch.sources.map((s, i) => slotsOf(s, i)));
      const lists = got.map((r) => (r.status === 'fulfilled' ? r.value : []));
      const failed = got.find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined;
      // Serveur éteint : l'ancienne grille vaut mieux qu'une grille amputée
      if (failed && have?.sig === sig) return have.slots;
      const slots = arrange(lists, ch.order, ch.id);
      if (!slots.length && failed) throw failed.reason;
      if (!failed) grids.set((g) => ({ ...g, [ch.id]: { sig, at: Date.now(), slots } }));
      return slots;
    })().finally(() => building.delete(key));
    building.set(key, p);
  }
  return p;
}

export function newChannel(name: string, sources: HomeSource[] = []): HomeChannel {
  const ch: HomeChannel = { id: `tv${Date.now().toString(36)}`, name, order: 'mix', sources, anchor: Math.floor(Date.now() / 1800_000) * 1800_000 };
  homeTvStore.set((l) => [...l, ch]);
  return ch;
}
export const editChannel = (id: string, p: Partial<HomeChannel>): void => homeTvStore.set((l) => l.map((c) => (c.id === id ? { ...c, ...p } : c)));
export function removeChannel(id: string): void {
  homeTvStore.set((l) => l.filter((c) => c.id !== id));
  grids.set(({ [id]: _, ...rest }) => rest);
}
export const canAir = (it: MediaItem): boolean => ['movie', 'show', 'season', 'collection', 'playlist'].includes(it.type) && !it.extra?.trailer;
export const sourceOf = (it: MediaItem): HomeSource => ({ ref: it.id, type: it.type, title: it.type === 'season' && it.seriesTitle ? `${it.seriesTitle} · ${it.title}` : it.title, poster: it.poster ?? it.thumb });

export const playSlot = (ch: string, i: number, slot: Slot, offset: number): string => `/play?ref=${encodeURIComponent(slot.ref)}&start=${Math.floor(offset)}&tv=${ch}&n=${i}`;

/** Après ce programme : le suivant de la grille, depuis son début */
export async function afterSlot(ch: string, i: number): Promise<{ item: MediaItem; path: string } | null> {
  const c = homeTvStore.get().find((x) => x.id === ch);
  if (!c) return null;
  const slots = await gridOf(c);
  if (!slots.length) return null;
  const n = (i + 1) % slots.length;
  const s = slots[n];
  return { item: (await getItem(s.ref).catch(() => null)) ?? { id: s.ref, provider: s.ref.split(':')[0], type: 'video', title: s.title }, path: `${playSlot(ch, n, s, 0)}&t=${Date.now()}` };
}
