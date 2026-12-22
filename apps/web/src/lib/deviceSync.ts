import { favoritesStore, historyStore, watchedStore, type DEFAULT_SETTINGS, type Store } from './store';
import { currentProfileId, keyFor, listProfiles, MAIN, type Profile } from './profiles';
import { ratingsStore } from './ratings';
import { notesStore } from './notes';
import { highlightsStore } from './highlights';
import { momentsStore } from './moments';
import { loadSources, packSources, type DirectSource } from '../direct/vault';
import { localMarks } from '../direct/engine';
import { sourceKey } from './tvRemote';

/**
 * Profils, comptes, réglages et historique partagés entre le téléphone et la TV : ce qui est envoyé et comment
 * c'est fusionné à l'arrivée. Le transport chiffré est dans deviceLink.ts.
 */

/** Réglages propres à chaque appareil : jamais remplacés par ceux d'un autre */
const DEVICE_SETTINGS: (keyof typeof DEFAULT_SETTINGS)[] = [
  'twoPanes', 'carLibrary', 'tvAddress', 'tvSync', 'phoneRemote', 'screensaverMin', 'saverShows', 'weatherCity', 'nativePlayer', 'videoPlayer', 'externalApp', 'matchFrameRate', 'audioPassthrough', 'liveRewind', 'glass', 'textSize', 'cardSize',
  'maxBitrate', 'mobileMaxBitrate', 'preferTranscode', 'downloadWifiOnly', 'downloadVolume', 'downloadQuality', 'autoDeleteWatched', 'eqEnabled', 'eqPreset', 'eqGains',
  'eqPreamp', 'eqPerDevice', 'eqByDevice', 'resumeOnHeadset', 'audioDelayMs', 'nightMode', 'backgroundPlay', 'autoPip', 'lastVolume', 'onboarded', 'haptics', 'keepScreenOn',
  'accentFromWallpaper', 'reduceMotion', 'autoUpdateCheck', 'betaUpdates', 'settingsRev', 'newEpisodeAlerts', 'weeklyDigest',
];

type Obj = Record<string, unknown>;
interface ProfileData {
  /** Identifiant de source → serveur et compte (les identifiants changent d'un appareil à l'autre) */
  srcKeys: Record<string, string>;
  /** Données synchronisées (clé de stockage → valeur) */
  data: Obj;
  /** Envoi complet seulement : comptes (avec secrets) et réglages */
  sources?: DirectSource[];
  settings?: Obj;
  showPrefs?: Obj;
}
export interface SyncPayload {
  v: 1;
  at: number;
  full: boolean;
  profiles: Profile[];
  byProfile: Record<string, ProfileData>;
}

/** Même serveur et même compte sur les deux appareils */
export const accountKey = (s: DirectSource): string => `${sourceKey(s)}|${(s.username ?? '').toLowerCase()}`;

const newest = <T>(at: (x: T) => string | number) => (a: Record<string, T>, b: Record<string, T>): Record<string, T> => {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) if (!out[k] || at(v) > at(out[k])) out[k] = v;
  return out;
};

/** Fusion de chaque jeu de données (local, reçu) : rien n'est effacé, le plus récent gagne */
export const MERGES: Record<string, (local: never, incoming: never) => unknown> = {
  umh_history: newest<{ updatedAt: string }>((x) => x.updatedAt),
  umh_ratings: newest<{ at: number }>((x) => x.at),
  umh_notes: newest<{ at: number }>((x) => x.at),
  umh_highlights: newest<{ at: number }>((x) => x.at),
  umh_watched: (a: Record<string, boolean>, b: Record<string, boolean>) => {
    const out = { ...a };
    for (const [k, v] of Object.entries(b)) if (v || out[k] === undefined) out[k] = v;
    return out;
  },
  umh_favorites: (a: Obj, b: Obj) => ({ ...b, ...a }),
  umh_moments: (a: { id: string }[], b: { id: string }[]) => [...a, ...b.filter((x) => !a.some((y) => y.id === x.id))],
  umh_bookmarks: (a: Record<string, { time: number }[]>, b: Record<string, { time: number }[]>) => {
    const out = { ...a };
    for (const [k, l] of Object.entries(b)) out[k] = [...(out[k] ?? []), ...l.filter((x) => !(out[k] ?? []).some((y) => Math.abs(x.time - y.time) < 0.5))];
    return out;
  },
};
const EMPTY: Record<string, unknown> = { umh_moments: [] };

const LIVE: Record<string, Store<never>> = {
  umh_history: historyStore as unknown as Store<never>,
  umh_watched: watchedStore as unknown as Store<never>,
  umh_favorites: favoritesStore as unknown as Store<never>,
  umh_notes: notesStore as unknown as Store<never>,
  umh_highlights: highlightsStore as unknown as Store<never>,
  umh_ratings: ratingsStore as unknown as Store<never>,
  umh_moments: momentsStore as unknown as Store<never>,
  umh_bookmarks: localMarks as unknown as Store<never>,
};

function read<T>(key: string, profile: string, fallback: T): T {
  if (profile === currentProfileId && LIVE[key]) return LIVE[key].get() as T;
  try {
    const raw = localStorage.getItem(keyFor(key, profile));
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export async function buildPayload(full: boolean): Promise<SyncPayload> {
  const profiles = listProfiles();
  const byProfile: Record<string, ProfileData> = {};
  for (const p of profiles) {
    const sources = await loadSources(keyFor('umh_direct_sources', p.id));
    const d: ProfileData = { srcKeys: Object.fromEntries(sources.map((s) => [s.id, accountKey(s)])), data: {} };
    for (const k of Object.keys(MERGES)) d.data[k] = read(k, p.id, EMPTY[k] ?? {});
    if (full) {
      d.sources = sources;
      const st = { ...read<Obj>('umh_settings', p.id, {}) };
      for (const k of DEVICE_SETTINGS) delete st[k];
      d.settings = st;
      d.showPrefs = read<Obj>('umh_show_prefs', p.id, {});
    }
    byProfile[p.id] = d;
  }
  // L'empreinte digitale est propre à chaque appareil
  return { v: 1, at: Date.now(), full, profiles: profiles.map(({ bio: _, ...p }) => p), byProfile };
}

/** Échange les identifiants de source dans un texte JSON, en deux temps : ceux des deux appareils peuvent se croiser */
function swapIds<T>(v: T, map: Record<string, string>): T {
  let s = JSON.stringify(v);
  Object.keys(map).forEach((from, i) => (s = s.split(from).join(`@@${i}@@`)));
  Object.values(map).forEach((to, i) => (s = s.split(`@@${i}@@`).join(to)));
  return JSON.parse(s) as T;
}

/** Données reçues, avec les identifiants de source d'ici ; ce qui vient d'un serveur inconnu ici est laissé de côté */
export function remap(data: Obj, map: Record<string, string>): Obj {
  const known = (ref: string) => map[ref.slice(0, ref.indexOf(':'))];
  const out: Obj = {};
  for (const [k, v] of Object.entries(data)) {
    // Les notes sont rangées par identifiant TMDB / IMDb, pas par serveur
    if (k === 'umh_ratings') out[k] = v;
    // Avis : la clé peut être un identifiant de titre, le serveur est celui de la fiche gardée
    else if (k === 'umh_notes') out[k] = swapIds(Object.fromEntries(Object.entries(v as Record<string, { item: { id: string } }>).filter(([, n]) => known(n.item.id))), map);
    else if (Array.isArray(v)) out[k] = swapIds(v.filter((m: { ref: string }) => known(m.ref)), map);
    else out[k] = swapIds(Object.fromEntries(Object.entries(v as Obj).filter(([ref]) => known(ref))), map);
  }
  return out;
}

/** Profil d'ici qui correspond à un profil reçu : le principal, le même identifiant, sinon le même prénom */
export function matchProfile(p: Profile, local: Profile[]): Profile | undefined {
  return local.find((l) => l.id === p.id) ?? local.find((l) => l.id !== MAIN && p.id !== MAIN && !!l.kids === !!p.kids && l.name.trim().toLowerCase() === p.name.trim().toLowerCase());
}

/**
 * Applique des données reçues. L'historique est fusionné tout de suite ; pour un envoi complet, les comptes et
 * réglages sont rendus sous forme d'écritures à faire juste avant de redémarrer l'app.
 */
export async function applyPayload(pl: SyncPayload): Promise<[string, string][]> {
  const writes: [string, string][] = [];
  const local = listProfiles();
  const nextProfiles = [...local];
  for (const p of pl.profiles) {
    const d = pl.byProfile[p.id];
    if (!d) continue;
    const mine = matchProfile(p, local);
    // Un profil inconnu n'est créé que par un envoi complet
    if (!mine && !pl.full) continue;
    const id = mine?.id ?? p.id;
    if (pl.full) {
      if (!mine) nextProfiles.push(p);
      else nextProfiles[nextProfiles.findIndex((x) => x.id === id)] = { ...p, id, bio: mine.bio };
    }

    const srcs = await loadSources(keyFor('umh_direct_sources', id));
    const map: Record<string, string> = {};
    for (const [sid, key] of Object.entries(d.srcKeys)) {
      const same = srcs.find((s) => accountKey(s) === key);
      if (same) map[sid] = same.id;
      else if (d.sources) map[sid] = sid;
    }
    if (d.sources) {
      const got = d.sources.map((s) => ({ ...s, id: map[s.id] ?? s.id }));
      writes.push([keyFor('umh_direct_sources', id), await packSources([...srcs.filter((s) => !got.some((g) => g.id === s.id)), ...got])]);
    }
    for (const [k, v] of Object.entries(remap(d.data, map))) {
      const merge = MERGES[k] as ((a: unknown, b: unknown) => unknown) | undefined;
      if (!merge) continue;
      const cur = read(k, id, EMPTY[k] ?? {});
      const next = merge(cur, v);
      if (id === currentProfileId) LIVE[k].set(next as never);
      else localStorage.setItem(keyFor(k, id), JSON.stringify(next));
    }
    if (d.settings) {
      const st: Obj = { ...read<Obj>('umh_settings', id, {}) };
      const incoming = swapIds(d.settings, map);
      for (const [k, v] of Object.entries(incoming)) if (!(DEVICE_SETTINGS as string[]).includes(k)) st[k] = v;
      writes.push([keyFor('umh_settings', id), JSON.stringify(st)]);
    }
    if (d.showPrefs) writes.push([keyFor('umh_show_prefs', id), JSON.stringify({ ...read<Obj>('umh_show_prefs', id, {}), ...swapIds(d.showPrefs, map) })]);
  }
  if (pl.full) writes.push(['umh_profiles', JSON.stringify(nextProfiles)]);
  return writes;
}
