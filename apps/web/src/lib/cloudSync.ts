/**
 * Appareils tenus à jour par un dossier WebDAV (Nextcloud, NAS…) : chacun y dépose son historique, Ma liste, ses
 * notes… chiffrés, dans son propre fichier, et reprend ce qui a changé chez les autres. Rien à héberger de plus,
 * et deux appareils n'écrivent jamais dans le même fichier.
 */
import { basicHeader, httpText } from '../direct/http';
import { backupStore, creds, decryptBackup, encryptBackup } from './backup';
import { applyChanges, buildPayload, noteGone, sumOf, type Sums, type SyncPayload } from './deviceSync';
import { tr } from '../i18n';

const KEY = 'umh_cloud';
const FILE = /mediahub-sync-([a-z0-9]{8,})\.umhb/i;
interface State { id: string; sent?: string; at?: number; seen: Record<string, { tag: string; sums: Sums }> }

function load(): State {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as State | null;
    if (s?.id) return s;
  } catch {
    /* repart de zéro */
  }
  return { id: [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join(''), seen: {} };
}

/** Fichiers déposés par les autres appareils : [appareil, adresse, version] */
export function parseListing(xml: string, dir: string, me: string): [string, string, string][] {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  return [...doc.getElementsByTagNameNS('*', 'response')].flatMap((r): [string, string, string][] => {
    const href = r.getElementsByTagNameNS('*', 'href')[0]?.textContent?.trim() ?? '';
    const m = FILE.exec(href);
    if (!m || m[1] === me) return [];
    const tag = r.getElementsByTagNameNS('*', 'getetag')[0]?.textContent || r.getElementsByTagNameNS('*', 'getlastmodified')[0]?.textContent || '';
    return [[m[1], `${dir}/${m[0]}`, tag]];
  });
}

let running: Promise<{ changed: number }> | null = null;

/** Reprend les changements des autres appareils, puis dépose les siens s'il y en a */
export function cloudSync(): Promise<{ changed: number }> {
  running ??= run().then(
    (r) => {
      backupStore.set((c) => ({ ...c, syncAt: new Date().toISOString(), syncError: undefined }));
      return r;
    },
    (e: Error) => {
      backupStore.set((c) => ({ ...c, syncError: e.message }));
      throw e;
    },
  ).finally(() => (running = null));
  return running;
}

async function run(): Promise<{ changed: number }> {
  const c = backupStore.get();
  const { auth, secret } = await creds(c);
  if (!c.url || !secret) throw new Error(tr("Indique l'adresse du dossier WebDAV"));
  const dir = c.url.replace(/\/+$/, '');
  const headers: Record<string, string> = auth ? { Authorization: basicHeader(auth) } : {};
  const fail = (s: number) => new Error(s === 401 || s === 403 ? tr("Identifiants WebDAV refusés ({0})", [s]) : s === 404 || s === 409 ? tr("Dossier WebDAV introuvable ({0})", [s]) : tr("Erreur WebDAV {0}", [s]));
  const st = load();
  const ls = await httpText(`${dir}/`, { method: 'PROPFIND', headers: { ...headers, Depth: '1', 'Content-Type': 'application/xml' }, rawBody: '<?xml version="1.0"?><D:propfind xmlns:D="DAV:"><D:prop><D:getetag/><D:getlastmodified/></D:prop></D:propfind>', timeoutMs: 20000 });
  if (!ls.ok) throw fail(ls.status);
  let changed = 0;
  let bad = '';
  for (const [dev, url, tag] of parseListing(ls.text, dir, st.id)) {
    if (tag && st.seen[dev]?.tag === tag) continue;
    try {
      const r = await httpText(url, { headers, timeoutMs: 30000 });
      if (!r.ok) throw fail(r.status);
      const got = (await decryptBackup(JSON.parse(r.text) as Record<string, unknown>, secret)) as unknown as SyncPayload;
      const res = await applyChanges(got, st.seen[dev]?.sums ?? {});
      changed += res.changed;
      st.seen[dev] = { tag, sums: res.sums };
    } catch (e) {
      // Fichier d'un appareil réglé avec un autre mot de passe : les autres passent quand même
      bad = (e as Error).message;
    }
  }
  const mine = await buildPayload(false);
  const sum = sumOf({ p: mine.profiles, d: mine.byProfile });
  if (sum !== st.sent) {
    const url = `${dir}/mediahub-sync-${st.id}.umhb`;
    if (st.sent) {
      const r = await httpText(url, { headers, timeoutMs: 30000 });
      if (r.ok) await decryptBackup(JSON.parse(r.text) as Record<string, unknown>, secret).then((p) => noteGone(p as unknown as SyncPayload, mine), () => {});
      else if (r.status !== 404) throw fail(r.status);
    }
    const r = await httpText(url, { method: 'PUT', headers: { ...headers, 'Content-Type': 'application/octet-stream' }, rawBody: await encryptBackup(JSON.stringify(mine), secret), timeoutMs: 40000 });
    if (!r.ok) throw fail(r.status);
    st.sent = sum;
  }
  st.at = Date.now();
  localStorage.setItem(KEY, JSON.stringify(st));
  if (bad) throw new Error(bad);
  return { changed };
}

const MIN = 60_000;
/** Au lancement, au retour dans l'app, en la quittant, et toutes les dix minutes */
export function startCloudSync(): () => void {
  let last = 0;
  const go = (gap: number) => {
    const c = backupStore.get();
    if (!c.sync || !c.url || !c.secret || Date.now() - last < gap || navigator.onLine === false) return;
    last = Date.now();
    void cloudSync().catch(() => {});
  };
  const first = window.setTimeout(() => go(0), 8000);
  const every = window.setInterval(() => !document.hidden && go(9 * MIN), 10 * MIN);
  const seen = () => go(document.hidden ? 15_000 : MIN);
  document.addEventListener('visibilitychange', seen);
  return () => {
    window.clearTimeout(first);
    window.clearInterval(every);
    document.removeEventListener('visibilitychange', seen);
  };
}
