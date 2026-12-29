import { Capacitor } from '@capacitor/core';
import { nativeHttp } from './nativeHttp';
import { LanFiles } from '../plugins';
import { tr } from '../i18n';

export interface HttpOpts {
  method?: string;
  headers?: Record<string, string>;
  /** Corps JSON (sérialisé automatiquement) */
  body?: unknown;
  /** Corps brut (XML, texte…) */
  rawBody?: string;
  /** "user:pass" en clair : encodé en Basic */
  auth?: string;
  timeoutMs?: number;
}

export interface HttpResult {
  status: number;
  ok: boolean;
  text: string;
  headers: Record<string, string>;
}

/**
 * Messages bruts d'Android ou du navigateur (« timeout », « signal is aborted without reason »…)
 * remplacés par une phrase dans la langue de l'app. Les autres textes sont rendus tels quels.
 */
export function readableError(text: string): string {
  if (/^(java\.[\w.]+: )?((read|connect|connection|the (operation|request)|signal|request)? ?time[d ]*out\b.*|timeout|.*SocketTimeoutException.*|failed to connect to .* after \d+ ?ms.*|(the |this )?(signal is|operation was|user) aborted.*)$/i.test(text.trim())) return tr("Le serveur a mis trop de temps à répondre");
  if (/^(failed to fetch|load failed|networkerror.*|unable to resolve host.*|failed to connect to .*|software caused connection abort|connection reset.*|unexpected end of stream.*|network is unreachable.*)$/i.test(text.trim())) return tr("Serveur injoignable");
  return text;
}

/** « utilisateur:motdepasse » → en-tête Authorization */
export const basicHeader = (userPass: string): string => 'Basic ' + btoa(unescape(encodeURIComponent(userPass)));

/** Hôte + chemin, sans paramètres : pour des messages d'erreur lisibles. */
export function shortUrl(url: string): string {
  try {
    const u = new URL(url);
    const path = u.pathname.length > 40 ? `…${u.pathname.slice(-38)}` : u.pathname;
    return `${u.host}${path}`;
  } catch {
    return redactUrl(url).split('?')[0];
  }
}

/** Version abrégée d'une URL pour les messages d'erreur (masque les jetons). */
export function redactUrl(url: string): string {
  return url.replace(/([?&](?:api_?key|apiKey|X-Plex-Token|token|t|s|p)=)[^&]+/gi, '$1•••');
}

function buildHeaders(opts: HttpOpts): Record<string, string> {
  const headers: Record<string, string> = { ...opts.headers };
  if (opts.auth) headers['Authorization'] = basicHeader(opts.auth);
  if (opts.body !== undefined && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
  return headers;
}

/**
 * Requête texte. Sur Android, passe par la pile HTTP native (CapacitorHttp) : pas de CORS,
 * HTTP en clair accepté, certificats LAN… Repli sur fetch() si le natif échoue.
 */
export async function httpText(url: string, opts: HttpOpts = {}): Promise<HttpResult> {
  const headers = buildHeaders(opts);
  const data = opts.body !== undefined ? JSON.stringify(opts.body) : opts.rawBody;
  const timeout = opts.timeoutMs ?? 20000;

  if (Capacitor.isNativePlatform() && opts.method === 'PROPFIND') {
    try {
      const r = await LanFiles.propfind({ url, headers, body: data ?? '', timeoutMs: timeout });
      return { status: r.status, ok: r.status >= 200 && r.status < 300, text: r.xml, headers: {} };
    } catch {
      throw new Error(tr("Serveur injoignable — {0}", [shortUrl(url)]));
    }
  }
  if (Capacitor.isNativePlatform()) {
    try {
      const r = await nativeHttp({
        url,
        method: opts.method ?? 'GET',
        headers,
        data,
        responseType: 'text',
        connectTimeout: timeout,
        readTimeout: timeout,
      });
      const text = typeof r.data === 'string' ? r.data : JSON.stringify(r.data ?? '');
      return { status: r.status, ok: r.status >= 200 && r.status < 300, text, headers: r.headers ?? {} };
    } catch {
      /* repli sur fetch */
    }
  }

  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, { method: opts.method ?? 'GET', headers, body: data, signal: ctrl.signal });
    const text = await res.text().catch(() => '');
    const h: Record<string, string> = {};
    res.headers.forEach((v, k) => (h[k] = v));
    return { status: res.status, ok: res.ok, text, headers: h };
  } catch (e) {
    const err = e as Error;
    if (err.name === 'AbortError') throw new Error(tr("Délai dépassé ({0} s) — {1}", [Math.round(timeout / 1000), shortUrl(url)]));
    throw new Error(tr("Serveur injoignable — {0}", [shortUrl(url)]));
  } finally {
    clearTimeout(t);
  }
}

/** Fichier binaire (image, livre…) : pile native sur Android (pas de CORS, http en clair), sinon fetch */
export async function httpBlob(url: string, opts: { headers?: Record<string, string>; timeoutMs?: number } = {}): Promise<Blob> {
  const timeout = opts.timeoutMs ?? 30000;
  if (Capacitor.isNativePlatform() && !/^(blob|data):/.test(url)) {
    const r = await nativeHttp({ url, method: 'GET', headers: opts.headers ?? {}, responseType: 'blob', connectTimeout: timeout, readTimeout: timeout });
    if (r.status < 200 || r.status >= 300) throw new Error(`HTTP ${r.status}`);
    if (typeof r.data !== 'string') throw new Error(tr("réponse vide"));
    const type = String(r.headers?.['Content-Type'] ?? r.headers?.['content-type'] ?? 'application/octet-stream');
    const bin = atob(r.data.replace(/^data:[^,]*,/, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type });
  }
  const res = await fetch(url, { headers: opts.headers, signal: timeoutSignal(timeout) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.blob();
}

export async function fetchText(url: string, opts: HttpOpts = {}): Promise<string> {
  const r = await httpText(url, opts);
  if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? tr("Accès refusé (HTTP {0}) — {1}", [r.status, shortUrl(url)]) : tr("Erreur HTTP {0} — {1}", [r.status, shortUrl(url)]));
  return r.text;
}

export async function fetchJson<T>(url: string, opts: HttpOpts = {}): Promise<T> {
  const headers = { Accept: 'application/json', ...opts.headers };
  const text = await fetchText(url, { ...opts, headers });
  if (!text) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(tr("Réponse inattendue du serveur — {0}", [shortUrl(url)]));
  }
}

export function basicAuth(user: string, pass: string): string {
  return `${user}:${pass}`;
}

export function timeoutSignal(ms: number): AbortSignal {
  const ctrl = new AbortController();
  setTimeout(() => ctrl.abort(), ms);
  return ctrl.signal;
}

/** Exécute une promesse avec un délai maximum. */
export function withTimeout<T>(p: Promise<T>, ms: number, label = 'Opération'): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(tr("{0} : délai dépassé", [label]))), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}
