import type { Library, ListOpts, ListResult, MediaItem, StreamInfo } from '@umh/types';
import type { DirectSource } from '../vault';
import { httpText } from '../http';
import { normalizeBaseUrl } from '../caps';
import { registerImageAuth } from '../../lib/nativeImage';
import type { DirectProvider, HomeRow, ReaderInfo } from '../types';
import { epubIsText } from '../../reader/prefs';
import { tr } from '../../i18n';

/**
 * BD, mangas et comics : Kavita et Komga. Les séries sont des collections ; les tomes / chapitres
 * (type « comic ») s'ouvrent dans le lecteur d'images commun.
 */

abstract class ComicsBase implements DirectProvider {
  constructor(public source: DirectSource) {}

  protected get base(): string {
    return normalizeBaseUrl(this.source.baseUrl);
  }

  protected abstract headers(): Promise<Record<string, string>>;

  protected async call<T>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<{ data: T; headers: Record<string, string> }> {
    const r = await httpText(`${this.base}${path}`, { method: opts.method, body: opts.body, headers: { Accept: 'application/json', ...(await this.headers()) }, timeoutMs: 20000 });
    if (r.status === 401 || r.status === 403) throw new Error(tr("{0} : accès refusé (identifiants ou clé API)", [this.source.name]));
    if (!r.ok) throw new Error(tr("{0} : erreur HTTP {1}", [this.source.name, r.status]));
    return { data: (r.text ? JSON.parse(r.text) : undefined) as T, headers: r.headers };
  }

  protected ref(id: string): string {
    return `${this.source.id}:${id}`;
  }

  abstract health(): Promise<{ ok: boolean; error?: string; detail?: string }>;
  abstract listLibraries(): Promise<Library[]>;
  abstract listItems(libraryId: string, opts?: ListOpts): Promise<ListResult>;
  abstract getItem(localId: string): Promise<MediaItem | null>;
  abstract getChildren(localId: string): Promise<MediaItem[]>;
  abstract search(q: string): Promise<MediaItem[]>;
  abstract getPages(localId: string): Promise<ReaderInfo>;
  abstract reportPage(localId: string, page: number, count: number): Promise<void>;

  async getStreamInfo(): Promise<StreamInfo> {
    throw new Error(tr("Ouvre ce titre dans le lecteur de BD"));
  }
}

/* =================================================================== Kavita ==== */

interface KvSeries {
  id: number;
  name: string;
  libraryId: number;
  pages?: number;
  pagesRead?: number;
  summary?: string;
}
interface KvChapter {
  id: number;
  title?: string;
  titleName?: string;
  range?: string;
  number?: string;
  pages: number;
  pagesRead?: number;
  volumeId: number;
  isSpecial?: boolean;
}
interface KvVolume {
  id: number;
  name?: string;
  number?: number;
  minNumber?: number;
  chapters?: KvChapter[];
}

export class KavitaDirect extends ComicsBase {
  private token: string | null = null;
  private apiKey: string | null = null;
  private initP: Promise<void> | null = null;

  private init(): Promise<void> {
    if (this.token) return Promise.resolve();
    this.initP ??= (async () => {
      let r;
      if (this.source.token && !this.source.username) {
        r = await httpText(`${this.base}/api/Plugin/authenticate?apiKey=${encodeURIComponent(this.source.token)}&pluginName=MediaHub`, { method: 'POST', body: {}, timeoutMs: 15000 });
      } else {
        r = await httpText(`${this.base}/api/Account/login`, { method: 'POST', body: { username: this.source.username ?? '', password: this.source.password ?? '' }, timeoutMs: 15000 });
      }
      if (r.status === 401) throw new Error(tr("Identifiants ou clé API incorrects"));
      if (!r.ok) throw new Error(tr("Kavita : erreur HTTP {0}", [r.status]));
      const u = JSON.parse(r.text) as { token: string; apiKey?: string };
      this.token = u.token;
      this.apiKey = u.apiKey ?? this.source.token ?? null;
    })().finally(() => (this.initP = null));
    return this.initP;
  }

  protected async headers() {
    await this.init();
    return { Authorization: `Bearer ${this.token}` };
  }

  private img(path: string): string {
    return `${this.base}/api/Image/${path}&apiKey=${encodeURIComponent(this.apiKey ?? '')}`;
  }

  private series(s: KvSeries): MediaItem {
    return {
      id: this.ref(`s-${s.libraryId}-${s.id}`),
      provider: this.source.id,
      type: 'collection',
      title: s.name,
      overview: s.summary,
      poster: this.img(`series-cover?seriesId=${s.id}`),
      progress: s.pages && s.pagesRead && s.pagesRead < s.pages ? s.pagesRead / s.pages : undefined,
      watched: !!s.pages && s.pagesRead === s.pages,
      isFolder: true,
      extra: { comics: true },
    };
  }

  async health() {
    try {
      await this.init();
      return { ok: true, detail: tr("Kavita connecté") };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }

  async listLibraries(): Promise<Library[]> {
    const { data } = await this.call<{ id: number; name: string; type: number }[]>('/api/Library/libraries');
    return data.map((l) => ({ id: String(l.id), provider: this.source.id, name: l.name, type: 'collection' }));
  }

  async listItems(libraryId: string, opts: ListOpts = {}): Promise<ListResult> {
    const size = Math.min(opts.limit ?? 50, 200);
    const page = Math.floor((opts.offset ?? 0) / size) + 1;
    const sortField = opts.sort === 'dateAdded' ? 2 : opts.sort === 'year' ? 6 : 1;
    const { data, headers } = await this.call<KvSeries[]>(`/api/Series/all-v2?PageNumber=${page}&PageSize=${size}`, {
      method: 'POST',
      body: { id: 0, name: '', statements: [{ comparison: 0, field: 19, value: libraryId }], combination: 1, sortOptions: { sortField, isAscending: opts.order !== 'desc' }, limitTo: 0 },
    });
    const pg = headers['Pagination'] ?? headers['pagination'];
    const total = pg ? (JSON.parse(pg) as { totalItems: number }).totalItems : (opts.offset ?? 0) + data.length;
    return { items: data.map((s) => this.series(s)), total };
  }

  private parseSeries(localId: string): { lib: number; id: number } {
    const [, lib, id] = localId.split('-');
    return { lib: +lib, id: +id };
  }

  private async chapters(localId: string): Promise<MediaItem[]> {
    const { lib, id } = this.parseSeries(localId);
    const { data } = await this.call<{ volumes?: KvVolume[]; chapters?: KvChapter[]; specials?: KvChapter[] }>(`/api/Series/series-detail?seriesId=${id}`);
    const seen = new Set<number>();
    const out: MediaItem[] = [];
    const push = (c: KvChapter, vol?: KvVolume) => {
      if (seen.has(c.id)) return;
      seen.add(c.id);
      const volName = vol && (vol.minNumber ?? vol.number ?? 0) > 0 && vol.minNumber !== -100000 ? tr("Tome {0}", [vol.minNumber ?? vol.number]) : '';
      const chName = c.titleName || c.title || (c.range && c.range !== '-100000' && c.range !== '0' ? tr("Chapitre {0}", [c.range]) : '');
      out.push({
        id: this.ref(`c-${lib}-${id}-${c.volumeId}-${c.id}`),
        provider: this.source.id,
        type: 'comic',
        title: [volName, chName].filter(Boolean).join(' · ') || (c.isSpecial ? tr("Hors-série") : tr("Lecture")),
        poster: this.img(`chapter-cover?chapterId=${c.id}`),
        albumId: this.ref(localId),
        childCount: c.pages,
        progress: c.pagesRead && c.pagesRead < c.pages ? c.pagesRead / c.pages : undefined,
        watched: !!c.pages && c.pagesRead === c.pages,
        extra: { pages: c.pages, start: c.pagesRead && c.pagesRead < c.pages ? c.pagesRead : 0 },
      });
    };
    // Tomes regroupant un seul fichier : un seul élément ; sinon chaque chapitre
    for (const v of data.volumes ?? []) for (const c of v.chapters ?? []) push(c, v);
    for (const c of data.chapters ?? []) push(c);
    for (const c of data.specials ?? []) push(c);
    return out;
  }

  async getItem(localId: string): Promise<MediaItem | null> {
    if (localId.startsWith('s-')) {
      const { id } = this.parseSeries(localId);
      const { data } = await this.call<KvSeries>(`/api/Series/${id}`);
      const meta = await this.call<{ summary?: string; genres?: { title: string }[] }>(`/api/Series/metadata?seriesId=${id}`).catch(() => null);
      return { ...this.series(data), overview: meta?.data.summary, genres: meta?.data.genres?.map((g) => g.title) };
    }
    const [, lib, sid] = localId.split('-');
    return (await this.chapters(`s-${lib}-${sid}`)).find((c) => c.id === this.ref(localId)) ?? null;
  }

  async getChildren(localId: string): Promise<MediaItem[]> {
    return localId.startsWith('s-') ? this.chapters(localId) : [];
  }

  async search(q: string): Promise<MediaItem[]> {
    const { data } = await this.call<{ series?: { seriesId: number; name: string; libraryId: number }[] }>(`/api/Search/search?queryString=${encodeURIComponent(q)}`);
    return (data.series ?? []).map((s) => this.series({ id: s.seriesId, name: s.name, libraryId: s.libraryId }));
  }

  async homeRows(): Promise<HomeRow[]> {
    const { data } = await this.call<KvSeries[]>('/api/Series/on-deck?PageNumber=1&PageSize=20', { method: 'POST', body: {} }).catch(() => ({ data: [] as KvSeries[] }));
    return data.length ? [{ id: `${this.source.id}:resume-comics`, title: tr("Continuer la lecture"), items: data.map((s) => this.series(s)), priority: 3 }] : [];
  }

  async getPages(localId: string): Promise<ReaderInfo> {
    await this.init();
    const chapterId = localId.split('-')[4];
    const { data } = await this.call<{ pages: number; seriesFormat?: number; libraryType?: number }>(`/api/Reader/chapter-info?chapterId=${chapterId}`);
    const prog = await this.call<{ pageNum: number }>(`/api/Reader/get-progress?chapterId=${chapterId}`).catch(() => null);
    const key = encodeURIComponent(this.apiKey ?? '');
    registerImageAuth(this.base, { Authorization: `Bearer ${this.token}` });
    // EPUB (format 3) : chaque page est du HTML ; on va chercher l'image qu'elle contient (mangas « fixed layout »)
    const epubImage = async (i: number) => {
      const r = await httpText(`${this.base}/api/Book/${chapterId}/book-page?page=${i}&apiKey=${key}`, { headers: await this.headers(), timeoutMs: 20000 });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      let html = r.text;
      if (html.startsWith('"')) html = JSON.parse(html) as string;
      const m = html.match(/<img[^>]+src=["']([^"']+)["']/i) ?? html.match(/<image[^>]+(?:xlink:)?href=["']([^"']+)["']/i);
      if (!m) throw new Error(tr("Pas d'image dans cette page"));
      let u = m[1].replace(/&amp;/g, '&');
      if (u.startsWith('//')) u = location.protocol + u;
      else if (u.startsWith('/')) u = this.base + u;
      else if (!/^https?:/i.test(u)) u = `${this.base}/api/Book/${chapterId}/book-resources?file=${encodeURIComponent(u)}`;
      if (!/apiKey=/i.test(u)) u += (u.includes('?') ? '&' : '?') + `apiKey=${key}`;
      return u;
    };
    const bookPage = async (i: number) => {
      const r = await httpText(`${this.base}/api/Book/${chapterId}/book-page?page=${i}&apiKey=${key}`, { headers: await this.headers(), timeoutMs: 20000 });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const html = r.text.startsWith('"') ? (JSON.parse(r.text) as string) : r.text;
      return { html: html.replace(/(src|href)=(["'])(?!https?:|\/\/|\/|data:|#)([^"']+)\2/gi, (_m, a: string, q: string, u: string) => `${a}=${q}${this.base}/api/Book/${chapterId}/book-resources?file=${encodeURIComponent(u)}&apiKey=${key}${q}`), base: `${this.base}/` };
    };
    const thumb = (i: number) => `${this.base}/api/Reader/thumbnail?chapterId=${chapterId}&pageNum=${i}&apiKey=${key}`;
    const common = {
      count: data.pages,
      start: prog && prog.data.pageNum < data.pages ? prog.data.pageNum : 0,
      pageUrl: (i: number) => `${this.base}/api/Reader/image?chapterId=${chapterId}&page=${i}&apiKey=${key}&extractPdf=true`,
      // Bibliothèque « Manga » de Kavita : de droite à gauche ; « Comics » : de gauche à droite
      direction: data.libraryType === 0 ? ('rtl' as const) : data.libraryType === 1 || data.libraryType === 5 ? ('ltr' as const) : undefined,
    };
    if (data.seriesFormat !== 3) return { ...common, thumbUrl: thumb };
    // EPUB : livre de texte, ou manga dont chaque page n'est qu'une image (quelques pages prises dans tout le tome)
    const n = data.pages;
    const some = [...new Set([0, 1, 2, Math.floor(n / 3), Math.floor(n / 2), Math.floor(n * 0.7)])].filter((x) => x < n);
    const html = (await Promise.all(some.map((i) => bookPage(i).then((p) => p.html).catch(() => '')))).filter(Boolean);
    const text: ReaderInfo = { ...common, direction: undefined, book: bookPage };
    const images: ReaderInfo = { ...common, resolveUrl: epubImage };
    return epubIsText(html) ? { ...text, other: images } : { ...images, other: text };
  }

  async reportPage(localId: string, page: number): Promise<void> {
    const [, lib, sid, vid, cid] = localId.split('-');
    await this.call('/api/Reader/progress', { method: 'POST', body: { libraryId: +lib, seriesId: +sid, volumeId: +vid, chapterId: +cid, pageNum: page } });
  }
}

/* ==================================================================== Komga ==== */

interface KgSeries {
  id: string;
  name: string;
  booksCount?: number;
  booksReadCount?: number;
  metadata?: { title?: string; summary?: string; genres?: string[]; ageRating?: number; readingDirection?: string };
}
interface KgBook {
  id: string;
  seriesId: string;
  name: string;
  number?: number;
  media?: { pagesCount: number; mediaProfile?: string; epubDivinaCompatible?: boolean };
  metadata?: { title?: string; number?: string; summary?: string };
  readProgress?: { page: number; completed: boolean } | null;
}

export class KomgaDirect extends ComicsBase {
  constructor(source: DirectSource) {
    super(source);
    registerImageAuth(this.base, this.auth());
  }

  private auth(): Record<string, string> {
    if (this.source.token) return { 'X-API-Key': this.source.token };
    return { Authorization: 'Basic ' + btoa(unescape(encodeURIComponent(`${this.source.username ?? ''}:${this.source.password ?? ''}`))) };
  }

  protected async headers() {
    return this.auth();
  }

  private series(s: KgSeries): MediaItem {
    return {
      id: this.ref(`s-${s.id}`),
      provider: this.source.id,
      type: 'collection',
      title: s.metadata?.title || s.name,
      overview: s.metadata?.summary,
      genres: s.metadata?.genres,
      officialRating: s.metadata?.ageRating ? String(s.metadata.ageRating) : undefined,
      poster: `${this.base}/api/v1/series/${s.id}/thumbnail`,
      childCount: s.booksCount,
      watched: !!s.booksCount && s.booksReadCount === s.booksCount,
      isFolder: true,
      extra: { comics: true },
    };
  }

  private book(b: KgBook): MediaItem {
    const n = b.media?.pagesCount ?? 0;
    const p = b.readProgress;
    return {
      id: this.ref(`b-${b.id}`),
      provider: this.source.id,
      type: 'comic',
      title: b.metadata?.title || b.name,
      overview: b.metadata?.summary,
      poster: `${this.base}/api/v1/books/${b.id}/thumbnail`,
      albumId: this.ref(`s-${b.seriesId}`),
      episodeNumber: b.number,
      childCount: n,
      progress: p && !p.completed && n ? p.page / n : undefined,
      watched: !!p?.completed,
      extra: { pages: n, profile: b.media?.mediaProfile },
    };
  }

  async health() {
    try {
      await this.call('/api/v1/libraries');
      return { ok: true, detail: tr("Komga connecté") };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }

  async listLibraries(): Promise<Library[]> {
    const { data } = await this.call<{ id: string; name: string }[]>('/api/v1/libraries');
    return data.map((l) => ({ id: l.id, provider: this.source.id, name: l.name, type: 'collection' }));
  }

  async listItems(libraryId: string, opts: ListOpts = {}): Promise<ListResult> {
    const size = Math.min(opts.limit ?? 50, 200);
    const page = Math.floor((opts.offset ?? 0) / size);
    const sort = opts.sort === 'dateAdded' ? 'createdDate' : 'metadata.titleSort';
    const { data } = await this.call<{ content: KgSeries[]; totalElements: number }>(
      `/api/v1/series?library_id=${encodeURIComponent(libraryId)}&page=${page}&size=${size}&sort=${sort},${opts.order === 'desc' ? 'desc' : 'asc'}${opts.genre ? `&genre=${encodeURIComponent(opts.genre)}` : ''}`,
    );
    return { items: data.content.map((s) => this.series(s)), total: data.totalElements };
  }

  async genres(libraryId: string): Promise<string[]> {
    const { data } = await this.call<string[]>(`/api/v1/genres?library_id=${encodeURIComponent(libraryId)}`).catch(() => ({ data: [] as string[] }));
    return data;
  }

  async getItem(localId: string): Promise<MediaItem | null> {
    const id = localId.slice(2);
    if (localId.startsWith('s-')) return this.series((await this.call<KgSeries>(`/api/v1/series/${id}`)).data);
    return this.book((await this.call<KgBook>(`/api/v1/books/${id}`)).data);
  }

  async getChildren(localId: string): Promise<MediaItem[]> {
    if (!localId.startsWith('s-')) return [];
    const { data } = await this.call<{ content: KgBook[] }>(`/api/v1/series/${localId.slice(2)}/books?unpaged=true&sort=metadata.numberSort,asc`);
    return data.content.map((b) => this.book(b));
  }

  async search(q: string): Promise<MediaItem[]> {
    const { data } = await this.call<{ content: KgSeries[] }>(`/api/v1/series?search=${encodeURIComponent(q)}&size=30`);
    return data.content.map((s) => this.series(s));
  }

  async homeRows(): Promise<HomeRow[]> {
    const { data } = await this.call<{ content: KgBook[] }>('/api/v1/books?read_status=IN_PROGRESS&sort=readProgress.readDate,desc&size=20').catch(() => ({ data: { content: [] as KgBook[] } }));
    return data.content.length ? [{ id: `${this.source.id}:resume-comics`, title: tr("Continuer la lecture"), items: data.content.map((b) => this.book(b)), priority: 3 }] : [];
  }

  async getPages(localId: string): Promise<ReaderInfo> {
    const { data } = await this.call<KgBook>(`/api/v1/books/${localId.slice(2)}`);
    // EPUB de texte : lu chapitre par chapitre d'après le manifeste (Komga 1.9+)
    if (data.media?.mediaProfile === 'EPUB' && !data.media.epubDivinaCompatible) {
      const { data: man } = await this.call<{ readingOrder?: { href: string }[] }>(`/api/v1/books/${data.id}/manifest/epub`);
      const order = (man.readingOrder ?? []).map((r) => new URL(r.href, `${this.base}/`).href);
      if (!order.length) throw new Error(tr("Ce livre ne contient aucun chapitre lisible"));
      return {
        count: order.length,
        start: 0,
        pageUrl: () => '',
        book: async (i) => {
          const r = await httpText(order[i], { headers: this.auth(), timeoutMs: 20000 });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return { html: r.text, base: order[i] };
        },
      };
    }
    const n = data.media?.pagesCount ?? 0;
    const p = data.readProgress;
    const dir = await this.call<KgSeries>(`/api/v1/series/${data.seriesId}`).then((r) => r.data.metadata?.readingDirection, () => undefined);
    return {
      count: n,
      direction: dir === 'RIGHT_TO_LEFT' ? 'rtl' : dir === 'LEFT_TO_RIGHT' ? 'ltr' : dir === 'VERTICAL' || dir === 'WEBTOON' ? 'vertical' : undefined,
      thumbUrl: (i) => `${this.base}/api/v1/books/${data.id}/pages/${i + 1}/thumbnail`,
      start: p && !p.completed ? Math.max(0, p.page - 1) : 0,
      pageUrl: (i) => `${this.base}/api/v1/books/${data.id}/pages/${i + 1}`,
      // Formats que le téléphone ne sait pas afficher (JPEG XL, HEIF…) : conversion par Komga
      altUrl: (i) => `${this.base}/api/v1/books/${data.id}/pages/${i + 1}?convert=jpeg`,
    };
  }

  async reportPage(localId: string, page: number, count: number): Promise<void> {
    await this.call(`/api/v1/books/${localId.slice(2)}/read-progress`, { method: 'PATCH', body: { page: page + 1, completed: page >= count - 1 } });
  }
}
