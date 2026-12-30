import { pkey } from '../lib/profiles';
export type DirectSourceType =
  | 'jellyfin'
  | 'emby'
  | 'plex'
  | 'kodi'
  | 'subsonic'
  | 'iptv'
  | 'podcast'
  | 'stremio'
  | 'links'
  | 'webdav'
  | 'smb'
  | 'ftp'
  | 'sftp'
  | 'dlna'
  | 'device'
  | 'phonemusic'
  | 'jellyseerr'
  | 'audiobookshelf'
  | 'kavita'
  | 'komga'
  | 'opds'
  | 'radio'
  | 'sonarr'
  | 'radarr'
  | 'lidarr'
  | 'readarr'
  | 'qbittorrent'
  | 'sabnzbd'
  | 'romm'
  | 'immich';

export interface DirectSource {
  id: string;
  type: DirectSourceType;
  name: string;
  enabled: boolean;
  baseUrl?: string;
  host?: string;
  port?: number;
  domain?: string;
  share?: string;
  path?: string;
  username?: string;
  password?: string;
  token?: string;
  /** Liste d'URLs (flux podcasts, addons Stremio, liens directs…) */
  urls?: string[];
  /** Guide des programmes XMLTV (IPTV) */
  epgUrl?: string;
  /** Couleur/ordre/options diverses */
  options?: Record<string, unknown>;
}

const SRC_KEY = pkey('umh_direct_sources');
const KEY_KEY = 'umh_device_key';

async function deviceKey(): Promise<CryptoKey> {
  const existing = localStorage.getItem(KEY_KEY);
  if (existing) {
    const raw = Uint8Array.from(atob(existing), (c) => c.charCodeAt(0));
    return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  }
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', key));
  let bin = '';
  raw.forEach((b) => (bin += String.fromCharCode(b)));
  localStorage.setItem(KEY_KEY, btoa(bin));
  return key;
}

export async function encryptText(s: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deviceKey();
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(s)));
  const toB64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
  return `${toB64(iv)}:${toB64(ct)}`;
}

export async function decryptText(s: string): Promise<string> {
  const [ivB64, ctB64] = s.split(':');
  const iv = Uint8Array.from(atob(ivB64), (c) => c.charCodeAt(0));
  const ct = Uint8Array.from(atob(ctB64), (c) => c.charCodeAt(0));
  const key = await deviceKey();
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct);
  return new TextDecoder().decode(plain);
}

interface StoredSource {
  config: DirectSource;
  secrets: Record<string, string>;
}

export async function loadSources(key = SRC_KEY): Promise<DirectSource[]> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const arr = JSON.parse(raw) as StoredSource[];
    const out: DirectSource[] = [];
    for (const e of arr) {
      const s = { ...e.config };
      for (const [k, v] of Object.entries(e.secrets ?? {})) {
        try {
          (s as unknown as Record<string, string>)[k] = await decryptText(v);
        } catch {
          /* secret illisible (clé d'appareil changée) : à ressaisir */
        }
      }
      out.push(s);
    }
    return out;
  } catch {
    return [];
  }
}

/** Sources prêtes à ranger (secrets chiffrés avec la clé de cet appareil) */
export async function packSources(list: DirectSource[]): Promise<string> {
  const stored: StoredSource[] = [];
  for (const s of list) {
    const secrets: Record<string, string> = {};
    const copy = { ...s };
    for (const f of ['token', 'password'] as const) {
      const v = s[f];
      if (v) {
        secrets[f] = await encryptText(v);
        (copy as unknown as Record<string, string>)[f] = '';
      }
    }
    stored.push({ config: copy, secrets });
  }
  return JSON.stringify(stored);
}

export async function saveSources(list: DirectSource[]): Promise<void> {
  localStorage.setItem(SRC_KEY, await packSources(list));
  cachedSources = null;
}

let cachedSources: Promise<DirectSource[]> | null = null;

/** Version mémorisée de loadSources (le déchiffrement coûte cher). */
export function loadSourcesCached(): Promise<DirectSource[]> {
  if (!cachedSources) cachedSources = loadSources();
  return cachedSources;
}
