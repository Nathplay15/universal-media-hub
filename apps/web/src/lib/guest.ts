import { Capacitor } from '@capacitor/core';
import type { MediaItem } from '@umh/types';
import { Pair } from '../plugins';
import { homeRows, search } from '../direct/engine';
import { playItem } from './actions';
import { castItem, castStore } from './cast';
import { isVideoPlaying } from './screenTime';
import { isKids } from './profiles';
import { typeLabel } from './format';
import { createStore } from './store';
import { guestPageHtml } from './guestPage';
import { toast } from '../ui/toast';
import { tr } from '../i18n';

/**
 * Mode invité : une page web servie par l'appareil sur le Wi-Fi. L'invité cherche un titre et le propose ; il ne voit
 * ni réglages, ni comptes, ni adresses (les affiches passent par l'appareil, les titres ont un numéro sans signification).
 */
export const guestStore = createStore<{ url: string; until: number } | null>('', null, false);
export interface GuestAsk { item: MediaItem; name: string }
export const guestAsks = createStore<GuestAsk[]>('', [], false);

const HOURS = 6;
const TYPES = new Set(['movie', 'show', 'episode', 'video', 'album', 'playlist', 'track', 'channel', 'collection']);
export const guestAvailable = (): boolean => !isKids && Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Pair');

/** Titres déjà montrés : seuls ceux-là peuvent être demandés */
const shown = new Map<string, MediaItem>();
const numbers = new Map<string, string>();
let count = 0;
function numberOf(it: MediaItem): string {
  let n = numbers.get(it.id);
  if (!n) {
    n = String(++count);
    numbers.set(it.id, n);
  }
  shown.set(n, it);
  return n;
}

export interface GuestRow { i: string; t: string; s: string; p: boolean }
/** Ce que voit l'invité, et les vraies adresses des affiches (gardées par l'appareil) */
export function guestRows(items: MediaItem[]): { rows: GuestRow[]; images: Record<string, string> } {
  const images: Record<string, string> = {};
  const rows = items.filter((i) => TYPES.has(i.type)).slice(0, 40).map((it) => {
    const i = numberOf(it);
    const img = [it.poster, it.thumb].find((u) => /^https?:\/\/(?!localhost\/)/i.test(u ?? ''));
    if (img) images[i] = img;
    const s = it.type === 'episode' && it.seriesTitle ? it.seriesTitle : [typeLabel(it.type), it.artist ?? it.year].filter(Boolean).join(' · ');
    return { i, t: it.title, s, p: !!img };
  });
  return { rows, images };
}

async function answer(rid: string, q: string): Promise<void> {
  const items = q.trim().length > 1 ? await search(q.trim().slice(0, 80), 40).catch(() => []) : (await homeRows().catch(() => [])).flatMap((r) => r.items);
  const seen = new Set<string>();
  const { rows, images } = guestRows(items.filter((i) => !seen.has(i.id) && seen.add(i.id)));
  await Pair.reply({ id: 'guest', rid, body: JSON.stringify({ items: rows }), images });
}

export function playForGuest(it: MediaItem): void {
  const { device, photo } = castStore.get();
  if (device && !photo && !it.isFolder && !['show', 'album', 'playlist', 'collection'].includes(it.type)) void castItem(it, device).catch((e: Error) => toast(e.message, 'err'));
  else if (['show', 'album', 'playlist', 'collection'].includes(it.type)) void import('./actions').then((a) => a.openItem(it));
  else void playItem(it);
}

/** Proposition reçue (exportée pour les tests) */
export function guestSubmit(f: Record<string, string>): void {
  const item = shown.get(f.i ?? '');
  if (!item) return;
  const name = (f.n ?? '').trim().slice(0, 30) || tr("Un invité");
  window.dispatchEvent(new Event('umh-activity'));
  // Une demande à la fois par titre, et pas plus de cinq en attente
  guestAsks.set((l) => (l.length >= 5 || l.some((x) => x.item.id === item.id) ? l : [...l, { item, name }]));
}

let subs: { remove: () => Promise<void> }[] = [];
let timer = 0;
export async function startGuest(): Promise<void> {
  if (guestStore.get()) return;
  subs = [
    await Pair.addListener('ask', (e) => e.id === 'guest' && void answer(e.rid, e.q).catch(() => {})),
    await Pair.addListener('submit', (e) => e.id === 'guest' && guestSubmit(e.fields)),
  ];
  try {
    const r = await Pair.start({ id: 'guest', page: guestPageHtml(), done: 'OK' });
    guestStore.set({ url: r.url, until: Date.now() + HOURS * 3600_000 });
    timer = window.setTimeout(() => void stopGuest(), HOURS * 3600_000);
  } catch (e) {
    for (const s of subs) void s.remove();
    throw e;
  }
}
export async function stopGuest(): Promise<void> {
  window.clearTimeout(timer);
  guestStore.set(null);
  guestAsks.set([]);
  shown.clear();
  for (const s of subs) void s.remove();
  subs = [];
  await Pair.stop({ id: 'guest' }).catch(() => {});
}

/** Quelque chose passe déjà : la proposition n'interrompt rien, on demande */
export const busyNow = (): boolean => isVideoPlaying() || !!castStore.get().device;
