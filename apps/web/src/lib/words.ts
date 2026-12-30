/** Mots appris en regardant : cartes à revoir de plus en plus tard (cinq boîtes) */
import { createStore } from './store';

export interface WordCard { word: string; lang: string; meaning: string; line: string; lineMeaning?: string; from: string; at: number; box: number; due: number }
export const wordsStore = createStore<WordCard[]>('umh_words', [], false);

const DAY = 86400_000;
const WAIT = [0, 1, 3, 7, 16, 35];
export const cardKey = (w: Pick<WordCard, 'word' | 'lang'>): string => `${w.lang}|${w.word.toLowerCase()}`;
export function keepWord(c: Omit<WordCard, 'at' | 'box' | 'due'>, now = Date.now()): void {
  wordsStore.set((l) => [{ ...c, at: now, box: 0, due: now }, ...l.filter((x) => cardKey(x) !== cardKey(c))].slice(0, 2000));
}
export const forgetWord = (c: WordCard): void => wordsStore.set((l) => l.filter((x) => cardKey(x) !== cardKey(c)));
/** Su : la carte revient plus tard. Oublié : elle repart du début */
export function rate(c: WordCard, known: boolean, now = Date.now()): WordCard {
  const box = known ? Math.min(WAIT.length - 1, c.box + 1) : 0;
  return { ...c, box, due: now + (known ? WAIT[box] * DAY : 10 * 60_000) };
}
export const review = (c: WordCard, known: boolean): void => wordsStore.set((l) => l.map((x) => (cardKey(x) === cardKey(c) ? rate(x, known) : x)));
export const dueWords = (l: WordCard[], now = Date.now()): WordCard[] => l.filter((c) => c.due <= now).sort((a, b) => a.due - b.due);

/** Mots d'une réplique, dans l'ordre ; les langues sans espace sont découpées par le téléphone */
export function wordsOf(line: string, lang?: string): string[] {
  const t = line.replace(/<[^>]+>/g, '').replace(/\{[^}]*\}/g, '').replace(/\s+/g, ' ').trim();
  const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment(s: string): Iterable<{ segment: string; isWordLike?: boolean }> } }).Segmenter;
  if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u.test(t) && Seg) return [...new Seg(lang || undefined, { granularity: 'word' }).segment(t)].filter((x) => x.isWordLike).map((x) => x.segment);
  return t.split(/[\s—–]+/).map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')).filter(Boolean);
}
