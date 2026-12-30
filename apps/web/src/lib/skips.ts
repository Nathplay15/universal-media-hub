import { createStore } from './store';

/** Scènes à passer, marquées à la main ; les mêmes pour tous les profils */
export interface Skip { start: number; end: number; /** Seulement dans les profils enfant */ kids?: boolean }
export const skipsStore = createStore<Record<string, Skip[]>>('umh_skips', {}, false);

/** Ajoute un passage ; ceux qui se chevauchent (pour les mêmes personnes) n'en font plus qu'un */
export function withSkip(list: Skip[], s: Skip): Skip[] {
  const n = { ...s, start: Math.min(s.start, s.end), end: Math.max(s.start, s.end) };
  const rest: Skip[] = [];
  for (const x of list) {
    if (!!x.kids === !!n.kids && x.start <= n.end && x.end >= n.start) {
      n.start = Math.min(n.start, x.start);
      n.end = Math.max(n.end, x.end);
    } else rest.push(x);
  }
  return [...rest, n].sort((a, b) => a.start - b.start);
}
export const addSkip = (id: string, s: Skip): void => skipsStore.set((all) => ({ ...all, [id]: withSkip(all[id] ?? [], s) }));
export function removeSkip(id: string, s: Skip): void {
  skipsStore.set((all) => {
    const { [id]: mine = [], ...rest } = all;
    const left = mine.filter((x) => x !== s);
    return left.length ? { ...rest, [id]: left } : rest;
  });
}
