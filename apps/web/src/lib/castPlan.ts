import type { StreamInfo } from '@umh/types';
import { extOf, mimeFor } from '../direct/util';
import type { CastTarget } from '../direct/types';

/** Une façon d'envoyer un flux à un appareil. `relay` : l'adresse passe par le téléphone. */
export interface CastAttempt {
  url: string;
  mime: string;
  relay?: 'file' | 'hls' | 'ts2hls' | 'hls2ts';
}

const HLS = 'application/x-mpegURL';
const TS = 'video/mp2t';

/** Adresse que seul le téléphone peut ouvrir (fichier local, partage réseau servi par l'app) */
export const phoneOnly = (url: string): boolean => !/^https?:\/\//i.test(url) || /^https?:\/\/(localhost|127\.|\[::1\])/i.test(url);

/** Type réel du fichier : le conteneur annoncé par le serveur, sinon l'extension */
export function castMime(st: Pick<StreamInfo, 'kind' | 'url' | 'mimeType' | 'extra'>, audio = false): string {
  if (st.kind === 'hls' || /mpegurl/i.test(st.mimeType ?? '') || /\.m3u8(\?|$)/i.test(st.url ?? '')) return HLS;
  if (st.mimeType) return st.mimeType;
  const c = String(st.extra?.container ?? '').toLowerCase();
  if (audio) return ({ mp3: 'audio/mpeg', flac: 'audio/flac', ogg: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4', mp4: 'audio/mp4', aac: 'audio/aac' } as Record<string, string>)[c.split(',')[0]] ?? mimeFor(st.url ?? '') ?? 'audio/mpeg';
  if (/mkv|matroska/.test(c)) return 'video/x-matroska';
  if (/webm/.test(c)) return 'video/webm';
  if (/mp4|m4v/.test(c)) return 'video/mp4';
  if (/mpegts|^ts$|m2ts/.test(c)) return TS;
  if (/avi/.test(c) || extOf(st.url ?? '') === 'avi') return 'video/x-msvideo';
  return mimeFor(st.url ?? '') ?? 'video/mp4';
}

/**
 * Essais successifs, du plus simple au plus sûr. L'appareil ouvre d'abord l'adresse lui-même ; s'il n'y arrive
 * pas (VPN, HTTPS privé, autorisations web manquantes…), le téléphone la lui repasse.
 */
export function castPlan(target: CastTarget, st: Pick<StreamInfo, 'kind' | 'url' | 'mimeType' | 'extra' | 'isLive' | 'fallback'>, audio = false): CastAttempt[] {
  const url = st.url ?? '';
  const mime = castMime(st, audio);
  const local = phoneOnly(url);
  const headers = !!st.extra?.headers;
  const out: CastAttempt[] = [];
  const both = (u: string, m: string, relay: 'file' | 'hls') => {
    if (!phoneOnly(u) && !headers) out.push({ url: u, mime: m });
    out.push({ url: u, mime: m, relay });
  };
  if (target === 'fcast') {
    // Le récepteur FCast lit tous les formats et accepte les en-têtes
    if (!local) out.push({ url, mime });
    out.push({ url, mime, relay: mime === HLS ? 'hls' : 'file' });
  } else if (target === 'dlna') {
    if (mime === HLS) out.push({ url, mime: TS, relay: 'hls2ts' });
    else {
      // Beaucoup de télés n'ouvrent pas le HTTPS : le téléphone le leur traduit
      if (!local && !headers && /^http:/i.test(url)) out.push({ url, mime });
      out.push({ url, mime, relay: 'file' });
    }
  } else if (mime === TS || st.extra?.mpegts) {
    // Flux TV continu : découpé par le téléphone. S'il s'agissait en fait d'une liste HLS, second essai.
    out.push({ url, mime: HLS, relay: 'ts2hls' });
    out.push({ url: st.fallback?.url ?? url, mime: HLS, relay: 'hls' });
  } else {
    both(url, mime, mime === HLS ? 'hls' : 'file');
    if (st.fallback && st.fallback.url !== url) both(st.fallback.url, st.fallback.kind === 'hls' ? HLS : 'video/mp4', st.fallback.kind === 'hls' ? 'hls' : 'file');
  }
  return out;
}

/** La télé annonce-t-elle ce format ? (liste vide = elle ne dit rien : on essaie tel quel) */
export function tvReads(mimes: string[], mime: string): boolean {
  if (!mimes.length || mimes.includes('*') || mimes.includes('video/*')) return true;
  const same: Record<string, string[]> = {
    'video/x-matroska': ['video/x-matroska', 'video/x-mkv', 'video/matroska', 'video/mkv'],
    'video/x-msvideo': ['video/x-msvideo', 'video/avi', 'video/x-divx', 'video/divx'],
    'video/mp2t': ['video/mp2t', 'video/vnd.dlna.mpeg-tts', 'video/mpeg', 'video/mp2ts'],
    'audio/flac': ['audio/flac', 'audio/x-flac'],
    'audio/mpeg': ['audio/mpeg', 'audio/mp3', 'audio/x-mpeg'],
  };
  return (same[mime] ?? [mime]).some((m) => mimes.includes(m));
}

/** Nom du format attendu par la télé, tel qu'elle l'a écrit dans sa liste */
export function tvMime(mimes: string[], mime: string): string {
  if (mimes.includes(mime)) return mime;
  if (mime === 'video/mp2t') return ['video/vnd.dlna.mpeg-tts', 'video/mpeg'].find((m) => mimes.includes(m)) ?? mime;
  if (mime === 'video/x-matroska') return ['video/x-mkv', 'video/mkv', 'video/matroska'].find((m) => mimes.includes(m)) ?? mime;
  if (mime === 'video/x-msvideo') return ['video/avi', 'video/x-divx', 'video/divx'].find((m) => mimes.includes(m)) ?? mime;
  if (mime === 'audio/flac' && mimes.includes('audio/x-flac')) return 'audio/x-flac';
  return mime;
}
