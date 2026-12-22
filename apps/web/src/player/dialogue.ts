import type { Cue } from './subs';

export interface Line { start: number; text: string }

const fold = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[’'`]/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const plain = (t: string) => t.replace(/<[^>]+>/g, '').replace(/\s*\n\s*/g, ' ').trim();

/**
 * Répliques contenant la phrase tapée, sans tenir compte des accents ni de la ponctuation.
 * Une phrase coupée entre deux sous-titres qui se suivent est trouvée aussi.
 */
export function findLines(cues: Cue[], q: string, limit = 60): Line[] {
  const want = fold(q);
  if (want.length < 2) return [];
  const rows = cues.map((c) => ({ start: c.start, end: c.end, text: plain(c.text), f: '' })).sort((a, b) => a.start - b.start);
  for (const r of rows) r.f = ` ${fold(r.text)} `;
  const out: Line[] = [];
  for (let i = 0; i < rows.length && out.length < limit; i++) {
    const r = rows[i];
    if (r.f.includes(want)) out.push({ start: r.start, text: r.text });
    else {
      const n = rows[i + 1];
      if (n && n.start - r.end < 4 && !n.f.includes(want) && `${r.f.trimEnd()}${n.f}`.includes(want)) out.push({ start: r.start, text: `${r.text} ${n.text}` });
    }
  }
  return out;
}
