import { Capacitor } from '@capacitor/core';
import { httpText } from '../direct/http';
import { Downloads, LiveUpdate } from '../plugins';
import { APP_VERSION } from './version';
import { createStore, settingsStore } from './store';
import { tr } from '../i18n';

/** Mises à jour de l'app depuis les releases GitHub : téléchargement de l'APK puis installeur Android. */
const REPO = 'Nathplay15/universal-media-hub';

export interface UpdateInfo {
  version: string;
  notes: string;
  apkUrl: string;
  size?: number;
  date?: string;
  prerelease?: boolean;
  /** Mise à jour rapide possible : seulement l'interface, sans réinstaller l'APK */
  web?: { url: string; sha256: string; sig: string; size?: number };
}

export type UpdateState =
  | { phase: 'idle' }
  | { phase: 'available'; info: UpdateInfo }
  | { phase: 'downloading'; info: UpdateInfo; progress: number; dmId: number; path: string }
  | { phase: 'ready'; info: UpdateInfo; path: string }
  | { phase: 'error'; info?: UpdateInfo; message: string };

export const updateStore = createStore<UpdateState>('umh_update_state', { phase: 'idle' }, false);
/** Version que l'utilisateur a choisi d'ignorer, dernière vérification */
export const updatePrefs = createStore<{ skipped?: string; lastCheck?: number }>('umh_update_prefs', {}, false);

export const canSelfUpdate = () => Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('Downloads');
export const canLiveUpdate = () => Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('LiveUpdate');

/** Version du code natif de l'APK installé (0 = APK trop ancien pour la mise à jour rapide) */
async function nativeApi(): Promise<number> {
  if (!canLiveUpdate()) return 0;
  try {
    return (await LiveUpdate.info()).nativeApi;
  } catch {
    return 0;
  }
}

const parse = (v: string) => v.replace(/^v/i, '').split(/[.-]/).map((x) => parseInt(x, 10) || 0);
export function newer(a: string, b: string): boolean {
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

interface GhRelease {
  tag_name: string;
  body?: string;
  prerelease?: boolean;
  draft?: boolean;
  published_at?: string;
  assets?: { name: string; browser_download_url: string; size: number }[];
}

/** Dernière version publiée (les bêtas seulement si l'option est activée). */
export async function fetchLatest(): Promise<UpdateInfo | null> {
  const beta = settingsStore.get().betaUpdates;
  const r = await httpText(`https://api.github.com/repos/${REPO}/releases?per_page=10`, { headers: { Accept: 'application/vnd.github+json' }, timeoutMs: 15000 });
  if (!r.ok) throw new Error(tr("GitHub injoignable (HTTP {0})", [r.status]));
  const list = (JSON.parse(r.text) as GhRelease[]).filter((x) => !x.draft && (beta || !x.prerelease));
  const rel = list.sort((a, b) => (newer(a.tag_name, b.tag_name) ? -1 : newer(b.tag_name, a.tag_name) ? 1 : 0))[0];
  const apk = rel?.assets?.find((a) => /\.apk$/i.test(a.name));
  if (!rel || !apk) return null;
  // Notes : seulement la partie « nouveautés », sans les instructions d'installation
  const notes = (rel.body ?? '').replace(/## Install[\s\S]*?(?=## )/i, '').split(/\n## Highlights/i)[0].trim();
  const info: UpdateInfo = { version: rel.tag_name.replace(/^v/i, ''), notes, apkUrl: apk.browser_download_url, size: apk.size, date: rel.published_at, prerelease: rel.prerelease };
  // Mise à jour rapide : le zip de l'interface, si l'APK installé a le code natif qu'elle demande
  const zip = rel.assets?.find((a) => /^MediaHub-web-.*\.zip$/i.test(a.name));
  const meta = rel.assets?.find((a) => a.name === 'web-bundle.json');
  if (zip && meta) {
    try {
      const api = await nativeApi();
      const m = await httpText(meta.browser_download_url, { timeoutMs: 15000 });
      const j = m.ok ? (JSON.parse(m.text) as { minNative?: number; sha256?: string; sig?: string }) : null;
      // Sans signature, l'APK complet est proposé : Android vérifie lui-même qu'il vient de la même clé
      if (j?.sha256 && j.sig && api > 0 && (j.minNative ?? 1) <= api) info.web = { url: zip.browser_download_url, sha256: j.sha256, sig: j.sig, size: zip.size };
    } catch {
      /* APK complet seulement */
    }
  }
  return info;
}

/** Vérifie s'il y a une mise à jour ; `manual` ignore le délai et la version ignorée. */
export async function checkForUpdate(manual = false): Promise<UpdateInfo | null> {
  if (APP_VERSION === 'dev' && !manual) return null;
  const st = updateStore.get();
  if (st.phase === 'downloading' || st.phase === 'ready') return st.info;
  const info = await fetchLatest();
  updatePrefs.set((p) => ({ ...p, lastCheck: Date.now() }));
  if (!info || !newer(info.version, APP_VERSION)) {
    updateStore.set({ phase: 'idle' });
    return null;
  }
  if (!manual && updatePrefs.get().skipped === info.version) return null;
  updateStore.set({ phase: 'available', info });
  return info;
}

export function skipUpdate(info: UpdateInfo): void {
  updatePrefs.set((p) => ({ ...p, skipped: info.version }));
  updateStore.set({ phase: 'idle' });
}

let timer: number | undefined;
function poll(): void {
  window.clearInterval(timer);
  timer = window.setInterval(async () => {
    const st = updateStore.get();
    if (st.phase !== 'downloading') return window.clearInterval(timer);
    try {
      const { items } = await Downloads.status({ ids: [st.dmId] });
      const s = items[0];
      if (!s || s.state === 'failed') {
        window.clearInterval(timer);
        updateStore.set({ phase: 'error', info: st.info, message: tr("Le téléchargement de la mise à jour a échoué") });
      } else if (s.state === 'done') {
        window.clearInterval(timer);
        updateStore.set({ phase: 'ready', info: st.info, path: st.path });
        void install();
      } else {
        const total = s.total > 0 ? s.total : st.info.size ?? 0;
        updateStore.set({ ...st, progress: total ? s.bytes / total : 0 });
      }
    } catch {
      /* on réessaie au tour suivant */
    }
  }, 800);
}

export async function downloadUpdate(info: UpdateInfo): Promise<void> {
  try {
    const r = await Downloads.start({ url: info.apkUrl, fileName: `MediaHub-v${info.version}.apk`, title: tr("Media Hub {0}", [info.version]), folder: 'updates' });
    updateStore.set({ phase: 'downloading', info, progress: 0, dmId: r.id, path: r.path });
    poll();
  } catch (e) {
    updateStore.set({ phase: 'error', info, message: (e as Error).message });
  }
}

/** Mise à jour rapide : télécharge la nouvelle interface et recharge l'app dessus. */
export async function installWeb(info: UpdateInfo): Promise<void> {
  if (!info.web) return;
  updateStore.set({ phase: 'downloading', info, progress: 0, dmId: -1, path: '' });
  const sub = await LiveUpdate.addListener('progress', (e) => {
    const st = updateStore.get();
    if (st.phase === 'downloading') updateStore.set({ ...st, progress: e.progress });
  }).catch(() => null);
  try {
    // Résolu juste avant le rechargement : l'état est remis à zéro au redémarrage (initUpdates)
    await LiveUpdate.install({ url: info.web.url, version: info.version, sha256: info.web.sha256, sig: info.web.sig });
  } catch (e) {
    updateStore.set({ phase: 'error', info, message: tr("La mise à jour rapide a échoué ({0}). Réessaie pour installer l'APK complet.", [(e as Error).message]) });
  } finally {
    void sub?.remove();
  }
}

/** Interface installée par mise à jour rapide (version), vide si c'est celle de l'APK */
export async function liveBundle(): Promise<string> {
  if (!canLiveUpdate()) return '';
  try {
    return (await LiveUpdate.info()).bundle;
  } catch {
    return '';
  }
}

/** Retour à l'interface d'origine de l'APK (la page se recharge) */
export async function resetLiveBundle(): Promise<void> {
  updateStore.set({ phase: 'idle' });
  await LiveUpdate.reset();
}

/** Ouvre l'installeur Android. Renvoie false si Android demande d'abord l'autorisation. */
export async function install(): Promise<boolean> {
  const st = updateStore.get();
  if (st.phase !== 'ready') return false;
  try {
    const r = await Downloads.install({ path: st.path });
    return !r.needsPermission;
  } catch (e) {
    updateStore.set({ phase: 'error', info: st.info, message: (e as Error).message });
    return false;
  }
}

/** Au démarrage : une vérification par jour au plus, et reprise d'un téléchargement en cours. */
export function initUpdates(): void {
  if (!canSelfUpdate()) return;
  // Confirme au code natif que cette interface démarre (sinon retour automatique à celle de l'APK)
  if (canLiveUpdate()) window.setTimeout(() => void LiveUpdate.ready().catch(() => {}), 4000);
  const st = updateStore.get();
  // Mise à jour rapide interrompue (app fermée pendant le téléchargement)
  if (st.phase === 'downloading' && st.dmId < 0) {
    updateStore.set(newer(st.info.version, APP_VERSION) ? { phase: 'available', info: st.info } : { phase: 'idle' });
    return initUpdatesRest();
  }
  // Déjà installée (l'app a redémarré sur la nouvelle version) : on fait le ménage
  if ((st.phase === 'ready' || st.phase === 'downloading') && !newer(st.info.version, APP_VERSION)) {
    if (st.path) void Downloads.remove({ path: st.path }).catch(() => {});
    updateStore.set({ phase: 'idle' });
  } else if (st.phase === 'downloading') poll();
  initUpdatesRest();
}

function initUpdatesRest(): void {
  if (!settingsStore.get().autoUpdateCheck) return;
  const last = updatePrefs.get().lastCheck ?? 0;
  if (Date.now() - last > 20 * 3600 * 1000) window.setTimeout(() => void checkForUpdate().catch(() => {}), 8000);
}
