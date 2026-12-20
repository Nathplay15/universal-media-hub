import type { DirectSourceType } from '../direct/vault';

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
    desc: 'Serveur multimédia libre : films, séries, musique, TV.',
    fields: ['baseUrl', 'username', 'password', 'token', 'userName'],
    placeholders: { baseUrl: 'http://192.168.1.10:8096', token: 'Optionnel' },
    labels: { token: 'Clé API (alternative)', userName: 'Utilisateur à utiliser avec la clé API' },
    hints: {
      baseUrl: 'Adresse du serveur, avec le port (8096 en HTTP, 8920 en HTTPS). Le « http:// » est ajouté si absent.',
      token: 'Laisse vide si tu utilises ton identifiant + mot de passe (recommandé : progression et favoris liés à ton compte).',
      userName: 'Avec une clé API seulement : nom du profil dont on suit la progression (sinon le premier administrateur).',
    },
    help: 'Connexion directe à ton serveur : lecture directe ou transcodage automatique, reprise synchronisée, « À suivre », favoris, épisode suivant, saut d\'intro.',
  },
  {
    type: 'emby', label: 'Emby', short: 'EM', icon: 'server', color: 'linear-gradient(135deg,#52b54b,#2e7d32)', category: 'server',
    desc: 'Serveur Emby : mêmes fonctions que Jellyfin.',
    fields: ['baseUrl', 'username', 'password', 'token'],
    placeholders: { baseUrl: 'http://192.168.1.10:8096' },
    labels: { token: 'Clé API (alternative)' },
  },
  {
    type: 'plex', label: 'Plex', short: 'PX', icon: 'globe', color: 'linear-gradient(135deg,#e5a00d,#cc7b19)', category: 'server',
    desc: 'Serveur Plex via son token. URL vide = découverte automatique.',
    fields: ['token', 'baseUrl'],
    placeholders: { baseUrl: 'http://192.168.1.10:32400 (optionnel)', token: 'X-Plex-Token' },
    labels: { token: 'Token Plex (X-Plex-Token)', baseUrl: 'URL du serveur (optionnel)' },
    hints: { token: 'Plex Web → n\'importe quel média → ⋯ → Infos → « Afficher le XML » : le token est à la fin de l\'URL.' },
  },
  {
    type: 'kodi', label: 'Kodi', short: 'KO', icon: 'tv', color: 'linear-gradient(135deg,#17b2e7,#1270a8)', category: 'server',
    desc: 'Bibliothèque Kodi + télécommande complète.',
    fields: ['baseUrl', 'username', 'password'],
    placeholders: { baseUrl: 'http://192.168.1.20:8080' },
    hints: { baseUrl: 'Kodi → Paramètres → Services → Contrôle : active « Autoriser le contrôle à distance via HTTP ».', username: 'Sans identifiants, la lecture peut aussi se faire sur le téléphone.' },
  },
  {
    type: 'jellyseerr', label: 'Jellyseerr / Overseerr', short: 'JS', icon: 'sparkles', color: 'linear-gradient(135deg,#6366f1,#a855f7)', category: 'server',
    desc: 'Découvre les tendances et demande des films ou séries à ajouter.',
    fields: ['baseUrl', 'token'],
    placeholders: { baseUrl: 'http://192.168.1.10:5055', token: 'Clé API' },
    labels: { token: 'Clé API' },
    hints: {
      baseUrl: 'Adresse de Jellyseerr ou Overseerr (port 5055 par défaut).',
      token: 'Jellyseerr → Paramètres → Général → « Clé API ». Les demandes sont faites au nom du compte administrateur.',
    },
    help: 'Ajoute une page « Demandes » (dans Explorer) : tendances, films et séries populaires, recherche TMDB, où regarder en streaming, demande en un geste et suivi des demandes.',
  },
  {
    type: 'subsonic', label: 'Navidrome / Subsonic', short: 'ND', icon: 'music', color: 'linear-gradient(135deg,#0084ff,#00c6ff)', category: 'server',
    desc: 'Musique : Navidrome, Airsonic, Gonic, Ampache…',
    fields: ['baseUrl', 'username', 'password'],
    placeholders: { baseUrl: 'http://192.168.1.10:4533' },
  },
  {
    type: 'audiobookshelf', label: 'Audiobookshelf', short: 'AB', icon: 'headphones', color: 'linear-gradient(135deg,#c4762b,#8a4b14)', category: 'server',
    desc: 'Livres audio et podcasts, avec chapitres et progression synchronisée.',
    fields: ['baseUrl', 'username', 'password', 'token'],
    placeholders: { baseUrl: 'http://192.168.1.10:13378', token: 'Optionnel' },
    labels: { token: 'Clé API (alternative)' },
    hints: {
      baseUrl: 'Adresse d\'Audiobookshelf (port 13378 par défaut, ou 80 avec Docker).',
      token: 'Laisse vide si tu utilises ton identifiant + mot de passe. Sinon : Audiobookshelf → Paramètres → Clés API.',
    },
    help: 'Reprise là où tu t\'étais arrêté, sur tous tes appareils. Chapitres, vitesse de lecture et minuterie de sommeil dans le lecteur.',
  },
  {
    type: 'kavita', label: 'Kavita', short: 'KV', icon: 'book-open', color: 'linear-gradient(135deg,#4ac694,#2b7a5b)', category: 'server',
    desc: 'BD, mangas et comics, avec reprise de lecture.',
    fields: ['baseUrl', 'username', 'password', 'token'],
    placeholders: { baseUrl: 'http://192.168.1.10:5000', token: 'Optionnel' },
    labels: { token: 'Clé API (alternative)' },
    hints: { baseUrl: 'Adresse de Kavita (port 5000 par défaut).', token: 'Kavita → Paramètres utilisateur → 3rd Party Clients → clé API. Laisse vide avec identifiant + mot de passe.' },
    help: 'Lecteur page par page (sens manga possible) ou en défilement continu (webtoon), progression synchronisée avec Kavita.',
  },
  {
    type: 'komga', label: 'Komga', short: 'KG', icon: 'book-open', color: 'linear-gradient(135deg,#005ed3,#00a0e9)', category: 'server',
    desc: 'BD, mangas et comics, avec reprise de lecture.',
    fields: ['baseUrl', 'username', 'password', 'token'],
    placeholders: { baseUrl: 'http://192.168.1.10:25600', token: 'Optionnel' },
    labels: { username: 'E-mail', token: 'Clé API (alternative)' },
    hints: { baseUrl: 'Adresse de Komga (port 25600 par défaut).', token: 'Komga → Mon compte → Clés API. Laisse vide avec e-mail + mot de passe.' },
    help: 'Lecteur page par page (sens manga possible) ou en défilement continu (webtoon), progression synchronisée avec Komga.',
  },
  {
    type: 'iptv', label: 'TV / IPTV', short: 'TV', icon: 'live', color: 'linear-gradient(135deg,#ff3b4e,#ff8a00)', category: 'online',
    desc: 'Playlist M3U ou compte Xtream, avec guide des programmes.',
    fields: ['baseUrl', 'username', 'password', 'epgUrl'],
    placeholders: { baseUrl: 'https://exemple.com/playlist.m3u', epgUrl: 'https://exemple.com/guide.xml(.gz) — optionnel' },
    labels: { baseUrl: 'URL de la playlist M3U (ou du serveur Xtream)', username: 'Utilisateur Xtream (optionnel)', password: 'Mot de passe Xtream', epgUrl: 'Guide TV XMLTV (optionnel)' },
    help: 'Pas d\'abonnement ? Choisis une liste de chaînes gratuites et légales (projet iptv-org).',
    presets: [
      { label: 'Chaînes gratuites · France', name: 'TV gratuite France', values: { baseUrl: 'https://iptv-org.github.io/iptv/countries/fr.m3u' } },
      { label: 'Belgique', name: 'TV gratuite Belgique', values: { baseUrl: 'https://iptv-org.github.io/iptv/countries/be.m3u' } },
      { label: 'Suisse', name: 'TV gratuite Suisse', values: { baseUrl: 'https://iptv-org.github.io/iptv/countries/ch.m3u' } },
      { label: 'Canada', name: 'TV gratuite Canada', values: { baseUrl: 'https://iptv-org.github.io/iptv/countries/ca.m3u' } },
      { label: 'Infos du monde', name: 'Infos du monde', values: { baseUrl: 'https://iptv-org.github.io/iptv/categories/news.m3u' } },
    ],
    hints: { username: 'Renseigne-le uniquement pour un abonnement Xtream Codes : la playlist et le guide sont alors trouvés automatiquement.' },
  },
  {
    type: 'radio', label: 'Radios', short: 'RD', icon: 'radio', color: 'linear-gradient(135deg,#f7971e,#ffd200)', category: 'online',
    desc: 'Plus de 40 000 radios du monde entier, sans compte.',
    fields: ['path'],
    labels: { path: 'Pays (code à 2 lettres)' },
    placeholders: { path: 'FR' },
    hints: { path: 'Pour la bibliothèque « Radios de mon pays ». Laisse vide pour utiliser la langue du téléphone.' },
    help: 'Annuaire libre Radio Browser : radios populaires de ton pays et du monde, recherche par nom.',
  },
  {
    type: 'podcast', label: 'Podcasts', short: 'PC', icon: 'podcast', color: 'linear-gradient(135deg,#8e2de2,#c86dd7)', category: 'online',
    desc: 'Abonnements RSS, recherche dans l\'annuaire Apple Podcasts.',
    fields: ['urls'],
    labels: { urls: 'Flux RSS (un par ligne)' },
    placeholders: { urls: 'https://feeds.exemple.com/podcast.xml' },
    hints: { urls: 'Tu pourras aussi chercher et t\'abonner depuis la recherche de podcasts, dans la fiche de cette source.' },
  },
  {
    type: 'stremio', label: 'Addons Stremio', short: 'ST', icon: 'sparkles', color: 'linear-gradient(135deg,#7b5bf5,#4a2fbd)', category: 'online',
    desc: 'Catalogues et flux HTTP d\'addons compatibles Stremio.',
    fields: ['urls'],
    labels: { urls: 'URLs des manifest.json (une par ligne)' },
    placeholders: { urls: 'https://addon.exemple.com/manifest.json' },
    hints: { urls: 'Seuls les flux HTTP(S) sont lus (pas de torrents). Tu es responsable des contenus auxquels donnent accès les addons que tu ajoutes.' },
  },
  {
    type: 'links', label: 'Liens directs', short: 'URL', icon: 'link', color: 'linear-gradient(135deg,#3a7bd5,#00d2ff)', category: 'online',
    desc: 'Fichiers vidéo/audio ou flux HLS accessibles par URL.',
    fields: ['urls'],
    labels: { urls: 'Liens (un par ligne, « Titre | URL » possible)' },
    placeholders: { urls: 'Ma vidéo | https://exemple.com/video.mp4' },
  },
  {
    type: 'webdav', label: 'WebDAV / Nextcloud', short: 'DAV', icon: 'cloud', color: 'linear-gradient(135deg,#0082c9,#1cafff)', category: 'network',
    desc: 'Nextcloud, NAS Synology/QNAP, serveurs WebDAV.',
    fields: ['baseUrl', 'username', 'password'],
    placeholders: { baseUrl: 'https://cloud.exemple.com/remote.php/dav/files/moi' },
  },
  {
    type: 'smb', label: 'Partage Windows (SMB)', short: 'SMB', icon: 'hdd', color: 'linear-gradient(135deg,#00b4db,#0083b0)', category: 'network', nativeOnly: true,
    desc: 'Dossiers partagés Windows, NAS, Samba.',
    fields: ['host', 'port', 'share', 'path', 'username', 'password', 'domain'],
    placeholders: { host: '192.168.1.20', port: '445', share: 'Videos', path: '/', domain: 'WORKGROUP (optionnel)' },
    labels: { share: 'Nom du partage', path: 'Dossier de départ' },
  },
  {
    type: 'ftp', label: 'FTP', short: 'FTP', icon: 'hdd', color: 'linear-gradient(135deg,#636fa4,#3f4c6b)', category: 'network', nativeOnly: true,
    desc: 'Serveur FTP du NAS ou de la box.',
    fields: ['host', 'port', 'path', 'username', 'password'],
    placeholders: { host: '192.168.1.20', port: '21', path: '/' },
  },
  {
    type: 'sftp', label: 'SFTP / SSH', short: 'SSH', icon: 'lock', color: 'linear-gradient(135deg,#434343,#1f1f1f)', category: 'network', nativeOnly: true,
    desc: 'Accès sécurisé SSH à un serveur ou NAS.',
    fields: ['host', 'port', 'path', 'username', 'password'],
    placeholders: { host: '192.168.1.20', port: '22', path: '/home/moi/Vidéos' },
  },
  {
    type: 'dlna', label: 'UPnP / DLNA', short: 'DLNA', icon: 'wifi', color: 'linear-gradient(135deg,#11998e,#38ef7d)', category: 'network', nativeOnly: true,
    desc: 'Serveurs multimédia du réseau, découverts automatiquement.',
    fields: [],
  },
];

export function sourceMeta(type?: string): SourceTypeMeta {
  return SOURCE_TYPES.find((t) => t.type === type) ?? { type: 'links', label: type ?? 'Source', short: '?', icon: 'folder', color: 'linear-gradient(135deg,#555,#333)', desc: '', category: 'online', fields: [] };
}
