import type { Library, ListOpts, ListResult, MediaItem, StreamInfo } from '@umh/types';
import type { DirectSource } from '../vault';
import { catchupUrl, xtreamParts } from '../catchup';
import { fetchJson, fetchText } from '../http';
import { normalizeBaseUrl } from '../caps';
import { AUDIO_EXTS, extOf, hasExt, hashStr, isHlsUrl, knownHlsHost, mimeFor, pageLocal, parseLrc, parseM3u, parseRss, parseXmltv, type EpgProgram, type M3uEntry, type RssFeed } from '../util';
import type { DirectProvider, GuideProgram, HomeRow, LyricLine, PlaylistEntry, PlaylistRef } from '../types';
import { tr, locale } from '../../i18n';

/* ================================================================= IPTV ==== */

export interface EpgNowNext {
  now?: EpgProgram;
  next?: EpgProgram;
  all: EpgProgram[];
}

export class IptvDirect implements DirectProvider {
  private entries: M3uEntry[] | null = null;
  private loading: Promise<M3uEntry[]> | null = null;
  private epg: Map<string, EpgProgram[]> | null = null;
  private epgLoading: Promise<void> | null = null;
  private epgUrl?: string;

  constructor(public source: DirectSource) {}

  private isXtream(): boolean {
    return !!this.source.username && !/\.m3u8?(\?|$)/i.test(this.source.baseUrl ?? '');
  }

  private playlistUrl(): string {
    const base = normalizeBaseUrl(this.source.baseUrl);
    if (!base) throw new Error(tr("URL de la playlist M3U (ou du serveur Xtream) requise"));
    if (this.isXtream()) {
      const u = encodeURIComponent(this.source.username ?? '');
      const p = encodeURIComponent(this.source.password ?? '');
      return `${base}/get.php?username=${u}&password=${p}&type=m3u_plus&output=m3u8`;
    }
    return base;
  }

  private load(): Promise<M3uEntry[]> {
    if (this.entries) return Promise.resolve(this.entries);
    if (!this.loading) {
      this.loading = fetchText(this.playlistUrl(), { timeoutMs: 45000 })
        .then((txt) => {
          if (!/#EXTM3U|#EXTINF/i.test(txt.slice(0, 2000))) throw new Error(tr("Le fichier téléchargé n'est pas une playlist M3U"));
          const { entries, epgUrl } = parseM3u(txt);
          this.entries = entries;
          void this.loadArchive(entries);
          this.epgUrl = this.source.epgUrl || epgUrl || (this.isXtream() ? `${normalizeBaseUrl(this.source.baseUrl)}/xmltv.php?username=${encodeURIComponent(this.source.username ?? '')}&password=${encodeURIComponent(this.source.password ?? '')}` : undefined);
          return entries;
        })
        .catch((e) => {
          this.loading = null;
          throw e;
        });
    }
    return this.loading;
  }

  private archive: Promise<void> | null = null;
  /** Décalage horaire du serveur Xtream (les adresses de replay sont à son heure) */
  private serverOffset = 0;

  /** Abonnement Xtream : chaînes dont les programmes passés restent disponibles */
  private loadArchive(entries: M3uEntry[]): Promise<void> {
    if (this.archive) return this.archive;
    const x = entries.slice(0, 200).map((e) => (this.kindOf(e) === 'live' ? xtreamParts(e.url) : null)).find(Boolean);
    const known = this.isXtream() || /\/get\.php\?/i.test(this.source.baseUrl ?? '') || entries.some((e) => e.catchup?.type === 'xc');
    if (!x || !known) return (this.archive = Promise.resolve());
    const api = `${this.isXtream() ? normalizeBaseUrl(this.source.baseUrl) : x.base}/player_api.php?username=${x.user}&password=${x.pass}`;
    this.archive = (async () => {
      const [info, streams] = await Promise.all([
        fetchJson<{ server_info?: { time_now?: string; timestamp_now?: number } }>(api, { timeoutMs: 15000 }).catch(() => null),
        fetchJson<{ stream_id: number | string; tv_archive?: number | string; tv_archive_duration?: number | string }[]>(`${api}&action=get_live_streams`, { timeoutMs: 40000 }).catch(() => []),
      ]);
      const si = info?.server_info;
      if (si?.time_now && si.timestamp_now) this.serverOffset = Math.round((Date.parse(`${si.time_now.replace(' ', 'T')}Z`) / 1000 - Number(si.timestamp_now)) / 900) * 900 || 0;
      const days = new Map((Array.isArray(streams) ? streams : []).filter((s) => Number(s.tv_archive) > 0).map((s) => [String(s.stream_id), Number(s.tv_archive_duration) || 1]));
      for (const e of entries) {
        if (this.kindOf(e) !== 'live') continue;
        const d = days.get(xtreamParts(e.url)?.id ?? '');
        if (d) e.catchup = { type: 'xc', days: d };
      }
    })();
    return this.archive;
  }

  /** Charge le guide des programmes (XMLTV), une fois par session. */
  loadEpg(): Promise<void> {
    if (this.epg) return Promise.resolve();
    if (!this.epgLoading) {
      this.epgLoading = (async () => {
        await this.load();
        if (!this.epgUrl) {
          this.epg = new Map();
          return;
        }
        let xml: string;
        if (/\.gz(\?|$)/i.test(this.epgUrl) && 'DecompressionStream' in window) {
          const res = await fetch(this.epgUrl);
          const ds = new (window as unknown as { DecompressionStream: new (f: string) => TransformStream }).DecompressionStream('gzip');
          xml = await new Response(res.body!.pipeThrough(ds)).text();
        } else {
          xml = await fetchText(this.epgUrl, { timeoutMs: 60000 });
        }
        await this.archive;
        const list = this.entries ?? [];
        // Plusieurs jours en arrière seulement si une chaîne propose le replay
        const past = Math.min(7, Math.max(0, ...list.slice(0, 5000).map((e) => e.catchup?.days ?? 0)));
        const wanted = new Set(list.flatMap((e) => [e.tvgId, e.tvgName, e.name]).filter((x): x is string => !!x));
        this.epg = parseXmltv(xml, Date.now() - Math.max(3 * 3600_000, past * 86400_000), Date.now() + 3 * 86400_000, wanted);
      })().catch(() => {
        this.epg = new Map();
      });
    }
    return this.epgLoading;
  }

  nowNext(e: M3uEntry): EpgNowNext {
    const progs = (this.epg && (this.epg.get(e.tvgId ?? '') ?? this.epg.get(e.tvgName ?? '') ?? this.epg.get(e.name))) || [];
    const now = Date.now();
    const i = progs.findIndex((p) => p.start <= now && p.stop > now);
    return { now: i >= 0 ? progs[i] : undefined, next: i >= 0 ? progs[i + 1] : progs.find((p) => p.start > now), all: progs };
  }

  async guide(channels: string[], from: number, to: number): Promise<Record<string, GuideProgram[]>> {
    await this.loadEpg();
    const all = await this.load();
    await this.archive;
    const now = Date.now();
    const out: Record<string, GuideProgram[]> = {};
    for (const id of channels) {
      const idx = parseInt(id, 10);
      const e = all[idx];
      if (!e) continue;
      out[id] = this.nowNext(e)
        .all.filter((p) => p.stop > from && p.start < to)
        .map((p) => ({ id: `${id}@${p.start}`, channel: id, title: p.title, start: p.start, stop: p.stop, desc: p.desc, category: p.category, replay: e.catchup && p.start < now && p.start > now - e.catchup.days * 86400_000 ? `${this.source.id}:${idx}-${hashStr(e.url)}~${Math.round(p.start / 1000)}~${Math.round(p.stop / 1000)}` : undefined }));
    }
    return out;
  }

  async guideFile(channel: string): Promise<{ url: string; ids: string[] } | null> {
    const e = (await this.load())[parseInt(channel, 10)];
    const ids = [e?.tvgId, e?.tvgName, e?.name].filter((x): x is string => !!x);
    return this.epgUrl && /^https?:/i.test(this.epgUrl) && ids.length ? { url: this.epgUrl, ids } : null;
  }

  private kindOf(e: M3uEntry): 'live' | 'movie' | 'series' {
    if (/\/movie\//.test(e.url)) return 'movie';
    if (/\/series\//.test(e.url)) return 'series';
    return 'live';
  }

  private toItem(e: M3uEntry, idx: number): MediaItem {
    const kind = this.kindOf(e);
    const nn = this.epg ? this.nowNext(e) : undefined;
    const fmt = (t: number) => new Date(t).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
    return {
      id: `${this.source.id}:${idx}-${hashStr(e.url)}`,
      provider: this.source.id,
      type: kind === 'live' ? 'channel' : kind === 'movie' ? 'movie' : 'episode',
      title: e.name,
      poster: e.logo,
      genres: e.group ? [e.group] : undefined,
      channelNumber: e.chno,
      overview: nn?.now ? `${fmt(nn.now.start)} – ${fmt(nn.now.stop)} · ${nn.now.title}${nn.now.desc ? `\n${nn.now.desc}` : ''}${nn.next ? tr("\n\nEnsuite ({0}) : {1}", [fmt(nn.next.start), nn.next.title]) : ''}` : undefined,
      progress: nn?.now ? (Date.now() - nn.now.start) / (nn.now.stop - nn.now.start) : undefined,
      extra: { url: e.url, group: e.group, tvgId: e.tvgId, catchup: e.catchup?.days, nowTitle: nn?.now?.title, nextTitle: nn?.next?.title, live: kind === 'live', userAgent: e.userAgent },
    };
  }

  async health() {
    try {
      this.entries = null;
      this.loading = null;
      this.archive = null;
      const all = await this.load();
      const groups = new Set(all.map((e) => e.group).filter(Boolean));
      return { ok: true, detail: tr("{0} chaînes · {1} groupes{2}", [all.length, groups.size, this.epgUrl ? ' · guide TV' : '']) };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }

  async listLibraries(): Promise<Library[]> {
    const all = await this.load();
    const kinds = new Set(all.map((e) => this.kindOf(e)));
    const libs: Library[] = [{ id: 'live', provider: this.source.id, name: this.source.name || tr("TV en direct"), type: 'channel', itemCount: all.filter((e) => this.kindOf(e) === 'live').length }];
    if (kinds.has('movie')) libs.push({ id: 'movie', provider: this.source.id, name: tr("{0} · Films", [this.source.name]), type: 'movie' });
    if (kinds.has('series')) libs.push({ id: 'series', provider: this.source.id, name: tr("{0} · Séries", [this.source.name]), type: 'video' });
    return libs;
  }

  async listItems(libraryId: string, opts: ListOpts = {}): Promise<ListResult> {
    const all = await this.load();
    if (libraryId === 'live') await Promise.race([this.loadEpg(), new Promise((r) => setTimeout(r, 6000))]);
    const items = all.map((e, i) => ({ e, i })).filter(({ e }) => this.kindOf(e) === libraryId).map(({ e, i }) => this.toItem(e, i));
    if (!opts.sort || opts.sort === 'title') {
      // Ordre de la playlist (souvent l'ordre des numéros de chaîne) par défaut
      const filtered = opts.genre ? items.filter((i) => i.genres?.includes(opts.genre!)) : items;
      const offset = opts.offset ?? 0;
      const limit = opts.limit ?? 200;
      if (opts.sort === 'title') return pageLocal(filtered, { ...opts, genre: undefined });
      return { items: filtered.slice(offset, offset + limit), total: filtered.length };
    }
    return pageLocal(items, opts);
  }

  async genres(libraryId: string): Promise<string[]> {
    const all = await this.load();
    const out: string[] = [];
    for (const e of all) if (this.kindOf(e) === libraryId && e.group && !out.includes(e.group)) out.push(e.group);
    return out;
  }

  /** Programme en différé : « chaîne~début~fin » */
  private replayOf(localId: string): { ch: string; start: number; stop: number } | null {
    const [ch, a, b] = localId.split('~');
    return a && b ? { ch, start: parseInt(a, 10), stop: parseInt(b, 10) } : null;
  }

  private find(localId: string): { e: M3uEntry; i: number } | null {
    const idx = parseInt(localId.split('-')[0], 10);
    const e = this.entries?.[idx];
    if (e && `${idx}-${hashStr(e.url)}` === localId) return { e, i: idx };
    const h = localId.split('-')[1];
    const j = this.entries?.findIndex((x) => hashStr(x.url) === h) ?? -1;
    return j >= 0 ? { e: this.entries![j], i: j } : null;
  }

  async getItem(localId: string): Promise<MediaItem | null> {
    await this.load();
    const rp = this.replayOf(localId);
    const f = this.find(rp?.ch ?? localId);
    if (f && rp) {
      await Promise.race([this.loadEpg(), new Promise((r) => setTimeout(r, 4000))]);
      const p = this.nowNext(f.e).all.find((x) => Math.round(x.start / 1000) === rp.start);
      return { ...this.toItem(f.e, f.i), id: `${this.source.id}:${localId}`, type: 'video', title: p?.title ?? f.e.name, overview: p?.desc, duration: rp.stop - rp.start, progress: undefined, channelNumber: undefined, dateAdded: new Date(rp.start * 1000).toISOString(), extra: { replay: f.e.name } };
    }
    return f ? this.toItem(f.e, f.i) : null;
  }

  async getChildren(): Promise<MediaItem[]> {
    return [];
  }

  async search(q: string, limit = 40): Promise<MediaItem[]> {
    const all = await this.load();
    const ql = q.toLowerCase();
    const out: MediaItem[] = [];
    all.forEach((e, i) => {
      if (out.length < limit && (e.name.toLowerCase().includes(ql) || this.nowNext(e).now?.title.toLowerCase().includes(ql))) out.push(this.toItem(e, i));
    });
    return out;
  }

  async homeRows(): Promise<HomeRow[]> {
    const all = await this.load().catch(() => []);
    if (!all.length) return [];
    await Promise.race([this.loadEpg(), new Promise((r) => setTimeout(r, 2500))]);
    const live = all.map((e, i) => ({ e, i })).filter(({ e }) => this.kindOf(e) === 'live').slice(0, 30);
    return [{ id: `${this.source.id}:live`, title: tr("En direct · {0}", [this.source.name]), items: live.map(({ e, i }) => this.toItem(e, i)), shape: 'square', priority: 3 }];
  }

  /** Liste ordonnée des chaînes en direct (zapping précédent/suivant). */
  async channelList(): Promise<MediaItem[]> {
    const all = await this.load();
    return all.map((e, i) => ({ e, i })).filter(({ e }) => this.kindOf(e) === 'live').map(({ e, i }) => this.toItem(e, i));
  }

  async getStreamInfo(localId: string): Promise<StreamInfo> {
    await this.load();
    const rp = this.replayOf(localId);
    const f = this.find(rp?.ch ?? localId);
    if (!f) throw new Error(tr("Chaîne introuvable (playlist modifiée ?)"));
    let url = f.e.url;
    if (rp) {
      await this.archive;
      const now = Math.floor(Date.now() / 1000);
      // Une marge à la fin : les programmes débordent souvent de leur horaire
      const past = f.e.catchup && catchupUrl(url, f.e.catchup, rp.start, Math.min(now, rp.stop + 300), now, this.serverOffset);
      if (!past) throw new Error(tr("Ce programme n'est plus disponible"));
      url = past;
    }
    // Adresse sans extension : flux brut ou liste HLS, on ne le sait qu'en l'ouvrant (retenu ensuite par serveur)
    const bare = this.kindOf(f.e) === 'live' && !/\.ts(\?|$)/i.test(url) && !isHlsUrl(url) && !hasExt(url);
    const isHls = isHlsUrl(url) || (bare && knownHlsHost(url));
    const isTs = /\.ts(\?|$)/i.test(url) || (bare && !isHls);
    return {
      kind: isHls ? 'hls' : 'direct',
      url,
      mimeType: isHls ? 'application/vnd.apple.mpegurl' : isTs ? 'video/mp2t' : mimeFor(url),
      subtitles: [],
      audioTracks: [],
      qualities: [],
      isLive: !rp && this.kindOf(f.e) === 'live',
      duration: rp ? rp.stop - rp.start : undefined,
      fallback: isTs ? { url: url.replace(/\.ts(\?|$)/i, '.m3u8$1'), kind: 'hls', label: tr("Variante HLS") } : bare ? { url, kind: 'direct', label: tr("Flux direct") } : undefined,
      extra: { mpegts: isTs, headers: f.e.userAgent || f.e.referrer ? { ...(f.e.userAgent ? { 'User-Agent': f.e.userAgent } : {}), ...(f.e.referrer ? { Referer: f.e.referrer } : {}) } : undefined },
    };
  }
}

/* ======================================================= Subsonic / Navidrome */

interface SsAlbum {
  id: string;
  name?: string;
  title?: string;
  artist?: string;
  artistId?: string;
  year?: number;
  genre?: string;
  coverArt?: string;
  songCount?: number;
  duration?: number;
  created?: string;
  starred?: string;
}

interface SsSong {
  id: string;
  title: string;
  album?: string;
  albumId?: string;
  artist?: string;
  track?: number;
  discNumber?: number;
  year?: number;
  genre?: string;
  coverArt?: string;
  duration?: number;
  suffix?: string;
  contentType?: string;
  starred?: string;
  bitRate?: number;
}

export class SubsonicDirect implements DirectProvider {
  constructor(public source: DirectSource) {}

  private get base(): string {
    return normalizeBaseUrl(this.source.baseUrl);
  }

  private auth(): string {
    const hex = Array.from(new TextEncoder().encode(this.source.password ?? ''))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    return `u=${encodeURIComponent(this.source.username ?? '')}&p=enc:${hex}&v=1.16.1&c=MediaHub&f=json`;
  }

  private url(method: string, params = ''): string {
    return `${this.base}/rest/${method}?${this.auth()}${params ? `&${params}` : ''}`;
  }

  private async call<T>(method: string, params = ''): Promise<T> {
    const r = await fetchJson<{ 'subsonic-response': T & { status: string; error?: { message: string; code: number } } }>(this.url(method, params));
    const sr = r['subsonic-response'];
    if (!sr) throw new Error(tr("Réponse Subsonic invalide"));
    if (sr.status !== 'ok') throw new Error(tr("Subsonic : {0}", [sr.error?.message ?? 'erreur']));
    return sr;
  }

  private cover(id?: string, size = 400): string | undefined {
    return id ? this.url('getCoverArt', `id=${encodeURIComponent(id)}&size=${size}`) : undefined;
  }

  async health() {
    try {
      if (!this.source.username) throw new Error(tr("Utilisateur requis"));
      const r = await this.call<{ type?: string; serverVersion?: string; version: string }>('ping');
      return { ok: true, detail: `${r.type ?? 'Subsonic'} ${r.serverVersion ?? r.version}` };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }

  private albumItem(a: SsAlbum): MediaItem {
    return {
      id: `${this.source.id}:al-${a.id}`,
      provider: this.source.id,
      type: 'album',
      title: a.name ?? a.title ?? tr("Album"),
      artist: a.artist,
      year: a.year,
      genres: a.genre ? [a.genre] : undefined,
      poster: this.cover(a.coverArt),
      childCount: a.songCount,
      duration: a.duration,
      favorite: !!a.starred,
      dateAdded: a.created,
      extra: { artistId: a.artistId },
    };
  }

  private songItem(s: SsSong): MediaItem {
    return {
      id: `${this.source.id}:so-${s.id}`,
      provider: this.source.id,
      type: 'track',
      title: s.title,
      album: s.album,
      albumId: s.albumId ? `${this.source.id}:al-${s.albumId}` : undefined,
      artist: s.artist,
      year: s.year,
      episodeNumber: s.track,
      seasonNumber: s.discNumber,
      genres: s.genre ? [s.genre] : undefined,
      poster: this.cover(s.coverArt),
      duration: s.duration,
      favorite: !!s.starred,
      mediaInfo: { audioCodec: s.suffix?.toUpperCase() },
    };
  }

  async listLibraries(): Promise<Library[]> {
    return [
      { id: 'albums', provider: this.source.id, name: tr("{0} · Albums", [this.source.name]), type: 'album' },
      { id: 'artists', provider: this.source.id, name: tr("{0} · Artistes", [this.source.name]), type: 'artist' },
      { id: 'playlists', provider: this.source.id, name: tr("{0} · Playlists", [this.source.name]), type: 'playlist' },
    ];
  }

  async listItems(libraryId: string, opts: ListOpts = {}): Promise<ListResult> {
    const offset = opts.offset ?? 0;
    const limit = Math.min(opts.limit ?? 100, 500);
    if (libraryId === 'albums') {
      const type = opts.genre ? 'byGenre' : opts.filter === 'favorites' ? 'starred' : opts.sort === 'dateAdded' ? 'newest' : opts.sort === 'random' ? 'random' : opts.sort === 'year' ? 'byYear' : 'alphabeticalByName';
      const extra = type === 'byYear' ? (opts.order === 'desc' ? '&fromYear=3000&toYear=0' : '&fromYear=0&toYear=3000') : type === 'byGenre' ? `&genre=${encodeURIComponent(opts.genre!)}` : '';
      const r = await this.call<{ albumList2?: { album?: SsAlbum[] } }>('getAlbumList2', `type=${type}&size=${limit}&offset=${offset}${extra}`);
      const items = (r.albumList2?.album ?? []).map((a) => this.albumItem(a));
      return { items, total: items.length < limit ? offset + items.length : offset + items.length + limit };
    }
    if (libraryId === 'artists') {
      const r = await this.call<{ artists?: { index?: { artist?: { id: string; name: string; albumCount?: number; coverArt?: string; artistImageUrl?: string }[] }[] } }>('getArtists');
      const all = (r.artists?.index ?? []).flatMap((i) => i.artist ?? []).map(
        (a): MediaItem => ({ id: `${this.source.id}:ar-${a.id}`, provider: this.source.id, type: 'artist', title: a.name, poster: a.artistImageUrl || this.cover(a.coverArt), childCount: a.albumCount, isFolder: true }),
      );
      return pageLocal(all, opts);
    }
    if (libraryId === 'playlists') {
      const r = await this.call<{ playlists?: { playlist?: { id: string; name: string; songCount?: number; coverArt?: string; duration?: number }[] } }>('getPlaylists');
      const all = (r.playlists?.playlist ?? []).map(
        (p): MediaItem => ({ id: `${this.source.id}:pl-${p.id}`, provider: this.source.id, type: 'playlist', title: p.name, poster: this.cover(p.coverArt), childCount: p.songCount, duration: p.duration, isFolder: true }),
      );
      return pageLocal(all, opts);
    }
    return { items: [], total: 0 };
  }

  async genres(): Promise<string[]> {
    const r = await this.call<{ genres?: { genre?: { value: string }[] } }>('getGenres');
    return (r.genres?.genre ?? []).map((g) => g.value).sort((a, b) => a.localeCompare(b, 'fr'));
  }

  /** Paroles : OpenSubsonic (synchronisées si possible), sinon getLyrics (texte simple) */
  async lyrics(localId: string): Promise<LyricLine[]> {
    if (!localId.startsWith('so-')) return [];
    const id = localId.slice(3);
    try {
      const r = await this.call<{ lyricsList?: { structuredLyrics?: { synced?: boolean; line?: { start?: number; value: string }[] }[] } }>('getLyricsBySongId', `id=${encodeURIComponent(id)}`);
      const list = r.lyricsList?.structuredLyrics ?? [];
      const best = list.find((l) => l.synced && l.line?.length) ?? list.find((l) => l.line?.length);
      if (best?.line) return best.line.map((l) => ({ text: l.value, start: best.synced && typeof l.start === 'number' ? l.start / 1000 : undefined }));
    } catch {
      /* serveur sans OpenSubsonic */
    }
    try {
      const song = (await this.call<{ song: SsSong }>('getSong', `id=${encodeURIComponent(id)}`)).song;
      const r = await this.call<{ lyrics?: { value?: string } }>('getLyrics', `artist=${encodeURIComponent(song.artist ?? '')}&title=${encodeURIComponent(song.title ?? '')}`);
      return r.lyrics?.value ? parseLrc(r.lyrics.value) : [];
    } catch {
      return [];
    }
  }

  async instantMix(localId: string): Promise<MediaItem[]> {
    const id = localId.slice(3);
    const r = await this.call<{ similarSongs?: { song?: SsSong[] } }>('getSimilarSongs', `id=${encodeURIComponent(id)}&count=60`);
    const songs = (r.similarSongs?.song ?? []).map((s) => this.songItem(s));
    // Le titre de départ en premier quand c'est un titre
    if (localId.startsWith('so-')) {
      try {
        const first = this.songItem((await this.call<{ song: SsSong }>('getSong', `id=${encodeURIComponent(id)}`)).song);
        return [first, ...songs.filter((x) => x.id !== first.id)];
      } catch {
        /* sans le titre de départ */
      }
    }
    return songs;
  }

  async getItem(localId: string): Promise<MediaItem | null> {
    const [kind, id] = [localId.slice(0, 2), localId.slice(3)];
    try {
      if (kind === 'al') return this.albumItem((await this.call<{ album: SsAlbum }>('getAlbum', `id=${id}`)).album);
      if (kind === 'so') return this.songItem((await this.call<{ song: SsSong }>('getSong', `id=${id}`)).song);
      if (kind === 'ar') {
        const r = await this.call<{ artist: { id: string; name: string; coverArt?: string; artistImageUrl?: string; albumCount?: number } }>('getArtist', `id=${id}`);
        return { id: `${this.source.id}:${localId}`, provider: this.source.id, type: 'artist', title: r.artist.name, poster: r.artist.artistImageUrl || this.cover(r.artist.coverArt), childCount: r.artist.albumCount, isFolder: true };
      }
      if (kind === 'pl') {
        const r = await this.call<{ playlist: { id: string; name: string; coverArt?: string; songCount?: number } }>('getPlaylist', `id=${id}`);
        return { id: `${this.source.id}:${localId}`, provider: this.source.id, type: 'playlist', title: r.playlist.name, poster: this.cover(r.playlist.coverArt), childCount: r.playlist.songCount, isFolder: true };
      }
    } catch {
      return null;
    }
    return null;
  }

  async playlists(): Promise<PlaylistRef[]> {
    const r = await this.call<{ playlists?: { playlist?: { id: string; name: string; songCount?: number }[] } }>('getPlaylists');
    return (r.playlists?.playlist ?? []).map((p) => ({ id: `pl-${p.id}`, title: p.name, count: p.songCount, kind: 'audio' }));
  }

  async addToPlaylist(playlistId: string | null, itemIds: string[], name?: string): Promise<string> {
    const songs = itemIds.filter((i) => i.startsWith('so-')).map((i) => `songId=${encodeURIComponent(i.slice(3))}`);
    if (!playlistId) {
      const title = name || tr("Nouvelle playlist");
      const r = await this.call<{ playlist?: { id: string } }>('createPlaylist', [`name=${encodeURIComponent(title)}`, ...songs].join('&'));
      if (r.playlist?.id) return `pl-${r.playlist.id}`;
      // Anciens serveurs Subsonic : la réponse ne contient pas la playlist créée
      const found = (await this.playlists()).filter((p) => p.title === title).pop();
      return found?.id ?? '';
    }
    await this.call('updatePlaylist', [`playlistId=${encodeURIComponent(playlistId.slice(3))}`, ...songs.map((s) => s.replace('songId=', 'songIdToAdd='))].join('&'));
    return playlistId;
  }

  async removeFromPlaylist(playlistId: string, entries: PlaylistEntry[]): Promise<void> {
    await this.call('updatePlaylist', [`playlistId=${encodeURIComponent(playlistId.slice(3))}`, ...entries.map((e) => `songIndexToRemove=${e.index}`)].join('&'));
  }

  /** Subsonic n'a pas de déplacement : la liste complète est réécrite dans le nouvel ordre */
  async movePlaylistItem(playlistId: string, entries: PlaylistEntry[], from: number, to: number): Promise<void> {
    const order = [...entries];
    const [moved] = order.splice(from, 1);
    order.splice(to, 0, moved);
    const songs = order.filter((e) => e.localId.startsWith('so-')).map((e) => `songId=${encodeURIComponent(e.localId.slice(3))}`);
    await this.call('createPlaylist', [`playlistId=${encodeURIComponent(playlistId.slice(3))}`, ...songs].join('&'));
  }

  async deletePlaylist(playlistId: string): Promise<void> {
    await this.call('deletePlaylist', `id=${encodeURIComponent(playlistId.slice(3))}`);
  }

  async getChildren(localId: string): Promise<MediaItem[]> {
    const [kind, id] = [localId.slice(0, 2), localId.slice(3)];
    if (kind === 'al') return ((await this.call<{ album: { song?: SsSong[] } }>('getAlbum', `id=${id}`)).album.song ?? []).map((s) => this.songItem(s));
    if (kind === 'ar') return ((await this.call<{ artist: { album?: SsAlbum[] } }>('getArtist', `id=${id}`)).artist.album ?? []).map((a) => this.albumItem(a)).sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
    if (kind === 'pl') return ((await this.call<{ playlist: { entry?: SsSong[] } }>('getPlaylist', `id=${id}`)).playlist.entry ?? []).map((s) => this.songItem(s));
    return [];
  }

  async search(q: string, limit = 40): Promise<MediaItem[]> {
    const r = await this.call<{ searchResult3?: { album?: SsAlbum[]; song?: SsSong[]; artist?: { id: string; name: string; coverArt?: string }[] } }>(
      'search3',
      `query=${encodeURIComponent(q)}&albumCount=${Math.round(limit / 2)}&songCount=${limit}&artistCount=10`,
    );
    const sr = r.searchResult3 ?? {};
    return [
      ...(sr.artist ?? []).map((a): MediaItem => ({ id: `${this.source.id}:ar-${a.id}`, provider: this.source.id, type: 'artist', title: a.name, poster: this.cover(a.coverArt), isFolder: true })),
      ...(sr.album ?? []).map((a) => this.albumItem(a)),
      ...(sr.song ?? []).map((s) => this.songItem(s)),
    ];
  }

  async homeRows(): Promise<HomeRow[]> {
    const [recent, frequent] = await Promise.all([
      this.call<{ albumList2?: { album?: SsAlbum[] } }>('getAlbumList2', 'type=newest&size=20').catch(() => null),
      this.call<{ albumList2?: { album?: SsAlbum[] } }>('getAlbumList2', 'type=frequent&size=20').catch(() => null),
    ]);
    const rows: HomeRow[] = [];
    if (recent?.albumList2?.album?.length) rows.push({ id: `${this.source.id}:recent`, title: tr("Nouveaux albums · {0}", [this.source.name]), items: recent.albumList2.album.map((a) => this.albumItem(a)), shape: 'square', priority: 6 });
    if (frequent?.albumList2?.album?.length) rows.push({ id: `${this.source.id}:frequent`, title: tr("Albums les plus écoutés"), items: frequent.albumList2.album.map((a) => this.albumItem(a)), shape: 'square', priority: 7 });
    return rows;
  }

  async setFavorite(localId: string, favorite: boolean): Promise<void> {
    const [kind, id] = [localId.slice(0, 2), localId.slice(3)];
    const param = kind === 'al' ? `albumId=${id}` : kind === 'ar' ? `artistId=${id}` : `id=${id}`;
    await this.call(favorite ? 'star' : 'unstar', param);
  }

  async reportPlayback(localId: string, state: string): Promise<void> {
    if (state !== 'start' && state !== 'stop') return;
    const id = localId.slice(3);
    await this.call('scrobble', `id=${id}&submission=${state === 'stop'}`);
  }

  async getStreamInfo(localId: string): Promise<StreamInfo> {
    const id = localId.slice(3);
    return { kind: 'direct', url: this.url('stream', `id=${id}`), subtitles: [], audioTracks: [], qualities: [], extra: { isAudio: true } };
  }
}

/* ============================================================== Podcasts ==== */

export interface PodcastSearchResult {
  title: string;
  author: string;
  feedUrl: string;
  artwork?: string;
  genre?: string;
}

/** Pays des annuaires de podcasts : celui de l'appareil, sinon celui de la langue */
export function podcastCountry(): string {
  const tag = (typeof navigator !== 'undefined' && (navigator.languages?.[0] ?? navigator.language)) || '';
  const region = /-([A-Za-z]{2})\b/.exec(tag)?.[1];
  if (region) return region.toUpperCase();
  return ({ fr: 'FR', en: 'US', es: 'ES', pt: 'BR', de: 'DE', it: 'IT', zh: 'TW' } as Record<string, string>)[locale.slice(0, 2)] ?? 'US';
}

type ItunesPodcast = { collectionId?: number; collectionName: string; artistName: string; feedUrl?: string; artworkUrl600?: string; artworkUrl100?: string; primaryGenreName?: string };
const toResult = (x: ItunesPodcast): PodcastSearchResult => ({ title: x.collectionName, author: x.artistName, feedUrl: x.feedUrl!, artwork: x.artworkUrl600 ?? x.artworkUrl100, genre: x.primaryGenreName });

export async function searchPodcasts(term: string): Promise<PodcastSearchResult[]> {
  const r = await fetchJson<{ results?: ItunesPodcast[] }>(`https://itunes.apple.com/search?media=podcast&limit=30&country=${podcastCountry()}&term=${encodeURIComponent(term)}`);
  return (r.results ?? []).filter((x) => x.feedUrl).map(toResult);
}

const topCache = new Map<string, PodcastSearchResult[]>();

/** Classement des podcasts les plus écoutés (Apple Podcasts), par catégorie */
export async function topPodcasts(genre?: number): Promise<PodcastSearchResult[]> {
  const cc = podcastCountry();
  const key = `${cc}-${genre ?? 0}`;
  const cached = topCache.get(key);
  if (cached) return cached;
  let ids: string[] = [];
  try {
    const r = await fetchJson<{ feed?: { entry?: { id?: { attributes?: { 'im:id'?: string } } }[] } }>(`https://itunes.apple.com/${cc.toLowerCase()}/rss/toppodcasts/limit=40${genre ? `/genre=${genre}` : ''}/json`);
    ids = (r.feed?.entry ?? []).map((e) => e.id?.attributes?.['im:id'] ?? '').filter(Boolean);
  } catch {
    /* ancien flux indisponible : nouveau flux, sans catégories */
  }
  if (!ids.length && !genre) {
    const r = await fetchJson<{ feed?: { results?: { id: string }[] } }>(`https://rss.marketingtools.apple.com/api/v2/${cc.toLowerCase()}/podcasts/top/40/podcasts.json`);
    ids = (r.feed?.results ?? []).map((x) => x.id);
  }
  if (!ids.length) return [];
  const l = await fetchJson<{ results?: ItunesPodcast[] }>(`https://itunes.apple.com/lookup?entity=podcast&country=${cc}&id=${ids.join(',')}`);
  const byId = new Map((l.results ?? []).filter((x) => x.feedUrl).map((x) => [String(x.collectionId), toResult(x)]));
  const out = ids.map((id) => byId.get(id)).filter((x): x is PodcastSearchResult => !!x);
  topCache.set(key, out);
  return out;
}

/** Vérifie un flux RSS collé par l'utilisateur et renvoie son titre */
export async function probePodcastFeed(url: string): Promise<PodcastSearchResult> {
  const f = parseRss(await fetchText(url, { timeoutMs: 30000 }));
  if (!f.title && !f.episodes.length) throw new Error(tr("Ce lien n'est pas un flux de podcast"));
  return { title: f.title || url, author: f.author ?? '', feedUrl: url, artwork: f.image };
}

export class PodcastDirect implements DirectProvider {
  private feeds = new Map<string, { at: number; feed: RssFeed }>();

  constructor(public source: DirectSource) {}

  private urls(): string[] {
    return (this.source.urls ?? []).map((u) => u.trim()).filter(Boolean);
  }

  private async feed(url: string): Promise<RssFeed> {
    const c = this.feeds.get(url);
    if (c && Date.now() - c.at < 15 * 60_000) return c.feed;
    const feed = parseRss(await fetchText(url, { timeoutMs: 30000 }));
    this.feeds.set(url, { at: Date.now(), feed });
    return feed;
  }

  async health() {
    const urls = this.urls();
    if (!urls.length) return { ok: true, detail: tr("Aucun abonnement (cherche des podcasts dans la page de la source)") };
    const res = await Promise.allSettled(urls.map((u) => this.feed(u)));
    const ok = res.filter((r) => r.status === 'fulfilled').length;
    return ok ? { ok: true, detail: `${ok}/${urls.length} podcast(s)` } : { ok: false, error: (res[0] as PromiseRejectedResult).reason?.message ?? tr("Flux illisibles") };
  }

  private showItem(url: string, f: RssFeed): MediaItem {
    return {
      id: `${this.source.id}:f-${encodeURIComponent(url)}`,
      provider: this.source.id,
      type: 'podcast',
      title: f.title,
      overview: f.description,
      poster: f.image,
      artist: f.author,
      childCount: f.episodes.length,
      dateAdded: f.episodes[0]?.pubDate ? new Date(f.episodes[0].pubDate).toISOString() : undefined,
      isFolder: true,
      extra: { feedUrl: url },
    };
  }

  private epItem(url: string, f: RssFeed, i: number): MediaItem {
    const e = f.episodes[i];
    const d = e.pubDate ? new Date(e.pubDate) : undefined;
    return {
      id: `${this.source.id}:e-${encodeURIComponent(url)}|${hashStr(e.guid)}`,
      provider: this.source.id,
      type: 'track',
      title: e.title,
      overview: e.description,
      poster: e.image ?? f.image,
      artist: f.title,
      album: f.title,
      duration: e.duration,
      dateAdded: d && !isNaN(+d) ? d.toISOString() : undefined,
      year: d && !isNaN(+d) ? d.getFullYear() : undefined,
      extra: { url: e.url, mime: e.mime, podcast: true, isVideo: e.mime?.startsWith('video'), transcript: e.transcript },
    };
  }

  async listLibraries(): Promise<Library[]> {
    return [{ id: 'podcasts', provider: this.source.id, name: this.source.name || tr("Podcasts"), type: 'podcast' }];
  }

  async listItems(_libraryId: string, opts: ListOpts = {}): Promise<ListResult> {
    const res = await Promise.allSettled(this.urls().map(async (u) => this.showItem(u, await this.feed(u))));
    const items = res.filter((r): r is PromiseFulfilledResult<MediaItem> => r.status === 'fulfilled').map((r) => r.value);
    return pageLocal(items, { ...opts, sort: opts.sort ?? 'dateAdded', order: opts.order ?? 'desc' });
  }

  async getItem(localId: string): Promise<MediaItem | null> {
    if (localId.startsWith('f-')) {
      const url = decodeURIComponent(localId.slice(2));
      return this.showItem(url, await this.feed(url));
    }
    const [u, h] = localId.slice(2).split('|');
    const url = decodeURIComponent(u);
    const f = await this.feed(url);
    const i = f.episodes.findIndex((e) => hashStr(e.guid) === h);
    return i >= 0 ? this.epItem(url, f, i) : null;
  }

  async getChildren(localId: string): Promise<MediaItem[]> {
    if (!localId.startsWith('f-')) return [];
    const url = decodeURIComponent(localId.slice(2));
    const f = await this.feed(url);
    return f.episodes.map((_, i) => this.epItem(url, f, i));
  }

  async search(q: string, limit = 40): Promise<MediaItem[]> {
    const ql = q.toLowerCase();
    const out: MediaItem[] = [];
    for (const u of this.urls()) {
      const f = this.feeds.get(u)?.feed;
      if (!f) continue;
      if (f.title.toLowerCase().includes(ql)) out.push(this.showItem(u, f));
      f.episodes.forEach((e, i) => {
        if (out.length < limit && e.title.toLowerCase().includes(ql)) out.push(this.epItem(u, f, i));
      });
    }
    return out.slice(0, limit);
  }

  async homeRows(): Promise<HomeRow[]> {
    const urls = this.urls();
    if (!urls.length) return [];
    const res = await Promise.allSettled(urls.map(async (u) => ({ u, f: await this.feed(u) })));
    const eps: MediaItem[] = [];
    for (const r of res) if (r.status === 'fulfilled') r.value.f.episodes.slice(0, 5).forEach((_, i) => eps.push(this.epItem(r.value.u, r.value.f, i)));
    eps.sort((a, b) => (b.dateAdded ?? '').localeCompare(a.dateAdded ?? ''));
    return eps.length ? [{ id: `${this.source.id}:latest`, title: tr("Nouveaux épisodes de podcasts"), items: eps.slice(0, 20), shape: 'square', priority: 7 }] : [];
  }

  async getStreamInfo(localId: string): Promise<StreamInfo> {
    const it = await this.getItem(localId);
    const url = it?.extra?.url as string | undefined;
    if (!url) throw new Error(tr("Épisode introuvable"));
    const isVideo = !!it?.extra?.isVideo;
    return { kind: 'direct', url, mimeType: it?.extra?.mime as string | undefined, subtitles: [], audioTracks: [], qualities: [], extra: { isAudio: !isVideo } };
  }
}

/* ====================================================== Addons Stremio ==== */

interface AddonManifest {
  id: string;
  name: string;
  version?: string;
  logo?: string;
  catalogs?: { id: string; name: string; type: string; extra?: { name: string; isRequired?: boolean }[] }[];
  resources?: (string | { name: string })[];
  types?: string[];
}

interface AddonMeta {
  id: string;
  type: string;
  name: string;
  poster?: string;
  background?: string;
  logo?: string;
  description?: string;
  releaseInfo?: string;
  year?: string | number;
  imdbRating?: string;
  genres?: string[];
  genre?: string[];
  runtime?: string;
  cast?: string[];
  director?: string[];
  videos?: { id: string; title?: string; name?: string; season?: number; episode?: number; released?: string; thumbnail?: string; overview?: string; description?: string }[];
}

interface AddonStream {
  name?: string;
  title?: string;
  description?: string;
  url?: string;
  ytId?: string;
  infoHash?: string;
  subtitles?: { url: string; lang: string; id?: string }[];
  behaviorHints?: { notWebReady?: boolean; proxyHeaders?: { request?: Record<string, string> } };
}

export class StremioDirect implements DirectProvider {
  private addons: { url: string; manifest: AddonManifest }[] | null = null;
  private loading: Promise<{ url: string; manifest: AddonManifest }[]> | null = null;

  constructor(public source: DirectSource) {}

  private load() {
    if (this.addons) return Promise.resolve(this.addons);
    if (!this.loading) {
      this.loading = (async () => {
        const urls = (this.source.urls ?? []).map((u) => u.trim().replace(/^stremio:\/\//, 'https://')).filter(Boolean);
        if (!urls.length) throw new Error(tr("Ajoute au moins une URL de manifest.json d'addon"));
        const res = await Promise.allSettled(
          urls.map(async (u) => {
            const manifest = await fetchJson<AddonManifest>(u.endsWith('manifest.json') ? u : `${u.replace(/\/$/, '')}/manifest.json`);
            if (!manifest?.id) throw new Error(tr("Manifest invalide : {0}", [u]));
            return { url: u.replace(/\/manifest\.json$/, '').replace(/\/$/, ''), manifest };
          }),
        );
        const ok = res.filter((r): r is PromiseFulfilledResult<{ url: string; manifest: AddonManifest }> => r.status === 'fulfilled').map((r) => r.value);
        if (!ok.length) throw new Error((res[0] as PromiseRejectedResult).reason?.message ?? tr("Addons injoignables"));
        this.addons = ok;
        return ok;
      })().catch((e) => {
        this.loading = null;
        throw e;
      });
    }
    return this.loading;
  }

  private has(m: AddonManifest, r: string): boolean {
    return (m.resources ?? []).some((x) => (typeof x === 'string' ? x : x.name) === r);
  }

  async health() {
    try {
      this.addons = null;
      this.loading = null;
      const a = await this.load();
      return { ok: true, detail: a.map((x) => x.manifest.name).join(', ') };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }

  async listLibraries(): Promise<Library[]> {
    const addons = await this.load();
    const libs: Library[] = [];
    addons.forEach((a, idx) => {
      for (const c of a.manifest.catalogs ?? []) {
        if (c.extra?.some((e) => e.isRequired)) continue;
        libs.push({ id: `${idx}|${c.type}|${c.id}`, provider: this.source.id, name: `${c.name} · ${a.manifest.name}`, type: c.type === 'series' ? 'show' : c.type === 'movie' ? 'movie' : c.type === 'tv' ? 'channel' : 'video' });
      }
    });
    return libs;
  }

  private metaItem(addonIdx: number, m: AddonMeta): MediaItem {
    const year = typeof m.year === 'number' ? m.year : parseInt(String(m.year ?? m.releaseInfo ?? ''), 10);
    return {
      id: `${this.source.id}:${addonIdx}|${m.type}|${m.id}`,
      provider: this.source.id,
      type: m.type === 'series' ? 'show' : m.type === 'movie' ? 'movie' : m.type === 'tv' ? 'channel' : 'video',
      title: m.name,
      overview: m.description,
      poster: m.poster,
      backdrop: m.background,
      logo: m.logo,
      year: isNaN(year) ? undefined : year,
      rating: m.imdbRating ? parseFloat(m.imdbRating) : undefined,
      genres: m.genres ?? m.genre,
      people: [...(m.director ?? []).map((n) => ({ name: n, role: tr("Réalisation") })), ...(m.cast ?? []).map((n) => ({ name: n }))],
      extra: { contentType: m.type, contentId: m.id },
    };
  }

  async listItems(libraryId: string, opts: ListOpts = {}): Promise<ListResult> {
    const addons = await this.load();
    const [idx, type, catId] = libraryId.split('|');
    const a = addons[parseInt(idx, 10)];
    if (!a) throw new Error(tr("Addon introuvable"));
    const extras: string[] = [];
    if (opts.offset) extras.push(`skip=${opts.offset}`);
    if (opts.genre) extras.push(`genre=${encodeURIComponent(opts.genre)}`);
    const r = await fetchJson<{ metas?: AddonMeta[] }>(`${a.url}/catalog/${type}/${encodeURIComponent(catId)}${extras.length ? `/${extras.join('&')}` : ''}.json`);
    const items = (r.metas ?? []).map((m) => this.metaItem(parseInt(idx, 10), m));
    return { items, total: (opts.offset ?? 0) + items.length + (items.length >= 50 ? 100 : 0) };
  }

  async genres(libraryId: string): Promise<string[]> {
    const addons = await this.load();
    const [idx, type, catId] = libraryId.split('|');
    const c = addons[parseInt(idx, 10)]?.manifest.catalogs?.find((x) => x.id === catId && x.type === type) as { extra?: { name: string; options?: string[] }[] } | undefined;
    return c?.extra?.find((e) => e.name === 'genre')?.options ?? [];
  }

  private async meta(idx: number, type: string, id: string): Promise<AddonMeta | null> {
    const addons = await this.load();
    const order = [addons[idx], ...addons.filter((_, i) => i !== idx)].filter(Boolean);
    for (const a of order) {
      if (!this.has(a.manifest, 'meta')) continue;
      try {
        const r = await fetchJson<{ meta?: AddonMeta }>(`${a.url}/meta/${type}/${encodeURIComponent(id)}.json`);
        if (r.meta) return r.meta;
      } catch {
        continue;
      }
    }
    return null;
  }

  async getItem(localId: string): Promise<MediaItem | null> {
    const [idx, type, ...rest] = localId.split('|');
    const id = rest.join('|');
    if (type === 'episode') {
      return { id: `${this.source.id}:${localId}`, provider: this.source.id, type: 'episode', title: id, extra: { contentType: 'series', contentId: id } };
    }
    const m = await this.meta(parseInt(idx, 10), type, id);
    return m ? this.metaItem(parseInt(idx, 10), m) : null;
  }

  async getChildren(localId: string): Promise<MediaItem[]> {
    const [idx, type, ...rest] = localId.split('|');
    if (type !== 'series') return [];
    const m = await this.meta(parseInt(idx, 10), type, rest.join('|'));
    const vids = (m?.videos ?? []).slice().sort((a, b) => (a.season ?? 0) - (b.season ?? 0) || (a.episode ?? 0) - (b.episode ?? 0));
    return vids.map((v) => ({
      id: `${this.source.id}:${idx}|episode|${v.id}`,
      provider: this.source.id,
      type: 'episode' as const,
      title: v.title ?? v.name ?? tr("Épisode {0}", [v.episode ?? '']),
      overview: v.overview ?? v.description,
      seasonNumber: v.season,
      episodeNumber: v.episode,
      seriesTitle: m?.name,
      thumb: v.thumbnail,
      poster: m?.poster,
      backdrop: m?.background,
      dateAdded: v.released,
      extra: { contentType: 'series', contentId: v.id },
    }));
  }

  async search(q: string, limit = 40): Promise<MediaItem[]> {
    const addons = await this.load();
    const out: MediaItem[] = [];
    await Promise.all(
      addons.map(async (a, idx) => {
        for (const c of a.manifest.catalogs ?? []) {
          if (!c.extra?.some((e) => e.name === 'search')) continue;
          try {
            const r = await fetchJson<{ metas?: AddonMeta[] }>(`${a.url}/catalog/${c.type}/${encodeURIComponent(c.id)}/search=${encodeURIComponent(q)}.json`);
            out.push(...(r.metas ?? []).slice(0, 15).map((m) => this.metaItem(idx, m)));
          } catch {
            continue;
          }
        }
      }),
    );
    return out.slice(0, limit);
  }

  async getStreamInfo(localId: string): Promise<StreamInfo> {
    const addons = await this.load();
    const [, type, ...rest] = localId.split('|');
    const contentType = type === 'episode' ? 'series' : type;
    const id = rest.join('|');
    const all: (AddonStream & { addon: string })[] = [];
    await Promise.all(
      addons
        .filter((a) => this.has(a.manifest, 'stream'))
        .map(async (a) => {
          try {
            const r = await fetchJson<{ streams?: AddonStream[] }>(`${a.url}/stream/${contentType}/${encodeURIComponent(id)}.json`, { timeoutMs: 25000 });
            for (const s of r.streams ?? []) all.push({ ...s, addon: a.manifest.name });
          } catch {
            /* addon muet */
          }
        }),
    );
    const playable = all.filter((s) => s.url && /^https?:/.test(s.url));
    if (!playable.length) throw new Error(all.length ? tr("Seuls des flux non lisibles directement (torrents) ont été trouvés") : tr("Aucun flux proposé par tes addons pour ce titre"));
    const score = (s: AddonStream) => (s.behaviorHints?.notWebReady ? 0 : 2) + (/2160p|4k/i.test(`${s.name} ${s.title}`) ? 0 : /1080p/i.test(`${s.name} ${s.title}`) ? 2 : 1);
    playable.sort((a, b) => score(b) - score(a));
    const best = playable[0];
    const isHls = /\.m3u8(\?|$)/i.test(best.url!);
    const label = (s: AddonStream & { addon: string }) => `${(s.name ?? s.addon).replace(/\n/g, ' ')} — ${(s.title ?? s.description ?? '').split('\n')[0]}`.trim();
    return {
      kind: isHls ? 'hls' : 'direct',
      url: best.url,
      subtitles: (best.subtitles ?? []).map((s, i) => ({ id: s.id ?? String(i), label: s.lang, language: s.lang, url: s.url, format: /\.vtt(\?|$)/i.test(s.url) ? 'vtt' : 'srt' })),
      audioTracks: [],
      qualities: [],
      extra: { allStreams: playable.map((s, i) => ({ index: i, label: label(s), url: s.url })) },
    };
  }
}

/* ========================================================== Liens directs == */

export class LinksDirect implements DirectProvider {
  constructor(public source: DirectSource) {}

  private parsed(): { title: string; url: string }[] {
    return (this.source.urls ?? [])
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const i = l.indexOf('|');
        if (i > 0 && /^https?:/i.test(l.slice(i + 1).trim())) return { title: l.slice(0, i).trim(), url: l.slice(i + 1).trim() };
        return { title: decodeURIComponent(l.split('/').pop()?.split('?')[0] || l), url: l };
      });
  }

  private toItem(l: { title: string; url: string }): MediaItem {
    const audio = AUDIO_EXTS.has(extOf(l.url));
    return { id: `${this.source.id}:${hashStr(l.url)}`, provider: this.source.id, type: audio ? 'track' : 'video', title: l.title, extra: { url: l.url } };
  }

  async health() {
    return { ok: true, detail: `${this.parsed().length} lien(s)` };
  }
  async listLibraries(): Promise<Library[]> {
    return this.parsed().length ? [{ id: 'links', provider: this.source.id, name: this.source.name || tr("Liens"), type: 'video' }] : [];
  }
  async listItems(_l: string, opts: ListOpts = {}): Promise<ListResult> {
    return pageLocal(this.parsed().map((l) => this.toItem(l)), { ...opts, sort: opts.sort === 'title' ? 'title' : undefined });
  }
  async getItem(localId: string): Promise<MediaItem | null> {
    const l = this.parsed().find((x) => hashStr(x.url) === localId);
    return l ? this.toItem(l) : null;
  }
  async getChildren(): Promise<MediaItem[]> {
    return [];
  }
  async search(q: string): Promise<MediaItem[]> {
    return this.parsed().filter((l) => l.title.toLowerCase().includes(q.toLowerCase())).map((l) => this.toItem(l));
  }
  async getStreamInfo(localId: string): Promise<StreamInfo> {
    const l = this.parsed().find((x) => hashStr(x.url) === localId);
    if (!l) throw new Error(tr("Lien introuvable"));
    const isHls = /\.m3u8(\?|$)/i.test(l.url);
    return { kind: isHls ? 'hls' : 'direct', url: l.url, mimeType: mimeFor(l.url), subtitles: [], audioTracks: [], qualities: [], extra: { isAudio: AUDIO_EXTS.has(extOf(l.url)) } };
  }
}
