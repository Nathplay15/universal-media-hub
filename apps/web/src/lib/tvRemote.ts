/**
 * Télécommande et « Lire sur la TV » sans Chromecast :
 * - sur la TV, un petit serveur Wi-Fi (plugin Pair, id « remote ») sert une télécommande au navigateur du téléphone
 *   et reçoit des commandes (touches, texte, ouverture d'un titre) ;
 * - sur le téléphone, l'app envoie un titre à la TV, qui le retrouve dans ses propres sources (même serveur).
 */
import { Capacitor } from '@capacitor/core';
import type { MediaItem } from '@umh/types';
import { Pair } from '../plugins';
import { normalizeBaseUrl } from '../direct/caps';
import { httpText } from '../direct/http';
import { cachedItem, getItem, getSources } from '../direct/engine';
import type { DirectSource } from '../direct/vault';
import { back, navigate, routes } from './router';
import { historyStore, settingsStore } from './store';
import { audioCmd, audioStore, playQueue } from '../player/audioStore';
import { remotePageHtml } from './remotePage';
import { handleSyncCommand, initTvLink, tvLinkInfo } from './deviceLink';
import { videoNow } from './nowPlaying';
import { toast } from '../ui/toast';
import { tr } from '../i18n';

/* ------------------------------------------------------------ Côté commun */

/** Même serveur sur deux appareils (les identifiants de source diffèrent d'un appareil à l'autre) */
export function sourceKey(s: Pick<DirectSource, 'type' | 'baseUrl' | 'host' | 'port' | 'share'>): string {
  const where = s.baseUrl ? normalizeBaseUrl(s.baseUrl).toLowerCase() : `${(s.host ?? '').toLowerCase()}:${s.port ?? ''}/${(s.share ?? '').toLowerCase()}`;
  return `${s.type}|${where}`;
}

const CODE_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789';

/** Code de la télécommande (gardé d'un lancement à l'autre pour que l'adresse enregistrée reste valable) */
export function remoteCode(): string {
  const K = 'umh_remote_code';
  let c = localStorage.getItem(K) ?? '';
  if (!/^[a-z0-9]{6,}$/.test(c)) {
    const b = new Uint8Array(6);
    crypto.getRandomValues(b);
    c = Array.from(b, (x) => CODE_CHARS[x % CODE_CHARS.length]).join('');
    localStorage.setItem(K, c);
  }
  return c;
}

/** « 192.168.1.20:8740 » + « k7m2pq » → adresse complète ; accepte aussi l'adresse complète collée */
export function tvUrl(address: string, code: string): string | null {
  const a = address.trim();
  if (!a) return null;
  if (/[?&]k=/.test(a)) return /^https?:\/\//i.test(a) ? a : `http://${a}`;
  const c = code.trim().toLowerCase();
  if (!/^[a-z0-9]{6,}$/.test(c)) return null;
  const base = normalizeBaseUrl(/:\d+/.test(a.replace(/^https?:\/\//i, '')) ? a : `${a}:8740`);
  return `${base}/?k=${c}`;
}

/* ------------------------------------------------------------------ TV */

export interface RemoteState {
  url: string;
  ip: string;
  port: number;
  code: string;
}
let running: RemoteState | null = null;
let starting: Promise<RemoteState | null> | null = null;
const subs = new Set<(s: RemoteState | null) => void>();
export function remoteState(): RemoteState | null {
  return running;
}
export function onRemoteState(f: (s: RemoteState | null) => void): () => void {
  subs.add(f);
  return () => subs.delete(f);
}
const emit = () => subs.forEach((f) => f(running));

function isTvDevice(): boolean {
  return document.documentElement.classList.contains('tv');
}

export function remoteAvailable(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Pair');
}

/** Démarre (ou arrête) le serveur de télécommande selon le réglage ; à appeler au lancement sur TV */
export async function syncRemoteServer(): Promise<RemoteState | null> {
  if (!remoteAvailable() || !isTvDevice()) return null;
  if (!settingsStore.get().phoneRemote) {
    if (running) {
      running = null;
      emit();
      await Pair.stop({ id: 'remote' }).catch(() => {});
    }
    return null;
  }
  if (running) return running;
  if (starting) return starting;
  starting = (async () => {
    try {
      ensureListener();
      await initTvLink(() => void pushInfo());
      const code = remoteCode();
      const r = await Pair.start({ id: 'remote', page: remotePageHtml(tr("ta TV")), done: 'OK', token: code, info: infoJson() });
      running = { url: r.url, ip: r.ip, port: r.port, code: r.token };
      emit();
      return running;
    } catch {
      return null;
    } finally {
      starting = null;
    }
  })();
  return starting;
}

let listening = false;
function ensureListener(): void {
  if (listening) return;
  listening = true;
  void Pair.addListener('submit', ({ id, fields }) => {
    if (id !== 'remote') return;
    handleCommand(fields);
  });
  window.addEventListener('hashchange', () => void pushInfo());
  audioStore.subscribe(() => void pushInfo());
  void loadKeys();
  window.setInterval(() => videoNow.get() && void pushInfo(), 5000);
}

/** Clé de chaque source (serveur identique sur deux appareils), préparée à l'avance : /info se construit sans attendre */
let keys = new Map<string, string>();
async function loadKeys(): Promise<void> {
  keys = new Map((await getSources().catch(() => [])).map((s) => [s.id, sourceKey(s)]));
}

export interface NowOnTv { key: string; id: string; title: string; t: number; audio?: boolean }
function nowOnTv(): NowOnTv | undefined {
  const v = videoNow.get();
  const a = audioStore.get();
  const it = v?.item ?? (a.playing ? a.queue[a.index] : undefined);
  if (!it || it.extra?.trailer) return undefined;
  const at = it.id.indexOf(':');
  const key = keys.get(it.id.slice(0, at));
  if (!key) return undefined;
  const pos = v ? (v.live ? 0 : v.position()) : a.position;
  // Par pas de 5 s : /info n'est pas refait chaque seconde
  return { key, id: it.id.slice(at + 1), title: it.title, t: Math.floor((pos || 0) / 5) * 5, audio: v ? undefined : true };
}

function infoJson(): string {
  const hash = window.location.hash;
  let title = '';
  let sub = '';
  const m = /[#/]play\?ref=([^&]+)/.exec(hash);
  if (m) {
    const it = cachedItem(decodeURIComponent(m[1]));
    if (it) {
      title = it.type === 'episode' && it.seriesTitle ? it.seriesTitle : it.title;
      sub = it.type === 'episode' ? it.title : '';
    }
  } else {
    const a = audioStore.get();
    const cur = a.queue[a.index];
    if (cur && a.playing) {
      title = cur.title;
      sub = cur.artist ?? cur.album ?? '';
    }
  }
  return JSON.stringify({ app: 'mediahub', v: 1, name: tr("Media Hub TV"), title, sub, now: nowOnTv(), ...tvLinkInfo() });
}
let lastInfo = '';
async function pushInfo(): Promise<void> {
  if (!running) return;
  if (!keys.size) await loadKeys();
  const j = infoJson();
  if (j === lastInfo) return;
  lastInfo = j;
  await Pair.setInfo({ id: 'remote', info: j }).catch(() => {});
}

const KEYS: Record<string, string> = {
  up: 'ArrowUp',
  down: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
  ok: 'Enter',
  back: 'GoBack',
  playpause: 'MediaPlayPause',
  rew: 'MediaRewind',
  ffw: 'MediaFastForward',
};

const inPlayer = () => /^#\/play\?/.test(window.location.hash);

function pressKey(key: string): boolean {
  const target = (document.activeElement as HTMLElement | null) ?? document.body;
  const ev = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  target.dispatchEvent(ev);
  target.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true, cancelable: true }));
  return ev.defaultPrevented;
}

/** Commande reçue du téléphone (exportée pour les tests) */
export function handleCommand(f: Record<string, string>): void {
  // Une commande du téléphone vaut un geste : la TV sort de l'économiseur d'écran
  window.dispatchEvent(new Event('umh-activity'));
  switch (f.cmd) {
    case 'key': {
      const k = f.k ?? '';
      if (k === 'home') return navigate('/');
      if (k === 'search') return navigate('/search');
      if ((k === 'playpause' || k === 'rew' || k === 'ffw') && !inPlayer()) {
        // Musique en cours hors du lecteur vidéo
        const a = audioStore.get();
        if (a.queue[a.index]) audioCmd(k === 'playpause' ? { type: 'toggle' } : { type: 'seekBy', by: k === 'rew' ? -10 : 10 });
        return;
      }
      const key = KEYS[k];
      if (!key) return;
      document.body.classList.add('tv-nav');
      const handled = pressKey(key);
      if (key === 'Enter' && !handled) {
        // Un vrai appui sur OK « clique » l'élément sélectionné ; un événement simulé ne le fait pas
        const el = document.activeElement as HTMLElement | null;
        if (el && el !== document.body && typeof el.click === 'function') el.click();
      }
      return;
    }
    case 'text': {
      const v = (f.v ?? '').slice(0, 300);
      let el = document.activeElement as HTMLInputElement | HTMLTextAreaElement | null;
      if (!el || !/^(INPUT|TEXTAREA)$/.test(el.tagName)) {
        // Pas de champ sélectionné : on tape dans la recherche
        if (!/^#\/search/.test(window.location.hash)) navigate('/search');
        window.setTimeout(() => {
          const s = document.querySelector<HTMLInputElement>('.searchbar input');
          if (s) typeInto(s, v);
        }, 350);
        return;
      }
      typeInto(el, v);
      return;
    }
    case 'sync':
      void handleSyncCommand(f);
      return;
    case 'leave':
      // Le téléphone prend la suite
      if (inPlayer()) back();
      else if (audioStore.get().playing) audioCmd({ type: 'toggle' });
      return;
    case 'open':
      void openFromPhone(f);
      return;
  }
}

function typeInto(el: HTMLInputElement | HTMLTextAreaElement, v: string): void {
  const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const set = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  el.focus();
  set?.call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

async function openFromPhone(f: Record<string, string>): Promise<void> {
  const sources = await getSources().catch(() => [] as DirectSource[]);
  const key = f.key ?? '';
  const src = sources.find((s) => s.enabled && sourceKey(s) === key);
  if (!src || !f.id) {
    toast(tr("« {0} » vient d'un serveur qui n'est pas ajouté sur cette TV", [f.title || '?']), 'err');
    return;
  }
  const ref = `${src.id}:${f.id}`;
  const t = Math.max(0, Math.floor(parseFloat(f.t ?? '0') || 0));
  toast(tr("Reçu du téléphone : {0}", [f.title || '']), 'info');
  navigate(routes.play(ref, t > 0 ? `&start=${t}` : '&start=0'));
}

/* ------------------------------------------------------------ Téléphone */

export function tvConfigured(): boolean {
  return !!settingsStore.get().tvAddress;
}

/** Vérifie que la TV répond (adresse et code justes) */
export async function pingTv(url: string): Promise<boolean> {
  try {
    const u = new URL(url);
    const r = await httpText(`${u.origin}/info${u.search}`, { timeoutMs: 5000 });
    return r.status === 200 && r.text.includes('"mediahub"');
  } catch {
    return false;
  }
}

export interface TvInfo { name: string; title?: string; sub?: string; now?: NowOnTv }
/** Ce que fait l'app de la télé (null : injoignable) */
export async function tvInfo(): Promise<TvInfo | null> {
  try {
    const u = new URL(settingsStore.get().tvAddress);
    const r = await httpText(`${u.origin}/info${u.search}`, { timeoutMs: 4000 });
    return r.status === 200 ? (JSON.parse(r.text) as TvInfo) : null;
  } catch {
    return null;
  }
}

export async function sendTvCommand(cmd: Record<string, string>): Promise<void> {
  const url = settingsStore.get().tvAddress;
  const r = url ? await httpText(url, { method: 'POST', rawBody: new URLSearchParams(cmd).toString(), headers: { 'Content-Type': 'text/plain; charset=utf-8' }, timeoutMs: 6000 }).catch(() => null) : null;
  if (!r || r.status !== 200) throw new Error(tr("TV injoignable : vérifie que l'app est ouverte et sur le même Wi-Fi"));
}

/** Continue sur ce téléphone ce qui passe sur la télé, qui s'arrête */
export async function takeFromTv(now: NowOnTv): Promise<void> {
  const src = (await getSources()).find((s) => s.enabled && sourceKey(s) === now.key);
  if (!src) throw new Error(tr("« {0} » vient d'un serveur qui n'est pas ajouté sur ce téléphone", [now.title]));
  // Position exacte au moment du geste
  const fresh = (await tvInfo())?.now;
  const t = fresh?.id === now.id ? fresh.t : now.t;
  await sendTvCommand({ cmd: 'leave' });
  const ref = `${src.id}:${now.id}`;
  if (now.audio) {
    const it = await getItem(ref);
    if (!it) throw new Error(tr("Titre introuvable"));
    playQueue([it]);
    if (t > 5) window.setTimeout(() => audioCmd({ type: 'seek', to: t }), 1200);
  } else navigate(routes.play(ref, t > 0 ? `&start=${t}` : ''));
}

/** Envoie un titre à la TV, à la position où on en est sur le téléphone */
export async function sendToTv(it: MediaItem, position?: number): Promise<void> {
  const url = settingsStore.get().tvAddress;
  if (!url) throw new Error(tr("Ajoute d'abord ta TV dans Réglages → Ma TV"));
  const [instanceId, ...rest] = it.id.split(':');
  const localId = rest.join(':');
  const src = (await getSources()).find((s) => s.id === instanceId);
  if (!src || !localId) throw new Error(tr("Ce média n'est pas accessible depuis un autre appareil"));
  const pos = position ?? historyStore.get()[it.id]?.position ?? 0;
  await sendTvCommand({ cmd: 'open', key: sourceKey(src), id: localId, t: String(Math.floor(pos)), title: it.title });
}
