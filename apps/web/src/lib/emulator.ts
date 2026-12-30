/**
 * Jeux rétro : installe le programme de la console (une seule fois), prépare le jeu et le fait tourner dans un cadre à part.
 * Tout reste dans le stockage de l'app : une partie déjà lancée se relance sans réseau.
 */
import { gunzipSync } from 'fflate';
import { Capacitor } from '@capacitor/core';
import type { GameFile, GameInfo } from '../direct/types';
import { httpBlob } from '../direct/http';
import { Renderer } from '../plugins';
import { lang, tr } from '../i18n';
import { CORES, ENGINE, REWINDS, type Console } from './consoles';
import { createStore } from './store';
import frameCode from './gameFrame.js?raw';

const BOX = 'umh-games';
const keyOf = (k: string) => `https://umh.invalid/${k.split('/').map(encodeURIComponent).join('/')}`;
const box = () => {
  if (typeof caches === 'undefined') throw new Error(tr("Les jeux ne sont pas pris en charge sur cet appareil"));
  return caches.open(BOX);
};
export const keep = async (k: string, data: Blob | Uint8Array): Promise<void> => (await box()).put(keyOf(k), new Response(data as BodyInit));
export const kept = async (k: string): Promise<Blob | undefined> => (await (await box()).match(keyOf(k)))?.blob();
export const drop = async (k: string): Promise<void> => void (await (await box()).delete(keyOf(k)));

export interface Cheat { name: string; code: string; on: boolean }
export interface GameEntry {
  at: number;
  secs: number;
  core: string;
  slug: string;
  rom: { name: string; size: number };
  bios: { name: string; size: number }[];
  saveName: string;
  /** Dernière sauvegarde identique ici et sur le serveur : empreinte et date du serveur */
  save?: { hash: string; at: string };
  /** Partie figée en quittant */
  state?: number;
  cheats?: Cheat[];
}
export const gamesStore = createStore<Record<string, GameEntry>>('umh_games', {}, false);
export const noteGame = (ref: string, part: Partial<GameEntry>): void =>
  gamesStore.set((s) => ({ ...s, [ref]: { ...(s[ref] ?? { at: 0, secs: 0, core: '', slug: '', rom: { name: '', size: 0 }, bios: [], saveName: '' }), ...part } }));

/* ------------------------------------------------------------ Programme */

export function untar(b: Uint8Array): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>();
  const dec = new TextDecoder();
  const str = (from: number, n: number) => dec.decode(b.subarray(from, from + n)).replace(/\0.*$/s, '');
  for (let p = 0; p + 512 <= b.length && b[p]; ) {
    const size = parseInt(str(p + 124, 12).trim(), 8) || 0;
    if (b[p + 156] === 48 || b[p + 156] === 0) out.set([str(p + 345, 155), str(p, 100)].filter(Boolean).join('/'), b.subarray(p + 512, p + 512 + size));
    p += 512 + Math.ceil(size / 512) * 512;
  }
  return out;
}

type Progress = (done: number, total: number) => void;

async function readAll(r: Response, total: number, onProgress?: Progress): Promise<Blob> {
  if (!r.body) return r.blob();
  const reader = r.body.getReader();
  const parts: BlobPart[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value as BlobPart);
    n += value.length;
    onProgress?.(n, total);
  }
  return new Blob(parts);
}

const SCRIPTS = ['emulator', 'nipplejs', 'shaders', 'storage', 'gamepad', 'GameManager', 'compression'];
const LANG_FILE: Record<string, string> = { fr: 'af-FR', es: 'es-ES', pt: 'pt-BR', de: 'de-GER', it: 'it-IT', 'zh-Hans': 'zh-CN', 'zh-Hant': 'zh-CN' };
const LANG_FILES = new Set(Object.values(LANG_FILE).map((l) => `${l}.json`));
const home = `prog-${ENGINE.version}`;

async function fetchPackage(pkg: string, sha: string, size: number, onProgress?: Progress): Promise<Map<string, Uint8Array>> {
  const url = `https://registry.npmjs.org/@emulatorjs/${pkg}/-/${pkg}-${ENGINE.version}.tgz`;
  let blob: Blob;
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    blob = await readAll(r, size, onProgress);
  } catch {
    throw new Error(tr("Le programme de cette console n'a pas pu être téléchargé. Vérifie la connexion Internet."));
  }
  const raw = await blob.arrayBuffer();
  // Jamais de programme modifié en route : l'empreinte doit être exactement celle attendue
  const got = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-512', raw))));
  if (got !== sha) throw new Error(tr("Le programme téléchargé est abîmé : rien n'a été installé. Réessaie."));
  return untar(gunzipSync(new Uint8Array(raw)));
}

const installed = async (name: string) => !!(await (await box()).match(keyOf(`${home}/${name}.ok`)));

/** Installe ce qui manque pour une console */
export async function install(core: string, onProgress?: Progress): Promise<void> {
  const c = CORES[core];
  if (!c) throw new Error(tr("Cette console n'est pas prise en charge"));
  const [a, b] = await Promise.all([installed('engine'), installed(core)]);
  const total = (a ? 0 : 1.7e6) + (b ? 0 : c.size);
  if (!a) {
    const f = await fetchPackage(ENGINE.pkg, ENGINE.sha, 1.7e6, (n) => onProgress?.(Math.min(n, 1.7e6), total));
    const js = SCRIPTS.map((s) => f.get(`package/data/src/${s}.js`));
    const css = f.get('package/data/emulator.css');
    if (js.some((x) => !x) || !css) throw new Error(tr("Le programme téléchargé est abîmé : rien n'a été installé. Réessaie."));
    await keep(`${home}/engine.js`, new Blob(js.flatMap((x) => [x as BlobPart, '\n;\n']), { type: 'text/javascript' }));
    await keep(`${home}/engine.css`, new Blob([css as BlobPart], { type: 'text/css' }));
    for (const [k, v] of f) {
      const base = k.split('/').pop()!;
      if (/^package\/data\/(compression|localization)\//.test(k) && (LANG_FILES.has(base) || /\.(js|wasm)$/.test(base))) await keep(`${home}/${base}`, v);
    }
    await keep(`${home}/engine.ok`, new Blob(['1']));
  }
  if (!b) {
    const f = await fetchPackage(`core-${core}`, c.sha, c.size, (n) => onProgress?.((a ? 0 : 1.7e6) + Math.min(n, c.size), total));
    for (const n of [`${core}-wasm.data`, `${core}-legacy-wasm.data`, `reports/${core}.json`]) {
      const v = f.get(`package/${n}`);
      if (v) await keep(`${home}/${n.split('/').pop()}`, v);
    }
    await keep(`${home}/${core}.ok`, new Blob(['1']));
  }
}

/* ------------------------------------------------------------ Fichiers du jeu */

export const MAX_ROM = 700e6;
const MAX_KEPT = 1.5e9;
/** Jeux gardés dans l'app, du plus ancien au plus récent */
const romsStore = createStore<Record<string, { size: number; at: number }>>('umh_game_files', {}, false);

/** Fichier du serveur : par le relais du téléphone sur Android (gros fichiers sans tout charger en mémoire), sinon en direct */
async function pull(f: GameFile, onProgress?: Progress): Promise<Blob> {
  if (!Capacitor.isNativePlatform()) {
    const r = await fetch(f.url, { headers: f.headers });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return readAll(r, f.size, onProgress);
  }
  let token: string | undefined;
  try {
    const r = await Renderer.relay({ url: f.url, mode: 'file', keep: true, service: false, headers: f.headers });
    token = r.token;
    const u = new URL(r.url);
    u.hostname = '127.0.0.1';
    const res = await fetch(u.href);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const b = await readAll(res, f.size, onProgress);
    if (f.size && b.size < f.size * 0.98 && !/\.zip$/i.test(f.name)) throw new Error(tr("fichier incomplet"));
    return b;
  } catch (e) {
    if (f.size > 60e6 || /^HTTP/.test((e as Error).message)) throw e;
    return httpBlob(f.url, { headers: f.headers, timeoutMs: 60000 });
  } finally {
    if (token) void Renderer.relayStop({ token }).catch(() => {});
  }
}

export async function romOf(ref: string, f: GameFile, onProgress?: Progress): Promise<Blob> {
  // Fichier de l'appareil : lu à sa place, pas recopié
  if (f.local) {
    const b = await f.local();
    if (b.size > MAX_ROM) throw new Error(tr("Ce jeu est trop gros pour être lancé dans l'app ({0} Mo)", [Math.round(b.size / 1e6)]));
    return b;
  }
  const k = `rom/${ref}/${f.size}`;
  const hit = await kept(k);
  if (hit?.size) {
    romsStore.set((s) => ({ ...s, [k]: { size: hit.size, at: Date.now() } }));
    return hit;
  }
  if (f.size > MAX_ROM) throw new Error(tr("Ce jeu est trop gros pour être lancé dans l'app ({0} Mo)", [Math.round(f.size / 1e6)]));
  const b = await pull(f, onProgress);
  // Place limitée : les jeux les moins récents s'en vont
  const all = Object.entries(romsStore.get()).sort((x, y) => y[1].at - x[1].at);
  let used = b.size;
  const gone = all.filter(([, v]) => (used += v.size) > MAX_KEPT).map(([n]) => n);
  await Promise.all(gone.map(drop));
  const stored = await keep(k, b).then(() => true, () => false);
  romsStore.set((s) => {
    const n = { ...s };
    for (const g of gone) delete n[g];
    if (stored) n[k] = { size: b.size, at: Date.now() };
    return n;
  });
  return b;
}

export async function biosOf(source: string, list: GameFile[]): Promise<{ name: string; data: Blob }[]> {
  let left = 40e6;
  const pick = list.filter((f) => (left -= f.size) > 0);
  return Promise.all(pick.map(async (f) => {
    if (f.local) return { name: f.name, data: await f.local() };
    const k = `bios/${source}/${f.name}/${f.size}`;
    let data = await kept(k);
    if (!data) {
      data = await pull(f);
      await keep(k, data).catch(() => {});
    }
    return { name: f.name, data };
  }));
}

/** Sans réseau : la partie telle qu'elle a été lancée la dernière fois, si le jeu est encore là */
export async function offlineGame(ref: string): Promise<Omit<GameInfo, 'item'> | null> {
  const e = gamesStore.get()[ref];
  if (!e?.rom.name || !(await kept(`rom/${ref}/${e.rom.size}`))) return null;
  const no = () => Promise.reject(new Error(tr("Pas de réseau")));
  const f = (x: { name: string; size: number }): GameFile => ({ ...x, url: '', headers: {} });
  return { slug: e.slug, rom: f(e.rom), bios: e.bios.map(f), saves: [], states: [], saveName: e.saveName, putSave: no, putState: no, played: no };
}

/* ------------------------------------------------------------ Sauvegardes */

export async function hashOf(b: Uint8Array): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', b as BufferSource))].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/**
 * Quelle sauvegarde charger ? Celle du serveur si elle est nouvelle, celle d'ici si elle n'est pas encore partie.
 * Les deux ont changé : la plus récente gagne, l'autre est d'abord mise à l'abri sur le serveur.
 */
export function pickSave(o: { local?: string; synced?: { hash: string; at: string }; remote?: string; playedAt: number }): { use: 'local' | 'remote'; shelter: boolean } {
  const dirty = !!o.local && o.local !== o.synced?.hash;
  const fresh = !!o.remote && o.remote !== o.synced?.at;
  if (!fresh) return { use: 'local', shelter: false };
  if (!dirty) return { use: 'remote', shelter: false };
  const remoteWins = +new Date(o.remote!) > o.playedAt;
  return { use: remoteWins ? 'remote' : 'local', shelter: remoteWins };
}

/* ------------------------------------------------------------ Moments gardés */

/** Jeu → dates de ses moments gardés, le plus récent d'abord */
export const slotsStore = createStore<Record<string, number[]>>('umh_game_slots', {}, false);
const MAX_SLOTS = 12;
const slotKey = (ref: string, at: number) => `slot/${ref}/${at}`;
const shotKey = (ref: string, at: number) => `shot/${ref}/${at}`;

export async function dropSlot(ref: string, at: number): Promise<void> {
  slotsStore.set((s) => ({ ...s, [ref]: (s[ref] ?? []).filter((x) => x !== at) }));
  await Promise.all([drop(slotKey(ref, at)), drop(shotKey(ref, at))]);
}
export async function addSlot(ref: string, state: Uint8Array, shot: Uint8Array | null): Promise<void> {
  const at = Date.now();
  await keep(slotKey(ref, at), state);
  if (shot) await keep(shotKey(ref, at), new Blob([shot as BlobPart], { type: 'image/png' })).catch(() => {});
  const all = [at, ...(slotsStore.get()[ref] ?? [])];
  slotsStore.set((s) => ({ ...s, [ref]: all }));
  for (const old of all.slice(MAX_SLOTS)) await dropSlot(ref, old);
}
export const slotState = async (ref: string, at: number): Promise<Uint8Array | null> => {
  const b = await kept(slotKey(ref, at));
  return b ? new Uint8Array(await b.arrayBuffer()) : null;
};
export const slotShot = (ref: string, at: number): Promise<Blob | undefined> => kept(shotKey(ref, at));

/** Code de triche tapé ou collé : une seule ligne, comme l'attend le programme */
export const cheatCode = (s: string): string => s.toUpperCase().split(/[\n+]+/).map((x) => x.trim().replace(/\s+/g, ' ')).filter(Boolean).join('+');

/* ------------------------------------------------------------ Partie */

interface SaveFile { path: string; data: Uint8Array; /** Vient de l'ancien rangement, commun à tous les jeux */ old?: boolean }

export interface Running {
  save(): Promise<Uint8Array | null>;
  putSave(b: Uint8Array): Promise<void>;
  state(): Promise<Uint8Array | null>;
  putState(b: Uint8Array): Promise<void>;
  /** Tous les fichiers enregistrés par ce jeu */
  files(): Promise<SaveFile[]>;
  pause(): void;
  resume(): void;
  restart(): void;
  fast(on: boolean): void;
  controls(): void;
  /** Image du jeu (PNG) ; il doit tourner */
  shot(): Promise<Uint8Array | null>;
  /** Remonte le temps tant que c'est actif */
  rewind(on: boolean): void;
  canRewind: boolean;
  cheats(codes: string[]): void;
  press(player: number, button: number, down: boolean): void;
  /** Commandes à l'écran : cachées dès qu'une manette sert */
  touchPad(on: boolean): void;
  /** Manettes branchées et boutons tenus */
  pads(): { count: number; on: string[] };
  close(): void;
}

/** Ce que la page du jeu a le droit de faire : exécuter ce que l'app lui a donné, et rien d'autre (aucun réseau) */
const RULES = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob:; worker-src blob:; style-src 'unsafe-inline' blob:; img-src blob: data:; font-src blob: data:; media-src blob: data:; connect-src blob: data:";
const PAGE = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${RULES}"><style>html,body,#game{margin:0;width:100%;height:100%;background:#000;overflow:hidden;-webkit-user-select:none;user-select:none;touch-action:none}
.ejs_menu_bar,.ejs_context_menu,.ejs_virtualGamepad_open,.ejs_start_button{display:none!important}</style><div id="game"></div><script>${frameCode.replace(/<\/script/gi, '<\\/script')}</script>`;

/* Fichiers d'un jeu, rangés ensemble : longueur de l'en-tête, en-tête (chemins et tailles), puis les contenus */
export function pack(files: SaveFile[]): Blob {
  const head = new TextEncoder().encode(JSON.stringify(files.map((f) => [f.path, f.data.length])));
  return new Blob([new Uint32Array([head.length]), head, ...files.map((f) => f.data as BlobPart)] as BlobPart[]);
}
export async function unpack(b: Blob): Promise<SaveFile[]> {
  const buf = await b.arrayBuffer();
  const n = new DataView(buf).getUint32(0, true);
  let at = 4 + n;
  return (JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))) as [string, number][]).map(([path, size]) => ({ path, data: new Uint8Array(buf.slice(at, (at += size))) }));
}

/** Avant la 2.5.1, le programme rangeait lui-même les sauvegardes de tous les jeux dans une base à lui */
async function oldFiles(): Promise<SaveFile[]> {
  const list = await indexedDB.databases?.().catch(() => null);
  if (list && !list.some((d) => d.name === '/data/saves')) return [];
  return new Promise((ok) => {
    const none = () => ok([]);
    const req = indexedDB.open('/data/saves');
    req.onerror = none;
    // Elle n'existait pas : ne pas la créer
    req.onupgradeneeded = () => req.transaction?.abort();
    req.onsuccess = () => {
      const db = req.result;
      try {
        const store = db.transaction('FILE_DATA').objectStore('FILE_DATA');
        const keys = store.getAllKeys();
        const vals = store.getAll();
        vals.onerror = none;
        vals.onsuccess = () => {
          db.close();
          ok(vals.result.flatMap((v: { contents?: Uint8Array }, i) => (v.contents?.length ? [{ path: String(keys.result[i]), data: new Uint8Array(v.contents), old: true }] : [])));
        };
      } catch {
        db.close();
        none();
      }
    };
  });
}

/** Sauvegardes de ce jeu sur l'appareil */
export async function savedFiles(ref: string): Promise<SaveFile[]> {
  const b = await kept(`files/${ref}`);
  return b ? unpack(b).catch(() => []) : oldFiles().catch(() => []);
}
export const keepFiles = (ref: string, files: SaveFile[]): Promise<void> => (files.length ? keep(`files/${ref}`, pack(files)) : Promise.resolve());

const isSetting = (k: string) => /^ejs-/.test(k);

/** Démarre le jeu dans `frame` (vide et isolé). Rend la main quand il tourne. */
export async function startGame(frame: HTMLIFrameElement, o: { con: Console; rom: Blob; name: string; bios: { name: string; data: Blob }[]; files: SaveFile[]; touch: boolean; cancelled: () => boolean; onMenu: () => void }): Promise<Running> {
  const part = (n: string) => kept(`${home}/${n}`);
  const { core, system } = o.con;
  // Retour en arrière : une copie de la partie dix fois par seconde, trop pour une clé TV avec ces consoles
  const rewind = REWINDS.has(core) && !(document.documentElement.classList.contains('tv') && ['snes9x', 'genesis_plus_gx', 'mgba', 'mednafen_pce'].includes(core));
  const language = LANG_FILE[lang];
  const names = [`${core}-wasm.data`, `${core}-legacy-wasm.data`, `${core}.json`, 'extract7z.js', 'extractzip.js', 'libunrar.js', 'libunrar.wasm'];
  const [js, css, words, ...found] = await Promise.all([part('engine.js'), part('engine.css'), language ? part(`${language}.json`).then((b) => b?.text()) : undefined, ...names.map(part)]);
  if (!js) throw new Error(tr("Le programme de cette console a été effacé. Relance le jeu."));
  await new Promise<void>((ok) => {
    frame.addEventListener('load', () => ok(), { once: true });
    frame.srcdoc = PAGE;
  });
  if (o.cancelled()) throw new Error('annulé');

  const { port1: port, port2 } = new MessageChannel();
  const waiting = new Map<number, { ok: (v: unknown) => void; no: (e: Error) => void }>();
  let pads = { count: 0, on: [] as string[] };
  let id = 0;
  const ask = <T,>(what: string, arg?: unknown): Promise<T> =>
    new Promise<T>((ok, no) => {
      const n = ++id;
      const t = window.setTimeout(() => waiting.delete(n) && no(new Error(tr("Le jeu ne répond plus"))), 15_000);
      const end = <A,>(f: (a: A) => void) => (a: A) => {
        window.clearTimeout(t);
        waiting.delete(n);
        f(a);
      };
      waiting.set(n, { ok: end(ok as (v: unknown) => void), no: end(no) });
      port.postMessage({ id: n, do: what, arg });
    });
  const tell = (what: string, arg?: unknown) => void ask(what, arg).catch(() => {});

  try {
    await new Promise<void>((ok, no) => {
      const t = window.setTimeout(() => no(new Error(tr("Le jeu ne démarre pas. Le fichier n'est peut-être pas dans un format reconnu."))), 60_000);
      port.onmessage = (e: MessageEvent<{ ready?: boolean; failed?: string; setting?: [string, string]; menu?: boolean; pads?: number; on?: string[]; id?: number; out?: unknown; error?: string }>) => {
        const m = e.data;
        if (m.id) {
          const w = waiting.get(m.id);
          if (m.error) w?.no(new Error(m.error));
          else w?.ok(m.out);
        } else if (m.pads !== undefined) pads = { count: m.pads, on: m.on ?? [] };
        else if (m.menu) o.onMenu();
        else if (m.setting) {
          // Réglages du programme (touches choisies) : seulement les siens
          const [k, v] = m.setting.map(String);
          if (isSetting(k) && v.length < 100_000) localStorage.setItem(k, v);
        } else {
          window.clearTimeout(t);
          if (m.ready) ok();
          else no(new Error(m.failed === '#engine' ? tr("Le programme de cette console ne démarre pas") : tr("Le jeu ne démarre pas : {0}", [m.failed ?? '?'])));
        }
      };
      const settings = Object.fromEntries(Object.keys(localStorage).filter(isSetting).map((k) => [k, localStorage.getItem(k) ?? '']));
      // Page isolée : elle n'a pas d'adresse à elle, d'où l'étoile. Le cadre ne peut pas être remplacé par un autre site.
      frame.contentWindow!.postMessage({
        umh: 'game', js, css, words: words ? JSON.parse(words) : undefined, language, paths: Object.fromEntries(names.flatMap((n, i) => (found[i] ? [[n, found[i]]] : []))),
        rom: o.rom, name: o.name.replace(/[#?/\\]/g, '_'), system, bios: o.bios, files: o.files, touch: o.touch, rewind, settings,
      }, '*', [port2]);
    });
  } catch (e) {
    port.close();
    throw e;
  }
  return {
    save: () => ask('save'),
    putSave: (b) => ask('putSave', b),
    state: () => ask('state'),
    putState: (b) => ask('putState', b),
    files: () => ask('files'),
    pause: () => tell('pause'),
    resume: () => tell('resume'),
    restart: () => tell('restart'),
    fast: (on) => tell('fast', on),
    controls: () => tell('controls'),
    shot: () => ask<Uint8Array | null>('shot').catch(() => null),
    rewind: (on) => tell('rewind', on),
    canRewind: rewind,
    cheats: (codes) => tell('cheats', codes),
    press: (player, button, down) => tell('press', [player, button, down ? 1 : 0]),
    touchPad: (on) => tell('touchPad', on),
    pads: () => pads,
    close: () => port.close(),
  };
}
