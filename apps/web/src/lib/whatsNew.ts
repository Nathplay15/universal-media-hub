import { tr } from '../i18n';
import { APP_VERSION } from './version';

export interface News { icon: string; title: string; text: string; route?: string }

/** Nouveautés de la version, montrées une fois après la mise à jour (les notes complètes sont sur GitHub) */
export const news = (): News[] => [
  { icon: 'live', title: tr("Enregistrer une chaîne sur l'appareil"), text: tr("Tout de suite ou depuis le guide, sans serveur."), route: '/live' },
  { icon: 'book-open', title: tr("Liseuse refaite, mode manga retrouvé"), text: tr("Sens de lecture par série, zoom, case par case, grille des pages, luminosité.") },
  { icon: 'book-open', title: tr("EPUB, PDF, BD du téléphone et catalogues OPDS"), text: tr("Dans Explorer → Mes livres."), route: '/books' },
  { icon: 'headphones', title: tr("L'image sur la télé, le son au casque"), text: tr("Pendant une diffusion, touche « Écouter sur le téléphone ».") },
  { icon: 'tv', title: tr("Tes propres chaînes TV"), text: tr("Tes séries et tes films passent comme à la télé."), route: '/home-tv' },
  { icon: 'refresh', title: tr("Tes appareils restent à jour"), text: tr("Par ton Nextcloud ou un dossier WebDAV, chiffré."), route: '/settings/data' },
  { icon: 'history', title: tr("Simkl et Letterboxd"), text: tr("Et Lidarr et Readarr dans l'agenda."), route: '/settings/services' },
  { icon: 'user', title: tr("« C'est qui, cet acteur ? » et recherche de répliques"), text: tr("En pause, ou dans les réglages du lecteur. Et un mode cinéma avec bandes-annonces.") },
  { icon: 'moon', title: tr("Pour dormir"), text: tr("Pluie, vagues, histoire du soir : tout s'éteint doucement."), route: '/sleep' },
  { icon: 'disc', title: tr("Quiz musical et playlists importées"), text: tr("Depuis Spotify, Deezer ou une simple liste de titres."), route: '/quiz' },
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
