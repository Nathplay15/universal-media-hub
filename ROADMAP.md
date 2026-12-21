# Roadmap

Media Hub is a **standalone mobile app**: no server to install, the app connects directly to your sources.
This roadmap lists what has shipped and what is planned next, in priority order.

## ✅ Shipped in v1.0.0

### Foundation
- [x] No middle server: everything runs in the app
- [x] Mobile design (themes, accent color, tab bar, swipeable sheets, haptics)
- [x] Moonfin-style home: hero banner with backdrop and logo, multi-source rows
- [x] My List, history, statistics, backup and restore
- [x] Automatic GitHub releases with a signed APK
- [x] Android TV support (launcher, remote control navigation)

### Sources
- [x] Jellyfin and Emby (auto transcoding, resume, Next Up, favorites, intro skipping, chapters, Quick Connect, local server discovery)
- [x] Plex (On Deck, HLS transcoding, scrobbling) and Kodi (library and remote control)
- [x] IPTV M3U and Xtream with XMLTV guide, plus free and legal channel lists (iptv-org)
- [x] Radio: 40,000+ stations (Radio Browser directory)
- [x] Navidrome/Subsonic, podcasts, Stremio addons, direct links
- [x] WebDAV, SMB, FTP, SFTP, DLNA, phone files
- [x] Audiobookshelf: audiobooks and podcasts, chapters, synced progress, sleep timer
- [x] Kavita and Komga: comic/manga reader (page by page, manga mode, webtoon scroll, zoom), synced progress
- [x] Jellyseerr / Overseerr: trending, requests for movies or seasons, request tracking, "Where to watch" with deep links into streaming apps

### Player
- [x] Advanced video player (gestures, styled subtitles, tracks, quality, PiP, sleep timer, screen lock, stats)
- [x] Reliable fallback to transcoding when a file can't play on the device
- [x] **Native ExoPlayer (Media3) player** in beta: MKV, DTS, TrueHD, AC-3 without transcoding, PGS and VobSub subtitles, HDR10 and Dolby Vision, audio passthrough, refresh-rate matching on Android TV, native fullscreen, automatic fallback for non-seekable files
- [x] Trickplay thumbnails on the seek bar (Jellyfin)
- [x] Audio player with queue, mini player, Now Playing screen, live badge for radio

### Personalization and offline
- [x] Customizable home: hide or reorder rows, banner toggle, start page, poster size
- [x] Parental controls: maximum age (FR, US, UK… ratings), hide unrated titles, PIN-locked settings
- [x] Offline downloads of movies, episodes, whole seasons and audiobooks (Wi-Fi only option)
- [x] Image loading fallback for local servers (posters fetched natively when the WebView blocks them)

## ✅ v1.0.1: languages and quick wins

- [x] **English interface**, following the phone's language, with a language switch in Settings
- [x] Spanish, Portuguese, German, Italian, Simplified and Traditional Chinese
- [x] Seerr (Jellyseerr / Overseerr): sign in with a regular user account, no API key needed
- [x] Comic reader: fallback for page formats the phone can't display (JPEG conversion on Komga, EPUB-packed manga on Kavita)
- [x] Native player: sound for E-AC-3 / AC-3 on phones (software decoding when the device can't pass it through)
- [x] **Deferred progress sync**: positions saved while offline are sent once the connection is back
- [x] **Lyrics** (Jellyfin 10.9+): lyrics tab on the Now Playing screen, line by line and tap-to-seek when synced (LRC)
- [x] **Audiobookshelf bookmarks**: add, rename, delete and jump, next to the chapters
- [x] **Automatic download of new podcast episodes** (per podcast, honors the Wi-Fi only setting)
- [x] Audiobookshelf: HLS streams loaded natively (no more endless spinner on multi-file books) and a clear error instead of an endless load

## ✅ v1.1: native player and accounts

- [x] Native ExoPlayer player on by default (falls back to the classic player if a file fails)
- [x] Downloaded videos always play with ExoPlayer (MKV, HEVC, E-AC-3 offline)
- [x] Native player: automatic Picture-in-Picture when leaving the app, PiP button, media notification and lock screen controls, optional background playback
- [x] **Profiles**: several people on one device, each with their own sources and accounts, history, My List and settings; "Who's watching?" picker at startup, optional PIN per profile
- [x] Plex sign-in by code (plex.tv/link), server found automatically

## 📚 v1.2: more sources

- [x] Kavita / Komga: EPUB ebooks (vertical reading, adjustable text size, position remembered)
- [x] **Trakt**: watched sync, watchlist (in My List), release calendar (device-code sign-in, own trakt.tv app)
- [x] "Where to watch" on every detail page without Jellyseerr (TMDB API key in Settings → Services)
- [x] Richer detail pages via TMDB: trailer, cast, recommendations outside the library
- [x] **Sonarr / Radarr**: upcoming releases calendar, add movies and shows in one tap
- [ ] YouTube (official embedded player, search, subscriptions; Google key required)
- [ ] Spotify: browse your library and start playback in the Spotify app

> Netflix, Prime Video, Disney+, Crunchyroll, Max, Paramount+: in-app playback is impossible
> (protected video, no open API). The app shows where to watch and opens their app directly.

## 📥 v1.3: offline, continued

- [x] Lower-quality downloads (Jellyfin transcoding to 1080p / 720p / 480p / 360p, Settings → Playback) to save space
- [x] Subtitles kept offline (text subtitles saved with the download, image subtitles of original files still selectable)
- [x] Smart downloads: keep the next 2 to 10 unwatched episodes of a show downloaded, watched ones deleted automatically

## 📺 v1.4: TV and music

- [x] Grid TV guide (IPTV and Jellyfin), program reminders (notification 5 min before)
- [x] Recordings via Jellyfin Live TV / DVR: record a program or a whole series, scheduled and recorded lists
- [x] Podcasts page: top charts by category, search, paste an RSS link, manage subscriptions (Explore → Podcasts)
- [x] Actor and director pages: photo, biography, their movies and shows in your libraries, TMDB filmography
- [x] Seerr everywhere: requestable rows on Home, "To request" results in the global search
- [x] Lyrics for Navidrome/Subsonic (OpenSubsonic synced lyrics) and Plex
- [x] Playlists (Jellyfin, Plex, Navidrome): add from any menu, create, remove items, delete
- [x] Android TV remote: focus stays aligned in rows, lands on the Play button or first poster, comes back where you left it after Back, hold OK for the actions menu
- [x] 10-band music equalizer with presets and preamp (player → sliders icon, or Settings → Playback)

## 📥 v1.5: offline everywhere (planned)

- [x] Fix: Favorites / Unwatched filters no longer flash on Kavita and Audiobookshelf (already on main)
- [ ] Download comics, manga and EPUB books (Kavita, Komga) to read offline, with progress synced when back online
- [ ] Download audiobooks split into several files (Audiobookshelf), with chapters and bookmarks offline
- [ ] Download a whole album, playlist or show in one tap (today: tracks one by one, seasons)
- [ ] Lower-quality downloads for Plex and Emby, and titles that Plex can only send transcoded
- [ ] Downloads from network shares (SMB, FTP, SFTP) and DLNA
- [ ] Offline music: downloaded tracks and playlists in a dedicated "On this phone" section
- [ ] Reorder items inside a playlist (drag and drop)

## 🔄 Updates

- [x] In-app updates (OTA): the app checks GitHub releases once a day, downloads the new APK and opens the Android installer (Settings → About → Updates, optional beta channel)
- [ ] Instant interface updates without reinstalling (web bundle hot update)

## 💡 Ideas

- [ ] SyncPlay (watch together, synchronized, via Jellyfin)
- [ ] Android widgets (Continue Watching, Next Up)
- [ ] Lyrics in fullscreen karaoke mode
- [ ] Android Auto for music and podcasts
- [ ] iOS version (Capacitor iOS; the code is already compatible)
