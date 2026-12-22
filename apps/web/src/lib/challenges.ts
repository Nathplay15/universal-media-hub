import type { MediaItem } from '@umh/types';
import { hasGenre } from './plainSearch';
import { locale, tr } from '../i18n';

/** Défis calculés à partir de ce qui est vu sur les serveurs : rien à saisir, tout avance tout seul */
export interface Challenge {
  id: string;
  icon: string;
  title: string;
  seen: number;
  goal: number;
  /** Titres non vus qui font avancer le défi */
  next: MediaItem[];
}
export interface SagaInfo {
  item: MediaItem;
  parts: MediaItem[];
}

/* Les serveurs nomment les pays en anglais ou dans leur langue : ramenés à un code */
let names: Map<string, string> | null = null;
const fold = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
export function countryCode(name: string): string | undefined {
  if (!names) {
    names = new Map([['united states of america', 'US'], ['usa', 'US'], ['uk', 'GB'], ['korea', 'KR'], ['south korea', 'KR'], ['czech republic', 'CZ'], ['hong kong', 'HK']]);
    const langs = [...new Set(['en', 'fr', 'es', 'pt', 'de', 'it', locale])].map((l) => new Intl.DisplayNames([l], { type: 'region', fallback: 'none' }));
    for (let a = 65; a <= 90; a++)
      for (let b = 65; b <= 90; b++) {
        const code = String.fromCharCode(a, b);
        // Anciens codes (RDA, URSS…) : remplacés par le pays actuel
        if (new Intl.Locale(`und-${code}`).region !== code) continue;
        for (const d of langs) {
          const n = d.of(code);
          if (n && !names.has(fold(n))) names.set(fold(n), code);
        }
      }
  }
  const n = fold(name);
  return names.get(n) ?? (/^[a-z]{2}$/.test(n) ? n.toUpperCase() : undefined);
}
export const countryName = (code: string): string => new Intl.DisplayNames([locale], { type: 'region' }).of(code) ?? code;

const best = (l: MediaItem[]) => [...l].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0)).slice(0, 12);

export function buildChallenges(all: MediaItem[], sagas: SagaInfo[], thisYear: { movies: number; year: number }): Challenge[] {
  const movies = all.filter((i) => i.type === 'movie');
  const out: Challenge[] = [];
  const add = (id: string, icon: string, title: string, goal: number, pool: MediaItem[], count = pool.filter((m) => m.watched).length) => {
    // Un défi impossible avec ce qu'il y a sur les serveurs n'est pas proposé
    if (count < goal && pool.length < goal) return;
    out.push({ id, icon, title, goal, seen: Math.min(count, goal), next: best(pool.filter((m) => !m.watched)) });
  };

  for (const s of sagas) {
    const parts = s.parts.filter((p) => p.type === 'movie');
    const seen = parts.filter((p) => p.watched).length;
    if (parts.length < 2 || !seen) continue;
    out.push({ id: `saga:${s.item.id}`, icon: 'layers', title: tr("Finir la saga {0}", [s.item.title]), goal: parts.length, seen, next: parts.filter((p) => !p.watched).sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999)) });
  }

  const byCountry = new Map<string, MediaItem[]>();
  for (const m of movies) for (const c of new Set((m.countries ?? []).map(countryCode))) if (c) byCountry.set(c, [...(byCountry.get(c) ?? []), m]);
  const seenIn = (l: MediaItem[]) => l.filter((m) => m.watched).length;
  // Le pays le plus vu n'est pas un défi ; on garde les plus avancés, puis les mieux fournis
  const ranked = [...byCountry].sort((a, b) => seenIn(b[1]) - seenIn(a[1]) || b[1].length - a[1].length);
  for (const [c, l] of (ranked.length > 1 ? ranked.slice(1) : ranked).filter(([, l]) => l.length >= 10).slice(0, 5)) add(`country:${c}`, 'globe', tr("10 films · {0}", [countryName(c)]), 10, l);

  const decades = [1930, 1940, 1950, 1960, 1970, 1980, 1990, 2000, 2010, 2020].filter((d) => movies.some((m) => m.year && m.year >= d && m.year < d + 10));
  if (decades.length >= 4) {
    const has = (d: number) => movies.some((m) => m.watched && m.year && m.year >= d && m.year < d + 10);
    out.push({ id: 'decades', icon: 'clock', title: tr("Un film de chaque décennie"), goal: decades.length, seen: decades.filter(has).length, next: decades.filter((d) => !has(d)).flatMap((d) => best(movies.filter((m) => !m.watched && m.year && m.year >= d && m.year < d + 10)).slice(0, 3)) });
  }
  add('classics', 'film', tr("5 films d'avant 1970"), 5, movies.filter((m) => m.year && m.year < 1970));
  add('long', 'clock', tr("3 films de plus de 3 heures"), 3, movies.filter((m) => (m.duration ?? 0) >= 3 * 3600));
  add('docs', 'book-open', tr("5 documentaires"), 5, movies.filter((m) => hasGenre(m, 'documentary')));
  add('horror', 'moon', tr("5 films d'horreur"), 5, movies.filter((m) => hasGenre(m, 'horror')));
  out.push({ id: 'year', icon: 'star', title: tr("52 films en {0}", [thisYear.year]), goal: 52, seen: Math.min(52, thisYear.movies), next: best(movies.filter((m) => !m.watched)) });

  // Bientôt finis d'abord, terminés en dernier
  const p = (c: Challenge) => (c.seen >= c.goal ? -1 : c.seen / c.goal);
  return out.sort((a, b) => p(b) - p(a));
}
