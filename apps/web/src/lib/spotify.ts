import { httpText } from '../direct/http';
import { createStore, settingsStore } from './store';
import { openExternal } from './external';
import { tr } from '../i18n';

/**
 * Spotify : ta bibliothèque (playlists, albums, podcasts) affichée ici, lecture dans l'app Spotify (Spotify ne
 * permet pas de lire sa musique dans une autre app). Connexion officielle sans mot de passe (OAuth PKCE) avec
 * l'application gratuite que l'utilisateur crée lui-même : seul son Client ID est nécessaire, pas de secret.
 */
export const SPOTIFY_REDIRECT = 'mediahub://spotify';
const SCOPES = 'playlist-read-private playlist-read-collaborative user-library-read user-read-playback-state user-modify-playback-state';

interface Auth { token: string; refresh: string; expires: number; clientId: string }
export const spotifyAuth = createStore<Auth | null>('umh_spotify', null, false);
/** Connexion en cours : gardée sur le disque, Android peut fermer l'app pendant le passage par le navigateur */
const pending = createStore<{ verifier: string; state: string } | null>('umh_spotify_login', null, false);

export type SpotifyKind = 'playlist' | 'album' | 'show';
export interface SpotifyEntry { id: string; uri: string; url: string; title: string; sub: string; image?: string }

const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => b64(crypto.getRandomValues(new Uint8Array(48)));
export const challengeOf = async (v: string) => b64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v))));

export async function spotifyLogin(): Promise<void> {
  const clientId = settingsStore.get().spotifyClientId.trim();
  if (!clientId) throw new Error(tr("Colle d'abord ton Client ID Spotify"));
  const verifier = random();
  const state = random().slice(0, 24);
  pending.set({ verifier, state });
  openExternal(`https://accounts.spotify.com/authorize?${new URLSearchParams({ client_id: clientId, response_type: 'code', redirect_uri: SPOTIFY_REDIRECT, scope: SCOPES, state, code_challenge_method: 'S256', code_challenge: await challengeOf(verifier) })}`);
}

async function token(body: Record<string, string>): Promise<void> {
  const clientId = body.client_id;
  const r = await httpText('https://accounts.spotify.com/api/token', { method: 'POST', rawBody: new URLSearchParams(body).toString(), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeoutMs: 20000 });
  if (r.status === 400 || r.status === 401) {
    spotifyAuth.set(null);
    throw new Error(tr("Spotify : connexion expirée, reconnecte-toi"));
  }
  if (!r.ok) throw new Error(tr("Spotify : erreur HTTP {0}", [r.status]));
  const t = JSON.parse(r.text) as { access_token: string; refresh_token?: string; expires_in: number };
  spotifyAuth.set((a) => ({ token: t.access_token, refresh: t.refresh_token ?? a?.refresh ?? '', expires: Date.now() + (t.expires_in - 60) * 1000, clientId }));
}

/** Retour du navigateur : mediahub://spotify?code=…&state=… */
export async function finishSpotifyLogin(p: { code: string; state: string; error: string }): Promise<void> {
  const w = pending.get();
  if (!w || w.state !== p.state) throw new Error(tr("Connexion Spotify à recommencer"));
  pending.set(null);
  if (p.error || !p.code) throw new Error(tr("Connexion Spotify annulée"));
  await token({ grant_type: 'authorization_code', code: p.code, redirect_uri: SPOTIFY_REDIRECT, client_id: settingsStore.get().spotifyClientId.trim(), code_verifier: w.verifier });
}

export const spotifyLogout = () => spotifyAuth.set(null);

let refreshing: Promise<void> | null = null;
async function call(path: string, method = 'GET', body?: unknown): Promise<{ status: number; text: string }> {
  const a = spotifyAuth.get();
  if (!a) throw new Error(tr("Spotify : connexion expirée, reconnecte-toi"));
  // Le jeton de renouvellement ne sert qu'une fois : un seul renouvellement à la fois
  if (Date.now() > a.expires) await (refreshing ??= token({ grant_type: 'refresh_token', refresh_token: a.refresh, client_id: a.clientId }).finally(() => (refreshing = null)));
  const r = await httpText(path.startsWith('http') ? path : `https://api.spotify.com/v1${path}`, { method, body, headers: { Authorization: `Bearer ${spotifyAuth.get()?.token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, timeoutMs: 20000 });
  if (r.status === 401) {
    spotifyAuth.set(null);
    throw new Error(tr("Spotify : connexion expirée, reconnecte-toi"));
  }
  if (r.status === 403 && method === 'GET') throw new Error(tr("Spotify refuse l'accès : ton compte doit être autorisé dans ton application Spotify"));
  if (!r.ok && method === 'GET') throw new Error(tr("Spotify : erreur HTTP {0}", [r.status]));
  return r;
}

interface Raw { id: string; uri: string; name: string; external_urls?: { spotify?: string }; images?: { url: string; width?: number | null }[] | null; owner?: { display_name?: string }; artists?: { name: string }[]; publisher?: string }

export function toEntry(r: Raw): SpotifyEntry {
  const img = [...(r.images ?? [])].sort((a, b) => (a.width ?? 640) - (b.width ?? 640)).find((i) => (i.width ?? 640) >= 200) ?? r.images?.[0];
  return { id: r.id, uri: r.uri, url: r.external_urls?.spotify ?? `https://open.spotify.com/${r.uri.split(':').slice(1).join('/')}`, title: r.name, sub: r.artists?.map((a) => a.name).join(', ') ?? r.publisher ?? r.owner?.display_name ?? '', image: img?.url };
}

export async function spotifyLibrary(kind: SpotifyKind): Promise<SpotifyEntry[]> {
  const out: SpotifyEntry[] = [];
  let next: string | null = `/me/${kind}s?limit=50`;
  for (let i = 0; next && i < 10; i++) {
    const j = JSON.parse((await call(next)).text) as { items: ((Raw & Partial<Record<SpotifyKind, Raw>>) | null)[]; next: string | null };
    for (const x of j.items) {
      const r = kind === 'playlist' ? x : x?.[kind];
      if (r?.uri) out.push(toEntry(r));
    }
    next = j.next;
  }
  return out;
}

/**
 * Lance la lecture sur l'appareil Spotify déjà actif (compte Premium) ; sinon ouvre l'app Spotify au bon endroit.
 * Renvoie le nom de l'appareil qui joue, ou null si l'app a été ouverte.
 */
export async function playOnSpotify(e: SpotifyEntry): Promise<string | null> {
  try {
    const d = (JSON.parse((await call('/me/player/devices')).text) as { devices?: { id: string | null; name: string; is_active: boolean; is_restricted: boolean }[] }).devices?.find((x) => x.is_active && x.id && !x.is_restricted);
    if (d) {
      const r = await call(`/me/player/play?device_id=${encodeURIComponent(d.id!)}`, 'PUT', { context_uri: e.uri });
      if (r.status >= 200 && r.status < 300) return d.name;
    }
  } catch {
    /* on ouvre simplement l'app */
  }
  openExternal(e.url);
  return null;
}
