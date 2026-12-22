/** Mangas lus jusqu'au bout → AniList et MyAnimeList. La fiche est choisie seulement si le titre correspond vraiment. */
import type { MediaItem } from '@umh/types';
import { getItem } from '../direct/engine';
import { anilist, animeSyncOn, malCall } from './anime';
import { createStore, settingsStore } from './store';

export interface MangaEntry {
  id: number;
  idMal?: number;
  chapters?: number;
  volumes?: number;
}
export interface Read {
  volume?: number;
  chapter?: number;
}

const VOLUME = /(?:\btomes?|\bvol(?:ume)?s?|\bband|\btomo|\bt|\bv)[\s.#°n-]*0*(\d{1,3})\b|第?\s*0*(\d{1,3})\s*[巻卷]/i;
const CHAPTER = /(?:\bchapitres?|\bchapters?|\bcap[ií]tulos?|\bcapitolo|\bkapitel|\bchap?|\bcap|\bc)[\s.#°-]*0*(\d{1,4})(?:[.,]\d+)?\b|第?\s*0*(\d{1,4})\s*[話话章]/i;

/** « One Piece T03 », « Tome 3 · Chapitre 21 », « 第3巻 » */
export function readOf(title: string, pages: number): Read {
  const num = (m: RegExpExecArray | null) => (m ? +(m[1] ?? m[2]) : undefined);
  const volume = num(VOLUME.exec(title));
  const chapter = num(CHAPTER.exec(title));
  if (volume !== undefined || chapter !== undefined) return { volume, chapter };
  // Un numéro seul à la fin : un tome s'il est épais, sinon un chapitre
  const last = /(?:^|\D)0*(\d{1,4})\s*(?:[([].*)?$/.exec(title.replace(/\.\w{2,4}$/, ''));
  if (!last || +last[1] === 0) return {};
  return pages > 70 ? { volume: +last[1] } : { chapter: +last[1] };
}

const plain = (t: string) =>
  t
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\((19|20)\d\d\)|\[.*?\]/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, '');

interface RawManga {
  id: number;
  idMal?: number | null;
  chapters?: number | null;
  volumes?: number | null;
  title: { romaji?: string | null; english?: string | null; native?: string | null };
  synonyms?: string[];
  format?: string;
}

/** Fiche au même titre, quelle que soit la langue ; sans correspondance exacte, rien n'est envoyé */
export function sameManga(title: string, hits: RawManga[]): MangaEntry | null {
  const want = plain(title);
  const m = want && hits.find((h) => h.format !== 'NOVEL' && [h.title.romaji, h.title.english, h.title.native, ...(h.synonyms ?? [])].some((t) => t && plain(t) === want));
  return m ? { id: m.id, idMal: m.idMal ?? undefined, chapters: m.chapters ?? undefined, volumes: m.volumes ?? undefined } : null;
}

const known = createStore<Record<string, { at: number; e: MangaEntry | null }>>('umh_manga_ids', {}, false);

async function entryOf(key: string, title: string): Promise<MangaEntry | null> {
  const c = known.get()[key];
  if (c && Date.now() - c.at < 14 * 86400_000) return c.e;
  const d = await anilist<{ Page: { media: RawManga[] } }>('query($s:String){Page(perPage:8){media(search:$s,type:MANGA){id idMal chapters volumes format synonyms title{romaji english native}}}}', { s: title });
  const e = sameManga(title, d.Page.media);
  known.set((all) => Object.fromEntries(Object.entries({ ...all, [key]: { at: Date.now(), e } }).sort((a, b) => b[1].at - a[1].at).slice(0, 200)));
  return e;
}

export async function mangaMarkRead(book: MediaItem, pages: number): Promise<void> {
  if (!animeSyncOn() || !settingsStore.get().mangaSync) return;
  const read = readOf(book.title, pages);
  if (!read.volume && !read.chapter && book.episodeNumber) Object.assign(read, pages > 70 ? { volume: book.episodeNumber } : { chapter: book.episodeNumber });
  if (!read.volume && !read.chapter) return;
  const series = book.albumId ? await getItem(book.albumId).catch(() => null) : null;
  // Fichier isolé : le titre de la série est ce qui précède le numéro
  const title = series?.title ?? book.seriesTitle ?? book.title.replace(/\.\w{2,4}$/, '').replace(VOLUME, ' ').replace(CHAPTER, ' ').replace(/[\s\-_#·,]*\d*\s*$/, '');
  if (!title.trim()) return;
  const e = await entryOf(series?.id ?? `t:${plain(title)}`, title.trim());
  if (!e) return;
  const s = settingsStore.get();
  await Promise.all([s.anilistToken ? toAnilist(e, read) : null, s.malToken && e.idMal ? toMal(e, read) : null]);
}

/** Terminé seulement si la fiche connaît le nombre de tomes ou de chapitres */
const finished = (e: MangaEntry, r: Read) => (!!e.volumes && (r.volume ?? 0) >= e.volumes) || (!!e.chapters && (r.chapter ?? 0) >= e.chapters);

async function toAnilist(e: MangaEntry, r: Read): Promise<void> {
  const token = settingsStore.get().anilistToken;
  const cur = (await anilist<{ Media: { mediaListEntry?: { progress?: number; progressVolumes?: number; status?: string } | null } }>('query($id:Int){Media(id:$id){mediaListEntry{progress progressVolumes status}}}', { id: e.id }, token)).Media.mediaListEntry;
  // Un tome relu ne fait jamais reculer l'avancement
  if (cur?.status === 'COMPLETED') return;
  const v: Record<string, unknown> = {};
  if (r.chapter && r.chapter > (cur?.progress ?? 0)) v.p = r.chapter;
  if (r.volume && r.volume > (cur?.progressVolumes ?? 0)) v.v = r.volume;
  if (!Object.keys(v).length) return;
  await anilist('mutation($id:Int,$p:Int,$v:Int,$s:MediaListStatus){SaveMediaListEntry(mediaId:$id,progress:$p,progressVolumes:$v,status:$s){id}}', { id: e.id, ...v, s: finished(e, r) ? 'COMPLETED' : 'CURRENT' }, token);
}

async function toMal(e: MangaEntry, r: Read): Promise<void> {
  const cur = (await malCall(`/manga/${e.idMal}?fields=my_list_status`, 'GET')).my_list_status as { num_chapters_read?: number; num_volumes_read?: number; status?: string } | undefined;
  if (cur?.status === 'completed') return;
  const v: Record<string, string> = {};
  if (r.chapter && r.chapter > (cur?.num_chapters_read ?? 0)) v.num_chapters_read = String(r.chapter);
  if (r.volume && r.volume > (cur?.num_volumes_read ?? 0)) v.num_volumes_read = String(r.volume);
  if (!Object.keys(v).length) return;
  await malCall(`/manga/${e.idMal}/my_list_status`, 'PATCH', { ...v, status: finished(e, r) ? 'completed' : 'reading' });
}
