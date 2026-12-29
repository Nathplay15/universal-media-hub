import { createStore, setSetting, settingsStore } from './store';
import { isKids, listProfiles } from './profiles';
import { encryptText, decryptText } from '../direct/vault';
import { deviceId, deviceName } from '../direct/caps';
import { httpText } from '../direct/http';
import { applyPayload, buildPayload, type SyncPayload } from './deviceSync';
import { toast } from '../ui/toast';
import { tr } from '../i18n';

/**
 * Liaison chiffrée téléphone ↔ TV, par-dessus le petit serveur Wi-Fi de la télécommande.
 *
 * - Première fois : échange de clés (ECDH P-256) ; les deux écrans affichent le même code à 6 chiffres. Rien
 *   n'est envoyé avant l'accord donné sur la TV, et tout ce qui passe sur le réseau est chiffré (AES-GCM).
 * - Ensuite : la clé est gardée des deux côtés ; l'historique, Ma liste, les notes et les moments se
 *   synchronisent au lancement de l'app du téléphone.
 *
 * Le téléphone envoie par POST (en morceaux) et lit la réponse dans GET /info, que la TV met à jour.
 */

/* ------------------------------------------------------------ Chiffrement */

const enc = new TextEncoder();
export function b64u(b: ArrayBuffer | Uint8Array): string {
  const u = new Uint8Array(b);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export const unb64u = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export interface KeyPair {
  pub: string;
  priv: CryptoKey;
}
export async function newKeyPair(): Promise<KeyPair> {
  const k = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  return { pub: b64u(await crypto.subtle.exportKey('raw', k.publicKey)), priv: k.privateKey };
}

/** Clé commune et code à comparer sur les deux écrans */
export async function agree(mine: KeyPair, other: string, tvPub: string, phonePub: string): Promise<{ key: string; code: string }> {
  const pub = await crypto.subtle.importKey('raw', unb64u(other), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, mine.priv, 256));
  const ctx = enc.encode(`mediahub-sync|${tvPub}|${phonePub}`);
  const seed = new Uint8Array(bits.length + ctx.length);
  seed.set(bits);
  seed.set(ctx, bits.length);
  const key = new Uint8Array(await crypto.subtle.digest('SHA-256', seed));
  const h = new DataView(await crypto.subtle.digest('SHA-256', enc.encode(`code|${b64u(key)}|${tvPub}|${phonePub}`)));
  return { key: b64u(key), code: String(h.getUint32(0) % 1_000_000).padStart(6, '0') };
}

/** `way` (sens du message) est authentifié : une réponse de la TV ne peut pas être rejouée comme un envoi */
export async function seal(key: string, way: string, data: unknown): Promise<string> {
  const k = await crypto.subtle.importKey('raw', unb64u(key), 'AES-GCM', false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(way) }, k, enc.encode(JSON.stringify(data))));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv);
  out.set(ct, 12);
  return b64u(out);
}
export async function open<T>(key: string, way: string, msg: string): Promise<T> {
  const k = await crypto.subtle.importKey('raw', unb64u(key), 'AES-GCM', false, ['decrypt']);
  const b = unb64u(msg);
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12), additionalData: enc.encode(way) }, k, b.subarray(12)))) as T;
}

const code6 = (c: string) => `${c.slice(0, 3)} ${c.slice(3)}`;

/* --------------------------------------------------------------------- TV */

/** État publié dans /info pour le téléphone */
export interface SyncInfo {
  sid: string;
  st: 'wait' | 'ok' | 'no' | 'done' | 'err';
  /** Réponse chiffrée (historique de la TV) */
  d?: string;
}
let published: SyncInfo | null = null;
let publish: () => void = () => {};
let clearTimer = 0;
function setInfo(i: SyncInfo | null): void {
  published = i;
  publish();
  window.clearTimeout(clearTimer);
  if (i) clearTimer = window.setTimeout(() => setInfo(null), 3 * 60_000);
}

let tvKeys: KeyPair | null = null;
/** Prépare la TV (clé publique dans /info) ; `onChange` republie /info */
export async function initTvLink(onChange: () => void): Promise<void> {
  publish = onChange;
  tvKeys ??= await newKeyPair().catch(() => null);
}
/** `ph` : cette version comprend les codes de profil protégés */
export const tvLinkInfo = (): { pk?: string; ph?: 1; sync?: SyncInfo } => ({ pk: tvKeys?.pub, ph: 1, sync: published ?? undefined });

/** Demande affichée sur la TV : un téléphone veut envoyer ses profils */
export interface SyncAsk {
  name: string;
  code: string;
  answer: (ok: boolean) => void;
}
let ask: SyncAsk | null = null;
const askSubs = new Set<() => void>();
export const syncAsk = {
  get: () => ask,
  subscribe: (f: () => void) => {
    askSubs.add(f);
    return () => askSubs.delete(f);
  },
};
function setAsk(a: SyncAsk | null): void {
  ask = a;
  askSubs.forEach((f) => f());
}

/** Téléphones acceptés sur cette TV : clé chiffrée avec celle de l'appareil, date du dernier envoi (anti-rejeu) */
const peers = createStore<Record<string, { name: string; key: string; at: number }>>('umh_sync_peers', {}, false);

interface Session {
  dev: string;
  name: string;
  key: string;
  parts: string[];
}
const sessions = new Map<string, Session>();
/** ~20 Mo : bien au-delà d'un historique réel, évite de remplir la mémoire */
const MAX_PARTS = 420;

/** Commande « sync » reçue par la TV */
export async function handleSyncCommand(f: Record<string, string>): Promise<void> {
  const sid = f.sid ?? '';
  const dev = f.dev ?? '';
  if (!/^[\w-]{8,64}$/.test(sid) || !dev) return;
  if (f.step === 'hello') {
    if (!tvKeys || !f.pk || ask) return setInfo({ sid, st: 'no' });
    // Un profil enfant ne peut pas accepter les comptes d'un autre appareil
    if (isKids) return setInfo({ sid, st: 'no' });
    const { key, code } = await agree(tvKeys, f.pk, tvKeys.pub, f.pk);
    const name = (f.name || tr("Téléphone")).slice(0, 40);
    setInfo({ sid, st: 'wait' });
    const timer = window.setTimeout(() => ask?.answer(false), 2 * 60_000);
    setAsk({
      name,
      code: code6(code),
      answer: (ok) => {
        window.clearTimeout(timer);
        setAsk(null);
        if (ok) sessions.set(sid, { dev, name, key, parts: [] });
        setInfo({ sid, st: ok ? 'ok' : 'no' });
      },
    });
    return;
  }
  if (f.step !== 'data') return;
  let s = sessions.get(sid);
  if (!s) {
    // Téléphone déjà accepté : pas de nouvelle demande
    const p = peers.get()[dev];
    if (!p) return setInfo({ sid, st: 'no' });
    s = { dev, name: p.name, key: await decryptText(p.key), parts: [] };
    sessions.set(sid, s);
  }
  const i = Number(f.i);
  const n = Number(f.n);
  if (!(n > 0 && n <= MAX_PARTS && i >= 0 && i < n)) return;
  s.parts[i] = f.d ?? '';
  if (s.parts.filter((x) => x !== undefined).length < n) return;
  sessions.delete(sid);
  try {
    const pl = await open<SyncPayload>(s.key, 'phone', s.parts.join(''));
    const known = peers.get()[dev];
    if (known && pl.at <= known.at) throw new Error('replay');
    const writes = await applyPayload(pl);
    const key = await encryptText(s.key);
    peers.set((x) => ({ ...x, [dev]: { name: s.name, key, at: pl.at } }));
    // En retour : l'historique de la TV, pour que les deux appareils aient la même chose
    setInfo({ sid, st: 'done', d: await seal(s.key, 'tv', await buildPayload(false)) });
    if (writes.length) {
      toast(tr("Profils reçus de {0}, redémarrage…", [s.name]), 'ok', undefined, 6000);
      // Laisse au téléphone le temps de lire la réponse, puis écrit juste avant de redémarrer
      window.setTimeout(() => {
        for (const [k, v] of writes) localStorage.setItem(k, v);
        location.reload();
      }, 6000);
    }
  } catch {
    setInfo({ sid, st: 'err' });
  }
}

/* -------------------------------------------------------------- Téléphone */

/** Clé partagée avec la TV (chiffrée avec celle de l'appareil) */
export const linkStore = createStore<{ tv: string; key: string; at: number }>('umh_sync_link', { tv: '', key: '', at: 0 });

const CHUNK = 45_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const newSid = () => b64u(crypto.getRandomValues(new Uint8Array(12)));

async function post(url: string, fields: Record<string, string>): Promise<void> {
  const r = await httpText(url, { method: 'POST', rawBody: new URLSearchParams({ cmd: 'sync', ...fields }).toString(), headers: { 'Content-Type': 'text/plain; charset=utf-8' }, timeoutMs: 8000 }).catch(() => null);
  if (!r || r.status !== 200) throw new Error(tr("TV injoignable : vérifie que l'app est ouverte et sur le même Wi-Fi"));
}
async function info(url: string): Promise<{ pk?: string; ph?: 1; sync?: SyncInfo }> {
  const u = new URL(url);
  const r = await httpText(`${u.origin}/info${u.search}`, { timeoutMs: 8000 }).catch(() => null);
  if (!r || r.status !== 200) throw new Error(tr("TV injoignable : vérifie que l'app est ouverte et sur le même Wi-Fi"));
  return JSON.parse(r.text) as { pk?: string; ph?: 1; sync?: SyncInfo };
}

/** Attend un état de la TV pour cette session */
async function waitFor(url: string, sid: string, states: SyncInfo['st'][], ms: number, signal?: AbortSignal): Promise<SyncInfo> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (signal?.aborted) throw new Error(tr("Annulé"));
    const s = (await info(url)).sync;
    if (s?.sid === sid) {
      if (states.includes(s.st)) return s;
      if (s.st === 'no') throw new Error(tr("Refusé sur la TV"));
      if (s.st === 'err') throw new Error(tr("La TV n'a pas pu lire les données : recommence"));
    }
    await sleep(700);
  }
  throw new Error(tr("Pas de réponse de la TV"));
}

async function sendData(url: string, sid: string, key: string, full: boolean, signal?: AbortSignal): Promise<void> {
  const msg = await seal(key, 'phone', await buildPayload(full));
  const n = Math.ceil(msg.length / CHUNK);
  if (n > MAX_PARTS) throw new Error(tr("Trop de données à envoyer"));
  for (let i = 0; i < n; i++) {
    if (signal?.aborted) throw new Error(tr("Annulé"));
    await post(url, { step: 'data', sid, dev: deviceId(), i: String(i), n: String(n), d: msg.slice(i * CHUNK, (i + 1) * CHUNK) });
  }
  const done = await waitFor(url, sid, ['done'], 30_000, signal);
  if (done.d) await applyPayload(await open<SyncPayload>(key, 'tv', done.d));
  linkStore.set({ tv: new URL(url).host, key: await encryptText(key), at: Date.now() });
}

/** Envoi complet (profils, comptes, réglages, historique) : code à comparer, accord demandé sur la TV */
export async function sendEverything(onCode: (code: string) => void, signal: AbortSignal): Promise<void> {
  const url = settingsStore.get().tvAddress;
  if (!url) throw new Error(tr("Ajoute d'abord ta TV dans Réglages → Ma TV"));
  const { pk, ph } = await info(url);
  // Une TV plus ancienne ne saurait pas vérifier les codes des profils : ils ne s'ouvriraient plus
  if (!pk || (!ph && (listProfiles().some((p) => p.pin) || settingsStore.get().parentalPin))) throw new Error(tr("Mets à jour l'app de la TV pour utiliser cette fonction"));
  const kp = await newKeyPair();
  const { key, code } = await agree(kp, pk, pk, kp.pub);
  const sid = newSid();
  await post(url, { step: 'hello', sid, dev: deviceId(), pk: kp.pub, name: deviceName() });
  onCode(code6(code));
  await waitFor(url, sid, ['ok'], 125_000, signal);
  await sendData(url, sid, key, true, signal);
  setSetting('tvSync', true);
}

export const canSyncTv = (): boolean => !!linkStore.get().key && !!settingsStore.get().tvAddress;

/** Historique, Ma liste, notes et moments, dans les deux sens (TV déjà acceptée) */
export async function syncWithTv(): Promise<void> {
  const url = settingsStore.get().tvAddress;
  const l = linkStore.get();
  if (!url || !l.key) throw new Error(tr("Envoie d'abord tes profils à la TV"));
  await sendData(url, newSid(), await decryptText(l.key), false);
}

/** Au lancement de l'app du téléphone, au plus toutes les 30 min ; sans message si la TV est éteinte */
export function maybeTvSync(): void {
  if (!settingsStore.get().tvSync || !canSyncTv() || Date.now() - linkStore.get().at < 30 * 60_000) return;
  window.setTimeout(() => void syncWithTv().catch(() => {}), 8000);
}
