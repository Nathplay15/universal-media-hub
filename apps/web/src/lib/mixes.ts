import type { MediaItem } from '@umh/types';
import { favoritesStore, historyStore } from './store';
import { genres, getChildren, listItems, listLibraries } from '../direct/engine';

/**
 * Playlists intelligentes. Les trois premières sont calculées sur l'appareil (historique, favoris) ;
 * les autres piochent dans les bibliothèques musicales des serveurs : ajouts du mois, jamais écoutés,
 * par décennie (`decade-1990`) ou par genre (`genre-Rock`).
 */
export type LocalMix = 'top' | 'recent' | 'forgotten';
export type MixKind = LocalMix | 'new' | 'unheard' | `decade-${number}` | `genre-${string}` | `moment-${Moment}`;

/** Un moment ou une activité → les genres qui vont avec, dans les langues courantes des bibliothèques */
export type Moment = 'morning' | 'sport' | 'focus' | 'evening' | 'party';
const MOMENT_GENRES: Record<Moment, RegExp> = {
  morning: /pop|folk|acoust|soul|funk|reggae|indie|country|vari[eé]t|chanson|singer/i,
  sport: /electro|dance|house|techno|trance|drum|dubstep|edm|hip.?hop|\brap\b|rock|metal|punk|hard/i,
  focus: /class|ambient|instrument|piano|lo.?fi|new age|soundtrack|bande originale|score|post.?rock|minimal|baroque|orchest/i,
  evening: /jazz|blues|soul|r&b|rnb|chill|downtempo|lounge|bossa|trip.?hop|neo.?soul|easy listening/i,
  party: /disco|funk|dance|house|pop|latin|reggaeton|salsa|afro|zouk|electro|eurodance/i,
};
export const genresFor = (m: Moment, all: string[]): string[] => all.filter((g) => MOMENT_GENRES[m].test(g));
/** Le moment présent d'abord */
export function momentsFor(hour: number): Moment[] {
  const now: Moment = hour >= 5 && hour < 11 ? 'morning' : hour < 17 && hour >= 11 ? 'focus' : hour < 20 && hour >= 17 ? 'sport' : 'evening';
  return [now, ...(['morning', 'sport', 'focus', 'evening', 'party'] as const).filter((m) => m !== now)];
}

export const MIX_KINDS: LocalMix[] = ['top', 'recent', 'forgotten'];

export const isLocalMix = (k: string): k is LocalMix => (MIX_KINDS as string[]).includes(k);
export function isMixKind(k: string): k is MixKind {
  return isLocalMix(k) || k === 'new' || k === 'unheard' || /^decade-\d{4}$/.test(k) || /^genre-.+/.test(k) || /^moment-(morning|sport|focus|evening|party)$/.test(k);
}

const MONTH = 30 * 86400_000;

export function mixTracks(kind: LocalMix, limit = 50): MediaItem[] {
  const hist = Object.values(historyStore.get()).filter((e) => e.item.type === 'track');
  if (kind === 'top') {
    return hist
      .filter((e) => e.plays > 0)
      .sort((a, b) => b.plays - a.plays || b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, limit)
      .map((e) => e.item);
  }
  if (kind === 'recent') {
    return hist.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, limit).map((e) => e.item);
  }
  // Favoris oubliés : titres en favoris pas écoutés depuis un mois (ou jamais)
  const last = new Map(hist.map((e) => [e.item.id, Date.parse(e.updatedAt)]));
  const now = Date.now();
  return Object.values(favoritesStore.get())
    .filter((f) => f.item.type === 'track' && now - (last.get(f.item.id) ?? 0) > MONTH)
    .sort((a, b) => (last.get(a.item.id) ?? 0) - (last.get(b.item.id) ?? 0))
    .slice(0, limit)
    .map((f) => f.item);
}

function shuffled<T>(a: T[]): T[] {
  const r = [...a];
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [r[i], r[j]] = [r[j], r[i]];
  }
  return r;
}

/** Pistes de quelques albums, lues en parallèle (limité pour rester rapide) */
async function tracksOf(albums: MediaItem[], max = 12): Promise<MediaItem[]> {
  const lists = await Promise.all(albums.slice(0, max).map((a) => getChildren(a.id).catch(() => [] as MediaItem[])));
  return lists.flat().filter((t) => t.type === 'track');
}

const musicLibs = async () => (await listLibraries()).filter((l) => l.type === 'album');

export async function hasMusicLibrary(): Promise<boolean> {
  return (await musicLibs().catch(() => [])).length > 0;
}

/** Mix tiré des serveurs (ajouts du mois, jamais écoutés, décennie, genre) */
export async function serverMix(kind: Exclude<MixKind, LocalMix>, limit = 60): Promise<MediaItem[]> {
  const libs = await musicLibs();
  const each = <T>(fn: (l: (typeof libs)[number]) => Promise<T[]>) => Promise.all(libs.map((l) => fn(l).catch(() => [] as T[]))).then((r) => r.flat());
  if (kind === 'new') {
    const albums = await each((l) => listItems(l.provider, l.id, { sort: 'dateAdded', order: 'desc', limit: 24 }).then((r) => r.items));
    const month = Date.now() - 31 * 86400_000;
    const recent = albums.filter((a) => !a.dateAdded || Date.parse(a.dateAdded) >= month);
    const pick = (recent.length >= 2 ? recent : albums.slice(0, 6)).sort((a, b) => (b.dateAdded ?? '').localeCompare(a.dateAdded ?? ''));
    return (await tracksOf(pick)).slice(0, limit * 2);
  }
  if (kind === 'unheard') {
    const heard = new Set(Object.keys(historyStore.get()));
    const albums = shuffled(await each((l) => listItems(l.provider, l.id, { sort: 'random', limit: 30 }).then((r) => r.items)));
    return shuffled((await tracksOf(albums, 14)).filter((t) => !heard.has(t.id))).slice(0, limit);
  }
  if (kind.startsWith('decade-')) {
    const d = parseInt(kind.slice(7), 10);
    const albums = await each((l) => listItems(l.provider, l.id, { sort: 'random', limit: 120 }).then((r) => r.items));
    return shuffled(await tracksOf(albums.filter((a) => a.year !== undefined && a.year >= d && a.year < d + 10), 14)).slice(0, limit);
  }
  if (kind.startsWith('moment-')) {
    const m = kind.slice(7) as Moment;
    const albums = await each(async (l) => {
      // Quelques genres au hasard parmi ceux qui conviennent, et quelques albums de chacun
      const some = shuffled(genresFor(m, await genres(l.provider, l.id))).slice(0, 6);
      return (await Promise.all(some.map((genre) => listItems(l.provider, l.id, { genre, sort: 'random', limit: 6 }).then((r) => r.items).catch(() => [] as MediaItem[])))).flat();
    });
    return shuffled(await tracksOf(shuffled([...new Map(albums.map((a) => [a.id, a])).values()]), 14)).slice(0, limit);
  }
  const genre = kind.slice(6);
  const albums = await each((l) => listItems(l.provider, l.id, { genre, sort: 'random', limit: 20 }).then((r) => r.items));
  return shuffled(await tracksOf(shuffled(albums), 14)).slice(0, limit);
}

/** Décennies et genres que tu écoutes le plus (au moins 3 titres), pour proposer les mix correspondants */
export function favoriteDecadesAndGenres(): { decades: number[]; genres: string[] } {
  const hist = Object.values(historyStore.get()).filter((e) => e.item.type === 'track');
  const dec = new Map<number, number>();
  const gen = new Map<string, number>();
  for (const e of hist) {
    const w = Math.max(1, e.plays);
    if (e.item.year) dec.set(Math.floor(e.item.year / 10) * 10, (dec.get(Math.floor(e.item.year / 10) * 10) ?? 0) + w);
    for (const g of e.item.genres ?? []) gen.set(g, (gen.get(g) ?? 0) + w);
  }
  const top = <K>(m: Map<K, number>, n: number) => [...m.entries()].filter(([, c]) => c >= 3).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => k);
  return { decades: top(dec, 3), genres: top(gen, 3) };
}
