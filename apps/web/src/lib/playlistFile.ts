import type { MediaItem } from '@umh/types';
import { addToPlaylist, editablePlaylists, getSources, providerFor } from '../direct/engine';
import { isKids } from './profiles';

export interface Wanted { title: string; artist: string; album?: string }
export interface PlaylistFile { name: string; tracks: Wanted[] }

const fold = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** Titre sans ce que les plateformes y ajoutent : (feat. X), - Remastered 2011, [Live]… */
export const bareTitle = (t: string): string =>
  fold(t.replace(/\s*[([](?:feat|ft|with|avec|remaster|deluxe|bonus|explicit|version|mono|stereo|live|radio|single|\d{4})[^)\]]*[)\]]/gi, '').replace(/\s+-\s+(?:\d{4}\s+)?(?:remaster(?:ed)?|live|radio|single|mono|stereo|version|bonus|edit)\b.*$/i, '').replace(/\s+(?:feat|ft)\.? .*$/i, '')) || fold(t);

/** « Artiste - Titre » ; sans tiret, tout est le titre */
function fromLine(l: string): Wanted | null {
  const t = l.replace(/^\s*\d{1,3}[.)]\s+/, '').trim();
  if (!t) return null;
  const m = /^(.+?)\s+[-–—]\s+(.+)$/.exec(t);
  return m ? { artist: m[1].trim(), title: m[2].trim() } : { artist: '', title: t };
}

export function parseCsv(text: string): string[][] {
  const head = text.slice(0, text.search(/\r?\n|$/));
  const sep = [',', ';', '\t'].map((s) => [s, head.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === sep) {
      row.push(cell);
      cell = '';
    } else if (c === '\n') {
      row.push(cell.replace(/\r$/, ''));
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell || row.length) rows.push([...row, cell.replace(/\r$/, '')]);
  return rows.filter((r) => r.some((x) => x.trim()));
}

const column = (head: string[], ...names: RegExp[]) => {
  for (const n of names) {
    const i = head.findIndex((h) => n.test(fold(h)));
    if (i >= 0) return i;
  }
  return -1;
};

type Loose = Record<string, unknown>;
const text = (v: unknown): string => (typeof v === 'string' ? v : Array.isArray(v) ? text(v[0]) : v && typeof v === 'object' ? text((v as Loose).name ?? (v as Loose).title) : '');
/** Spotify (export du compte), Deezer, YouTube Music… : un objet qui a un titre et un artiste est un morceau */
function fromJson(v: unknown, out: Wanted[]): void {
  if (Array.isArray(v)) return v.forEach((x) => fromJson(x, out));
  if (!v || typeof v !== 'object') return;
  const o = v as Loose;
  const title = text(o.trackName ?? o.track_name ?? o.title ?? o.name ?? (typeof o.track === 'string' ? o.track : ''));
  const artist = text(o.artistName ?? o.artist_name ?? o.artist ?? o.artists ?? o.master_metadata_album_artist_name);
  if (title && artist) return void out.push({ title, artist, album: text(o.albumName ?? o.album) || undefined });
  Object.values(o).forEach((x) => typeof x === 'object' && fromJson(x, out));
}

/** Lit une playlist exportée : M3U, CSV (Exportify, TuneMyMusic, Soundiiz), JSON (Spotify), XSPF ou simple liste de titres */
export function parsePlaylistFile(fileName: string, raw: string): PlaylistFile[] {
  const body = raw.replace(/^\uFEFF/, '');
  const name = fileName.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/_/g, ' ').trim();
  const start = body.trimStart();
  if (start.startsWith('{') || start.startsWith('[')) {
    const j = JSON.parse(start) as Loose;
    const lists = Array.isArray(j.playlists) ? (j.playlists as Loose[]) : [j];
    return lists.map((l) => {
      const tracks: Wanted[] = [];
      fromJson(l, tracks);
      return { name: Array.isArray(l) ? name : text(l.name) || name, tracks };
    }).filter((l) => l.tracks.length);
  }
  if (/^<\?xml|^<playlist/i.test(start)) {
    const get = (b: string, tag: string) => (new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'i').exec(b)?.[1] ?? '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&').trim();
    const tracks = (start.match(/<track>[\s\S]*?<\/track>/gi) ?? []).map((b) => ({ title: get(b, 'title'), artist: get(b, 'creator'), album: get(b, 'album') || undefined })).filter((t) => t.title);
    return tracks.length ? [{ name: get(start.split(/<trackList>/i)[0], 'title') || name, tracks }] : [];
  }
  if (/^#EXTM3U/i.test(start) || /\.m3u8?$/i.test(fileName)) {
    const tracks: Wanted[] = [];
    let info = '';
    for (const l of start.split(/\r?\n/)) {
      if (/^#EXTINF/i.test(l)) info = l.slice(l.indexOf(',') + 1).trim();
      else if (l.trim() && !l.startsWith('#')) {
        // Sans #EXTINF : « 03 - Artiste - Titre.mp3 »
        const base = (l.split(/[\\/]/).pop() ?? '').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/^\d{1,3}\s*[-._]\s*/, '');
        const w = fromLine(info || base);
        if (w) tracks.push(w);
        info = '';
      }
    }
    return tracks.length ? [{ name: /^#PLAYLIST:(.+)$/im.exec(start)?.[1].trim() || name, tracks }] : [];
  }
  const rows = parseCsv(start);
  const head = rows[0] ?? [];
  const ti = column(head, /^(track|song|titre|title|nom du titre)( name| title)?$/, /track name|song name/, /^name$/, /\btitle\b/);
  const ar = column(head, /artist name/, /^(track )?artists?$/, /^artiste/, /artist/);
  if (ti >= 0 && ar >= 0 && ti !== ar) {
    const al = column(head, /^album( name| title)?$/, /album name/);
    const pl = column(head, /playlist name/, /^playlist$/);
    const by = new Map<string, Wanted[]>();
    for (const r of rows.slice(1)) {
      if (!r[ti]?.trim()) continue;
      const k = (pl >= 0 && r[pl]?.trim()) || name;
      by.set(k, [...(by.get(k) ?? []), { title: r[ti].trim(), artist: (r[ar] ?? '').trim(), album: (al >= 0 && r[al]?.trim()) || undefined }]);
    }
    return [...by].map(([n, tracks]) => ({ name: n, tracks }));
  }
  const tracks = start.split(/\r?\n/).map(fromLine).filter((x): x is Wanted => !!x);
  return tracks.length ? [{ name, tracks }] : [];
}

/** Ressemblance entre un morceau cherché et un morceau du serveur (0 = pas lui) */
export function matchScore(w: Wanted, it: Pick<MediaItem, 'title' | 'artist' | 'album' | 'type'>): number {
  if (it.type !== 'track') return 0;
  const a = bareTitle(w.title);
  const b = bareTitle(it.title);
  if (a !== b) return 0;
  let s = 50 + (fold(w.title) === fold(it.title) ? 10 : 0);
  if (w.artist) {
    const mine = fold(it.artist ?? '');
    const names = [fold(w.artist), ...w.artist.split(/[,;/&]|\bfeat\.?|\bft\.?/i).map(fold)].filter(Boolean);
    // Un homonyme d'un autre artiste n'est pas le bon morceau
    if (mine && !names.some((n) => ` ${mine} `.includes(` ${n} `) || ` ${n} `.includes(` ${mine} `))) return 0;
    s += mine ? 30 : 0;
  }
  if (w.album && it.album && bareTitle(w.album) === bareTitle(it.album)) s += 10;
  return s;
}

/** Sources de musique dont on peut modifier les playlists */
export async function playlistSources(): Promise<{ id: string; name: string }[]> {
  if (isKids) return [];
  const out: { id: string; name: string }[] = [];
  for (const s of await getSources()) if (s.enabled && (await providerFor(s.id).then((p) => !!p.addToPlaylist && p.source.type !== 'kodi').catch(() => false))) out.push({ id: s.id, name: s.name });
  return out;
}

/** Cherche chaque morceau sur le serveur, quelques-uns à la fois */
export async function matchTracks(sourceId: string, list: Wanted[], onStep: (done: number) => void, stopped: () => boolean): Promise<(MediaItem | null)[]> {
  const p = await providerFor(sourceId);
  const out: (MediaItem | null)[] = list.map(() => null);
  let next = 0;
  let done = 0;
  let failed = 0;
  let err: unknown;
  const worker = async () => {
    while (next < list.length && !stopped()) {
      const i = next++;
      const w = list[i];
      const title = w.title.replace(/\s*[([].*$/, '').replace(/\s+-\s+.*$/, '').trim() || w.title;
      try {
        const hits = await p.search(title, 40);
        out[i] = hits.map((h) => [matchScore(w, h), h] as const).filter(([s]) => s > 0).sort((a, b) => b[0] - a[0])[0]?.[1] ?? null;
      } catch (e) {
        failed++;
        err = e;
      }
      onStep(++done);
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  // Serveur injoignable : le dire, au lieu de « rien trouvé »
  if (failed && failed === done) throw err;
  return out;
}

export async function createPlaylist(name: string, refs: string[]): Promise<string> {
  // Par paquets : une longue liste d'identifiants ferait une adresse trop longue pour le serveur
  let ref = await addToPlaylist(null, refs.slice(0, 40), name, 'audio');
  if (refs.length > 40 && ref.endsWith(':')) ref = (await editablePlaylists(refs[0].split(':')[0])).filter((p) => p.title === name).pop()?.id ?? ref;
  for (let i = 40; i < refs.length; i += 40) await addToPlaylist(ref, refs.slice(i, i + 40), name, 'audio');
  return ref;
}
