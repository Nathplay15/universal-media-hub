/**
 * Repère les coupures pub d'un enregistrement d'après le son : les spots sont séparés par un court silence et durent
 * un nombre rond de secondes, ce qui n'arrive pas plusieurs fois de suite dans un programme.
 */
import { createStore } from './store';

export interface Break {
  start: number;
  end: number;
}

const SPOTS = [5, 7, 8, 10, 12, 15, 20, 25, 30, 35, 40, 45, 60];

/** `loud` : décibels sous le maximum (0 = très fort, 127 = silence), une mesure toutes les `step` secondes */
export function findBreaks(loud: Uint8Array, step: number): Break[] {
  if (loud.length * step < 300) return [];
  const count = new Array<number>(128).fill(0);
  for (const v of loud) count[Math.min(127, v)]++;
  // Niveau habituel : la médiane de ce qui n'est pas du silence
  let half = 0;
  const audible = loud.length - count.slice(70).reduce((a, b) => a + b, 0);
  let usual = 0;
  while (usual < 70 && half < audible / 2) half += count[usual++];
  const quiet = Math.min(70, usual + 28);
  // Silences d'au moins 0,1 s ; un long silence compte pour ses deux bords
  const cuts: number[] = [];
  for (let i = 0; i < loud.length; i++) {
    if (loud[i] < quiet) continue;
    let j = i;
    while (j < loud.length && loud[j] >= quiet) j++;
    if (j - i >= 2) cuts.push(((i + j) / 2) * step);
    i = j;
  }
  // Suites de silences espacés d'une durée de spot. Un silence au milieu d'un spot peut être sauté.
  const next = cuts.map((t, i) => {
    for (let j = i + 1; j < cuts.length && cuts[j] - t <= 61; j++) {
      const d = cuts[j] - t;
      if (SPOTS.some((s) => Math.abs(d - s) <= 0.35)) return j;
    }
    return -1;
  });
  const out: Break[] = [];
  const seen = new Set<number>();
  for (let i = 0; i < cuts.length; i++) {
    if (seen.has(i)) continue;
    let n = 0;
    let j = i;
    while (next[j] >= 0) {
      seen.add(j);
      j = next[j];
      n++;
    }
    const b = { start: cuts[i], end: cuts[j] };
    if (n < 4 || b.end - b.start < 60) continue;
    const prev = out[out.length - 1];
    // Deux morceaux d'une même coupure (jingle, bande-annonce entre les deux)
    if (prev && b.start - prev.end < 60) prev.end = Math.max(prev.end, b.end);
    else out.push(b);
  }
  return out.filter((b) => b.end - b.start >= 90 && b.end - b.start <= 900);
}

/** Coupures trouvées, par enregistrement (`rec:12`) */
export const breaksStore = createStore<Record<string, Break[]>>('umh_rec_breaks', {});
