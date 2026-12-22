import type { Library, ListOpts, ListResult, MediaItem, StreamInfo } from '@umh/types';
import type { EpisodeProbe } from '../../plugins';
import type { DirectSource } from '../vault';
import { basicHeader, fetchJson } from '../http';
import { normalizeBaseUrl } from '../caps';
import { pageLocal } from '../util';
import type { DirectProvider, HomeRow, PlaybackState } from '../types';
import { tr } from '../../i18n';

interface KArt {
  poster?: string;
  fanart?: string;
  thumb?: string;
  clearlogo?: string;
  'tvshow.poster'?: string;
  'tvshow.fanart'?: string;
  'season.poster'?: string;
}

interface KVideo {
  movieid?: number;
  tvshowid?: number;
  episodeid?: number;
  title: string;
  label?: string;
  year?: number;
  plot?: string;
  rating?: number;
  runtime?: number;
  genre?: string[];
  country?: string[];
  thumbnail?: string;
  fanart?: string;
  art?: KArt;
  file?: string;
  playcount?: number;
  /** Identifiant du scraper : IMDb (« tt… ») ou numéro TMDB / TVDB sans précision */
  imdbnumber?: string;
  dateadded?: string;
  resume?: { position: number; total: number };
  season?: number;
  episode?: number;
  showtitle?: string;
  tagline?: string;
  mpaa?: string;
  studio?: string[];
  cast?: { name: string; role?: string; thumbnail?: string }[];
  episodes?: number;
  watchedepisodes?: number;
  streamdetails?: { video?: { height?: number; codec?: string; hdrtype?: string }[]; audio?: { codec?: string; channels?: number }[] };
}

const MOVIE_PROPS = ['title', 'year', 'plot', 'rating', 'runtime', 'genre', 'country', 'art', 'file', 'playcount', 'dateadded', 'resume', 'tagline', 'mpaa', 'studio', 'streamdetails', 'imdbnumber'];
const SHOW_PROPS = ['title', 'year', 'plot', 'rating', 'genre', 'art', 'playcount', 'dateadded', 'episode', 'watchedepisodes', 'season', 'mpaa', 'studio', 'imdbnumber'];
const EP_PROPS = ['title', 'plot', 'rating', 'runtime', 'art', 'file', 'playcount', 'dateadded', 'resume', 'season', 'episode', 'showtitle', 'tvshowid', 'streamdetails'];

export class KodiDirect implements DirectProvider {
  private base = '';
  private seq = 1;
  private cache = new Map<string, { at: number; data: MediaItem[] }>();

  constructor(public source: DirectSource) {
    this.base = normalizeBaseUrl(source.baseUrl);
  }

  private auth(): string | undefined {
    return this.source.username ? `${this.source.username}:${this.source.password ?? ''}` : undefined;
  }

  async rpc<T>(method: string, params?: Record<string, unknown>): Promise<T> {
    if (!this.base) throw new Error(tr("URL requise (ex : {0})", ['http://192.168.1.10:8080']));
    const res = await fetchJson<{ result?: T; error?: { message: string; data?: unknown } }>(`${this.base}/jsonrpc`, {
      method: 'POST',
      auth: this.auth(),
      body: { jsonrpc: '2.0', id: this.seq++, method, params: params ?? {} },
      timeoutMs: 15000,
    });
    if (res.error) throw new Error(tr("Kodi : {0}", [res.error.message]));
    return res.result as T;
  }

  async episodeProbe(localId: string): Promise<EpisodeProbe> {
    const a = this.auth();
    return {
      url: `${this.base}/jsonrpc`,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(a ? { Authorization: basicHeader(a) } : {}) },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'VideoLibrary.GetEpisodes', params: { tvshowid: Number(localId.split(':')[1]), properties: ['season', 'episode', 'title', 'playcount'] } }),
      idPrefix: `${this.source.id}:episode:`,
      fields: { list: 'result.episodes', id: 'episodeid', season: 'season', episode: 'episode', title: 'title', watched: 'playcount' },
    };
  }

  async health() {
    try {
      await this.rpc('JSONRPC.Ping');
      const app = await this.rpc<{ name?: string; version?: { major: number; minor: number } }>('Application.GetProperties', { properties: ['name', 'version'] }).catch(() => null);
      return { ok: true, detail: app?.version ? `${app.name ?? 'Kodi'} ${app.version.major}.${app.version.minor}` : tr("Kodi JSON-RPC OK") };
    } catch (e) {
      const msg = (e as Error).message;
      return { ok: false, error: /401/.test(msg) ? tr("Identifiants HTTP refusés (Kodi → Paramètres → Services → Contrôle)") : tr("{0}. Active « Autoriser le contrôle à distance via HTTP » dans Kodi.", [msg]) };
    }
  }

  /** image://… → URL servie par le serveur web de Kodi */
  private img(path?: string): string | undefined {
    if (!path) return undefined;
    return `${this.base}/image/${encodeURIComponent(path)}`;
  }

  private mediaInfo(v: KVideo): MediaItem['mediaInfo'] {
    const vs = v.streamdetails?.video?.[0];
    const as = v.streamdetails?.audio?.[0];
    if (!vs && !as) return undefined;
    const h = vs?.height ?? 0;
    return {
      resolution: h >= 2000 ? '4K' : h >= 1000 ? '1080p' : h >= 700 ? '720p' : h ? `${h}p` : undefined,
      videoCodec: vs?.codec?.toUpperCase(),
      audioCodec: as?.codec?.toUpperCase(),
      hdr: !!vs?.hdrtype,
      channels: as?.channels,
    };
  }

  private movieItem(m: KVideo): MediaItem {
    return {
      id: `${this.source.id}:movie:${m.movieid}`,
      provider: this.source.id,
      type: 'movie',
      title: m.title || m.label || '',
      year: m.year,
      overview: m.plot,
      rating: m.rating ? Math.round(m.rating * 10) / 10 : undefined,
      duration: m.runtime,
      genres: m.genre,
      countries: m.country,
      tagline: m.tagline,
      officialRating: m.mpaa,
      studio: m.studio?.[0],
      poster: this.img(m.art?.poster ?? m.thumbnail),
      backdrop: this.img(m.art?.fanart ?? m.fanart),
      thumb: this.img(m.art?.fanart),
      logo: this.img(m.art?.clearlogo),
      watched: (m.playcount ?? 0) > 0,
      progress: m.resume?.total ? m.resume.position / m.resume.total : undefined,
      dateAdded: m.dateadded?.replace(' ', 'T'),
      people: m.cast?.slice(0, 25).map((c) => ({ name: c.name, role: c.role, image: this.img(c.thumbnail) })),
      mediaInfo: this.mediaInfo(m),
      extra: { file: m.file, resume: m.resume?.position, imdbId: m.imdbnumber?.startsWith('tt') ? m.imdbnumber : undefined },
    };
  }

  private showItem(s: KVideo): MediaItem {
    return {
      id: `${this.source.id}:tvshow:${s.tvshowid}`,
      provider: this.source.id,
      type: 'show',
      title: s.title || s.label || '',
      year: s.year,
      overview: s.plot,
      rating: s.rating ? Math.round(s.rating * 10) / 10 : undefined,
      genres: s.genre,
      officialRating: s.mpaa,
      studio: s.studio?.[0],
      poster: this.img(s.art?.poster ?? s.thumbnail),
      backdrop: this.img(s.art?.fanart ?? s.fanart),
      logo: this.img(s.art?.clearlogo),
      // Pour une série, Kodi renvoie le nombre d'épisodes dans « episode » et le nombre de saisons dans « season »
      watched: !!s.episode && s.watchedepisodes === s.episode,
      unplayedCount: s.episode !== undefined ? s.episode - (s.watchedepisodes ?? 0) : undefined,
      childCount: s.season,
      dateAdded: s.dateadded?.replace(' ', 'T'),
      extra: { tvshowid: s.tvshowid, episodeCount: s.episode, imdbId: s.imdbnumber?.startsWith('tt') ? s.imdbnumber : undefined },
    };
  }

  private episodeItem(e: KVideo): MediaItem {
    return {
      id: `${this.source.id}:episode:${e.episodeid}`,
      provider: this.source.id,
      type: 'episode',
      title: e.title || e.label || '',
      overview: e.plot,
      rating: e.rating ? Math.round(e.rating * 10) / 10 : undefined,
      duration: e.runtime,
      seriesTitle: e.showtitle,
      seriesId: e.tvshowid ? `${this.source.id}:tvshow:${e.tvshowid}` : undefined,
      seasonId: e.tvshowid ? `${this.source.id}:season:${e.tvshowid}:${e.season}` : undefined,
      seasonNumber: e.season,
      episodeNumber: e.episode,
      poster: this.img(e.art?.['tvshow.poster'] ?? e.art?.['season.poster']),
      thumb: this.img(e.art?.thumb ?? e.thumbnail),
      backdrop: this.img(e.art?.['tvshow.fanart'] ?? e.art?.fanart),
      watched: (e.playcount ?? 0) > 0,
      progress: e.resume?.total ? e.resume.position / e.resume.total : undefined,
      dateAdded: e.dateadded?.replace(' ', 'T'),
      mediaInfo: this.mediaInfo(e),
      extra: { file: e.file, resume: e.resume?.position, tvshowid: e.tvshowid },
    };
  }

  async listLibraries(): Promise<Library[]> {
    return [
      { id: 'movies', provider: this.source.id, name: tr("Films"), type: 'movie' },
      { id: 'tvshows', provider: this.source.id, name: tr("Séries"), type: 'show' },
    ];
  }

  private async cached(key: string, load: () => Promise<MediaItem[]>): Promise<MediaItem[]> {
    const c = this.cache.get(key);
    if (c && Date.now() - c.at < 60_000) return c.data;
    const data = await load();
    this.cache.set(key, { at: Date.now(), data });
    return data;
  }

  private movies() {
    return this.cached('movies', async () => {
      const r = await this.rpc<{ movies?: KVideo[] }>('VideoLibrary.GetMovies', { properties: MOVIE_PROPS });
      return (r.movies ?? []).map((m) => this.movieItem(m));
    });
  }

  private shows() {
    return this.cached('tvshows', async () => {
      const r = await this.rpc<{ tvshows?: KVideo[] }>('VideoLibrary.GetTVShows', { properties: SHOW_PROPS });
      return (r.tvshows ?? []).map((s) => this.showItem(s));
    });
  }

  async listItems(libraryId: string, opts: ListOpts = {}): Promise<ListResult> {
    const all = libraryId === 'movies' ? await this.movies() : libraryId === 'tvshows' ? await this.shows() : [];
    return pageLocal(all, opts);
  }

  async genres(libraryId: string): Promise<string[]> {
    const all = libraryId === 'movies' ? await this.movies() : await this.shows();
    return [...new Set(all.flatMap((i) => i.genres ?? []))].sort((a, b) => a.localeCompare(b, 'fr'));
  }

  async getItem(localId: string): Promise<MediaItem | null> {
    const [kind, a, b] = localId.split(':');
    const id = parseInt(a, 10);
    try {
      if (kind === 'movie') {
        const r = await this.rpc<{ moviedetails: KVideo }>('VideoLibrary.GetMovieDetails', { movieid: id, properties: [...MOVIE_PROPS, 'cast'] });
        return this.movieItem(r.moviedetails);
      }
      if (kind === 'tvshow') {
        const r = await this.rpc<{ tvshowdetails: KVideo }>('VideoLibrary.GetTVShowDetails', { tvshowid: id, properties: [...SHOW_PROPS, 'cast'] });
        const it = this.showItem(r.tvshowdetails);
        it.people = r.tvshowdetails.cast?.slice(0, 25).map((c) => ({ name: c.name, role: c.role, image: this.img(c.thumbnail) }));
        return it;
      }
      if (kind === 'season') {
        const show = await this.getItem(`tvshow:${id}`);
        const season = parseInt(b, 10);
        return { id: `${this.source.id}:${localId}`, provider: this.source.id, type: 'season', title: season === 0 ? tr("Épisodes spéciaux") : tr("Saison {0}", [season]), seasonNumber: season, seriesTitle: show?.title, seriesId: show?.id, poster: show?.poster, backdrop: show?.backdrop };
      }
      if (kind === 'episode') {
        const r = await this.rpc<{ episodedetails: KVideo }>('VideoLibrary.GetEpisodeDetails', { episodeid: id, properties: EP_PROPS });
        return this.episodeItem(r.episodedetails);
      }
    } catch {
      return null;
    }
    return null;
  }

  async getChildren(localId: string): Promise<MediaItem[]> {
    const [kind, a, b] = localId.split(':');
    const id = parseInt(a, 10);
    if (kind === 'tvshow') {
      const r = await this.rpc<{ seasons?: { season: number; label?: string; art?: KArt; episode?: number; watchedepisodes?: number; playcount?: number }[] }>('VideoLibrary.GetSeasons', {
        tvshowid: id,
        properties: ['season', 'art', 'episode', 'watchedepisodes', 'playcount'],
      });
      return (r.seasons ?? []).map((s) => ({
        id: `${this.source.id}:season:${id}:${s.season}`,
        provider: this.source.id,
        type: 'season' as const,
        title: s.label ?? (s.season === 0 ? tr("Épisodes spéciaux") : tr("Saison {0}", [s.season])),
        seasonNumber: s.season,
        poster: this.img(s.art?.poster ?? s.art?.['tvshow.poster']),
        childCount: s.episode,
        unplayedCount: s.episode !== undefined ? s.episode - (s.watchedepisodes ?? 0) : undefined,
        watched: !!s.episode && s.watchedepisodes === s.episode,
      }));
    }
    if (kind === 'season') {
      const r = await this.rpc<{ episodes?: KVideo[] }>('VideoLibrary.GetEpisodes', { tvshowid: id, season: parseInt(b, 10), properties: EP_PROPS });
      return (r.episodes ?? []).map((e) => this.episodeItem(e));
    }
    return [];
  }

  async search(q: string, limit = 40): Promise<MediaItem[]> {
    const ql = q.toLowerCase();
    const [m, s] = await Promise.all([this.movies().catch(() => []), this.shows().catch(() => [])]);
    return [...m, ...s].filter((x) => x.title.toLowerCase().includes(ql)).slice(0, limit);
  }

  async homeRows(): Promise<HomeRow[]> {
    const rows: HomeRow[] = [];
    const [inProgress, recentEps, recentMovies] = await Promise.all([
      this.rpc<{ movies?: KVideo[] }>('VideoLibrary.GetMovies', { properties: MOVIE_PROPS, filter: { field: 'inprogress', operator: 'true', value: '' }, limits: { start: 0, end: 20 } }).catch(() => null),
      this.rpc<{ episodes?: KVideo[] }>('VideoLibrary.GetRecentlyAddedEpisodes', { properties: EP_PROPS, limits: { start: 0, end: 20 } }).catch(() => null),
      this.rpc<{ movies?: KVideo[] }>('VideoLibrary.GetRecentlyAddedMovies', { properties: MOVIE_PROPS, limits: { start: 0, end: 20 } }).catch(() => null),
    ]);
    if (inProgress?.movies?.length) rows.push({ id: `${this.source.id}:inprogress`, title: tr("En cours · {0}", [this.source.name]), items: inProgress.movies.map((m) => this.movieItem(m)), shape: 'landscape', priority: 0 });
    if (recentMovies?.movies?.length) rows.push({ id: `${this.source.id}:recentmovies`, title: tr("Films récents · {0}", [this.source.name]), items: recentMovies.movies.map((m) => this.movieItem(m)), priority: 5 });
    if (recentEps?.episodes?.length) rows.push({ id: `${this.source.id}:recenteps`, title: tr("Épisodes récents · {0}", [this.source.name]), items: recentEps.episodes.map((e) => this.episodeItem(e)), shape: 'landscape', priority: 5 });
    return rows;
  }

  async setWatched(localId: string, watched: boolean): Promise<void> {
    const [kind, a] = localId.split(':');
    const id = parseInt(a, 10);
    const playcount = watched ? 1 : 0;
    if (kind === 'movie') await this.rpc('VideoLibrary.SetMovieDetails', { movieid: id, playcount, resume: { position: 0 } });
    else if (kind === 'episode') await this.rpc('VideoLibrary.SetEpisodeDetails', { episodeid: id, playcount, resume: { position: 0 } });
    else if (kind === 'tvshow' || kind === 'season') {
      for (const ep of await this.rpc<{ episodes?: KVideo[] }>('VideoLibrary.GetEpisodes', { tvshowid: id, properties: ['season'] }).then((r) => r.episodes ?? [])) {
        await this.rpc('VideoLibrary.SetEpisodeDetails', { episodeid: ep.episodeid, playcount });
      }
    }
    this.cache.clear();
  }

  /** Point de reprise dans la bibliothèque Kodi (pause / arrêt ; vu à 90 %) */
  async reportPlayback(localId: string, state: PlaybackState, position: number, duration: number): Promise<void> {
    if (state === 'start' || state === 'progress' || !(duration > 0)) return;
    const [kind, a] = localId.split(':');
    const id = parseInt(a, 10);
    if (kind !== 'movie' && kind !== 'episode') return;
    const done = position / duration >= 0.9;
    const params: Record<string, unknown> = { resume: { position: done ? 0 : Math.max(0, Math.round(position)), total: Math.round(duration) } };
    if (done) params.playcount = 1;
    if (kind === 'movie') await this.rpc('VideoLibrary.SetMovieDetails', { movieid: id, ...params });
    else await this.rpc('VideoLibrary.SetEpisodeDetails', { episodeid: id, ...params });
    this.cache.clear();
  }

  async nextEpisode(localId: string): Promise<MediaItem | null> {
    const cur = await this.getItem(localId);
    if (cur?.type !== 'episode') return null;
    const tvshowid = cur.extra?.tvshowid as number;
    const r = await this.rpc<{ episodes?: KVideo[] }>('VideoLibrary.GetEpisodes', { tvshowid, properties: EP_PROPS, sort: { method: 'episode' } });
    const eps = (r.episodes ?? []).sort((x, y) => (x.season ?? 0) - (y.season ?? 0) || (x.episode ?? 0) - (y.episode ?? 0));
    const i = eps.findIndex((e) => `${this.source.id}:episode:${e.episodeid}` === cur.id);
    return i >= 0 && eps[i + 1] ? this.episodeItem(eps[i + 1]) : null;
  }

  async getStreamInfo(localId: string): Promise<StreamInfo> {
    const item = await this.getItem(localId);
    const file = item?.extra?.file as string | undefined;
    if (!file) throw new Error(tr("Fichier introuvable pour cet élément"));
    const base = { subtitles: [], audioTracks: [], qualities: [], startPosition: item?.extra?.resume as number | undefined, duration: item?.duration };
    // Sans authentification HTTP, Kodi sert directement ses fichiers via /vfs : lecture sur le téléphone possible.
    if (!this.auth()) {
      try {
        const r = await this.rpc<{ details?: { path?: string } }>('Files.PrepareDownload', { path: file });
        if (r.details?.path) return { ...base, kind: 'direct', url: `${this.base}/${r.details.path}`, extra: { file, remoteCapable: true } };
      } catch {
        /* repli : lecture sur l'appareil Kodi */
      }
    }
    return { ...base, kind: 'remote', extra: { file } };
  }

  /** Télécommande : lecture d'un élément, contrôle du lecteur, navigation, volume. `value` peut être une URL pour « Lire sur Kodi ». */
  async control(localId: string, action: string, value?: number | string): Promise<unknown> {
    const activePlayer = async () => {
      const players = await this.rpc<{ playerid: number; type?: string }[]>('Player.GetActivePlayers');
      return players.find((p) => p.type === 'video') ?? players[0];
    };
    switch (action) {
      case 'open': {
        if (typeof value === 'string') return this.rpc('Player.Open', { item: { file: value } });
        const item = await this.getItem(localId);
        const [kind, id] = localId.split(':');
        if (kind === 'movie') return this.rpc('Player.Open', { item: { movieid: parseInt(id, 10) }, options: { resume: true } });
        if (kind === 'episode') return this.rpc('Player.Open', { item: { episodeid: parseInt(id, 10) }, options: { resume: true } });
        const file = item?.extra?.file as string | undefined;
        if (!file) throw new Error(tr("Rien à lire"));
        return this.rpc('Player.Open', { item: { file } });
      }
      case 'pause': {
        const p = await activePlayer();
        if (p) return this.rpc('Player.PlayPause', { playerid: p.playerid });
        return null;
      }
      case 'stop': {
        const p = await activePlayer();
        if (p) return this.rpc('Player.Stop', { playerid: p.playerid });
        return null;
      }
      case 'seek': {
        const p = await activePlayer();
        if (p) return this.rpc('Player.Seek', { playerid: p.playerid, value: { percentage: Number(value ?? 0) } });
        return null;
      }
      case 'seekRelative': {
        const p = await activePlayer();
        if (p) return this.rpc('Player.Seek', { playerid: p.playerid, value: { seconds: Number(value ?? 10) } });
        return null;
      }
      case 'next':
      case 'previous': {
        const p = await activePlayer();
        if (p) return this.rpc('Player.GoTo', { playerid: p.playerid, to: action });
        return null;
      }
      case 'volumeUp':
      case 'volumeDown':
        return this.rpc('Application.SetVolume', { volume: action === 'volumeUp' ? 'increment' : 'decrement' });
      case 'mute':
        return this.rpc('Application.SetMute', { mute: 'toggle' });
      case 'subtitles': {
        const p = await activePlayer();
        if (p) return this.rpc('Player.SetSubtitle', { playerid: p.playerid, subtitle: 'next', enable: true });
        return null;
      }
      case 'audio': {
        const p = await activePlayer();
        if (p) return this.rpc('Player.SetAudioStream', { playerid: p.playerid, stream: 'next' });
        return null;
      }
      case 'up':
      case 'down':
      case 'left':
      case 'right':
      case 'select':
      case 'back':
      case 'home':
      case 'info':
      case 'contextmenu':
        return this.rpc(`Input.${{ up: 'Up', down: 'Down', left: 'Left', right: 'Right', select: 'Select', back: 'Back', home: 'Home', info: 'Info', contextmenu: 'ContextMenu' }[action]}`);
      case 'state': {
        const p = await activePlayer();
        if (!p) return { active: false };
        const [props, cur, app] = await Promise.all([
          this.rpc<{ percentage?: number; speed?: number; time?: { hours: number; minutes: number; seconds: number }; totaltime?: { hours: number; minutes: number; seconds: number } }>('Player.GetProperties', {
            playerid: p.playerid,
            properties: ['percentage', 'time', 'totaltime', 'speed'],
          }),
          this.rpc<{ item?: { label?: string; title?: string; showtitle?: string; art?: KArt; thumbnail?: string } }>('Player.GetItem', { playerid: p.playerid, properties: ['title', 'showtitle', 'art', 'thumbnail'] }).catch(() => null),
          this.rpc<{ volume?: number; muted?: boolean }>('Application.GetProperties', { properties: ['volume', 'muted'] }).catch(() => null),
        ]);
        const toSec = (t?: { hours: number; minutes: number; seconds: number }) => (t ? t.hours * 3600 + t.minutes * 60 + t.seconds : 0);
        const it = cur?.item;
        return {
          active: true,
          playing: (props.speed ?? 0) !== 0,
          percentage: props.percentage ?? 0,
          time: toSec(props.time),
          total: toSec(props.totaltime),
          title: it ? [it.showtitle, it.title || it.label].filter(Boolean).join(' — ') : undefined,
          art: this.img(it?.art?.poster ?? it?.art?.['tvshow.poster'] ?? it?.art?.thumb ?? it?.thumbnail),
          volume: app?.volume,
          muted: app?.muted,
        };
      }
      default:
        throw new Error(tr("Action inconnue : {0}", [action]));
    }
  }
}
