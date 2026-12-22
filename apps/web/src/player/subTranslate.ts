import type { Cue } from './subs';
import { gtx } from '../lib/translate';

/** Avance de traduction : inutile de traduire tout le film si on s'arrête au bout de dix minutes */
const AHEAD = 600;
const BATCH = 1500;

const flat = (t: string) => t.replace(/<[^>]+>/g, '').replace(/\s*\n\s*/g, ' ').trim();

/** Coupe une longue phrase en deux lignes à peu près égales, comme un vrai sous-titre */
export function wrapLine(t: string): string {
  if (t.length <= 42 || !t.includes(' ')) return t;
  const mid = t.length / 2;
  let at = -1;
  for (let i = t.indexOf(' '); i >= 0; i = t.indexOf(' ', i + 1)) if (at < 0 || Math.abs(i - mid) < Math.abs(at - mid)) at = i;
  return `${t.slice(0, at)}\n${t.slice(at + 1)}`;
}

/** Prochaines phrases à traduire : à partir de l'endroit regardé, dans la limite d'un envoi */
export function nextBatch(cues: Cue[], done: Set<number>, at: number): number[] {
  const out: number[] = [];
  let size = 0;
  for (let i = 0; i < cues.length; i++) {
    const c = cues[i];
    if (c.end < at - 5 || done.has(i)) continue;
    if (c.start > at + AHEAD) break;
    size += c.text.length + 1;
    if (out.length && size > BATCH) break;
    out.push(i);
  }
  return out;
}

/**
 * Traduit les sous-titres au fil de la lecture. `cues` est modifié sur place : la phrase d'origine reste
 * affichée tant que sa traduction n'est pas arrivée. Renvoie de quoi arrêter.
 */
export function translateWhilePlaying(cues: Cue[], to: string, time: () => number, on: { same: () => void; error: (e: Error) => void }): () => void {
  // Déjà traduits lors d'un passage précédent sur la même liste
  const done = new Set<number>(cues.flatMap((c, i) => (c.tr === to ? [i] : [])));
  let off = false;
  let fails = 0;
  let timer: number | undefined;
  const step = async () => {
    if (off) return;
    const batch = nextBatch(cues, done, time());
    if (!batch.length) {
      timer = window.setTimeout(step, 4000);
      return;
    }
    let wait = 250;
    try {
      const { out, src } = await gtx(batch.map((i) => flat(cues[i].text) || '…').join('\n'), to);
      if (off) return;
      if (src.slice(0, 2) === to.slice(0, 2) && done.size === 0) return on.same();
      const lines = out.split('\n');
      batch.forEach((i, k) => {
        done.add(i);
        const l = lines[k]?.trim();
        if (l && l !== '…') cues[i].text = wrapLine(l);
        cues[i].tr = to;
      });
      fails = 0;
    } catch (e) {
      if (off) return;
      fails++;
      if (fails === 3) on.error(e as Error);
      wait = Math.min(60_000, 2000 * 2 ** fails);
    }
    timer = window.setTimeout(step, wait);
  };
  void step();
  return () => {
    off = true;
    window.clearTimeout(timer);
  };
}
