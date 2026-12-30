/** « Où j'en étais ? » : ce qui s'est passé jusqu'au moment exact de l'arrêt, et rien de la suite */
import type { MediaItem, StreamInfo } from '@umh/types';
import { getChildren, getStream } from '../direct/engine';
import { loadCues, type Cue } from '../player/subs';
import { historyStore, settingsStore } from './store';
import { langCode } from '../i18n';

export interface Point {
  /** Titre en cours */
  item: MediaItem;
  /** Secondes ; 0 : l'épisode n'est pas commencé */
  at: number;
  when?: string;
}

/** Position la plus précise connue : celle de l'appareil, sinon l'avancement donné par le serveur */
export function pointOf(it: MediaItem): Point {
  const h = historyStore.get()[it.id];
  const server = (it.progress ?? 0) * (it.duration ?? 0);
  // Repris ailleurs entre-temps : le serveur en sait plus que l'appareil
  const local = h && !h.watched && Math.abs(h.position - server) < 90 ? h.position : 0;
  const at = local || server;
  return { item: it, at: at > 30 && (!it.duration || at < it.duration * 0.97) ? at : 0, when: h?.updatedAt };
}

/** Dernières répliques avant l'arrêt */
export function lastLines(cues: Cue[], at: number, n = 8): Cue[] {
  return cues.filter((c) => c.end <= at + 0.5 && c.start > at - 240 && c.text.trim()).slice(-n);
}

/** Épisodes vus avant celui-ci, du plus ancien au plus récent (la saison d'avant si celle-ci commence) */
export async function before(it: MediaItem, seasons: MediaItem[], episodes: MediaItem[], n = 4): Promise<MediaItem[]> {
  const num = (e: MediaItem) => e.episodeNumber ?? 0;
  let l = episodes.filter((e) => num(e) < num(it) && e.watched);
  if (l.length < 2 && (it.seasonNumber ?? 0) > 1) {
    const prev = seasons.find((s) => s.seasonNumber === it.seasonNumber! - 1);
    if (prev) l = [...(await getChildren(prev.id).catch(() => [] as MediaItem[])).filter((e) => e.watched).slice(-2), ...l];
  }
  return l.slice(-n);
}

export async function lastScene(p: Point): Promise<{ lines: Promise<Cue[]>; trickplay?: StreamInfo['trickplay'] }> {
  const st = await getStream(p.item.id, { native: true });
  const usable = st.subtitles.filter((s) => s.url && !/forc/i.test(s.label));
  const want = (settingsStore.get().subLang || langCode).slice(0, 2).toLowerCase();
  const src = usable.find((s) => s.language?.toLowerCase().startsWith(want)) ?? usable.find((s) => s.default) ?? usable[0];
  return { lines: src ? loadCues(src.url, src.format).then((c) => lastLines(c, p.at)) : Promise.resolve([]), trickplay: st.trickplay };
}
