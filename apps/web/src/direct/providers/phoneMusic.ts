/** Musique déjà présente sur l'appareil (bibliothèque d'Android) : albums, artistes et titres */
import { Capacitor } from '@capacitor/core';
import type { Library, ListOpts, ListResult, MediaItem, StreamInfo } from '@umh/types';
import type { DirectSource } from '../vault';
import type { DirectProvider, HomeRow } from '../types';
import { MediaPicker, type PhoneTrack } from '../../plugins';
import { tr } from '../../i18n';
import { pageLocal } from '../util';

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const URI = 'content://media/external/audio/';

export function albumsOf(tracks: PhoneTrack[]): { id: string; title: string; artist: string; artistIds: string[]; tracks: PhoneTrack[]; added: number; year?: number }[] {
  const by = new Map<string, PhoneTrack[]>();
  for (const t of tracks) by.set(t.albumId, [...(by.get(t.albumId) ?? []), t]);
  return [...by].map(([id, l]) => {
    const names = [...new Set(l.map((t) => t.artist).filter(Boolean))];
    return { id, title: l[0].album, artist: names.length === 1 ? names[0] : names.length ? tr("Artistes divers") : '', artistIds: [...new Set(l.map((t) => t.artistId))], tracks: l.sort((a, b) => a.track - b.track || a.title.localeCompare(b.title, undefined, { numeric: true })), added: Math.max(...l.map((t) => t.added)), year: l.find((t) => t.year)?.year || undefined };
  });
}

/** Une seule demande d'autorisation par ouverture de l'app */
let asked = false;

export class PhoneMusicDirect implements DirectProvider {
  private got: { at: number; p: Promise<PhoneTrack[]> } | null = null;
  constructor(public source: DirectSource) {}

  private tracks(): Promise<PhoneTrack[]> {
    if (this.got && Date.now() - this.got.at < 5 * 60_000) return this.got.p;
    const p = (async () => {
      if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('MediaPicker')) throw new Error(tr("Disponible dans l'application Android."));
      const ask = !asked;
      asked = true;
      const r = await MediaPicker.music({ ask });
      if (!r.allowed) throw new Error(tr("Autorise l'accès à la musique dans les réglages d'Android (Applications, Media Hub, Autorisations)"));
      return r.tracks;
    })();
    this.got = { at: Date.now(), p };
    p.catch(() => {
      if (this.got?.p === p) this.got = null;
    });
    return p;
  }

  private art = (album: string) => Capacitor.convertFileSrc(`${URI}albumart/${album}`);
  private id = (x: string) => `${this.source.id}:${x}`;
  private song = (t: PhoneTrack): MediaItem => ({
    id: this.id(`so-${t.id}`), provider: this.source.id, type: 'track', title: t.title, artist: t.artist || undefined, album: t.album, albumId: this.id(`al-${t.albumId}`),
    // Android range le disque dans les milliers : 2005 = disque 2, piste 5
    episodeNumber: t.track % 1000 || undefined, seasonNumber: Math.floor(t.track / 1000) || undefined,
    duration: t.duration || undefined, year: t.year || undefined, poster: this.art(t.albumId), dateAdded: new Date(t.added * 1000).toISOString(),
  });
  private album = (a: ReturnType<typeof albumsOf>[number]): MediaItem => ({
    id: this.id(`al-${a.id}`), provider: this.source.id, type: 'album', title: a.title, artist: a.artist || undefined, year: a.year, poster: this.art(a.id), childCount: a.tracks.length,
    duration: a.tracks.reduce((n, t) => n + t.duration, 0), dateAdded: new Date(a.added * 1000).toISOString(), isFolder: true,
  });
  private artists(tracks: PhoneTrack[]): MediaItem[] {
    const by = new Map<string, PhoneTrack[]>();
    for (const t of tracks) if (t.artist) by.set(t.artistId, [...(by.get(t.artistId) ?? []), t]);
    return [...by].map(([id, l]) => ({ id: this.id(`ar-${id}`), provider: this.source.id, type: 'artist' as const, title: l[0].artist, poster: this.art(l[0].albumId), childCount: new Set(l.map((t) => t.albumId)).size, isFolder: true }));
  }

  async health() {
    try {
      const t = await this.tracks();
      return { ok: true, detail: tr("{0} titres", [t.length]) };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }
  async listLibraries(): Promise<Library[]> {
    const lib = (id: string, name: string, type: Library['type']) => ({ id, provider: this.source.id, name, type });
    return [lib('albums', tr("Albums"), 'album'), lib('artists', tr("Artistes"), 'artist'), lib('tracks', tr("Tous les titres"), 'track')];
  }
  async listItems(libraryId: string, opts: ListOpts = {}): Promise<ListResult> {
    const t = await this.tracks();
    return pageLocal(libraryId === 'artists' ? this.artists(t) : libraryId === 'tracks' ? t.map(this.song) : albumsOf(t).map(this.album), opts);
  }
  async getItem(localId: string): Promise<MediaItem | null> {
    const t = await this.tracks();
    const id = localId.slice(3);
    if (localId.startsWith('al-')) return albumsOf(t.filter((x) => x.albumId === id)).map(this.album)[0] ?? null;
    if (localId.startsWith('ar-')) return this.artists(t.filter((x) => x.artistId === id))[0] ?? null;
    const s = t.find((x) => x.id === id);
    return s ? this.song(s) : null;
  }
  async getChildren(localId: string): Promise<MediaItem[]> {
    const t = await this.tracks();
    const id = localId.slice(3);
    if (localId.startsWith('al-')) return albumsOf(t.filter((x) => x.albumId === id))[0]?.tracks.map(this.song) ?? [];
    return localId.startsWith('ar-') ? albumsOf(t.filter((x) => x.artistId === id)).sort((a, b) => (b.year ?? 0) - (a.year ?? 0)).map(this.album) : [];
  }
  async search(q: string, limit = 40): Promise<MediaItem[]> {
    const t = await this.tracks();
    const f = fold(q.trim());
    const hit = (...s: string[]) => s.some((x) => fold(x).includes(f));
    return [...this.artists(t).filter((a) => hit(a.title)), ...albumsOf(t).filter((a) => hit(a.title, a.artist)).map(this.album), ...t.filter((x) => hit(x.title, x.artist)).map(this.song)].slice(0, limit);
  }
  async homeRows(): Promise<HomeRow[]> {
    const items = albumsOf(await this.tracks()).sort((a, b) => b.added - a.added).slice(0, 20).map(this.album);
    return items.length ? [{ id: `${this.source.id}:latest`, title: tr("Musique de l'appareil"), items, shape: 'square', priority: 8 }] : [];
  }
  async getStreamInfo(localId: string, opts: { native?: boolean } = {}): Promise<StreamInfo> {
    const uri = `${URI}media/${localId.slice(3)}`;
    return { kind: 'direct', url: opts.native ? uri : Capacitor.convertFileSrc(uri), subtitles: [], audioTracks: [], qualities: [], extra: { isAudio: true } };
  }
}
