import { BACKUP_KEYS, createStore } from './store';
import { pkey } from './profiles';
import { loadSources, saveSources, encryptText, decryptText, type DirectSource } from '../direct/vault';
import { basicHeader, httpText } from '../direct/http';
import { tr } from '../i18n';

/**
 * Sauvegarde chiffrée : réglages, historique, Ma liste (et les sources si demandé), chiffrés avec un mot de passe
 * (PBKDF2-SHA256 + AES-GCM). Le fichier peut aller dans Téléchargements ou sur un dossier WebDAV (Nextcloud, NAS…),
 * à la main ou automatiquement une fois par semaine. Sans le mot de passe, le fichier est illisible.
 */

const ITER = 250_000;
export const WEEK = 7 * 86400_000;
export const REMOTE_NAME = 'mediahub-backup.umhb';

export interface BackupConfig {
  url: string;
  user: string;
  /** Mot de passe WebDAV et mot de passe de chiffrement, eux-mêmes chiffrés avec la clé de l'appareil */
  pass: string;
  secret: string;
  auto: boolean;
  withSources: boolean;
  lastAt?: string;
  lastError?: string;
  /** Historique et listes partagés entre appareils par ce même dossier */
  sync?: boolean;
  syncAt?: string;
  syncError?: string;
}

export const backupStore = createStore<BackupConfig>('umh_backup', { url: '', user: '', pass: '', secret: '', auto: false, withSources: true });

function b64(b: ArrayBuffer | Uint8Array): string {
  const u = new Uint8Array(b);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}
const unb64 = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function keyFrom(password: string, salt: Uint8Array<ArrayBuffer>, iter: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function encryptBackup(plain: string, password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await keyFrom(password, salt, ITER);
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(plain));
  return JSON.stringify({ app: 'universal-media-hub', enc: 'pbkdf2-aes-gcm', v: 1, iter: ITER, salt: b64(salt), iv: b64(iv), data: b64(data) });
}

export function isEncrypted(o: Record<string, unknown>): boolean {
  return o.enc === 'pbkdf2-aes-gcm';
}

export async function decryptBackup(o: Record<string, unknown>, password: string): Promise<Record<string, unknown>> {
  try {
    const key = await keyFrom(password, unb64(o.salt as string), (o.iter as number) || ITER);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(o.iv as string) }, key, unb64(o.data as string));
    return JSON.parse(new TextDecoder().decode(plain)) as Record<string, unknown>;
  } catch {
    throw new Error(tr("Mot de passe incorrect ou fichier abîmé"));
  }
}

export async function buildBackup(withSources: boolean): Promise<Record<string, unknown>> {
  const data: Record<string, unknown> = { app: 'universal-media-hub', version: 1, exportedAt: new Date().toISOString() };
  for (const k of BACKUP_KEYS) {
    const v = localStorage.getItem(pkey(k));
    if (v) data[k] = JSON.parse(v);
  }
  if (withSources) data.sources = await loadSources();
  return data;
}

/** Applique une sauvegarde déchiffrée (l'app doit ensuite redémarrer) */
export async function applyBackup(data: Record<string, unknown>): Promise<void> {
  if (data.app !== 'universal-media-hub') throw new Error(tr("Ce fichier n'est pas une sauvegarde Media Hub"));
  for (const k of BACKUP_KEYS) if (data[k] !== undefined) localStorage.setItem(pkey(k), JSON.stringify(data[k]));
  if (Array.isArray(data.sources)) {
    const cur = await loadSources();
    const incoming = data.sources as DirectSource[];
    await saveSources([...cur.filter((c) => !incoming.some((i) => i.id === c.id)), ...incoming]);
  }
}

/* ------------------------------------------------------------------ WebDAV */

function remoteUrl(base: string): string {
  return `${base.replace(/\/+$/, '')}/${REMOTE_NAME}`;
}

export async function creds(c: BackupConfig): Promise<{ auth?: string; secret: string }> {
  const pass = c.pass ? await decryptText(c.pass) : '';
  const secret = c.secret ? await decryptText(c.secret) : '';
  return { auth: c.user ? `${c.user}:${pass}` : undefined, secret };
}

export async function saveBackupConfig(patch: Partial<BackupConfig> & { plainPass?: string; plainSecret?: string }): Promise<void> {
  const { plainPass, plainSecret, ...rest } = patch;
  const next: Partial<BackupConfig> = { ...rest };
  if (plainPass !== undefined) next.pass = plainPass ? await encryptText(plainPass) : '';
  if (plainSecret !== undefined) next.secret = plainSecret ? await encryptText(plainSecret) : '';
  backupStore.set((c) => ({ ...c, ...next }));
}

/** Requête d'envoi prête (contenu déjà chiffré) : utilisée tout de suite, ou plus tard app fermée */
export async function prepareBackup(): Promise<{ url: string; headers: Record<string, string>; body: string }> {
  const c = backupStore.get();
  if (!c.url) throw new Error(tr("Indique l'adresse du dossier WebDAV"));
  const { auth, secret } = await creds(c);
  if (!secret) throw new Error(tr("Choisis un mot de passe de chiffrement"));
  const body = await encryptBackup(JSON.stringify(await buildBackup(c.withSources)), secret);
  return { url: remoteUrl(c.url), headers: { 'Content-Type': 'application/octet-stream', ...(auth ? { Authorization: basicHeader(auth) } : {}) }, body };
}

/** Envoie la sauvegarde chiffrée sur le dossier WebDAV */
export async function uploadBackup(): Promise<void> {
  const { url, headers, body } = await prepareBackup();
  try {
    const r = await httpText(url, { method: 'PUT', rawBody: body, headers, timeoutMs: 30000 });
    if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? tr("Identifiants WebDAV refusés ({0})", [r.status]) : r.status === 404 || r.status === 409 ? tr("Dossier WebDAV introuvable ({0})", [r.status]) : tr("Erreur WebDAV {0}", [r.status]));
    backupStore.set((x) => ({ ...x, lastAt: new Date().toISOString(), lastError: undefined }));
  } catch (e) {
    backupStore.set((x) => ({ ...x, lastError: (e as Error).message }));
    throw e;
  }
}

/** Récupère et applique la sauvegarde du dossier WebDAV */
export async function restoreFromWebdav(password?: string): Promise<void> {
  const c = backupStore.get();
  if (!c.url) throw new Error(tr("Indique l'adresse du dossier WebDAV"));
  const { auth, secret } = await creds(c);
  const r = await httpText(remoteUrl(c.url), { auth, timeoutMs: 30000 });
  if (r.status === 404) throw new Error(tr("Aucune sauvegarde dans ce dossier"));
  if (!r.ok) throw new Error(tr("Erreur WebDAV {0}", [r.status]));
  const o = JSON.parse(r.text) as Record<string, unknown>;
  await applyBackup(isEncrypted(o) ? await decryptBackup(o, password || secret) : o);
}

/** Au lancement : sauvegarde automatique si la dernière date de plus d'une semaine */
export function maybeAutoBackup(): void {
  const c = backupStore.get();
  if (!c.auto || !c.url || !c.secret) return;
  if (c.lastAt && Date.now() - Date.parse(c.lastAt) < WEEK) return;
  window.setTimeout(() => void uploadBackup().catch(() => {}), 15000);
}
