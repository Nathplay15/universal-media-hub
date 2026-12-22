import { createStore } from './store';
import type { Spot } from './bookText';

export type HlColor = 'yellow' | 'green' | 'pink';
export interface Highlight {
  ref: string;
  /** Titre du livre */
  title: string;
  ch: number;
  from: Spot;
  to: Spot;
  text: string;
  color: HlColor;
  at: number;
  /** Effacé : gardé pour que la synchronisation avec la TV ne le fasse pas revenir */
  gone?: boolean;
}

/** Passages surlignés, rangés par « livre#moment » */
export const highlightsStore = createStore<Record<string, Highlight>>('umh_highlights', {}, false);

export function addHighlight(h: Omit<Highlight, 'at'>): string {
  let at = Date.now();
  while (highlightsStore.get()[`${h.ref}#${at}`]) at++;
  const key = `${h.ref}#${at}`;
  highlightsStore.set((s) => ({ ...s, [key]: { ...h, text: h.text.slice(0, 2000), at } }));
  return key;
}

export function removeHighlight(key: string): void {
  highlightsStore.set((s) => (s[key] ? { ...s, [key]: { ...s[key], text: '', gone: true, at: Date.now() } } : s));
}

export const ofBook = (all: Record<string, Highlight>, ref: string): [string, Highlight][] =>
  Object.entries(all)
    .filter(([, h]) => h.ref === ref && !h.gone)
    .sort(([, a], [, b]) => a.ch - b.ch || a.from.b - b.from.b || a.from.o - b.from.o);

export const inside = (h: Highlight, s: Spot): boolean => (s.b > h.from.b || (s.b === h.from.b && s.o >= h.from.o)) && (s.b < h.to.b || (s.b === h.to.b && s.o <= h.to.o));
