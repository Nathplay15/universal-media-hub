# Roadmap

Media Hub est une **app mobile autonome** : pas de serveur à installer, l'app se connecte directement à tes sources.
Cette feuille de route liste ce qui est fait et ce qui reste à faire, par ordre de priorité.

## ✅ v1.0 : la base

- [x] Abandon du serveur intermédiaire : tout tourne dans l'app
- [x] Nouveau design mobile (thèmes, couleur d'accent, barre d'onglets, feuilles glissables)
- [x] Accueil façon Moonfin : bannière avec fond et logo, rangées multi-sources
- [x] Jellyfin et Emby complets (transcodage auto, reprise, À suivre, favoris, saut d'intro, chapitres)
- [x] Plex (On Deck, transcodage HLS, scrobble), Kodi (bibliothèque et télécommande)
- [x] IPTV M3U et Xtream avec guide XMLTV, Navidrome/Subsonic, podcasts, addons Stremio, liens directs
- [x] WebDAV, SMB, FTP, SFTP, DLNA, fichiers du téléphone
- [x] Lecteur vidéo avancé (gestes, sous-titres stylables, pistes, qualité, PiP, minuterie, verrouillage)
- [x] Lecteur audio avec file d'attente, mini lecteur et écran « en cours de lecture »
- [x] Ma liste, historique, statistiques, sauvegarde et restauration
- [x] Releases GitHub automatiques avec APK signé
- [x] Compatibilité Android TV (lanceur, navigation à la télécommande)

## ✅ Correctifs récents

- [x] Fin du chargement infini sur certains fichiers (MKV, EAC3…) : détection fiable de ce que le téléphone sait lire, bascule automatique sur le transcodage si la lecture ne démarre pas
- [x] Sessions Jellyfin partagées (plus d'erreurs 401 aléatoires)
- [x] Boutons du lecteur fiables, page épisode, barre d'état et interface plus dense

## 🚧 v1.1 : demandes et découverte (en cours)

- [x] **Jellyseerr / Overseerr** (comme Moonfin) : parcourir les tendances, demander un film ou des saisons, suivre et annuler les demandes
- [x] « Où regarder » (plateformes de streaming du pays) avec ouverture directe dans l'appli du service
- [ ] Fiches enrichies via TMDB : bandes-annonces, casting complet, recommandations hors bibliothèque
- [x] Connexion Jellyfin par **Quick Connect** (code à 6 chiffres, sans mot de passe)
- [ ] Choix du profil au démarrage (plusieurs utilisateurs Jellyfin/Plex)
- [ ] Connexion Plex par code (plex.tv/link) et découverte automatique des serveurs
- [x] Découverte automatique des serveurs Jellyfin sur le réseau local

## 🎬 v1.2 : lecteur natif (en cours)

- [x] **Lecteur natif ExoPlayer (Media3)** en plugin Capacitor (bêta, à activer dans les réglages), vidéo affichée sous l'interface web :
  MKV, DTS, TrueHD, AC-3 sans transcodage, sous-titres PGS et VobSub, HDR10 et Dolby Vision
- [x] Passthrough audio (Dolby / DTS vers l'ampli), via ExoPlayer
- [ ] Activer le lecteur natif par défaut une fois validé sur de vrais appareils
- [ ] Lecteur natif : Picture-in-Picture
- [x] Changement automatique de la fréquence d'affichage (24p) sur Android TV
- [ ] Lecture en arrière-plan avec notification média native

## 📚 v1.3 : livres audio, BD et nouvelles sources

- [x] **Audiobookshelf** : livres audio et podcasts, chapitres, progression synchronisée, minuterie de sommeil
- [ ] Audiobookshelf : signets et téléchargement hors ligne
- [x] **Kavita** et **Komga** : lecteur de BD / mangas (page par page, sens manga, défilement webtoon, zoom), progression synchronisée
- [ ] Kavita / Komga : livres numériques EPUB
- [ ] **Trakt** : synchronisation du vu, liste « à voir », calendrier des sorties — demande de créer une application OAuth sur trakt.tv (client id + secret)
- [ ] **Sonarr / Radarr** : calendrier des épisodes à venir, ajout de films et séries
- [x] **Radios** du monde entier (annuaire Radio Browser)
- [x] **Chaînes TV gratuites et légales** : listes iptv-org proposées à l'ajout d'une source TV
- [ ] « Où regarder » sur chaque fiche, sans Jellyseerr (via TMDB) — demande une clé API TMDB
- [ ] YouTube (lecteur officiel intégré, recherche, abonnements ; clé Google requise)
- [ ] Spotify : parcourir sa bibliothèque et lancer la lecture dans l'appli Spotify

> Netflix, Prime Video, Disney+, Crunchyroll, Max, Paramount+ : la lecture dans l'app est impossible
> (vidéos protégées, aucune API ouverte). L'app indique où regarder et ouvre directement leur appli.

## 🎨 v1.4 : personnalisation et Jellyfin avancé

- [x] Aperçus d'images sur la barre de lecture (trickplay Jellyfin)
- [x] Accueil personnalisable : rangées à masquer ou réordonner, bannière, page de démarrage, taille des affiches
- [x] Contrôle parental : âge maximal (classifications FR, US, UK…), code à 4 chiffres pour les réglages
- [ ] Profils : plusieurs utilisateurs Jellyfin/Plex sur le même appareil, choix au démarrage
- [ ] Paroles des musiques (Jellyfin)
- [ ] Navigation à la télécommande peaufinée sur Android TV

## 📥 v1.5 : hors ligne

- [x] Téléchargement de films, d'épisodes, de saisons entières et de livres audio pour les regarder sans connexion (Wi-Fi uniquement en option)
- [ ] Téléchargement en qualité réduite (transcodage serveur) pour gagner de la place ; sous-titres externes hors ligne
- [ ] Synchronisation différée de la progression une fois la connexion revenue
- [ ] Téléchargement automatique des nouveaux épisodes de podcasts

## 📺 v1.6 : TV et musique

- [ ] Guide TV en grille horaire, rappels de programmes
- [ ] Enregistrements via Jellyfin Live TV / DVR
- [ ] Paroles synchronisées (LRC) et égaliseur
- [ ] Playlists : création et modification depuis l'app

## 💡 Idées

- [ ] SyncPlay (regarder à plusieurs, synchronisé, via Jellyfin)
- [ ] Widgets Android (Reprendre, À suivre)
- [ ] Android Auto pour la musique et les podcasts
- [ ] Version iOS (Capacitor iOS, le code est déjà compatible)
- [ ] Traductions (anglais, espagnol)
