import type { Library, ListResult, MediaItem, StreamInfo } from '@umh/types';
import type { DirectSource } from '../vault';
import type { DirectProvider, HealthResult } from '../types';
import { httpText, shortUrl } from '../http';
import { normalizeBaseUrl } from '../caps';
import { tr, langCode as lang } from '../../i18n';

/**
 * Jellyseerr / Overseerr : découverte (TMDB), demandes d'ajout et suivi.
 * Ce n'est pas une source de lecture : elle n'expose aucune bibliothèque, seulement la page « Demandes ».
 */

export type SeerrMediaType = 'movie' | 'tv';

/** Statut d'un média côté Jellyseerr (MediaStatus) */
export const MEDIA_STATUS = { UNKNOWN: 1, PENDING: 2, PROCESSING: 3, PARTIAL: 4, AVAILABLE: 5, BLACKLISTED: 6, DELETED: 7 } as const;
/** Statut d'une demande (MediaRequestStatus) */
export const REQUEST_STATUS = { PENDING: 1, APPROVED: 2, DECLINED: 3, FAILED: 4, COMPLETED: 5 } as const;

export interface SeerrResult {
  id: number;
  mediaType: SeerrMediaType | 'person';
  title: string;
  year?: number;
  overview?: string;
  poster?: string;
  backdrop?: string;
  rating?: number;
  status?: number;
}

export interface SeerrProvider {
  name: string;
  logo?: string;
}

export interface SeerrSeason {
  seasonNumber: number;
  name: string;
  episodeCount: number;
  status?: number;
}

export interface SeerrDetails extends SeerrResult {
  mediaType: SeerrMediaType;
  tagline?: string;
  genres: string[];
  runtime?: number;
  seasons: SeerrSeason[];
  /** Plateformes d'abonnement (Netflix, Prime Video…) pour le pays de l'appareil */
  streaming: SeerrProvider[];
  /** Location / achat */
  rentBuy: SeerrProvider[];
  watchLink?: string;
  /** Demandes existantes (même si le média n'est pas encore disponible) */
  requested: boolean;
}

export interface SeerrRequest {
  id: number;
  status: number;
  mediaStatus: number;
  mediaType: SeerrMediaType;
  tmdbId: number;
  createdAt: string;
  requestedBy?: string;
  seasons: number[];
  /** Rempli après coup avec les détails TMDB */
  title?: string;
  poster?: string;
  year?: number;
}

const IMG = 'https://image.tmdb.org/t/p/';
const img = (path: string | null | undefined, size: string): string | undefined => (path ? `${IMG}${size}${path}` : undefined);

interface RawResult {
  id: number;
  mediaType?: string;
  title?: string;
  name?: string;
  originalTitle?: string;
  releaseDate?: string;
  firstAirDate?: string;
  overview?: string;
  posterPath?: string | null;
  backdropPath?: string | null;
  profilePath?: string | null;
  voteAverage?: number;
  mediaInfo?: { status?: number; requests?: unknown[]; seasons?: { seasonNumber: number; status: number }[] };
}

function mapResult(r: RawResult, fallbackType?: SeerrMediaType): SeerrResult {
  const date = r.releaseDate || r.firstAirDate;
  return {
    id: r.id,
    mediaType: (r.mediaType as SeerrResult['mediaType']) ?? fallbackType ?? 'movie',
    title: r.title ?? r.name ?? r.originalTitle ?? '?',
    year: date ? parseInt(date.slice(0, 4), 10) || undefined : undefined,
    overview: r.overview || undefined,
    poster: img(r.posterPath ?? r.profilePath, 'w342'),
    backdrop: img(r.backdropPath, 'w1280'),
    rating: r.voteAverage || undefined,
    status: r.mediaInfo?.status,
  };
}

function region(): string {
  const lang = navigator.language || 'fr-FR';
  const m = /[-_]([A-Za-z]{2})$/.exec(lang);
  return (m?.[1] ?? (lang.startsWith('fr') ? 'FR' : 'US')).toUpperCase();
}

/** Sessions ouvertes par identifiant + mot de passe (cookie connect.sid), par source */
const sessions = new Map<string, Promise<string>>();

export class SeerrClient {
  readonly base: string;

  constructor(readonly source: DirectSource) {
    this.base = normalizeBaseUrl(source.baseUrl);
  }

  /** Connexion avec le compte de l'utilisateur (Jellyfin/Emby, puis compte local Seerr) */
  private login(): Promise<string> {
    let p = sessions.get(this.source.id);
    if (!p) {
      p = (async () => {
        const creds = { username: this.source.username ?? '', password: this.source.password ?? '' };
        let last = 0;
        for (const [path, body] of [
          ['/auth/jellyfin', creds],
          ['/auth/local', { email: creds.username, password: creds.password }],
        ] as const) {
          const r = await httpText(`${this.base}/api/v1${path}`, { method: 'POST', body, headers: { Accept: 'application/json' }, timeoutMs: 20000 });
          last = r.status;
          if (r.ok) {
            const raw = Object.entries(r.headers).find(([k]) => k.toLowerCase() === 'set-cookie')?.[1] ?? '';
            return /connect\.sid=[^;,\s]+/.exec(raw)?.[0] ?? '';
          }
        }
        throw new Error(last === 401 || last === 403 ? tr("Identifiant ou mot de passe incorrect") : tr("Jellyseerr : {0}", [`HTTP ${last}`]));
      })();
      sessions.set(this.source.id, p);
      p.catch(() => sessions.delete(this.source.id));
    }
    return p;
  }

  private async authHeaders(): Promise<Record<string, string>> {
    if (this.source.token) return { 'X-Api-Key': this.source.token };
    const cookie = await this.login();
    return cookie ? { Cookie: cookie } : {};
  }

  private async req<T>(path: string, method = 'GET', body?: unknown, retry = true): Promise<T> {
    if (!this.base) throw new Error(tr("Adresse Jellyseerr manquante"));
    const url = `${this.base}/api/v1${path}`;
    const r = await httpText(url, {
      method,
      body,
      headers: { Accept: 'application/json', ...(await this.authHeaders()) },
      timeoutMs: 20000,
    });
    // Session expirée : se reconnecter une fois
    if (r.status === 401 && !this.source.token && retry) {
      sessions.delete(this.source.id);
      return this.req<T>(path, method, body, false);
    }
    if (r.status === 401 || r.status === 403) {
      let msg = '';
      try { msg = (JSON.parse(r.text) as { message?: string }).message ?? ''; } catch { /* rien */ }
      throw new Error(msg && r.status === 403 ? tr("Jellyseerr : {0}", [msg]) : tr("Jellyseerr : clé API refusée (Paramètres → Général → Clé API)"));
    }
    if (!r.ok) {
      let msg = '';
      try { msg = (JSON.parse(r.text) as { message?: string }).message ?? ''; } catch { /* rien */ }
      throw new Error(tr("Jellyseerr : {0} ({1})", [msg || `erreur HTTP ${r.status}`, shortUrl(url)]));
    }
    return (r.text ? JSON.parse(r.text) : undefined) as T;
  }

  async me(): Promise<{ id: number; displayName?: string; username?: string; email?: string }> {
    return this.req('/auth/me');
  }

  async discover(kind: 'trending' | 'movies' | 'tv' | 'upcoming-movies' | 'upcoming-tv', page = 1): Promise<SeerrResult[]> {
    const path = { trending: '/discover/trending', movies: '/discover/movies', tv: '/discover/tv', 'upcoming-movies': '/discover/movies/upcoming', 'upcoming-tv': '/discover/tv/upcoming' }[kind];
    const type: SeerrMediaType | undefined = kind === 'movies' || kind === 'upcoming-movies' ? 'movie' : kind === 'tv' || kind === 'upcoming-tv' ? 'tv' : undefined;
    const r = await this.req<{ results: RawResult[] }>(`${path}?page=${page}&language=${encodeURIComponent(lang)}`);
    return r.results.map((x) => mapResult(x, type)).filter((x) => x.mediaType !== 'person');
  }

  async search(q: string, page = 1): Promise<SeerrResult[]> {
    // Jellyseerr refuse certains caractères non encodés (apostrophes, etc.)
    const query = encodeURIComponent(q).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
    const r = await this.req<{ results: RawResult[] }>(`/search?query=${query}&page=${page}&language=${encodeURIComponent(lang)}`);
    return r.results.map((x) => mapResult(x)).filter((x) => x.mediaType !== 'person');
  }

  async details(type: SeerrMediaType, id: number): Promise<SeerrDetails> {
    const r = await this.req<RawResult & {
      tagline?: string;
      genres?: { name: string }[];
      runtime?: number;
      episodeRunTime?: number[];
      seasons?: { seasonNumber: number; name: string; episodeCount: number }[];
      watchProviders?: { iso_3166_1: string; link?: string; flatrate?: { name: string; logoPath?: string }[]; rent?: { name: string; logoPath?: string }[]; buy?: { name: string; logoPath?: string }[] }[];
    }>(`/${type}/${id}?language=${encodeURIComponent(lang)}`);
    const base = mapResult(r, type);
    const reg = region();
    const wp = r.watchProviders?.find((w) => w.iso_3166_1 === reg) ?? r.watchProviders?.find((w) => w.iso_3166_1 === 'FR');
    const prov = (l?: { name: string; logoPath?: string }[]) => (l ?? []).map((p) => ({ name: p.name, logo: img(p.logoPath, 'w92') }));
    const seen = new Set<string>();
    const rentBuy = [...prov(wp?.rent), ...prov(wp?.buy)].filter((p) => (seen.has(p.name) ? false : (seen.add(p.name), true)));
    const seasonStatus = new Map((r.mediaInfo?.seasons ?? []).map((s) => [s.seasonNumber, s.status]));
    return {
      ...base,
      mediaType: type,
      tagline: r.tagline || undefined,
      genres: (r.genres ?? []).map((g) => g.name),
      runtime: r.runtime ?? r.episodeRunTime?.[0],
      seasons: (r.seasons ?? []).filter((s) => s.seasonNumber > 0).map((s) => ({ seasonNumber: s.seasonNumber, name: s.name, episodeCount: s.episodeCount, status: seasonStatus.get(s.seasonNumber) })),
      streaming: prov(wp?.flatrate),
      rentBuy,
      watchLink: wp?.link,
      requested: (r.mediaInfo?.requests?.length ?? 0) > 0,
    };
  }

  async request(type: SeerrMediaType, id: number, seasons?: number[] | 'all'): Promise<void> {
    await this.req('/request', 'POST', type === 'tv' ? { mediaType: 'tv', mediaId: id, seasons: seasons ?? 'all' } : { mediaType: 'movie', mediaId: id });
  }

  async requests(mineOnly: boolean, take = 30): Promise<SeerrRequest[]> {
    let filter = '';
    if (mineOnly) {
      const me = await this.me().catch(() => null);
      if (me) filter = `&requestedBy=${me.id}`;
    }
    const r = await this.req<{
      results: {
        id: number;
        status: number;
        createdAt: string;
        type?: SeerrMediaType;
        media: { tmdbId: number; mediaType: SeerrMediaType; status: number };
        requestedBy?: { displayName?: string; username?: string };
        seasons?: { seasonNumber: number }[];
      }[];
    }>(`/request?take=${take}&skip=0&sort=added&filter=all${filter}`);
    const list: SeerrRequest[] = r.results.map((x) => ({
      id: x.id,
      status: x.status,
      mediaStatus: x.media?.status ?? MEDIA_STATUS.UNKNOWN,
      mediaType: x.media?.mediaType ?? x.type ?? 'movie',
      tmdbId: x.media?.tmdbId,
      createdAt: x.createdAt,
      requestedBy: x.requestedBy?.displayName ?? x.requestedBy?.username,
      seasons: (x.seasons ?? []).map((s) => s.seasonNumber),
    }));
    // Les demandes ne contiennent pas le titre : on complète avec la fiche TMDB (en parallèle, tolérant aux erreurs)
    await Promise.all(
      list.map(async (q) => {
        if (!q.tmdbId) return;
        try {
          const d = await this.req<RawResult>(`/${q.mediaType}/${q.tmdbId}?language=${encodeURIComponent(lang)}`);
          const m = mapResult(d, q.mediaType);
          q.title = m.title;
          q.poster = m.poster;
          q.year = m.year;
        } catch {
          /* fiche indisponible */
        }
      }),
    );
    return list;
  }

  async cancel(requestId: number): Promise<void> {
    await this.req(`/request/${requestId}`, 'DELETE');
  }
}

/** Libellé et couleur d'un statut de média (pour les badges) */
export function statusLabel(status?: number, requested?: boolean): { text: string; tone: 'ok' | 'accent' | 'warn' | 'none' } {
  switch (status) {
    case MEDIA_STATUS.AVAILABLE:
      return { text: tr("Disponible"), tone: 'ok' };
    case MEDIA_STATUS.PARTIAL:
      return { text: tr("En partie disponible"), tone: 'ok' };
    case MEDIA_STATUS.PROCESSING:
      return { text: tr("En cours"), tone: 'accent' };
    case MEDIA_STATUS.PENDING:
      return { text: tr("Demandé"), tone: 'warn' };
    default:
      return requested ? { text: tr("Demandé"), tone: 'warn' } : { text: '', tone: 'none' };
  }
}

export function requestLabel(r: SeerrRequest): { text: string; tone: 'ok' | 'accent' | 'warn' | 'err' } {
  if (r.status === REQUEST_STATUS.DECLINED) return { text: tr("Refusée"), tone: 'err' };
  if (r.status === REQUEST_STATUS.FAILED) return { text: tr("Échec"), tone: 'err' };
  if (r.mediaStatus === MEDIA_STATUS.AVAILABLE || r.status === REQUEST_STATUS.COMPLETED) return { text: tr("Disponible"), tone: 'ok' };
  if (r.mediaStatus === MEDIA_STATUS.PARTIAL) return { text: tr("En partie disponible"), tone: 'ok' };
  if (r.status === REQUEST_STATUS.APPROVED) return { text: tr("Approuvée · en cours"), tone: 'accent' };
  return { text: tr("En attente de validation"), tone: 'warn' };
}

/** Fournisseur « vide » pour que Jellyseerr soit une source comme les autres dans les réglages. */
export class SeerrDirect implements DirectProvider {
  private client: SeerrClient;

  constructor(public source: DirectSource) {
    this.client = new SeerrClient(source);
  }

  async health(): Promise<HealthResult> {
    if (!this.source.token && !this.source.username) return { ok: false, error: tr("Renseigne ton identifiant et ton mot de passe (ou une clé API)") };
    sessions.delete(this.source.id);
    try {
      const me = await this.client.me();
      return { ok: true, detail: me.displayName || me.username || me.email || tr("connecté") };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }

  async listLibraries(): Promise<Library[]> {
    return [];
  }

  async listItems(): Promise<ListResult> {
    return { items: [], total: 0 };
  }

  async getItem(): Promise<MediaItem | null> {
    return null;
  }

  async getChildren(): Promise<MediaItem[]> {
    return [];
  }

  async search(): Promise<MediaItem[]> {
    return [];
  }

  async getStreamInfo(): Promise<StreamInfo> {
    throw new Error(tr("Jellyseerr ne sert pas de fichiers : utilise la page Demandes"));
  }
}
