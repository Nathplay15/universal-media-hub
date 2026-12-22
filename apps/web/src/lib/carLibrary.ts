import { Capacitor } from '@capacitor/core';
import type { MediaItem } from '@umh/types';
import { Music, type CarNode } from '../plugins';
import { editablePlaylists, getChildren, getSources, getStream, listItems, listLibraries, quickAudio } from '../direct/engine';
import { nativeCanPlay } from '../player/nativeVideo';
import { downloadsStore } from './downloads';
import { favoritesStore, historyStore, settingsStore } from './store';
import { isKids } from './profiles';
import { tr } from '../i18n';

/**
 * Android Auto : la voiture doit pouvoir lancer de la musique sans que l'app soit ouverte. L'app dépose donc une
 * copie légère de la bibliothèque (téléchargements, récents, playlists, derniers albums, podcasts, radios) que le
 * service de lecture montre et joue tout seul. Refaite deux fois par jour.
 */
const KEY = 'umh_car_at';
const EVERY = 12 * 3600_000;
const MAX = 80;
export type CarTree = Record<string, CarNode[]>;
type Resolve = (it: MediaItem) => Promise<{ url: string; hls?: boolean } | null>;

const AUDIO = new Set(['track', 'book', 'podcast', 'episode', 'channel']);

/** Titres d'un dossier, prêts à lire ; `id` = dossier#rang (le service retrouve ainsi la suite du dossier) */
export async function carTracks(folder: string, items: MediaItem[], resolve: Resolve): Promise<CarNode[]> {
  const out: CarNode[] = [];
  const list = items.filter((i) => AUDIO.has(i.type) && !i.isFolder).slice(0, MAX);
  for (let i = 0; i < list.length; i += 6) {
    const got = await Promise.all(list.slice(i, i + 6).map((it) => resolve(it).catch(() => null)));
    got.forEach((s, j) => {
      const it = list[i + j];
      if (s && nativeCanPlay(s.url)) out.push({ id: `${folder}#${out.length}`, ref: it.id, kind: it.type, title: it.title, artist: it.artist ?? it.seriesTitle ?? '', album: it.album ?? '', art: it.poster ?? it.thumb, url: s.url, ...(s.hls ? { hls: true } : {}) });
    });
  }
  return out;
}

/** Assemble l'arbre : dossiers vides retirés */
export function carTree(sections: { id: string; title: string; tracks?: CarNode[]; folders?: { node: CarNode; tracks: CarNode[] }[] }[]): CarTree {
  const tree: CarTree = { root: [] };
  for (const s of sections) {
    const folders = s.folders?.filter((f) => f.tracks.length) ?? [];
    if (!s.tracks?.length && !folders.length) continue;
    tree.root.push({ id: s.id, title: s.title, folder: true });
    tree[s.id] = s.tracks?.length ? s.tracks : folders.map((f) => f.node);
    for (const f of folders) tree[f.node.id] = f.tracks;
  }
  return tree;
}

const resolve: Resolve = async (it) => {
  const q = await quickAudio(it.id).catch(() => null);
  if (q) return q;
  const s = await getStream(it.id, { native: true });
  // En-têtes, plusieurs fichiers, fichier local de la page : pas lisible sans l'app
  if (!s.url || s.extra?.headers || s.extra?.parts || /^(blob:|https?:\/\/(localhost|127\.))/.test(s.url)) return null;
  return { url: s.url, hls: s.kind === 'hls' || /\.m3u8/i.test(s.url) };
};

async function folders(prefix: string, list: MediaItem[]): Promise<{ node: CarNode; tracks: CarNode[] }[]> {
  const out = [];
  for (const [i, it] of list.entries()) {
    const id = `${prefix}${i}`;
    const kids = await getChildren(it.id).catch(() => [] as MediaItem[]);
    out.push({ node: { id, title: it.title, artist: it.artist ?? '', art: it.poster ?? it.thumb, folder: true }, tracks: await carTracks(id, kids, resolve) });
  }
  return out;
}

async function build(): Promise<CarTree> {
  const sources = (await getSources()).filter((s) => s.enabled);
  const libs = await listLibraries().catch(() => []);
  const recent = Object.values(historyStore.get())
    .filter((h) => ['track', 'podcast'].includes(h.item.type) || !!h.item.extra?.podcast)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((h) => h.item);
  const local = Object.values(downloadsStore.get()).filter((d) => d.state === 'done').map((d) => d.item);
  const playlists: MediaItem[] = [];
  for (const s of sources) {
    for (const p of await editablePlaylists(s.id).catch(() => [])) {
      if (p.kind !== 'video') playlists.push({ id: p.id.includes(':') ? p.id : `${s.id}:${p.id}`, provider: s.id, type: 'playlist', title: p.title } as MediaItem);
    }
  }
  const albums: MediaItem[] = [];
  for (const l of libs.filter((x) => x.type === 'album').slice(0, 3)) albums.push(...(await listItems(l.provider, l.id, { sort: 'dateAdded', order: 'desc', limit: 12 }).catch(() => ({ items: [] as MediaItem[] }))).items.filter((x) => x.type === 'album'));
  const shows: MediaItem[] = [];
  for (const l of libs.filter((x) => x.type === 'podcast').slice(0, 3)) shows.push(...(await listItems(l.provider, l.id, { limit: 12 }).catch(() => ({ items: [] as MediaItem[] }))).items.filter((x) => x.type === 'podcast'));
  const radios = Object.values(favoritesStore.get()).map((f) => f.item).filter((i) => i.extra?.radio);
  return carTree([
    { id: 'recent', title: tr("Écoutés récemment"), tracks: await carTracks('recent', recent.slice(0, 40), resolve) },
    { id: 'playlists', title: tr("Playlists"), folders: await folders('pl', playlists.slice(0, 15)) },
    { id: 'albums', title: tr("Albums récents"), folders: await folders('al', albums.slice(0, 20)) },
    { id: 'podcasts', title: tr("Podcasts"), folders: await folders('po', shows.slice(0, 12)) },
    { id: 'radios', title: tr("Radios"), tracks: await carTracks('radios', radios, resolve) },
    { id: 'local', title: tr("Téléchargements"), tracks: await carTracks('local', local, resolve) },
  ]);
}

const available = () => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Music') && !document.documentElement.classList.contains('tv');
let running = false;

export async function updateCarLibrary(force = false): Promise<void> {
  if (!available() || running) return;
  running = true;
  try {
    if (isKids || !settingsStore.get().carLibrary) {
      if (localStorage.getItem(KEY) !== '0') await Music.setLibrary({ tree: null });
      localStorage.setItem(KEY, '0');
      return;
    }
    if (!force && Date.now() - Number(localStorage.getItem(KEY) ?? 0) < EVERY) return;
    await Music.setLibrary({ tree: await build() });
    localStorage.setItem(KEY, String(Date.now()));
  } catch {
    /* au prochain passage */
  } finally {
    running = false;
  }
}

export function initCarLibrary(): void {
  if (!available()) return;
  window.setTimeout(() => void updateCarLibrary(), 60_000);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && window.setTimeout(() => void updateCarLibrary(), 20_000));
  let on = settingsStore.get().carLibrary;
  settingsStore.subscribe(() => {
    if (settingsStore.get().carLibrary === on) return;
    on = !on;
    void updateCarLibrary(true);
  });
}
