import type { Library, ListOpts, ListResult, MediaItem, StreamInfo } from '@umh/types';
import type { EpisodeProbe } from '../../plugins';
import type { DirectSource } from '../vault';
import { fetchJson, httpText } from '../http';
import { deviceId, deviceName, normalizeBaseUrl } from '../caps';
import type { SizedItem, DirectProvider, HomeRow, LyricLine, PersonInfo, PlaybackState, PlaylistEntry, PlaylistRef } from '../types';
import { parseLrc } from '../util';
import { tr } from '../../i18n';

interface PlexStream {
  id: number | string;
  streamType: number;
  displayTitle?: string;
  extendedDisplayTitle?: string;
  language?: string;
  languageCode?: string;
  selected?: boolean;
  default?: boolean;
  key?: string;
  codec?: string;
  height?: number;
  channels?: number;
  index?: number;
}

interface PlexMeta {
  ratingKey: string;
  /** Identifiant universel Plex (« plex://movie/5d77… ») */
  guid?: string;
  /** Bande-annonce principale (« /library/metadata/1234 ») */
  primaryExtraKey?: string;
  key?: string;
  type: string;
  title: string;
  originalTitle?: string;
  titleSort?: string;
  year?: number;
  summary?: string;
  tagline?: string;
  studio?: string;
  contentRating?: string;
  thumb?: string;
  art?: string;
  grandparentThumb?: string;
  grandparentArt?: string;
  parentThumb?: string;
  grandparentTitle?: string;
  grandparentRatingKey?: string;
  parentRatingKey?: string;
  parentTitle?: string;
  parentIndex?: number;
  index?: number;
  duration?: number;
  viewOffset?: number;
  playlistItemID?: number;
  playlistType?: string;
  viewCount?: number;
  leafCount?: number;
  viewedLeafCount?: number;
  childCount?: number;
  addedAt?: number;
  rating?: number;
  audienceRating?: number;
  userRating?: number;
  librarySectionID?: number;
  Genre?: { tag: string }[];
  Country?: { tag: string }[];
  Guid?: { id: string }[];
  Role?: { id?: number; tag: string; role?: string; thumb?: string }[];
  Director?: { tag: string }[];
  Chapter?: { startTimeOffset: number; tag?: string }[];
  Marker?: { type: string; startTimeOffset: number; endTimeOffset: number }[];
  Image?: { type: string; url: string }[];
  Media?: { videoResolution?: string; videoCodec?: string; audioCodec?: string; container?: string; audioChannels?: number; aspectRatio?: number; Part?: { id: number; key: string; size?: number; indexes?: string; Stream?: PlexStream[] }[] }[];
}

interface PlexContainer {
  MediaContainer?: { Metadata?: PlexMeta[]; Directory?: PlexMeta[]; totalSize?: number; size?: number; Hub?: { title: string; hubIdentifier: string; type: string; Metadata?: PlexMeta[] }[]; SearchResult?: { Metadata?: PlexMeta }[] };
}

/**
 * Connexion par code : l'app demande un code à plex.tv, l'utilisateur le saisit sur plex.tv/link
 * (depuis n'importe quel appareil connecté à son compte), puis l'app récupère le jeton.
 */
export async function plexLinkCode(onCode: (code: string) => void, signal: AbortSignal): Promise<{ token: string; user?: string }> {
  const headers = { Accept: 'application/json', 'X-Plex-Product': 'MediaHub', 'X-Plex-Client-Identifier': deviceId(), 'X-Plex-Device-Name': `MediaHub ${deviceName()}`, 'X-Plex-Platform': deviceName(), 'X-Plex-Version': '2.0.0' };
  const pin = await httpText('https://plex.tv/api/v2/pins?strong=false', { method: 'POST', headers, timeoutMs: 15000 });
  if (!pin.ok) throw new Error(tr("plex.tv injoignable (HTTP {0})", [pin.status]));
  const { id, code } = JSON.parse(pin.text) as { id: number; code: string };
  onCode(code);
  const deadline = Date.now() + 10 * 60_000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2000));
    if (signal.aborted) throw new Error(tr("Annulé"));
    const st = await httpText(`https://plex.tv/api/v2/pins/${id}`, { headers, timeoutMs: 8000 }).catch(() => null);
    if (!st?.ok) continue;
    const token = (JSON.parse(st.text) as { authToken?: string | null }).authToken;
    if (token) {
      const me = await httpText('https://plex.tv/api/v2/user', { headers: { ...headers, 'X-Plex-Token': token }, timeoutMs: 8000 }).catch(() => null);
      let user: string | undefined;
      try { user = me?.ok ? (JSON.parse(me.text) as { username?: string; title?: string }).username : undefined; } catch { /* rien */ }
      return { token, user };
    }
  }
  throw new Error(tr("Code expiré : recommence"));
}

export class PlexDirect implements DirectProvider {
  private base = '';
  private token = '';
  private ready: Promise<void> | null = null;
  private session = `mh-${Math.random().toString(36).slice(2)}`;

  constructor(public source: DirectSource) {}

  private headers(): Record<string, string> {
    return {
      Accept: 'application/json',
      'X-Plex-Token': this.token,
      'X-Plex-Client-Identifier': deviceId(),
      'X-Plex-Product': 'MediaHub',
      'X-Plex-Version': '2.0.0',
      'X-Plex-Platform': deviceName(),
      'X-Plex-Device-Name': `MediaHub ${deviceName()}`,
    };
  }

  private get<T = PlexContainer>(path: string): Promise<T> {
    const sep = path.includes('?') ? '&' : '?';
    return fetchJson<T>(`${this.base}${path}${sep}X-Plex-Token=${this.token}`, { headers: this.headers() });
  }

  private init(): Promise<void> {
    if (!this.ready) {
      this.ready = this.doInit().catch((e) => {
        this.ready = null;
        throw e;
      });
    }
    return this.ready;
  }

  private async doInit(): Promise<void> {
    if (!this.source.token) throw new Error(tr("Token X-Plex-Token requis (Plex Web → un média → ⋯ → Infos → Afficher le XML : le token est dans l'URL)"));
    this.token = this.source.token;
    if (this.source.baseUrl) {
      this.base = normalizeBaseUrl(this.source.baseUrl);
      return;
    }
    const resources = await fetchJson<{ name: string; provides?: string; accessToken?: string; connections?: { uri: string; local?: boolean; relay?: boolean }[] }[]>(
      'https://plex.tv/api/v2/resources?includeHttps=1&includeRelay=1',
      { headers: this.headers() },
    );
    const servers = resources.filter((r) => r.provides?.includes('server'));
    if (!servers.length) throw new Error(tr("Aucun serveur Plex trouvé pour ce compte"));
    // Essaie les connexions dans l'ordre : locales, distantes, relais.
    for (const srv of servers) {
      const conns = [...(srv.connections ?? [])].sort((a, b) => Number(!!b.local) - Number(!!a.local) || Number(!!a.relay) - Number(!!b.relay));
      for (const c of conns) {
        try {
          const r = await httpText(`${c.uri}/identity`, { headers: { Accept: 'application/json' }, timeoutMs: 5000 });
          if (r.ok) {
            this.base = c.uri.replace(/\/+$/, '');
            if (srv.accessToken) this.token = srv.accessToken;
            return;
          }
        } catch {
          continue;
        }
      }
    }
    throw new Error(tr("Serveur Plex trouvé mais injoignable depuis cet appareil (renseigne l'URL manuellement)"));
  }

  async episodeProbe(seriesId: string): Promise<EpisodeProbe> {
    await this.init();
    return {
      url: `${this.base}/library/metadata/${seriesId}/allLeaves`,
      headers: this.headers(),
      idPrefix: `${this.source.id}:`,
      fields: { list: 'MediaContainer.Metadata', id: 'ratingKey', season: 'parentIndex', episode: 'index', title: 'title', watched: 'viewCount' },
    };
  }

  async health() {
    try {
      this.ready = null;
      await this.init();
      const id = await this.get<{ MediaContainer?: { friendlyName?: string; version?: string } }>('/');
      return { ok: true, detail: tr("{0} · v{1}", [id.MediaContainer?.friendlyName ?? 'Plex', id.MediaContainer?.version ?? '?']) };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }

  private mapType(t: string): MediaItem['type'] {
    const m: Record<string, MediaItem['type']> = { movie: 'movie', show: 'show', season: 'season', episode: 'episode', artist: 'artist', album: 'album', track: 'track', collection: 'collection', playlist: 'playlist', clip: 'video' };
    return m[t] ?? 'video';
  }

  private img(path: string | undefined, w: number, h?: number): string | undefined {
    if (!path) return undefined;
    if (/^https?:/.test(path)) return path;
    return `${this.base}/photo/:/transcode?width=${w}&height=${h ?? Math.round(w * 1.5)}&minSize=1&upscale=1&url=${encodeURIComponent(path)}&X-Plex-Token=${this.token}`;
  }

  private toItem(m: PlexMeta): MediaItem {
    const type = this.mapType(m.type);
    const media = m.Media?.[0];
    const res = media?.videoResolution ? (media.videoResolution === '4k' ? '4K' : /^\d+$/.test(media.videoResolution) ? `${media.videoResolution}p` : media.videoResolution.toUpperCase()) : undefined;
    const logo = m.Image?.find((i) => i.type === 'clearLogo')?.url;
    const watched = type === 'show' || type === 'season' ? !!m.leafCount && m.viewedLeafCount === m.leafCount : (m.viewCount ?? 0) > 0;
    return {
      id: `${this.source.id}:${m.ratingKey}`,
      provider: this.source.id,
      type,
      title: m.title,
      originalTitle: m.originalTitle,
      year: m.year,
      overview: m.summary,
      tagline: m.tagline,
      studio: m.studio,
      officialRating: m.contentRating,
      poster: this.img(type === 'episode' ? m.grandparentThumb ?? m.thumb : m.thumb, 400, type === 'album' || type === 'track' || type === 'artist' ? 400 : 600),
      backdrop: this.img(m.art ?? m.grandparentArt, 1600, 900),
      thumb: type === 'episode' ? this.img(m.thumb, 640, 360) : this.img(m.art, 640, 360),
      logo: logo ? this.img(logo, 600, 240) : undefined,
      duration: m.duration ? Math.round(m.duration / 1000) : undefined,
      genres: m.Genre?.map((g) => g.tag),
      countries: m.Country?.map((c) => c.tag),
      rating: m.audienceRating ?? m.rating,
      people: [
        ...(m.Director ?? []).map((d) => ({ name: d.tag, role: tr("Réalisation") })),
        ...(m.Role ?? []).slice(0, 25).map((r) => ({ id: r.id !== undefined ? String(r.id) : undefined, name: r.tag, role: r.role, image: r.thumb })),
      ],
      progress: m.duration && m.viewOffset ? m.viewOffset / m.duration : undefined,
      watched,
      unplayedCount: m.leafCount !== undefined ? m.leafCount - (m.viewedLeafCount ?? 0) : undefined,
      dateAdded: m.addedAt ? new Date(m.addedAt * 1000).toISOString() : undefined,
      seriesTitle: m.grandparentTitle ?? (type === 'season' ? m.parentTitle : undefined),
      seriesId: m.grandparentRatingKey ? `${this.source.id}:${m.grandparentRatingKey}` : type === 'season' && m.parentRatingKey ? `${this.source.id}:${m.parentRatingKey}` : undefined,
      seasonId: type === 'episode' && m.parentRatingKey ? `${this.source.id}:${m.parentRatingKey}` : undefined,
      seasonNumber: type === 'season' ? m.index : m.parentIndex,
      episodeNumber: type === 'episode' ? m.index : undefined,
      artist: type === 'track' ? m.grandparentTitle : type === 'album' ? m.parentTitle : undefined,
      album: type === 'track' ? m.parentTitle : undefined,
      albumId: type === 'track' && m.parentRatingKey ? `${this.source.id}:${m.parentRatingKey}` : undefined,
      childCount: m.childCount ?? m.leafCount,
      isFolder: type === 'collection' || type === 'playlist' || type === 'artist',
      size: media?.Part?.[0]?.size,
      mediaInfo: media ? { resolution: res, videoCodec: media.videoCodec?.toUpperCase(), audioCodec: media.audioCodec?.toUpperCase(), container: media.container?.toUpperCase(), channels: media.audioChannels } : undefined,
      extra: { ratingKey: m.ratingKey, episodeCount: type === 'show' ? m.leafCount : undefined, plexGuid: m.guid?.startsWith('plex://') ? m.guid : undefined, playlistItemId: m.playlistItemID, viewOffset: m.viewOffset, tmdbId: m.Guid?.find((g) => g.id.startsWith('tmdb://'))?.id.slice(7), imdbId: m.Guid?.find((g) => g.id.startsWith('imdb://'))?.id.slice(7), tvdbId: m.Guid?.find((g) => g.id.startsWith('tvdb://'))?.id.slice(7), localTrailers: m.primaryExtraKey ? 1 : undefined },
    };
  }

  async listLibraries(): Promise<Library[]> {
    await this.init();
    const res = await this.get('/library/sections');
    return (res.MediaContainer?.Directory ?? [])
      .filter((d) => ['movie', 'show', 'artist'].includes(d.type))
      .map((d) => ({ id: String(d.key), provider: this.source.id, name: d.title, type: d.type === 'artist' ? 'album' : this.mapType(d.type) }));
  }

  async listItems(libraryId: string, opts: ListOpts = {}): Promise<ListResult> {
    await this.init();
    const sortMap: Record<string, string> = { title: 'titleSort', dateAdded: 'addedAt', rating: 'audienceRating', duration: 'duration', year: 'year', random: 'random' };
    const p = new URLSearchParams({
      sort: `${sortMap[opts.sort ?? 'title'] ?? 'titleSort'}${opts.order === 'desc' ? ':desc' : ''}`,
      'X-Plex-Container-Start': String(opts.offset ?? 0),
      'X-Plex-Container-Size': String(opts.limit ?? 100),
      includeGuids: '1',
    });
    if (opts.filter === 'unwatched') p.set('unwatched', '1');
    if (opts.filter === 'watched') p.set('unwatched', '0');
    if (opts.genre) p.set('genre', opts.genre);
    const libs = await this.listLibraries().catch(() => [] as Library[]);
    if (libs.find((l) => l.id === libraryId)?.type === 'album') p.set('type', '9');
    const res = await this.get(`/library/sections/${libraryId}/all?${p}`);
    const mc = res.MediaContainer;
    return { items: (mc?.Metadata ?? []).map((m) => this.toItem(m)), total: mc?.totalSize ?? mc?.size ?? mc?.Metadata?.length ?? 0 };
  }

  async unwatchedSizes(onPage?: (done: number) => void): Promise<SizedItem[]> {
    const out: SizedItem[] = [];
    const series = new Map<string, SizedItem>();
    let done = 0;
    for (const lib of (await this.listLibraries()).filter((l) => l.type === 'movie' || l.type === 'show')) {
      for (let start = 0; start < 20000; start += 500) {
        const r = await this.get(`/library/sections/${lib.id}/all?type=${lib.type === 'movie' ? 1 : 4}&unwatched=1&X-Plex-Container-Start=${start}&X-Plex-Container-Size=500`);
        const metas = r.MediaContainer?.Metadata ?? [];
        for (const m of metas) {
          const bytes = Math.max(0, ...(m.Media ?? []).map((x) => (x.Part ?? []).reduce((a, p) => a + (p.size ?? 0), 0)));
          if (!bytes || m.viewOffset) continue;
          const item = this.toItem(m);
          const s = item.seriesId ? series.get(item.seriesId) : undefined;
          if (s) {
            s.bytes += bytes;
            s.count!++;
          } else if (item.type === 'episode' && item.seriesId) series.set(item.seriesId, { item: { id: item.seriesId, provider: item.provider, type: 'show', title: item.seriesTitle ?? item.title, poster: item.poster }, bytes, count: 1 });
          else out.push({ item, bytes, addedAt: item.dateAdded });
        }
        done += metas.length;
        onPage?.(done);
        if (metas.length < 500) break;
      }
    }
    return [...out, ...series.values()].sort((a, b) => b.bytes - a.bytes);
  }

  async genres(libraryId: string): Promise<string[]> {
    await this.init();
    const r = await this.get<{ MediaContainer?: { Directory?: { title: string }[] } }>(`/library/sections/${libraryId}/genre`);
    return (r.MediaContainer?.Directory ?? []).map((d) => d.title);
  }

  private async meta(rk: string): Promise<PlexMeta> {
    const res = await this.get(`/library/metadata/${rk}?includeChapters=1&includeMarkers=1&includeGuids=1`);
    const m = res.MediaContainer?.Metadata?.[0];
    if (!m) throw new Error(tr("Métadonnée introuvable"));
    return m;
  }

  async getItem(localId: string): Promise<MediaItem | null> {
    await this.init();
    try {
      return this.toItem(await this.meta(localId));
    } catch {
      return null;
    }
  }

  async getChildren(localId: string): Promise<MediaItem[]> {
    await this.init();
    const m = await this.meta(localId).catch(() => null);
    const path = m?.type === 'playlist' ? `/playlists/${localId}/items` : m?.type === 'collection' ? `/library/collections/${localId}/children` : `/library/metadata/${localId}/children`;
    const res = await this.get(`${path}?X-Plex-Container-Size=1000`);
    return (res.MediaContainer?.Metadata ?? []).map((x) => this.toItem(x));
  }

  private machineId = '';

  private async send(method: string, path: string): Promise<string> {
    const sep = path.includes('?') ? '&' : '?';
    const r = await httpText(`${this.base}${path}${sep}X-Plex-Token=${this.token}`, { method, headers: this.headers() });
    if (!r.ok) throw new Error(tr("Plex : erreur HTTP {0}", [r.status]));
    return r.text;
  }

  private async itemsUri(ids: string[]): Promise<string> {
    if (!this.machineId) this.machineId = (await this.get<{ MediaContainer: { machineIdentifier: string } }>('/identity')).MediaContainer.machineIdentifier;
    return encodeURIComponent(`server://${this.machineId}/com.plexapp.plugins.library/library/metadata/${ids.join(',')}`);
  }

  async playlists(): Promise<PlaylistRef[]> {
    await this.init();
    const res = await this.get('/playlists?smart=0');
    return (res.MediaContainer?.Metadata ?? []).map((m) => ({ id: m.ratingKey, title: m.title, count: m.leafCount, kind: m.playlistType === 'audio' ? 'audio' : m.playlistType === 'video' ? 'video' : undefined }));
  }

  async addToPlaylist(playlistId: string | null, itemIds: string[], name?: string, kind?: 'audio' | 'video'): Promise<string> {
    await this.init();
    const uri = await this.itemsUri(itemIds);
    if (!playlistId) {
      const t = await this.send('POST', `/playlists?type=${kind ?? 'video'}&title=${encodeURIComponent(name || tr("Nouvelle playlist"))}&smart=0&uri=${uri}`);
      return (JSON.parse(t) as PlexContainer).MediaContainer?.Metadata?.[0]?.ratingKey ?? '';
    }
    await this.send('PUT', `/playlists/${playlistId}/items?uri=${uri}`);
    return playlistId;
  }

  async removeFromPlaylist(playlistId: string, entries: PlaylistEntry[]): Promise<void> {
    await this.init();
    for (const e of entries) await this.send('DELETE', `/playlists/${playlistId}/items/${e.entryId ?? e.localId}`);
  }

  async movePlaylistItem(playlistId: string, entries: PlaylistEntry[], from: number, to: number): Promise<void> {
    await this.init();
    const order = [...entries];
    const [moved] = order.splice(from, 1);
    order.splice(to, 0, moved);
    const after = to > 0 ? order[to - 1].entryId : undefined;
    await this.send('PUT', `/playlists/${playlistId}/items/${moved.entryId ?? moved.localId}/move${after ? `?after=${after}` : ''}`);
  }

  async deletePlaylist(playlistId: string): Promise<void> {
    await this.init();
    await this.send('DELETE', `/playlists/${playlistId}`);
  }

  async personWorks(person: { name: string; id?: string }): Promise<PersonInfo | null> {
    await this.init();
    let id = person.id;
    let image: string | undefined;
    if (!id) {
      const res = (await this.get(`/hubs/search?query=${encodeURIComponent(person.name)}&limit=10`).catch(() => null)) as { MediaContainer?: { Hub?: { type?: string; Directory?: { id?: number; tag?: string; thumb?: string }[] }[] } } | null;
      const actor = (res?.MediaContainer?.Hub ?? []).filter((h) => h.type === 'actor' || h.type === 'director').flatMap((h) => h.Directory ?? []).find((d) => d.tag?.toLowerCase() === person.name.toLowerCase());
      if (actor?.id === undefined) return null;
      id = String(actor.id);
      image = actor.thumb;
    }
    const sections = (await this.listLibraries()).filter((l) => l.type === 'movie' || l.type === 'show');
    const lists = await Promise.all(
      sections.map((s) => this.get(`/library/sections/${s.id}/all?actor=${id}`).then((r) => r.MediaContainer?.Metadata ?? []).catch(() => [])),
    );
    const items = lists.flat().sort((a, b) => (b.year ?? 0) - (a.year ?? 0)).map((m) => this.toItem(m));
    return { items, image };
  }

  /** Paroles d'une piste (Plex Pass : fichiers LRC/TXT ou paroles trouvées par Plex) */
  async lyrics(localId: string): Promise<LyricLine[]> {
    await this.init();
    const m = await this.meta(localId).catch(() => null);
    const streams = (m?.Media ?? []).flatMap((x) => x.Part ?? []).flatMap((p) => p.Stream ?? []).filter((x) => x.streamType === 4 && x.key);
    const st = streams.find((x) => x.codec === 'lrc') ?? streams[0];
    if (!st?.key) return [];
    const r = await httpText(`${this.base}${st.key}${st.key.includes('?') ? '&' : '?'}X-Plex-Token=${this.token}`, { headers: { ...this.headers(), Accept: 'text/plain, */*' }, timeoutMs: 15000 });
    return r.ok ? parseLrc(r.text) : [];
  }

  async searchIn(q: string, limit: number, libraryIds: string[]): Promise<MediaItem[]> {
    await this.init();
    const all = await Promise.all(libraryIds.map((id) => this.get(`/hubs/search?query=${encodeURIComponent(q)}&limit=${limit}&sectionId=${encodeURIComponent(id)}`)));
    // Certains serveurs ignorent le filtre : la bibliothèque de chaque titre est revérifiée
    return all
      .flatMap((r) => (r.MediaContainer?.Hub ?? []).flatMap((h) => h.Metadata ?? []))
      .filter((m) => ['movie', 'show', 'episode', 'artist', 'album', 'track'].includes(m.type) && libraryIds.includes(String((m as { librarySectionID?: number | string }).librarySectionID)))
      .map((m) => this.toItem(m));
  }

  async search(q: string, limit = 40): Promise<MediaItem[]> {
    await this.init();
    try {
      const res = await this.get(`/hubs/search?query=${encodeURIComponent(q)}&limit=${limit}`);
      const metas = (res.MediaContainer?.Hub ?? []).flatMap((h) => h.Metadata ?? []);
      return metas.filter((m) => ['movie', 'show', 'episode', 'artist', 'album', 'track', 'collection'].includes(m.type)).map((m) => this.toItem(m));
    } catch {
      const res = await this.get(`/search?query=${encodeURIComponent(q)}`);
      return (res.MediaContainer?.Metadata ?? []).map((m) => this.toItem(m));
    }
  }

  async homeRows(): Promise<HomeRow[]> {
    await this.init();
    const rows: HomeRow[] = [];
    const [deck, recent] = await Promise.all([
      this.get('/library/onDeck?X-Plex-Container-Size=24').catch(() => null),
      this.get('/library/recentlyAdded?X-Plex-Container-Size=30').catch(() => null),
    ]);
    const d = deck?.MediaContainer?.Metadata ?? [];
    if (d.length) rows.push({ id: `${this.source.id}:ondeck`, title: tr("En cours · {0}", [this.source.name]), items: d.map((m) => this.toItem(m)), shape: 'landscape', priority: 0 });
    const r = recent?.MediaContainer?.Metadata ?? [];
    if (r.length) rows.push({ id: `${this.source.id}:recent`, title: tr("Ajouts récents · {0}", [this.source.name]), items: r.map((m) => this.toItem(m)), priority: 5 });
    return rows;
  }

  async setWatched(localId: string, watched: boolean): Promise<void> {
    await this.init();
    await httpText(`${this.base}/:/${watched ? 'scrobble' : 'unscrobble'}?identifier=com.plexapp.plugins.library&key=${localId}&X-Plex-Token=${this.token}`, { headers: this.headers() });
  }

  async localTrailer(localId: string): Promise<string | null> {
    await this.init();
    const m = await this.meta(localId).catch(() => null);
    const k = m?.primaryExtraKey?.match(/\/library\/metadata\/(\d+)/)?.[1];
    return k ?? null;
  }
  async related(localId: string): Promise<MediaItem[]> {
    await this.init();
    const r = await this.get(`/library/metadata/${localId}/similar?count=18`).catch(() => null);
    return (r?.MediaContainer?.Metadata ?? []).map((m) => this.toItem(m));
  }

  async nextEpisode(localId: string): Promise<MediaItem | null> {
    await this.init();
    const m = await this.meta(localId);
    if (m.type !== 'episode' || !m.grandparentRatingKey) return null;
    const all = await this.get(`/library/metadata/${m.grandparentRatingKey}/allLeaves`);
    const eps = all.MediaContainer?.Metadata ?? [];
    const i = eps.findIndex((e) => e.ratingKey === localId);
    return i >= 0 && eps[i + 1] ? this.toItem(eps[i + 1]) : null;
  }

  async getStreamInfo(localId: string, opts: { transcode?: boolean; maxBitrate?: number; cast?: string; convert?: boolean } = {}): Promise<StreamInfo> {
    await this.init();
    const m = await this.meta(localId);
    const media = m.Media?.[0];
    const part = media?.Part?.[0];
    if (!part?.key) throw new Error(tr("Aucun fichier pour cet élément"));
    const isAudio = m.type === 'track';
    const direct = `${this.base}${part.key}${part.key.includes('?') ? '&' : '?'}X-Plex-Token=${this.token}`;
    const tq = new URLSearchParams({
      path: `/library/metadata/${localId}`,
      mediaIndex: '0',
      partIndex: '0',
      protocol: 'hls',
      fastSeek: '1',
      directPlay: '0',
      directStream: '1',
      directStreamAudio: '1',
      videoQuality: '100',
      maxVideoBitrate: String(Math.round((opts.maxBitrate ?? 20_000_000) / 1000)),
      subtitles: 'auto',
      copyts: '1',
      session: this.session,
      'X-Plex-Session-Identifier': this.session,
      'X-Plex-Client-Identifier': deviceId(),
      'X-Plex-Product': 'MediaHub',
      'X-Plex-Platform': 'Chrome',
      'X-Plex-Client-Profile-Extra': 'add-transcode-target(type=videoProfile&context=streaming&protocol=hls&container=mpegts&videoCodec=h264&audioCodec=aac,mp3)',
      'X-Plex-Token': this.token,
    });
    const hls = `${this.base}/video/:/transcode/universal/start.m3u8?${tq}`;
    const streams = part.Stream ?? [];
    const subtitles = streams
      .filter((s) => s.streamType === 3 && s.key)
      .map((s) => ({
        id: String(s.id),
        label: s.extendedDisplayTitle ?? s.displayTitle ?? s.language ?? tr("Sous-titres {0}", [s.id]),
        language: s.languageCode ?? s.language,
        url: `${this.base}${s.key}${s.key!.includes('?') ? '&' : '?'}X-Plex-Token=${this.token}`,
        format: (s.codec === 'srt' ? 'srt' : s.codec === 'ass' || s.codec === 'ssa' ? 'ass' : 'vtt') as 'vtt' | 'srt' | 'ass',
        default: s.selected,
      }));
    const audioTracks = streams
      .filter((s) => s.streamType === 2)
      .map((s) => ({ id: String(s.id), label: s.extendedDisplayTitle ?? s.displayTitle ?? s.language ?? tr("Audio {0}", [s.id]), language: s.languageCode, default: s.selected }));
    // Chromecast : seul un MP4 H.264 / AAC part tel quel, le reste est converti par Plex
    const castOk = /mp4/.test(media?.container ?? '') && media?.videoCodec === 'h264' && /^(aac|mp3)$/.test(media?.audioCodec ?? '') && (media?.audioChannels ?? 2) <= 2;
    const useHls = !!opts.transcode || !!opts.maxBitrate || (!isAudio && (!!opts.convert || (opts.cast === 'chromecast' && !castOk)));
    return {
      kind: useHls ? 'hls' : 'direct',
      url: useHls ? hls : direct,
      duration: m.duration ? Math.round(m.duration / 1000) : undefined,
      subtitles,
      audioTracks,
      qualities: isAudio
        ? []
        : [
            { id: 'original', label: tr("Original (lecture directe)") },
            { id: '20000000', label: '1080p · 20 Mb/s', bitrate: 20_000_000 },
            { id: '8000000', label: '1080p · 8 Mb/s', bitrate: 8_000_000 },
            { id: '4000000', label: '720p · 4 Mb/s', bitrate: 4_000_000 },
            { id: '2000000', label: '480p · 2 Mb/s', bitrate: 2_000_000 },
          ],
      extra: { container: media?.container },
      fallback: !useHls && !isAudio ? { url: hls, kind: 'hls', label: tr("Transcodage Plex") } : undefined,
      chapters: m.Chapter?.map((c) => ({ start: c.startTimeOffset / 1000, title: c.tag ?? '' })),
      segments: m.Marker?.filter((x) => ['intro', 'credits', 'commercial'].includes(x.type)).map((x) => ({ type: x.type === 'intro' ? ('intro' as const) : x.type === 'commercial' ? ('ads' as const) : ('outro' as const), start: x.startTimeOffset / 1000, end: x.endTimeOffset / 1000 })),
      startPosition: m.viewOffset ? m.viewOffset / 1000 : undefined,
      // Vignettes de la barre de lecture (« images d'aperçu » générées par Plex) : une image par instant demandé
      trickplay:
        !isAudio && part.indexes?.includes('sd') && m.duration
          ? { url: `${this.base}/library/parts/${part.id}/indexes/sd/{ms}?X-Plex-Token=${this.token}`, width: 320, height: Math.round(320 / (media?.aspectRatio && media.aspectRatio > 0.5 ? media.aspectRatio : 16 / 9)), cols: 1, rows: 1, interval: 10000, count: Math.ceil(m.duration / 10000) }
          : undefined,
    };
  }

  /** Fichier converti par Plex (H.264/AAC en Matroska) pour un téléchargement plus léger, ou titre illisible tel quel */
  async downloadTranscoded(localId: string, maxBitrate: number): Promise<{ url: string; ext: string; size?: number }> {
    await this.init();
    const height = maxBitrate >= 7_000_000 ? 1080 : maxBitrate >= 3_000_000 ? 720 : maxBitrate >= 1_500_000 ? 480 : 360;
    const session = `mh-dl-${localId}-${Math.random().toString(36).slice(2, 8)}`;
    const q = new URLSearchParams({
      path: `/library/metadata/${localId}`,
      mediaIndex: '0',
      partIndex: '0',
      protocol: 'http',
      fastSeek: '1',
      directPlay: '0',
      directStream: '0',
      directStreamAudio: '0',
      videoQuality: '100',
      maxVideoBitrate: String(Math.round(maxBitrate / 1000)),
      videoResolution: `${Math.round((height * 16) / 9)}x${height}`,
      subtitles: 'none',
      copyts: '1',
      session,
      'X-Plex-Session-Identifier': session,
      'X-Plex-Client-Identifier': deviceId(),
      'X-Plex-Product': 'MediaHub',
      'X-Plex-Platform': 'Chrome',
      'X-Plex-Client-Profile-Extra': 'add-transcode-target(type=videoProfile&context=streaming&protocol=http&container=mkv&videoCodec=h264&audioCodec=aac)',
      'X-Plex-Token': this.token,
    });
    const m = await this.meta(localId).catch(() => null);
    const dur = m?.duration ? m.duration / 1000 : 0;
    return { url: `${this.base}/video/:/transcode/universal/start.mkv?${q}`, ext: 'mkv', size: dur ? Math.round((dur * maxBitrate) / 8) : undefined };
  }

  async reportPlayback(localId: string, state: PlaybackState, position: number, duration: number): Promise<void> {
    await this.init();
    const st = state === 'stop' ? 'stopped' : state === 'pause' ? 'paused' : 'playing';
    await httpText(
      `${this.base}/:/timeline?ratingKey=${localId}&key=/library/metadata/${localId}&state=${st}&time=${Math.round(position * 1000)}&duration=${Math.round(duration * 1000)}&X-Plex-Token=${this.token}`,
      { headers: this.headers() },
    );
  }
}
