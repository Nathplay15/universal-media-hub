import type { SubtitleTrack } from '@umh/types';

/** Sous-titres des titres téléchargés, gardés dans IndexedDB (trop gros pour le localStorage). */
export interface OfflineSub {
  id: string;
  label: string;
  language?: string;
  format: SubtitleTrack['format'];
  default?: boolean;
  text: string;
  /** Sous-titres image intégrés au fichier d'origine (PGS…) : choisis dans ExoPlayer par leur rang */
  ordinal?: number;
}

const DB = 'umh_offline';
const STORE = 'subs';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result as T);
    req.onerror = () => reject(req.error);
  }).finally(() => db.close());
}

export const saveOfflineSubs = (ref: string, subs: OfflineSub[]) => run<void>('readwrite', (s) => s.put(subs, ref));
export const getOfflineSubs = (ref: string) => run<OfflineSub[] | undefined>('readonly', (s) => s.get(ref)).catch(() => undefined);
export const deleteOfflineSubs = (ref: string) => run<void>('readwrite', (s) => s.delete(ref)).catch(() => undefined);

const urls = new Map<string, string[]>();

/** Pistes de sous-titres jouables (URL blob) pour un titre téléchargé. */
export async function offlineSubtitleTracks(ref: string): Promise<SubtitleTrack[]> {
  const subs = await getOfflineSubs(ref);
  if (!subs?.length) return [];
  for (const u of urls.get(ref) ?? []) URL.revokeObjectURL(u);
  const tracks = subs.map((s) => ({
    id: s.id,
    label: s.label,
    language: s.language,
    format: s.format,
    default: s.default,
    ordinal: s.ordinal,
    url: s.ordinal !== undefined && !s.text ? `burn:${s.id}` : URL.createObjectURL(new Blob([s.text], { type: 'text/plain' })),
  }));
  urls.set(ref, tracks.map((t) => t.url).filter((u) => u.startsWith('blob:')));
  return tracks;
}
