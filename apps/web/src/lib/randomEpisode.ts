import type { MediaItem } from '@umh/types';
import { showEpisodes } from './watchSync';
import { historyStore } from './store';
import { navigate, routes } from './router';
import { tr } from '../i18n';

const MONTH = 30 * 86400_000;

/** Un épisode au hasard : ni celui qu'on vient de voir, ni (s'il en reste) un épisode vu ce mois-ci ou un bonus */
export function pickRandom(eps: MediaItem[], current: string | undefined, seenAt: (id: string) => number, now = Date.now(), rnd = Math.random): MediaItem | null {
  const real = eps.filter((e) => e.id !== current && !e.isFolder);
  const main = real.filter((e) => e.seasonNumber !== 0);
  const pool = main.length ? main : real;
  const fresh = pool.filter((e) => now - seenAt(e.id) > MONTH);
  const from = fresh.length ? fresh : pool;
  return from[Math.floor(rnd() * from.length)] ?? null;
}

const lists = new Map<string, Promise<MediaItem[]>>();
export async function randomEpisode(seriesId: string, current?: string): Promise<MediaItem | null> {
  let l = lists.get(seriesId);
  if (!l) {
    l = showEpisodes({ id: seriesId } as MediaItem);
    lists.set(seriesId, l);
    l.catch(() => lists.delete(seriesId));
  }
  return pickRandom(await l, current, (id) => Date.parse(historyStore.get()[id]?.updatedAt ?? '') || 0);
}

export const shufflePath = (ref: string): string => routes.play(ref, '&start=0&mode=shuffle');
/** Lance un épisode au hasard ; les suivants le seront aussi */
export async function playRandom(seriesId: string): Promise<void> {
  const e = await randomEpisode(seriesId);
  if (!e) throw new Error(tr("Aucun épisode à lire"));
  navigate(shufflePath(e.id));
}
