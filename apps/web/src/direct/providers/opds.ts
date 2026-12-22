import type { Library, ListOpts, ListResult, MediaItem, StreamInfo } from '@umh/types';
import type { DirectSource } from '../vault';
import type { DirectProvider, HomeRow, ReaderInfo } from '../types';
import { basicHeader, httpText } from '../http';
import { registerImageAuth } from '../../lib/nativeImage';
import { openBook } from '../../lib/bookFile';
import { noteShelf, resumeOn, shelfRow, shelfStore, withShelf } from '../../lib/bookShelf';
import { tr } from '../../i18n';

/** Ce qu'il faut pour ouvrir un livre, gardé dans son identifiant : adresse, ou pages une à une (OPDS-PSE) */
interface BookId { u: string; n?: number }
export interface Feed { title: string; items: MediaItem[]; next?: string; search?: string }

const READS = [/epub/i, /cbz|cbr|cb7|comicbook|\bzip\b|x-rar|7z/i, /pdf/i];
const rank = (type: string, href: string) => {
  const i = READS.findIndex((r) => r.test(type) || r.test(href.split('?')[0].slice(-5)));
  return i < 0 ? 9 : i;
};
const plain = (html: string) => (new DOMParser().parseFromString(html, 'text/html').body.textContent ?? '').replace(/\s+/g, ' ').trim();

/** Catalogue OPDS 1 (Atom) ou 2 (JSON) : rayons et livres */
export function parseOpds(body: string, url: string, source: string): Feed {
  const abs = (h: string) => new URL(h, url).href;
  const shelf = (title: string, href: string, about?: string): MediaItem => ({ id: `${source}:n-${encodeURIComponent(href)}`, provider: source, type: 'collection', title, overview: about || undefined, isFolder: true, extra: { comics: true } });
  const book = (title: string, id: BookId, more: Partial<MediaItem>): MediaItem => ({ id: `${source}:b-${encodeURIComponent(JSON.stringify(id))}`, provider: source, type: 'comic', title, ...more });

  if (/^\s*\{/.test(body)) {
    type L = { href: string; title?: string; type?: string; rel?: string | string[]; templated?: boolean };
    type Pub = { metadata: { title: string | Record<string, string>; author?: unknown; description?: string; published?: string }; links?: L[]; images?: L[] };
    type J = { metadata?: { title?: string }; links?: L[]; navigation?: L[]; publications?: Pub[]; groups?: J[] };
    const j = JSON.parse(body) as J;
    const has = (l: L, r: string) => [l.rel].flat().includes(r);
    const read = (x: J): MediaItem[] => [
      ...(x.navigation ?? []).map((l) => shelf(l.title ?? '?', abs(l.href))),
      ...(x.publications ?? []).flatMap((p) => {
        const got = (p.links ?? []).filter((l) => [l.rel].flat().some((r) => /acquisition/.test(r ?? '')) && !l.templated).sort((a, b) => rank(a.type ?? '', a.href) - rank(b.type ?? '', b.href))[0];
        if (!got) return [];
        const t = p.metadata.title;
        const authors = [p.metadata.author ?? []].flat().map((a) => (typeof a === 'string' ? a : (a as { name?: string }).name)).filter(Boolean).join(', ');
        return [book(typeof t === 'string' ? t : Object.values(t)[0], { u: abs(got.href) }, { artist: authors || undefined, overview: p.metadata.description && plain(p.metadata.description), poster: p.images?.[0] && abs(p.images[0].href), year: +(p.metadata.published ?? '').slice(0, 4) || undefined })];
      }),
      ...(x.groups ?? []).flatMap(read),
    ];
    const next = j.links?.find((l) => has(l, 'next'));
    const search = j.links?.find((l) => has(l, 'search'));
    return { title: j.metadata?.title ?? '', items: read(j), next: next && abs(next.href), search: search && abs(search.href.replace(/\{\?([^,}]+)[^}]*\}/, '?$1={searchTerms}')).replace(/%7B/gi, '{').replace(/%7D/gi, '}') };
  }

  const doc = new DOMParser().parseFromString(body, 'text/xml');
  const root = doc.documentElement;
  if (root.localName !== 'feed') throw new Error(tr("Ce n'est pas un catalogue OPDS"));
  const kids = (el: Element, name: string) => [...el.children].filter((c) => c.localName === name);
  const val = (el: Element, name: string) => kids(el, name)[0]?.textContent?.trim() ?? '';
  const links = (el: Element) => kids(el, 'link').map((l) => ({ rel: l.getAttribute('rel') ?? '', type: l.getAttribute('type') ?? '', href: l.getAttribute('href') ?? '', el: l })).filter((l) => l.href);
  const items = kids(root, 'entry').flatMap((e): MediaItem[] => {
    const ls = links(e);
    const title = val(e, 'title') || '?';
    const about = plain(val(e, 'summary') || val(e, 'content')).slice(0, 1500);
    const pic = ls.find((l) => /\/image$|opds-spec\.org\/cover/.test(l.rel)) ?? ls.find((l) => /thumbnail/.test(l.rel));
    const more = { artist: kids(e, 'author').map((a) => val(a, 'name')).filter(Boolean).join(', ') || undefined, overview: about || undefined, poster: pic && abs(pic.href), year: +(val(e, 'issued') || val(e, 'published')).slice(0, 4) || undefined };
    const got = ls.filter((l) => /opds-spec\.org\/acquisition/.test(l.rel)).sort((a, b) => rank(a.type, a.href) - rank(b.type, b.href))[0];
    // Pages servies une à une par le serveur : pas besoin de télécharger le tome
    const pse = ls.find((l) => /opds-pse\/stream/.test(l.rel));
    const n = pse ? +([...pse.el.attributes].find((a) => a.localName === 'count')?.value ?? 0) : 0;
    if (pse && n) return [book(title, { u: abs(pse.href).replace(/%7B/gi, '{').replace(/%7D/gi, '}'), n }, { ...more, childCount: n })];
    if (got) return [book(title, { u: abs(got.href) }, more)];
    const nav = ls.find((l) => /atom\+xml/.test(l.type) && !/^(self|alternate)$/.test(l.rel)) ?? ls.find((l) => l.rel === 'subsection' || !l.rel);
    return nav ? [{ ...shelf(title, abs(nav.href), about), poster: pic && abs(pic.href) }] : [];
  });
  const ls = links(root);
  const next = ls.find((l) => l.rel === 'next');
  const search = ls.filter((l) => l.rel === 'search').sort((a, b) => Number(/opensearch/.test(a.type)) - Number(/opensearch/.test(b.type)))[0];
  return { title: val(root, 'title'), items, next: next && abs(next.href), search: search && abs(search.href).replace(/%7B/gi, '{').replace(/%7D/gi, '}') };
}

export class OpdsDirect implements DirectProvider {
  private known = new Map<string, MediaItem>();
  private feeds = new Map<string, { at: number; items: MediaItem[]; next?: string; title: string; search?: string }>();
  private start: string | null = null;

  constructor(public source: DirectSource) {
    if (source.username) registerImageAuth(this.address, this.auth());
  }
  private get address(): string {
    const u = (this.source.baseUrl ?? '').trim();
    return /^https?:\/\//i.test(u) ? u : `http://${u}`;
  }
  private auth(): Record<string, string> {
    return this.source.username ? { Authorization: basicHeader(`${this.source.username}:${this.source.password ?? ''}`) } : {};
  }
  /** Le mot de passe ne part que vers le serveur choisi, jamais vers un site lié par le catalogue */
  private headersFor(url: string): Record<string, string> {
    return new URL(url).origin === new URL(this.address).origin ? this.auth() : {};
  }

  private async load(url: string): Promise<Feed> {
    const r = await httpText(url, { headers: { Accept: 'application/atom+xml, application/opds+json, */*;q=0.5', ...this.headersFor(url) }, timeoutMs: 25000 });
    if (r.status === 401 || r.status === 403) throw new Error(tr("Identifiant ou mot de passe refusé"));
    if (!r.ok) throw new Error(tr("{0} : erreur HTTP {1}", [this.source.name, r.status]));
    const f = parseOpds(r.text, url, this.source.id);
    f.items = f.items.map(withShelf);
    for (const i of f.items) this.known.set(i.id, i);
    return f;
  }

  /** Page d'accueil du catalogue : l'adresse donnée, sinon /opds (Calibre-Web, COPS…) */
  private async root(): Promise<string> {
    if (this.start) return this.start;
    const a = this.address;
    try {
      await this.feed(a);
      return (this.start = a);
    } catch (e) {
      if (/\/opds/i.test(a) || (e as Error).message === tr("Identifiant ou mot de passe refusé")) throw e;
      const b = `${a.replace(/\/+$/, '')}/opds`;
      await this.feed(b).catch(() => {
        throw e;
      });
      return (this.start = b);
    }
  }

  private async feed(url: string, need = 1) {
    let f = this.feeds.get(url);
    if (!f || Date.now() - f.at > 120_000) {
      f = { ...(await this.load(url)), at: Date.now() };
      this.feeds.set(url, f);
    }
    while (f.next && f.items.length < need) {
      const more = await this.load(f.next);
      f.items.push(...more.items);
      f.next = more.items.length ? more.next : undefined;
    }
    return f;
  }

  async health() {
    try {
      const f = await this.feed(await this.root());
      return { ok: true, detail: f.title || tr("Catalogue connecté") };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }
  async listLibraries(): Promise<Library[]> {
    return [{ id: 'root', provider: this.source.id, name: this.source.name, type: 'collection' }];
  }
  async listItems(libraryId: string, opts: ListOpts = {}): Promise<ListResult> {
    const offset = opts.offset ?? 0;
    const limit = opts.limit ?? 50;
    const f = await this.feed(libraryId === 'root' ? await this.root() : libraryId, offset + limit);
    return { items: f.items.slice(offset, offset + limit).map(withShelf), total: f.items.length + (f.next ? 1 : 0) };
  }
  async getItem(localId: string): Promise<MediaItem | null> {
    const ref = `${this.source.id}:${localId}`;
    const k = this.known.get(ref) ?? shelfStore.get()[ref]?.item;
    if (k) return withShelf(k);
    if (localId.startsWith('b-')) return { id: ref, provider: this.source.id, type: 'comic', title: tr("Lecture") };
    const f = await this.feed(decodeURIComponent(localId.slice(2)));
    return { id: ref, provider: this.source.id, type: 'collection', title: f.title, isFolder: true, extra: { comics: true } };
  }
  async getChildren(localId: string): Promise<MediaItem[]> {
    return localId.startsWith('n-') ? (await this.feed(decodeURIComponent(localId.slice(2)), 200)).items.map(withShelf) : [];
  }
  async search(q: string): Promise<MediaItem[]> {
    let t = (await this.feed(await this.root())).search;
    if (!t) return [];
    if (!t.includes('{')) {
      // Description OpenSearch : l'adresse à compléter est dedans
      const r = await httpText(t, { headers: this.headersFor(t), timeoutMs: 15000 });
      const el = [...new DOMParser().parseFromString(r.text, 'text/xml').getElementsByTagNameNS('*', 'Url')].find((u) => /atom\+xml/.test(u.getAttribute('type') ?? ''));
      if (!el) return [];
      t = new URL(el.getAttribute('template')!, t).href.replace(/%7B/gi, '{').replace(/%7D/gi, '}');
    }
    const f = await this.load(t.replace(/\{searchTerms\??\}|\{query\??\}/g, encodeURIComponent(q)).replace(/\{[^}]*\}/g, ''));
    return f.items.filter((i) => i.type === 'comic').slice(0, 40);
  }
  async homeRows(): Promise<HomeRow[]> {
    return shelfRow(this.source.id);
  }
  async getStreamInfo(): Promise<StreamInfo> {
    throw new Error(tr("Ouvre ce titre dans le lecteur de BD"));
  }
  async getPages(localId: string): Promise<ReaderInfo> {
    const { u, n } = JSON.parse(decodeURIComponent(localId.slice(2))) as BookId;
    const item = (await this.getItem(localId))!;
    if (n) {
      const at = (w: number) => (i: number) => u.replace('{pageNumber}', String(i)).replace('{maxWidth}', String(w));
      return resumeOn(item, { count: n, start: 0, pageUrl: at(2000), thumbUrl: at(300) });
    }
    return resumeOn(item, await openBook({ url: u, headers: this.headersFor(u), key: u }));
  }
  async reportPage(localId: string, page: number, count: number): Promise<void> {
    const it = await this.getItem(localId);
    if (it) noteShelf(it, page, count);
  }
}
