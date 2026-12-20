import { Capacitor, CapacitorHttp } from '@capacitor/core';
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
  if (opts.auth) headers['Authorization'] = 'Basic ' + btoa(unescape(encodeURIComponent(opts.auth)));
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

  if (Capacitor.isNativePlatform()) {
    try {
      const r = await CapacitorHttp.request({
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
