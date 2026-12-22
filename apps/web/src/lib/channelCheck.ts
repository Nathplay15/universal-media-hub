import { Capacitor } from '@capacitor/core';
import type { MediaItem } from '@umh/types';
import { getStream } from '../direct/engine';
import { xtreamParts } from '../direct/catchup';
import { Renderer } from '../plugins';

export type ChannelState = 'ok' | 'dead' | 'unsure';

/** Ce que dit la première réponse d'une chaîne */
export function readProbe(r: { status: number; bytes?: number; mime?: string; head?: string }, hls: boolean): ChannelState {
  // Refus : abonnement déjà utilisé ailleurs, trop de demandes… la chaîne n'y est pour rien
  if ([401, 403, 407, 429, 458, 459, 509].includes(r.status)) return 'unsure';
  if (r.status < 200 || r.status >= 400 || !r.bytes) return 'dead';
  const head = r.head ?? '';
  if (/<html|<!doctype/i.test(head.slice(0, 400))) return 'dead';
  if (hls && !/#EXTM3U/.test(head)) return 'dead';
  return 'ok';
}

export async function checkChannel(ref: string): Promise<ChannelState> {
  const s = await getStream(ref, { native: true }).catch(() => null);
  if (!s?.url) return 'dead';
  const hls = s.kind === 'hls' || /\.m3u8(\?|$)/i.test(s.url);
  const headers = s.extra?.headers as Record<string, string> | undefined;
  const once = async () => {
    if (Capacitor.isPluginAvailable('Renderer')) return Renderer.probe({ url: s.url!, headers, timeoutMs: 8000 });
    const ctrl = new AbortController();
    const t = window.setTimeout(() => ctrl.abort(), 8000);
    try {
      const res = await fetch(s.url!, { signal: ctrl.signal });
      const chunk = await res.body?.getReader().read();
      return { status: res.status, bytes: chunk?.value?.length ?? 0, head: new TextDecoder().decode(chunk?.value?.slice(0, 2048)) };
    } catch {
      return { status: 0 };
    } finally {
      window.clearTimeout(t);
      ctrl.abort();
    }
  };
  const first = readProbe(await once(), hls);
  if (first !== 'dead') return first;
  // Un raté isolé ne suffit pas à condamner une chaîne
  await new Promise((r) => window.setTimeout(r, 1200));
  return readProbe(await once(), hls);
}

/** Vérifie les chaînes une à une (abonnement à une seule connexion) ou cinq à la fois ; `alive` faux arrête tout */
export async function checkChannels(list: MediaItem[], alive: () => boolean, onResult: (it: MediaItem, s: ChannelState) => void): Promise<void> {
  const url = String(list[0]?.extra?.url ?? '');
  const lanes = !url || xtreamParts(url) ? 1 : 5;
  let next = 0;
  await Promise.all(
    Array.from({ length: lanes }, async () => {
      while (alive() && next < list.length) {
        const it = list[next++];
        const s = await checkChannel(it.id).catch((): ChannelState => 'unsure');
        if (alive()) onResult(it, s);
      }
    }),
  );
}
