import { tr } from '../i18n';
import { APP_VERSION } from './version';

export interface News { icon: string; title: string; text: string; route?: string }

/** Nouveautés de la version, montrées une fois après la mise à jour (les notes complètes sont sur GitHub) */
export const news = (): News[] => [
  { icon: 'tv', title: tr("Bien plus simple à la télécommande"), text: tr("Contour net sur chaque bouton, accueil facile à parcourir avec beaucoup de sources, menu de gauche toujours à portée.") },
  { icon: 'gamepad', title: tr("Jeux rétro avec RomM"), text: tr("Game Boy, Super Nintendo, PlayStation… à la manette ou au doigt, avec tes sauvegardes partout."), route: '/settings/add?type=romm' },
  { icon: 'users', title: tr("La même musique sur plusieurs téléphones"), text: tr("Au même moment, sur le même Wi-Fi."), route: '/party' },
  { icon: 'skip', title: tr("Passer l'intro, même sans serveur"), text: tr("Le générique est reconnu à l'oreille d'un épisode à l'autre.") },
  { icon: 'cc', title: tr("Des sous-titres quand il n'y en a pas"), text: tr("Créés en écoutant la vidéo, sur l'appareil. Et des réglages d'image pour chaque série.") },
  { icon: 'live', title: tr("Enregistrer toute une série à la télé"), text: tr("Depuis le guide, et les pubs des enregistrements se passent."), route: '/live' },
  { icon: 'book-open', title: tr("Bulles de manga traduites"), text: tr("Dans la liseuse. Et tes lectures avancent sur AniList et MyAnimeList.") },
  { icon: 'headphones', title: tr("Lire et écouter en même temps"), text: tr("Le livre suit la voix du livre audio. Et les BD en CBR et CB7 s'ouvrent."), route: '/books' },
  { icon: 'phone', title: tr("Envoyer un téléchargement par le Wi-Fi"), text: tr("Vers un autre appareil de la maison, sans serveur."), route: '/downloads' },
  { icon: 'zap', title: tr("Démarrage plus rapide"), text: tr("Surtout sur Fire TV et tablette.") },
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
