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

const kept = (all: Record<string, Highlight>, ref?: string) =>
  Object.values(all)
    .filter((h) => !h.gone && h.text && (!ref || h.ref === ref))
    .sort((a, b) => a.title.localeCompare(b.title) || a.ref.localeCompare(b.ref) || a.ch - b.ch || a.from.b - b.from.b || a.from.o - b.from.o);

/** Passages en Markdown (Obsidian, Notion, Joplin…), rangés par livre et par chapitre */
export function toMarkdown(all: Record<string, Highlight>, chapter: (n: number) => string, ref?: string): string {
  const out: string[] = [];
  let book = '';
  let ch = -1;
  for (const h of kept(all, ref)) {
    if (h.ref !== book) {
      out.push(`# ${h.title.replace(/\s+/g, ' ')}`);
      book = h.ref;
      ch = -1;
    }
    if (h.ch !== ch) out.push(`## ${chapter((ch = h.ch) + 1)}`);
    out.push(h.text.split('\n').map((l) => `> ${l}`).join('\n'));
  }
  return out.length ? `${out.join('\n\n')}\n` : '';
}

/** Colonnes attendues par Readwise */
export function toReadwise(all: Record<string, Highlight>, ref?: string): string {
  const q = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const rows = kept(all, ref).map((h) => [h.text, h.title, '', '', '', h.ch + 1, new Date(h.at).toISOString().slice(0, 19).replace('T', ' ')].map(q).join(','));
  return ['Highlight,Title,Author,URL,Note,Location,Date', ...rows].join('\r\n');
}
