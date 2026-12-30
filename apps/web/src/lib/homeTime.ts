/** Accueil qui suit l'heure : les rangées du moment remontent, l'ordre choisi reste le même pour les autres */
export type RowKind = 'resume' | 'video' | 'tv' | 'music' | 'spoken' | 'other';

const ORDER: Record<'morning' | 'evening', RowKind[]> = {
  morning: ['spoken', 'music', 'resume'],
  evening: ['resume', 'tv', 'video'],
};
export const partOf = (hour: number): 'morning' | 'day' | 'evening' => (hour >= 5 && hour < 11 ? 'morning' : hour >= 18 || hour < 5 ? 'evening' : 'day');

export function byTime<T extends { key: string }>(rows: T[], hour: number, kind: (key: string) => RowKind): T[] {
  const part = partOf(hour);
  if (part === 'day') return rows;
  const rank = (r: T) => (ORDER[part].indexOf(kind(r.key)) + 1 || ORDER[part].length + 1);
  return rows.map((r, i) => ({ r, i })).sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i).map((x) => x.r);
}
