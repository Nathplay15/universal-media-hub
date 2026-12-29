import { CapacitorHttp, type HttpOptions, type HttpResponse } from '@capacitor/core';

/** En-tête qui ouvre un compte (jeton, cookie, mot de passe) : même liste que Hop.java */
export const isSecret = (h: string): boolean => /auth|token|cookie|key|secret|session/i.test(h);

/** Même machine, sans perdre le chiffrement : http vers https est permis, l'inverse non */
export const sameServer = (from: URL, to: URL): boolean => from.hostname.toLowerCase() === to.hostname.toLowerCase() && !(from.protocol === 'https:' && to.protocol !== 'https:');

/**
 * Requête par la pile d'Android. Avec des identifiants, les redirections sont suivies ici, une par une :
 * Android renverrait sinon les jetons au nouveau site, quel qu'il soit.
 */
export async function nativeHttp(o: HttpOptions): Promise<HttpResponse> {
  const body = o.data !== undefined && o.data !== null;
  if (!body && !Object.keys(o.headers ?? {}).some(isSecret)) return CapacitorHttp.request(o);
  const first = new URL(o.url);
  let req: HttpOptions = { ...o, disableRedirects: true };
  for (let hop = 0; ; hop++) {
    const r = await CapacitorHttp.request(req);
    const to = r.headers?.Location ?? r.headers?.location;
    if (![301, 302, 303, 307, 308].includes(r.status) || !to || hop >= 6) return r;
    const at = new URL(req.url);
    const next = new URL(to, at);
    if (!/^https?:$/.test(next.protocol)) return r;
    const same = sameServer(first, next);
    const upgrade = same && at.protocol === 'http:' && next.protocol === 'https:';
    const method = (req.method ?? 'GET').toUpperCase();
    const headers = Object.fromEntries(Object.entries(req.headers ?? {}).filter(([k]) => same || !isSecret(k)));
    if (method === 'GET' || method === 'HEAD') req = { ...req, url: next.href, headers };
    // Le contenu envoyé (mot de passe d'une connexion…) reste lui aussi sur son serveur
    else if (upgrade || (same && (r.status === 307 || r.status === 308))) req = { ...req, url: next.href, headers };
    else if (r.status === 307 || r.status === 308) return r;
    else req = { ...req, url: next.href, headers: Object.fromEntries(Object.entries(headers).filter(([k]) => !/^content-/i.test(k))), method: 'GET', data: undefined, dataType: undefined };
  }
}
