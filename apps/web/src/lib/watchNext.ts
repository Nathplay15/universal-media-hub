import { Capacitor } from '@capacitor/core';
import type { MediaItem } from '@umh/types';
import { WatchNext, type WatchNextItem } from '../plugins';
import { historyStore } from './store';
import { routes } from './router';

/** Titres en cours → rangée « Continuer à regarder » de l'accueil Android TV / Google TV */
export function toWatchNext(items: MediaItem[]): WatchNextItem[] {
  const hist = historyStore.get();
  const out: WatchNextItem[] = [];
  const seen = new Set<string>();
  for (const it of items) {
    if ((it.type !== 'movie' && it.type !== 'episode') || seen.has(it.id)) continue;
    seen.add(it.id);
    const h = hist[it.id];
    const dur = h?.duration || it.duration || 0;
    const pos = h?.position ?? (it.progress && dur ? it.progress * dur : 0);
    if (!dur || pos <= 0 || h?.watched) continue;
    const ep = it.type === 'episode';
    const code = ep && it.seasonNumber !== undefined && it.episodeNumber !== undefined ? `S${it.seasonNumber}:E${it.episodeNumber} · ` : '';
    out.push({
      key: it.id,
      title: ep && it.seriesTitle ? it.seriesTitle : it.title,
      subtitle: ep ? `${code}${it.title}` : it.year ? String(it.year) : '',
      image: it.thumb ?? it.backdrop ?? it.poster,
      route: routes.play(it.id),
      kind: ep ? 'episode' : 'movie',
      positionMs: Math.round(pos * 1000),
      durationMs: Math.round(dur * 1000),
      updatedAt: (h?.updatedAt ? Date.parse(h.updatedAt) : NaN) || Date.now(),
    });
    if (out.length >= 12) break;
  }
  return out;
}

let supported = true;
let lastSig = '';
export function syncWatchNext(items: MediaItem[]): void {
  if (!supported || !Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('WatchNext') || !document.documentElement.classList.contains('tv')) return;
  const list = toWatchNext(items);
  const sig = JSON.stringify(list.map((x) => [x.key, Math.round(x.positionMs / 60000)]));
  if (sig === lastSig) return;
  lastSig = sig;
  void WatchNext.publish({ items: list })
    .then((r) => (supported = r.supported))
    .catch(() => (supported = false));
}
