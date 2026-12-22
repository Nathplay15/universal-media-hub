import type { Library, ListOpts, ListResult, MediaItem, StreamInfo } from '@umh/types';
import type { DirectSource } from '../vault';
import type { DirectProvider, HomeRow } from '../types';
import { httpText } from '../http';
import { normalizeBaseUrl } from '../caps';
import { tr } from '../../i18n';

interface Asset { id: string; type: 'IMAGE' | 'VIDEO'; originalFileName?: string; localDateTime?: string; fileCreatedAt?: string; duration?: string | null; isFavorite?: boolean; exifInfo?: { city?: string | null; country?: string | null } }
interface Album { id: string; albumName: string; assetCount?: number; albumThumbnailAssetId?: string | null; assets?: Asset[] }

const PAGE = 250;

/** « 0:01:02.500 » → secondes */
export const seconds = (d?: string | null): number | undefined => {
  const p = (d ?? '').split(':').map(Number);
  return p.length === 3 && p.every((x) => !Number.isNaN(x)) && p[0] + p[1] + p[2] > 0 ? p[0] * 3600 + p[1] * 60 + p[2] : undefined;
};

/** Photos et vidéos de famille (Immich), avec une clé API */
export class ImmichDirect implements DirectProvider {
  constructor(public source: DirectSource) {}

  private get base(): string {
    return `${normalizeBaseUrl(this.source.baseUrl).replace(/\/api$/, '')}/api`;
  }
  private get key(): string {
    return `apiKey=${encodeURIComponent(this.source.token ?? '')}`;
  }

  private async call<T>(path: string, body?: unknown): Promise<T> {
    const r = await httpText(this.base + path, { method: body ? 'POST' : 'GET', headers: { 'x-api-key': this.source.token ?? '', Accept: 'application/json' }, body, timeoutMs: 20000 });
    if (r.status === 401 || r.status === 403) throw new Error(tr("Clé API refusée ou sans les droits de lecture"));
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return JSON.parse(r.text) as T;
  }

  private item(a: Asset): MediaItem {
    const img = (size: string) => `${this.base}/assets/${a.id}/thumbnail?size=${size}&${this.key}`;
    const at = a.localDateTime ?? a.fileCreatedAt;
    const video = a.type === 'VIDEO';
    return {
      id: `${this.source.id}:a-${a.id}`,
      provider: this.source.id,
      type: video ? 'video' : 'photo',
      title: a.originalFileName ?? tr("Photo"),
      poster: img('thumbnail'),
      thumb: img(video ? 'preview' : 'thumbnail'),
      backdrop: img('preview'),
      dateAdded: at,
      favorite: a.isFavorite,
      duration: video ? seconds(a.duration) : undefined,
      extra: { takenAt: at, place: [a.exifInfo?.city, a.exifInfo?.country].filter(Boolean).join(', ') || undefined },
    };
  }

  private album(a: Album): MediaItem {
    return {
      id: `${this.source.id}:l-${a.id}`,
      provider: this.source.id,
      type: 'folder',
      title: a.albumName || tr("Album"),
      isFolder: true,
      childCount: a.assetCount,
      poster: a.albumThumbnailAssetId ? `${this.base}/assets/${a.albumThumbnailAssetId}/thumbnail?size=preview&${this.key}` : undefined,
      extra: { photos: true },
    };
  }

  private async page(n: number, more: Record<string, unknown> = {}): Promise<{ items: Asset[]; next: boolean }> {
    const r = await this.call<{ assets: { items: Asset[]; nextPage: string | null } }>('/search/metadata', { page: n, size: PAGE, order: 'desc', withExif: true, ...more });
    return { items: r.assets.items, next: !!r.assets.nextPage };
  }

  async health() {
    try {
      const me = await this.call<{ name?: string; email?: string }>('/users/me');
      return { ok: true, detail: me.name || undefined };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }

  async listLibraries(): Promise<Library[]> {
    return [
      { id: 'timeline', provider: this.source.id, name: tr("Photos"), type: 'photo' },
      { id: 'albums', provider: this.source.id, name: tr("Albums photo"), type: 'folder' },
    ];
  }

  /** La chronologie se lit par pages entières : `offset` est un multiple de la taille d'une page */
  async listItems(libraryId: string, opts: ListOpts = {}): Promise<ListResult> {
    if (libraryId === 'albums') {
      const own = await this.call<Album[]>('/albums');
      const shared = await this.call<Album[]>('/albums?shared=true').catch(() => []);
      const items = [...new Map([...own, ...shared].map((a) => [a.id, a])).values()].map((a) => this.album(a));
      return { items, total: items.length };
    }
    const n = Math.floor((opts.offset ?? 0) / PAGE) + 1;
    const r = await this.page(n);
    const seen = (n - 1) * PAGE + r.items.length;
    return { items: r.items.map((a) => this.item(a)), total: r.next ? seen + 1 : seen };
  }

  async getItem(localId: string): Promise<MediaItem | null> {
    const id = localId.slice(2);
    if (localId.startsWith('l-')) return this.album(await this.call<Album>(`/albums/${id}?withoutAssets=true`));
    if (localId.startsWith('a-')) return this.item(await this.call<Asset>(`/assets/${id}`));
    return null;
  }

  async getChildren(localId: string): Promise<MediaItem[]> {
    if (!localId.startsWith('l-')) return [];
    const id = localId.slice(2);
    // Les versions récentes d'Immich ne donnent plus les photos avec l'album : recherche limitée à l'album
    const direct = await this.call<Album>(`/albums/${id}`);
    if (direct.assets?.length) return direct.assets.map((a) => this.item(a));
    const out: Asset[] = [];
    for (let n = 1; n <= 12; n++) {
      const r = await this.page(n, { albumIds: [id] });
      out.push(...r.items);
      if (!r.next) break;
    }
    return out.map((a) => this.item(a));
  }

  /** Recherche par le contenu (« plage », « chien »), si le serveur a activé l'apprentissage automatique */
  async search(q: string, limit = 40): Promise<MediaItem[]> {
    const r = await this.call<{ assets: { items: Asset[] } }>('/search/smart', { query: q, size: limit });
    return r.assets.items.map((a) => this.item(a));
  }

  async homeRows(): Promise<HomeRow[]> {
    const rows: HomeRow[] = [];
    const now = new Date();
    const year = now.getFullYear();
    const day = `${year}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const memories = await this.call<{ data?: { year?: number }; assets?: Asset[] }[]>(`/memories?for=${day}T00:00:00.000Z`).catch(() => []);
    const past = memories.filter((m) => m.assets?.length).flatMap((m) => m.assets!.slice(0, 12)).slice(0, 40);
    if (past.length) rows.push({ id: `${this.source.id}:memories`, title: tr("Ce jour-là"), items: past.map((a) => this.item(a)), shape: 'square', priority: 6 });
    const recent = (await this.call<{ assets: { items: Asset[] } }>('/search/metadata', { page: 1, size: 24, order: 'desc', withExif: true })).assets.items;
    if (recent.length) rows.push({ id: `${this.source.id}:photos`, title: tr("Photos récentes"), items: recent.map((a) => this.item(a)), shape: 'square', priority: 8 });
    return rows;
  }

  async photos(limit: number): Promise<MediaItem[]> {
    const r = await this.call<Asset[] | { assets?: { items: Asset[] } }>('/search/random', { size: limit, type: 'IMAGE', withExif: true });
    return (Array.isArray(r) ? r : r.assets?.items ?? []).filter((a) => a.type === 'IMAGE').map((a) => this.item(a));
  }

  async getStreamInfo(localId: string): Promise<StreamInfo> {
    return { kind: 'direct', url: `${this.base}/assets/${localId.slice(2)}/video/playback?${this.key}`, mimeType: 'video/mp4', subtitles: [], audioTracks: [], qualities: [] };
  }
}
