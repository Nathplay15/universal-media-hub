/** Enregistrements par mot-clé : tout ce qui parle d'une équipe ou d'un acteur, sur toutes les chaînes, est programmé sur l'appareil */
import type { MediaItem } from '@umh/types';
import type { GuideProgram } from '../direct/types';
import { plainWords, scanGuide } from './guideScan';
import { record, recorderReady, recorderStore, recordsHere } from './recorder';
import { showName } from './showRecorder';
import { createStore } from './store';

export interface WordRule {
  word: string;
  /** Cherche aussi dans les résumés (un acteur n'est presque jamais dans le titre) */
  desc: boolean;
  /** Diffusions déjà programmées : une diffusion annulée à la main ne revient pas */
  had: string[];
}
export interface Hit { channel: MediaItem; program: GuideProgram }

export const wordsStore = createStore<WordRule[]>('umh_rec_words', []);

/** Au plus vingt diffusions d'un coup : un mot trop courant remplirait l'appareil */
export const MAX_HITS = 20;

export function matches(rule: Pick<WordRule, 'word' | 'desc'>, p: Pick<GuideProgram, 'title' | 'episodeTitle' | 'desc'>): boolean {
  const w = plainWords(rule.word);
  if (w.trim().length < 2) return false;
  return plainWords(`${p.title} ${p.episodeTitle ?? ''} ${rule.desc ? p.desc ?? '' : ''}`).includes(w);
}

const idOf = (p: GuideProgram) => `${showName(p.title)}|${(p.episodeTitle || p.desc || String(p.start)).slice(0, 80)}`;

/** Ni la même émission sur deux chaînes, ni sa rediffusion */
export function choose(rule: Pick<WordRule, 'had'>, hits: Hit[]): Hit[] {
  const had = new Set(rule.had);
  const out: Hit[] = [];
  for (const h of [...hits].sort((a, b) => a.program.start - b.program.start)) {
    const id = idOf(h.program);
    const name = showName(h.program.title);
    if (had.has(id) || out.some((o) => showName(o.program.title) === name && Math.abs(o.program.start - h.program.start) < 20 * 60_000)) continue;
    had.add(id);
    out.push(h);
  }
  return out.slice(0, MAX_HITS);
}

export async function findWord(rule: WordRule): Promise<Hit[]> {
  const now = Date.now();
  const hits = await scanGuide(now, now + 7 * 86400_000, (channel, program) => (program.stop > now + 60_000 && matches(rule, program) ? { channel, program } : undefined), (src) => recordsHere(`${src}:0`));
  return choose(rule, hits);
}

let busy: Promise<unknown> = Promise.resolve();
/** Programme les nouvelles diffusions de chaque mot ; à chaque ouverture de l'app */
export function planWords(): Promise<number> {
  const run = async () => {
    let n = 0;
    if (!recorderReady()) return n;
    for (const rule of wordsStore.get()) {
      for (const { channel, program: p } of await findWord(rule).catch(() => [] as Hit[])) {
        const known = recorderStore.get().list.some((r) => r.ref === channel.id && r.from === p.start);
        const ok = known || (await record(channel, { title: p.episodeTitle ? `${p.title} · ${p.episodeTitle}` : p.title, from: p.start, to: p.stop, desc: p.desc, margins: true, quiet: true }).then(() => true, () => false));
        if (!ok) continue;
        if (!known) n++;
        wordsStore.set((l) => l.map((r) => (r.word === rule.word ? { ...r, had: [...r.had, idOf(p)].slice(-300) } : r)));
      }
    }
    return n;
  };
  const p = busy.then(run, run);
  busy = p.catch(() => {});
  return p;
}

export const forgetWord = (word: string): void => wordsStore.set((l) => l.filter((r) => r.word !== word));
