import type { DirectSource } from '../vault';
import type { DirectProvider } from '../types';
import { JellyfinDirect } from './jellyfin';
import { PlexDirect } from './plex';
import { KodiDirect } from './kodi';
import { DeviceDirect, DlnaDirect, LanDirect, WebDavDirect } from './files';
import { PhoneMusicDirect } from './phoneMusic';
import { SeerrDirect } from './seerr';
import { FetchDirect } from './fetcher';
import { ArrDirect } from './arr';
import { AudiobookshelfDirect } from './audiobookshelf';
import { KavitaDirect, KomgaDirect } from './comics';
import { OpdsDirect } from './opds';
import { RommDirect } from './romm';
import { RadioDirect } from './radio';
import { ImmichDirect } from './immich';
import { IptvDirect, LinksDirect, PodcastDirect, StremioDirect, SubsonicDirect } from './online';
import { tr } from '../../i18n';

export function makeProvider(source: DirectSource): DirectProvider {
  switch (source.type) {
    case 'jellyfin':
    case 'emby':
      return new JellyfinDirect(source);
    case 'plex':
      return new PlexDirect(source);
    case 'kodi':
      return new KodiDirect(source);
    case 'subsonic':
      return new SubsonicDirect(source);
    case 'iptv':
      return new IptvDirect(source);
    case 'podcast':
      return new PodcastDirect(source);
    case 'stremio':
      return new StremioDirect(source);
    case 'links':
      return new LinksDirect(source);
    case 'webdav':
      return new WebDavDirect(source);
    case 'smb':
    case 'ftp':
    case 'sftp':
      return new LanDirect(source);
    case 'dlna':
      return new DlnaDirect(source);
    case 'device':
      return new DeviceDirect(source);
    case 'phonemusic':
      return new PhoneMusicDirect(source);
    case 'jellyseerr':
      return new SeerrDirect(source);
    case 'sonarr':
    case 'radarr':
    case 'lidarr':
    case 'readarr':
      return new ArrDirect(source);
    case 'qbittorrent':
    case 'sabnzbd':
      return new FetchDirect(source);
    case 'audiobookshelf':
      return new AudiobookshelfDirect(source);
    case 'kavita':
      return new KavitaDirect(source);
    case 'komga':
      return new KomgaDirect(source);
    case 'opds':
      return new OpdsDirect(source);
    case 'romm':
      return new RommDirect(source);
    case 'immich':
      return new ImmichDirect(source);
    case 'radio':
      return new RadioDirect(source);
    default:
      throw new Error(tr("Type de source inconnu : {0}", [(source as DirectSource).type]));
  }
}

export { JellyfinDirect, PlexDirect, KodiDirect, IptvDirect, SubsonicDirect, PodcastDirect, StremioDirect, LinksDirect, WebDavDirect, LanDirect, DlnaDirect, DeviceDirect };
