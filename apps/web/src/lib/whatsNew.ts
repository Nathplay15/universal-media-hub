import { tr } from '../i18n';
import { APP_VERSION } from './version';

export interface News { icon: string; title: string; text: string; route?: string }

/** Nouveautés de la version, montrées une fois après la mise à jour (les notes complètes sont sur GitHub) */
export const news = (): News[] => [
  { icon: 'mic', title: tr("Commander à la voix"), text: tr("Dis « mets Arte », « avance de 5 minutes » ou « sous-titres en anglais »."), route: '/discover' },
  { icon: 'clock', title: tr("Marathon"), text: tr("Sur une saga : l'heure de fin, les pauses, et tout s'enchaîne.") },
  { icon: 'cc', title: tr("Apprendre une langue"), text: tr("Pendant une vidéo, touche un mot du sous-titre : il est traduit, et tu peux le revoir plus tard."), route: '/words' },
  { icon: 'users', title: tr("File de soirée"), text: tr("Tes invités ajoutent des titres et votent pour le prochain."), route: '/jukebox' },
  { icon: 'sparkles', title: tr("Découvrir l'app"), text: tr("Ce que l'app sait faire avec tes sources, à essayer d'un geste."), route: '/discover' },
];

const KEY = 'umh_seen_version';
const major = (v: string) => v.split('.').slice(0, 2).join('.');

/** Vrai une seule fois après une mise à jour qui change la version (2.1 → 2.2), jamais à la première installation */
export function shouldShowNews(isNewInstall: boolean, version = APP_VERSION): boolean {
  const seen = localStorage.getItem(KEY);
  localStorage.setItem(KEY, version);
  if (isNewInstall) return false;
  return !seen || major(seen) !== major(version);
}
