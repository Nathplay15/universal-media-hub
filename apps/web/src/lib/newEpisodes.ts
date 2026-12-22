import { quietUntil } from './quiet';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { MediaItem } from '@umh/types';
import { getChildren } from '../direct/engine';
import { createStore, favoritesStore, historyStore, settingsStore } from './store';
import { navigate, routes } from './router';
import { isKids } from './profiles';
import { pullBackground } from './background';
import { toast } from '../ui/toast';
import { tr } from '../i18n';

/**
 * Nouveaux épisodes des séries suivies (regardées récemment ou en favoris) : vérifiés au lancement de
 * l'app puis toutes les 3 heures tant qu'elle tourne. Une notification par série, avec un lien vers l'épisode.
 */
interface State {
  lastCheck: number;
  /** Dernier épisode connu par série (référence de la série → clé « saison:épisode » et id) */
  known: Record<string, { key: number; id: string }>;
}

export const newEpisodesStore = createStore<State>('umh_new_eps', { lastCheck: 0, known: {} });

const EVERY = 3 * 3600_000;
const MAX_SERIES = 20;
const native = () => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('LocalNotifications');

/** Clé d'ordre d'un épisode : saison × 10 000 + numéro */
export const episodeKey = (e: Pick<MediaItem, 'seasonNumber' | 'episodeNumber'>): number => (e.seasonNumber ?? 0) * 10000 + (e.episodeNumber ?? 0);

/** Séries suivies : épisodes regardés ces deux derniers mois et séries en favoris, les plus récentes d'abord */
export function followedSeries(): { ref: string; title: string }[] {
  const out = new Map<string, { ref: string; title: string; at: number }>();
  const since = Date.now() - 60 * 86400_000;
  for (const e of Object.values(historyStore.get())) {
    const it = e.item;
    if (it.type !== 'episode' || !it.seriesId) continue;
    const at = Date.parse(e.updatedAt);
    if (at < since) continue;
    const prev = out.get(it.seriesId);
    if (!prev || prev.at < at) out.set(it.seriesId, { ref: it.seriesId, title: it.seriesTitle ?? it.title, at });
  }
  for (const f of Object.values(favoritesStore.get())) {
    if (f.item.type === 'show' && !out.has(f.item.id)) out.set(f.item.id, { ref: f.item.id, title: f.item.title, at: 0 });
  }
  return [...out.values()].sort((a, b) => b.at - a.at).slice(0, MAX_SERIES).map(({ ref, title }) => ({ ref, title }));
}

/** Dernier épisode de la série (dernière saison numérotée, hors spéciaux) */
async function latestEpisode(seriesRef: string): Promise<MediaItem | null> {
  const kids = await getChildren(seriesRef);
  let eps = kids.filter((k) => k.type === 'episode');
  if (!eps.length) {
    const seasons = kids.filter((k) => k.type === 'season' && (k.seasonNumber ?? 1) > 0).sort((a, b) => (a.seasonNumber ?? 0) - (b.seasonNumber ?? 0));
    const last = seasons[seasons.length - 1];
    if (!last) return null;
    eps = (await getChildren(last.id)).filter((k) => k.type === 'episode');
  }
  return eps.filter((e) => (e.seasonNumber ?? 1) > 0).sort((a, b) => episodeKey(a) - episodeKey(b)).pop() ?? null;
}

/** Compare avec le dernier épisode connu ; renvoie les nouveautés (la première vérification ne fait que mémoriser) */
export function diffLatest(known: State['known'], ref: string, ep: MediaItem): boolean {
  const k = known[ref];
  return !!k && episodeKey(ep) > k.key && k.id !== ep.id;
}

async function notify(found: { title: string; ep: MediaItem }[]): Promise<void> {
  if (!found.length) return;
  const label = (f: { ep: MediaItem }) => `S${f.ep.seasonNumber ?? '?'}E${f.ep.episodeNumber ?? '?'} · ${f.ep.title}`;
  if (native()) {
    let perm = await LocalNotifications.checkPermissions().catch(() => ({ display: 'denied' }));
    if (perm.display.startsWith('prompt')) perm = await LocalNotifications.requestPermissions().catch(() => ({ display: 'denied' }));
    if (perm.display === 'granted') {
      const { quietFrom, quietTo } = settingsStore.get();
      const later = quietUntil(quietFrom, quietTo);
      await LocalNotifications.schedule({
        notifications: found.slice(0, 5).map((f) => ({
          id: Math.floor(Math.random() * 2_000_000_000),
          title: tr("Nouvel épisode · {0}", [f.title]),
          body: label(f),
          extra: { route: routes.item(f.ep.id) },
          ...(later ? { schedule: { at: later, allowWhileIdle: true } } : {}),
        })),
      }).catch(() => {});
      return;
    }
  }
  const f = found[0];
  toast(found.length > 1 ? tr("{0} nouveaux épisodes dans tes séries", [found.length]) : tr("Nouvel épisode de {0} : {1}", [f.title, label(f)]), 'info', { label: tr("Voir"), run: () => navigate(routes.item(f.ep.id)) });
}

let running = false;

export async function checkNewEpisodes(force = false): Promise<number> {
  if (running || isKids || !settingsStore.get().newEpisodeAlerts) return 0;
  if (!force && Date.now() - newEpisodesStore.get().lastCheck < EVERY) return 0;
  running = true;
  try {
    // Déjà annoncés app fermée : pas de deuxième notification
    await pullBackground();
    const st = newEpisodesStore.get();
    const known = { ...st.known };
    const found: { title: string; ep: MediaItem }[] = [];
    for (const s of followedSeries()) {
      const ep = await latestEpisode(s.ref).catch(() => null);
      if (!ep) continue;
      if (diffLatest(known, s.ref, ep) && !ep.watched) found.push({ title: s.title, ep });
      known[s.ref] = { key: episodeKey(ep), id: ep.id };
    }
    newEpisodesStore.set({ lastCheck: Date.now(), known });
    await notify(found);
    return found.length;
  } finally {
    running = false;
  }
}

export function initNewEpisodes(): void {
  window.setTimeout(() => void checkNewEpisodes(), 20000);
  window.setInterval(() => void checkNewEpisodes(), 30 * 60_000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void checkNewEpisodes();
  });
  if (native()) {
    void LocalNotifications.addListener('localNotificationActionPerformed', (a) => {
      const route = (a.notification.extra as { route?: string } | undefined)?.route;
      if (route && route.startsWith('/')) navigate(route);
    }).catch(() => {});
  }
}
