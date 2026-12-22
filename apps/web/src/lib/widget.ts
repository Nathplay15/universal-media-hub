import { Capacitor } from '@capacitor/core';
import type { MediaItem } from '@umh/types';
import { HomeWidget, type WidgetItem } from '../plugins';
import { navigate, routes } from './router';
import { audioCmd, audioStore, skip } from '../player/audioStore';
import { locale, tr } from '../i18n';

const KEY = 'umh_widget_sig';
let timer: ReturnType<typeof setTimeout> | undefined;

function toWidget(it: MediaItem): WidgetItem {
  const ep = it.type === 'episode' && it.seriesTitle;
  const num = it.seasonNumber !== undefined && it.episodeNumber !== undefined ? `S${it.seasonNumber}:E${it.episodeNumber} · ` : '';
  return {
    title: ep ? it.seriesTitle! : it.title,
    sub: ep ? `${num}${it.title}` : it.artist ?? it.album ?? (it.year ? String(it.year) : ''),
    route: routes.item(it.id),
    image: it.thumb ?? it.backdrop ?? it.poster,
    progress: it.progress,
  };
}

/** Envoie au widget les éléments en cours (puis « À suivre » s'il reste de la place) */
export function syncWidget(resume: MediaItem[], next: MediaItem[] = []): void {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    const seen = new Set<string>();
    const items: WidgetItem[] = [];
    for (const it of [...resume, ...next]) {
      const k = it.seriesId ?? it.id;
      if (seen.has(k)) continue;
      seen.add(k);
      items.push(toWidget(it));
      if (items.length >= 3) break;
    }
    const req = { items, title: tr("Reprendre"), empty: tr("Rien en cours pour le moment") };
    const sig = JSON.stringify(req);
    if (localStorage.getItem(KEY) === sig) return;
    void HomeWidget.update(req).then(() => localStorage.setItem(KEY, sig)).catch(() => {});
  }, 1500);
}

/** Widget « Prochains épisodes » : séries des serveurs, au plus toutes les 6 heures */
const UP_KEY = 'umh_widget_up_at';
export function syncUpcomingWidget(): void {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return;
  if (Date.now() - Number(localStorage.getItem(UP_KEY) ?? 0) < 6 * 3600_000) return;
  localStorage.setItem(UP_KEY, String(Date.now()));
  void import('../direct/engine').then(async ({ upcomingEpisodes }) => {
    const groups = await upcomingEpisodes();
    const all = groups.flatMap((g) => g.items).filter((it) => Date.parse(it.premiere) >= Date.now() - 86400_000).sort((a, b) => a.premiere.localeCompare(b.premiere));
    const day = (iso: string) => new Date(iso).toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' });
    const items = all.slice(0, 3).map((it) => {
      const w = toWidget(it);
      return { ...w, sub: `${day(it.premiere)} · ${w.sub}`, route: routes.item(it.seriesId ?? it.id), progress: 0 };
    });
    await HomeWidget.update({ kind: 'upcoming', items, title: tr("Prochains épisodes"), empty: tr("Aucun épisode annoncé") });
  }).catch(() => localStorage.removeItem(UP_KEY));
}

/** Widget « En cours » : suit le lecteur audio et reçoit ses commandes */
function listenNowPlaying(): void {
  let last = '';
  let t: ReturnType<typeof setTimeout> | undefined;
  const push = () => {
    clearTimeout(t);
    t = setTimeout(() => {
      const s = audioStore.get();
      const cur = s.queue[s.index];
      const req = { title: cur?.title ?? '', sub: cur ? cur.artist ?? cur.album ?? cur.seriesTitle ?? '' : '', playing: !!cur && s.playing, image: cur ? cur.poster ?? cur.thumb ?? '' : '' };
      const sig = JSON.stringify(req);
      if (sig === last) return;
      last = sig;
      void HomeWidget.nowPlaying(req).catch(() => {});
    }, 400);
  };
  audioStore.subscribe(push);
  push();
  void HomeWidget.addListener('command', (e) => {
    if (e.cmd === 'toggle') audioCmd({ type: 'toggle' });
    else if (e.cmd === 'next') skip(1);
    else if (e.cmd === 'prev') skip(-1);
  }).catch(() => {});
}

/** Ouverture de l'app depuis le widget : va directement sur la fiche (ou ouvre le lecteur audio) */
export function listenWidget(): void {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return;
  listenNowPlaying();
  const go = (route?: string) => {
    if (route === '/?player=1') {
      if (audioStore.get().queue.length) audioStore.set((s) => ({ ...s, expanded: true }));
      return;
    }
    if (route && route.startsWith('/')) navigate(route);
  };
  void HomeWidget.addListener('open', (e) => go(e.route)).catch(() => {});
  void HomeWidget.consumeLaunch().then((r) => go(r.route)).catch(() => {});
}
