import type { MediaItem } from '@umh/types';
import { httpText } from '../direct/http';
import { settingsStore } from './store';
import { gtx } from './translate';
import { langCode, tr } from '../i18n';

/** Avertissements de contenu votés par la communauté de doesthedogdie.com (clé personnelle gratuite) */
export interface Warning {
  name: string;
  yes: number;
  no: number;
}

const API = 'https://www.doesthedogdie.com';
export const dogEnabled = () => !!settingsStore.get().dddKey?.trim();

async function get<T>(path: string): Promise<T> {
  const r = await httpText(API + path, { headers: { Accept: 'application/json', 'X-API-KEY': settingsStore.get().dddKey.trim() }, timeoutMs: 15000 });
  if (r.status === 401 || r.status === 403) throw new Error(tr("Clé Does the Dog Die refusée"));
  if (!r.ok) throw new Error(`Does the Dog Die : HTTP ${r.status}`);
  return JSON.parse(r.text) as T;
}

interface Hit { id: number; name: string; releaseYear?: string | number; tmdbId?: number; itemType?: { name?: string } }
interface Stat { yesSum: number; noSum: number; topic?: { name?: string } }

export function pickHit(hits: Hit[], it: MediaItem): Hit | undefined {
  const tmdb = Number(it.extra?.tmdbId);
  const kind = it.type === 'show' ? 'tv' : 'movie';
  const same = hits.filter((h) => !h.itemType?.name || h.itemType.name.toLowerCase().includes(kind));
  return (tmdb && same.find((h) => h.tmdbId === tmdb)) || same.find((h) => it.year && Math.abs(Number(h.releaseYear) - it.year) <= 1);
}

/** Sujets où le « oui » l'emporte nettement, les plus votés d'abord */
export const confirmed = (stats: Stat[]): Warning[] =>
  stats
    .filter((s) => s.topic?.name && s.yesSum >= 3 && s.yesSum > s.noSum * 1.5)
    .map((s) => ({ name: s.topic!.name!, yes: s.yesSum, no: s.noSum }))
    .sort((a, b) => b.yes - a.yes);

const memo = new Map<string, Promise<Warning[] | null>>();

/** null = titre inconnu du site */
export function warnings(it: MediaItem): Promise<Warning[] | null> {
  if (!dogEnabled() || (it.type !== 'movie' && it.type !== 'show')) return Promise.resolve(null);
  let p = memo.get(it.id);
  if (!p) {
    p = (async () => {
      const imdb = typeof it.extra?.imdbId === 'string' ? it.extra.imdbId : '';
      let hit = imdb ? (await get<{ items?: Hit[] }>(`/dddsearch?imdb=${encodeURIComponent(imdb)}`)).items?.[0] : undefined;
      hit ??= pickHit((await get<{ items?: Hit[] }>(`/dddsearch?q=${encodeURIComponent(it.originalTitle && /^[\x20-\x7e]+$/.test(it.originalTitle) ? it.originalTitle : it.title)}`)).items ?? [], it);
      if (!hit) return null;
      const list = confirmed((await get<{ topicItemStats?: Stat[] }>(`/media/${hit.id}`)).topicItemStats ?? []).slice(0, 40);
      if (!list.length || langCode === 'en') return list;
      // Les sujets sont en anglais : traduits si le service répond
      const names = await gtx(list.map((w) => w.name).join('\n'), langCode).then((r) => r.out.split('\n'), () => []);
      return names.length === list.length ? list.map((w, i) => ({ ...w, name: names[i].trim() || w.name })) : list;
    })();
    memo.set(it.id, p);
    p.catch(() => memo.delete(it.id));
  }
  return p;
}

export async function testDogKey(): Promise<void> {
  await get('/dddsearch?q=old%20yeller');
  memo.clear();
}
