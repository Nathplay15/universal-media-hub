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
import { CORES, ENGINE, type Console } from './consoles';
import { createStore } from './store';

const BOX = 'umh-games';
const keyOf = (k: string) => `https://umh.invalid/${k.split('/').map(encodeURIComponent).join('/')}`;
const box = () => {
  if (typeof caches === 'undefined') throw new Error(tr("Les jeux ne sont pas pris en charge sur cet appareil"));
  return caches.open(BOX);
};
export const keep = async (k: string, data: Blob | Uint8Array): Promise<void> => (await box()).put(keyOf(k), new Response(data as BodyInit));
export const kept = async (k: string): Promise<Blob | undefined> => (await (await box()).match(keyOf(k)))?.blob();
const drop = async (k: string): Promise<void> => void (await (await box()).delete(keyOf(k)));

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

/* ------------------------------------------------------------ Partie */

interface Ejs {
  on(e: string, f: (x?: unknown) => void): void;
  pause(): void;
  play(): void;
  touch: boolean;
  virtualGamepad?: HTMLElement;
  controlMenu?: HTMLElement;
  gameManager: {
    FS: { writeFile(p: string, d: Uint8Array): void; syncfs(populate: boolean, cb: () => void): void };
    getSaveFile(save?: boolean): Uint8Array | null;
    getSaveFilePath(): string;
    loadSaveFiles(): void;
    getState(): Uint8Array;
    loadState(b: Uint8Array): void;
    supportsStates(): boolean;
    restart(): void;
    toggleFastForward(on: number): void;
  };
}
type EjsClass = { new (el: string, config: Record<string, unknown>): Ejs; prototype: { startGameError(m: string): void } };
type GameWindow = Window & typeof globalThis & { EmulatorJS: EjsClass };

export interface Running {
  win: Window;
  save(): Uint8Array | null;
  putSave(b: Uint8Array): void;
  state(): Uint8Array | null;
  putState(b: Uint8Array): void;
  pause(): void;
  resume(): void;
  restart(): void;
  fast(on: boolean): void;
  controls(): void;
  /** Commandes à l'écran : cachées dès qu'une manette sert */
  touchPad(on: boolean): void;
  pads(): Gamepad[];
  /** Écrit la sauvegarde pour de bon avant de fermer */
  flush(): Promise<void>;
}

const PAGE = `<!doctype html><meta charset="utf-8"><style>html,body,#game{margin:0;width:100%;height:100%;background:#000;overflow:hidden;-webkit-user-select:none;user-select:none;touch-action:none}
.ejs_menu_bar,.ejs_context_menu,.ejs_virtualGamepad_open,.ejs_start_button{display:none!important}</style><div id="game"></div>`;

/** Démarre le jeu dans `frame` (vide). Rend la main quand il tourne. */
export async function startGame(frame: HTMLIFrameElement, o: { con: Console; rom: Blob; name: string; bios: { name: string; data: Blob }[]; touch: boolean; cancelled: () => boolean }): Promise<Running> {
  const need = async (n: string) => {
    const b = await kept(`${home}/${n}`);
    return b && URL.createObjectURL(b);
  };
  const { core, system } = o.con;
  const language = LANG_FILE[lang];
  const names = [`${core}-wasm.data`, `${core}-legacy-wasm.data`, `${core}.json`, 'extract7z.js', 'extractzip.js', 'libunrar.js', 'libunrar.wasm'];
  const [js, css, words, ...paths] = await Promise.all([need('engine.js'), need('engine.css'), language ? kept(`${home}/${language}.json`).then((b) => b?.text()) : undefined, ...names.map(need)]);
  const urls = [js, css, ...paths].filter((u): u is string => !!u);
  const free = () => urls.forEach((u) => URL.revokeObjectURL(u));
  try {
    if (!js) throw new Error(tr("Le programme de cette console a été effacé. Relance le jeu."));
    await new Promise<void>((ok) => {
      frame.addEventListener('load', () => ok(), { once: true });
      frame.srcdoc = PAGE;
    });
    const win = frame.contentWindow as GameWindow;
    const doc = win.document;
    // Le programme n'a rien à demander à Internet : tout ce qu'il lui faut est déjà là
    const fetchHere = win.fetch.bind(win);
    win.fetch = (u, i) => (/^(blob|data):/.test(String(u)) ? fetchHere(u, i) : Promise.reject(new TypeError('hors ligne')));
    const open = win.XMLHttpRequest.prototype.open;
    win.XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, m: string, u: string | URL) {
      return open.call(this, m, /^(blob|data):/.test(String(u)) ? u : 'data:,', true);
    } as typeof open;
    const link = doc.createElement('link');
    link.rel = 'stylesheet';
    link.href = css ?? '';
    doc.head.prepend(link);
    await new Promise<void>((ok, no) => {
      const s = doc.createElement('script');
      s.src = js;
      s.onload = () => ok();
      s.onerror = () => no(new Error(tr("Le programme de cette console ne démarre pas")));
      doc.head.append(s);
    });
    // Les données doivent appartenir au cadre du jeu, sinon il ne les reconnaît pas
    const mine = async (b: Blob) => new win.Uint8Array(await b.arrayBuffer());
    const extra: Record<string, Uint8Array> = {};
    for (const b of o.bios) extra[`/${b.name}`] = await mine(b.data);
    if (o.cancelled()) throw new Error('annulé');
    const game = new win.File([o.rom], o.name.replace(/[#?/\\]/g, '_'));
    let emu!: Ejs;
    await new Promise<void>((ok, no) => {
      const t = window.setTimeout(() => no(new Error(tr("Le jeu ne démarre pas. Le fichier n'est peut-être pas dans un format reconnu."))), 60_000);
      const done = (f: () => void) => {
        window.clearTimeout(t);
        f();
      };
      win.EmulatorJS.prototype.startGameError = (m) => done(() => no(new Error(tr("Le jeu ne démarre pas : {0}", [m]))));
      win.addEventListener('unhandledrejection', (e) => e.preventDefault());
      const dir: Record<string, string> = {};
      names.forEach((n, i) => paths[i] && (dir[n] = paths[i]!));
      emu = new win.EmulatorJS('#game', {
        gameUrl: game, dataPath: '', system, gameName: undefined, startOnLoad: true, filePaths: dir, threads: false, disableDatabases: true, volume: 1,
        externalFiles: extra, backgroundColor: '#000', color: '#a452fe', ...(words ? { language, langJson: JSON.parse(words) } : {}),
      });
      emu.touch = o.touch;
      emu.on('start', () => done(ok));
    });
    const gm = emu.gameManager;
    const copy = (b: Uint8Array | null) => (b?.length ? new Uint8Array(b) : null);
    let paused = false;
    let wanted = o.touch;
    const showPad = () => {
      if (emu.virtualGamepad) emu.virtualGamepad.style.display = wanted ? '' : 'none';
    };
    // Le programme recache les commandes un quart de seconde après avoir mesuré l'écran
    window.setTimeout(showPad, 400);
    return {
      win,
      save: () => copy(gm.getSaveFile()),
      putSave: (b) => {
        gm.FS.writeFile(gm.getSaveFilePath(), new win.Uint8Array(b));
        gm.loadSaveFiles();
        gm.restart();
      },
      state: () => (gm.supportsStates() ? copy(gm.getState()) : null),
      putState: (b) => gm.loadState(new win.Uint8Array(b)),
      pause: () => {
        if (!paused) emu.pause();
        paused = true;
      },
      resume: () => {
        if (paused) emu.play();
        paused = false;
      },
      restart: () => gm.restart(),
      fast: (on) => gm.toggleFastForward(on ? 1 : 0),
      controls: () => {
        if (emu.controlMenu) emu.controlMenu.style.display = '';
      },
      touchPad: (on) => {
        wanted = on;
        showPad();
      },
      pads: () => (win.navigator.getGamepads ? [...win.navigator.getGamepads()].filter((g): g is Gamepad => !!g) : []),
      flush: () => Promise.race([new Promise<void>((ok) => gm.FS.syncfs(false, () => ok())), new Promise<void>((ok) => window.setTimeout(ok, 2000))]),
    };
  } finally {
    // Adresses temporaires : le jeu a tout chargé (ou n'en a plus besoin)
    window.setTimeout(free, 30_000);
  }
}
