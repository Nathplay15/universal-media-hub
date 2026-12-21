import { Capacitor } from '@capacitor/core';
import { NativePlayer, type NativePlayerEvent } from '../plugins';

/**
 * Radios lues par ExoPlayer (Android) : il accepte les vieux serveurs SHOUTcast/Icecast, les flux AAC+
 * et les redirections que la WebView refuse. Le lecteur natif est partagé avec la vidéo : `owner`
 * dit qui l'utilise, pour qu'une radio ne mette jamais en pause un film (et inversement).
 */
let owner: 'radio' | 'video' | null = null;
let sub: { remove: () => Promise<void> } | null = null;
let handler: ((e: NativePlayerEvent) => void) | null = null;
let urls: string[] = [];
let meta: { title?: string; subtitle?: string; artwork?: string } = {};
let onLost: (() => void) | null = null;

export function nativeRadioAvailable(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('NativePlayer');
}

export const radioOwnsNative = (): boolean => owner === 'radio';

/** Appelé par le lecteur vidéo natif : la radio perd la main (elle est arrêtée par le nouveau média) */
export function claimNativeForVideo(): void {
  if (owner === 'radio') {
    owner = 'video';
    detach();
    onLost?.();
  }
  owner = 'video';
}

export function releaseNativeVideo(): void {
  if (owner === 'video') owner = null;
}

function detach() {
  void sub?.remove();
  sub = null;
}

function loadNext(): boolean {
  const url = urls.shift();
  if (!url) return false;
  void NativePlayer.load({ url, kind: /\.m3u8(\?|$)/i.test(url) ? 'hls' : 'direct', audioOnly: true, background: true, pip: false, matchFrameRate: false, ...meta }).catch(() => handler?.({ type: 'error', message: 'load' }));
  return true;
}

/**
 * Démarre la radio. `on` reçoit playing / waiting / error (après avoir essayé toutes les adresses).
 * `lost` : la vidéo a pris le lecteur natif.
 */
export async function playNativeRadio(list: string[], info: typeof meta, on: (e: NativePlayerEvent) => void, lost: () => void): Promise<void> {
  detach();
  owner = 'radio';
  urls = [...list];
  meta = info;
  onLost = lost;
  handler = on;
  sub = await NativePlayer.addListener('event', (e) => {
    if (owner !== 'radio') return;
    // Adresse illisible : la suivante, l'erreur n'est signalée qu'à la fin
    if (e.type === 'error' && loadNext()) return;
    handler?.(e);
  });
  if (!loadNext()) on({ type: 'error', message: 'no url' });
}

export function pauseNativeRadio(): void {
  if (owner === 'radio') void NativePlayer.pause().catch(() => {});
}

export function resumeNativeRadio(): void {
  if (owner === 'radio') void NativePlayer.play().catch(() => {});
}

export function setNativeRadioVolume(v: number): void {
  if (owner === 'radio') void NativePlayer.setVolume({ volume: v }).catch(() => {});
}

export function stopNativeRadio(): void {
  if (owner !== 'radio') return;
  owner = null;
  detach();
  handler = null;
  onLost = null;
  void NativePlayer.release().catch(() => {});
}
