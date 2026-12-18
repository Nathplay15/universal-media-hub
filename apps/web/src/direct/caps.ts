/** Détection des capacités de lecture du WebView / navigateur. */

let cached: { containers: string[]; videoCodecs: string[]; audioCodecs: string[]; hls: boolean } | null = null;

function can(type: string): boolean {
  try {
    const v = document.createElement('video');
    if (v.canPlayType(type).replace('no', '')) return true;
    const ms = (window as unknown as { MediaSource?: { isTypeSupported(t: string): boolean } }).MediaSource;
    return !!ms?.isTypeSupported?.(type);
  } catch {
    return false;
  }
}

export function playbackCaps() {
  if (cached) return cached;
  const videoCodecs = ['h264'];
  if (can('video/mp4; codecs="hvc1.1.6.L93.B0"') || can('video/mp4; codecs="hev1.1.6.L93.B0"')) videoCodecs.push('hevc');
  if (can('video/webm; codecs="vp9"')) videoCodecs.push('vp9');
  if (can('video/webm; codecs="vp8"')) videoCodecs.push('vp8');
  if (can('video/mp4; codecs="av01.0.05M.08"')) videoCodecs.push('av1');
  const audioCodecs = ['aac', 'mp3'];
  if (can('audio/webm; codecs="opus"') || can('audio/ogg; codecs="opus"')) audioCodecs.push('opus');
  if (can('audio/ogg; codecs="vorbis"')) audioCodecs.push('vorbis');
  if (can('audio/flac') || can('audio/mp4; codecs="flac"')) audioCodecs.push('flac');
  if (can('audio/mp4; codecs="ac-3"')) audioCodecs.push('ac3');
  if (can('audio/mp4; codecs="ec-3"')) audioCodecs.push('eac3');
  const containers = ['mp4', 'm4v', 'mov'];
  if (can('video/webm')) containers.push('webm');
  // Chrome / WebView Android lisent le Matroska (h264/hevc/vp9 + aac/opus…)
  if (can('video/x-matroska') || /Chrome\//.test(navigator.userAgent)) containers.push('mkv');
  const hls = can('application/vnd.apple.mpegurl') || !!(window as unknown as { MediaSource?: unknown }).MediaSource;
  cached = { containers, videoCodecs, audioCodecs, hls };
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
      { Container: 'ts', Type: 'Video', AudioCodec: 'aac,mp3', VideoCodec: c.videoCodecs.includes('hevc') ? 'h264,hevc' : 'h264', Context: 'Streaming', Protocol: 'hls', MaxAudioChannels: '2', MinSegments: 1, BreakOnNonKeyFrames: true },
      { Container: 'mp3', Type: 'Audio', AudioCodec: 'mp3', Context: 'Streaming', Protocol: 'http', MaxAudioChannels: '2' },
    ],
    ContainerProfiles: [],
    CodecProfiles: [],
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
  if (/Android/.test(ua)) return /TV|AFT|BRAVIA|SmartTV/i.test(ua) ? 'Android TV' : 'Android';
  if (/iPhone|iPad/.test(ua)) return 'iOS';
  if (/Mac/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Windows';
  return 'Navigateur';
}

export function normalizeBaseUrl(u?: string): string {
  let s = (u ?? '').trim();
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) s = `http://${s}`;
  return s.replace(/\/+$/, '').replace(/\/web(\/index\.html)?(#.*)?$/i, '').replace(/\/+$/, '');
}
