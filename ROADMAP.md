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
- [x] YouTube (official embedded player, search, followed channels; Google key only needed to search), done in 2.1
- [x] Spotify: browse your library and start playback in the Spotify app (own free Client ID), done in 2.1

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
- [x] Kids profile: search only shows titles from the allowed libraries (done in 2.2)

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
- New episodes are only checked while the app is running (at launch, when it comes back, every 30 min, at most every 3 h); no background job yet (added in 2.1)
- Only playback time counts toward the kids' limit, not browsing
- [ ] To check on real devices: Chromecast, ExoPlayer radios, TV setup by QR, Plex / Kodi discovery, night mode, the "Now playing" widget, notifications

## 🚀 v2.0: everything on the roadmap

**Player**
- [x] Settings: one "Video player" choice, Media Hub (ExoPlayer, recommended) or an external app (VLC, MX Player, Just Player, Kodi…) with the stop position read back; the web player is only a silent fallback
- [x] Live TV and IPTV, trailers and phone files on ExoPlayer (phone files picked with the Android picker and kept)
- [x] Per-show settings: skip intros and credits automatically, audio and subtitle language remembered per show
- [x] Dual subtitles (a second language at the top of the picture)
- [x] Moments: save a moment of a video, find it on the title page and share it with its timestamp
- [x] Audio delay to fix lip sync (Bluetooth headphones, soundbars)
- [x] "Previously on…": recap of the last episode before the next one after a few days away
- [x] Audio description track chosen automatically (accessibility setting)
- [x] Number keys on the remote jump to 10 %, 20 %…
- [x] Chapter thumbnails on the seek bar for Plex
- [x] Brightness kept for the session
- [x] Live TV recordings from the guide (Jellyfin DVR)
- [x] On TV, the "Up next" card takes the focus: OK plays the next episode right away

**TV and remote**
- [x] The phone as a remote for the app on the TV (D-pad, OK, back, ±10 s, play / pause, typing), over the Wi-Fi with a QR code
- [x] "Play on TV" / "Continue on TV": send a movie or episode from the phone to the app on the Fire TV or Android TV without Chromecast
- [x] Screensaver with posters, backdrops and the time
- [x] Voice search with the remote's microphone
- [x] "Continue watching" on the Android TV / Google TV home screen (Watch Next)
- [x] Wake-on-LAN: the app wakes the NAS before connecting

**Home and discovery**
- [x] "How much time do you have?": unwatched movies and episodes that fit in 30 min to 3 h
- [x] "Tonight on TV": what is on the live channels now
- [x] Custom Home rows: pin a filtered library ("Movies · unwatched, top rated") to Home
- [x] IMDb, Rotten Tomatoes and Metacritic ratings (OMDb, with your own free key)
- [x] Sagas: movies of the TMDB collection missing from your server, with a link to request them in Jellyseerr
- [x] "Because you watched…" falls back to TMDB recommendations found on your sources (Kodi, files)
- [x] Export upcoming episodes to the phone's calendar (.ics)

**Music, podcasts and books**
- [x] Last.fm and ListenBrainz scrobbling
- [x] Volume normalization (Jellyfin normalization gain)
- [x] Music resumes when Bluetooth headphones or the car reconnect (if paused less than an hour ago)
- [x] Equalizer remembered per headphones / speaker
- [x] Bookmarks with a name for audiobooks and podcasts from every source (kept on the phone when the server has none), sleep timer at the end of the chapter
- [x] Automatic podcast downloads always wait for Wi-Fi

**Offline and Android**
- [x] "Watched / unwatched" made offline is sent back when the server is reachable again; Kodi now gets resume points too
- [x] Travel mode: lower quality on mobile data, estimated data used per month
- [x] Home address and away address per server, picked automatically
- [x] Quiet hours for notifications
- [x] Unlock a profile with the fingerprint (optional, per profile)
- [x] "Open with Media Hub" for video and audio links shared from other apps
- [x] "Upcoming episodes" widget

**Family, server and accessibility**
- [x] Weekly screen time of each kids profile for the parent
- [x] Kids can ask a parent for a movie from their search; the parent finds the request in Settings → Profiles and requests it in Jellyseerr
- [x] Photos as profile avatars
- [x] Jellyfin admin: who is watching what, stop a stream, scan the libraries
- [x] Larger text and high-contrast option

Limits
- Music, podcasts and audiobooks still use the in-app audio engine (moved to ExoPlayer in 2.1)
- "Stop" in the admin page only works for clients that accept remote control (most Jellyfin apps)
- Data used in travel mode is an estimate from the bitrate, not a measure
- [ ] To check on real devices: remote over Wi-Fi, Play on TV, Watch Next, Wake-on-LAN, fingerprint, headphone reconnection, "Open with", widgets

## 🎶 v2.1: the rest of the roadmap

**Music and car**
- [x] Music, podcasts and audiobooks on ExoPlayer: gapless playback, next tracks prepared ahead so playback goes on with the screen off, native equalizer and crossfade; falls back to the in-app engine if a file fails
- [x] Android Auto: playlists, recent albums, recently played, podcasts, radios and downloads, voice search, without opening the app (Settings → Playback)
- [x] Translated lyrics, line by line under the original

**Watching**
- [x] Watch together (Jellyfin SyncPlay): create or join a group, same play / pause / seek and next episode for everyone, also with the other Jellyfin apps
- [x] Muted trailer in the Home banner (server trailers, Wi-Fi only, can be turned off)
- [x] Weather on the TV screensaver
- [x] YouTube and Spotify pages (see v1.2)

**Phone, tablet and TV**
- [x] Two panes on tablets and foldables: the list stays on the left, details open on the right
- [x] New episode checks and weekly backups with the app closed (WorkManager)
- [x] Same profiles, servers, settings and history on the phone and the TV, over the Wi-Fi, encrypted, confirmed with a code

**History and lists**
- [x] Trakt in both directions: watched, unwatched and ratings
- [x] Copy watched history from one server to another, or from / to Trakt
- [x] "My rating" on movies, shows and episodes
- [x] My List in sync with the Plex watchlist

Fixes
- [x] Jellyfin 12: music, downloads and transcoded videos were refused (the server no longer accepts the old form of the key)

Limits
- Android Auto hides apps that don't come from the Play Store until "Unknown sources" is turned on in Android Auto's developer settings
- The car library is refreshed by the app about twice a day; audiobooks split into several files are not in it
- Spotify plays in the Spotify app only (their rule); a Premium account is needed to create the Client ID
- [ ] To check on real devices: Android Auto, music with the screen off for a long time, gapless and equalizer by ear, notifications with the app closed, SyncPlay on the Android player, Trakt and Plex watchlist with real accounts, YouTube and Spotify sign-in

## 📺 v2.2: casting

- [x] Cast movies, live TV and comics (not only podcasts) to Chromecast, DLNA TVs and FCast, from one picker, with a remote control bar; Kodi and the TV app are in the same list
- [x] The phone relays what the TV cannot open by itself: IPTV channels, phone files, servers behind a VPN or with a private certificate
- [x] Live TV: sound no longer lost after a network cut, audio tracks of a channel can be chosen, the playlist's User-Agent and Referer are sent
- [x] Volume gesture sets the device's volume (a video could stay muted by an old gesture)
- [x] Lighter video player on tablets: no blur over the picture, nothing redrawn while the controls are hidden, buffer sized for the device's memory
- [x] Transparency effects off on modest devices (Settings → Appearance)
- [x] System errors in English ("timeout"…) shown in the app's language, and clearly tied to the subtitles when only they fail
- [x] Crash on Android 12 and older when browsing DLNA or WebDAV shares
- Not possible: AirPlay (encrypted pairing reserved to Apple devices); Miracast is opened through Android's own screen mirroring settings
- [ ] To check on real devices: Chromecast with a movie and a channel, DLNA on several TV brands, FCast

## 💡 v2.2: everything planned after casting

**Casting and TV**
- [x] Play on several TVs or speakers at the same time
- [x] Move playback from one device to another (TV to phone and back) at the same position
- [x] "Remote" tile in Android's quick settings
- [x] Guest mode: a guest scans a QR code and sends a title to the TV, without access to the settings
- [x] Home Assistant: run a scene when a movie starts, pauses or stops

**Live TV**
- [x] Pause and rewind live channels
- [x] Catch-up TV when the IPTV subscription offers it
- [x] Multiview: 2 or 4 channels on screen
- [x] Channel check: find and hide the channels that no longer work
- [x] Versions of the same channel grouped (SD, HD, 4K), automatic switch when one fails
- [x] Previous channel in one key, channel numbers on the remote
- [x] Favorite teams: a reminder before the match, with the channel

**Player**
- [x] Picture of the current frame, short clip to share
- [x] Subtitles translated when your language is missing
- [x] Subtitles resynchronized by tapping when someone speaks
- [x] Zoom that removes black bars
- [x] A-B loop
- [x] Custom gestures
- [x] Skip the ads of TV recordings (when the server found them)

**Movies and shows**
- [x] Duplicates grouped: one card per title, with a choice of version
- [x] "What do we watch?" for two, by swiping posters
- [x] Personal notes and a viewing diary
- [x] Content warnings (Does the Dog Die)
- [x] Recap of the previous seasons before a new one
- [x] Anime: AniList / MyAnimeList sync, filler episodes marked
- [x] Search in plain words ("action movie under 2 h from the 90s")
- [x] Weekly digest of what's new
- [x] Links map: actor → movies → director
- [x] Challenges: finish a saga, 10 movies from one country

**Music, books, comics and photos**
- [x] Books read aloud with the phone's voice
- [x] Comics: double page on tablets, white borders cropped
- [x] Dictionary and highlights in books
- [x] Offline playlists kept up to date
- [x] Alarm clock with a radio or a playlist
- [x] Songs heard on the radio saved to a list
- [x] Family photos (Immich, Nextcloud), also on the screensaver

**Comfort, servers and family**
- [x] First-start assistant
- [x] What's new after each update
- [x] Search in the settings
- [x] Diagnostics page with a report to share
- [x] Themes to share, colors taken from the poster
- [x] Alert when a server is down or its disk is almost full
- [x] Fix a Jellyfin title from the app (poster, title, identification)
- [x] Biggest titles never watched, to free space
- [x] Kids profile: titles picked one by one
- [x] Extra screen time granted remotely by the parent

**Platforms**
- Not planned: iOS (no Apple developer account)
- Wear OS: the watch already shows play / pause / next for music through Android's media controls; a dedicated watch app is not planned

**To check on real devices (2.2)**
- [ ] Alarm clock, reading aloud, "Remote" tile, Immich, Nextcloud photos, Home Assistant, several devices at once

## 📖 v2.3: reader, recording and home channels

**Player and live TV**
- [x] Record an IPTV channel on the device, now or scheduled from the guide, without a server
- [x] Cinema mode: trailers from your library before the movie
- [x] Connection test per server, with the quality to pick
- [x] Search in the dialogue: type a line, jump to it
- [x] "Who's that?": the cast while paused, with their other titles in your libraries
- [x] Private listening: picture on the TV, sound on the phone

**Music and podcasts**
- [x] Podcasts: silences shortened
- [x] Import playlists from a file, matched with your servers
- [x] Ambient sounds to fall asleep, with the sleep timer
- [x] Music quiz with your own tracks

**Books and comics**
- [x] OPDS catalogs (Calibre-Web and others)
- [x] Comic and manga reader rebuilt: reading direction kept per series and taken from Kavita / Komga, manga EPUBs recognized, pinch zoom, page grid, next volume ready, fit, colors, brightness, volume keys
- [x] PDF, CBZ and EPUB files from the phone
- [x] Comics panel by panel

**Servers and accounts**
- [x] Lidarr and Readarr
- [x] Simkl, and Letterboxd history import
- [x] Automatic sync between devices through Nextcloud / WebDAV

**Family**
- [x] Home TV channels made of your own shows and movies
- [x] Bedtime story: one episode or audiobook, then everything fades out

**Fixed**
- [x] IPTV channels playing without sound (seen on Canal J)
- [x] WebDAV / Nextcloud folders listed on Android

**To check and to continue**
- [ ] To check on real devices: Canal J's sound, recording with the screen off and scheduled, private listening on Chromecast and DLNA, shortened silences, looping sounds, PDF files, volume keys in the reader, OPDS, WebDAV folders and sync, Simkl, Lidarr and Readarr with real accounts
- [x] Record the channels that send picture and sound separately, or in fragmented MP4 (refused with a message for now)
- [x] CBR and CB7 comics from the phone

## 📺 v2.4: TV, games and music everywhere

**TV**
- [x] Focus ring clean and fully visible on every button, card and row
- [x] Home with many sources: easy moves between rows and between sources
- [x] Left menu reachable from anywhere in one or two presses
- [x] Screen by screen review with the remote

**Video and live TV**
- [x] Skip intro without server markers: the opening theme recognized from one episode to the next
- [x] Picture settings (brightness, contrast, colors), kept per show
- [x] Subtitles created by listening, on the device, when none exist
- [x] Record a whole show: each new episode of the guide records by itself
- [x] Skip the ads of the device's recordings
- [x] Record the channels that send picture and sound separately, or in fragmented MP4

**Manga and books**
- [x] Translate the bubbles of a manga page
- [x] AniList / MyAnimeList progress for manga
- [x] Read and listen together: the EPUB follows the audiobook
- [x] CBR and CB7 comics from the phone

**Music, comfort and games**
- [x] The same music on several phones at once
- [x] Send a download to another phone over the Wi-Fi
- [x] Faster start, above all on Fire TV and tablets
- [x] Retro games from RomM, with a gamepad

**Fixed**
- [x] Posters slow to appear: they are now kept on the device (shown at once when the app opens again, and without a network), whole rows load ahead, and Jellyfin cards show the poster's color while waiting
- [x] First setup on a TV: the remote moved on the home screen hidden behind the guide (seen on a new Fire TV Stick)

**To check and to continue**
- [ ] To check on real devices: setup and Back button on a Fire TV, posters kept on the device, picture settings, subtitles by listening, opening themes, ads in recordings, separate picture and sound, manga bubbles, music on several devices, sending over the Wi-Fi, games (gamepad, sound, big discs, saves with a real RomM), equalizer and car after the faster start
- [x] New episodes of a recorded show found while the app is closed too (done in 2.5.1)
- Known limits: PSP and DOS games (they need features Android's web view does not give), bubbles without Google Play services (Fire TV), sending comics saved page by page or subtitles over the Wi-Fi, sharing a live radio, very old RAR files (1.5 / 2)

## 🔧 v2.4.1: offline and sound
- [x] Downloaded titles open without a network after the app was closed ("Item not found" before): the title, its season, its show and the next downloaded episode
- Tried and not enough: giving the volume to the device once the sound flows, at the start only

## 🔧 v2.4.2: sound on Xiaomi
- [x] Sound too low at the start and after each jump (Xiaomi Pad 7 Pro): 5.1 / 7.1 turned into stereo by the app on phones and tablets, and the volume given again after each jump on Xiaomi
- [x] To confirm on the Xiaomi Pad 7 Pro (could not be reproduced here)
- Known limit: no spatial sound from the system in videos on phones and tablets, the app sends stereo

## 🛡️ v2.5: safer, clearer, easier with the remote
- [x] Safety review: codes hashed and limited to 5 tries, kids profile and downloads, books cleaned (allow list), signed quick updates, SFTP server identity, no credentials to another host in the cast relay, backups without accounts
- [x] Crash screen for each page, damaged data put aside entry by entry
- [x] Settings split (music, downloads, notifications), contrast, touch areas, movie page and player buttons
- [x] Every screen checked with the arrows only: settings, codes, comics reader, error messages
- [ ] To check on real devices: remote on a Fire TV (settings, codes, comics), SFTP after a server reinstall, quick update after 2.5.0 (first signed one)
- [x] The built-in player no longer sends its credentials after a redirect to another host (done in 2.5.1)
- [x] Retro games isolated in their own frame (done in 2.5.1)
- Known: the only npm advisory left is in the test tool, not in the app

## 🔒 v2.5.1: credentials and games locked in
- [x] Credentials never leave their server, after a redirect or from a playlist that points elsewhere: video, music, multiview, alarm, images, server requests, WebDAV, DLNA, downloads, background checks
- [x] Retro games run in a sealed frame: no access to the app, its accounts, its storage or the network. Saves from 2.5.0 are taken over, and kept on the device every 30 seconds
- [x] Shows to record: the TV guide is read again with the app closed (at most every 8 hours) and the next episodes are planned
- [ ] To check on real devices: a game with a gamepad on a Fire TV, a show recorded with the app closed, old home servers with the new network code of the player, and everything still open in 2.5
- Known limit: a download that Android itself resumes much later follows redirects on its own; the address is checked when the download starts

## 🧭 v2.6: everything works together

**First**
- [x] "Test my device": one page that tries video, sound, recording, notifications and each server, with a clear result to share
- [x] Switch between servers: when one stops during a movie, the same title goes on from another one, at the same position
- [x] Smart downloads (already there since 2.0, button "Offline" on a show): now offered after the first episode downloaded by hand
- [x] Select several titles: mark as watched, download, add to a list or remove in one go
- [x] Live TV reconnects by itself, then tries another version of the channel, without an error screen
- [x] No spoilers: pictures and summaries of unwatched episodes hidden

**Movies and shows**
- [x] Shared wish list between profiles, with a vote for tonight's movie
- [x] "Where was I?": a recap without spoilers, up to the exact point where you stopped

**Live TV**
- [x] Recordings by keyword (a team, an actor) on every channel
- [x] "Tonight" guide: movies with their rating, and those already on your servers

**Retro games**
- [x] Games from the phone, without a RomM server
- [x] Several saves per game with a picture, rewind a few seconds, cheat codes
- [x] Two to four players, with phones as gamepads (web page, nothing to install)

**Music and books**
- [x] Playlists for a moment or an activity (morning, sport, evening)
- [x] Reading goal, with the time left in the chapter
- [x] Export highlighted passages

**Comfort**
- [x] Home that follows the time of day (podcasts in the morning, shows in the evening)
- [x] Remote: buttons to program (a long press opens a channel)
- [ ] To check on real devices: switching servers during a movie, live TV after a network cut, phones as gamepads, retro games from the phone on a Fire TV, remote buttons (each remote sends different keys), "Test my device"
- Known limit: recordings by keyword are planned when the app opens (7 days ahead), not while it is closed
- Known limit: brand buttons of a remote (Netflix, Alexa, Home) never reach the app

## 🧩 v2.7: simpler, and more to discover

**Simpler**
- [x] Simple mode: one switch that only keeps the essentials (watch, listen, search)
- [x] Discover the app: a page with the features that fit your sources, each with a button to try it
- [x] Voice commands: "play Arte", "forward 5 minutes", "subtitles in English"

**Movies and shows**
- [x] Scenes to skip: mark a passage, it is skipped the next times (every profile, or kids only)
- [x] Marathon: a saga and a start time, the app plans the breaks and the end
- [x] Random episode of a show
- [x] Learn a language: tap a word of the subtitle to translate it, then review it with cards

**Music and podcasts**
- [x] Music of the phone: everything already on the device, by album and artist
- [x] Party queue: guests scan a code, add songs and vote for the next one
- [x] Podcasts as text: written on the device, search a word and jump to it

**Retro games**
- RetroAchievements trophies: studied, not done. The emulator contains the code, but it would need the account password and network access inside the isolated page that runs the games, and RetroAchievements has to accept the app first
- [x] Box art found automatically for the games of the phone

**Server and comfort**
- [x] Server downloads: follow qBittorrent and SABnzbd, pause and resume
- [x] Ongoing download or recording always visible at the top of the screen (Android 16)
- [x] Recap of the month, as a picture to share
- Known limit: voice commands need the speech recognition of Android (missing on some boxes and on Fire TV)
- Known limit: the party queue only offers single songs, and stops when the app is closed
- Known limit: podcasts are written on the device with a small voice model, names are often misspelled
- Known limit: box art needs file names close to the real title; arcade games have none
- Known limit: the ongoing notification follows downloads from web servers, not those from network folders (SMB, FTP…)
- To check on real devices: spoken commands, music of the phone (permission, covers), writing podcasts, party queue on a real Wi-Fi, box art, qBittorrent and SABnzbd with a password, ongoing notification on Android 16
