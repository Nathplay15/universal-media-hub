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
}

const LIST_KEY = 'umh_profiles';
const CUR_KEY = 'umh_profile';
const OK_KEY = 'umh_profile_ok';
export const MAIN = 'main';
/** Données partagées par tous les profils (fichiers téléchargés, identité de l'appareil) */
const SHARED = new Set(['umh_downloads', 'umh_device_id', 'umh_device_key', LIST_KEY, CUR_KEY]);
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

export function addProfile(name: string, pin?: string): Profile {
  const list = listProfiles();
  const p: Profile = { id: Math.random().toString(36).slice(2, 10), name, color: PROFILE_COLORS[list.length % PROFILE_COLORS.length], pin };
  saveProfiles([...list, p]);
  return p;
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
