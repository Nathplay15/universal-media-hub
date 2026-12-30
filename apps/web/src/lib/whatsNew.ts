import { tr } from '../i18n';
import { APP_VERSION } from './version';

export interface News { icon: string; title: string; text: string; route?: string }

/** Nouveautés de la version, montrées une fois après la mise à jour (les notes complètes sont sur GitHub) */
export const news = (): News[] => [
  { icon: 'server', title: tr("La lecture ne s'arrête plus"), text: tr("Un serveur ou une chaîne coupe ? L'app reprend toute seule, au même endroit.") },
  { icon: 'live', title: tr("Films de ce soir"), text: tr("Les films de tes chaînes avec leur note, et ceux que tu as déjà sans pub."), route: '/tonight' },
  { icon: 'heart', title: tr("Envies de la famille"), text: tr("Chaque profil propose et vote, puis vous choisissez ensemble."), route: '/wishes' },
  { icon: 'gamepad', title: tr("Jeux rétro sans serveur"), text: tr("Tes jeux du téléphone, avec rembobinage, codes et téléphones comme manettes."), route: '/games' },
  { icon: 'book-open', title: tr("Objectif de lecture"), text: tr("Ton temps du jour, tes jours de suite et le temps restant du chapitre."), route: '/books' },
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
