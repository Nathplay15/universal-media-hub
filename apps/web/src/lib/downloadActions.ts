import type { MediaItem } from '@umh/types';
import { getChildren, getStream } from '../direct/engine';
import { Downloads } from '../plugins';
import { canUseDownloads, downloadOf, downloadsStore, refreshDownloads } from './downloads';
import { createStore, settingsStore } from './store';
import { toast } from '../ui/toast';
import { navigate } from './router';
import { tr } from '../i18n';

const VIDEO = new Set(['movie', 'episode', 'video']);
const AUDIO = new Set(['track', 'book']);

export function canDownload(it: MediaItem): boolean {
  return canUseDownloads() && (VIDEO.has(it.type) || AUDIO.has(it.type) || it.type === 'season') && !it.isFolder;
}

function extFor(it: MediaItem, url: string, container?: unknown): string {
  const fromUrl = new URL(url).pathname.match(/\.([a-z0-9]{2,4})$/i)?.[1];
  if (fromUrl && !/^(php|aspx?)$/i.test(fromUrl)) return fromUrl.toLowerCase();
  const c = typeof container === 'string' ? container.split(',')[0].trim().toLowerCase() : '';
  if (c) return c === 'matroska' ? 'mkv' : c;
  return AUDIO.has(it.type) ? 'm4a' : 'mp4';
}

async function startOne(it: MediaItem): Promise<void> {
  if (downloadOf(it.id)) return;
  const st = await getStream(it.id, { native: true });
  if (!st.url || st.kind !== 'direct' || !/^https?:/i.test(st.url) || st.isLive) throw new Error(tr("ce titre n'est disponible qu'en flux transcodé"));
  const base = [it.seriesTitle, it.seasonNumber !== undefined && it.episodeNumber !== undefined ? `S${String(it.seasonNumber).padStart(2, '0')}E${String(it.episodeNumber).padStart(2, '0')}` : '', it.title].filter(Boolean).join(' - ');
  const fileName = `${base.replace(/[#%?]/g, ' ').slice(0, 80)} [${it.id.replace(/[^a-z0-9]/gi, '').slice(-8)}].${extFor(it, st.url, st.extra?.container)}`;
  const r = await Downloads.start({ url: st.url, fileName, title: base || it.title, headers: st.extra?.headers as Record<string, string> | undefined, wifiOnly: settingsStore.get().downloadWifiOnly });
  downloadsStore.set((cur) => ({ ...cur, [it.id]: { ref: it.id, item: { ...it, progress: undefined }, dmId: r.id, path: r.path, state: 'queued', bytes: 0, total: it.size ?? 0, addedAt: new Date().toISOString() } }));
}

/** Télécharge un titre, ou tous les épisodes d'une saison. */
export async function downloadItem(it: MediaItem): Promise<void> {
  try {
    const list = it.type === 'season' ? (await getChildren(it.id)).filter((e) => VIDEO.has(e.type)) : [it];
    let ok = 0;
    const errors: string[] = [];
    for (const e of list) {
      try {
        await startOne(e);
        ok++;
      } catch (err) {
        errors.push(`${e.title} : ${(err as Error).message}`);
      }
    }
    if (ok) toast(list.length > 1 ? tr("{0} épisode(s) en téléchargement", [ok]) : tr("Téléchargement lancé"), 'ok', { label: tr("Voir"), run: () => navigate('/downloads') });
    if (errors.length) toast(tr("Impossible de télécharger {0}", [errors[0]]), 'err');
    void refreshDownloads();
  } catch (e) {
    toast((e as Error).message, 'err');
  }
}

/* ------------------------------------------------------------ Podcasts : nouveaux épisodes téléchargés tout seuls */

/** Podcasts suivis → épisodes déjà vus (seuls les épisodes publiés ensuite sont téléchargés) */
export const autoPodcastsStore = createStore<Record<string, { title: string; seen: string[] }>>('umh_auto_podcasts', {}, false);

export async function toggleAutoPodcast(it: MediaItem): Promise<void> {
  if (autoPodcastsStore.get()[it.id]) {
    autoPodcastsStore.set(({ [it.id]: _, ...rest }) => rest);
    toast(tr("Téléchargement automatique désactivé"), 'info');
    return;
  }
  try {
    const eps = await getChildren(it.id);
    autoPodcastsStore.set((s) => ({ ...s, [it.id]: { title: it.title, seen: eps.map((e) => e.id) } }));
    toast(tr("Les nouveaux épisodes seront téléchargés automatiquement"), 'ok');
  } catch (e) {
    toast((e as Error).message, 'err');
  }
}

let checking = false;
export async function checkAutoPodcasts(): Promise<void> {
  if (checking || !canUseDownloads()) return;
  checking = true;
  let count = 0;
  try {
    for (const [ref, sub] of Object.entries(autoPodcastsStore.get())) {
      try {
        const eps = await getChildren(ref);
        const fresh = eps.filter((e) => !sub.seen.includes(e.id)).slice(0, 3);
        for (const e of fresh) await startOne(e).then(() => count++).catch(() => {});
        const seen = Array.from(new Set([...sub.seen, ...eps.map((e) => e.id)])).slice(-500);
        autoPodcastsStore.set((s) => (s[ref] ? { ...s, [ref]: { ...s[ref], seen } } : s));
      } catch {
        /* source injoignable : on réessaiera */
      }
    }
  } finally {
    checking = false;
  }
  if (count) {
    toast(tr("{0} nouvel(s) épisode(s) en téléchargement", [count]), 'ok', { label: tr("Voir"), run: () => navigate('/downloads') });
    void refreshDownloads();
  }
}

export function initAutoPodcasts(): void {
  setTimeout(() => void checkAutoPodcasts(), 20000);
  setInterval(() => void checkAutoPodcasts(), 6 * 3600 * 1000);
}
