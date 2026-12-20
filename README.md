<div align="center">

# Media Hub

**Tous tes médias, une seule app.**

Une app Android qui réunit Jellyfin, Plex, Emby, Kodi, la TV/IPTV, tes NAS, ta musique et tes podcasts,
avec une seule interface et un seul lecteur. Sans serveur intermédiaire, sans compte, sans pub.

[**Télécharger l'APK**](https://github.com/nathplay15/universal-media-hub/releases/latest) · [Roadmap](ROADMAP.md)

</div>

---

## Ce que fait l'app

### Sources prises en charge

| Source | Ce qui marche |
| --- | --- |
| **Jellyfin / Emby** | Bibliothèques, lecture directe ou transcodage automatique, reprise synchronisée, « À suivre », favoris et vus synchronisés, saut d'intro (marqueurs du serveur), chapitres, pistes audio et sous-titres, choix de qualité, TV en direct |
| **Plex** | Bibliothèques, « En cours » (On Deck), transcodage HLS, reprise et scrobble synchronisés, sous-titres |
| **Kodi** | Bibliothèque films et séries, lecture sur l'appareil, **télécommande complète** (pavé, volume, pistes), envoi d'une vidéo vers la TV |
| **TV / IPTV** | Listes M3U/M3U8 et comptes Xtream Codes, guide des programmes XMLTV (y compris `.gz`), zapping, flux `.ts` via mpegts.js ; listes de chaînes gratuites et légales (iptv-org) en un tap |
| **Navidrome / Subsonic** | Artistes, albums, morceaux, lecteur audio avec file d'attente |
| **Audiobookshelf** | Livres audio et podcasts : reprise synchronisée entre appareils, chapitres, vitesse, minuterie de sommeil (dont « fin du chapitre ») |
| **Kavita / Komga** | BD, mangas et comics : lecteur page par page (sens de lecture manga possible) ou en défilement continu (webtoon), double tap pour zoomer, reprise et progression synchronisées, tome suivant |
| **Podcasts** | Flux RSS, recherche et abonnement en un geste (annuaire iTunes), reprise par épisode |
| **Addons Stremio** | Catalogues et flux HTTP des addons |
| **Liens directs** | N'importe quelle URL de vidéo, de flux HLS ou d'audio |
| **WebDAV / Nextcloud** | Navigation dans les dossiers, sous-titres posés à côté des vidéos |
| **SMB, FTP, SFTP** | Partages Windows, NAS, Freebox, seedbox (app Android) |
| **UPnP / DLNA** | Serveurs découverts automatiquement sur le réseau (app Android) |
| **Fichiers du téléphone** | Lecture des vidéos et musiques de l'appareil |
| **Radios** | Plus de 40 000 radios du monde entier (annuaire Radio Browser), sans compte : radios de ton pays et les plus écoutées |
| **Jellyseerr / Overseerr** | Page « Demandes » : tendances, films et séries populaires ou à venir, recherche TMDB, demande d'un film ou de saisons précises, suivi et annulation des demandes, « Où regarder » |

### Netflix, Prime Video, Crunchyroll, Spotify…

Ces services ne proposent **aucune API publique** qui permette à une autre app de lire leurs contenus : impossible de les intégrer comme Jellyfin. Media Hub fait ce qui est faisable honnêtement : la fiche Jellyseerr d'un titre indique sur quelles plateformes il est disponible dans ton pays (données JustWatch via TMDB), et toucher un logo ouvre directement la recherche du titre dans l'appli du service (Netflix, Prime Video, Disney+, Crunchyroll, Max, Paramount+, Apple TV, Canal+, ADN…).

### Interface

- Accueil inspiré de Moonfin : grande bannière avec fond et logo, puis les rangées Reprendre, À suivre, Ajouts récents et Favoris de toutes tes sources.
- Recherche globale dans toutes les sources à la fois, avec l'historique des recherches.
- Fiches détaillées : synopsis, distribution, saisons et épisodes, titres similaires, infos techniques (4K, HDR, codecs).
- Ma liste, historique et statistiques de visionnage, gérés localement et synchronisés avec Jellyfin et Plex.
- Guide TV avec les programmes en cours et à suivre.
- Thèmes sombre, OLED, clair ou automatique, couleur d'accent au choix, trois tailles d'affiches.
- Conçu pour le téléphone : barre d'onglets, feuilles qu'on glisse, appui long pour les actions, retour haptique. Fonctionne aussi sur tablette et sur Android TV (navigation à la télécommande).

### Lecteur

- Lecture directe, HLS ou MPEG-TS. Si l'appareil ne sait pas lire un fichier, l'app bascule seule sur le transcodage, à la même position.
- **Lecteur natif ExoPlayer (bêta, app Android)** : à activer dans Réglages → Lecture. ExoPlayer (Media3) et les décodeurs audio FFmpeg publiés par Jellyfin lisent le fichier d'origine sans transcodage : MKV, EAC3, DTS, TrueHD, sous-titres PGS, HDR10 et Dolby Vision si l'appareil les gère, son Dolby/DTS envoyé tel quel à l'ampli. Sur Android TV, la fréquence de l'écran peut se caler sur celle du film (24p, 25p…). La vidéo est affichée sous l'interface habituelle : gestes, menus, saut d'intro et épisode suivant restent identiques. En cas d'échec, l'app repasse seule sur le lecteur classique.
- Gestes : double appui pour avancer ou reculer (avec cumul), glisser à gauche pour la luminosité, à droite pour le volume, horizontalement pour se déplacer, appui long pour lire en ×2.
- Sous-titres SRT, VTT et ASS, réglables en taille, couleur, fond, position et décalage. On peut charger un fichier depuis le téléphone ; les sous-titres image (PGS) sont incrustés par le serveur.
- Pistes audio, qualité, vitesse, format d'image, chapitres.
- Bouton « Passer l'intro » et carte « Épisode suivant » avec compte à rebours.
- Minuterie de mise en veille, verrouillage de l'écran, Picture-in-Picture, envoi vers Kodi ou Chromecast.
- Panneau de statistiques (méthode de lecture, codecs, tampon, images perdues).

### Confidentialité

L'app parle **directement** à tes serveurs. Les identifiants sont chiffrés (AES-GCM) sur le téléphone et ne vont nulle part ailleurs. Une sauvegarde exportable permet de changer de téléphone.

---

## Installation

1. Sur ton téléphone Android, ouvre la [dernière release](https://github.com/nathplay15/universal-media-hub/releases/latest).
2. Télécharge `MediaHub-vX.Y.Z.apk` et ouvre-le. Android te demandera d'autoriser l'installation depuis le navigateur.
3. Lance l'app, touche **Ajouter ma première source** et choisis par exemple Jellyfin.

### Se connecter à Jellyfin

- **Adresse** : `http://IP-DU-SERVEUR:8096`, par exemple `http://192.168.1.10:8096`. Le `http://` est ajouté si tu l'oublies, et une adresse copiée depuis l'interface web (`…/web/#/home`) est nettoyée automatiquement.
- **Identifiant et mot de passe** de ton compte Jellyfin : c'est la méthode recommandée, car la progression et les favoris restent liés à ton compte.
- **Ou bien Quick Connect** : renseigne l'adresse, touche « Se connecter avec un code », puis saisis le code affiché dans Jellyfin (Profil → Quick Connect) depuis un appareil déjà connecté. Pas de mot de passe à taper sur le téléphone. Quick Connect doit être activé sur le serveur (Tableau de bord → Général).
- **Ou bien une clé API** (Tableau de bord → Clés API), avec éventuellement le nom de l'utilisateur à utiliser.

### Hors ligne

Sur un film, un épisode ou un livre audio, touche **Télécharger** (ou « Télécharger la saison » dans le menu « … » d'une saison). Le téléchargement continue en arrière-plan avec une notification Android. Les titres téléchargés se retrouvent dans **Explorer → Téléchargements** et se lancent même sans réseau. Par défaut, les téléchargements attendent le Wi-Fi (réglable dans Réglages → Lecture).

### Se connecter à Audiobookshelf

Ajoute une source **Audiobookshelf** avec l'adresse (port 13378 par défaut) et ton identifiant + mot de passe, ou une clé API. Les livres en cours apparaissent dans « Reprendre l'écoute » sur l'accueil ; la progression est envoyée au serveur pendant l'écoute.

### Se connecter à Jellyseerr

Ajoute une source **Jellyseerr / Overseerr** avec l'adresse (port 5055 par défaut) et la clé API (Jellyseerr → Paramètres → Général). Une tuile **Demandes** apparaît dans Explorer, et la recherche principale propose « Demander via Jellyseerr » quand un titre est introuvable.

Hors de chez toi, utilise l'adresse publique de ton serveur (reverse proxy en HTTPS, Tailscale, etc.).

---

## Développement

Pré-requis : Node 22, et pour l'APK : JDK 21 et le SDK Android 35.

```bash
npm ci
npm run dev          # interface dans le navigateur : http://localhost:5173
npm test             # tests unitaires (Vitest)
npm run typecheck
npm run build        # build web de production
npm run android:apk  # APK de debug : apps/web/android/app/build/outputs/apk/debug/
```

Dans le navigateur, certaines sources sont limitées par le CORS et les sources réseau natives (SMB, FTP, SFTP, DLNA) sont indisponibles. Dans l'app Android, les requêtes passent par la couche native et tout fonctionne.

### Structure

```
apps/web/
  src/
    direct/          connexion aux sources (une classe par type dans providers/)
    player/          lecteur vidéo, lecteur audio, sous-titres
    pages/           écrans de l'app
    ui/              composants (cartes, rangées, feuilles, icônes…)
    lib/             état local, routeur, thème, navigation au D-pad
  android/           projet Android (Capacitor) et plugins natifs Java :
                     SMB/FTP/SFTP, DLNA, Chromecast
packages/types/      types partagés (MediaItem, StreamInfo…)
```

Pour ajouter une source, il suffit d'implémenter l'interface `DirectProvider` (`apps/web/src/direct/types.ts`), puis de la déclarer dans `providers/index.ts` et `lib/sourceTypes.ts`.

### Choix techniques

L'app est écrite en **TypeScript + React**, empaquetée pour Android avec **Capacitor**. Les parties qui exigent du natif (partages SMB/FTP/SFTP, DLNA, Chromecast) sont des plugins Java. Ce choix donne une interface riche et rapide à faire évoluer, et une seule base de code pour le téléphone, la tablette et Android TV.

La seule vraie limite concerne le **décodage vidéo** : le lecteur s'appuie sur la WebView, qui ne lit pas certains formats (MKV avec DTS/TrueHD, sous-titres PGS, Dolby Vision). Avec Jellyfin et Plex, ce n'est pas bloquant puisque le serveur transcode automatiquement. Pour lire ces formats sans transcodage, l'app Android propose un lecteur natif ExoPlayer (Media3), en bêta : c'est un plugin qui affiche la vidéo derrière la WebView transparente, piloté par la même interface que le lecteur classique.

---

## Publier une version

Deux façons de faire :

- **Depuis GitHub** : onglet *Actions* → *Release* → *Run workflow*, puis saisir la version (par exemple `1.2.0`).
- **En ligne de commande** : `git tag v1.2.0 && git push origin v1.2.0`.

Le workflow lance les tests, construit l'APK, puis crée la release `v1.2.0` avec `MediaHub-v1.2.0.apk`, son empreinte SHA-256 et la liste des changements.

### Signature (recommandé)

Sans configuration, l'APK est signé avec une clé de debug qui change à chaque build : il faut alors désinstaller l'ancienne version avant d'installer la nouvelle. Pour pouvoir mettre à jour l'app directement, crée une clé une fois pour toutes :

```bash
keytool -genkeypair -v -keystore mediahub.keystore -alias mediahub -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 mediahub.keystore   # copier le résultat
```

Ajoute ensuite ces secrets dans *Settings → Secrets and variables → Actions* :

| Secret | Valeur |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | le contenu encodé en base64 |
| `ANDROID_KEYSTORE_PASSWORD` | le mot de passe du keystore |
| `ANDROID_KEY_ALIAS` | `mediahub` |
| `ANDROID_KEY_PASSWORD` | le mot de passe de la clé (souvent le même) |

Conserve `mediahub.keystore` en lieu sûr et **ne le commite jamais**.

---

## Licence

Media Hub est un logiciel libre distribué sous licence **GNU GPL v3 ou ultérieure** (voir [LICENSE](LICENSE)). Elle est imposée par les décodeurs FFmpeg du lecteur natif : tu peux réutiliser et modifier le code, à condition de publier tes modifications sous la même licence.
