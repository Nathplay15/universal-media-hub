import type { MediaItem } from '@umh/types';
import { getChildren, getStream, listItems, listLibraries } from '../direct/engine';
import { httpBlob } from '../direct/http';
import { tr } from '../i18n';

export interface SpeedResult { mbps: number; bytes: number }

/** Débits pratiques (Mb/s) à partir desquels une qualité passe sans attente, avec de la marge */
export const LEVELS: { min: number; label: string }[] = [
  { min: 90, label: '4K Remux' },
  { min: 35, label: '4K' },
  { min: 12, label: '1080p' },
  { min: 6, label: '720p' },
  { min: 0, label: '480p' },
];
export const levelFor = (mbps: number) => LEVELS.find((l) => mbps >= l.min)!;
/** Débit maximal à régler : le plus haut choix qui laisse un tiers de marge (0 = original) */
export function capFor(mbps: number): number {
  if (mbps >= 35) return 0;
  return [20_000_000, 8_000_000, 4_000_000, 2_000_000].find((c) => c * 1.4 <= mbps * 1e6) ?? 1_000_000;
}

const playable = (i: MediaItem) => ['movie', 'episode', 'video'].includes(i.type) && !i.isFolder;

/** Une vidéo de la source, la plus grosse trouvée sans fouiller longtemps */
async function sample(sourceId: string): Promise<MediaItem | null> {
  const libs = (await listLibraries()).filter((l) => l.provider === sourceId && !['channel', 'album', 'playlist', 'comic', 'game', 'podcast'].includes(l.type));
  libs.sort((a, b) => Number(b.type === 'movie') - Number(a.type === 'movie'));
  for (const l of libs.slice(0, 4)) {
    let level = (await listItems(sourceId, l.id, { limit: 60 }).catch(() => ({ items: [] as MediaItem[] }))).items;
    for (let depth = 0; depth < 4 && level.length; depth++) {
      const found = level.filter(playable).sort((a, b) => (b.size ?? 0) - (a.size ?? 0))[0];
      if (found) return found;
      const next = level.find((i) => i.isFolder || ['show', 'season', 'folder', 'collection'].includes(i.type));
      level = next ? await getChildren(next.id).catch(() => []) : [];
    }
  }
  return null;
}

/** Télécharge une vraie vidéo du serveur pendant quelques secondes et mesure le débit obtenu */
export async function measureSpeed(sourceId: string, onProgress?: (mbps: number) => void, ms = 7000): Promise<SpeedResult> {
  const it = await sample(sourceId);
  if (!it) throw new Error(tr("Aucune vidéo trouvée pour mesurer cette source"));
  const st = await getStream(it.id, { native: true });
  if (!st.url || st.kind === 'remote') throw new Error(tr("Cette source ne permet pas de mesurer le débit"));
  const headers = st.extra?.headers as Record<string, string> | undefined;
  return readSpeed(st.url, headers, onProgress, ms);
}

export async function readSpeed(url: string, headers: Record<string, string> | undefined, onProgress: ((mbps: number) => void) | undefined, ms: number): Promise<SpeedResult> {
  let bytes = 0;
  let from = 0;
  const now = () => performance.now();
  const rate = () => (bytes * 8) / 1e6 / Math.max(0.05, (now() - from) / 1000);
  const ctrl = new AbortController();
  const stop = window.setTimeout(() => ctrl.abort(), ms + 4000);
  try {
    const r = await fetch(url, { headers: { ...headers, Range: 'bytes=0-' }, signal: ctrl.signal, cache: 'no-store' });
    if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
    const rd = r.body.getReader();
    // Le premier morceau donne le départ : le temps de réponse du serveur ne compte pas comme du débit
    await rd.read();
    from = now();
    let told = 0;
    while (now() - from < ms) {
      const { done, value } = await rd.read();
      if (done) break;
      bytes += value.length;
      if (now() - told > 300) {
        told = now();
        onProgress?.(rate());
      }
    }
    const mbps = rate();
    ctrl.abort();
    if (bytes > 100_000) return { mbps, bytes };
    throw new Error('short');
  } catch {
    // Serveur qui refuse les lectures de la page (CORS, http) : même mesure par la pile réseau d'Android, par morceaux
    bytes = 0;
    from = now();
    for (let i = 0; now() - from < ms; i++) {
      const size = 3_000_000;
      const b = await httpBlob(url, { headers: { ...headers, Range: `bytes=${i * size}-${(i + 1) * size - 1}` }, timeoutMs: ms * 2 }).catch((e: Error) => {
        if (!bytes) throw e;
        return null;
      });
      if (!b) break;
      bytes += b.size;
      onProgress?.(rate());
      if (b.size !== size) break;
    }
    if (!bytes) throw new Error(tr("Débit impossible à mesurer"));
    return { mbps: rate(), bytes };
  } finally {
    window.clearTimeout(stop);
    ctrl.abort();
  }
}
