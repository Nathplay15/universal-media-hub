/** Les films de la soirée à la télé, avec leur note, et ceux qui sont déjà sur les serveurs */
import type { MediaItem } from '@umh/types';
import type { GuideProgram } from '../direct/types';
import { foldText } from '../direct/engine';
import { scanGuide } from './guideScan';
import { catalog } from './catalog';
import { tmdbMovie } from './tmdb';

export interface TvMovie { channel: MediaItem; program: GuideProgram; year?: number; rating?: number; poster?: string; owned?: MediaItem }

const FILM = /\b(film|movie|cinema|pelicula|filme|spielfilm|kino|thriller|western)\b|电影|電影/;
const NOT_FILM = /\b(series?|serie|feuilleton|magazine|documentaires?|documentary|journal|news|sports?|jeux?|court[- ]metrage|telerealite)\b/;

/** `sure` : le guide dit que c'est un film ; sinon seule la durée le laisse penser */
export function filmLike(p: GuideProgram): 'sure' | 'maybe' | undefined {
  const min = (p.stop - p.start) / 60_000;
  if (min < 60 || min > 260 || p.isSeries || p.episodeTitle || /\bs\d+\s*e\d+\b|\bsaison\s*\d+/i.test(p.title)) return undefined;
  const c = foldText(p.category ?? '');
  if (FILM.test(c)) return 'sure';
  if (NOT_FILM.test(c)) return undefined;
  return min >= 75 ? 'maybe' : undefined;
}

export function yearIn(p: Pick<GuideProgram, 'title' | 'desc'>): number | undefined {
  const m = /\((19[2-9]\d|20[0-4]\d)\)/.exec(p.title) ?? /\b(19[2-9]\d|20[0-4]\d)\b/.exec((p.desc ?? '').slice(0, 200));
  return m ? Number(m[1]) : undefined;
}

export const filmTitle = (t: string): string => t.replace(/\s*[([](19|20)\d{2}[)\]]/g, '').replace(/^\s*film\s*:\s*/i, '').trim() || t;

/** De 18 h (ou maintenant) à 1 h du matin ; après minuit, la soirée en cours */
export function evening(now: number): [from: number, to: number] {
  const d = new Date(now);
  const day = d.getHours() < 1 ? -1 : 0;
  const at = (h: number, plus = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + day + plus, h).getTime();
  return [Math.max(now, at(18)), at(1, 1)];
}

async function each<T>(list: T[], n: number, f: (x: T) => Promise<void>): Promise<void> {
  const q = [...list];
  await Promise.all(Array.from({ length: n }, async () => {
    for (let x = q.shift(); x !== undefined; x = q.shift()) await f(x).catch(() => {});
  }));
}

let memo: { at: number; list: TvMovie[] } | null = null;
export async function tonightMovies(now = Date.now()): Promise<TvMovie[]> {
  if (memo && now - memo.at < 10 * 60_000) return memo.list.filter((m) => m.program.stop > now);
  const [from, to] = evening(now);
  const found = await scanGuide(from, to, (channel, program) => {
    const kind = program.stop > now + 15 * 60_000 && program.start < to ? filmLike(program) : undefined;
    return kind ? { channel, program, kind } : undefined;
  });
  const mine = new Map<string, MediaItem[]>();
  for (const it of await catalog().catch(() => [] as MediaItem[])) if (it.type === 'movie') for (const t of new Set([it.title, it.originalTitle ?? it.title])) mine.set(foldText(t), [...(mine.get(foldText(t)) ?? []), it]);
  // Le même film à la même heure sur deux chaînes ne compte qu'une fois
  const seen = new Set<string>();
  const uniq = found.sort((a, b) => a.program.start - b.program.start).filter((f) => {
    const k = `${foldText(filmTitle(f.program.title))}|${f.program.start}`;
    return !seen.has(k) && !!seen.add(k);
  });
  const out: TvMovie[] = [];
  await each(uniq.slice(0, 150), 6, async ({ channel, program, kind }) => {
    const title = filmTitle(program.title);
    const year = yearIn(program);
    const near = (y?: number) => !y || !year || Math.abs(y - year) <= 1;
    const owned = mine.get(foldText(title))?.find((x) => near(x.year));
    const t = await tmdbMovie(title, year).catch(() => null);
    if (kind === 'maybe' && !owned && !t) return;
    out.push({ channel, program, owned, year: year ?? t?.year ?? owned?.year, rating: t?.rating ?? owned?.rating, poster: t?.poster ?? owned?.poster });
  });
  out.sort((a, b) => a.program.start - b.program.start);
  memo = { at: now, list: out };
  return out;
}
