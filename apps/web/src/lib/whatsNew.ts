import { tr } from '../i18n';
import { APP_VERSION } from './version';

export interface News { icon: string; title: string; text: string; route?: string }

/** Nouveautés de la version, montrées une fois après la mise à jour (les notes complètes sont sur GitHub) */
export const news = (): News[] => [
  { icon: 'shield', title: tr("Mieux protégée"), text: tr("Codes chiffrés et bloqués après 5 essais, mises à jour vérifiées, livres piégés désarmés.") },
  { icon: 'users', title: tr("Profil enfant plus sûr"), text: tr("Un enfant ne voit plus les téléchargements qui ne sont pas pour lui.") },
  { icon: 'remote', title: tr("Encore plus simple à la télécommande"), text: tr("Réglages, codes, liseuse et messages d'erreur : tout se fait avec les flèches, OK et Retour.") },
  { icon: 'settings', title: tr("Réglages mieux rangés"), text: tr("Musique, téléchargements et notifications ont leur page, et la lecture va droit au but."), route: '/settings' },
  { icon: 'refresh', title: tr("Plus d'écran vide"), text: tr("Si un écran a un souci, le reste de l'app continue de marcher.") },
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
