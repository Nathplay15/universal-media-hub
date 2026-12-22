import { favoritesStore, historyStore, watchedStore, type DEFAULT_SETTINGS, type Store } from './store';
import { currentProfileId, keyFor, listProfiles, MAIN, type Profile } from './profiles';
import { ratingsStore } from './ratings';
import { notesStore } from './notes';
import { highlightsStore } from './highlights';
import { momentsStore } from './moments';
import { shelfStore } from './bookShelf';
import { readerPrefs } from '../reader/prefs';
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
  'accentFromWallpaper', 'reduceMotion', 'autoUpdateCheck', 'betaUpdates', 'readerVolume', 'readerDim', 'settingsRev', 'nearName', 'newEpisodeAlerts', 'weeklyDigest',
];

type Obj = Record<string, unknown>;
interface ProfileData {
  /** Identifiant de source → serveur et compte (les identifiants changent d'un appareil à l'autre) */
  srcKeys: Record<string, string>;
  /** Données synchronisées (clé de stockage → valeur) */
  data: Obj;
  /** Synchro par dossier : ce qui a été retiré sur l'appareil, avec sa dernière valeur */
  gone?: Obj;
  /** Envoi complet seulement : comptes (avec secrets) et réglages */
  sources?: DirectSource[];
  settings?: Obj;
  showPrefs?: Obj;
}
/** Entrées d'un jeu de données par clé, liste comprise */
const byKey = (k: string, x: unknown): Obj => (Array.isArray(EMPTY[k]) ? Object.fromEntries(((x as { id: string }[]) ?? []).map((e) => [e.id, e])) : ((x as Obj) ?? {}));
/** Élément de serveur auquel appartient une entrée (vide pour les notes, rangées par titre) */
const refOf = (k: string, key: string, v: unknown): string => {
  const e = v as { ref?: string; item?: { id?: string } } | undefined;
  return k === 'umh_notes' ? e?.item?.id ?? '' : Array.isArray(EMPTY[k]) ? e?.ref ?? '' : key;
};
const serverOf = (ref: string) => ref.slice(0, Math.max(0, ref.indexOf(':')));

/** Note dans `mine` ce qui a été retiré ici depuis le dernier envoi, pour que les appareils pas encore passés le sachent */
export function noteGone(prev: SyncPayload, mine: SyncPayload): void {
  for (const [id, d] of Object.entries(mine.byProfile)) {
    const old = prev.byProfile[id];
    if (!old) continue;
    const gone: Obj = {};
    for (const k of Object.keys(MERGES)) {
      const cur = byKey(k, d.data[k]);
      const before = byKey(k, old.data[k]);
      const lost = Object.entries(before).filter(([key, v]) => !(key in cur) && (k === 'umh_ratings' || d.srcKeys[serverOf(refOf(k, key, v))]));
      // Tout vidé d'un coup : reste propre à cet appareil
      const fresh = lost.length <= 20 || lost.length <= Object.keys(before).length / 2 ? lost : [];
      const all = Object.fromEntries([...Object.entries(byKey(k, old.gone?.[k])).filter(([key]) => !(key in cur)), ...fresh].slice(-300));
      if (Object.keys(all).length) gone[k] = Array.isArray(EMPTY[k]) ? Object.values(all) : all;
    }
    if (Object.keys(gone).length) d.gone = gone;
  }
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
  umh_shelf: newest<{ at: number }>((x) => x.at),
  umh_reader_series: (a: Obj, b: Obj) => ({ ...b, ...a }),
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
  umh_shelf: shelfStore as unknown as Store<never>,
  umh_reader_series: readerPrefs as unknown as Store<never>,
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

/* ------------------------------------------------- Changements d'un autre appareil depuis la dernière fois */

/** Empreinte courte d'une valeur */
export function sumOf(v: unknown): string {
  const s = JSON.stringify(v) ?? '';
  let a = 0x811c9dc5;
  let b = 5381;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = (Math.imul(b, 33) + c) | 0;
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}

/** Profil d'ici → jeu de données → entrée → empreinte vue chez l'autre appareil */
export type Sums = Record<string, Record<string, Record<string, string>>>;

/**
 * Applique seulement ce que l'autre appareil a changé depuis le dernier passage, retraits compris : un titre retiré
 * de Ma liste ici n'y revient pas parce qu'il est encore dans le fichier de l'autre.
 */
export async function applyChanges(pl: SyncPayload, before: Sums): Promise<{ sums: Sums; changed: number }> {
  const local = listProfiles();
  const sums: Sums = {};
  let changed = 0;
  for (const p of pl.profiles) {
    const d = pl.byProfile[p.id];
    const mine = matchProfile(p, local);
    if (!d || !mine) continue;
    const srcs = await loadSources(keyFor('umh_direct_sources', mine.id));
    const map: Record<string, string> = {};
    for (const [sid, key] of Object.entries(d.srcKeys)) {
      const same = srcs.find((s) => accountKey(s) === key);
      if (same) map[sid] = same.id;
    }
    const shared = new Set(Object.values(map));
    const dropped = remap(d.gone ?? {}, map);
    const mySums: Sums[string] = (sums[mine.id] = {});
    for (const [k, v] of Object.entries(remap(d.data, map))) {
      const merge = MERGES[k] as ((a: unknown, b: unknown) => unknown) | undefined;
      if (!merge) continue;
      const list = Array.isArray(EMPTY[k]);
      const inc = byKey(k, v);
      const cur = byKey(k, read(k, mine.id, EMPTY[k] ?? {}));
      const old = before[mine.id]?.[k] ?? {};
      const now: Record<string, string> = (mySums[k] = {});
      const out = { ...cur };
      let n = 0;
      for (const [key, val] of Object.entries(inc)) {
        const h = sumOf(val);
        now[key] = h;
        if (old[key] === h) continue;
        const have = cur[key];
        const mineSum = have === undefined ? undefined : sumOf(have);
        if (mineSum === h) continue;
        // Rien changé ici depuis : la version de l'autre appareil. Changé des deux côtés : fusion habituelle
        const next = have === undefined || mineSum === old[key] ? val : list ? have : (merge({ [key]: have }, { [key]: val }) as Obj)[key];
        if (sumOf(next) === mineSum) continue;
        out[key] = next;
        n++;
      }
      const gone: string[] = [];
      for (const key of Object.keys(old)) {
        if (key in inc) continue;
        const have = cur[key];
        // Serveur absent d'un des deux appareils : l'entrée n'a pas été retirée, elle n'est juste plus envoyée
        if (have !== undefined && k !== 'umh_ratings' && !shared.has(serverOf(refOf(k, key, have)))) now[key] = old[key];
        else if (have !== undefined && sumOf(have) === old[key]) gone.push(key);
      }
      // Historique vidé d'un coup ailleurs : ce n'est pas une raison pour vider celui d'ici
      if (gone.length <= 20 || gone.length <= Object.keys(old).length / 2) {
        for (const key of gone) delete out[key];
        n += gone.length;
      }
      // Retiré là-bas avant notre premier passage : on ne retire que l'entrée identique, pas une version plus récente
      for (const [key, val] of Object.entries(byKey(k, dropped[k]))) {
        if (key in inc || !(key in out) || sumOf(out[key]) !== sumOf(val)) continue;
        delete out[key];
        n++;
      }
      if (!n) continue;
      changed += n;
      const next = list ? Object.values(out) : out;
      if (mine.id === currentProfileId) LIVE[k].set(next as never);
      else localStorage.setItem(keyFor(k, mine.id), JSON.stringify(next));
    }
  }
  return { sums, changed };
}
