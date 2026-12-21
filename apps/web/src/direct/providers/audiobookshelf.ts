import type { Library, ListOpts, ListResult, MediaItem, StreamInfo } from '@umh/types';
import type { DirectSource } from '../vault';
import { fetchJson, httpText } from '../http';
import { deviceId, normalizeBaseUrl } from '../caps';
import type { Bookmark, DirectProvider, HomeRow, PlaybackState, DownloadParts } from '../types';
import { tr } from '../../i18n';

/**
 * Audiobookshelf : livres audio et podcasts.
 * Identifiants locaux : `li-<itemId>` (livre ou podcast), `ep-<itemId>~<episodeId>` (épisode).
 */

interface AbsMeta {
  title?: string;
  subtitle?: string;
  authorName?: string;
  narratorName?: string;
  author?: string;
  authors?: { name: string }[];
  narrators?: string[];
  series?: { name: string; sequence?: string }[] | { name: string; sequence?: string };
  seriesName?: string;
  genres?: string[];
  publishedYear?: string;
  description?: string;
  publisher?: string;
}

interface AbsEpisode {
  id: string;
  title?: string;
  subtitle?: string;
  description?: string;
  publishedAt?: number;
  duration?: number;
  season?: string;
  episode?: string;
  audioFile?: { duration?: number };
}

interface AbsItem {
  id: string;
  libraryId?: string;
  mediaType: 'book' | 'podcast';
  addedAt?: number;
  media: {
    metadata: AbsMeta;
    duration?: number;
    numTracks?: number;
    numEpisodes?: number;
    episodes?: AbsEpisode[];
    chapters?: { start: number; end: number; title: string }[];
    coverPath?: string | null;
  };
  recentEpisode?: AbsEpisode;
}

interface AbsProgress {
  libraryItemId: string;
  episodeId?: string | null;
  progress: number;
  currentTime: number;
  isFinished: boolean;
}

interface AbsSession {
  id: string;
  currentTime?: number;
  duration?: number;
  chapters?: { start: number; end: number; title: string }[];
  audioTracks?: { contentUrl: string; mimeType?: string; duration?: number }[];
}

const SORTS: Record<string, string> = {
  title: 'media.metadata.title',
  dateAdded: 'addedAt',
  duration: 'media.duration',
  year: 'media.metadata.publishedYear',
};

const b64 = (s: string) => encodeURIComponent(btoa(unescape(encodeURIComponent(s))));

export class AudiobookshelfDirect implements DirectProvider {
  private token: string | null = null;
  private initP: Promise<void> | null = null;
  private progress: { at: number; map: Map<string, AbsProgress> } | null = null;
  /** Sessions de lecture ouvertes (une par élément) : synchronisation et fermeture */
  private sessions = new Map<string, { id: string; last: number; pos: number }>();

  constructor(public source: DirectSource) {}

  private get base(): string {
    return normalizeBaseUrl(this.source.baseUrl);
  }

  private init(): Promise<void> {
    if (this.token) return Promise.resolve();
    if (!this.initP) {
      this.initP = (async () => {
        if (this.source.token && !this.source.username) {
          this.token = this.source.token;
          return;
        }
        if (!this.source.username) throw new Error(tr("Identifiant ou clé API requis"));
        const r = await httpText(`${this.base}/login`, { method: 'POST', body: { username: this.source.username, password: this.source.password ?? '' }, timeoutMs: 15000 });
        if (r.status === 401) throw new Error(tr("Identifiant ou mot de passe incorrect"));
        if (!r.ok) throw new Error(tr("Audiobookshelf : erreur HTTP {0}", [r.status]));
        const u = (JSON.parse(r.text) as { user?: { token?: string; accessToken?: string } }).user;
        this.token = u?.accessToken ?? u?.token ?? null;
        if (!this.token) throw new Error(tr("Audiobookshelf : jeton absent de la réponse"));
      })().finally(() => (this.initP = null));
    }
    return this.initP;
  }

  private async get<T>(path: string, retry = true): Promise<T> {
    await this.init();
    try {
      return await fetchJson<T>(`${this.base}${path}`, { headers: { Authorization: `Bearer ${this.token}` }, timeoutMs: 20000 });
    } catch (e) {
      // Jeton expiré : nouvelle connexion
      if (retry && /HTTP 401/.test((e as Error).message) && this.source.username) {
        this.token = null;
        return this.get<T>(path, false);
      }
      throw e;
    }
  }

  private async send<T>(method: string, path: string, body: unknown = {}): Promise<T> {
    await this.init();
    const r = await httpText(`${this.base}${path}`, { method, headers: { Authorization: `Bearer ${this.token}`, Accept: 'application/json' }, body, timeoutMs: 20000 });
    if (!r.ok) throw new Error(tr("Audiobookshelf : erreur HTTP {0}", [r.status]));
    return (r.text ? JSON.parse(r.text) : {}) as T;
  }

  private withToken(path: string): string {
    return `${this.base}${path}${path.includes('?') ? '&' : '?'}token=${encodeURIComponent(this.token ?? '')}`;
  }

  private cover(id: string, w = 400): string {
    return this.withToken(`/api/items/${id}/cover?width=${w}`);
  }

  private async progressMap(force = false): Promise<Map<string, AbsProgress>> {
    if (!force && this.progress && Date.now() - this.progress.at < 30000) return this.progress.map;
    const me = await this.get<{ mediaProgress?: AbsProgress[] }>('/api/me').catch(() => ({ mediaProgress: [] as AbsProgress[] }));
    const map = new Map<string, AbsProgress>();
    for (const p of me.mediaProgress ?? []) map.set(p.episodeId ? `${p.libraryItemId}~${p.episodeId}` : p.libraryItemId, p);
    this.progress = { at: Date.now(), map };
    return map;
  }

  private author(m: AbsMeta): string | undefined {
    return m.authorName ?? m.author ?? m.authors?.map((a) => a.name).join(', ');
  }

  private series(m: AbsMeta): string | undefined {
    if (m.seriesName) return m.seriesName;
    const s = Array.isArray(m.series) ? m.series[0] : m.series;
    return s ? `${s.name}${s.sequence ? ` #${s.sequence}` : ''}` : undefined;
  }

  private item(li: AbsItem, prog?: Map<string, AbsProgress>): MediaItem {
    const m = li.media.metadata ?? {};
    const p = prog?.get(li.id);
    const podcast = li.mediaType === 'podcast';
    const narrators = m.narratorName ?? m.narrators?.join(', ');
    return {
      id: `${this.source.id}:li-${li.id}`,
      provider: this.source.id,
      type: podcast ? 'podcast' : 'book',
      title: m.title ?? tr("Sans titre"),
      artist: this.author(m),
      seriesTitle: this.series(m),
      overview: m.description?.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
      year: m.publishedYear ? parseInt(m.publishedYear, 10) || undefined : undefined,
      genres: m.genres,
      studio: m.publisher,
      poster: li.media.coverPath !== null ? this.cover(li.id) : undefined,
      duration: li.media.duration || undefined,
      childCount: podcast ? li.media.numEpisodes ?? li.media.episodes?.length : undefined,
      isFolder: podcast || undefined,
      progress: p && !p.isFinished ? p.progress : undefined,
      watched: p?.isFinished,
      dateAdded: li.addedAt ? new Date(li.addedAt).toISOString() : undefined,
      people: [
        ...(this.author(m) ?? '').split(', ').filter(Boolean).map((name) => ({ name, role: tr("Auteur") })),
        ...(narrators ?? '').split(', ').filter(Boolean).map((name) => ({ name, role: tr("Narration") })),
      ],
      extra: { narrator: narrators },
    };
  }

  private episode(li: AbsItem, e: AbsEpisode, prog?: Map<string, AbsProgress>): MediaItem {
    const p = prog?.get(`${li.id}~${e.id}`);
    return {
      id: `${this.source.id}:ep-${li.id}~${e.id}`,
      provider: this.source.id,
      type: 'track',
      title: e.title ?? tr("Épisode"),
      overview: e.description?.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
      artist: li.media.metadata?.title,
      seriesTitle: li.media.metadata?.title,
      albumId: `${this.source.id}:li-${li.id}`,
      poster: this.cover(li.id),
      duration: e.duration ?? e.audioFile?.duration,
      dateAdded: e.publishedAt ? new Date(e.publishedAt).toISOString() : undefined,
      progress: p && !p.isFinished ? p.progress : undefined,
      watched: p?.isFinished,
      extra: { podcast: true },
    };
  }

  async health() {
    try {
      const r = await this.get<{ user?: { username?: string } }>('/api/me');
      return { ok: true, detail: tr("Connecté : {0}", [r.user?.username ?? this.source.username ?? tr("clé API")]) };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }

  async listLibraries(): Promise<Library[]> {
    const r = await this.get<{ libraries?: { id: string; name: string; mediaType: string }[] }>('/api/libraries');
    return (r.libraries ?? []).map((l) => ({ id: l.id, provider: this.source.id, name: l.name, type: l.mediaType === 'podcast' ? 'podcast' : 'book' }));
  }

  async listItems(libraryId: string, opts: ListOpts = {}): Promise<ListResult> {
    const limit = Math.min(opts.limit ?? 60, 200);
    const page = Math.floor((opts.offset ?? 0) / limit);
    const q = new URLSearchParams({ limit: String(limit), page: String(page), minified: '1', sort: SORTS[opts.sort ?? 'title'] ?? SORTS.title, desc: opts.order === 'desc' ? '1' : '0' });
    let filter = '';
    if (opts.genre) filter = `genres.${b64(opts.genre)}`;
    else if (opts.filter === 'unwatched') filter = `progress.${b64('not-finished')}`;
    else if (opts.filter === 'watched') filter = `progress.${b64('finished')}`;
    const [r, prog] = await Promise.all([
      this.get<{ results?: AbsItem[]; total?: number }>(`/api/libraries/${libraryId}/items?${q}${filter ? `&filter=${filter}` : ''}`),
      this.progressMap(),
    ]);
    return { items: (r.results ?? []).map((li) => this.item(li, prog)), total: r.total ?? 0 };
  }

  async genres(libraryId: string): Promise<string[]> {
    const r = await this.get<{ genres?: string[] }>(`/api/libraries/${libraryId}/filterdata`).catch(() => ({ genres: [] as string[] }));
    return (r.genres ?? []).sort((a, b) => a.localeCompare(b, 'fr'));
  }

  private async raw(id: string): Promise<AbsItem> {
    return this.get<AbsItem>(`/api/items/${id}?expanded=1`);
  }

  async getItem(localId: string): Promise<MediaItem | null> {
    try {
      const prog = await this.progressMap(true);
      if (localId.startsWith('ep-')) {
        const [id, epId] = localId.slice(3).split('~');
        const li = await this.raw(id);
        const e = li.media.episodes?.find((x) => x.id === epId);
        return e ? this.episode(li, e, prog) : null;
      }
      return this.item(await this.raw(localId.slice(3)), prog);
    } catch {
      return null;
    }
  }

  async getChildren(localId: string): Promise<MediaItem[]> {
    if (!localId.startsWith('li-')) return [];
    const [li, prog] = await Promise.all([this.raw(localId.slice(3)), this.progressMap()]);
    if (li.mediaType !== 'podcast') return [];
    return (li.media.episodes ?? []).sort((a, b) => (b.publishedAt ?? 0) - (a.publishedAt ?? 0)).map((e) => this.episode(li, e, prog));
  }

  async search(q: string, limit = 20): Promise<MediaItem[]> {
    const libs = await this.listLibraries();
    const prog = await this.progressMap();
    const res = await Promise.all(
      libs.map((l) =>
        this.get<{ book?: { libraryItem: AbsItem }[]; podcast?: { libraryItem: AbsItem }[] }>(`/api/libraries/${l.id}/search?q=${encodeURIComponent(q)}&limit=${limit}`).catch(() => ({ book: [], podcast: [] })),
      ),
    );
    return res.flatMap((r) => [...(r.book ?? []), ...(r.podcast ?? [])].map((x) => this.item(x.libraryItem, prog)));
  }

  async homeRows(): Promise<HomeRow[]> {
    const prog = await this.progressMap(true);
    const [inProgress, libs] = await Promise.all([
      this.get<{ libraryItems?: AbsItem[] }>('/api/me/items-in-progress?limit=20').catch(() => ({ libraryItems: [] as AbsItem[] })),
      this.listLibraries().catch(() => [] as Library[]),
    ]);
    const rows: HomeRow[] = [];
    const cont = (inProgress.libraryItems ?? []).map((li) => (li.recentEpisode ? this.episode(li, li.recentEpisode, prog) : this.item(li, prog)));
    if (cont.length) rows.push({ id: `${this.source.id}:continue`, title: tr("Reprendre l'écoute"), items: cont, shape: 'square', priority: 2 });
    const recents = await Promise.all(
      libs.map((l) => this.listItems(l.id, { sort: 'dateAdded', order: 'desc', limit: 20 }).then((r) => ({ l, items: r.items })).catch(() => null)),
    );
    for (const r of recents) if (r?.items.length) rows.push({ id: `${this.source.id}:recent-${r.l.id}`, title: tr("Ajouts récents · {0}", [r.l.name]), items: r.items, shape: 'square', priority: 6 });
    return rows;
  }

  async bookmarks(localId: string): Promise<Bookmark[]> {
    if (!localId.startsWith('li-')) return [];
    const id = localId.slice(3);
    const me = await this.get<{ bookmarks?: { libraryItemId: string; time: number; title: string }[] }>('/api/me');
    return (me.bookmarks ?? []).filter((b) => b.libraryItemId === id).map((b) => ({ time: b.time, title: b.title })).sort((a, b) => a.time - b.time);
  }

  async saveBookmark(localId: string, b: Bookmark, isNew: boolean): Promise<void> {
    await this.send(isNew ? 'POST' : 'PATCH', `/api/me/item/${localId.slice(3)}/bookmark`, { time: b.time, title: b.title });
  }

  async deleteBookmark(localId: string, time: number): Promise<void> {
    await this.send('DELETE', `/api/me/item/${localId.slice(3)}/bookmark/${time}`);
  }

  async getStreamInfo(localId: string): Promise<StreamInfo> {
    await this.init();
    const ep = localId.startsWith('ep-');
    const [id, epId] = localId.slice(3).split('~');
    const path = ep ? `/api/items/${id}/play/${epId}` : `/api/items/${id}/play`;
    const body = (forceTranscode: boolean) => ({
      deviceInfo: { clientName: 'MediaHub', deviceId: deviceId() },
      mediaPlayer: 'html5',
      forceDirectPlay: false,
      forceTranscode,
      supportedMimeTypes: ['audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/x-m4b', 'audio/aac', 'audio/ogg', 'audio/flac', 'audio/webm', 'audio/wav'],
    });
    let s = await this.send<AbsSession>('POST', path, body(false));
    // Livre en plusieurs fichiers : un seul flux HLS assemblé par le serveur
    if ((s.audioTracks?.length ?? 0) > 1) {
      void this.send('POST', `/api/session/${s.id}/close`).catch(() => {});
      s = await this.send<AbsSession>('POST', path, body(true));
    }
    const track = s.audioTracks?.[0];
    if (!track) throw new Error(tr("Aucun fichier audio pour cet élément"));
    this.sessions.set(localId, { id: s.id, last: Date.now(), pos: s.currentTime ?? 0 });
    const hls = /\.m3u8/i.test(track.contentUrl);
    return {
      kind: hls ? 'hls' : 'direct',
      url: this.withToken(track.contentUrl),
      duration: s.duration,
      startPosition: s.currentTime && s.currentTime > 1 ? s.currentTime : undefined,
      chapters: (s.chapters ?? []).map((c) => ({ start: c.start, title: c.title })),
      subtitles: [],
      audioTracks: [],
      qualities: [],
      // Les segments HLS n'ont pas le jeton dans leur adresse : il passe par l'en-tête
      extra: { isAudio: true, headers: hls ? { Authorization: `Bearer ${this.token}` } : undefined },
    };
  }

  async downloadParts(localId: string): Promise<DownloadParts | null> {
    await this.init();
    const ep = localId.startsWith('ep-');
    const [id, epId] = localId.slice(3).split('~');
    const path = ep ? `/api/items/${id}/play/${epId}` : `/api/items/${id}/play`;
    const s = await this.send<AbsSession>('POST', path, { deviceInfo: { clientName: 'MediaHub', deviceId: deviceId() }, mediaPlayer: 'html5', forceDirectPlay: true, forceTranscode: false });
    void this.send('POST', `/api/session/${s.id}/close`).catch(() => {});
    const tracks = s.audioTracks ?? [];
    if (tracks.length < 2) return null;
    const parts = tracks.map((t) => ({
      url: this.withToken(t.contentUrl),
      duration: t.duration ?? 0,
      ext: t.contentUrl.split('?')[0].match(/\.([a-z0-9]{2,4})$/i)?.[1]?.toLowerCase() ?? (t.mimeType?.includes('mpeg') ? 'mp3' : 'm4a'),
    }));
    return { parts, chapters: (s.chapters ?? []).map((c) => ({ start: c.start, title: c.title })) };
  }

  async reportPlayback(localId: string, state: PlaybackState, position: number, duration: number): Promise<void> {
    // Le début de lecture est signalé avec la position 0 : ne pas écraser la progression du serveur
    if (state === 'start') return;
    const sess = this.sessions.get(localId);
    if (sess) {
      const listened = Math.max(0, Math.min((Date.now() - sess.last) / 1000, Math.abs(position - sess.pos) + 1));
      sess.last = Date.now();
      sess.pos = position;
      const payload = { currentTime: position, timeListened: listened, duration };
      if (state === 'stop') {
        this.sessions.delete(localId);
        await this.send('POST', `/api/session/${sess.id}/close`, payload).catch(() => {});
      } else await this.send('POST', `/api/session/${sess.id}/sync`, payload).catch(() => {});
    } else {
      await this.saveProgress(localId, { currentTime: position, duration, progress: duration ? position / duration : 0, isFinished: duration > 0 && position / duration > 0.98 });
    }
    this.progress = null;
  }

  private async saveProgress(localId: string, body: Record<string, unknown>): Promise<void> {
    const path = localId.startsWith('ep-') ? localId.slice(3).replace('~', '/') : localId.slice(3);
    await this.send('PATCH', `/api/me/progress/${path}`, body);
  }

  async setWatched(localId: string, watched: boolean): Promise<void> {
    await this.saveProgress(localId, watched ? { isFinished: true } : { isFinished: false, currentTime: 0, progress: 0 });
    this.progress = null;
  }
}
