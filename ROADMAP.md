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

## 📥 v1.5: offline everywhere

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

## 🧪 To check on a real phone

- 1.5: copy from network shares (SMB / FTP / SFTP) and resume after cutting the Wi-Fi; Plex lower-quality download; Plex and Navidrome playlist reordering; home screen widget
- 1.6: downloads to an SD card; Chromecast music queue; crossfade with the screen off; 1.6 comes as a full APK (it adds native code), quick updates start with the version after
- 1.7: launcher shortcuts; wallpaper color on Android 12+; "Still watching?" after chained episodes; CSV export saved to Downloads; 1.7 is a full APK again (native code changed)

## 🎧 v1.6: music, stats and storage

- [x] Crossfade between tracks (2 to 12 s, Settings → Playback) and the next track prepared 30 s in advance for faster transitions
- [x] "Start a radio" from a track, an album or an artist (Jellyfin instant mix, Navidrome similar songs)
- [x] Send the whole music queue to a Chromecast (title, artist, cover; the TV plays the tracks one after another)
- [x] Downloads to the SD card (Settings → Playback → Download location, shown when a card is inserted)
- [x] Downloaded movies and episodes deleted automatically 1 to 30 days after being watched
- [x] Stats: time spent per day (7 days, 30 days, 12 weeks) by video / music / audiobooks, comparison with the previous period, most watched shows and most played artists
- [x] "Recently played" row on Home (albums you listened to)
- Already there before 1.6: per-profile Home layout (each profile has its own settings), video sleep timer, Jellyfin intro / recap / credits skipping

## ✨ v1.7: discovery and Android

- [x] "Still watching?" after 2, 3 or 5 episodes in a row without touching the screen (Settings → Playback, can be turned off)
- [x] Music sleep timer fades the volume out over the last 15 seconds
- [x] Lyrics from LRCLIB when the server has none (synced when available, only artist and title are sent, can be turned off)
- [x] "Surprise me" in every library: a random pick that respects the current filter and genre
- [x] Upcoming episodes of your Jellyfin / Emby shows in the calendar (with Sonarr / Radarr), tap to open
- [x] Launcher shortcuts (long press the icon): Continue, Search, Downloads, Live TV
- [x] Material You: accent color taken from the wallpaper (Android 12+, Settings → Appearance)
- [x] Stats export to CSV and a yearly "My recap" (hours, active days, favorite show, artist, genre, day of the week, biggest day)
- [x] New app icon: stacked media cards in the app's violet / pink (adaptive, themed icon on Android 13+, dark splash screen, Android TV banner)
- [x] Android Back button closes the open sheet or the full-screen player before leaving the page
- [x] Interface polish: library grids keep equal columns, posters already in cache always show, ratings stay visible on cards, shows display their number of seasons, page titles no longer appear twice, readable light theme on banners and logos, API key login tucked away for Jellyfin / Emby

## 🍿 v1.8: discovery, family and backups

- [x] Trailer button on movie pages from the server's own trailer links (Jellyfin / Emby), TMDB as a fallback
- [x] Double tap left / right in the video player with a configurable skip (5, 10, 15 or 30 s)
- [x] Share a movie or show: public TMDB / IMDb link, QR code to scan, Android share sheet (never your server's address)
- [x] "Because you watched…" row on Home, from your last movies and shows and the server's similar titles
- [x] Sagas: collections (Jellyfin box sets) in release order with "3 of 8 watched", a progress bar and "Continue the saga"
- [x] Global search: filter by source as well as by type
- [x] "Your mixes" on Home: most played, recently played and forgotten favorites (stored on the phone, play or shuffle)
- [x] Kids profile: big posters, only the libraries a parent allows, age limit, no settings, a "Profiles" tab to switch back (the parent profile is protected by a PIN)
- [x] Encrypted backups (password, AES-GCM): to a file, or to a WebDAV / Nextcloud folder, by hand or automatically once a week; restore from either
- [x] Android Back button (phone, Fire TV and Android TV remotes) goes back in the app instead of closing it; from a page with no history it returns to Home, from Home the app goes to the background
- [x] Remote control in the video player: OK shows the controls, arrows move between the buttons and the seek bar, left / right seek while the controls are hidden; play / pause / rewind / fast-forward media keys
- [x] Remote control everywhere: drop-down lists no longer change value with the arrows, small buttons under wide fields (color swatches, lists) are reachable, holding OK on a track opens its actions, calendar entries and "Restore a backup" can be focused
- [x] Easier source setup: Jellyfin / Emby servers found on the Wi-Fi shown first (one tap), the 4 most used servers at the top, an IP address alone is enough (http:// and the usual port are added), Enter jumps to the next field and connects from the last one
- Kids profile limits: search still shows titles from every library (the age limit still applies); per-library filtering of search results is still to do

## 🌙 v1.9: TV setup, sound, family

Fixes
- [x] Chromecast no longer closes the app: the Cast framework is now always called on Android's main thread, errors are caught
- [x] Chromecast device picker inside the app (no need to go through Android's Cast menu first), the video or music starts once connected
- [x] Android player (ExoPlayer): seeking and resuming always went back to the start (position read as 0 on the native side), the seek bar also clamped to 0 while the duration was still unknown
- [x] "Skip intro" works again (same cause) and the remote's OK button triggers it directly when it shows
- [x] Remote: the full-screen music / radio player, karaoke, reader and profile picker keep the focus (it used to go to the page hidden behind), Back closes karaoke
- [x] TV boxes (Fire TV, Android TV): lighter mode without background blur and with instant scrolling, faster arrow navigation
- [x] Radios: if a stream does not start, the other addresses are tried in turn (original address, http/https, content of .pls/.m3u playlists)
- [x] Downloads: removing a download now also cancels it in Android's download manager

New
- [x] Radios played through ExoPlayer on Android (accepts old SHOUTcast / ICY servers the WebView refuses), with fallback addresses and the sleep timer
- [x] Set up a source on the TV from the phone: the TV shows a QR code, the phone opens a form served by the TV on the Wi-Fi (random key in the address, nothing leaves the local network)
- [x] Plex (GDM) and Kodi (Zeroconf) servers detected on the Wi-Fi, like Jellyfin / Emby
- [x] Subtitles from OpenSubtitles.com when the server has none (needs the user's own free API key, account optional)
- [x] Movie sound: night mode (compressor + limiter) and clearer voices (voice EQ), Android player only
- [x] New mixes: added this month, never played, by decade, by favorite genre
- [x] "Now playing" home screen widget with play / pause / previous / next
- [x] Notifications when a new episode of a show you watch lands on your servers
- [x] Kids profile: daily watch time limit and bedtime, a parent's code grants 30 more minutes

Limits
- New episodes are only checked while the app is running (at launch, when it comes back, every 30 min, at most every 3 h); no background job yet
- Only playback time counts toward the kids' limit, not browsing
- [ ] To check on real devices: Chromecast, ExoPlayer radios, TV setup by QR, Plex / Kodi discovery, night mode, the "Now playing" widget, notifications

## 🔜 Next version

- [x] Player: automatic resume after a network hiccup or a slow transcode (ExoPlayer and web player), error messages in plain language instead of raw English codes
- [ ] Red English message when the intro is not skipped (video keeps playing): waiting for a screenshot to find where it comes from

## 💡 Ideas

**Watching**
- Player choice: everything on ExoPlayer on Android and Fire TV (videos, live TV, music, podcasts, audiobooks, radios); the web player only stays for the browser version and as a silent emergency fallback
- [ ] Live TV and IPTV streams (HLS, MPEG-TS) on ExoPlayer instead of hls.js / mpegts.js in the WebView
- [ ] Music, podcasts and audiobooks on ExoPlayer (needed for Android Auto, true gapless playback, crossfade and reliable play with the screen off)
- [ ] Trailers and local phone files on ExoPlayer
- [ ] Settings: replace the "ExoPlayer native player" switch with a "Video player" choice: Media Hub (recommended) or an external app; the fallback to the web player becomes automatic and invisible
- [ ] External player (VLC, MX Player, Just Player, Kodi…): open the video with the start position, title and subtitles, read back the stop position from VLC and MX Player to keep "Continue watching" and watched status in sync; Media Hub features (skip intro, next episode, night mode, kids limits) do not apply there, and it stays unavailable in kids profiles
- [ ] SyncPlay (watch together, synchronized, via Jellyfin): needs the Jellyfin websocket, clock sync and hooks in both players; to build and test against a real Jellyfin server
- [ ] Per-show choice to always skip intros and credits automatically
- [ ] Remember audio and subtitle language per show (not only globally)
- [ ] Dual subtitles (two languages at once), handy to learn a language
- [ ] Chapters thumbnails on the seek bar for Plex (Jellyfin already has trickplay)
- [ ] Autoplay muted trailer preview in the Home hero
- [ ] Brightness and volume gestures memorized per app session
- [ ] Live TV recordings: schedule a recording from the guide (Jellyfin DVR)
- [ ] Audio delay setting to fix lip sync on some TVs and Bluetooth headphones
- [ ] Save a moment of a video (bookmark) and share it with its timestamp
- [ ] "Previously on…": short recap of the last episode watched before starting the next one (from the server or TMDB)
- [ ] Prefer the audio description track automatically when one exists (accessibility setting)

**TV and remote**
- [ ] The phone as a remote for the app on the TV (D-pad, keyboard, play / pause over the Wi-Fi)
- [ ] Send a video from the phone to the app on the Fire TV without Chromecast
- [ ] Screensaver on TV with posters and backdrops from your libraries
- [ ] Voice search with the remote's microphone (Android speech recognition)
- [ ] "Continue watching" row on the Android TV / Google TV home screen (Watch Next channel)
- [ ] Number keys on the remote jump to 10 %, 20 %… of the video
- [ ] Ambient mode on TV when idle: clock, weather and posters
- [ ] Wake-on-LAN: wake the NAS / server before playing when it is asleep

**Home and discovery**
- [ ] "Because you watched…" from TMDB recommendations when the server has no similar titles (Kodi, files)
- [ ] Sagas for Plex collections and Kodi movie sets, plus TMDB collections for missing parts ("2 movies of this saga are not on your server"), with a link to request them in Jellyseerr
- [ ] "Tonight" row on Home with what is on live TV now and next
- [ ] Sync My List with the Plex watchlist
- [ ] Custom Home rows from saved filters (e.g. "80s comedies not watched")
- [ ] IMDb and Rotten Tomatoes ratings on movie pages (OMDb, with the user's own free key)
- [ ] Actor pages with their filmography, marking what is on your servers
- [ ] "I have 90 minutes": suggestions filtered by runtime and mood
- [ ] Export upcoming episodes to the Android calendar

**Music, podcasts and books**
- [ ] Translated lyrics in karaoke mode
- [ ] True gapless playback for live albums (two audio players overlapping)
- [ ] Android Auto for music and podcasts: needs a native media library service that can browse sources without the app open (big native rewrite of the audio player)
- [ ] Podcasts: download new episodes automatically on Wi-Fi
- [ ] Audiobooks: bookmarks with a note, sleep timer "at the end of the chapter"
- [ ] Last.fm / ListenBrainz scrobbling
- [ ] Volume normalization (ReplayGain) so all tracks play at the same loudness
- [ ] Resume music automatically when Bluetooth headphones or the car connect
- [ ] Equalizer preset remembered per Bluetooth device

**Offline**
- [ ] Watched status and progress made offline sent back to the server when it is reachable again (all sources, not only Jellyfin)
- [ ] Travel mode: lower quality on mobile data, data used shown per month

**Phone and Android**
- [ ] More widgets: "Next up" grid, "Upcoming episodes"
- [ ] Background jobs with Android WorkManager: new episode checks and weekly backups even when the app is closed
- [ ] Tablet and foldable layout (two panes: list + details)
- [ ] Quiet hours for notifications
- [ ] Unlock a profile with the fingerprint instead of the code
- [ ] "Open with Media Hub" from the Android share sheet for video and audio links
- [ ] Home address and away address per server: the app picks the local one at home (faster) and the public one outside

**Family, privacy and data**
- [ ] Weekly summary of the kids' screen time for the parent
- [ ] Sync profiles and settings between the phone and the TV (through the encrypted backup)
- [ ] Trakt: two-way sync of watched history and ratings, not only scrobbling
- [ ] Photos as profile avatars
- [ ] Kids can ask for a movie (Jellyseerr request) that a parent approves
- [ ] Import watch history from Trakt or a Plex server into a new source

**Server tools**
- [ ] Jellyfin admin shortcuts: scan a library, see who is watching, stop a stream

**Accessibility**
- [ ] Larger text and high-contrast option, screen reader labels checked on every screen

**Platforms**
- Not planned: iOS (no Apple developer account)
- [ ] Wear OS remote (play / pause / next from the watch)
