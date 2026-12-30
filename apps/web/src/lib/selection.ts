import type { MediaItem } from '@umh/types';
import { createStore } from './store';

/** Titres choisis pour une action commune ; null = pas de sélection en cours */
export const selectStore = createStore<MediaItem[] | null>('', null, false);

export const selecting = (): boolean => selectStore.get() !== null;
export const isPicked = (l: MediaItem[] | null, id: string): boolean => !!l?.some((x) => x.id === id);

export function togglePick(it: MediaItem): void {
  selectStore.set((l) => (isPicked(l, it.id) ? l!.filter((x) => x.id !== it.id) : [...(l ?? []), it]));
}

export const WATCHABLE = new Set(['movie', 'episode', 'show', 'season', 'video']);

/** Même action sur beaucoup de titres : quelques-uns à la fois, pour ne pas étouffer le serveur. Rend le nombre d'échecs. */
export async function forEachItem(list: MediaItem[], f: (it: MediaItem) => Promise<unknown>, n = 4): Promise<number> {
  let i = 0;
  let failed = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, list.length) }, async () => {
      while (i < list.length) {
        const it = list[i++];
        await f(it).catch(() => failed++);
      }
    }),
  );
  return failed;
}
