import type { DirectSourceType } from '../direct/vault';
import { tr } from '../i18n';

export type Field = 'baseUrl' | 'host' | 'port' | 'domain' | 'share' | 'path' | 'username' | 'password' | 'token' | 'urls' | 'epgUrl' | 'userName';

export interface SourceTypeMeta {
  type: DirectSourceType;
  label: string;
  short: string;
  icon: string;
  color: string;
  desc: string;
  category: 'server' | 'online' | 'network';
  nativeOnly?: boolean;
  fields: Field[];
  placeholders?: Partial<Record<Field, string>>;
  labels?: Partial<Record<Field, string>>;
  hints?: Partial<Record<Field, string>>;
  help?: string;
  presets?: { label: string; name: string; values: { baseUrl?: string; epgUrl?: string } }[];
}

export const SOURCE_TYPES: SourceTypeMeta[] = [
  {
    type: 'jellyfin', label: 'Jellyfin', short: 'JF', icon: 'server', color: 'linear-gradient(135deg,#aa5cc3,#00a4dc)', category: 'server',
    desc: tr("Serveur multimédia libre : films, séries, musique, TV."),
    fields: ['baseUrl', 'username', 'password', 'token', 'userName'],
    placeholders: { baseUrl: 'http://192.168.1.10:8096', token: tr("Optionnel") },
    labels: { token: tr("Clé API (alternative)"), userName: tr("Utilisateur à utiliser avec la clé API") },
    hints: {
      token: tr("Laisse vide si tu utilises ton identifiant + mot de passe (recommandé : progression et favoris liés à ton compte)."),
      userName: tr("Avec une clé API seulement : nom du profil dont on suit la progression (sinon le premier administrateur)."),
    },
    help: tr("Connexion directe à ton serveur : lecture directe ou transcodage automatique, reprise synchronisée, « À suivre », favoris, épisode suivant, saut d'intro."),
  },
  {
    type: 'emby', label: 'Emby', short: 'EM', icon: 'server', color: 'linear-gradient(135deg,#52b54b,#2e7d32)', category: 'server',
    desc: tr("Serveur Emby : mêmes fonctions que Jellyfin."),
    fields: ['baseUrl', 'username', 'password', 'token'],
    placeholders: { baseUrl: 'http://192.168.1.10:8096' },
    labels: { token: tr("Clé API (alternative)") },
  },
  {
    type: 'plex', label: 'Plex', short: 'PX', icon: 'globe', color: 'linear-gradient(135deg,#e5a00d,#cc7b19)', category: 'server',
    desc: tr("Connexion par code (plex.tv/link) ou token. URL vide = serveur trouvé automatiquement."),
    fields: ['token', 'baseUrl'],
    placeholders: { baseUrl: 'http://192.168.1.10:32400 (optionnel)', token: 'X-Plex-Token' },
    labels: { token: tr("Token Plex (X-Plex-Token)"), baseUrl: tr("URL du serveur (optionnel)") },
    hints: { token: tr("Le plus simple : « Se connecter avec un code ». Sinon, Plex Web → un média → ⋯ → Infos → « Afficher le XML » : le token est à la fin de l'URL.") },
  },
  {
    type: 'kodi', label: 'Kodi', short: 'KO', icon: 'tv', color: 'linear-gradient(135deg,#17b2e7,#1270a8)', category: 'server',
    desc: tr("Bibliothèque Kodi + télécommande complète."),
    fields: ['baseUrl', 'username', 'password'],
    placeholders: { baseUrl: 'http://192.168.1.20:8080' },
    hints: { baseUrl: tr("Kodi → Paramètres → Services → Contrôle : active « Autoriser le contrôle à distance via HTTP »."), username: tr("Sans identifiants, la lecture peut aussi se faire sur le téléphone.") },
  },
  {
    type: 'jellyseerr', label: tr("Seerr (Jellyseerr / Overseerr)"), short: 'JS', icon: 'sparkles', color: 'linear-gradient(135deg,#6366f1,#a855f7)', category: 'server',
    desc: tr("Découvre les tendances et demande des films ou séries à ajouter."),
    fields: ['baseUrl', 'username', 'password', 'token'],
    placeholders: { baseUrl: 'http://192.168.1.10:5055', token: tr("Optionnel") },
    labels: { username: tr("Identifiant ou e-mail"), token: tr("Clé API (administrateur, optionnel)") },
    hints: {
      baseUrl: tr("Adresse de Seerr, Jellyseerr ou Overseerr (port 5055 par défaut)."),
      username: tr("Ton compte Jellyfin/Emby, ou ton compte local Seerr : chaque utilisateur fait ses propres demandes, avec ses droits."),
      token: tr("Laisse vide avec identifiant + mot de passe. Sinon : Seerr → Paramètres → Général → « Clé API » (demandes au nom de l'administrateur)."),
    },
    help: tr("Ajoute une page « Demandes » (dans Explorer) : tendances, films et séries populaires, recherche TMDB, où regarder en streaming, demande en un geste et suivi des demandes."),
  },
  {
    type: 'sonarr', label: 'Sonarr', short: 'SO', icon: 'tv', color: 'linear-gradient(135deg,#00ccff,#0077b6)', category: 'server',
    desc: tr("Séries : épisodes à venir et ajout de nouvelles séries."),
    fields: ['baseUrl', 'token'],
    placeholders: { baseUrl: 'http://192.168.1.10:8989' },
    labels: { token: tr("Clé API") },
    hints: { token: tr("Sonarr → Settings → General → Security → API Key.") },
    help: tr("Ajoute une page « Agenda » (dans Explorer) : sorties des prochaines semaines et ajout de séries en un geste."),
  },
  {
    type: 'radarr', label: 'Radarr', short: 'RA', icon: 'film', color: 'linear-gradient(135deg,#ffc230,#e08700)', category: 'server',
    desc: tr("Films : sorties à venir et ajout de nouveaux films."),
    fields: ['baseUrl', 'token'],
    placeholders: { baseUrl: 'http://192.168.1.10:7878' },
    labels: { token: tr("Clé API") },
    hints: { token: tr("Radarr → Settings → General → Security → API Key.") },
    help: tr("Ajoute une page « Agenda » (dans Explorer) : sorties des prochaines semaines et ajout de films en un geste."),
  },
  {
    type: 'lidarr', label: 'Lidarr', short: 'LI', icon: 'music', color: 'linear-gradient(135deg,#00a65b,#006b3b)', category: 'server',
    desc: tr("Musique : albums à venir et ajout de nouveaux artistes."),
    fields: ['baseUrl', 'token'],
    placeholders: { baseUrl: 'http://192.168.1.10:8686' },
    labels: { token: tr("Clé API") },
    hints: { token: 'Lidarr → Settings → General → Security → API Key.' },
    help: tr("Ajoute une page « Agenda » (dans Explorer) : albums des prochaines semaines et ajout d'artistes en un geste."),
  },
  {
    type: 'readarr', label: 'Readarr', short: 'RE', icon: 'book-open', color: 'linear-gradient(135deg,#8e2222,#5a1212)', category: 'server',
    desc: tr("Livres : parutions à venir et ajout de nouveaux livres."),
    fields: ['baseUrl', 'token'],
    placeholders: { baseUrl: 'http://192.168.1.10:8787' },
    labels: { token: tr("Clé API") },
    hints: { token: 'Readarr → Settings → General → Security → API Key.' },
    help: tr("Ajoute une page « Agenda » (dans Explorer) : livres des prochaines semaines et ajout en un geste."),
  },
  {
    type: 'qbittorrent', label: 'qBittorrent', short: 'QB', icon: 'download', color: 'linear-gradient(135deg,#2f67ba,#5ba0f2)', category: 'server',
    desc: tr("Suivre les téléchargements du serveur, pause et reprise."),
    fields: ['baseUrl', 'username', 'password'],
    placeholders: { baseUrl: 'http://192.168.1.10:8080' },
    hints: { baseUrl: tr("L'adresse de l'interface web (Options → Interface Web, à activer sur le serveur).") },
    help: tr("Ajoute une page « Téléchargements du serveur » (dans Explorer) : ce qui arrive, la vitesse et le temps restant."),
  },
  {
    type: 'sabnzbd', label: 'SABnzbd', short: 'SA', icon: 'download', color: 'linear-gradient(135deg,#f5a800,#c87f00)', category: 'server',
    desc: tr("Suivre les téléchargements du serveur, pause et reprise."),
    fields: ['baseUrl', 'token'],
    placeholders: { baseUrl: 'http://192.168.1.10:8080' },
    labels: { token: tr("Clé API") },
    hints: { token: tr("SABnzbd → Config → General → API Key.") },
    help: tr("Ajoute une page « Téléchargements du serveur » (dans Explorer) : ce qui arrive, la vitesse et le temps restant."),
  },
  {
    type: 'subsonic', label: tr("Navidrome / Subsonic"), short: 'ND', icon: 'music', color: 'linear-gradient(135deg,#0084ff,#00c6ff)', category: 'server',
    desc: tr("Musique : Navidrome, Airsonic, Gonic, Ampache…"),
    fields: ['baseUrl', 'username', 'password'],
    placeholders: { baseUrl: 'http://192.168.1.10:4533' },
  },
  {
    type: 'audiobookshelf', label: 'Audiobookshelf', short: 'AB', icon: 'headphones', color: 'linear-gradient(135deg,#c4762b,#8a4b14)', category: 'server',
    desc: tr("Livres audio et podcasts, avec chapitres et progression synchronisée."),
    fields: ['baseUrl', 'username', 'password', 'token'],
    placeholders: { baseUrl: 'http://192.168.1.10:13378', token: tr("Optionnel") },
    labels: { token: tr("Clé API (alternative)") },
    hints: {
      baseUrl: tr("Adresse d'Audiobookshelf (port 13378 par défaut, ou 80 avec Docker)."),
      token: tr("Laisse vide si tu utilises ton identifiant + mot de passe. Sinon : Audiobookshelf → Paramètres → Clés API."),
    },
    help: tr("Reprise là où tu t'étais arrêté, sur tous tes appareils. Chapitres, vitesse de lecture et minuterie de sommeil dans le lecteur."),
  },
  {
    type: 'kavita', label: 'Kavita', short: 'KV', icon: 'book-open', color: 'linear-gradient(135deg,#4ac694,#2b7a5b)', category: 'server',
    desc: tr("BD, mangas et comics, avec reprise de lecture."),
    fields: ['baseUrl', 'username', 'password', 'token'],
    placeholders: { baseUrl: 'http://192.168.1.10:5000', token: tr("Optionnel") },
    labels: { token: tr("Clé API (alternative)") },
    hints: { token: tr("Kavita → Paramètres utilisateur → 3rd Party Clients → clé API. Laisse vide avec identifiant + mot de passe.") },
    help: tr("Lecteur page par page (sens manga possible) ou en défilement continu (webtoon), progression synchronisée avec Kavita."),
  },
  {
    type: 'komga', label: 'Komga', short: 'KG', icon: 'book-open', color: 'linear-gradient(135deg,#005ed3,#00a0e9)', category: 'server',
    desc: tr("BD, mangas et comics, avec reprise de lecture."),
    fields: ['baseUrl', 'username', 'password', 'token'],
    placeholders: { baseUrl: 'http://192.168.1.10:25600', token: tr("Optionnel") },
    labels: { username: tr("E-mail"), token: tr("Clé API (alternative)") },
    hints: { token: tr("Komga → Mon compte → Clés API. Laisse vide avec e-mail + mot de passe.") },
    help: tr("Lecteur page par page (sens manga possible) ou en défilement continu (webtoon), progression synchronisée avec Komga."),
  },
  {
    type: 'opds', label: tr("Catalogue OPDS"), short: 'OPDS', icon: 'book-open', color: 'linear-gradient(135deg,#b45309,#f59e0b)', category: 'server',
    desc: tr("Calibre-Web, COPS et autres bibliothèques de livres."),
    fields: ['baseUrl', 'username', 'password'],
    labels: { baseUrl: tr("Adresse du catalogue") },
    placeholders: { baseUrl: 'http://192.168.1.10:8083/opds' },
    hints: { baseUrl: tr("L'adresse du serveur suffit souvent : « /opds » est essayé tout seul.") },
    help: tr("EPUB, CBZ, CBR, CB7 et PDF ouverts dans la liseuse de l'app. La page où tu t'arrêtes est retenue sur cet appareil."),
  },
  {
    type: 'romm', label: 'RomM', short: 'RM', icon: 'gamepad', color: 'linear-gradient(135deg,#371f69,#a452fe)', category: 'server',
    desc: tr("Tes jeux rétro, à la manette ou au doigt."),
    fields: ['baseUrl', 'username', 'password', 'token'],
    placeholders: { baseUrl: 'http://192.168.1.10:8080', token: tr("Optionnel") },
    labels: { token: tr("Clé API (alternative)") },
    hints: { token: tr("RomM → ton profil → Clés API. Laisse vide avec identifiant + mot de passe.") },
    help: tr("Le jeu tourne dans l'app. Tes sauvegardes sont rangées sur RomM : commence sur le téléphone, continue sur la télé."),
  },
  {
    type: 'immich', label: 'Immich', short: 'IM', icon: 'image', color: 'linear-gradient(135deg,#fa2921,#ffb400 55%,#1e83f7)', category: 'server',
    desc: tr("Photos et vidéos de famille : chronologie, albums, souvenirs."),
    fields: ['baseUrl', 'token'],
    placeholders: { baseUrl: 'http://192.168.1.10:2283' },
    labels: { token: tr("Clé API") },
    hints: { token: tr("Immich → Paramètres du compte → Clés API. Les droits de lecture suffisent (photos, albums, souvenirs).") },
    help: tr("Diaporama sur la télé, et photos sur l'économiseur d'écran si tu l'actives dans Apparence."),
  },
  {
    type: 'iptv', label: tr("TV / IPTV"), short: 'TV', icon: 'live', color: 'linear-gradient(135deg,#ff3b4e,#ff8a00)', category: 'online',
    desc: tr("Playlist M3U ou compte Xtream, avec guide des programmes."),
    fields: ['baseUrl', 'username', 'password', 'epgUrl'],
    placeholders: { baseUrl: 'https://exemple.com/playlist.m3u', epgUrl: 'https://exemple.com/guide.xml(.gz) — optionnel' },
    labels: { baseUrl: tr("URL de la playlist M3U (ou du serveur Xtream)"), username: tr("Utilisateur Xtream (optionnel)"), password: tr("Mot de passe Xtream"), epgUrl: tr("Guide TV XMLTV (optionnel)") },
    help: tr("Pas d'abonnement ? Choisis une liste de chaînes gratuites et légales (projet iptv-org)."),
    presets: [
      { label: tr("Chaînes gratuites · France"), name: tr("TV gratuite France"), values: { baseUrl: 'https://iptv-org.github.io/iptv/countries/fr.m3u' } },
      { label: tr("Belgique"), name: tr("TV gratuite Belgique"), values: { baseUrl: 'https://iptv-org.github.io/iptv/countries/be.m3u' } },
      { label: tr("Suisse"), name: tr("TV gratuite Suisse"), values: { baseUrl: 'https://iptv-org.github.io/iptv/countries/ch.m3u' } },
      { label: tr("Canada"), name: tr("TV gratuite Canada"), values: { baseUrl: 'https://iptv-org.github.io/iptv/countries/ca.m3u' } },
      { label: tr("Infos du monde"), name: tr("Infos du monde"), values: { baseUrl: 'https://iptv-org.github.io/iptv/categories/news.m3u' } },
    ],
    hints: { username: tr("Renseigne-le uniquement pour un abonnement Xtream Codes : la playlist et le guide sont alors trouvés automatiquement.") },
  },
  {
    type: 'radio', label: tr("Radios"), short: 'RD', icon: 'radio', color: 'linear-gradient(135deg,#f7971e,#ffd200)', category: 'online',
    desc: tr("Plus de 40 000 radios du monde entier, sans compte."),
    fields: ['path'],
    labels: { path: tr("Pays (code à 2 lettres)") },
    placeholders: { path: 'FR' },
    hints: { path: 'Pour la bibliothèque « Radios de mon pays ». Laisse vide pour utiliser la langue du téléphone.' },
    help: tr("Annuaire libre Radio Browser : radios populaires de ton pays et du monde, recherche par nom."),
  },
  {
    type: 'podcast', label: tr("Podcasts"), short: 'PC', icon: 'podcast', color: 'linear-gradient(135deg,#8e2de2,#c86dd7)', category: 'online',
    desc: tr("Abonnements RSS, recherche dans l'annuaire Apple Podcasts."),
    fields: ['urls'],
    labels: { urls: tr("Flux RSS (un par ligne)") },
    placeholders: { urls: 'https://feeds.exemple.com/podcast.xml' },
    hints: { urls: tr("Tu pourras aussi chercher et t'abonner depuis la recherche de podcasts, dans la fiche de cette source.") },
  },
  {
    type: 'stremio', label: tr("Addons Stremio"), short: 'ST', icon: 'sparkles', color: 'linear-gradient(135deg,#7b5bf5,#4a2fbd)', category: 'online',
    desc: tr("Catalogues et flux HTTP d'addons compatibles Stremio."),
    fields: ['urls'],
    labels: { urls: tr("URLs des manifest.json (une par ligne)") },
    placeholders: { urls: 'https://addon.exemple.com/manifest.json' },
    hints: { urls: tr("Seuls les flux HTTP(S) sont lus (pas de torrents). Tu es responsable des contenus auxquels donnent accès les addons que tu ajoutes.") },
  },
  {
    type: 'links', label: tr("Liens directs"), short: 'URL', icon: 'link', color: 'linear-gradient(135deg,#3a7bd5,#00d2ff)', category: 'online',
    desc: tr("Fichiers vidéo/audio ou flux HLS accessibles par URL."),
    fields: ['urls'],
    labels: { urls: 'Liens (un par ligne, « Titre | URL » possible)' },
    placeholders: { urls: tr("Ma vidéo | https://exemple.com/video.mp4") },
  },
  {
    type: 'phonemusic', label: tr("Musique de l'appareil"), short: '♪', icon: 'phone', color: 'linear-gradient(135deg,#f953c6,#b91d73)', category: 'network', nativeOnly: true,
    desc: tr("Tout ce qui est déjà sur ce téléphone ou sa carte, par album et par artiste."),
    help: tr("Android demande une autorisation, puis la musique apparaît dans Explorer, la recherche et les mix. Rien n'est copié."),
    fields: [],
  },
  {
    type: 'webdav', label: tr("WebDAV / Nextcloud"), short: 'DAV', icon: 'cloud', color: 'linear-gradient(135deg,#0082c9,#1cafff)', category: 'network',
    desc: 'Nextcloud, NAS Synology/QNAP, serveurs WebDAV.',
    help: tr("Vidéos, musique et photos. Avec Nextcloud, les photos s'affichent en miniatures."),
    fields: ['baseUrl', 'username', 'password'],
    placeholders: { baseUrl: 'https://cloud.exemple.com/remote.php/dav/files/moi' },
  },
  {
    type: 'smb', label: tr("Partage Windows (SMB)"), short: 'SMB', icon: 'hdd', color: 'linear-gradient(135deg,#00b4db,#0083b0)', category: 'network', nativeOnly: true,
    desc: tr("Dossiers partagés Windows, NAS, Samba."),
    fields: ['host', 'port', 'share', 'path', 'username', 'password', 'domain'],
    placeholders: { host: '192.168.1.20', port: '445', share: 'Videos', path: '/', domain: tr("WORKGROUP (optionnel)") },
    labels: { share: tr("Nom du partage"), path: tr("Dossier de départ") },
  },
  {
    type: 'ftp', label: 'FTP', short: 'FTP', icon: 'hdd', color: 'linear-gradient(135deg,#636fa4,#3f4c6b)', category: 'network', nativeOnly: true,
    desc: tr("Serveur FTP du NAS ou de la box."),
    fields: ['host', 'port', 'path', 'username', 'password'],
    placeholders: { host: '192.168.1.20', port: '21', path: '/' },
  },
  {
    type: 'sftp', label: tr("SFTP / SSH"), short: 'SSH', icon: 'lock', color: 'linear-gradient(135deg,#434343,#1f1f1f)', category: 'network', nativeOnly: true,
    desc: tr("Accès sécurisé SSH à un serveur ou NAS."),
    fields: ['host', 'port', 'path', 'username', 'password'],
    placeholders: { host: '192.168.1.20', port: '22', path: '/home/moi/Vidéos' },
  },
  {
    type: 'dlna', label: tr("UPnP / DLNA"), short: 'DLNA', icon: 'wifi', color: 'linear-gradient(135deg,#11998e,#38ef7d)', category: 'network', nativeOnly: true,
    desc: tr("Serveurs multimédia du réseau, découverts automatiquement."),
    fields: [],
  },
];

export function sourceMeta(type?: string): SourceTypeMeta {
  return SOURCE_TYPES.find((t) => t.type === type) ?? { type: 'links', label: type ?? tr("Source"), short: '?', icon: 'folder', color: 'linear-gradient(135deg,#555,#333)', desc: '', category: 'online', fields: [] };
}

/** Port habituel de chaque serveur : « 192.168.1.10 » suffit, le port est ajouté tout seul */
export const SERVER_PORTS: Partial<Record<DirectSourceType, number>> = {
  jellyfin: 8096, emby: 8096, plex: 32400, kodi: 8080, jellyseerr: 5055, sonarr: 8989, radarr: 7878, lidarr: 8686, readarr: 8787, qbittorrent: 8080, sabnzbd: 8080, subsonic: 4533, audiobookshelf: 13378, kavita: 5000, komga: 25600, immich: 2283,
};

/**
 * Complète une adresse tapée à la main : ajoute http:// et, pour une adresse du réseau local sans port
 * (IP, nom.local, nom sans point), le port habituel du serveur. Les noms de domaine restent tels quels (proxy).
 */
export function completeServerUrl(raw: string, type: DirectSourceType): string {
  let s = raw.trim().replace(/\s+/g, '');
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) s = `http://${s}`;
  try {
    const u = new URL(s);
    const port = SERVER_PORTS[type];
    const lan = /^\d{1,3}(\.\d{1,3}){3}$/.test(u.hostname) || u.hostname.endsWith('.local') || !u.hostname.includes('.') || u.hostname.startsWith('[');
    if (port && !u.port && u.protocol === 'http:' && lan && (u.pathname === '/' || u.pathname === '')) u.port = String(port);
    return u.toString().replace(/\/+$/, '');
  } catch {
    return s;
  }
}

/** Libellés des champs du formulaire d'une source */
export const FIELD_LABELS: Record<Field, string> = {
  baseUrl: tr("Adresse du serveur"),
  host: tr("Hôte / IP"),
  port: tr("Port"),
  domain: tr("Domaine (optionnel)"),
  share: tr("Partage"),
  path: 'Dossier (optionnel)',
  username: tr("Identifiant"),
  password: tr("Mot de passe"),
  token: tr("Jeton"),
  urls: tr("Adresses (une par ligne)"),
  epgUrl: tr("Guide des programmes XMLTV (optionnel)"),
  userName: tr("Utilisateur"),
};
