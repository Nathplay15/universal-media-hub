<div align="center">

# Media Hub

**All your media, one app.**

An Android app that brings together Jellyfin, Plex, Emby, Kodi, live TV, your NAS, music, podcasts,
audiobooks and comics behind one interface and one player. No middle server, no account, no ads.

[**Download the APK**](https://github.com/nathplay15/universal-media-hub/releases/latest) · [Roadmap](ROADMAP.md)

</div>

---

## What it does

### Supported sources

| Source | What works |
| --- | --- |
| **Jellyfin / Emby** | Libraries, direct play or automatic transcoding, synced resume, Next Up, synced favorites and watched state, intro skipping (server markers), chapters, trickplay thumbnails on the seek bar, song lyrics (synced when available), editable playlists, audio and subtitle tracks, quality selection, live TV with guide and recordings |
| **Plex** | Sign in with a code (plex.tv/link), server found automatically, libraries, On Deck, HLS transcoding, synced resume and scrobbling, subtitles, lyrics, editable playlists |
| **Kodi** | Movie and TV library, playback on the phone, **full remote control** (D-pad, volume, tracks), send a video to the TV |
| **Live TV / IPTV** | M3U/M3U8 playlists and Xtream Codes accounts, pause and rewind, catch-up when the subscription offers it, 2 to 4 channels at once, SD / HD / 4K versions grouped, channel check, match reminders for your teams, recording on the device now or from the guide (Android app), XMLTV guide (`.gz` too), channel zapping, `.ts` streams via mpegts.js; free and legal channel lists (iptv-org) in one tap |
| **Radio** | 40,000+ stations worldwide (Radio Browser directory), no account: stations from your country and the most popular ones |
| **Navidrome / Subsonic** | Artists, albums, tracks, audio player with a queue, synced lyrics, editable playlists |
| **Audiobookshelf** | Audiobooks and podcasts: progress synced across devices, chapters, bookmarks, speed, sleep timer (including "end of chapter"), automatic download of new podcast episodes |
| **Kavita / Komga** | Comics, manga and BD: page-by-page reader (manga right-to-left mode) or continuous scroll (webtoon), panel by panel, zoom, synced progress, next volume |
| **OPDS catalogs** | Calibre-Web, COPS and other book libraries: EPUB, CBZ and PDF opened in the app's reader |
| **Books on the phone** | EPUB, CBZ, CBR, CB7 and PDF files (PDF in the Android app) |
| **RomM** | Retro games played in the app with a gamepad or by touch (NES to PlayStation and N64, arcade…), saves kept on the server. The program of each console (EmulatorJS, 4 to 33 MB) is downloaded the first time; no PSP or DOS |
| **Podcasts** | RSS feeds, one-tap search and subscribe (iTunes directory), per-episode resume |
| **Stremio addons** | Addon catalogs and HTTP streams |
| **Direct links** | Any video, HLS or audio URL |
| **WebDAV / Nextcloud** | Folder browsing, subtitles next to the videos, photos (thumbnails with Nextcloud) |
| **Immich** | Family photos and videos: timeline, albums, memories, slideshow, TV screensaver (API key with read permissions) |
| **SMB, FTP, SFTP** | Windows shares, NAS, Freebox, seedboxes (Android app) |
| **UPnP / DLNA** | Servers found automatically on the network (Android app) |
| **Phone files** | Videos and music stored on the device |
| **Seerr (Jellyseerr / Overseerr)** | Each user signs in with their own account (Jellyfin/Emby or local Seerr), or an admin API key. Requests page: trending, popular and upcoming movies and shows, TMDB search, request a movie or specific seasons, track and cancel requests, "Where to watch" |
| **Sonarr / Radarr** | API key. "Calendar" page: upcoming episodes and movie releases for the next 30 days (plus your Jellyfin / Emby shows' upcoming episodes), add a show or a movie in one tap (default folder and quality profile, search starts right away) |
| **Lidarr / Readarr** | API key. Upcoming albums and books in the Calendar, add an artist or a book in one tap |
| **TMDB** (optional key) | Detail pages gain the trailer, "Where to watch", cast and recommendations, even without Seerr (Settings → Services) |
| **Trakt** | Sign in with a code. Watched movies and episodes are added to your Trakt history, Trakt watchlist in My List, your shows' episodes in the Calendar (needs your own free app on trakt.tv) |
| **Simkl / Letterboxd** | Simkl: sign in with a code, watched movies, shows and anime sent to your history (your own free Client ID). Letterboxd: import of the exported file |

### Netflix, Prime Video, Crunchyroll, Spotify…

These services offer **no public API** that would let another app play their content, so they can't be integrated like Jellyfin. Media Hub does what is honestly possible: a title's Jellyseerr page shows which platforms carry it in your country (JustWatch data via TMDB), and tapping a logo opens the title search straight in that service's app (Netflix, Prime Video, Disney+, Crunchyroll, Max, Paramount+, Apple TV, Canal+, ADN…).

### Interface

- Moonfin-style home: a large hero banner with backdrop and logo, then Continue Watching, Next Up, Recently Added and Favorites rows from every source.
- **Customizable home**: hide or reorder rows, turn the banner off, choose the page the app opens on.
- Global search across all sources at once, filtered by type or source, with search history.
- Discovery: "Because you watched…" row, sagas (collections in release order with "3 of 8 watched" and "Continue the saga"), and local mixes: most played, recently played and forgotten favorites.
- **Share** a movie or show as a public TMDB / IMDb link or a QR code (never your server's address). Trailer button on movie pages.
- Rich detail pages: overview, cast, seasons and episodes, similar titles, technical info (4K, HDR, codecs).
- My List, watch history and statistics, stored locally and synced with Jellyfin and Plex.
- TV guide with what's on now and next.
- Comics, manga and **EPUB books** (Kavita, Komga): page or webtoon mode for images, vertical reading with adjustable text size for books.
- **Profiles**: several people on one device, each with their own accounts (Jellyfin, Plex…), history, My List and settings. "Who's watching?" screen at startup, optional 4-digit code per profile (Settings → Profiles).
- **Parental controls**: maximum age (FR, US, UK… ratings), option to hide unrated titles, 4-digit PIN to lock the settings.
- **Kids profile**: big posters, only the libraries a parent allows, an age limit, no access to settings, and optionally a daily watch time and a bedtime after which a parent's code is needed (Settings → Profiles → Add a kids profile).
- **Listen together**: the same music at the same moment on the phones and the TV of the house, on the same Wi-Fi (Explore → Listen together).
- Interface in English, French, Spanish, Portuguese, German, Italian and Chinese (Simplified and Traditional), following the phone's language or chosen in the settings.
- Dark, OLED, light or automatic themes, custom accent color or the wallpaper's color (Material You, Android 12+), three poster sizes.
- **Surprise me** in every library: a random pick that follows the current filter and genre.
- Built for phones: tab bar, swipeable sheets, long press for actions, haptic feedback. Also works on tablets and Android TV: remote control navigation that keeps focus aligned in rows, remembers where you were after Back, and opens the actions menu when you hold OK.

### Player

- Direct play, HLS or MPEG-TS. If the device can't play a file, the app switches to transcoding on its own, at the same position.
- **Video player (Android app)**: Media Hub's own ExoPlayer player (recommended) or an external app such as VLC, MX Player, Just Player or Kodi (Settings → Playback → Video player); VLC and MX Player send back the stop position so "Continue watching" stays right.
- **Native ExoPlayer player**: Picture-in-Picture when you leave the app, media notification and lock screen controls, optional background playback. ExoPlayer (Media3) with the FFmpeg audio decoders published by Jellyfin plays the original file without transcoding: MKV, EAC3, DTS, TrueHD, PGS subtitles, HDR10 and Dolby Vision when the device supports them, Dolby/DTS passthrough to your receiver. On Android TV, the display refresh rate can match the movie (24p, 25p…). The video sits under the usual interface, so gestures, menus, intro skipping and next episode stay the same. Files that can't be seeked fall back to a seekable stream automatically; on any failure the app returns to the classic player.
- Gestures: double tap to skip forward or back (stacking, 5 to 30 s), swipe left side for brightness, right side for volume, horizontally to seek, long press for 2× speed.
- SRT, VTT and ASS subtitles with adjustable size, color, background, position and delay. Load a file from the phone; image subtitles (PGS) are burned in by the server.
- Audio tracks, quality, speed, aspect ratio, chapters, trickplay thumbnails while seeking.
- "Skip intro" button and "Next episode" card with a countdown.
- "Still watching?" pause after a few episodes in a row without touching the screen.
- Sleep timer, screen lock, Picture-in-Picture.
- **Another screen**: movies, shows, live TV, music and comics on a Chromecast, a DLNA TV, FCast or Kodi, on several devices at once if you like (one Chromecast at a time; sound can be slightly out of step between devices). Playback can move from one device to another. The Remotes page and an Android quick settings tile (Android 7+) control everything that's playing.
- **Guest mode** (Settings → Guest mode): guests on the same Wi-Fi scan a QR code and suggest a title; nothing plays without your approval. The app must stay open.
- **Home Assistant** (Settings → Services): run a scene, a script or an automation when a movie starts, pauses or stops.
- Screenshots, clips of up to 60 seconds to share, repeat a passage, zoom without black bars, gestures of your choice, ads of TV recordings skipped when the server found them.
- Subtitles translated automatically when your language is missing, and synced by tapping the line you hear.
- **Watch together** (Jellyfin SyncPlay): Explore → people icon, or any movie's menu; everyone needs an account on the same Jellyfin server.
- **Private listening**: the picture on the TV, the sound on the phone, with an adjustable offset (Android app).
- **Your own TV channels** (Explore → My channels): your shows and movies on a schedule, like on TV; nothing is marked as watched.
- "Who's that?" while paused, search in the dialogue, cinema mode with trailers from your library, connection test per server.
- Stats panel (playback method, codecs, buffer, dropped frames).
- Per-show settings (skip intros and credits automatically, remembered audio and subtitle languages), dual subtitles to learn a language, audio delay for Bluetooth headphones, "Previously on…" after a few days away, audio description picked automatically, saved moments you can share with their timestamp.
- **TV**: the phone becomes a remote over the Wi-Fi (scan the QR code in Settings → Phone as a remote), "Play on TV" sends a movie from the phone to the app on the Fire TV or Android TV without Chromecast, voice search with the remote's microphone, a screensaver with your posters, "Continue watching" on the Android TV home screen, and Wake-on-LAN to wake a sleeping NAS.

### Audio, books and comics

- Audio player with a queue, mini player and full "Now Playing" screen; a "Live" badge for radio streams.
- **Music, podcasts and audiobooks on ExoPlayer** (Android app): gapless playback, screen off, notification and watch controls.
- **Android Auto**: playlists, recent albums, podcasts, radios and downloads in the car without opening the app. Because the app doesn't come from the Play Store, first turn on "Unknown sources" in Android Auto (tap the version number several times to unlock the developer settings).
- Audiobooks: chapter list, bookmarks, playback speed, sleep timer until the end of the chapter, progress sent to the server while listening.
- Music: synced lyrics with a full-screen karaoke mode (fetched from LRCLIB when the server has none), a sleep timer that fades out, 10-band equalizer, crossfade, "Start a radio" from any track, album or artist (Jellyfin, Navidrome), the whole queue sent to a Chromecast, playlists you can edit and reorder (Jellyfin, Plex, Navidrome).
- Stats on the phone only: time spent per day by video / music / audiobooks, most watched shows, most played artists, CSV export and a yearly "My recap" (My list → Stats).
- Subtitles from OpenSubtitles.com when your server has none (bring your own free API key, Settings → Playback), plus a night mode and a "clearer voices" setting for movies in the Android player.
- Notifications when a new episode of a show you watch arrives on your servers. New mixes: added this month, never played, by decade, by genre.
- On a TV, add a source from your phone: scan the QR code shown by the TV and fill in the address and password on the phone. Plex and Kodi servers on the Wi-Fi are found automatically, like Jellyfin and Emby.
- Android home screen widget **Continue**: what you were watching or listening to, one tap away. A second widget, **Now playing**, shows the current track with play / pause / previous / next. Long press the app icon for shortcuts to Continue, Search, Downloads and Live TV.
- Discovery: "How much time do you have?" picks what fits in 30 min to 3 h, "Tonight on TV", Home rows pinned from a filtered library, IMDb / Rotten Tomatoes ratings (OMDb, free key), sagas showing the movies missing from your server, and upcoming episodes exported to your calendar.
- Music: Last.fm and ListenBrainz scrobbling, volume normalization, music that resumes when your Bluetooth headphones or car reconnect, an equalizer remembered per headphones. Bookmarks for audiobooks and podcasts from every source.
- Android: travel mode (lower quality and data used on mobile data), home and away addresses per server, quiet hours, fingerprint unlock for profiles, "Open with Media Hub" for shared video links, an **Upcoming episodes** widget.
- Family and admin: each kids profile's screen time for the week, kids can ask a parent for a movie, profile photos, and a Jellyfin admin page (who is watching, stop a stream, scan libraries). Larger text and high-contrast options.
- Comic reader: left-to-right, right-to-left (manga) or vertical scroll, tap zones to turn pages, double tap to zoom, "Continue · Volume N" button on series, double page on tablets, white borders cropped, panel by panel, page grid, colors and brightness, volume keys. The reading direction is kept for each series.
- Import a playlist from an exported file or a list of titles, music quiz, shortened silences in podcasts, ambient sounds and a bedtime story mode.
- EPUB books: read aloud with the phone's voice, highlights in three colors, dictionary (Wiktionary).
- Alarm clock with a radio station or a playlist, list of the songs announced by the radios you listen to, playlists kept offline and up to date.
- Movies and shows: duplicates grouped with a choice of version, "What shall we watch?" for two, viewing diary, challenges, map of connections, weekly summary, recap of the previous seasons, content warnings (Does the Dog Die, your own free key), AniList / MyAnimeList sync with your own application, filler episodes, search in plain words.
- Servers: diagnostics page with a report to share, alert when a server is down (while the app is open) or its disk is almost full (Jellyfin 10.11+), Jellyfin titles fixed from the app, largest titles never watched.

### YouTube, Spotify and Trakt

- **YouTube** (Explore → YouTube): follow channels and paste links without a key; searching needs your own free Google key (Settings → Services). Videos play in YouTube's official player.
- **Spotify** (Settings → Services): your playlists, albums and podcasts, played by the Spotify app. Create an application on developer.spotify.com with the redirect address `mediahub://spotify` and paste its Client ID.
- **Trakt**: watched, unwatched and ratings in both directions. Settings → Data can also copy your watched history from one server to another.
- **Phone and TV**: send your profiles, servers, settings and history to the app on the TV over the Wi-Fi, encrypted.

### Offline

On a movie, an episode or an audiobook, tap **Download** (or "Download season" in a season's "…" menu). Downloads keep running in the background with an Android notification. Downloaded titles live in **Explore → Downloads** and play without any network. By default, downloads wait for Wi-Fi (Settings → Playback). On a podcast, **Auto** downloads each new episode as it comes out. On a show, **Offline** keeps the next 2 to 10 unwatched episodes downloaded and deletes the ones you've watched. With Jellyfin, videos can be downloaded in a lower quality to save space (Settings → Playback → Download quality), and subtitles are kept for offline viewing.

Almost everything can be downloaded: movies, episodes, music, podcasts, audiobooks (even when Audiobookshelf splits them into several files), comics, manga and EPUB books from Kavita and Komga (reading progress is sent back when the server is reachable again), and files from network shares (SMB, FTP, SFTP, WebDAV, DLNA). **Download all** on an album, a playlist, a season or a show grabs everything in one tap. The Downloads page sorts them by category and groups offline music by album. Plex can also download in a lower quality. Downloads can go to an SD card, and watched movies and episodes can be deleted automatically after a few days (Settings → Playback).

**Send to a device** (Downloads page) copies downloads to another phone, tablet or TV over the Wi-Fi, without a server.

Watched progress recorded without a connection is kept on the phone and sent to the server as soon as the network is back.

### Privacy

The app talks **directly** to your servers. Credentials are encrypted (AES-GCM) on the phone and go nowhere else, except to your own TV if you choose to send it your profiles. A few optional features contact a public service: lyrics (LRCLIB: artist and title), translated lyrics (Google Translate: the lyrics text, only when you tap Translate), translated subtitles (Google Translate: the subtitle text, only when you ask for it), manga bubbles (read on the device, then Google Translate: their text, only when you ask for it), dictionary (Wiktionary: the word), weather on the screensaver (Open-Meteo: the city you typed), filler episodes (AniList and Jikan / MyAnimeList: the show's title, can be turned off), content warnings (doesthedogdie.com: the title, only with your key), Simkl (what you watch, only if you sign in). Letterboxd files are read on the phone. Two downloads happen only when you use the feature: the program of a game console (npm registry) and the language model for subtitles created by listening (Vosk). Automatic sync between your devices goes through your own WebDAV / Nextcloud folder, encrypted with your password. Backups (settings, history, My List, sources) can be encrypted with a password and saved to a file or a WebDAV / Nextcloud folder, by hand or automatically once a week (Settings → Data).

---

## Installation

1. On your Android phone, open the [latest release](https://github.com/nathplay15/universal-media-hub/releases/latest).
2. Download `MediaHub-vX.Y.Z.apk` and open it. Android will ask you to allow installs from your browser.
3. Launch the app, tap **Add my first source** and pick Jellyfin, for example.

> The app follows your phone's language: English, French, Spanish, Portuguese, German, Italian and Chinese (Simplified and Traditional). You can change it in Settings → Appearance → Language.

### Connecting to Jellyfin

- **Address**: `http://SERVER-IP:8096`, e.g. `http://192.168.1.10:8096`. `http://` is added if you forget it, and an address copied from the web UI (`…/web/#/home`) is cleaned up automatically. Servers on your local network are also discovered automatically.
- **Username and password** of your Jellyfin account: recommended, so progress and favorites stay tied to your account.
- **Or Quick Connect**: enter the address, tap "Sign in with a code", then type the code shown in Jellyfin (Profile → Quick Connect) on a device that is already signed in. Quick Connect must be enabled on the server (Dashboard → General).
- **Or an API key** (Dashboard → API Keys), optionally with the user name to use.

Away from home, use your server's public address (HTTPS reverse proxy, Cloudflare Tunnel, Tailscale, etc.).

### Connecting to Audiobookshelf

Add an **Audiobookshelf** source with its address (port 13378 by default) and your username + password, or an API key. Books in progress show up in "Continue listening" on the home screen.

### Connecting to Kavita or Komga

Add a **Kavita** source with its address and your username + password (or the API key from your Kavita account), or a **Komga** source with its address and your email + password (or an API key). Series show up in Libraries; open one and tap Read.

### Connecting to RomM

Add a **RomM** source with its address and your username + password, or an API key (RomM → your profile). Open a game and tap **Play**. Android's Back button, or Select + Start on a gamepad, opens the game menu. Consoles with discs (Mega CD, Saturn, 3DO…) need their BIOS added in RomM.

### Connecting to Seerr (Jellyseerr / Overseerr)

Add a **Seerr** source with its address (port 5055 by default) and **your own username + password** (your Jellyfin/Emby account, or your local Seerr account): every family member can connect with their own account, and requests follow their permissions. An admin API key (Seerr → Settings → General) also works. A **Requests** tile appears in Explore, and the main search offers "Request via Jellyseerr" when a title isn't found.

### Free TV and radio

Add a **Live TV / IPTV** source and tap one of the suggested lists (France, Belgium, Switzerland, Canada, World news) to get free, legal channels from the iptv-org project. Add a **Radio** source to browse stations from your country (or any country code you type, e.g. `US`).

---

## Development

Requirements: Node 22; for the APK, JDK 21 and Android SDK 35.

```bash
npm ci
npm run dev          # UI in the browser: http://localhost:5173
npm test             # unit tests (Vitest)
npm run typecheck
npm run build        # production web build
npm run android:apk  # debug APK: apps/web/android/app/build/outputs/apk/debug/
```

In the browser, some sources are limited by CORS and the native network sources (SMB, FTP, SFTP, DLNA) are unavailable. In the Android app, requests go through the native layer and everything works.

### Layout

```
apps/web/
  src/
    direct/          source connectors (one class per type in providers/)
    player/          video player, audio player, subtitles, native ExoPlayer bridge
    pages/           app screens (including the comic reader and downloads)
    ui/              components (cards, rows, sheets, icons…)
    lib/             local state, router, theme, D-pad navigation, downloads, parental controls
  android/           Android project (Capacitor) and native Java plugins:
                     SMB/FTP/SFTP, DLNA, Chromecast, ExoPlayer, downloads
packages/types/      shared types (MediaItem, StreamInfo…)
```

To add a source, implement the `DirectProvider` interface (`apps/web/src/direct/types.ts`), then register it in `providers/index.ts` and `lib/sourceTypes.ts`.

### Technical choices

The app is written in **TypeScript + React** and packaged for Android with **Capacitor**. Parts that need native code (SMB/FTP/SFTP shares, DLNA, Chromecast, ExoPlayer, background downloads) are Java plugins. This gives a rich interface that is quick to evolve, with one codebase for phones, tablets and Android TV.

The only real limit is **video decoding** in the WebView, which can't play some formats (MKV with DTS/TrueHD, PGS subtitles, Dolby Vision). With Jellyfin and Plex this isn't blocking, since the server transcodes automatically. To play those formats without transcoding, the Android app ships a native ExoPlayer (Media3) player, in beta: a plugin that renders the video behind the transparent WebView, driven by the same interface as the classic player.

---

## Releasing

Two ways:

- **From GitHub**: *Actions* tab → *Release* → *Run workflow*, then enter the version (e.g. `1.2.0`).
- **From the command line**: `git tag v1.2.0 && git push origin v1.2.0`.

The workflow runs the tests, builds the APK, then creates the `v1.2.0` release with `MediaHub-v1.2.0.apk`, its SHA-256 checksum and the release notes. Notes come from `.github/release-notes.md` when that file exists, otherwise from the commit list.

Each release also carries `MediaHub-web-vX.zip` and `web-bundle.json`: the compiled interface alone. Phones already on 1.5 or later install it in a few seconds without reinstalling the APK (quick update). When a change touches the native code used by the interface (a new plugin or plugin method), bump `NATIVE_API` in `LiveUpdatePlugin.java` **and** `REQUIRED_NATIVE` in `src/lib/version.ts` (a test checks they match): older APKs then get the full APK update instead.

### Signing

Without configuration, the APK is signed with a debug key that changes on every build, so the old version must be uninstalled before installing a new one. To update the app in place, create a key once:

```bash
keytool -genkeypair -v -keystore mediahub.keystore -alias mediahub -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 mediahub.keystore   # copy the output
```

Then add these secrets in *Settings → Secrets and variables → Actions*:

| Secret | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | the base64-encoded keystore |
| `ANDROID_KEYSTORE_PASSWORD` | the keystore password |
| `ANDROID_KEY_ALIAS` | `mediahub` |
| `ANDROID_KEY_PASSWORD` | the key password (often the same) |

Keep `mediahub.keystore` somewhere safe and **never commit it**.

---

## License

Media Hub is free software released under the **GNU GPL v3 or later** (see [LICENSE](LICENSE)), required by the FFmpeg decoders of the native player: you may reuse and modify the code, provided you publish your changes under the same license.
