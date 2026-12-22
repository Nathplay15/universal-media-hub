/**
 * Livre lu et écouté à la fois. Aucun fichier ne dit quel mot tombe à quelle seconde : on part des chapitres,
 * puis des repères posés par le lecteur ou trouvés à l'écoute affinent la position.
 */
import { createStore } from './store';
import type { MediaItem } from '@umh/types';

export interface Anchor {
  /** Seconde du livre audio */
  t: number;
  /** Position dans le texte (caractères depuis le début du livre) */
  p: number;
}
export interface Pair {
  audio: MediaItem;
  anchors: Anchor[];
  at: number;
}
export const pairsStore = createStore<Record<string, Pair>>('umh_readalong', {});
export const savePair = (ref: string, p: Pair): void => pairsStore.set((all) => Object.fromEntries(Object.entries({ ...all, [ref]: { ...p, at: Date.now() } }).sort((a, b) => b[1].at - a[1].at).slice(0, 40)));

/** Un paragraphe et sa place dans le livre entier */
export interface Block {
  ch: number;
  b: number;
  start: number;
  text: string;
}

const flat = (t: string) => t.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
const ROMAN: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100 };
function numberIn(t: string): number | undefined {
  const d = /\d+/.exec(t);
  if (d) return +d[0];
  const r = /\b([ivxlc]+)\b/.exec(flat(t).replace(/^(chapitre|chapter|kapitel|capitulo|capitolo)\s+/, ''));
  if (!r) return undefined;
  return [...r[1]].reduce((n, c, i, a) => n + (ROMAN[a[i + 1]] > ROMAN[c] ? -ROMAN[c] : ROMAN[c]), 0);
}
const words = (t: string) => flat(t).match(/[\p{L}\p{N}]+/gu) ?? [];

/** Repères tirés des chapitres : même titre, ou même numéro de chapitre */
export function chapterAnchors(blocks: Block[], chapters: { start: number; title: string }[], duration: number): Anchor[] {
  const last = blocks[blocks.length - 1];
  const total = last ? last.start + last.text.length : 0;
  const ends: Anchor[] = [{ t: 0, p: 0 }, { t: duration, p: total }];
  // Débuts possibles : les paragraphes courts, comme le sont les titres
  const heads = blocks.filter((b, i) => b.text.length < 90 && (blocks[i - 1]?.ch !== b.ch || /^\s*(chapitre|chapter|kapitel|cap[ií]tulo|capitolo|\d+\b|[IVXLC]+\b)/i.test(b.text)));
  const found: Anchor[] = [];
  let from = 0;
  for (const c of chapters) {
    const name = words(c.title).join(' ');
    const n = numberIn(c.title);
    const named = name.length > 4 && !/^(chapitre|chapter|kapitel|capitulo|capitolo|track|piste|partie|part)? ?\d+$/.test(name);
    const h = heads.find((b) => b.start >= from && (named ? words(b.text).join(' ').includes(name) : n !== undefined && numberIn(b.text) === n));
    if (!h) continue;
    found.push({ t: c.start, p: h.start });
    from = h.start + 1;
  }
  return merge(ends, found);
}

/** Repères triés, sans contradiction : les plus sûrs (`strong`) l'emportent */
export function merge(weak: Anchor[], strong: Anchor[]): Anchor[] {
  const out = [...strong].sort((a, b) => a.t - b.t);
  for (const a of weak) if (out.every((s) => (s.t < a.t && s.p < a.p) || (s.t > a.t && s.p > a.p))) out.push(a);
  return out.sort((a, b) => a.t - b.t);
}

/** Nouveau repère : ceux qui le contredisent sont oubliés */
export const addAnchor = (l: Anchor[], a: Anchor): Anchor[] => [...l.filter((s) => Math.abs(s.t - a.t) > 20 && ((s.t < a.t && s.p < a.p) || (s.t > a.t && s.p > a.p))), a].sort((x, y) => x.t - y.t).slice(-400);

function line(l: Anchor[], x: number, from: 't' | 'p', to: 't' | 'p'): number {
  if (!l.length) return 0;
  if (l.length === 1) return l[0][to];
  let i = l.findIndex((a) => a[from] > x);
  if (i < 0) i = l.length - 1;
  i = Math.max(1, i);
  const [a, b] = [l[i - 1], l[i]];
  const k = b[from] === a[from] ? 0 : (x - a[from]) / (b[from] - a[from]);
  return a[to] + Math.max(0, Math.min(1, k)) * (b[to] - a[to]);
}
export const textAt = (l: Anchor[], t: number): number => line(l, t, 't', 'p');
export const timeAt = (l: Anchor[], p: number): number => line(l, p, 'p', 't');

export function blockAt(blocks: Block[], p: number): Block | undefined {
  let a = 0;
  let z = blocks.length - 1;
  while (a < z) {
    const m = (a + z + 1) >> 1;
    if (blocks[m].start <= p) a = m;
    else z = m - 1;
  }
  return blocks[a];
}

/**
 * Où se trouvent, dans le texte, ces mots entendus ? L'écoute se trompe souvent : on cherche l'endroit où le plus de
 * mots tombent au bon rang. Renvoie la position du premier mot, ou null si rien n'est convaincant.
 */
export function findSpoken(blocks: Block[], heard: string[], around: number, span: number): number | null {
  const said = heard.flatMap(words);
  if (said.length < 8) return null;
  const pos: number[] = [];
  const text: string[] = [];
  for (const b of blocks) {
    if (b.start + b.text.length < around - span || b.start > around + span) continue;
    for (const m of b.text.matchAll(/[\p{L}\p{N}]+/gu)) {
      const w = words(m[0]).join('');
      if (w) {
        text.push(w);
        pos.push(b.start + m.index);
      }
    }
  }
  const at = new Map<string, number[]>();
  text.forEach((w, i) => at.set(w, [...(at.get(w) ?? []), i]));
  const votes = new Map<number, number>();
  said.forEach((w, k) => {
    const hits = at.get(w) ?? [];
    // Un mot partout présent ne dit presque rien
    for (const i of hits) votes.set(i - k, (votes.get(i - k) ?? 0) + 1 / Math.sqrt(hits.length));
  });
  let best = -Infinity;
  let score = 0;
  let second = 0;
  const near = (d: number) => [-2, -1, 0, 1, 2].reduce((n, x) => n + (votes.get(d + x) ?? 0), 0);
  for (const d of votes.keys()) {
    const s = near(d);
    if (s > score) {
      if (Math.abs(d - best) > 4) second = score;
      score = s;
      best = d;
    } else if (s > second && Math.abs(d - best) > 4) second = s;
  }
  const hits = said.filter((w, k) => [-2, -1, 0, 1, 2].some((x) => text[best + k + x] === w)).length;
  if (hits < said.length * 0.45 || score < second * 1.25) return null;
  return pos[Math.max(0, Math.min(pos.length - 1, best))] ?? null;
}

/** Livres audio qui correspondent à ce titre, les plus proches d'abord */
export function matching(title: string, items: MediaItem[]): MediaItem[] {
  const want = new Set(words(title).filter((w) => w.length > 2));
  const rate = (i: MediaItem) => {
    const have = new Set(words(i.title).filter((w) => w.length > 2));
    const same = [...want].filter((w) => have.has(w)).length;
    return same / Math.max(1, Math.min(want.size, have.size));
  };
  return items.filter((i, n) => i.type === 'book' && items.findIndex((x) => x.id === i.id) === n).map((i) => [i, rate(i)] as const).filter((x) => x[1] >= 0.5).sort((a, b) => b[1] - a[1]).map((x) => x[0]);
}
