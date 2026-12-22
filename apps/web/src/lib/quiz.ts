import type { MediaItem } from '@umh/types';
import { serverMix } from './mixes';
import { bareTitle } from './playlistFile';

export type QuizKind = 'title' | 'artist';
export interface Question { track: MediaItem; choices: string[]; answer: number; at: number }

const shuffle = <T,>(a: T[], rand: () => number): T[] => {
  const r = [...a];
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
};
const labelOf = (t: MediaItem, k: QuizKind) => (k === 'title' ? t.title : t.artist ?? '');

/** Questions tirées des titres : la bonne réponse et trois fausses, toujours différentes */
export function makeQuestions(pool: MediaItem[], kind: QuizKind, count: number, rand: () => number = Math.random): Question[] {
  const ok = pool.filter((t) => t.type === 'track' && labelOf(t, kind).trim() && (kind === 'title' || !/^(various|artistes? divers|divers)/i.test(t.artist ?? '')));
  const names = new Map(ok.map((t) => [bareTitle(labelOf(t, kind)), labelOf(t, kind)]));
  if (names.size < 4) return [];
  const used = new Set<string>();
  const out: Question[] = [];
  for (const t of shuffle(ok, rand)) {
    if (out.length >= count) break;
    const key = bareTitle(labelOf(t, kind));
    // Même réponse deux fois : seulement pour les artistes, et jamais le même morceau
    const id = kind === 'title' ? key : `${key}/${bareTitle(t.title)}`;
    if (used.has(id)) continue;
    used.add(id);
    const wrong = shuffle([...names].filter(([k]) => k !== key).map(([, n]) => n), rand).slice(0, 3);
    const choices = shuffle([names.get(key)!, ...wrong], rand);
    const d = t.duration ?? 0;
    // Pas l'introduction : entre le quart et la moitié du morceau
    out.push({ track: t, choices, answer: choices.indexOf(names.get(key)!), at: d > 60 ? Math.round(d * (0.25 + 0.25 * rand())) : 0 });
  }
  return out;
}

/** Points : plus on répond vite, plus on gagne ; une erreur coûte un peu */
export const pointsFor = (right: boolean, seconds: number, total: number): number => (right ? 50 + Math.round(50 * Math.max(0, 1 - seconds / total)) : -20);

export const quizPool = (): Promise<MediaItem[]> => serverMix('unheard', 120).then(async (a) => (a.length >= 40 ? a : [...a, ...(await serverMix('new', 60))])).then((l) => [...new Map(l.map((t) => [t.id, t])).values()]);
