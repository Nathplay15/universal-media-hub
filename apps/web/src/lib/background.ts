import { Capacitor } from '@capacitor/core';
import { Background, type BackgroundSeries } from '../plugins';
import { episodeProbe } from '../direct/engine';
import { currentProfileId, isKids } from './profiles';
import { followedSeries, newEpisodesStore } from './newEpisodes';
import { backupStore, prepareBackup, WEEK } from './backup';
import { settingsStore } from './store';
import { recorderReady } from './recorder';
import { learnShows, showRulesStore, showsJob } from './showRecorder';
import { tr } from '../i18n';

/**
 * App fermée (Android) : le téléphone vérifie quand même les nouveaux épisodes des séries suivies, programme les séries à enregistrer et envoie la
 * sauvegarde de la semaine. L'app dépose ce qu'il y a à faire (BackgroundPlugin) quand elle passe en arrière-plan,
 * et reprend ce qui a été fait à son retour.
 */
const available = () => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Background');

/** Sauvegarde déjà préparée : refaite si elle date de plus de 6 h ou si une autre est partie depuis */
const FRESH = 6 * 3600_000;
let prepared = { at: 0, lastAt: '' as string | undefined, sig: '' };

/** Reprend ce que le travail de fond a appris (épisodes déjà annoncés, sauvegarde envoyée) */
export async function pullBackground(): Promise<void> {
  if (!available()) return;
  const st = await Background.state().catch(() => null);
  if (!st) return;
  if (st.episodes?.profile === currentProfileId && st.episodes.known) {
    const known = { ...newEpisodesStore.get().known };
    let changed = false;
    for (const [ref, k] of Object.entries(st.episodes.known)) {
      if (known[ref] && k.key > known[ref].key) {
        known[ref] = { key: k.key, id: k.id };
        changed = true;
      }
    }
    if (changed) newEpisodesStore.set((s) => ({ ...s, known }));
  }
  if (st.shows?.profile === currentProfileId) learnShows(st.shows.shows ?? []);
  if (st.backup?.profile === currentProfileId) {
    const { doneAt, error } = st.backup;
    const last = Date.parse(backupStore.get().lastAt ?? '') || 0;
    if (doneAt && doneAt > last) backupStore.set((b) => ({ ...b, lastAt: new Date(doneAt).toISOString(), lastError: undefined }));
    else if (error) backupStore.set((b) => ({ ...b, lastError: error }));
  }
}

async function episodesJob() {
  const { newEpisodeAlerts, quietFrom, quietTo } = settingsStore.get();
  if (isKids || !newEpisodeAlerts) return null;
  const known = newEpisodesStore.get().known;
  const series: BackgroundSeries[] = [];
  for (const s of followedSeries()) {
    const k = known[s.ref];
    if (!k) continue; // jamais vérifiée par l'app : rien à comparer
    const probe = await episodeProbe(s.ref).catch(() => null);
    if (probe) series.push({ ref: s.ref, notifTitle: tr("Nouvel épisode · {0}", [s.title]), key: k.key, id: k.id, ...probe });
  }
  return series.length ? { profile: currentProfileId, quietFrom, quietTo, channel: tr("Nouveaux épisodes"), series } : null;
}

async function backupJob() {
  const c = backupStore.get();
  if (!c.auto || !c.url || !c.secret) return null;
  const sig = `${c.url}|${c.user}|${c.pass}|${c.secret}|${c.withSources}`;
  if (Date.now() - prepared.at < FRESH && prepared.lastAt === c.lastAt && prepared.sig === sig) return undefined; // déjà déposée
  const p = await prepareBackup();
  const at = Date.now();
  prepared = { at, lastAt: c.lastAt, sig };
  return { profile: currentProfileId, ...p, preparedAt: at, dueAt: (c.lastAt ? Date.parse(c.lastAt) : 0) + WEEK };
}

/** Séries à enregistrer : celles du dernier profil qui en a, même si quelqu'un d'autre ouvre l'app entre-temps */
async function recordJob() {
  if (!recorderReady()) return undefined;
  const shows = await showsJob();
  if (shows.length) return { profile: currentProfileId, shows };
  if (showRulesStore.get().length) return undefined; // guide injoignable pour l'instant : on garde l'ancienne liste
  const owner = (await Background.state().catch(() => null))?.shows?.profile;
  return owner && owner !== currentProfileId ? undefined : null;
}

let running: Promise<void> | null = null;

/** Dépose le travail à faire app fermée */
export function pushBackground(): Promise<void> {
  if (!available()) return Promise.resolve();
  running ??= (async () => {
    try {
      await pullBackground();
      const episodes = await episodesJob();
      const backup = await backupJob().catch(() => null);
      const shows = await recordJob().catch(() => undefined);
      await Background.configure({ episodes, ...(backup === undefined ? {} : { backup }), ...(shows === undefined ? {} : { shows }) });
    } catch {
      prepared.at = 0; // pas déposée : à refaire
    } finally {
      running = null;
    }
  })();
  return running;
}

export function initBackground(): void {
  if (!available()) return;
  // Après la première vérification des épisodes, puis à chaque passage en arrière-plan
  window.setTimeout(() => void pushBackground(), 45000);
  document.addEventListener('visibilitychange', () => {
    void (document.visibilityState === 'hidden' ? pushBackground() : pullBackground());
  });
}
