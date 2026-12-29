import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { nativeHttp } from '../direct/nativeHttp';
import { Pictures } from '../plugins';
import { tr } from '../i18n';

/**
 * Images d'un serveur local en http (Jellyfin, Plex, Emby sur le Wi-Fi).
 *
 * L'app tourne en https://localhost : la WebView Android peut refuser ou « mettre à niveau » en https
 * les images http (contenu mixte), alors que le serveur local ne parle que http. Dans ce cas, l'image est
 * téléchargée par la couche native (pas soumise à cette règle) puis affichée depuis la mémoire.
 * Dès qu'une image d'un serveur échoue, ce serveur passe directement par ce chemin.
 */

const cache = new Map<string, Promise<string>>();
const viaNative = new Set<string>();
const MAX_CACHE = 400;
let active = 0;
const queue: (() => void)[] = [];

/** En-têtes d'authentification par serveur (images protégées, ex. Komga) */
const authByOrigin = new Map<string, Record<string, string>>();

export function registerImageAuth(baseUrl: string, headers: Record<string, string>): void {
  authByOrigin.set(origin(baseUrl), headers);
  if (stored()) void Pictures.auth({ origin: origin(baseUrl), headers }).catch(() => {});
}

const stored = () => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Pictures');

/** Adresse à afficher : la réserve d'images de l'appareil (affichage immédiat la fois suivante), sinon l'adresse d'origine */
export function pictureUrl(url: string): string {
  return stored() && /^https?:\/\//i.test(url) && !url.startsWith(`${location.origin}/`) ? `${location.origin}/_umh_img?u=${encodeURIComponent(url)}` : url;
}

export function authFor(url: string): Record<string, string> | undefined {
  return authByOrigin.get(origin(url));
}

export function canProxyImage(url?: string): boolean {
  if (!url || url.startsWith('blob:') || url.startsWith('data:')) return false;
  if (authFor(url)) return true;
  return Capacitor.isNativePlatform() && location.protocol === 'https:' && /^http:\/\//i.test(url);
}

function origin(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return url;
  }
}

/** Ce serveur a déjà échoué en direct : passer tout de suite par le natif */
export function preferNative(url?: string): boolean {
  return canProxyImage(url) && (viaNative.has(origin(url!)) || !!authFor(url!));
}

async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= 6) await new Promise<void>((r) => queue.push(r));
  active++;
  try {
    return await fn();
  } finally {
    active--;
    queue.shift()?.();
  }
}

/** Télécharge l'image par la couche native et renvoie une URL blob: affichable. */
export function proxyImage(url: string): Promise<string> {
  viaNative.add(origin(url));
  const hit = cache.get(url);
  if (hit) return hit;
  const p = slot(async () => {
    const headers = authFor(url);
    if (!Capacitor.isNativePlatform()) {
      // Navigateur (développement) : simple fetch avec les en-têtes
      const res = await fetch(url, { headers });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return URL.createObjectURL(await res.blob());
    }
    const r = await nativeHttp({ url, method: 'GET', headers, responseType: 'blob', connectTimeout: 15000, readTimeout: 20000 });
    if (r.status < 200 || r.status >= 300) throw new Error(`HTTP ${r.status}`);
    const type = String(r.headers?.['Content-Type'] ?? r.headers?.['content-type'] ?? 'image/jpeg');
    if (typeof r.data !== 'string') throw new Error(tr("réponse vide"));
    const bin = atob(r.data.replace(/^data:[^,]*,/, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return URL.createObjectURL(new Blob([bytes], { type }));
  });
  cache.set(url, p);
  p.catch(() => cache.delete(url));
  if (cache.size > MAX_CACHE) {
    const first = cache.keys().next().value as string;
    const old = cache.get(first);
    cache.delete(first);
    void old?.then((u) => URL.revokeObjectURL(u)).catch(() => {});
  }
  return p;
}

/**
 * Pour les <img> et fonds hors du composant Img : renvoie l'URL directe, ou sa copie locale si besoin.
 * `keep` à false pour les pages de BD : trop lourdes, elles chasseraient les affiches de la réserve.
 */
export function useImageSrc(url?: string, keep = true): string | undefined {
  const at = url && keep ? pictureUrl(url) : url;
  const [src, setSrc] = useState(at);
  useEffect(() => {
    let alive = true;
    setSrc(at);
    if (url && at !== url) {
      const probe = new Image();
      probe.onerror = () => void (canProxyImage(url) ? proxyImage(url) : Promise.resolve(url)).then((u) => alive && setSrc(u), () => alive && setSrc(url));
      probe.src = at!;
    } else if (url && canProxyImage(url)) {
      const tryNative = () => proxyImage(url).then((u) => alive && setSrc(u)).catch(() => {});
      if (preferNative(url)) {
        setSrc(undefined);
        // En cas d'échec, rendre l'URL directe pour que l'<img> signale l'erreur (sinon chargement sans fin)
        void proxyImage(url).then((u) => alive && setSrc(u), () => alive && setSrc(url));
      } else {
        const probe = new Image();
        probe.onerror = () => void tryNative();
        probe.src = url;
      }
    }
    return () => {
      alive = false;
    };
  }, [url, at]);
  return src;
}
