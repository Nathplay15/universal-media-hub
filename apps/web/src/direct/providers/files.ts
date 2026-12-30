import type { Library, ListOpts, ListResult, MediaItem, StreamInfo, SubtitleTrack } from '@umh/types';
import { Capacitor } from '@capacitor/core';
import type { DirectSource } from '../vault';
import { basicHeader, httpText } from '../http';
import { registerImageAuth } from '../../lib/nativeImage';
import { normalizeBaseUrl } from '../caps';
import { LanFiles, Dlna, MediaPicker, type PickedFile } from '../../plugins';
import { AUDIO_EXTS, SUB_EXTS, VIDEO_EXTS, extOf, fileToItem, isBook, isMediaFile, isPhoto, mimeFor, sortFileItems, type FileEntry } from '../util';
import type { DirectProvider, GameInfo, HomeRow, ReaderInfo } from '../types';
import { gameItem, phoneGame, phoneGameInfo } from '../../lib/phoneGames';
import { openBook } from '../../lib/bookFile';
import { noteShelf, resumeOn, shelfRow, shelfStore, withShelf } from '../../lib/bookShelf';
import { tr } from '../../i18n';
import { settingsStore } from '../../lib/store';

/** Base commune aux sources « système de fichiers » : navigation par dossiers, recherche récursive, sous-titres voisins. */
abstract class FsProvider implements DirectProvider {
  protected dirCache = new Map<string, { at: number; entries: FileEntry[] }>();

  constructor(public source: DirectSource) {}

  abstract health(): Promise<{ ok: boolean; error?: string; detail?: string }>;
  protected abstract listDir(path: string): Promise<FileEntry[]>;
  protected abstract openUrl(path: string): Promise<{ url: string; id?: string }>;
  protected abstract rootLabel(): string;

  /** Fichiers montrés dans les dossiers (les photos seulement si la source sait les afficher) */
  protected shows(name: string): boolean {
    return isMediaFile(name) || isBook(name);
  }

  protected toItem(e: FileEntry): MediaItem {
    return withShelf(fileToItem(this.source.id, e));
  }

  protected root(): string {
    const p = this.source.path?.trim() || '/';
    return p.startsWith('/') ? p : `/${p}`;
  }

  protected async list(path: string): Promise<FileEntry[]> {
    const c = this.dirCache.get(path);
    if (c && Date.now() - c.at < 30_000) return c.entries;
    const entries = (await this.listDir(path)).filter((e) => !e.name.startsWith('.') && e.name !== '@eaDir' && e.name !== '#recycle' && e.name !== '$RECYCLE.BIN');
    this.dirCache.set(path, { at: Date.now(), entries });
    return entries;
  }

  async listLibraries(): Promise<Library[]> {
    return [{ id: this.root(), provider: this.source.id, name: this.source.name || this.rootLabel(), type: 'folder' }];
  }

  async listItems(libraryId: string, opts: ListOpts = {}): Promise<ListResult> {
    const entries = await this.list(libraryId || this.root());
    const items = sortFileItems(entries.filter((e) => e.isDir || this.shows(e.name)).map((e) => this.toItem(e)));
    const offset = opts.offset ?? 0;
    const limit = opts.limit ?? 500;
    return { items: items.slice(offset, offset + limit), total: items.length };
  }

  protected parentOf(path: string): string {
    const p = path.replace(/\/+$/, '');
    const i = p.lastIndexOf('/');
    return i <= 0 ? '/' : p.slice(0, i + 1);
  }

  async getItem(localId: string): Promise<MediaItem | null> {
    const path = decodeURIComponent(localId);
    if (path === this.root() || path === '/') return { id: `${this.source.id}:${localId}`, provider: this.source.id, type: 'folder', title: this.source.name, isFolder: true, extra: { path, isDir: true } };
    const parent = this.parentOf(path);
    try {
      const entries = await this.list(parent);
      const norm = (s: string) => s.replace(/\/+$/, '');
      const e = entries.find((x) => norm(x.path) === norm(path));
      if (e) return this.toItem(e);
    } catch {
      /* parent illisible */
    }
    const name = path.replace(/\/+$/, '').split('/').pop() ?? path;
    const isDir = path.endsWith('/') || !extOf(name);
    return fileToItem(this.source.id, { name, path, isDir, size: 0 });
  }

  async getChildren(localId: string): Promise<MediaItem[]> {
    return (await this.listItems(decodeURIComponent(localId), { limit: 5000 })).items;
  }

  async search(q: string, limit = 40): Promise<MediaItem[]> {
    const ql = q.toLowerCase();
    const out: MediaItem[] = [];
    let visited = 0;
    const walk = async (path: string, depth: number): Promise<void> => {
      if (depth > 5 || out.length >= limit || visited > 150) return;
      visited++;
      let entries: FileEntry[] = [];
      try {
        entries = await this.list(path);
      } catch {
        return;
      }
      for (const e of entries) {
        if (out.length >= limit) return;
        if (e.name.toLowerCase().includes(ql) && (e.isDir || isMediaFile(e.name) || isBook(e.name))) out.push(this.toItem(e));
      }
      for (const e of entries) if (e.isDir) await walk(e.path, depth + 1);
    };
    await walk(this.root(), 0);
    return out;
  }

  /** Sous-titres posés à côté de la vidéo (film.srt, film.fr.srt…) */
  protected async siblingSubs(path: string): Promise<SubtitleTrack[]> {
    const name = path.split('/').pop() ?? '';
    const stem = name.replace(/\.[^.]+$/, '').toLowerCase();
    let entries: FileEntry[] = [];
    try {
      entries = await this.list(this.parentOf(path));
    } catch {
      return [];
    }
    const subs = entries.filter((e) => !e.isDir && SUB_EXTS.has(extOf(e.name)) && e.name.toLowerCase().startsWith(stem));
    const out: SubtitleTrack[] = [];
    for (const s of subs) {
      try {
        const { url } = await this.openUrl(s.path);
        const lang = s.name.slice(stem.length).replace(/\.[^.]+$/, '').replace(/^[._-]/, '');
        const fmt = extOf(s.name);
        out.push({ id: s.path, label: lang ? lang.toUpperCase() : tr("Externe"), language: lang || undefined, url, format: fmt === 'vtt' ? 'vtt' : fmt === 'srt' ? 'srt' : 'ass' });
      } catch {
        continue;
      }
    }
    return out;
  }

  async getStreamInfo(localId: string): Promise<StreamInfo> {
    const path = decodeURIComponent(localId);
    const { url, id } = await this.openUrl(path);
    const subtitles = VIDEO_EXTS.has(extOf(path)) ? await this.siblingSubs(path) : [];
    return { kind: 'direct', url, mimeType: mimeFor(path), subtitles, audioTracks: [], qualities: [], extra: { streamId: id, isAudio: AUDIO_EXTS.has(extOf(path)) } };
  }

  async getPages(localId: string): Promise<ReaderInfo> {
    const path = decodeURIComponent(localId);
    const item = (await this.getItem(localId))!;
    const { url } = await this.openUrl(path);
    // Taille et date dans la clé : un fichier remplacé sur le partage est repris
    return resumeOn(item, await openBook({ url, headers: this.bookHeaders(), key: `${item.id}|${item.size ?? ''}|${item.dateAdded ?? ''}` }));
  }
  protected bookHeaders(): Record<string, string> {
    return {};
  }
  async reportPage(localId: string, page: number, count: number): Promise<void> {
    const it = await this.getItem(localId);
    if (it) noteShelf(it, page, count);
  }
  async homeRows(): Promise<HomeRow[]> {
    return shelfRow(this.source.id);
  }

  /** Lecture d'un fichier voisin (pochette, etc.) — non utilisé partout */
  async childrenOfFolder(path: string): Promise<FileEntry[]> {
    return this.list(path);
  }
}

/* --------------------------------------------------------------- WebDAV ---- */

export function parsePropfind(xml: string, basePath: string): FileEntry[] {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  const out: FileEntry[] = [];
  const all = doc.getElementsByTagNameNS('*', 'response');
  const norm = (s: string) => s.replace(/\/+$/, '');
  let baseHrefPath = basePath;
  for (let i = 0; i < all.length; i++) {
    const r = all[i];
    const hrefEl = r.getElementsByTagNameNS('*', 'href')[0];
    if (!hrefEl) continue;
    let href = hrefEl.textContent ?? '';
    try {
      href = new URL(href, 'http://x').pathname;
    } catch {
      /* chemin relatif */
    }
    try {
      href = decodeURIComponent(href);
    } catch {
      /* déjà décodé */
    }
    if (i === 0 && norm(href).endsWith(norm(basePath))) baseHrefPath = href;
    if (norm(href) === norm(baseHrefPath) || norm(href) === norm(basePath)) continue;
    const name = norm(href).split('/').pop() ?? href;
    const isDir = r.getElementsByTagNameNS('*', 'collection').length > 0;
    const lenEl = r.getElementsByTagNameNS('*', 'getcontentlength')[0];
    const modEl = r.getElementsByTagNameNS('*', 'getlastmodified')[0];
    // Reconstruit le chemin relatif à la racine WebDAV configurée
    const prefix = norm(baseHrefPath).slice(0, Math.max(0, norm(baseHrefPath).length - norm(basePath).length));
    const rel = prefix && href.startsWith(prefix) ? href.slice(prefix.length) : href;
    const mod = modEl?.textContent ? new Date(modEl.textContent) : undefined;
    out.push({ name, path: rel.startsWith('/') ? rel : `/${rel}`, isDir, size: lenEl ? parseInt(lenEl.textContent ?? '0', 10) : 0, modified: mod && !isNaN(+mod) ? mod.toISOString() : undefined });
  }
  return out;
}

export class WebDavDirect extends FsProvider {
  constructor(source: DirectSource) {
    super(source);
    const a = this.auth();
    if (a) registerImageAuth(this.base, { Authorization: basicHeader(a) });
  }

  private get base(): string {
    return normalizeBaseUrl(this.source.baseUrl);
  }

  /** Nextcloud : miniatures calculées par le serveur (et conversion des HEIC) */
  private preview(path: string, size: number): string | null {
    const m = /^(.*)\/remote\.php\/(?:dav\/files\/[^/]+|webdav)(\/.*)?$/.exec(this.base);
    if (!m) return null;
    return `${m[1]}/index.php/core/preview?file=${encodeURIComponent(decodeURIComponent(m[2] ?? '') + path)}&x=${size}&y=${size}&a=1`;
  }

  protected shows(name: string): boolean {
    return isMediaFile(name) || isBook(name) || (isPhoto(name) && (!/\.hei[cf]$/i.test(name) || !!this.preview('/', 1)));
  }

  protected toItem(e: FileEntry): MediaItem {
    const it = super.toItem(e);
    if (it.type !== 'photo') return it;
    const full = this.base + this.encodePath(e.path);
    return { ...it, poster: this.preview(e.path, 400) ?? full, backdrop: this.preview(e.path, 2048) ?? full, extra: { ...it.extra, takenAt: e.modified } };
  }

  /** Photos au hasard : dossiers tirés au sort, sans parcourir tout le disque */
  async photos(limit: number): Promise<MediaItem[]> {
    const todo = [this.root()];
    const out: MediaItem[] = [];
    for (let n = 0; todo.length && n < 40 && out.length < limit; n++) {
      const dir = todo.splice(Math.floor(Math.random() * todo.length), 1)[0];
      const l = await this.list(dir).catch(() => []);
      todo.push(...l.filter((e) => e.isDir).map((e) => e.path));
      const pics = l.filter((e) => !e.isDir && isPhoto(e.name) && this.shows(e.name));
      // Quelques-unes par dossier, pour varier
      for (let k = 0; k < 12 && pics.length; k++) out.push(this.toItem(pics.splice(Math.floor(Math.random() * pics.length), 1)[0]));
    }
    return out.slice(0, limit);
  }

  private auth(): string | undefined {
    return this.source.username ? `${this.source.username}:${this.source.password ?? ''}` : undefined;
  }

  protected rootLabel(): string {
    return tr("WebDAV · {0}", [this.base.replace(/^https?:\/\//, '')]);
  }

  protected root(): string {
    return '/';
  }

  protected bookHeaders(): Record<string, string> {
    // App Android : l'adresse locale de l'app s'identifie déjà auprès du serveur
    const a = this.auth();
    return a && !Capacitor.isNativePlatform() ? { Authorization: basicHeader(a) } : {};
  }

  private encodePath(p: string): string {
    return p.split('/').map(encodeURIComponent).join('/');
  }

  async health() {
    try {
      const r = await httpText(this.base + '/', { method: 'PROPFIND', headers: { Depth: '0' }, auth: this.auth(), timeoutMs: 10000 });
      if (r.status === 401) return { ok: false, error: tr("Identifiants refusés (401)") };
      if (r.status >= 400) return { ok: false, error: `HTTP ${r.status}` };
      return { ok: true, detail: this.base };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }

  protected async listDir(path: string): Promise<FileEntry[]> {
    const p = path.endsWith('/') ? path : `${path}/`;
    const r = await httpText(this.base + this.encodePath(p), {
      method: 'PROPFIND',
      headers: { Depth: '1', 'Content-Type': 'application/xml' },
      auth: this.auth(),
      rawBody: '<?xml version="1.0"?><D:propfind xmlns:D="DAV:"><D:prop><D:resourcetype/><D:getcontentlength/><D:getlastmodified/></D:prop></D:propfind>',
    });
    if (!r.ok && r.status !== 207) throw new Error(tr("PROPFIND HTTP {0}", [r.status]));
    return parsePropfind(r.text, p);
  }

  async lanDownload(localId: string, fileName: string): Promise<{ id: string; path: string } | null> {
    if (!Capacitor.isNativePlatform() || !this.source.username) return null;
    return LanFiles.download({ type: 'http', url: this.base + this.encodePath(decodeURIComponent(localId)), user: this.source.username, pass: this.source.password, fileName, volume: settingsStore.get().downloadVolume });
  }

  protected async openUrl(path: string): Promise<{ url: string; id?: string }> {
    const url = this.base + this.encodePath(path);
    if (Capacitor.isNativePlatform() && this.source.username) {
      const r = await LanFiles.openStream({ type: 'http', url, user: this.source.username, pass: this.source.password });
      return { url: r.url, id: r.id };
    }
    return { url };
  }
}

/* ---------------------------------------------------- SMB / FTP / SFTP ---- */

export class LanDirect extends FsProvider {
  private conn(path: string) {
    return {
      type: this.source.type as 'smb' | 'ftp' | 'sftp',
      host: this.source.host,
      port: this.source.port ?? (this.source.type === 'smb' ? 445 : this.source.type === 'ftp' ? 21 : 22),
      domain: this.source.domain,
      share: this.source.share,
      user: this.source.username,
      pass: this.source.password,
      path,
    };
  }

  protected rootLabel(): string {
    return `${this.source.type.toUpperCase()} · ${this.source.host}${this.source.share ? `/${this.source.share}` : ''}`;
  }

  async health() {
    if (!Capacitor.isNativePlatform()) return { ok: false, error: 'SMB/FTP/SFTP : disponible uniquement dans l\'application Android' };
    try {
      const r = await LanFiles.ping(this.conn(this.root()));
      return r.ok ? { ok: true, detail: this.rootLabel() } : { ok: false, error: lanError(r.error) };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }

  protected async listDir(path: string): Promise<FileEntry[]> {
    if (!Capacitor.isNativePlatform()) throw new Error(tr("Disponible uniquement dans l'application Android"));
    const r = await LanFiles.browse(this.conn(path)).catch((e: Error) => { throw new Error(lanError(e.message)); });
    return r.items;
  }

  async lanDownload(localId: string, fileName: string): Promise<{ id: string; path: string } | null> {
    if (!Capacitor.isNativePlatform()) throw new Error(tr("Disponible uniquement dans l'application Android"));
    return LanFiles.download({ ...this.conn(decodeURIComponent(localId)), fileName, volume: settingsStore.get().downloadVolume });
  }

  protected async openUrl(path: string): Promise<{ url: string; id?: string }> {
    if (!Capacitor.isNativePlatform()) throw new Error(tr("Streaming réseau natif : application Android requise"));
    const r = await LanFiles.openStream(this.conn(path)).catch((e: Error) => { throw new Error(lanError(e.message)); });
    return { url: r.url, id: r.id };
  }
}

/** Le serveur SFTP n'a plus la même identité qu'à la première connexion : le mot de passe n'a pas été envoyé */
export const HOST_CHANGED = (): string => tr("Ce serveur SFTP n'a plus la même identité qu'avant. Le mot de passe n'a pas été envoyé. Si tu as réinstallé ce serveur, ouvre la source dans les réglages et enregistre-la à nouveau.");
function lanError(message?: string): string {
  return message?.includes('ssh-host-changed') ? HOST_CHANGED() : message ?? tr("Connexion refusée");
}

/* ------------------------------------------------------------ UPnP/DLNA ---- */

export class DlnaDirect implements DirectProvider {
  private known = new Map<string, MediaItem>();

  constructor(public source: DirectSource) {}

  async health() {
    if (!Capacitor.isNativePlatform()) return { ok: false, error: tr("DLNA : application Android requise") };
    try {
      const r = await Dlna.discover();
      if (!r.devices.length) return { ok: false, error: tr("Aucun serveur DLNA trouvé sur le réseau Wi-Fi") };
      return { ok: true, detail: tr("{0} serveur(s) : {1}", [r.devices.length, r.devices.map((d) => d.name).join(', ')]) };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }

  async listLibraries(): Promise<Library[]> {
    if (!Capacitor.isNativePlatform()) return [];
    const r = await Dlna.discover();
    return r.devices.map((d) => ({ id: d.id, provider: this.source.id, name: d.name, type: 'folder' as const }));
  }

  private toItem(deviceId: string, e: { id: string; title: string; isDir: boolean; url?: string; mime?: string; size?: number }): MediaItem {
    const isAudio = e.mime?.startsWith('audio') ?? false;
    const it = fileToItem(this.source.id, { name: e.isDir ? e.title : `${e.title}.${isAudio ? 'mp3' : 'mp4'}`, path: e.id, isDir: e.isDir, size: e.size ?? 0 });
    it.id = `${this.source.id}:${encodeURIComponent(deviceId)}|${encodeURIComponent(e.id)}`;
    it.title = e.isDir ? e.title : it.title || e.title;
    it.extra = { ...it.extra, deviceId, objectId: e.id, url: e.url, mime: e.mime, playable: !e.isDir && !!e.url };
    this.known.set(it.id, it);
    return it;
  }

  private split(localId: string): { deviceId: string; objectId: string } {
    const [d, o] = localId.split('|');
    return { deviceId: decodeURIComponent(d), objectId: o !== undefined ? decodeURIComponent(o) : '0' };
  }

  async listItems(libraryId: string, opts: ListOpts = {}): Promise<ListResult> {
    const r = await Dlna.browse({ deviceId: libraryId, objectId: '0' });
    const items = r.items.map((e) => this.toItem(libraryId, e));
    const offset = opts.offset ?? 0;
    const limit = opts.limit ?? 500;
    return { items: items.slice(offset, offset + limit), total: items.length };
  }

  async getItem(localId: string): Promise<MediaItem | null> {
    const id = `${this.source.id}:${localId}`;
    const k = this.known.get(id);
    if (k) return k;
    const { objectId } = this.split(localId);
    return { id, provider: this.source.id, type: 'folder', title: objectId === '0' ? this.source.name : objectId, isFolder: true };
  }

  async getChildren(localId: string): Promise<MediaItem[]> {
    const { deviceId, objectId } = this.split(localId);
    const r = await Dlna.browse({ deviceId, objectId });
    return r.items.map((e) => this.toItem(deviceId, e));
  }

  async search(): Promise<MediaItem[]> {
    return [];
  }

  async getStreamInfo(localId: string): Promise<StreamInfo> {
    const item = await this.getItem(localId);
    const url = item?.extra?.url as string | undefined;
    if (!url) throw new Error(tr("Élément sans URL de lecture : rouvre le dossier puis relance"));
    return { kind: 'direct', url, mimeType: item?.extra?.mime as string | undefined, subtitles: [], audioTracks: [], qualities: [] };
  }
}

/* ----------------------------------------------- Fichiers de l'appareil ---- */

/** Fichiers choisis sur l'appareil dans le navigateur (sélecteur web) : conservés le temps de la session. */
const deviceFiles = new Map<string, File>();
const deviceUrls = new Map<string, string>();

/**
 * Fichiers choisis avec le sélecteur Android : adresses content:// gardées d'un lancement à l'autre
 * (autorisation persistante), lues par ExoPlayer pour la vidéo.
 */
interface UriFile { uri: string; name: string; size: number; mime?: string; added: number }
const URI_KEY = 'umh_device_uris';
function loadUris(): UriFile[] {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(URI_KEY) ?? '[]') as UriFile[];
  } catch {
    return [];
  }
}
function saveUris(l: UriFile[]): void {
  globalThis.localStorage?.setItem(URI_KEY, JSON.stringify(l.slice(0, 300)));
}
const uriKey = (uri: string) => `uri:${uri}`;
function uriItem(f: UriFile): MediaItem {
  // Nom sans extension (certains fournisseurs) : le type annoncé la donne
  const ext = !isBook(f.name) && /^application\/(pdf|epub)/.exec(f.mime ?? '')?.[1];
  return withShelf(fileToItem('device', { name: ext ? `${f.name}.${ext}` : f.name, path: uriKey(f.uri), isDir: false, size: Math.max(0, f.size), modified: new Date(f.added).toISOString() }));
}

/** Sélecteur natif disponible (app Android) */
export function nativePickerAvailable(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('MediaPicker');
}

/** Ouvre le sélecteur Android ; renvoie les éléments ajoutés (vide si annulé) */
export async function pickDeviceFiles(books = false): Promise<MediaItem[]> {
  const { files } = await MediaPicker.pick({ books });
  const added = addDeviceUris(files);
  return books ? added.filter((i) => i.type === 'comic') : added;
}

export function addDeviceUris(files: PickedFile[]): MediaItem[] {
  const now = Date.now();
  const added: UriFile[] = files.filter((f) => isMediaFile(f.name) || isBook(f.name) || /^application\/(pdf|epub\+zip)$/.test(f.mime ?? '') || /^(video|audio)\//.test(f.mime ?? '')).map((f, i) => ({ uri: f.uri, name: f.name, size: f.size, mime: f.mime, added: now + i }));
  const keep = loadUris().filter((x) => !added.some((a) => a.uri === x.uri));
  saveUris([...added, ...keep]);
  return added.map(uriItem);
}

/** Retire un fichier de la liste (et rend l'autorisation au système) */
export function forgetDeviceFile(localId: string): void {
  const key = decodeURIComponent(localId);
  if (key.startsWith('uri:')) {
    const uri = key.slice(4);
    saveUris(loadUris().filter((x) => x.uri !== uri));
    if (nativePickerAvailable()) void MediaPicker.release({ uri }).catch(() => {});
  } else deviceFiles.delete(key);
  shelfStore.set((s) => {
    const { [`device:${localId}`]: _gone, ...rest } = s;
    return rest;
  });
}

export function addDeviceFiles(files: FileList | File[]): MediaItem[] {
  const out: MediaItem[] = [];
  for (const f of Array.from(files)) {
    const key = `${f.name}|${f.size}|${f.lastModified}`;
    deviceFiles.set(key, f);
    const it = fileToItem('device', { name: f.name, path: key, isDir: false, size: f.size, modified: new Date(f.lastModified).toISOString() });
    out.push(it);
  }
  return out;
}

export function listDeviceFiles(): MediaItem[] {
  const web = [...deviceFiles.entries()].map(([key, f]) => withShelf(fileToItem('device', { name: f.name, path: key, isDir: false, size: f.size, modified: new Date(f.lastModified).toISOString() })));
  return sortFileItems([...loadUris().map(uriItem), ...web]);
}

export class DeviceDirect implements DirectProvider {
  constructor(public source: DirectSource) {}
  async health() {
    return { ok: true, detail: tr("Fichiers ouverts depuis le téléphone") };
  }
  async listLibraries(): Promise<Library[]> {
    return [];
  }
  async listItems(): Promise<ListResult> {
    const items = listDeviceFiles();
    return { items, total: items.length };
  }
  async getItem(localId: string): Promise<MediaItem | null> {
    const g = phoneGame(localId);
    if (g) return gameItem(g);
    const key = decodeURIComponent(localId);
    if (key.startsWith('uri:')) {
      const u = loadUris().find((x) => uriKey(x.uri) === key);
      return u ? uriItem(u) : null;
    }
    const f = deviceFiles.get(key);
    return f ? withShelf(fileToItem('device', { name: f.name, path: key, isDir: false, size: f.size })) : null;
  }
  async getChildren(): Promise<MediaItem[]> {
    return [];
  }
  async search(q: string): Promise<MediaItem[]> {
    return listDeviceFiles().filter((i) => i.title.toLowerCase().includes(q.toLowerCase()));
  }
  async game(localId: string): Promise<GameInfo> {
    const g = phoneGame(localId);
    if (!g) throw new Error(tr("Ce jeu n'est plus dans « Mes jeux »"));
    return phoneGameInfo(g);
  }
  async getPages(localId: string): Promise<ReaderInfo> {
    const key = decodeURIComponent(localId);
    const item = await this.getItem(localId);
    if (!item) throw new Error(tr("Fichier plus disponible : ajoute-le à nouveau depuis « Mes livres »"));
    const uri = key.startsWith('uri:') ? key.slice(4) : undefined;
    if (uri && !(await MediaPicker.check({ uri }).catch(() => ({ ok: true }))).ok) {
      forgetDeviceFile(localId);
      throw new Error(tr("Ce fichier a été déplacé ou supprimé du téléphone"));
    }
    return resumeOn(item, await openBook({ uri, blob: deviceFiles.get(key), key: item.id }));
  }
  async reportPage(localId: string, page: number, count: number): Promise<void> {
    const it = await this.getItem(localId);
    if (it) noteShelf(it, page, count);
  }
  async getStreamInfo(localId: string, opts: { native?: boolean } = {}): Promise<StreamInfo> {
    const key = decodeURIComponent(localId);
    if (key.startsWith('uri:')) {
      const u = loadUris().find((x) => uriKey(x.uri) === key);
      if (!u) throw new Error(tr("Fichier plus disponible : rouvre-le depuis « Fichiers du téléphone »"));
      if (nativePickerAvailable() && !(await MediaPicker.check({ uri: u.uri }).catch(() => ({ ok: true }))).ok) {
        forgetDeviceFile(localId);
        throw new Error(tr("Ce fichier a été déplacé ou supprimé du téléphone"));
      }
      const audio = AUDIO_EXTS.has(extOf(u.name)) || (u.mime ?? '').startsWith('audio/');
      // Vidéo : ExoPlayer lit l'adresse content:// telle quelle ; son et lecteur web : via le serveur local de l'app
      const web = Capacitor.convertFileSrc(u.uri);
      // (si ExoPlayer échoue sur ce fichier, le lecteur web le redemande sans `native`)
      return { kind: 'direct', url: audio || !opts.native ? web : u.uri, mimeType: u.mime || mimeFor(u.name), subtitles: [], audioTracks: [], qualities: [], extra: { isAudio: audio } };
    }
    const f = deviceFiles.get(key);
    if (!f) throw new Error(tr("Fichier plus disponible : rouvre-le depuis « Fichiers du téléphone »"));
    let url = deviceUrls.get(key);
    if (!url) {
      url = URL.createObjectURL(f);
      deviceUrls.set(key, url);
    }
    return { kind: 'direct', url, mimeType: f.type || mimeFor(f.name), subtitles: [], audioTracks: [], qualities: [], extra: { isAudio: AUDIO_EXTS.has(extOf(f.name)) } };
  }
}
