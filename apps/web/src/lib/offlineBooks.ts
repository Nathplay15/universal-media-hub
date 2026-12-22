/**
 * BD, mangas et livres (Kavita, Komga) lisibles hors ligne : les pages sont copiées dans l'app
 * (IndexedDB), la progression lue sans réseau est renvoyée au serveur au retour de la connexion.
 */
import type { MediaItem } from '@umh/types';
import type { ReaderInfo } from '../direct/types';
import { httpBlob } from '../direct/http';
import { authFor } from './nativeImage';
import { getPage, hasPage, putPage } from './bookPages';
import { downloadOf, downloadsStore, type DownloadEntry } from './downloads';
import { createStore } from './store';

const SHOWABLE = /^image\/(jpe?g|png|webp|gif|avif|bmp)/i;

function update(ref: string, patch: Partial<DownloadEntry>): void {
  downloadsStore.set((cur) => (cur[ref] ? { ...cur, [ref]: { ...cur[ref], ...patch } } : cur));
}

async function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(b);
  });
}

/** Chapitre de livre : les images sont intégrées au HTML pour s'afficher sans réseau */
async function inlineImages(html: string, base: string): Promise<string> {
  const re = /(<img[^>]+src=|<image[^>]+(?:xlink:)?href=)(["'])([^"']+)\2/gi;
  const urls = new Set<string>();
  for (const m of html.matchAll(re)) if (!m[3].startsWith('data:')) urls.add(m[3]);
  const map = new Map<string, string>();
  for (const u of urls) {
    try {
      const abs = new URL(u.replace(/&amp;/g, '&'), base).href;
      map.set(u, await blobToDataUrl(await httpBlob(abs, { headers: authFor(abs), timeoutMs: 30000 })));
    } catch {
      /* image manquante : le texte reste lisible */
    }
  }
  return html.replace(re, (all, a: string, q: string, u: string) => (map.has(u) ? `${a}${q}${map.get(u)}${q}` : all));
}

async function fetchPage(info: ReaderInfo, i: number): Promise<{ v: Blob | { html: string; base: string }; size: number }> {
  if (info.book) {
    const c = await info.book(i);
    const html = await inlineImages(c.html, c.base);
    return { v: { html, base: c.base }, size: html.length };
  }
  const url = info.resolveUrl ? await info.resolveUrl(i) : info.pageUrl(i);
  let b = await httpBlob(url, { headers: authFor(url), timeoutMs: 40000 }).catch((e: Error) => {
    if (!info.altUrl) throw e;
    return null;
  });
  // Format que le téléphone ne sait pas afficher (JPEG XL, HEIF…) : version convertie par le serveur
  if ((!b || !SHOWABLE.test(b.type)) && info.altUrl) {
    const alt = info.altUrl(i);
    b = await httpBlob(alt, { headers: authFor(alt), timeoutMs: 40000 });
  }
  return { v: b!, size: b!.size };
}

const running = new Set<string>();

/** Copie toutes les pages (reprend là où il s'était arrêté) ; `info` vient du lecteur en ligne */
export async function downloadPages(it: MediaItem, info: ReaderInfo): Promise<void> {
  const ref = it.id;
  if (!downloadOf(ref)) {
    downloadsStore.set((cur) => ({
      ...cur,
      [ref]: { ref, item: { ...it, progress: undefined }, dmId: -1, path: '', state: 'queued', bytes: 0, total: 0, addedAt: new Date().toISOString(), kind: 'pages', mode: info.book ? 'book' : 'images', direction: info.direction, pages: info.count, pagesDone: 0, estimated: true },
    }));
  }
  if (running.has(ref)) return;
  running.add(ref);
  update(ref, { state: 'running' });
  let next = 0;
  let failedPage: string | null = null;
  const worker = async () => {
    while (next < info.count && !failedPage) {
      const i = next++;
      if (!downloadOf(ref)) return; // supprimé pendant le téléchargement
      if (await hasPage(ref, i)) {
        bump(0);
        continue;
      }
      let ok = false;
      for (let attempt = 0; attempt < 3 && !ok; attempt++) {
        try {
          const { v, size } = await fetchPage(info, i);
          if (!downloadOf(ref)) return;
          await putPage(ref, i, v);
          bump(size);
          ok = true;
        } catch (e) {
          if (attempt === 2) failedPage = (e as Error).message;
          else await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        }
      }
    }
  };
  const bump = (size: number) =>
    downloadsStore.set((cur) => {
      const d = cur[ref];
      if (!d) return cur;
      const done = (d.pagesDone ?? 0) + 1;
      const bytes = d.bytes + size;
      return { ...cur, [ref]: { ...d, pagesDone: done, bytes, total: done ? Math.round((bytes / done) * info.count) : 0 } };
    });
  update(ref, { pagesDone: 0, bytes: 0 });
  try {
    await Promise.all([worker(), worker(), worker()]);
  } finally {
    running.delete(ref);
  }
  if (!downloadOf(ref)) return;
  if (failedPage) update(ref, { state: 'failed' });
  else downloadsStore.set((cur) => (cur[ref] ? { ...cur, [ref]: { ...cur[ref], state: 'done', total: cur[ref].bytes, estimated: false, pagesDone: info.count } } : cur));
}

/** Pages téléchargées en attente (appli fermée pendant le téléchargement) */
export function unfinishedPageDownloads(): DownloadEntry[] {
  return Object.values(downloadsStore.get()).filter((d) => d.kind === 'pages' && d.state !== 'done' && !running.has(d.ref));
}

const objectUrls = new Map<string, string>();

/** Lecteur hors ligne d'un titre entièrement téléchargé */
export function offlineReader(ref: string): ReaderInfo | null {
  const d = downloadOf(ref);
  if (!d || d.kind !== 'pages' || d.state !== 'done' || !d.pages) return null;
  const start = Math.min(pendingProgress.get()[ref]?.page ?? d.lastPage ?? 0, d.pages - 1);
  if (d.mode === 'book') {
    return {
      count: d.pages,
      start,
      pageUrl: () => '',
      book: async (i) => {
        const p = await getPage(ref, i);
        if (!p || p instanceof Blob) throw new Error('?');
        return p;
      },
    };
  }
  return {
    count: d.pages,
    start,
    direction: d.direction,
    pageUrl: () => '',
    resolveUrl: async (i) => {
      const k = `${ref}\n${i}`;
      let u = objectUrls.get(k);
      if (!u) {
        const b = await getPage(ref, i);
        if (!(b instanceof Blob)) throw new Error('?');
        u = URL.createObjectURL(b);
        objectUrls.set(k, u);
      }
      return u;
    },
  };
}

/* ------------------------------------------------------------ Progression lue hors ligne */

export const pendingProgress = createStore<Record<string, { page: number; count: number }>>('umh_pending_pages', {}, false);

export function notePage(ref: string, page: number): void {
  if (downloadOf(ref)) update(ref, { lastPage: page });
}

export function queueProgress(ref: string, page: number, count: number): void {
  pendingProgress.set((p) => ({ ...p, [ref]: { page, count } }));
}

export function clearProgress(ref: string): void {
  if (pendingProgress.get()[ref]) pendingProgress.set(({ [ref]: _, ...rest }) => rest);
}
