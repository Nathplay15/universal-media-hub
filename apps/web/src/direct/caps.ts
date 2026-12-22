import { tr } from '../i18n';
/** Détection des capacités de lecture du WebView / navigateur. */

export interface PlaybackCaps {
  /** Lecture directe (<video src>) : décodeur natif de la WebView */
  containers: string[];
  videoCodecs: string[];
  audioCodecs: string[];
  /** Lecture HLS via hls.js (Media Source Extensions) */
  hlsVideoCodecs: string[];
  hlsAudioCodecs: string[];
  hls: boolean;
}

let cached: PlaybackCaps | null = null;

/** Réponse du décodeur natif uniquement. « maybe » compte, mais pas les réponses MSE. */
function native(type: string): boolean {
  try {
    return document.createElement('video').canPlayType(type) !== '';
  } catch {
    return false;
  }
}

function mse(type: string): boolean {
  try {
    const ms = (window as unknown as { MediaSource?: { isTypeSupported(t: string): boolean } }).MediaSource;
    return !!ms?.isTypeSupported?.(type);
  } catch {
    return false;
  }
}

/**
 * Capacités réelles de l'appareil. On reste volontairement prudent : annoncer un format que
 * la WebView ne sait pas décoder (EAC3, DTS, MKV…) provoque un chargement infini en lecture
 * directe. Dans le doute, Jellyfin/Plex remuxent ou transcodent, ce qui marche toujours.
 */
export function playbackCaps(): PlaybackCaps {
  if (cached) return cached;
  const videoCodecs = ['h264'];
  if (native('video/mp4; codecs="hvc1.1.6.L93.B0"') || native('video/mp4; codecs="hev1.1.6.L93.B0"')) videoCodecs.push('hevc');
  if (native('video/webm; codecs="vp9"')) videoCodecs.push('vp9');
  if (native('video/webm; codecs="vp8"')) videoCodecs.push('vp8');
  if (native('video/mp4; codecs="av01.0.05M.08"')) videoCodecs.push('av1');
  const audioCodecs = ['aac', 'mp3'];
  if (native('audio/webm; codecs="opus"') || native('audio/ogg; codecs="opus"')) audioCodecs.push('opus');
  if (native('audio/ogg; codecs="vorbis"')) audioCodecs.push('vorbis');
  if (native('audio/flac')) audioCodecs.push('flac');
  if (native('audio/mp4; codecs="ac-3"')) audioCodecs.push('ac3');
  if (native('audio/mp4; codecs="ec-3"')) audioCodecs.push('eac3');
  const containers = ['mp4', 'm4v', 'mov'];
  if (native('video/webm')) containers.push('webm');
  if (native('video/x-matroska') || native('video/x-matroska; codecs="avc1.640028, mp4a.40.2"')) containers.push('mkv');

  const hlsVideoCodecs = ['h264'];
  if (mse('video/mp4; codecs="hvc1.1.6.L93.B0"')) hlsVideoCodecs.push('hevc');
  const hlsAudioCodecs = ['aac', 'mp3'];
  const hls = native('application/vnd.apple.mpegurl') || !!(window as unknown as { MediaSource?: unknown }).MediaSource;
  cached = { containers, videoCodecs, audioCodecs, hlsVideoCodecs, hlsAudioCodecs, hls };
  return cached;
}

/** Profil d'appareil Jellyfin/Emby : la décision lecture directe / transcodage est prise par le serveur. */
export function jellyfinDeviceProfile(maxBitrate?: number) {
  const c = playbackCaps();
  return {
    Name: 'MediaHub',
    MaxStreamingBitrate: maxBitrate ?? 200_000_000,
    MaxStaticBitrate: 200_000_000,
    MusicStreamingTranscodingBitrate: 320_000,
    DirectPlayProfiles: [
      { Container: c.containers.join(','), Type: 'Video', VideoCodec: c.videoCodecs.join(','), AudioCodec: c.audioCodecs.join(',') },
      { Container: 'mp3,flac,m4a,aac,ogg,opus,webm,wav', Type: 'Audio' },
    ],
    TranscodingProfiles: [
      // Remux/transcodage HLS : la vidéo est copiée telle quelle si possible (rapide), seul l'audio est converti en AAC
      { Container: 'ts', Type: 'Video', AudioCodec: c.hlsAudioCodecs.join(','), VideoCodec: c.hlsVideoCodecs.join(','), Context: 'Streaming', Protocol: 'hls', MaxAudioChannels: '6', MinSegments: 1, BreakOnNonKeyFrames: true, CopyTimestamps: false },
      { Container: 'mp3', Type: 'Audio', AudioCodec: 'mp3', Context: 'Streaming', Protocol: 'http', MaxAudioChannels: '2' },
    ],
    ContainerProfiles: [],
    CodecProfiles: [
      // Les décodeurs matériels Android ne gèrent pas toujours le H.264 10 bits ou les niveaux très élevés
      { Type: 'Video', Codec: 'h264', Conditions: [
        { Condition: 'NotEquals', Property: 'IsAnamorphic', Value: 'true', IsRequired: false },
        { Condition: 'LessThanEqual', Property: 'VideoBitDepth', Value: '8', IsRequired: false },
        { Condition: 'LessThanEqual', Property: 'VideoLevel', Value: '52', IsRequired: false },
      ] },
    ],
    SubtitleProfiles: [
      { Format: 'vtt', Method: 'External' },
      { Format: 'srt', Method: 'External' },
      { Format: 'subrip', Method: 'External' },
      { Format: 'ass', Method: 'External' },
      { Format: 'ssa', Method: 'External' },
      { Format: 'pgssub', Method: 'Encode' },
      { Format: 'dvdsub', Method: 'Encode' },
      { Format: 'dvbsub', Method: 'Encode' },
    ],
  };
}

/**
 * Profil d'un Chromecast : le plus petit dénominateur commun de la gamme (H.264 1080p et son AAC ou MP3).
 * Le serveur envoie le fichier tel quel s'il convient, sinon il le convertit.
 */
export function chromecastProfile(maxBitrate?: number) {
  const max = Math.min(maxBitrate ?? 20_000_000, 20_000_000);
  return {
    Name: 'MediaHub Chromecast',
    MaxStreamingBitrate: max,
    MaxStaticBitrate: max,
    MusicStreamingTranscodingBitrate: 320_000,
    DirectPlayProfiles: [
      { Container: 'mp4,m4v', Type: 'Video', VideoCodec: 'h264', AudioCodec: 'aac,mp3' },
      { Container: 'mp3,flac,m4a,aac,ogg,opus,wav', Type: 'Audio' },
    ],
    TranscodingProfiles: [
      { Container: 'ts', Type: 'Video', AudioCodec: 'aac,mp3', VideoCodec: 'h264', Context: 'Streaming', Protocol: 'hls', MaxAudioChannels: '2', MinSegments: 1, BreakOnNonKeyFrames: true, CopyTimestamps: false },
      { Container: 'mp3', Type: 'Audio', AudioCodec: 'mp3', Context: 'Streaming', Protocol: 'http', MaxAudioChannels: '2' },
    ],
    ContainerProfiles: [],
    CodecProfiles: [
      { Type: 'Video', Codec: 'h264', Conditions: [
        { Condition: 'EqualsAny', Property: 'VideoProfile', Value: 'high|main|baseline|constrained baseline', IsRequired: false },
        { Condition: 'LessThanEqual', Property: 'VideoLevel', Value: '42', IsRequired: false },
        { Condition: 'LessThanEqual', Property: 'VideoBitDepth', Value: '8', IsRequired: false },
        { Condition: 'LessThanEqual', Property: 'Width', Value: '1920', IsRequired: false },
        { Condition: 'NotEquals', Property: 'IsAnamorphic', Value: 'true', IsRequired: false },
        { Condition: 'NotEquals', Property: 'IsInterlaced', Value: 'true', IsRequired: false },
      ] },
      { Type: 'VideoAudio', Codec: 'aac,mp3', Conditions: [{ Condition: 'LessThanEqual', Property: 'AudioChannels', Value: '2', IsRequired: false }] },
    ],
    SubtitleProfiles: ['vtt', 'srt', 'subrip', 'ass', 'ssa'].map((f) => ({ Format: f, Method: 'External' })).concat(['pgssub', 'dvdsub', 'dvbsub'].map((f) => ({ Format: f, Method: 'Encode' }))),
  };
}

export function deviceId(): string {
  try {
    let id = localStorage.getItem('umh_device_id');
    if (!id) {
      id = `mediahub-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
      localStorage.setItem('umh_device_id', id);
    }
    return id;
  } catch {
    return 'mediahub-web';
  }
}

export function deviceName(): string {
  const ua = navigator.userAgent;
  if (/Android/.test(ua)) return /TV|AFT|BRAVIA|SmartTV/i.test(ua) ? tr("Android TV") : 'Android';
  if (/iPhone|iPad/.test(ua)) return 'iOS';
  if (/Mac/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Windows';
  return tr("Navigateur");
}

export function normalizeBaseUrl(u?: string): string {
  let s = (u ?? '').trim();
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) s = `http://${s}`;
  return s.replace(/\/+$/, '').replace(/\/web(\/index\.html)?(#.*)?$/i, '').replace(/\/+$/, '');
}
