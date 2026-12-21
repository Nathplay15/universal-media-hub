import type { Library, ListOpts, ListResult, MediaItem, StreamInfo } from '@umh/types';
import type { DirectSource } from '../vault';
import { fetchJson, fetchText } from '../http';
import { pageLocal } from '../util';
import type { DirectProvider, HomeRow } from '../types';
import { tr } from '../../i18n';

/** Radios du monde entier via l'annuaire libre Radio Browser (sans compte ni clé). */
interface RbStation {
  stationuuid: string;
  name: string;
  url_resolved?: string;
  url: string;
  favicon?: string;
  tags?: string;
  country?: string;
  countrycode?: string;
  codec?: string;
  bitrate?: number;
  hls?: number;
}

const API = 'https://de1.api.radio-browser.info/json';

export class RadioDirect implements DirectProvider {
  private cache = new Map<string, { at: number; items: MediaItem[] }>();

  constructor(public source: DirectSource) {}

  private get country(): string {
    return (this.source.path || navigator.language.split('-')[1] || 'FR').toUpperCase().slice(0, 2);
  }

  private item(s: RbStation): MediaItem {
    return {
      id: `${this.source.id}:${s.stationuuid}`,
      provider: this.source.id,
      type: 'track',
      title: s.name.trim(),
      artist: [s.tags?.split(',').slice(0, 2).join(', '), s.countrycode].filter(Boolean).join(' · ') || tr("Radio"),
      poster: s.favicon || undefined,
      mediaInfo: { audioCodec: s.codec ? `${s.codec}${s.bitrate ? ` ${s.bitrate} kb/s` : ''}` : undefined },
      extra: { radio: true, url: s.url_resolved || s.url, url2: s.url, hls: !!s.hls },
    };
  }

  private async list(key: string, path: string): Promise<MediaItem[]> {
    const c = this.cache.get(key);
    if (c && Date.now() - c.at < 10 * 60_000) return c.items;
    const r = await fetchJson<RbStation[]>(`${API}${path}`, { headers: { 'User-Agent': 'MediaHub/1.0' } });
    const seen = new Set<string>();
    const items = r.filter((s) => (s.url_resolved || s.url) && !seen.has(s.name.trim().toLowerCase()) && seen.add(s.name.trim().toLowerCase())).map((s) => this.item(s));
    this.cache.set(key, { at: Date.now(), items });
    return items;
  }

  async health() {
    try {
      await this.list('top', '/stations/topclick?limit=100&hidebroken=true');
      return { ok: true, detail: tr("Annuaire Radio Browser") };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }

  async listLibraries(): Promise<Library[]> {
    return [
      { id: 'local', provider: this.source.id, name: tr("Radios · {0}", [this.country]), type: 'channel' },
      { id: 'top', provider: this.source.id, name: tr("Radios · Monde"), type: 'channel' },
    ];
  }

  async listItems(libraryId: string, opts: ListOpts = {}): Promise<ListResult> {
    const all =
      libraryId === 'local'
        ? await this.list(`local-${this.country}`, `/stations/bycountrycodeexact/${this.country}?order=clickcount&reverse=true&hidebroken=true&limit=300`)
        : await this.list('top', '/stations/topclick?limit=200&hidebroken=true');
    // Ordre de popularité conservé par défaut
    return opts.sort && opts.sort !== 'title' ? pageLocal(all, opts) : { items: all.slice(opts.offset ?? 0, (opts.offset ?? 0) + (opts.limit ?? 100)), total: all.length };
  }

  async getItem(localId: string): Promise<MediaItem | null> {
    const r = await fetchJson<RbStation[]>(`${API}/stations/byuuid/${localId}`).catch(() => []);
    return r[0] ? this.item(r[0]) : null;
  }

  async getChildren(): Promise<MediaItem[]> {
    return [];
  }

  async search(q: string, limit = 40): Promise<MediaItem[]> {
    return this.list(`q-${q}`, `/stations/byname/${encodeURIComponent(q)}?limit=${limit}&hidebroken=true&order=clickcount&reverse=true`);
  }

  async homeRows(): Promise<HomeRow[]> {
    const items = (await this.list(`local-${this.country}`, `/stations/bycountrycodeexact/${this.country}?order=clickcount&reverse=true&hidebroken=true&limit=300`)).slice(0, 20);
    return items.length ? [{ id: `${this.source.id}:radios`, title: tr("Radios populaires"), items, shape: 'square', priority: 8 }] : [];
  }

  async getStreamInfo(localId: string): Promise<StreamInfo> {
    const it = (await this.getItem(localId)) ?? undefined;
    const first = (it?.extra?.url as string) ?? '';
    if (!first) throw new Error(tr("Station introuvable"));
    // Compteur de popularité de l'annuaire (recommandé par Radio Browser)
    void fetchJson(`${API}/url/${localId}`).catch(() => {});
    // Adresses de secours : beaucoup de stations n'ont qu'une des deux qui marche (ou seulement en https / http),
    // et certaines donnent une liste .pls / .m3u au lieu du flux
    const cands: string[] = [];
    for (const u of [first, it?.extra?.url2 as string | undefined]) {
      if (!u) continue;
      for (const x of await expandPlaylist(u)) cands.push(x, x.replace(/^http:/i, 'https:'), x.replace(/^https:/i, 'http:'));
    }
    const alts = [...new Set(cands)];
    const url = alts[0] ?? first;
    return { kind: it?.extra?.hls || /\.m3u8/i.test(url) ? 'hls' : 'direct', url, isLive: true, subtitles: [], audioTracks: [], qualities: [], extra: { isAudio: true, alts: alts.slice(1) } };
  }
}

/** Liste de lecture (.pls, .m3u, .asx) : on en extrait les adresses de flux */
async function expandPlaylist(url: string): Promise<string[]> {
  if (!/\.(pls|m3u|asx|xspf)(\?|$)/i.test(url)) return [url];
  try {
    const txt = await fetchText(url, { timeoutMs: 8000 });
    const found = Array.from(txt.matchAll(/(?:^|[=">\s])(https?:\/\/[^\s"<]+)/gim), (m) => m[1].trim()).filter((u) => !/\.(pls|m3u|asx|xspf)(\?|$)/i.test(u));
    return found.length ? [...new Set(found)] : [url];
  } catch {
    return [url];
  }
}
