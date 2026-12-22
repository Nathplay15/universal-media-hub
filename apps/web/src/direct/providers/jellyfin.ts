import { pkey } from '../../lib/profiles';
import type { SyncApi } from '../../lib/syncplay';
import type { EpisodeProbe } from '../../plugins';
import type { Library, ListOpts, ListResult, MediaItem, Person, StreamInfo, SubtitleTrack } from '@umh/types';
import type { DirectSource } from '../vault';
import { httpText, shortUrl } from '../http';
import { hashStr } from '../util';
import { chromecastProfile, deviceId, deviceName, jellyfinDeviceProfile, normalizeBaseUrl } from '../caps';
import type { DiskSpace, FamilyBox, ItemFixer, SizedItem, AdminSession, CastTarget, DirectProvider, GuideProgram, PersonInfo, HomeRow, LiveTimer, LyricLine, PlaybackState, PlaylistEntry, PlaylistRef } from '../types';
import { averageColor } from '../../lib/blurhash';
import { tr } from '../../i18n';

interface JfStream {
  Index: number;
  Type: string;
  Codec?: string;
  Language?: string;
  DisplayTitle?: string;
  Title?: string;
  IsDefault?: boolean;
  IsForced?: boolean;
  IsExternal?: boolean;
  IsTextSubtitleStream?: boolean;
  DeliveryUrl?: string;
  DeliveryMethod?: string;
  Height?: number;
  Width?: number;
  Channels?: number;
  VideoRange?: string;
}

interface JfMediaSource {
  Id: string;
  Container?: string;
  Bitrate?: number;
  SupportsDirectPlay?: boolean;
  SupportsDirectStream?: boolean;
  SupportsTranscoding?: boolean;
  TranscodingUrl?: string;
  MediaStreams?: JfStream[];
  DefaultAudioStreamIndex?: number;
  DefaultSubtitleStreamIndex?: number;
  RunTimeTicks?: number;
  Size?: number;
}

interface JfItem {
  ImageBlurHashes?: Record<string, Record<string, string>>;
  /** Normalisation du volume (dB, Jellyfin 10.9+) */
  NormalizationGain?: number;
  RemoteTrailers?: { Url?: string; Name?: string }[];
  LocalTrailerCount?: number;
  Trickplay?: Record<string, Record<string, { Width: number; Height: number; TileWidth: number; TileHeight: number; ThumbnailCount: number; Interval: number }>>;
  Id: string;
  Name: string;
  OriginalTitle?: string;
  Type: string;
  MediaType?: string;
  IsFolder?: boolean;
  CollectionType?: string;
  ProductionYear?: number;
  PremiereDate?: string;
  Overview?: string;
  CommunityRating?: number;
  CriticRating?: number;
  OfficialRating?: string;
  Taglines?: string[];
  Genres?: string[];
  ProductionLocations?: string[];
  Studios?: { Name: string }[];
  People?: { Name: string; Id: string; Role?: string; Type?: string; PrimaryImageTag?: string }[];
  RunTimeTicks?: number;
  DateCreated?: string;
  SeriesName?: string;
  SeriesId?: string;
  ProviderIds?: Record<string, string>;
  SeasonId?: string;
  SeasonName?: string;
  ParentIndexNumber?: number;
  IndexNumber?: number;
  ChildCount?: number;
  RecursiveItemCount?: number;
  Album?: string;
  AlbumId?: string;
  AlbumArtist?: string;
  Artists?: string[];
  ChannelNumber?: string;
  MediaSources?: JfMediaSource[];
  MediaStreams?: JfStream[];
  ImageTags?: Record<string, string>;
  BackdropImageTags?: string[];
  ParentBackdropItemId?: string;
  ParentBackdropImageTags?: string[];
  ParentThumbItemId?: string;
  ParentThumbImageTag?: string;
  ParentLogoItemId?: string;
  ParentLogoImageTag?: string;
  SeriesPrimaryImageTag?: string;
  AlbumPrimaryImageTag?: string;
  Chapters?: { StartPositionTicks: number; Name?: string }[];
  PlaylistItemId?: string;
  UserData?: { Played?: boolean; IsFavorite?: boolean; PlaybackPositionTicks?: number; PlayedPercentage?: number; UnplayedItemCount?: number };
}

const FIELDS = [
  'Overview', 'Genres', 'CommunityRating', 'OfficialRating', 'ProductionYear', 'PremiereDate', 'RunTimeTicks', 'DateCreated',
  'SeriesName', 'ParentIndexNumber', 'IndexNumber', 'ImageTags', 'BackdropImageTags', 'ParentBackdropImageTags', 'ChildCount',
  'RecursiveItemCount', 'PrimaryImageAspectRatio', 'MediaSourceCount', 'UserData', 'Path', 'ProviderIds', 'ProductionLocations', 'OriginalTitle',
].join(',');

const DETAIL_FIELDS = `${FIELDS},RemoteTrailers,People,Studios,Taglines,MediaSources,MediaStreams,Chapters,CriticRating,Trickplay`;

const TICKS = 10_000_000;

/**
 * Sessions partagées entre toutes les instances du fournisseur.
 * Jellyfin révoque l'ancien jeton quand un même appareil se reconnecte : il faut donc
 * réutiliser la session existante au lieu de s'authentifier à chaque fois.
 */
interface JfSession {
  token: string;
  userId: string;
}
const SESSION_KEY = pkey('umh_jf_sessions');
const sessions = new Map<string, JfSession>(Object.entries((() => {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY) ?? '{}') as Record<string, JfSession>;
  } catch {
    return {};
  }
})()));
const pendingAuth = new Map<string, Promise<JfSession>>();
function persistSessions(): void {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(Object.fromEntries(sessions)));
  } catch {
    /* stockage plein : la session reste en mémoire */
  }
}

/**
 * Connexion par code (Quick Connect, Jellyfin 10.8+) : l'utilisateur saisit le code affiché dans
 * Jellyfin (Profil → Quick Connect) et l'app reçoit un jeton sans jamais voir le mot de passe.
 */
export async function jellyfinQuickConnect(
  baseUrl: string,
  onCode: (code: string) => void,
  signal: AbortSignal,
): Promise<{ token: string; userId: string; userName: string }> {
  const base = normalizeBaseUrl(baseUrl);
  if (!base) throw new Error(tr("Indique d'abord l'adresse du serveur"));
  const auth = `MediaBrowser Client="MediaHub", Device="${deviceName()}", DeviceId="${deviceId()}", Version="2.0.0"`;
  const headers = { 'X-Emby-Authorization': auth, Authorization: auth };
  const init = await httpText(`${base}/QuickConnect/Initiate`, { method: 'POST', headers, timeoutMs: 10000 });
  if (init.status === 401 || init.status === 403) throw new Error(tr("Quick Connect est désactivé sur ce serveur (Tableau de bord → Général → Activer Quick Connect)"));
  if (!init.ok) throw new Error(tr("Quick Connect indisponible (HTTP {0})", [init.status]));
  const { Secret, Code } = JSON.parse(init.text) as { Secret: string; Code: string };
  onCode(Code);
  const deadline = Date.now() + 5 * 60_000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2000));
    if (signal.aborted) throw new Error(tr("Annulé"));
    const st = await httpText(`${base}/QuickConnect/Connect?Secret=${encodeURIComponent(Secret)}`, { headers, timeoutMs: 8000 }).catch(() => null);
    if (!st?.ok) continue;
    if ((JSON.parse(st.text) as { Authenticated?: boolean }).Authenticated) {
      const res = await httpText(`${base}/Users/AuthenticateWithQuickConnect`, { method: 'POST', headers, body: { Secret }, timeoutMs: 10000 });
      if (!res.ok) throw new Error(tr("Connexion refusée (HTTP {0})", [res.status]));
      const a = JSON.parse(res.text) as { AccessToken: string; User: { Id: string; Name: string } };
      return { token: a.AccessToken, userId: a.User.Id, userName: a.User.Name };
    }
  }
  throw new Error(tr("Code expiré : recommence"));
}

interface JfProgram {
  Id: string;
  ChannelId?: string;
  Name?: string;
  EpisodeTitle?: string;
  StartDate?: string;
  EndDate?: string;
  Overview?: string;
  Genres?: string[];
  IsSeries?: boolean;
  TimerId?: string;
  SeriesTimerId?: string;
}

interface JfTimer {
  Id: string;
  Name?: string;
  ChannelName?: string;
  StartDate?: string;
  EndDate?: string;
  Status?: string;
}

export class JellyfinDirect implements DirectProvider {
  private base = '';
  private token = '';
  private userId = '';
  private ready: Promise<void> | null = null;
  private libTypes = new Map<string, string | undefined>();
  private playSessions = new Map<string, { playSessionId?: string; mediaSourceId?: string; method: string }>();

  constructor(public source: DirectSource) {}

  private get label(): string {
    return this.source.type === 'emby' ? 'Emby' : 'Jellyfin';
  }

  /** Jeton dans l'adresse : Jellyfin 12 refuse l'ancien « api_key » (« ApiKey » est compris depuis longtemps), Emby ne connaît que lui */
  private get keyName(): string {
    return this.source.type === 'emby' ? 'api_key' : 'ApiKey';
  }

  private authHeader(): string {
    const parts = [`Client="MediaHub"`, `Device="${deviceName()}"`, `DeviceId="${deviceId()}"`, `Version="2.0.0"`];
    if (this.token) parts.push(`Token="${this.token}"`);
    return `MediaBrowser ${parts.join(', ')}`;
  }

  private headers(): Record<string, string> {
    const h: Record<string, string> = {
      'X-Emby-Authorization': this.authHeader(),
      Authorization: this.authHeader(),
    };
    if (this.token) h['X-Emby-Token'] = this.token;
    return h;
  }

  /** Requête authentifiée ; sur 401, se reconnecte une fois puis réessaie. */
  private async call(path: string, opts: { method?: string; body?: unknown; timeoutMs?: number } = {}): Promise<string> {
    const send = () => httpText(`${this.base}${path}`, { method: opts.method, headers: { Accept: 'application/json', ...this.headers() }, body: opts.body, timeoutMs: opts.timeoutMs });
    let r = await send();
    if (r.status === 401 && this.source.username) {
      const shared = sessions.get(this.sessionKey());
      if (shared && shared.token !== this.token) {
        // Une autre instance a déjà renouvelé la session : on la reprend
        this.token = shared.token;
        this.userId = shared.userId;
      } else {
        sessions.delete(this.sessionKey());
        persistSessions();
        await this.authenticate();
      }
      r = await send();
    }
    if (!r.ok) {
      if (r.status === 401) throw new Error(tr("{0} : accès refusé. Vérifie tes identifiants dans Réglages → Sources.", [this.label]));
      throw new Error(tr("{0} : erreur HTTP {1} ({2})", [this.label, r.status, shortUrl(`${this.base}${path}`)]));
    }
    return r.text;
  }

  private async get(path: string, timeoutMs?: number): Promise<unknown> {
    const t = await this.call(path, { timeoutMs });
    if (!t) return undefined;
    try {
      return JSON.parse(t) as unknown;
    } catch {
      throw new Error(tr("{0} : réponse inattendue du serveur ({1})", [this.label, shortUrl(`${this.base}${path}`)]));
    }
  }

  private async post(path: string, body?: unknown, method = 'POST'): Promise<void> {
    await this.call(path, { method, body: body ?? {} });
  }

  private sessionKey(): string {
    return `${this.source.id}|${this.base}|${this.source.username ?? ''}|${hashStr(this.source.password ?? '')}`;
  }

  /** Authentification par identifiants, dédupliquée entre instances. */
  private async authenticate(): Promise<void> {
    const key = this.sessionKey();
    let p = pendingAuth.get(key);
    if (!p) {
      p = (async () => {
        this.token = '';
        const res = await httpText(`${this.base}/Users/AuthenticateByName`, {
          method: 'POST',
          headers: { 'X-Emby-Authorization': this.authHeader(), Authorization: this.authHeader() },
          body: { Username: this.source.username, Pw: this.source.password ?? '', Password: this.source.password ?? '' },
          timeoutMs: 15000,
        });
        if (!res.ok) {
          throw new Error(
            res.status === 401
              ? tr("Identifiants refusés : vérifie le nom d'utilisateur et le mot de passe.")
              : tr("Authentification échouée (HTTP {0})", [res.status]),
          );
        }
        const auth = JSON.parse(res.text) as { AccessToken: string; User: { Id: string } };
        const sess = { token: auth.AccessToken, userId: auth.User.Id };
        sessions.set(key, sess);
        persistSessions();
        return sess;
      })().finally(() => pendingAuth.delete(key));
      pendingAuth.set(key, p);
    }
    const sess = await p;
    this.token = sess.token;
    this.userId = sess.userId;
  }

  /** Initialisation unique (mémorisée) : vérification d'accès + authentification. */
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
    this.base = normalizeBaseUrl(this.source.baseUrl);
    if (!this.base) throw new Error(tr("URL du serveur requise (ex : {0})", ['http://192.168.1.10:8096']));

    const pub = await httpText(`${this.base}/System/Info/Public`, { timeoutMs: 10000 }).catch((e: Error) => {
      throw new Error(tr("Serveur injoignable ({0}) : {1}. Vérifie http/https, l'IP, le port (8096 en HTTP, 8920 en HTTPS) et que le téléphone est sur le même réseau.", [this.base, e.message]));
    });
    if (pub.status >= 500 || pub.status === 404) throw new Error(tr("{0} ne ressemble pas à un serveur {1} (HTTP {2})", [this.base, this.label, pub.status]));

    if (this.source.username) {
      const cached = sessions.get(this.sessionKey());
      if (cached) {
        this.token = cached.token;
        this.userId = cached.userId;
        return;
      }
      try {
        await this.authenticate();
        return;
      } catch (e) {
        if (!this.source.token) throw e;
      }
    }

    // Session obtenue par Quick Connect : jeton d'utilisateur + identifiant déjà connus
    const qcUser = this.source.options?.userId as string | undefined;
    if (this.source.token && qcUser) {
      this.token = this.source.token;
      this.userId = qcUser;
      return;
    }

    if (!this.source.token) throw new Error(tr("Renseigne un utilisateur + mot de passe, ou une clé API"));
    this.token = this.source.token;
    const r = await httpText(`${this.base}/System/Info`, { headers: this.headers(), timeoutMs: 10000 });
    if (!r.ok) throw new Error(tr("Clé API refusée (HTTP {0}). Crée-en une dans Tableau de bord → Clés API.", [r.status]));
    // Avec une clé API, il faut choisir un utilisateur : celui demandé, sinon le premier administrateur.
    try {
      const users = (await this.get('/Users')) as { Id: string; Name: string; Policy?: { IsAdministrator?: boolean; IsHidden?: boolean } }[];
      const wanted = (this.source.options?.userName as string | undefined)?.toLowerCase();
      const u = (wanted && users.find((x) => x.Name.toLowerCase() === wanted)) || users.find((x) => x.Policy?.IsAdministrator) || users[0];
      this.userId = u?.Id ?? '';
    } catch {
      this.userId = '';
    }
  }

  private items(): string {
    return this.userId ? `/Users/${this.userId}/Items` : '/Items';
  }

  private uq(): string {
    return this.userId ? `UserId=${this.userId}` : '';
  }

  async quickAudio(localId: string): Promise<{ url: string }> {
    await this.init();
    const q = new URLSearchParams({ UserId: this.userId, DeviceId: deviceId(), Container: 'flac,mp3,aac,m4a|aac,m4a|alac,m4b|aac,ogg,oga,opus,webma,webm|opus,wav', AudioCodec: 'mp3', TranscodingContainer: 'mp3', TranscodingProtocol: 'http', MaxStreamingBitrate: '140000000', [this.keyName]: this.token });
    return { url: `${this.base}/Audio/${localId}/universal?${q}` };
  }

  async syncApi(): Promise<SyncApi> {
    if (this.source.type !== 'jellyfin') throw new Error(tr("Seul un serveur Jellyfin permet de regarder à plusieurs"));
    await this.init();
    return {
      // « ApiKey » : seul nom accepté par Jellyfin 12, compris aussi par les versions précédentes
      socketUrl: `${this.base.replace(/^http/, 'ws')}/socket?ApiKey=${this.token}&deviceId=${encodeURIComponent(deviceId())}`,
      req: async <T>(method: string, path: string, body?: unknown) => {
        const t = await this.call(path, { method, body: body ?? (method === 'POST' ? {} : undefined), timeoutMs: 10000 });
        return (t ? JSON.parse(t) : undefined) as T;
      },
    };
  }

  async episodeProbe(seriesId: string): Promise<EpisodeProbe> {
    await this.init();
    return {
      url: `${this.base}${this.items()}?ParentId=${seriesId}&Recursive=true&IncludeItemTypes=Episode&IsMissing=false&SortBy=ParentIndexNumber,IndexNumber&SortOrder=Descending&Limit=3&EnableUserData=true`,
      headers: { Accept: 'application/json', ...this.headers() },
      idPrefix: `${this.source.id}:`,
      fields: { list: 'Items', id: 'Id', season: 'ParentIndexNumber', episode: 'IndexNumber', title: 'Name', watched: 'UserData.Played' },
    };
  }

  async health() {
    try {
      this.ready = null;
      await this.init();
      const info = (await this.get('/System/Info')) as { ServerName?: string; Version?: string };
      return { ok: true, detail: tr("{0} · v{1}", [info.ServerName ?? this.label, info.Version ?? '?']) };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }

  private mapType(it: JfItem): MediaItem['type'] {
    const m: Record<string, MediaItem['type']> = {
      Movie: 'movie', Series: 'show', Season: 'season', Episode: 'episode', Audio: 'track', AudioBook: 'track',
      TvChannel: 'channel', MusicAlbum: 'album', MusicArtist: 'artist', Playlist: 'playlist', BoxSet: 'collection',
      Folder: 'folder', CollectionFolder: 'folder', UserView: 'folder', PhotoAlbum: 'folder', Video: 'video', MusicVideo: 'video', Trailer: 'video',
    };
    return m[it.Type] ?? (it.IsFolder ? 'folder' : 'video');
  }

  private imgUrl(id: string, kind: string, tag?: string, w = 500): string {
    return `${this.base}/Items/${id}/Images/${kind}?fillWidth=${w}&quality=90${tag ? `&tag=${tag}` : ''}`;
  }

  private toItem(it: JfItem): MediaItem {
    const type = this.mapType(it);
    const tags = it.ImageTags ?? {};
    let poster: string | undefined;
    if (tags.Primary) poster = this.imgUrl(it.Id, 'Primary', tags.Primary, type === 'episode' ? 640 : 400);
    else if (it.SeriesId && it.SeriesPrimaryImageTag) poster = this.imgUrl(it.SeriesId, 'Primary', it.SeriesPrimaryImageTag, 400);
    else if (it.AlbumId && it.AlbumPrimaryImageTag) poster = this.imgUrl(it.AlbumId, 'Primary', it.AlbumPrimaryImageTag, 400);

    let backdrop: string | undefined;
    if (it.BackdropImageTags?.length) backdrop = this.imgUrl(it.Id, 'Backdrop/0', it.BackdropImageTags[0], 1600);
    else if (it.ParentBackdropItemId && it.ParentBackdropImageTags?.length) backdrop = this.imgUrl(it.ParentBackdropItemId, 'Backdrop/0', it.ParentBackdropImageTags[0], 1600);

    let thumb: string | undefined;
    if (type === 'episode' && tags.Primary) thumb = this.imgUrl(it.Id, 'Primary', tags.Primary, 640);
    else if (tags.Thumb) thumb = this.imgUrl(it.Id, 'Thumb', tags.Thumb, 640);
    else if (it.ParentThumbItemId && it.ParentThumbImageTag) thumb = this.imgUrl(it.ParentThumbItemId, 'Thumb', it.ParentThumbImageTag, 640);
    else if (backdrop) thumb = backdrop.replace('fillWidth=1600', 'fillWidth=640');

    let logo: string | undefined;
    if (tags.Logo) logo = this.imgUrl(it.Id, 'Logo', tags.Logo, 600);
    else if (it.ParentLogoItemId && it.ParentLogoImageTag) logo = this.imgUrl(it.ParentLogoItemId, 'Logo', it.ParentLogoImageTag, 600);

    // Couleur moyenne de l'image, fournie par le serveur : la carte n'est jamais grise en attendant l'affiche
    const tintOf = (...l: [string, string | undefined][]) => {
      for (const [k, t] of l) {
        const c = t && averageColor(it.ImageBlurHashes?.[k]?.[t]);
        if (c) return c;
      }
      return undefined;
    };
    const tint = tintOf(['Primary', tags.Primary ?? it.SeriesPrimaryImageTag ?? it.AlbumPrimaryImageTag]);
    const tintWide = type === 'episode' && tags.Primary ? tint : tintOf(['Thumb', tags.Thumb ?? it.ParentThumbImageTag], ['Backdrop', it.BackdropImageTags?.[0] ?? it.ParentBackdropImageTags?.[0]]);

    const ud = it.UserData ?? {};
    const runtime = it.RunTimeTicks ? Math.round(it.RunTimeTicks / TICKS) : undefined;
    const ms = it.MediaSources?.[0];
    const streams = it.MediaStreams ?? ms?.MediaStreams ?? [];
    const v = streams.find((s) => s.Type === 'Video');
    const a = streams.find((s) => s.Type === 'Audio' && s.IsDefault) ?? streams.find((s) => s.Type === 'Audio');
    const people: Person[] | undefined = it.People?.slice(0, 30).map((p) => ({
      id: p.Id,
      name: p.Name,
      role: p.Role || (p.Type === 'Director' ? tr("Réalisation") : p.Type === 'Writer' ? tr("Scénario") : undefined),
      image: p.PrimaryImageTag ? this.imgUrl(p.Id, 'Primary', p.PrimaryImageTag, 240) : undefined,
    }));
    const res = v?.Height ? (v.Height >= 2000 ? '4K' : v.Height >= 1000 ? '1080p' : v.Height >= 700 ? '720p' : `${v.Height}p`) : undefined;

    return {
      id: `${this.source.id}:${it.Id}`,
      provider: this.source.id,
      type,
      title: it.Name,
      originalTitle: it.OriginalTitle && it.OriginalTitle !== it.Name ? it.OriginalTitle : undefined,
      year: it.ProductionYear,
      overview: it.Overview,
      poster,
      backdrop,
      thumb,
      logo,
      duration: runtime,
      genres: it.Genres,
      countries: it.ProductionLocations?.length ? it.ProductionLocations : undefined,
      rating: it.CommunityRating ? Math.round(it.CommunityRating * 10) / 10 : undefined,
      officialRating: it.OfficialRating,
      tagline: it.Taglines?.[0],
      studio: it.Studios?.[0]?.Name,
      people,
      progress: ud.PlayedPercentage ? ud.PlayedPercentage / 100 : undefined,
      watched: ud.Played,
      favorite: ud.IsFavorite,
      unplayedCount: ud.UnplayedItemCount,
      dateAdded: it.DateCreated,
      seriesTitle: it.SeriesName,
      seriesId: it.SeriesId ? `${this.source.id}:${it.SeriesId}` : undefined,
      seasonId: it.SeasonId ? `${this.source.id}:${it.SeasonId}` : undefined,
      seasonNumber: type === 'season' ? it.IndexNumber : it.ParentIndexNumber,
      episodeNumber: type === 'episode' ? it.IndexNumber : undefined,
      album: it.Album,
      albumId: it.AlbumId ? `${this.source.id}:${it.AlbumId}` : undefined,
      artist: it.AlbumArtist ?? it.Artists?.join(', '),
      channelNumber: it.ChannelNumber,
      childCount: it.ChildCount ?? it.RecursiveItemCount,
      isFolder: ['folder', 'collection', 'playlist', 'artist'].includes(type),
      size: ms?.Size,
      mediaInfo: v || a
        ? { resolution: res, videoCodec: v?.Codec?.toUpperCase(), audioCodec: a?.Codec?.toUpperCase(), container: ms?.Container?.toUpperCase(), hdr: !!v?.VideoRange && v.VideoRange !== 'SDR', channels: a?.Channels }
        : undefined,
      extra: { jfType: it.Type, tint, tintWide, episodeCount: it.Type === 'Series' ? it.RecursiveItemCount : undefined, playlistItemId: it.PlaylistItemId, positionTicks: ud.PlaybackPositionTicks, collectionType: it.CollectionType, tmdbId: it.ProviderIds?.Tmdb, imdbId: it.ProviderIds?.Imdb, tvdbId: it.ProviderIds?.Tvdb, trailerUrl: it.RemoteTrailers?.find((t) => t.Url)?.Url, localTrailers: it.LocalTrailerCount || undefined, normGain: typeof it.NormalizationGain === 'number' ? it.NormalizationGain : undefined },
    };
  }

  private libType(ct?: string): Library['type'] {
    const m: Record<string, Library['type']> = { movies: 'movie', tvshows: 'show', music: 'album', livetv: 'channel', boxsets: 'collection', playlists: 'playlist', musicvideos: 'video', homevideos: 'video', books: 'folder', photos: 'folder' };
    return (ct && m[ct]) || 'folder';
  }

  async listLibraries(): Promise<Library[]> {
    await this.init();
    let views: { Name: string; Id: string; CollectionType?: string; ChildCount?: number }[] = [];
    if (this.userId) {
      const r = (await this.get(`/Users/${this.userId}/Views`)) as { Items?: typeof views };
      views = r.Items ?? [];
    } else {
      const f = (await this.get('/Library/VirtualFolders')) as { Name: string; ItemId?: string; CollectionType?: string }[];
      views = f.map((x) => ({ Name: x.Name, Id: x.ItemId ?? x.Name, CollectionType: x.CollectionType }));
    }
    const out: Library[] = [];
    for (const v of views) {
      if (v.CollectionType === 'books' || v.CollectionType === 'photos') continue;
      this.libTypes.set(v.Id, v.CollectionType);
      out.push({ id: v.Id, provider: this.source.id, name: v.Name, type: this.libType(v.CollectionType), itemCount: v.ChildCount });
    }
    return out;
  }

  private includeTypes(collectionType?: string): string | undefined {
    switch (collectionType) {
      case 'movies':
        return 'Movie';
      case 'tvshows':
        return 'Series';
      case 'music':
        return 'MusicAlbum';
      case 'boxsets':
        return 'BoxSet';
      case 'playlists':
        return 'Playlist';
      case 'musicvideos':
        return 'MusicVideo';
      case 'livetv':
        return 'TvChannel';
      default:
        return undefined;
    }
  }

  private listParams(opts: ListOpts): URLSearchParams {
    const sortMap: Record<string, string> = {
      title: 'SortName', dateAdded: 'DateCreated,SortName', rating: 'CommunityRating,SortName', duration: 'Runtime,SortName',
      year: 'ProductionYear,PremiereDate,SortName', random: 'Random',
    };
    const p = new URLSearchParams({
      Fields: FIELDS,
      SortBy: sortMap[opts.sort ?? 'title'] ?? 'SortName',
      SortOrder: opts.order === 'desc' ? 'Descending' : 'Ascending',
      StartIndex: String(opts.offset ?? 0),
      Limit: String(opts.limit ?? 100),
      EnableImageTypes: 'Primary,Backdrop,Thumb,Logo',
      ImageTypeLimit: '1',
    });
    if (opts.filter === 'unwatched') p.set('Filters', 'IsUnplayed');
    if (opts.filter === 'watched') p.set('Filters', 'IsPlayed');
    if (opts.filter === 'favorites') p.set('Filters', 'IsFavorite');
    if (opts.genre) p.set('Genres', opts.genre);
    return p;
  }

  async listItems(libraryId: string, opts: ListOpts = {}): Promise<ListResult> {
    await this.init();
    if (!this.libTypes.size) await this.listLibraries().catch(() => []);
    const ct = this.libTypes.get(libraryId);
    const p = this.listParams(opts);
    p.set('ParentId', libraryId);
    const inc = this.includeTypes(ct);
    if (ct === 'livetv') {
      const r = (await this.get(`/LiveTv/Channels?${this.uq()}&Fields=${FIELDS}&StartIndex=${opts.offset ?? 0}&Limit=${opts.limit ?? 100}&EnableImageTypes=Primary`)) as { Items: JfItem[]; TotalRecordCount: number };
      return { items: (r.Items ?? []).map((i) => this.toItem(i)), total: r.TotalRecordCount ?? 0 };
    }
    if (inc) {
      p.set('Recursive', 'true');
      p.set('IncludeItemTypes', inc);
    }
    const res = (await this.get(`${this.items()}?${p}`)) as { Items: JfItem[]; TotalRecordCount: number };
    return { items: (res.Items ?? []).map((i) => this.toItem(i)), total: res.TotalRecordCount ?? res.Items?.length ?? 0 };
  }

  async genres(libraryId: string): Promise<string[]> {
    await this.init();
    const r = (await this.get(`/Genres?ParentId=${libraryId}&${this.uq()}&SortBy=SortName`)) as { Items?: { Name: string }[] };
    return (r.Items ?? []).map((g) => g.Name);
  }

  private async raw(id: string): Promise<JfItem> {
    return (await this.get(`${this.items()}/${id}?Fields=${DETAIL_FIELDS}`)) as JfItem;
  }

  async getItem(localId: string): Promise<MediaItem | null> {
    await this.init();
    try {
      return this.toItem(await this.raw(localId));
    } catch {
      return null;
    }
  }

  async getChildren(localId: string): Promise<MediaItem[]> {
    await this.init();
    const it = await this.raw(localId);
    let url: string;
    if (it.Type === 'Series') {
      url = `/Shows/${localId}/Seasons?${this.uq()}&Fields=${FIELDS}`;
    } else if (it.Type === 'Season') {
      url = `/Shows/${it.SeriesId}/Episodes?${this.uq()}&SeasonId=${localId}&Fields=${FIELDS}`;
    } else if (it.Type === 'MusicAlbum') {
      url = `${this.items()}?ParentId=${localId}&SortBy=ParentIndexNumber,IndexNumber,SortName&Fields=${FIELDS}`;
    } else if (it.Type === 'MusicArtist') {
      url = `${this.items()}?ArtistIds=${localId}&IncludeItemTypes=MusicAlbum&Recursive=true&SortBy=ProductionYear,SortName&SortOrder=Descending&Fields=${FIELDS}`;
    } else if (it.Type === 'Playlist') {
      url = `/Playlists/${localId}/Items?${this.uq()}&Fields=${FIELDS}`;
    } else {
      url = `${this.items()}?ParentId=${localId}&SortBy=IsFolder,SortName&Fields=${FIELDS}`;
    }
    const res = (await this.get(url)) as { Items?: JfItem[] };
    return (res.Items ?? []).map((i) => this.toItem(i));
  }

  async playlists(): Promise<PlaylistRef[]> {
    await this.init();
    const res = (await this.get(`${this.items()}?IncludeItemTypes=Playlist&Recursive=true&SortBy=SortName&Fields=ChildCount,MediaType`)) as { Items?: JfItem[] };
    return (res.Items ?? []).map((i) => ({ id: i.Id, title: i.Name, count: i.ChildCount, kind: i.MediaType === 'Audio' ? 'audio' : i.MediaType === 'Video' ? 'video' : undefined }));
  }

  async addToPlaylist(playlistId: string | null, itemIds: string[], name?: string, kind?: 'audio' | 'video'): Promise<string> {
    await this.init();
    if (!playlistId) {
      const t = await this.call('/Playlists', { method: 'POST', body: { Name: name || tr("Nouvelle playlist"), Ids: itemIds, UserId: this.userId, MediaType: kind === 'audio' ? 'Audio' : kind === 'video' ? 'Video' : undefined } });
      return (JSON.parse(t) as { Id: string }).Id;
    }
    await this.post(`/Playlists/${playlistId}/Items?Ids=${itemIds.join(',')}&UserId=${this.userId}`);
    return playlistId;
  }

  async removeFromPlaylist(playlistId: string, entries: PlaylistEntry[]): Promise<void> {
    await this.init();
    const ids = entries.map((e) => e.entryId ?? e.localId).join(',');
    await this.post(`/Playlists/${playlistId}/Items?EntryIds=${ids}`, undefined, 'DELETE');
  }

  async movePlaylistItem(playlistId: string, entries: PlaylistEntry[], from: number, to: number): Promise<void> {
    await this.init();
    const e = entries[from];
    await this.post(`/Playlists/${playlistId}/Items/${e.entryId ?? e.localId}/Move/${to}`);
  }

  async deletePlaylist(playlistId: string): Promise<void> {
    await this.init();
    await this.post(`/Items/${playlistId}`, undefined, 'DELETE');
  }

  async searchIn(q: string, limit: number, libraryIds: string[]): Promise<MediaItem[]> {
    return (await Promise.all(libraryIds.map((id) => this.search(q, limit, id)))).flat();
  }

  async search(q: string, limit = 40, parentId?: string): Promise<MediaItem[]> {
    await this.init();
    const p = new URLSearchParams({
      SearchTerm: q,
      Recursive: 'true',
      Limit: String(limit),
      IncludeItemTypes: 'Movie,Series,Episode,MusicAlbum,MusicArtist,Audio,BoxSet,TvChannel',
      Fields: FIELDS,
      EnableImageTypes: 'Primary,Backdrop,Thumb',
    });
    if (parentId) p.set('ParentId', parentId);
    const res = (await this.get(`${this.items()}?${p}`)) as { Items: JfItem[] };
    return (res.Items ?? []).map((i) => this.toItem(i));
  }

  async homeRows(): Promise<HomeRow[]> {
    await this.init();
    if (!this.userId) return [];
    const rows: HomeRow[] = [];
    const name = this.source.name;
    const [resume, nextUp, libs] = await Promise.all([
      this.get(`/Users/${this.userId}/Items/Resume?Limit=24&Fields=${FIELDS}&MediaTypes=Video&EnableImageTypes=Primary,Backdrop,Thumb`).catch(() => null) as Promise<{ Items?: JfItem[] } | null>,
      this.get(`/Shows/NextUp?${this.uq()}&Limit=24&Fields=${FIELDS}&EnableImageTypes=Primary,Backdrop,Thumb`).catch(() => null) as Promise<{ Items?: JfItem[] } | null>,
      this.listLibraries().catch(() => [] as Library[]),
    ]);
    if (resume?.Items?.length) rows.push({ id: `${this.source.id}:resume`, title: tr("Reprendre · {0}", [name]), items: resume.Items.map((i) => this.toItem(i)), shape: 'landscape', priority: 0 });
    if (nextUp?.Items?.length) rows.push({ id: `${this.source.id}:nextup`, title: tr("À suivre"), items: nextUp.Items.map((i) => this.toItem(i)), shape: 'landscape', priority: 1 });
    const latest = await Promise.all(
      libs
        .filter((l) => ['movie', 'show', 'album', 'video'].includes(l.type))
        .slice(0, 8)
        .map(async (l) => {
          try {
            const items = (await this.get(`/Users/${this.userId}/Items/Latest?ParentId=${l.id}&Limit=20&Fields=${FIELDS}&EnableImageTypes=Primary,Backdrop,Thumb,Logo`)) as JfItem[];
            return { id: `${this.source.id}:latest:${l.id}`, title: tr("Ajouts récents · {0}", [l.name]), items: items.map((i) => this.toItem(i)), shape: l.type === 'album' ? 'square' : 'poster', priority: 5 } as HomeRow;
          } catch {
            return null;
          }
        }),
    );
    for (const r of latest) if (r && r.items.length) rows.push(r);
    try {
      const favs = (await this.get(`${this.items()}?Filters=IsFavorite&Recursive=true&IncludeItemTypes=Movie,Series&Limit=24&SortBy=DatePlayed,SortName&SortOrder=Descending&Fields=${FIELDS}`)) as { Items?: JfItem[] };
      if (favs.Items?.length) rows.push({ id: `${this.source.id}:favs`, title: tr("Favoris · {0}", [name]), items: favs.Items.map((i) => this.toItem(i)), priority: 8 });
    } catch {
      /* optionnel */
    }
    return rows;
  }

  async setWatched(localId: string, watched: boolean): Promise<void> {
    await this.init();
    await this.post(`/Users/${this.userId}/PlayedItems/${localId}`, undefined, watched ? 'POST' : 'DELETE');
  }

  async setFavorite(localId: string, favorite: boolean): Promise<void> {
    await this.init();
    await this.post(`/Users/${this.userId}/FavoriteItems/${localId}`, undefined, favorite ? 'POST' : 'DELETE');
  }

  async upcoming(): Promise<(MediaItem & { premiere: string })[]> {
    await this.init();
    const r = (await this.get(`/Shows/Upcoming?${this.uq()}&Limit=60&Fields=${FIELDS}&EnableImageTypes=Primary,Thumb`)) as { Items?: (JfItem & { PremiereDate?: string })[] };
    return (r.Items ?? []).filter((i) => i.PremiereDate).map((i) => ({ ...this.toItem(i), premiere: i.PremiereDate! }));
  }

  async instantMix(localId: string): Promise<MediaItem[]> {
    await this.init();
    const r = (await this.get(`/Items/${localId}/InstantMix?UserId=${this.userId}&Limit=60&Fields=${FIELDS}`)) as { Items?: JfItem[] };
    return (r.Items ?? []).filter((i) => i.Type === 'Audio').map((i) => this.toItem(i));
  }

  async lyrics(localId: string): Promise<LyricLine[]> {
    const r = (await this.get(`/Audio/${localId}/Lyrics`)) as { Lyrics?: { Text?: string; Start?: number }[] };
    return (r.Lyrics ?? []).map((l) => ({ text: l.Text ?? '', start: typeof l.Start === 'number' ? l.Start / 1e7 : undefined }));
  }

  async localTrailer(localId: string): Promise<string | null> {
    await this.init();
    const r = (await this.get(`${this.items()}/${localId}/LocalTrailers`).catch(() => [])) as JfItem[] | { Items?: JfItem[] };
    const list = Array.isArray(r) ? r : (r.Items ?? []);
    return list[0]?.Id ?? null;
  }
  async related(localId: string): Promise<MediaItem[]> {
    await this.init();
    const r = (await this.get(`/Items/${localId}/Similar?${this.uq()}&Limit=18&Fields=${FIELDS}`)) as { Items?: JfItem[] };
    return (r.Items ?? []).map((i) => this.toItem(i));
  }

  async nextEpisode(localId: string): Promise<MediaItem | null> {
    await this.init();
    const it = await this.raw(localId);
    if (it.Type !== 'Episode' || !it.SeriesId) return null;
    const r = (await this.get(`/Shows/${it.SeriesId}/Episodes?${this.uq()}&StartItemId=${localId}&Limit=2&Fields=${FIELDS}`)) as { Items?: JfItem[] };
    const next = r.Items?.[1];
    return next ? this.toItem(next) : null;
  }

  /** Vignettes Jellyfin 10.9+ : la plus petite résolution suffisante pour l'aperçu */
  private trickplay(item: JfItem, localId: string, msId: string, key: string): StreamInfo['trickplay'] {
    const set = item.Trickplay?.[msId] ?? Object.values(item.Trickplay ?? {})[0];
    if (!set) return undefined;
    const widths = Object.keys(set).map(Number).sort((a, b) => a - b);
    const w = widths.find((x) => x >= 240) ?? widths[widths.length - 1];
    const t = set[String(w)];
    if (!t?.ThumbnailCount) return undefined;
    return { url: `${this.base}/Videos/${localId}/Trickplay/${w}/{i}.jpg?MediaSourceId=${msId}&${key}`, width: t.Width, height: t.Height, cols: t.TileWidth, rows: t.TileHeight, interval: t.Interval, count: t.ThumbnailCount };
  }

  async getStreamInfo(localId: string, opts: { transcode?: boolean; maxBitrate?: number; audioIndex?: number; subtitleBurnIndex?: number; native?: boolean; cast?: CastTarget; convert?: boolean; castStart?: number } = {}): Promise<StreamInfo> {
    await this.init();
    // Fiche, infos de lecture et marqueurs d'intro sont demandés en parallèle (démarrage plus rapide)
    const itemP = this.raw(localId);
    const segP = this.get(`/MediaSegments/${localId}?IncludeSegmentTypes=Intro&IncludeSegmentTypes=Outro&IncludeSegmentTypes=Recap&IncludeSegmentTypes=Commercial`, 4000).catch(() => null) as Promise<{ Items?: { Type: string; StartTicks: number; EndTicks: number }[] } | null>;
    const q = new URLSearchParams({ UserId: this.userId, StartTimeTicks: '0', IsPlayback: 'true', AutoOpenLiveStream: 'true' });
    if (opts.maxBitrate) q.set('MaxStreamingBitrate', String(opts.maxBitrate));
    if (opts.audioIndex !== undefined) q.set('AudioStreamIndex', String(opts.audioIndex));
    if (opts.subtitleBurnIndex !== undefined) q.set('SubtitleStreamIndex', String(opts.subtitleBurnIndex));
    const forceTranscode = !!opts.transcode || opts.audioIndex !== undefined || opts.subtitleBurnIndex !== undefined || !!opts.maxBitrate;

    let pb: { MediaSources?: JfMediaSource[]; PlaySessionId?: string; ErrorCode?: string } = {};
    const pbP = this.call(`/Items/${localId}/PlaybackInfo?${q}`, {
        method: 'POST',
        body: {
          DeviceProfile: opts.cast === 'chromecast' || opts.convert ? chromecastProfile(opts.maxBitrate) : jellyfinDeviceProfile(opts.maxBitrate),
          EnableDirectPlay: !forceTranscode,
          EnableDirectStream: !forceTranscode,
          EnableTranscoding: true,
          AllowVideoStreamCopy: !opts.maxBitrate,
          AllowAudioStreamCopy: opts.audioIndex === undefined,
          AudioStreamIndex: opts.audioIndex,
          SubtitleStreamIndex: opts.subtitleBurnIndex,
          MaxStreamingBitrate: opts.maxBitrate,
        },
      });
    const [item, pbText] = await Promise.all([itemP, pbP.catch(() => null)]);
    const isAudio = item.MediaType === 'Audio' || item.Type === 'Audio';
    try {
      pb = pbText ? (JSON.parse(pbText) as typeof pb) : { MediaSources: item.MediaSources };
    } catch {
      pb = { MediaSources: item.MediaSources };
    }
    if (pb.ErrorCode) throw new Error(tr("{0} refuse la lecture : {1}", [this.label, pb.ErrorCode]));
    const ms = pb.MediaSources?.[0] ?? item.MediaSources?.[0];
    if (!ms) throw new Error(tr("Aucune source média pour cet élément"));

    const key = `${this.keyName}=${this.token}`;
    const staticUrl = isAudio
      ? `${this.base}/Audio/${localId}/stream?static=true&MediaSourceId=${ms.Id}&${key}`
      : `${this.base}/Videos/${localId}/stream?static=true&MediaSourceId=${ms.Id}&${key}`;
    const hlsUrl = isAudio
      ? `${this.base}/Audio/${localId}/universal?UserId=${this.userId}&DeviceId=${deviceId()}&MaxStreamingBitrate=320000&Container=mp3&AudioCodec=mp3&TranscodingContainer=mp3&TranscodingProtocol=http&${key}`
      : `${this.base}/Videos/${localId}/master.m3u8?MediaSourceId=${ms.Id}&DeviceId=${deviceId()}&PlaySessionId=${pb.PlaySessionId ?? ''}&VideoCodec=h264&AudioCodec=aac,mp3&MaxAudioChannels=2&TranscodingMaxAudioChannels=2&SegmentContainer=ts&BreakOnNonKeyFrames=true&${opts.maxBitrate ? `VideoBitrate=${opts.maxBitrate}&` : ''}${opts.audioIndex !== undefined ? `AudioStreamIndex=${opts.audioIndex}&` : ''}${key}`;

    let kind: StreamInfo['kind'] = 'direct';
    let url = staticUrl;
    let method = 'DirectPlay';
    if (opts.cast === 'dlna' && opts.convert && !isAudio && item.Type !== 'TvChannel') {
      // Télé DLNA : pas de HLS, mais un flux MPEG-TS continu convient à presque toutes. Se déplacer = le redemander plus loin.
      const q2 = new URLSearchParams({ MediaSourceId: ms.Id, DeviceId: deviceId(), PlaySessionId: pb.PlaySessionId ?? '', VideoCodec: 'h264', AudioCodec: 'ac3', VideoBitrate: String(Math.min(opts.maxBitrate ?? 12_000_000, 12_000_000)), AudioBitrate: '384000', MaxWidth: '1920', MaxVideoBitDepth: '8', MaxAudioChannels: '6', StartTimeTicks: String(Math.round((opts.castStart ?? 0) * TICKS)), CopyTimestamps: 'false' });
      if (opts.audioIndex !== undefined) q2.set('AudioStreamIndex', String(opts.audioIndex));
      if (opts.subtitleBurnIndex !== undefined) {
        q2.set('SubtitleStreamIndex', String(opts.subtitleBurnIndex));
        q2.set('SubtitleMethod', 'Encode');
      }
      url = `${this.base}/Videos/${localId}/stream.ts?${q2}&${key}`;
      method = 'Transcode';
    } else if (opts.native && !forceTranscode && !isAudio && item.Type !== 'TvChannel') {
      // ExoPlayer + FFmpeg lisent le fichier tel quel : pas de transcodage
    } else if (ms.TranscodingUrl && (forceTranscode || !ms.SupportsDirectPlay)) {
      url = `${this.base}${ms.TranscodingUrl}${/api_?key=/i.test(ms.TranscodingUrl) ? '' : `&${key}`}`;
      kind = /\.m3u8/i.test(ms.TranscodingUrl) ? 'hls' : 'direct';
      method = 'Transcode';
    } else if (forceTranscode) {
      url = hlsUrl;
      kind = isAudio ? 'direct' : 'hls';
      method = 'Transcode';
    }
    this.playSessions.set(localId, { playSessionId: pb.PlaySessionId, mediaSourceId: ms.Id, method });

    const streams = ms.MediaStreams ?? item.MediaStreams ?? [];
    let embedded = 0;
    const subtitles: SubtitleTrack[] = streams
      .filter((s) => s.Type === 'Subtitle')
      .map((s) => {
        const text = s.IsTextSubtitleStream !== false;
        const ordinal = s.IsExternal ? undefined : embedded++;
        return {
          ordinal,
          id: String(s.Index),
          label: `${s.DisplayTitle ?? s.Title ?? s.Language ?? tr("Piste {0}", [s.Index])}${s.IsForced ? tr(" (forcés)") : ''}${text ? '' : tr(" · incrustés")}`,
          language: s.Language,
          url: text
            ? `${this.base}/Videos/${localId}/${ms.Id}/Subtitles/${s.Index}/0/Stream.vtt?${key}`
            : `burn:${s.Index}`,
          format: 'vtt' as const,
          default: opts.subtitleBurnIndex !== undefined ? s.Index === opts.subtitleBurnIndex : s.Index === ms.DefaultSubtitleStreamIndex,
        };
      });
    const audioTracks = streams
      .filter((s) => s.Type === 'Audio')
      .map((s) => ({
        id: String(s.Index),
        label: s.DisplayTitle ?? s.Title ?? s.Language ?? tr("Audio {0}", [s.Index]),
        language: s.Language,
        default: opts.audioIndex !== undefined ? s.Index === opts.audioIndex : s.Index === ms.DefaultAudioStreamIndex,
      }));

    const seg = await segP;
    const segments: StreamInfo['segments'] = seg?.Items
      ?.filter((s) => ['Intro', 'Outro', 'Recap', 'Commercial'].includes(s.Type))
      .map((s) => ({ type: s.Type === 'Commercial' ? ('ads' as const) : (s.Type.toLowerCase() as 'intro' | 'outro' | 'recap'), start: s.StartTicks / TICKS, end: s.EndTicks / TICKS }));

    const isLive = item.Type === 'TvChannel';
    return {
      kind,
      url,
      mimeType: kind === 'hls' ? 'application/vnd.apple.mpegurl' : opts.cast === 'dlna' && opts.convert && !isAudio ? 'video/mp2t' : undefined,
      duration: item.RunTimeTicks ? Math.round(item.RunTimeTicks / TICKS) : undefined,
      subtitles,
      audioTracks,
      qualities: isAudio || isLive
        ? []
        : [
            { id: 'original', label: method === 'DirectPlay' ? tr("Original (lecture directe)") : 'Original' },
            { id: '20000000', label: '1080p · 20 Mb/s', bitrate: 20_000_000, height: 1080 },
            { id: '10000000', label: '1080p · 10 Mb/s', bitrate: 10_000_000, height: 1080 },
            { id: '4000000', label: '720p · 4 Mb/s', bitrate: 4_000_000, height: 720 },
            { id: '1500000', label: '480p · 1,5 Mb/s', bitrate: 1_500_000, height: 480 },
            { id: '720000', label: '360p · 720 kb/s', bitrate: 720_000, height: 360 },
          ],
      fallback: kind === 'direct' && !isAudio ? { url: hlsUrl, kind: 'hls', label: tr("Transcodage HLS") } : undefined,
      chapters: item.Chapters?.map((c) => ({ start: c.StartPositionTicks / TICKS, title: c.Name ?? '' })).filter((c, i) => i > 0 || c.start > 0 || (item.Chapters?.length ?? 0) > 1),
      segments,
      startPosition: item.UserData?.PlaybackPositionTicks ? item.UserData.PlaybackPositionTicks / TICKS : undefined,
      isLive,
      trickplay: this.trickplay(item, localId, ms.Id, key),
      extra: { playMethod: method, container: ms.Container, ...(opts.cast === 'dlna' && opts.convert && method === 'Transcode' && kind === 'direct' ? { castOffset: opts.castStart ?? 0 } : {}) },
    };
  }

  async personWorks(person: { name: string; id?: string }): Promise<PersonInfo | null> {
    await this.init();
    let id = person.id;
    if (!id) {
      const r = (await this.get(`/Persons?${this.uq()}&searchTerm=${encodeURIComponent(person.name)}&Limit=5`)) as { Items?: JfItem[] };
      id = (r.Items ?? []).find((x) => x.Name?.toLowerCase() === person.name.toLowerCase())?.Id;
      if (!id) return null;
    }
    const [info, works] = await Promise.all([
      (this.get(`${this.items()}/${id}`) as Promise<JfItem & { PremiereDate?: string; ProductionLocations?: string[] }>).catch(() => null),
      this.get(`${this.items()}?PersonIds=${id}&Recursive=true&IncludeItemTypes=Movie,Series&SortBy=ProductionYear,SortName&SortOrder=Descending&Fields=${FIELDS}&Limit=200`) as Promise<{ Items?: JfItem[] }>,
    ]);
    return {
      items: (works.Items ?? []).map((i) => this.toItem(i)),
      bio: info?.Overview,
      image: info?.ImageTags?.Primary ? this.imgUrl(id, 'Primary', info.ImageTags.Primary, 500) : undefined,
      born: info?.PremiereDate,
      place: info?.ProductionLocations?.[0],
    };
  }

  async guide(channels: string[], from: number, to: number): Promise<Record<string, GuideProgram[]>> {
    await this.init();
    const out: Record<string, GuideProgram[]> = {};
    for (let i = 0; i < channels.length; i += 60) {
      const ids = channels.slice(i, i + 60);
      const q = new URLSearchParams({ UserId: this.userId, ChannelIds: ids.join(','), MinEndDate: new Date(from).toISOString(), MaxStartDate: new Date(to).toISOString(), Fields: 'Overview', EnableImages: 'false', EnableUserData: 'false', SortBy: 'StartDate' });
      const r = (await this.get(`/LiveTv/Programs?${q}`)) as { Items?: JfProgram[] };
      for (const p of r.Items ?? []) {
        if (!p.ChannelId || !p.StartDate || !p.EndDate) continue;
        (out[p.ChannelId] ??= []).push({
          id: p.Id,
          channel: p.ChannelId,
          title: p.Name ?? '',
          episodeTitle: p.EpisodeTitle,
          start: Date.parse(p.StartDate),
          stop: Date.parse(p.EndDate),
          desc: p.Overview,
          category: p.Genres?.[0],
          isSeries: p.IsSeries,
          timerId: p.TimerId,
          seriesTimerId: p.SeriesTimerId,
        });
      }
    }
    return out;
  }

  /* ---------------------------------------------------- Administration */

  async isAdmin(): Promise<boolean> {
    await this.init();
    if (this.source.token && !this.source.username) return true;
    try {
      const u = (await this.get(`/Users/${this.userId}`)) as { Policy?: { IsAdministrator?: boolean } };
      return !!u.Policy?.IsAdministrator;
    } catch {
      return false;
    }
  }

  async adminSessions(): Promise<AdminSession[]> {
    await this.init();
    type S = { Id: string; UserName?: string; Client?: string; DeviceName?: string; SupportsRemoteControl?: boolean; PlayState?: { PositionTicks?: number; IsPaused?: boolean; PlayMethod?: string }; NowPlayingItem?: { Name?: string; SeriesName?: string; RunTimeTicks?: number } };
    const list = ((await this.get('/Sessions?ActiveWithinSeconds=960')) as S[]) ?? [];
    return list
      .filter((x) => x.UserName || x.NowPlayingItem)
      .map((x) => ({
        id: x.Id,
        user: x.UserName ?? '',
        client: x.Client ?? '',
        device: x.DeviceName ?? '',
        title: x.NowPlayingItem ? (x.NowPlayingItem.SeriesName ? `${x.NowPlayingItem.SeriesName} · ${x.NowPlayingItem.Name ?? ''}` : x.NowPlayingItem.Name) : undefined,
        paused: x.PlayState?.IsPaused,
        position: x.PlayState?.PositionTicks ? x.PlayState.PositionTicks / 1e7 : undefined,
        duration: x.NowPlayingItem?.RunTimeTicks ? x.NowPlayingItem.RunTimeTicks / 1e7 : undefined,
        transcoding: x.PlayState?.PlayMethod === 'Transcode',
        canStop: !!x.NowPlayingItem && x.SupportsRemoteControl !== false,
      }))
      .sort((a, b) => Number(!!b.title) - Number(!!a.title));
  }

  async adminStop(sessionId: string): Promise<void> {
    await this.init();
    await this.post(`/Sessions/${sessionId}/Playing/Stop`);
  }

  async adminMessage(sessionId: string, text: string): Promise<void> {
    await this.init();
    await this.post(`/Sessions/${sessionId}/Message`, { Header: 'Media Hub', Text: text, TimeoutMs: 10000 });
  }

  async adminScan(): Promise<void> {
    await this.init();
    await this.post('/Library/Refresh');
  }

  fixer(): ItemFixer {
    const json = async (path: string, body: unknown) => {
      await this.init();
      return JSON.parse((await this.call(path, { method: 'POST', body, timeoutMs: 40000 })) || 'null') as unknown;
    };
    return {
      identify: async (id, kind, name, year) => {
        type Hit = { Name?: string; ProductionYear?: number; ImageUrl?: string; Overview?: string };
        const r = (await json(`/Items/RemoteSearch/${kind === 'movie' ? 'Movie' : 'Series'}`, { ItemId: id, SearchInfo: { Name: name, Year: year, ProviderIds: {} } })) as Hit[] | null;
        return (r ?? []).map((h) => ({ name: h.Name ?? '?', year: h.ProductionYear, image: h.ImageUrl, overview: h.Overview, raw: h }));
      },
      apply: async (id, hit) => this.post(`/Items/RemoteSearch/Apply/${id}?ReplaceAllImages=true`, hit.raw),
      images: async (id) => {
        await this.init();
        const r = (await this.get(`/Items/${id}/RemoteImages?type=Primary&limit=60&includeAllLanguages=true`, 30000)) as { Images?: { Url: string; ThumbnailUrl?: string; Language?: string }[] };
        return (r?.Images ?? []).map((i) => ({ url: i.Url, thumb: i.ThumbnailUrl || i.Url, lang: i.Language }));
      },
      setImage: async (id, url) => this.post(`/Items/${id}/RemoteImages/Download?type=Primary&imageUrl=${encodeURIComponent(url)}`),
      rename: async (id, title, year) => {
        // Le serveur remplace toute la fiche : on renvoie la fiche complète avec le champ corrigé et verrouillé
        const full = (await this.get(`/Users/${this.userId}/Items/${id}`)) as Record<string, unknown> & { LockedFields?: string[] };
        await this.post(`/Items/${id}`, { ...full, Name: title, ProductionYear: year ?? full.ProductionYear, LockedFields: [...new Set([...(full.LockedFields ?? []), 'Name'])] });
      },
      refresh: async (id) => this.post(`/Items/${id}/Refresh?metadataRefreshMode=FullRefresh&imageRefreshMode=FullRefresh&replaceAllMetadata=true&replaceAllImages=false`),
    };
  }

  /** Jellyfin 10.11 et plus (les versions d'avant ne donnent pas l'espace disque) */
  async disks(): Promise<DiskSpace[]> {
    await this.init();
    type F = { Path?: string; FreeSpace?: number; UsedSpace?: number };
    const r = (await this.get('/System/Info/Storage', 10000).catch(() => null)) as { ProgramDataFolder?: F; Libraries?: { Folders?: F[] }[] } | null;
    const all = [r?.ProgramDataFolder, ...(r?.Libraries ?? []).flatMap((l) => l.Folders ?? [])].filter((f): f is F => !!f && (f.FreeSpace ?? -1) >= 0 && (f.UsedSpace ?? 0) > 0);
    // Plusieurs dossiers sur le même disque : une seule ligne
    const seen = new Map<string, DiskSpace>();
    for (const f of all) seen.set(`${f.FreeSpace}|${f.UsedSpace}`, seen.get(`${f.FreeSpace}|${f.UsedSpace}`) ?? { path: f.Path ?? '', free: f.FreeSpace!, total: f.FreeSpace! + f.UsedSpace! });
    return [...seen.values()];
  }

  async unwatchedSizes(onPage?: (done: number) => void): Promise<SizedItem[]> {
    await this.init();
    const out: SizedItem[] = [];
    const series = new Map<string, SizedItem>();
    for (let start = 0; start < 20000; start += 500) {
      const r = (await this.get(`/Users/${this.userId}/Items?Recursive=true&IncludeItemTypes=Movie,Episode&IsPlayed=false&IsMissing=false&Fields=MediaSources,DateCreated&EnableTotalRecordCount=false&SortBy=SortName&StartIndex=${start}&Limit=500`, 60000)) as { Items?: JfItem[] };
      const items = r.Items ?? [];
      for (const it of items) {
        const bytes = Math.max(0, ...(it.MediaSources ?? []).map((m) => (m as { Size?: number }).Size ?? 0));
        if (!bytes || it.UserData?.PlaybackPositionTicks) continue;
        const item = this.toItem(it);
        if (item.type !== 'episode' || !item.seriesId) {
          out.push({ item, bytes, addedAt: (it as { DateCreated?: string }).DateCreated });
          continue;
        }
        const s = series.get(item.seriesId);
        if (s) {
          s.bytes += bytes;
          s.count!++;
        } else series.set(item.seriesId, { item: { id: item.seriesId, provider: item.provider, type: 'show', title: item.seriesTitle ?? item.title, poster: it.SeriesId && it.SeriesPrimaryImageTag ? this.imgUrl(it.SeriesId, 'Primary', it.SeriesPrimaryImageTag, 400) : undefined }, bytes, count: 1 });
      }
      onPage?.(start + items.length);
      if (items.length < 500) break;
    }
    return [...out, ...series.values()].sort((a, b) => b.bytes - a.bytes);
  }

  familyBox(): FamilyBox {
    const path = () => `/DisplayPreferences/mediahub-family?userId=${this.userId}&client=mediahub`;
    type Prefs = Record<string, unknown> & { CustomPrefs?: Record<string, string | null> };
    const load = async () => {
      await this.init();
      return ((await this.get(path(), 8000)) as Prefs) ?? {};
    };
    return {
      read: async () => Object.fromEntries(Object.entries((await load()).CustomPrefs ?? {}).filter((e): e is [string, string] => typeof e[1] === 'string')),
      write: async (key, value) => {
        const p = await load();
        await this.post(path(), { ...p, CustomPrefs: { ...(p.CustomPrefs ?? {}), [key]: value } });
      },
    };
  }

  async recordings(): Promise<MediaItem[]> {
    await this.init();
    const r = (await this.get(`/LiveTv/Recordings?${this.uq()}&Fields=${FIELDS}&EnableImages=true&Limit=200`)) as { Items?: JfItem[] };
    return (r.Items ?? []).map((i) => this.toItem(i));
  }

  async timers(): Promise<LiveTimer[]> {
    await this.init();
    const [t, st] = await Promise.all([
      this.get('/LiveTv/Timers') as Promise<{ Items?: JfTimer[] }>,
      (this.get('/LiveTv/SeriesTimers') as Promise<{ Items?: JfTimer[] }>).catch(() => ({ Items: [] as JfTimer[] })),
    ]);
    const now = Date.now();
    return [
      ...(st.Items ?? []).map((x) => ({ id: x.Id, title: x.Name ?? '', channelName: x.ChannelName, start: x.StartDate ? Date.parse(x.StartDate) : 0, stop: x.EndDate ? Date.parse(x.EndDate) : 0, series: true })),
      ...(t.Items ?? [])
        .map((x) => ({ id: x.Id, title: x.Name ?? '', channelName: x.ChannelName, start: Date.parse(x.StartDate ?? ''), stop: Date.parse(x.EndDate ?? ''), status: x.Status }))
        .filter((x) => !x.stop || x.stop > now)
        .sort((a, b) => a.start - b.start),
    ];
  }

  async record(programId: string, series: boolean): Promise<void> {
    await this.init();
    const defaults = await this.get(`/LiveTv/Timers/Defaults?programId=${encodeURIComponent(programId)}`);
    await this.post(series ? '/LiveTv/SeriesTimers' : '/LiveTv/Timers', defaults);
  }

  async cancelTimer(id: string, series: boolean): Promise<void> {
    await this.init();
    await this.post(`/LiveTv/${series ? 'SeriesTimers' : 'Timers'}/${id}`, undefined, 'DELETE');
  }

  async downloadTranscoded(localId: string, maxBitrate: number): Promise<{ url: string; ext: string; size?: number }> {
    await this.init();
    const item = await this.raw(localId);
    const ms = item.MediaSources?.[0];
    if (!ms) throw new Error(tr("Aucune source média pour cet élément"));
    const height = maxBitrate >= 7_000_000 ? 1080 : maxBitrate >= 3_000_000 ? 720 : 480;
    const audio = 192_000;
    const video = Math.max(300_000, maxBitrate - audio);
    const q = new URLSearchParams({
      MediaSourceId: ms.Id,
      Static: 'false',
      Container: 'ts',
      VideoCodec: 'h264',
      AudioCodec: 'aac',
      MaxAudioChannels: '2',
      VideoBitrate: String(video),
      AudioBitrate: String(audio),
      MaxHeight: String(height),
      MaxWidth: String(Math.round((height * 16) / 9)),
      DeviceId: `${deviceId()}-dl-${localId.slice(-6)}`,
      [this.keyName]: this.token,
    });
    if (ms.DefaultAudioStreamIndex !== undefined && ms.DefaultAudioStreamIndex !== null) q.set('AudioStreamIndex', String(ms.DefaultAudioStreamIndex));
    const dur = item.RunTimeTicks ? item.RunTimeTicks / TICKS : 0;
    return { url: `${this.base}/Videos/${localId}/stream.ts?${q}`, ext: 'ts', size: dur ? Math.round((dur * maxBitrate) / 8) : undefined };
  }

  async reportPlayback(localId: string, state: PlaybackState, position: number, _duration: number, ctx?: Record<string, unknown>): Promise<void> {
    await this.init();
    const s = this.playSessions.get(localId);
    const body = {
      ItemId: localId,
      MediaSourceId: s?.mediaSourceId,
      PlaySessionId: s?.playSessionId,
      PositionTicks: Math.round(position * TICKS),
      IsPaused: state === 'pause' || !!ctx?.paused,
      PlayMethod: s?.method ?? 'DirectPlay',
      CanSeek: true,
      EventName: state === 'pause' ? 'Pause' : 'TimeUpdate',
    };
    const path = state === 'start' ? '/Sessions/Playing' : state === 'stop' ? '/Sessions/Playing/Stopped' : '/Sessions/Playing/Progress';
    await this.post(path, body);
    if (state === 'stop' && s?.playSessionId && s.method === 'Transcode') {
      await httpText(`${this.base}/Videos/ActiveEncodings?DeviceId=${deviceId()}&PlaySessionId=${s.playSessionId}`, { method: 'DELETE', headers: this.headers() }).catch(() => undefined);
    }
  }
}
