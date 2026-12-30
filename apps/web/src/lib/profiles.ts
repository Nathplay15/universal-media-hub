/**
 * Profils : plusieurs personnes sur le même appareil, chacune avec ses sources (son compte Jellyfin,
 * Plex…), son historique, Ma liste et ses réglages. Chaque profil range ses données sous ses propres clés
 * de stockage ; le profil principal garde les clés d'origine (aucune migration pour les données existantes).
 * Changer de profil recharge l'app.
 */
export interface Profile {
  id: string;
  name: string;
  color: string;
  /** Code à 4 chiffres facultatif */
  pin?: string;
  /** Le code peut être remplacé par l'empreinte digitale */
  bio?: boolean;
  /** Photo (JPEG 192 px en data URL) à la place de l'initiale */
  photo?: string;
  /** Profil enfant : interface simplifiée, bibliothèques choisies par un parent, pas d'accès aux réglages */
  kids?: boolean;
}

const LIST_KEY = 'umh_profiles';
const CUR_KEY = 'umh_profile';
const OK_KEY = 'umh_profile_ok';
export const MAIN = 'main';
/** Données partagées par tous les profils (fichiers téléchargés, identité de l'appareil) */
const SHARED = new Set(['umh_downloads', 'umh_device_id', 'umh_device_key', 'umh_kid_asks', 'umh_wishes', 'umh_skips', LIST_KEY, CUR_KEY]);
export const PROFILE_COLORS = ['#7c5cff', '#ff5b8a', '#1fbf8f', '#ffb020', '#3a9bff', '#ff7a45', '#b06bff', '#00c2c7'];

export function listProfiles(): Profile[] {
  let list: Profile[] = [];
  try {
    list = JSON.parse(globalThis.localStorage?.getItem(LIST_KEY) ?? '[]') as Profile[];
  } catch {
    /* rien */
  }
  if (!list.some((p) => p.id === MAIN)) list.unshift({ id: MAIN, name: '', color: PROFILE_COLORS[0] });
  return list;
}

export function saveProfiles(list: Profile[]): void {
  localStorage.setItem(LIST_KEY, JSON.stringify(list));
}

export const currentProfileId: string = (() => {
  const id = globalThis.localStorage?.getItem(CUR_KEY) ?? MAIN;
  return listProfiles().some((p) => p.id === id) ? id : MAIN;
})();

export function currentProfile(): Profile {
  return listProfiles().find((p) => p.id === currentProfileId) ?? listProfiles()[0];
}

/** Le profil en cours est un profil enfant */
export const isKids: boolean = currentProfileId !== MAIN && !!listProfiles().find((p) => p.id === currentProfileId)?.kids;

/** Clé de stockage d'un autre profil (réglages d'un profil enfant modifiés depuis le profil parent) */
export function keyFor(key: string, profileId: string): string {
  return profileId === MAIN || SHARED.has(key) ? key : `${key}@${profileId}`;
}

/** Revient au choix du profil (bouton « Profils » du mode enfant) */
export function openPicker(): void {
  sessionStorage.removeItem(OK_KEY);
  location.hash = '#/';
  location.reload();
}

/** Clé de stockage propre au profil en cours */
export function pkey(key: string): string {
  return currentProfileId === MAIN || SHARED.has(key) ? key : `${key}@${currentProfileId}`;
}

/** Le choix du profil est demandé au lancement quand il y en a plusieurs */
export function needsPicker(): boolean {
  return listProfiles().length > 1 && !sessionStorage.getItem(OK_KEY);
}

export function switchProfile(id: string): void {
  sessionStorage.setItem(OK_KEY, '1');
  if (id === currentProfileId) return;
  localStorage.setItem(CUR_KEY, id);
  location.hash = '#/';
  location.reload();
}

export function addProfile(name: string, pin?: string, kids = false): Profile {
  const list = listProfiles();
  const p: Profile = { id: Math.random().toString(36).slice(2, 10), name, color: PROFILE_COLORS[list.length % PROFILE_COLORS.length], pin, kids: kids || undefined };
  saveProfiles([...list, p]);
  return p;
}

/**
 * Profil enfant : reprend les sources du profil en cours (mêmes serveurs, chiffrés avec la clé de l'appareil)
 * et démarre avec un contrôle parental à 10 ans et les bibliothèques vidéo autorisées.
 */
export function addKidsProfile(name: string, allowedLibraries: string[]): Profile {
  const p = addProfile(name, undefined, true);
  const src = localStorage.getItem(pkey('umh_direct_sources'));
  if (src) localStorage.setItem(keyFor('umh_direct_sources', p.id), src);
  localStorage.setItem(keyFor('umh_settings', p.id), JSON.stringify({ parentalMaxAge: 10, parentalHideUnrated: true, kidsLibraries: allowedLibraries, homeHero: true }));
  return p;
}

/** Lit ou modifie un réglage d'un autre profil sans l'ouvrir */
export function profileSettings(profileId: string): Record<string, unknown> {
  try {
    return JSON.parse(localStorage.getItem(keyFor('umh_settings', profileId)) ?? '{}') as Record<string, unknown>;
  } catch {
    return {};
  }
}
export function setProfileSetting(profileId: string, k: string, v: unknown): void {
  localStorage.setItem(keyFor('umh_settings', profileId), JSON.stringify({ ...profileSettings(profileId), [k]: v }));
}

export function updateProfile(id: string, patch: Partial<Profile>): void {
  saveProfiles(listProfiles().map((p) => (p.id === id ? { ...p, ...patch } : p)));
}

/** Supprime un profil et toutes ses données (pas le profil principal ni celui en cours) */
export function deleteProfile(id: string): void {
  if (id === MAIN || id === currentProfileId) return;
  saveProfiles(listProfiles().filter((p) => p.id !== id));
  for (const k of Object.keys(localStorage)) if (k.endsWith(`@${id}`)) localStorage.removeItem(k);
}
