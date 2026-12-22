import { tr } from '../i18n';
import { APP_VERSION } from './version';

export interface News { icon: string; title: string; text: string; route?: string }

/** Nouveautés de la version, montrées une fois après la mise à jour (les notes complètes sont sur GitHub) */
export const news = (): News[] => [
  { icon: 'cast', title: tr("Films, séries, TV et BD sur un autre écran"), text: tr("Chromecast, télés DLNA, FCast et Kodi : le bouton est dans le lecteur.") },
  { icon: 'live', title: tr("La TV en direct se met en pause"), text: tr("Retour en arrière, replay, mosaïque de quatre chaînes, versions SD et HD réunies."), route: '/live' },
  { icon: 'cc', title: tr("Sous-titres traduits et synchronisés au toucher"), text: tr("Lecteur → Sous-titres.") },
  { icon: 'image', title: tr("Captures, extraits, zoom sans bandes noires"), text: tr("Lecteur → Réglages.") },
  { icon: 'search', title: tr("Recherche dans les réglages"), text: tr("Et une page Diagnostic avec un rapport à partager."), route: '/settings' },
  { icon: 'sparkles', title: tr("Choisir à deux, défis, avertissements de contenu"), text: tr("Dans Explorer, avec le journal et les nouveautés de la semaine."), route: '/libraries' },
  { icon: 'book-open', title: tr("Livres lus à voix haute, passages surlignés"), text: tr("Et les BD en double page, sans leurs bords blancs.") },
  { icon: 'image', title: tr("Photos de famille"), text: tr("Immich et Nextcloud, en diaporama sur la télé."), route: '/settings/add' },
  { icon: 'clock', title: tr("Réveil avec une radio ou une playlist"), text: tr("Et la liste des titres entendus à la radio."), route: '/libraries' },
  { icon: 'users', title: tr("Mode invité et télécommande"), text: tr("Tes invités proposent un titre avec un QR code ; la lecture passe d'un écran à l'autre."), route: '/remotes' },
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
