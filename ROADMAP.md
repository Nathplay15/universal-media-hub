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

## 📥 v1.5: offline everywhere (ready, not released yet)

- [x] Fix: Favorites / Unwatched filters no longer flash on Kavita and Audiobookshelf
- [x] Download comics, manga and EPUB books (Kavita, Komga) to read offline, with progress sent back when the server is reachable again
- [x] Download audiobooks split into several files (Audiobookshelf), played as one book with chapters
- [x] Download a whole album, playlist, season or show in one tap ("Download all")
- [x] Lower-quality downloads for Plex (and Emby), so titles Plex can only send transcoded can be downloaded too
- [x] Downloads from network shares (SMB, FTP, SFTP, WebDAV) and DLNA, resumed after an interruption
- [x] Downloads page by category (movies & shows, music, audiobooks & podcasts, comics & books), offline music grouped by album with Play all / Shuffle, Retry on failures
- [x] "No connection" banner on Home that leads to your downloads
- [x] Reorder items inside a playlist (drag the handle, or arrows with a remote) on Jellyfin, Plex and Navidrome
- [x] Lyrics in full-screen karaoke mode (the current line fills up with the song, screen kept on)
- [x] Android home screen widget "Continue": up to 3 items in progress (then Next Up), one tap opens the item
- [x] Quick updates: new versions of the interface install in seconds without reinstalling the APK (falls back to the full APK when native code changed, automatic rollback if the new interface doesn't start, Settings → About to go back)

## 🔄 Updates

- [x] In-app updates (OTA): the app checks GitHub releases once a day, downloads the new APK and opens the Android installer (Settings → About → Updates, optional beta channel)
- [x] Instant interface updates without reinstalling (web bundle hot update, from v1.5 on)

## 🧪 To check on a real phone before releasing 1.5

- Copy from network shares (SMB / FTP / SFTP) and resume after cutting the Wi-Fi
- Plex lower-quality download, Plex and Navidrome playlist reordering
- Widget on the home screen (images, tap opens the item)
- Quick update: will only be testable from 1.5 to the next version (1.4 has no quick update code)

## 💡 Ideas

- [ ] SyncPlay (watch together, synchronized, via Jellyfin): needs the Jellyfin websocket, clock sync and hooks in both players; to build and test against a real Jellyfin server
- [ ] Android Auto for music and podcasts: music plays in the web view today, Android Auto needs a native media library service that can browse sources without the app open (big native rewrite of the audio player)
- [ ] iOS version (Capacitor iOS; the code is mostly compatible, but building and signing needs a Mac and a paid Apple account, impossible from this repo's CI for free)
- [ ] Downloads: storage choice (SD card), auto-delete watched movies after N days
- [ ] Music: crossfade between tracks, gapless playback, "radio" from a track (Jellyfin instant mix)
- [ ] Sleep timer for videos, and "skip intro / credits" from Jellyfin media segments in the native player
- [ ] Home screen: per-profile row layout and a "Recently added in music" row
- [ ] Watch statistics (time watched per week, top shows), on the phone only
- [ ] Chromecast queue for music (several tracks in a row)
