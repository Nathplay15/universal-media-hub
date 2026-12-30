import { parseCatchup, type Catchup } from './catchup';
import type { MediaItem } from '@umh/types';
import { tr } from '../i18n';

export const VIDEO_EXTS = new Set(['mkv', 'mp4', 'avi', 'mov', 'wmv', 'flv', 'webm', 'm4v', 'mpg', 'mpeg', 'ts', 'm2ts', 'mts', 'ogv', '3gp', 'vob', 'divx', 'iso']);
export const AUDIO_EXTS = new Set(['mp3', 'flac', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'wav', 'wma', 'alac', 'aiff', 'ape', 'mka']);
export const SUB_EXTS = new Set(['srt', 'vtt', 'ass', 'ssa']);
/** Livres et BD en un seul fichier (CBR : souvent un ZIP mal nommé) */
export const BOOK_EXTS = new Set(['epub', 'cbz', 'cbr', 'cb7', 'pdf']);
export const IMAGE_EXTS = new Set(['jpg', 'jpeg', 'png', 'webp']);

/** Adresse d'une liste HLS, y compris passée en paramètre à un relais (« ?url=…index.m3u8 ») */
export const isHlsUrl = (url: string): boolean => /\.m3u8(\?|&|#|$|%3F|%26)/i.test(url) || /\/hls\//i.test(url);
/** L'adresse a-t-elle une extension de fichier (nom de domaine et paramètres mis à part) ? */
export const hasExt = (url: string): boolean => /\.[a-z0-9]{2,5}$/i.test(url.replace(/^[a-z]+:\/\/[^/?#]*/i, '').split(/[?#]/)[0]);
const hostOf = (url: string): string => /^[a-z]+:\/\/([^/?#]*)/i.exec(url)?.[1].toLowerCase() ?? '';
/** Serveurs dont les adresses sans extension se sont révélées être du HLS : ouvertes comme il faut dès la chaîne suivante */
const hlsHosts = new Set<string>();
export const noteHlsHost = (url: string): void => void hlsHosts.add(hostOf(url));
export const knownHlsHost = (url: string): boolean => hlsHosts.has(hostOf(url));

export function extOf(p: string): string {
  const clean = p.split(/[?#]/)[0];
  const slash = clean.lastIndexOf('/');
  const i = clean.lastIndexOf('.');
  return i < 0 || i < slash ? '' : clean.slice(i + 1).toLowerCase();
}

export function mimeFor(name: string): string | undefined {
  const e = extOf(name);
  const map: Record<string, string> = {
    mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mkv: 'video/x-matroska', mov: 'video/quicktime',
    ts: 'video/mp2t', m3u8: 'application/vnd.apple.mpegurl', mp3: 'audio/mpeg', flac: 'audio/flac', m4a: 'audio/mp4',
    aac: 'audio/aac', ogg: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav',
  };
  return map[e];
}

export interface ParsedName {
  title: string;
  year?: number;
  season?: number;
  episode?: number;
  series?: string;
  episodeTitle?: string;
}

const JUNK = /\b(2160p|1080p|1080i|720p|576p|480p|4k|uhd|hdr10\+?|hdr|dv|dolby ?vision|bluray|blu-ray|bdrip|brrip|dvdrip|webrip|web-?dl|web|hdtv|hdrip|x264|x265|h\.?264|h\.?265|hevc|avc|xvid|divx|aac|ac3|eac3|dts(-hd)?|truehd|atmos|ddp?\d?\.?\d?|remux|proper|repack|multi|vff|vfq|vfi|vf2?|vostfr|vost|truefrench|french|subfrench|english|10bit|8bit|imax|extended|unrated|directors ?cut|internal)\b/gi;

function tidy(s: string): string {
  return s
    .replace(/[._]+/g, ' ')
    .replace(/\[[^\]]*\]|\{[^}]*\}/g, ' ')
    .replace(JUNK, ' ')
    .replace(/\s+-\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Déduit titre / année / saison / épisode d'un nom de fichier. */
export function parseName(fileName: string): ParsedName {
  const base = fileName.replace(/\.[a-z0-9]{2,4}$/i, '');
  const se = base.match(/^(.*?)[ ._\-[(]*(?:[Ss](\d{1,2})[ ._-]?[Ee](\d{1,3})|(\d{1,2})x(\d{2,3}))(.*)$/);
  if (se) {
    const series = tidy(se[1].replace(/\(?(19|20)\d{2}\)?\s*$/, '')) || tidy(se[1]);
    const season = parseInt(se[2] ?? se[4], 10);
    const episode = parseInt(se[3] ?? se[5], 10);
    const rest = tidy(se[6].replace(/^[ ._-]*[Ee]\d{1,3}/, '').replace(/\b(19|20)\d{2}\b.*$/, ''));
    return {
      title: `${series} S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}`,
      series,
      season,
      episode,
      episodeTitle: rest && rest.length < 80 ? rest.replace(/^[-–\s]+/, '') : undefined,
    };
  }
  // On retient la dernière année du nom (« Blade.Runner.2049.2017 » → 2017)
  const years = [...base.matchAll(/[ ._([](19\d{2}|20\d{2})(?=[ ._)\]]|$)/g)];
  const ym = years[years.length - 1];
  const year = ym ? parseInt(ym[1], 10) : undefined;
  let titlePart = base;
  if (ym && ym.index !== undefined && ym.index > 0) titlePart = base.slice(0, ym.index);
  const title = tidy(titlePart.replace(/\([^)]*\)/g, ' ')) || tidy(base) || base;
  return { title, year };
}

export function formatBytes(n?: number): string {
  if (!n || n <= 0) return '';
  const u = ['o', tr("Ko"), tr("Mo"), tr("Go"), 'To'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v >= 10 || i === 0 ? 0 : 1)} ${u[i]}`;
}

export interface FileEntry {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  modified?: string;
}

/** Transforme une entrée de système de fichiers en MediaItem. */
export function fileToItem(sourceId: string, e: FileEntry): MediaItem {
  const ext = extOf(e.name);
  const isVideo = !e.isDir && VIDEO_EXTS.has(ext);
  const isAudio = !e.isDir && AUDIO_EXTS.has(ext);
  const parsed = isVideo ? parseName(e.name) : null;
  const type: MediaItem['type'] = e.isDir ? 'folder' : isBook(e.name) ? 'comic' : isPhoto(e.name) ? 'photo' : isAudio ? 'track' : parsed?.season !== undefined ? 'episode' : isVideo ? 'movie' : 'video';
  return {
    id: `${sourceId}:${encodeURIComponent(e.path)}`,
    provider: sourceId,
    type,
    title: e.isDir ? e.name : parsed ? (parsed.episodeTitle ? parsed.episodeTitle : parsed.title) : e.name.replace(/\.[^.]+$/, ''),
    year: parsed?.year,
    seriesTitle: parsed?.series,
    seasonNumber: parsed?.season,
    episodeNumber: parsed?.episode,
    isFolder: e.isDir,
    size: e.size || undefined,
    dateAdded: e.modified,
    extra: { path: e.path, isDir: e.isDir, fileName: e.name, playable: isVideo || isAudio },
  };
}

export function sortFileItems(items: MediaItem[]): MediaItem[] {
  return [...items].sort(
    (a, b) =>
      Number(!!b.isFolder) - Number(!!a.isFolder) ||
      (a.seasonNumber ?? 0) - (b.seasonNumber ?? 0) ||
      (a.episodeNumber ?? 0) - (b.episodeNumber ?? 0) ||
      String(a.extra?.fileName ?? a.title).localeCompare(String(b.extra?.fileName ?? b.title), 'fr', { numeric: true }),
  );
}

/** Photos des dossiers ; les HEIC ne s'affichent qu'à travers un serveur qui les convertit (Nextcloud) */
export const isPhoto = (name: string): boolean => IMAGE_EXTS.has(extOf(name)) || /^(gif|avif|heic|heif)$/.test(extOf(name));

export const isBook = (name: string): boolean => BOOK_EXTS.has(extOf(name));

export function isMediaFile(name: string): boolean {
  const e = extOf(name);
  return VIDEO_EXTS.has(e) || AUDIO_EXTS.has(e);
}

/* ------------------------------------------------------------------ M3U ---- */

export interface M3uEntry {
  name: string;
  url: string;
  logo?: string;
  group?: string;
  tvgId?: string;
  tvgName?: string;
  chno?: string;
  duration?: number;
  userAgent?: string;
  /** Adresse d'origine exigée par certains fournisseurs */
  referrer?: string;
  /** Programmes déjà diffusés encore disponibles */
  catchup?: Catchup;
}

export function parseM3u(text: string): { entries: M3uEntry[]; epgUrl?: string } {
  const lines = text.replace(/\r/g, '').split('\n');
  const entries: M3uEntry[] = [];
  let epgUrl: string | undefined;
  let cur: Partial<M3uEntry> | null = null;
  let allCatchup: Catchup | undefined;
  const attr = (line: string, key: string): string | undefined => {
    const m = line.match(new RegExp(`(?:^|[\\s,])${key}="([^"]*)"`, 'i'));
    return m ? m[1].trim() || undefined : undefined;
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#EXTM3U')) {
      epgUrl = attr(line, 'x-tvg-url') ?? attr(line, 'url-tvg');
      if (epgUrl) epgUrl = epgUrl.split(',')[0].trim();
      allCatchup = parseCatchup((n) => attr(line, n));
      continue;
    }
    if (line.startsWith('#EXTINF')) {
      const comma = line.indexOf(',', line.lastIndexOf('"') > 0 ? line.lastIndexOf('"') : 0);
      const dm = line.match(/^#EXTINF:\s*(-?\d+(?:\.\d+)?)/);
      cur = {
        name: comma >= 0 ? line.slice(comma + 1).trim() : '',
        logo: attr(line, 'tvg-logo'),
        group: attr(line, 'group-title'),
        tvgId: attr(line, 'tvg-id'),
        tvgName: attr(line, 'tvg-name'),
        chno: attr(line, 'tvg-chno') ?? attr(line, 'channel-number'),
        duration: dm ? parseFloat(dm[1]) : undefined,
        catchup: parseCatchup((n) => attr(line, n), allCatchup) ?? (/tvg-rec="0"|catchup-days="0"|catchup="(none|0)"/i.test(line) ? undefined : allCatchup),
      };
      continue;
    }
    if (line.startsWith('#EXTGRP:')) {
      if (cur) cur.group = cur.group ?? line.slice(8).trim();
      continue;
    }
    if (line.startsWith('#EXTVLCOPT:')) {
      const ua = line.match(/http-user-agent=(.+)$/i);
      if (cur && ua) cur.userAgent = ua[1].trim();
      const ref = line.match(/http-referr?er=(.+)$/i);
      if (cur && ref) cur.referrer = ref[1].trim();
      continue;
    }
    if (line.startsWith('#')) continue;
    // Forme de Kodi : adresse|User-Agent=…&Referer=…
    const [url, opts] = line.split('|');
    const kodi = new URLSearchParams(opts ?? '');
    const opt = (n: string) => [...kodi].find(([k]) => k.toLowerCase() === n)?.[1];
    const entry: M3uEntry = {
      name: cur?.name || cur?.tvgName || url.split('/').pop() || url,
      url,
      logo: cur?.logo,
      group: cur?.group,
      tvgId: cur?.tvgId,
      tvgName: cur?.tvgName,
      chno: cur?.chno,
      duration: cur?.duration,
      userAgent: opt('user-agent') ?? cur?.userAgent,
      referrer: opt('referer') ?? opt('referrer') ?? cur?.referrer,
      catchup: cur?.catchup,
    };
    entries.push(entry);
    cur = null;
  }
  return { entries, epgUrl };
}

/* ---------------------------------------------------------------- XMLTV ---- */

export interface EpgProgram {
  channel: string;
  start: number;
  stop: number;
  title: string;
  desc?: string;
  category?: string;
}

/** "20240101203000 +0100" → timestamp ms */
export function parseXmltvDate(s: string): number {
  const m = s.trim().match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?\s*([+-]\d{4})?/);
  if (!m) return NaN;
  const [, y, mo, d, h, mi, sec, tz] = m;
  let t = Date.UTC(+y, +mo - 1, +d, +h, +mi, +(sec ?? 0));
  if (tz) {
    const sign = tz[0] === '-' ? -1 : 1;
    const off = sign * (parseInt(tz.slice(1, 3), 10) * 60 + parseInt(tz.slice(3, 5), 10));
    t -= off * 60000;
  }
  return t;
}

/** Parse XMLTV par regex (léger, tolérant aux très gros fichiers). Ne garde que la fenêtre [from, to] et les chaînes de `only`. */
export function parseXmltv(xml: string, from = Date.now() - 3 * 3600_000, to = Date.now() + 24 * 3600_000, only?: Set<string>): Map<string, EpgProgram[]> {
  const out = new Map<string, EpgProgram[]>();
  const re = /<programme\b([^>]*)>([\s\S]*?)<\/programme>/g;
  const decode = (s: string) =>
    s
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(parseInt(n, 10)))
      .replace(/&amp;/g, '&')
      .trim();
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const attrs = m[1];
    const start = parseXmltvDate(attrs.match(/start="([^"]+)"/)?.[1] ?? '');
    const stop = parseXmltvDate(attrs.match(/stop="([^"]+)"/)?.[1] ?? '');
    if (!isFinite(start) || !isFinite(stop) || stop < from || start > to) continue;
    const channel = decode(attrs.match(/channel="([^"]+)"/)?.[1] ?? '');
    if (only && !only.has(channel)) continue;
    const body = m[2];
    const title = decode(body.match(/<title[^>]*>([\s\S]*?)<\/title>/)?.[1] ?? '');
    let desc = body.match(/<desc[^>]*>([\s\S]*?)<\/desc>/)?.[1];
    // Résumés entiers pour la journée, raccourcis au-delà (guides de plusieurs dizaines de mégaoctets)
    if (desc && desc.length > 260 && Math.abs(start - Date.now()) > 86400_000) desc = `${desc.slice(0, 240)}…`;
    const category = body.match(/<category[^>]*>([\s\S]*?)<\/category>/)?.[1];
    const p: EpgProgram = { channel, start, stop, title, desc: desc ? decode(desc) : undefined, category: category ? decode(category) : undefined };
    const arr = out.get(channel);
    if (arr) arr.push(p);
    else out.set(channel, [p]);
  }
  for (const arr of out.values()) arr.sort((a, b) => a.start - b.start);
  return out;
}

/* ------------------------------------------------------------------ RSS ---- */

export interface RssEpisode {
  guid: string;
  title: string;
  url: string;
  mime?: string;
  pubDate?: string;
  duration?: number;
  description?: string;
  image?: string;
  /** Texte fourni par l'émission (SRT, WebVTT ou JSON) */
  transcript?: string;
}

export interface RssFeed {
  title: string;
  description?: string;
  image?: string;
  author?: string;
  episodes: RssEpisode[];
}

export function parseItunesDuration(s?: string | null): number | undefined {
  if (!s) return undefined;
  const t = s.trim();
  if (/^\d+$/.test(t)) return parseInt(t, 10);
  const parts = t.split(':').map((x) => parseInt(x, 10));
  if (parts.some((x) => isNaN(x))) return undefined;
  return parts.reduce((acc, x) => acc * 60 + x, 0);
}

export function stripHtml(s?: string | null): string | undefined {
  if (!s) return undefined;
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function parseRss(xml: string): RssFeed {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  const channel = doc.getElementsByTagName('channel')[0];
  if (!channel) throw new Error(tr("Flux RSS invalide"));
  const childText = (el: Element, tag: string): string | undefined => {
    for (const c of Array.from(el.children)) if (c.tagName === tag || c.localName === tag) return c.textContent ?? undefined;
    return undefined;
  };
  const itunesImage = (el: Element): string | undefined => {
    for (const c of Array.from(el.children)) if (c.tagName === 'itunes:image') return c.getAttribute('href') ?? undefined;
    return undefined;
  };
  const said = (el: Element): string | undefined => {
    const all = Array.from(el.children).filter((c) => c.tagName === 'podcast:transcript' && /^https?:/i.test(c.getAttribute('url') ?? ''));
    const pick = ['vtt', 'srt', 'subrip', 'json'].map((k) => all.find((c) => (c.getAttribute('type') ?? '').includes(k))).find(Boolean);
    return pick?.getAttribute('url') ?? undefined;
  };
  const chImage = itunesImage(channel) ?? channel.getElementsByTagName('image')[0]?.getElementsByTagName('url')[0]?.textContent ?? undefined;
  const episodes: RssEpisode[] = [];
  for (const it of Array.from(channel.getElementsByTagName('item'))) {
    const enc = it.getElementsByTagName('enclosure')[0];
    const url = enc?.getAttribute('url');
    if (!url) continue;
    episodes.push({
      guid: childText(it, 'guid') ?? url,
      title: childText(it, 'title') ?? tr("Épisode"),
      url,
      mime: enc.getAttribute('type') ?? undefined,
      pubDate: childText(it, 'pubDate'),
      duration: parseItunesDuration(childText(it, 'itunes:duration')),
      description: stripHtml(childText(it, 'description') ?? childText(it, 'itunes:summary')),
      image: itunesImage(it) ?? chImage,
      transcript: said(it),
    });
  }
  return {
    title: childText(channel, 'title') ?? tr("Podcast"),
    description: stripHtml(childText(channel, 'description')),
    image: chImage,
    author: childText(channel, 'itunes:author'),
    episodes,
  };
}

/** Petit hash stable (djb2) pour fabriquer des identifiants courts. */
export function hashStr(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** Pagination/tri génériques pour les sources sans tri côté serveur. */
export function pageLocal(all: MediaItem[], opts: { offset?: number; limit?: number; sort?: string; order?: 'asc' | 'desc'; genre?: string; filter?: string }) {
  let items = all;
  if (opts.genre) items = items.filter((i) => i.genres?.includes(opts.genre!));
  if (opts.filter === 'unwatched') items = items.filter((i) => !i.watched);
  if (opts.filter === 'watched') items = items.filter((i) => i.watched);
  if (opts.filter === 'favorites') items = items.filter((i) => i.favorite);
  const sort = opts.sort ?? 'title';
  const dir = opts.order === 'desc' ? -1 : 1;
  const cmp: Record<string, (a: MediaItem, b: MediaItem) => number> = {
    title: (a, b) => a.title.localeCompare(b.title, 'fr', { numeric: true }),
    dateAdded: (a, b) => (a.dateAdded ?? '').localeCompare(b.dateAdded ?? ''),
    rating: (a, b) => (a.rating ?? 0) - (b.rating ?? 0),
    duration: (a, b) => (a.duration ?? 0) - (b.duration ?? 0),
    year: (a, b) => (a.year ?? 0) - (b.year ?? 0),
  };
  if (sort === 'random') items = [...items].sort(() => Math.random() - 0.5);
  else if (cmp[sort]) items = [...items].sort((a, b) => cmp[sort](a, b) * dir || a.title.localeCompare(b.title, 'fr'));
  const offset = opts.offset ?? 0;
  const limit = opts.limit ?? 100;
  return { items: items.slice(offset, offset + limit), total: items.length };
}

/** Paroles au format LRC ([mm:ss.xx] texte) ; sans horodatage : lignes simples. */
export function parseLrc(text: string): { text: string; start?: number }[] {
  const out: { text: string; start?: number }[] = [];
  let timed = false;
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    const tags = [...raw.matchAll(/\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g)];
    const line = raw.replace(/\[[^\]]*\]/g, '').trim();
    if (tags.length) {
      timed = true;
      for (const t of tags) out.push({ text: line, start: parseInt(t[1], 10) * 60 + parseFloat(t[2].replace(':', '.')) });
    } else if (!/^\[[a-z]+:/i.test(raw.trim())) out.push({ text: line });
  }
  if (timed) return out.filter((l) => l.start !== undefined).sort((a, b) => (a.start ?? 0) - (b.start ?? 0));
  // Texte simple : on retire les lignes vides du début et de la fin
  while (out.length && !out[0].text) out.shift();
  while (out.length && !out[out.length - 1].text) out.pop();
  return out;
}
