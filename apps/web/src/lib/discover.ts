import type { MediaItem } from '@umh/types';
import type { GuideProgram } from '../direct/types';

/**
 * « J'ai 90 minutes » : films non vus qui tiennent dans le temps dispo (et pas beaucoup plus courts),
 * plus les prochains épisodes de tes séries quand il faut faire court.
 */
export function pickForTime(minutes: number, movies: MediaItem[], episodes: MediaItem[]): MediaItem[] {
  const max = minutes * 60;
  // Un film de 70 min pour 2 h 30 dispo, c'est possible mais pas ce qu'on cherche : on garde ceux qui remplissent bien
  const min = minutes >= 90 ? (minutes - 50) * 60 : 0;
  const fits = (it: MediaItem) => !!it.duration && it.duration <= max && it.duration >= min && !it.watched;
  const out = movies.filter(fits).sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
  if (minutes <= 60) out.unshift(...episodes.filter((e) => !!e.duration && e.duration <= max));
  const seen = new Set<string>();
  return out.filter((x) => !seen.has(x.id) && seen.add(x.id)).slice(0, 18);
}

/** Programme retenu pour la chaîne : celui du début de soirée (20 h 30 – 21 h 30), sinon celui en cours */
export function tonightPick(progs: GuideProgram[], now: number): GuideProgram | undefined {
  const d = new Date(now);
  const from = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 20, 30).getTime();
  const to = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 21, 30).getTime();
  const sorted = [...progs].sort((a, b) => a.start - b.start);
  if (now < to) {
    const prime = sorted.find((p) => p.start >= from && p.start <= to && p.stop - p.start >= 40 * 60_000);
    if (prime) return prime;
  }
  return sorted.find((p) => p.start <= now && p.stop > now);
}

