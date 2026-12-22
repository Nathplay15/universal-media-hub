import type { Library, ListResult, MediaItem, StreamInfo } from '@umh/types';
import type { DirectSource } from '../vault';
import type { DirectProvider, HealthResult } from '../types';
import { httpText } from '../http';
import { normalizeBaseUrl } from '../caps';
import { tr } from '../../i18n';

/**
 * Sonarr (séries), Radarr (films), Lidarr (musique) et Readarr (livres) : agenda des sorties à venir et ajout de titres.
 * Pas une source de lecture : ces serveurs gèrent les téléchargements, la lecture passe par Jellyfin/Plex.
 */

export type ArrKind = 'sonarr' | 'radarr' | 'lidarr' | 'readarr';
export const isArr = (t: string): t is ArrKind => /^(son|rad|lid|read)arr$/.test(t);
const NAMES: Record<ArrKind, string> = { sonarr: 'Sonarr', radarr: 'Radarr', lidarr: 'Lidarr', readarr: 'Readarr' };

export interface ArrEntry {
  key: string;
  kind: ArrKind;
  /** Date de sortie (ISO) */
  date: string;
  title: string;
  /** Épisode : « S02E05 · Titre de l'épisode » */
  sub?: string;
  poster?: string;
  hasFile: boolean;
  /** Vient de Trakt (série suivie) */
  trakt?: boolean;
  /** Épisode connu d'une source (Jellyfin) : fiche ouvrable */
  ref?: string;
}

export interface ArrLookup {
  kind: ArrKind;
  title: string;
  /** Auteur du livre, ou précision sur l'artiste */
  by?: string;
  year?: number;
  overview?: string;
  poster?: string;
  /** Déjà présent dans Sonarr/Radarr */
  added: boolean;
  raw: Record<string, unknown>;
}

type Img = { coverType?: string; remoteUrl?: string; url?: string };
const posterOf = (imgs?: Img[]) => imgs?.find((i) => i.coverType === 'poster' || i.coverType === 'cover')?.remoteUrl ?? imgs?.find((i) => i.remoteUrl)?.remoteUrl;

export class ArrClient {
  readonly kind: ArrKind;
  private base: string;

  constructor(public source: DirectSource) {
    this.kind = isArr(source.type) ? source.type : 'sonarr';
    this.base = normalizeBaseUrl(source.baseUrl ?? '');
  }

  async req<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    if (!this.base) throw new Error(tr("Adresse du serveur manquante"));
    const r = await httpText(`${this.base}/api/${this.kind === 'lidarr' || this.kind === 'readarr' ? 'v1' : 'v3'}${path}`, { method, body, headers: { 'X-Api-Key': this.source.token ?? '', Accept: 'application/json' }, timeoutMs: 20000 });
    if (r.status === 401) throw new Error(tr("Clé API refusée"));
    if (!r.ok) {
      let msg = '';
      try { const j = JSON.parse(r.text) as { message?: string; errorMessage?: string }[] | { message?: string }; msg = Array.isArray(j) ? j.map((x) => x.errorMessage ?? x.message).filter(Boolean).join(', ') : j.message ?? ''; } catch { /* rien */ }
      throw new Error(msg || tr("Erreur HTTP {0}", [r.status]));
    }
    return (r.text ? JSON.parse(r.text) : {}) as T;
  }

  async status(): Promise<{ appName?: string; version?: string }> {
    return this.req('/system/status');
  }

  /** Sorties entre aujourd'hui et +days jours (et quelques jours passés) */
  async calendar(days = 30): Promise<ArrEntry[]> {
    const start = new Date(Date.now() - 2 * 86400000).toISOString();
    const end = new Date(Date.now() + days * 86400000).toISOString();
    if (this.kind === 'sonarr') {
      const eps = await this.req<{ id: number; airDateUtc?: string; title?: string; seasonNumber: number; episodeNumber: number; hasFile?: boolean; series?: { title?: string; images?: Img[] } }[]>(`/calendar?start=${start}&end=${end}&includeSeries=true`);
      return eps.filter((e) => e.airDateUtc).map((e) => ({
        key: `s${this.source.id}-${e.id}`,
        kind: 'sonarr',
        date: e.airDateUtc!,
        title: e.series?.title ?? '',
        sub: `S${String(e.seasonNumber).padStart(2, '0')}E${String(e.episodeNumber).padStart(2, '0')}${e.title ? ` · ${e.title}` : ''}`,
        poster: posterOf(e.series?.images),
        hasFile: !!e.hasFile,
      }));
    }
    if (this.kind === 'lidarr' || this.kind === 'readarr') {
      const l = await this.req<{ id: number; title: string; releaseDate?: string; images?: Img[]; artist?: { artistName?: string }; author?: { authorName?: string }; statistics?: { trackFileCount?: number; bookFileCount?: number } }[]>(`/calendar?start=${start}&end=${end}&includeArtist=true&includeAuthor=true`);
      return l.filter((e) => e.releaseDate).map((e) => ({
        key: `${this.kind}${this.source.id}-${e.id}`,
        kind: this.kind,
        date: e.releaseDate!,
        title: e.title,
        sub: e.artist?.artistName ?? e.author?.authorName,
        poster: posterOf(e.images),
        hasFile: !!(e.statistics?.trackFileCount || e.statistics?.bookFileCount),
      }));
    }
    const movies = await this.req<{ id: number; title: string; year?: number; digitalRelease?: string; physicalRelease?: string; inCinemas?: string; hasFile?: boolean; images?: Img[] }[]>(`/calendar?start=${start}&end=${end}`);
    const out: ArrEntry[] = [];
    for (const m of movies) {
      const releases: [string | undefined, string][] = [[m.inCinemas, tr("Au cinéma")], [m.digitalRelease, tr("Sortie numérique")], [m.physicalRelease, tr("Sortie Blu-ray/DVD")]];
      for (const [d, label] of releases) {
        if (!d || d < start || d > end) continue;
        out.push({ key: `r${this.source.id}-${m.id}-${label}`, kind: 'radarr', date: d, title: m.title, sub: label, poster: posterOf(m.images), hasFile: !!m.hasFile });
      }
    }
    return out;
  }

  async lookup(term: string): Promise<ArrLookup[]> {
    const path = { sonarr: '/series/lookup', radarr: '/movie/lookup', lidarr: '/artist/lookup', readarr: '/book/lookup' }[this.kind];
    const res = await this.req<Record<string, unknown>[]>(`${path}?term=${encodeURIComponent(term)}`);
    return res.slice(0, 20).map((r) => ({
      kind: this.kind,
      title: String(r.title ?? r.artistName ?? ''),
      by: (r.author as { authorName?: string } | undefined)?.authorName ?? (this.kind === 'lidarr' && typeof r.disambiguation === 'string' ? r.disambiguation : undefined) ?? undefined,
      year: typeof r.year === 'number' && r.year > 0 ? r.year : undefined,
      overview: typeof r.overview === 'string' ? r.overview : undefined,
      poster: posterOf(r.images as Img[] | undefined) ?? (typeof r.remotePoster === 'string' ? r.remotePoster : undefined),
      added: typeof r.id === 'number' && r.id > 0,
      raw: r,
    }));
  }

  /** Ajoute avec le premier dossier racine et le premier profil de qualité, puis lance la recherche */
  async add(item: ArrLookup): Promise<void> {
    const [roots, profiles] = await Promise.all([this.req<{ path: string }[]>('/rootfolder'), this.req<{ id: number }[]>('/qualityprofile')]);
    if (!roots.length) throw new Error(tr("Aucun dossier racine configuré sur le serveur"));
    if (!profiles.length) throw new Error(tr("Aucun profil de qualité configuré sur le serveur"));
    const common = { ...item.raw, qualityProfileId: profiles[0].id, rootFolderPath: roots[0].path, monitored: true };
    if (this.kind === 'lidarr' || this.kind === 'readarr') {
      const meta = await this.req<{ id: number; name?: string }[]>('/metadataprofile');
      const metadataProfileId = (meta.find((m) => m.name !== 'None') ?? meta[0])?.id;
      if (this.kind === 'lidarr') return void (await this.req('/artist', 'POST', { ...common, metadataProfileId, addOptions: { monitor: 'all', searchForMissingAlbums: true } }));
      // Readarr : le livre demandé seulement, pas toute l'œuvre de l'auteur
      const { author, editions, ...book } = item.raw as { author?: Record<string, unknown>; editions?: { monitored?: boolean }[] };
      return void (await this.req('/book', 'POST', {
        ...book,
        monitored: true,
        editions: (editions ?? []).map((e, i, l) => ({ ...e, monitored: l.some((x) => x.monitored) ? !!e.monitored : i === 0 })),
        author: { ...author, qualityProfileId: profiles[0].id, metadataProfileId, rootFolderPath: roots[0].path, monitored: true, monitorNewItems: 'none', addOptions: { monitor: 'none', searchForMissingBooks: false } },
        addOptions: { searchForNewBook: true },
      }));
    }
    if (this.kind === 'sonarr') {
      // Sonarr v3 exige encore un profil de langue
      const lang = await this.req<{ id: number }[]>('/languageprofile').catch(() => []);
      await this.req('/series', 'POST', { ...common, seasonFolder: true, ...(lang[0] ? { languageProfileId: lang[0].id } : {}), addOptions: { searchForMissingEpisodes: true, monitor: 'all' } });
    } else {
      await this.req('/movie', 'POST', { ...common, minimumAvailability: 'released', addOptions: { searchForMovie: true } });
    }
  }
}

/** Fournisseur « vide » : Sonarr/Radarr apparaissent dans les sources mais n'ont pas de bibliothèque */
export class ArrDirect implements DirectProvider {
  private client: ArrClient;
  constructor(public source: DirectSource) {
    this.client = new ArrClient(source);
  }
  async health(): Promise<HealthResult> {
    if (!this.source.token) return { ok: false, error: tr("Renseigne la clé API") };
    try {
      const s = await this.client.status();
      return { ok: true, detail: `${s.appName ?? NAMES[this.client.kind]} · v${s.version ?? '?'}` };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }
  async listLibraries(): Promise<Library[]> { return []; }
  async listItems(): Promise<ListResult> { return { items: [], total: 0 }; }
  async getItem(): Promise<MediaItem | null> { return null; }
  async getChildren(): Promise<MediaItem[]> { return []; }
  async search(): Promise<MediaItem[]> { return []; }
  async getStreamInfo(): Promise<StreamInfo> { throw new Error(tr("Ce serveur ne sert pas de fichiers : utilise la page Agenda")); }
}
