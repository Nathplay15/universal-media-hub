import type { Library, ListOpts, ListResult, MediaItem, StreamInfo } from '@umh/types';
import { Capacitor } from '@capacitor/core';
import { nativeHttp } from '../nativeHttp';
import type { DirectSource } from '../vault';
import type { DirectProvider, GameFile, GameInfo, HomeRow } from '../types';
import { basicHeader, httpText } from '../http';
import { normalizeBaseUrl } from '../caps';
import { registerImageAuth } from '../../lib/nativeImage';
import { consoleFor } from '../../lib/consoles';
import { tr } from '../../i18n';

interface Firmware { id: number; file_name: string; file_size_bytes: number; missing_from_fs?: boolean }
interface Platform { id: number; slug: string; fs_slug?: string; name: string; custom_name?: string | null; display_name?: string; rom_count?: number; firmware?: Firmware[] }
interface Asset { id: number; file_name: string; file_size_bytes: number; download_path: string; updated_at: string; emulator?: string | null; missing_from_fs?: boolean }
interface Rom {
  id: number; name?: string | null; fs_name: string; fs_name_no_tags?: string; fs_name_no_ext?: string; fs_size_bytes?: number; summary?: string | null;
  platform_id: number; platform_slug: string; platform_display_name?: string; platform_name?: string;
  path_cover_large?: string | null; path_cover_small?: string | null; url_cover?: string | null; merged_screenshots?: string[];
  metadatum?: { genres?: string[]; companies?: string[]; first_release_date?: number | null; average_rating?: number | null };
  has_multiple_files?: boolean; multi?: boolean; files?: { id: number; file_name: string; file_size_bytes: number }[];
  regions?: string[]; created_at?: string; missing_from_fs?: boolean; rom_user?: { last_played?: string | null; status?: string | null };
  user_saves?: Asset[]; user_states?: Asset[];
}

const SORT: Partial<Record<NonNullable<ListOpts['sort']>, string>> = { title: 'name', dateAdded: 'created_at', rating: 'average_rating', year: 'first_release_date' };
/** Nom de fichier sûr dans un envoi : lettres simples seulement */
const plainName = (s: string) => s.normalize('NFD').replace(/[^\x20-\x7e]/g, '').replace(/["\\/:*?<>|#%&]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'jeu';

/** Jeux rétro (RomM) : consoles, jeux, sauvegardes et BIOS du serveur */
export class RommDirect implements DirectProvider {
  private consoles: { at: number; list: Platform[] } | null = null;

  constructor(public source: DirectSource) {
    if (this.base) registerImageAuth(this.base, this.auth());
  }
  private get base(): string {
    return normalizeBaseUrl(this.source.baseUrl).replace(/\/api$/, '');
  }
  private auth(): Record<string, string> {
    const { token, username, password } = this.source;
    if (token?.trim()) return { Authorization: `Bearer ${token.trim()}` };
    return username ? { Authorization: basicHeader(`${username}:${password ?? ''}`) } : {};
  }
  private abs(path?: string | null): string | undefined {
    if (!path) return undefined;
    if (/^https?:\/\//.test(path)) return path;
    if (path.startsWith('//')) return `https:${path}`;
    return encodeURI(decodeURI(`${this.base}${path.startsWith('/') ? '' : '/'}${path}`));
  }

  private async call<T>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
    const r = await httpText(`${this.base}/api${path}`, { ...opts, headers: { Accept: 'application/json', ...this.auth() }, timeoutMs: 25000 });
    if (r.status === 401 || r.status === 403) throw new Error(this.source.token ? tr("Clé API refusée ou sans les droits de lecture") : tr("Identifiant ou mot de passe refusé"));
    if (!r.ok) throw new Error(tr("{0} : erreur HTTP {1}", [this.source.name, r.status]));
    try {
      return JSON.parse(r.text) as T;
    } catch {
      throw new Error(tr("Cette adresse ne répond pas comme un serveur RomM"));
    }
  }

  private async platforms(): Promise<Platform[]> {
    if (!this.consoles || Date.now() - this.consoles.at > 300_000) this.consoles = { at: Date.now(), list: await this.call<Platform[]>('/platforms') };
    return this.consoles.list;
  }

  private item(r: Rom): MediaItem {
    const m = r.metadatum;
    const year = m?.first_release_date ? new Date(m.first_release_date).getUTCFullYear() : undefined;
    const shot = this.abs(r.merged_screenshots?.[0]);
    const system = r.platform_display_name ?? r.platform_name;
    return {
      id: `${this.source.id}:r-${r.id}`,
      provider: this.source.id,
      type: 'game',
      title: r.name || r.fs_name_no_tags || r.fs_name,
      year: year && year > 1950 ? year : undefined,
      overview: r.summary || undefined,
      poster: this.abs(r.path_cover_large || r.path_cover_small) ?? this.abs(r.url_cover),
      backdrop: shot,
      genres: m?.genres?.length ? m.genres : undefined,
      studio: m?.companies?.[0],
      rating: m?.average_rating ? Math.round(m.average_rating) / 10 : undefined,
      dateAdded: r.created_at,
      libraryId: `p-${r.platform_id}`,
      libraryName: system,
      size: r.fs_size_bytes,
      watched: ['finished', 'completed_100'].includes(r.rom_user?.status ?? '') || undefined,
      extra: { console: system, slug: r.platform_slug, playable: !!consoleFor(r.platform_slug) && !r.missing_from_fs, lastPlayed: r.rom_user?.last_played ?? undefined },
    };
  }

  private async roms(q: Record<string, string | number>): Promise<{ items: MediaItem[]; total: number }> {
    // Les petites aides de l'interface web de RomM ne servent pas ici : sans elles, la réponse est bien plus légère
    const p = new URLSearchParams({ with_char_index: 'false', with_rom_id_index: 'false', with_provider_metadata: 'false' });
    for (const [k, v] of Object.entries(q)) p.set(k, String(v));
    const r = await this.call<{ items: Rom[]; total?: number | null } | Rom[]>(`/roms?${p}`);
    const list = Array.isArray(r) ? r : r.items;
    return { items: list.map((x) => this.item(x)), total: (Array.isArray(r) ? undefined : r.total) ?? list.length };
  }

  async health() {
    try {
      const n = (await this.platforms()).reduce((a, p) => a + (p.rom_count ?? 0), 0);
      return { ok: true, detail: tr("{0} jeux", [n]) };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }
  async listLibraries(): Promise<Library[]> {
    return (await this.platforms())
      .filter((p) => p.rom_count !== 0)
      .map((p) => ({ id: `p-${p.id}`, provider: this.source.id, name: p.display_name || p.custom_name || p.name, type: 'game', itemCount: p.rom_count }));
  }
  async listItems(libraryId: string, opts: ListOpts = {}): Promise<ListResult> {
    const id = libraryId.replace(/^p-/, '');
    const sort = SORT[opts.sort ?? 'title'] ?? 'name';
    // Le nom du filtre a changé d'une version de RomM à l'autre : l'inconnu est ignoré
    return this.roms({ platform_id: id, platform_ids: id, limit: opts.limit ?? 50, offset: opts.offset ?? 0, order_by: sort, order_dir: opts.order ?? 'asc' });
  }
  private detail = (localId: string) => this.call<Rom>(`/roms/${encodeURIComponent(localId.replace(/^r-/, ''))}`);
  async getItem(localId: string): Promise<MediaItem | null> {
    return localId.startsWith('r-') ? this.item(await this.detail(localId)) : null;
  }
  async getChildren(): Promise<MediaItem[]> {
    return [];
  }
  async search(q: string, limit = 30): Promise<MediaItem[]> {
    return (await this.roms({ search_term: q, limit, offset: 0 })).items.slice(0, limit);
  }
  async searchIn(q: string, limit: number, libraryIds: string[]): Promise<MediaItem[]> {
    return (await this.roms({ search_term: q, limit: 100, offset: 0 })).items.filter((i) => libraryIds.includes(i.libraryId!)).slice(0, limit);
  }
  async homeRows(): Promise<HomeRow[]> {
    const get = (order_by: string) => this.roms({ order_by, order_dir: 'desc', limit: 20, offset: 0 }).then((r) => r.items).catch(() => []);
    const [played, added] = await Promise.all([get('last_played'), get('created_at')]);
    const recent = played.filter((i) => i.extra?.lastPlayed);
    const rows: HomeRow[] = [];
    if (recent.length) rows.push({ id: `${this.source.id}:played-games`, title: tr("Continuer à jouer"), items: recent, priority: 3 });
    if (added.length) rows.push({ id: `${this.source.id}:games-added`, title: tr("Derniers jeux ajoutés"), items: added, priority: 20 });
    return rows;
  }
  async getStreamInfo(): Promise<StreamInfo> {
    throw new Error(tr("Un jeu s'ouvre avec le bouton Jouer"));
  }

  async game(localId: string): Promise<GameInfo> {
    const r = await this.detail(localId);
    const headers = this.auth();
    const file = (a: Asset): GameFile & { at: string; emulator?: string } => ({ name: a.file_name, size: a.file_size_bytes, url: this.abs(a.download_path)!, headers, at: a.updated_at, emulator: a.emulator ?? undefined });
    const newest = (l: Asset[] | undefined, ok: (a: Asset) => boolean) => (l ?? []).filter((a) => !a.missing_from_fs && ok(a)).sort((a, b) => +new Date(b.updated_at) - +new Date(a.updated_at)).map(file);
    const several = r.has_multiple_files ?? r.multi ?? (r.files?.length ?? 1) > 1;
    const single = r.files?.length === 1 ? r.files[0] : undefined;
    const name = single?.file_name ?? r.fs_name;
    const bios = (await this.platforms().catch(() => [])).find((p) => p.id === r.platform_id)?.firmware ?? [];
    return {
      item: this.item(r),
      slug: r.platform_slug,
      // Plusieurs fichiers (disques, cue + bin) : le serveur les envoie dans une archive zip
      rom: { name: several ? `${plainName(name)}.zip` : name, size: single?.file_size_bytes ?? r.fs_size_bytes ?? 0, url: `${this.base}/api/roms/${r.id}/content/${encodeURIComponent(name)}`, headers },
      bios: bios.filter((f) => !f.missing_from_fs).map((f) => ({ name: f.file_name, size: f.file_size_bytes, url: `${this.base}/api/firmware/${f.id}/content/${encodeURIComponent(f.file_name)}`, headers })),
      saves: newest(r.user_saves, (a) => /\.(srm|sav)$/i.test(a.file_name) && a.file_size_bytes < 20e6),
      states: newest(r.user_states, (a) => /\.state\d*$/i.test(a.file_name) || /\.state\b/i.test(a.file_name)),
      saveName: plainName(r.fs_name_no_ext ?? name.replace(/\.[^.]+$/, '')),
      putSave: (data, core, fileName) => this.upload(`/saves?rom_id=${r.id}&emulator=${core}&slot=MediaHub&autocleanup=true&autocleanup_limit=10`, 'saveFile', fileName, data),
      putState: (data, core, fileName) => this.upload(`/states?rom_id=${r.id}&emulator=${core}`, 'stateFile', fileName, data),
      played: async () => {
        await this.call(`/roms/${r.id}/props?update_last_played=true`, { method: 'PUT', body: { update_last_played: true, data: {} } });
      },
    };
  }

  private async upload(path: string, field: string, fileName: string, data: Uint8Array): Promise<string | undefined> {
    const url = `${this.base}/api${path}`;
    let status: number;
    let body: unknown;
    if (Capacitor.isNativePlatform()) {
      let bin = '';
      for (let i = 0; i < data.length; i += 0x8000) bin += String.fromCharCode(...data.subarray(i, i + 0x8000));
      const boundary = `umh${Math.random().toString(36).slice(2)}`;
      const r = await nativeHttp({
        url, method: 'POST', dataType: 'formData', connectTimeout: 20000, readTimeout: 60000,
        headers: { ...this.auth(), 'Content-Type': `multipart/form-data; boundary=${boundary}` },
        data: [{ key: field, value: btoa(bin), type: 'base64File', contentType: 'application/octet-stream', fileName }],
      });
      status = r.status;
      body = r.data;
    } else {
      const f = new FormData();
      f.append(field, new Blob([data as BlobPart]), fileName);
      const r = await fetch(url, { method: 'POST', headers: this.auth(), body: f });
      status = r.status;
      body = await r.json().catch(() => null);
    }
    if (status < 200 || status >= 300) throw new Error(tr("{0} : erreur HTTP {1}", [this.source.name, status]));
    const j = (typeof body === 'string' ? JSON.parse(body || 'null') : body) as { updated_at?: string } | null;
    return j?.updated_at;
  }
}
