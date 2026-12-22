/** Livres en un seul fichier (téléphone, réseau, catalogues) : aucun serveur ne retient la page, l'app s'en charge */
import type { MediaItem } from '@umh/types';
import type { ReaderInfo } from '../direct/types';
import type { HomeRow } from '../direct/types';
import { createStore } from './store';
import { tr } from '../i18n';

interface Entry { item: MediaItem; page: number; count: number; at: number; cover?: string }
export const shelfStore = createStore<Record<string, Entry>>('umh_shelf', {}, false);
const MAX = 80;

export function noteShelf(item: MediaItem, page: number, count: number): void {
  shelfStore.set((s) => {
    const next = { ...s, [item.id]: { ...s[item.id], item: { ...item, progress: undefined, watched: undefined }, page, count, at: Date.now() } };
    const extra = Object.entries(next).sort((a, b) => b[1].at - a[1].at).slice(MAX);
    for (const [k] of extra) delete next[k];
    return next;
  });
}

/** Avancement et couverture ajoutés à un livre */
export function withShelf(it: MediaItem): MediaItem {
  const e = shelfStore.get()[it.id];
  if (!e) return it;
  const done = e.page >= e.count - 1;
  return { ...it, poster: it.poster ?? e.cover, progress: !done && e.page > 0 ? (e.page + 1) / e.count : undefined, watched: done, childCount: e.count };
}

/** Page de reprise, et petite couverture gardée si le livre n'en a pas */
export function resumeOn(item: MediaItem, info: ReaderInfo): ReaderInfo {
  const e = shelfStore.get()[item.id];
  const start = e && e.page < info.count - 1 ? e.page : 0;
  if (!e) noteShelf(item, 0, info.count);
  if (!item.poster && !e?.cover) void cover(info).then((c) => c && shelfStore.set((s) => (s[item.id] ? { ...s, [item.id]: { ...s[item.id], cover: c } } : s)));
  return { ...info, start, other: info.other && { ...info.other, start } };
}

async function cover(info: ReaderInfo): Promise<string | undefined> {
  const from = info.resolveUrl ? info : info.other;
  if (!from?.resolveUrl) return undefined;
  try {
    const img = new Image();
    img.src = await from.resolveUrl(0);
    await img.decode();
    const c = document.createElement('canvas');
    c.width = 200;
    c.height = Math.round((200 * img.naturalHeight) / img.naturalWidth);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.6);
  } catch {
    return undefined;
  }
}

/** « Continuer la lecture » d'une source */
export function shelfRow(sourceId: string): HomeRow[] {
  const items = Object.values(shelfStore.get()).filter((e) => e.item.provider === sourceId && e.page > 0 && e.page < e.count - 1).sort((a, b) => b.at - a.at).map((e) => withShelf(e.item));
  return items.length ? [{ id: `${sourceId}:resume-comics`, title: tr("Continuer la lecture"), items: items.slice(0, 20), priority: 3 }] : [];
}
