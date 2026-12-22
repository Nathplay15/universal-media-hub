import { checkSource, getSources, providerFor } from '../direct/engine';
import type { DiskSpace } from '../direct/types';
import { createStore, settingsStore } from './store';
import { isKids } from './profiles';
import { notifyUser } from './notify';
import { fmtBytes } from './downloads';
import { tr } from '../i18n';

/** Serveur en panne ou disque presque plein : vérifié toutes les dix minutes tant que l'app tourne */
interface State { fails: number; down: boolean; diskAt?: number }
export const watchStore = createStore<Record<string, State>>('umh_server_watch', {});

const SERVERS = ['jellyfin', 'emby', 'plex', 'subsonic', 'komga', 'kavita', 'audiobookshelf', 'jellyseerr'];
const WEEK = 7 * 86400_000;

/** Deux échecs de suite avant de prévenir ; `back` = le serveur était en panne et répond de nouveau */
export function nextState(prev: State | undefined, ok: boolean): { state: State; tell?: 'down' | 'back' } {
  const p = prev ?? { fails: 0, down: false };
  if (ok) return { state: { ...p, fails: 0, down: false }, tell: p.down ? 'back' : undefined };
  const fails = p.fails + 1;
  if (fails >= 2 && !p.down) return { state: { ...p, fails, down: true }, tell: 'down' };
  return { state: { ...p, fails } };
}

/** Disque presque plein : moins de 5 % ou de 10 Go libres (les petits dossiers système ne comptent pas) */
export function fullDisk(disks: DiskSpace[]): DiskSpace | undefined {
  return disks.filter((d) => d.total > 20e9 && (d.free < d.total * 0.05 || d.free < 10e9)).sort((a, b) => a.free - b.free)[0];
}

/** Adresse de la maison : injoignable en données mobiles, ce n'est pas une panne */
const atHomeOnly = (url: string) => /\/\/(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|[^/]*\.(local|lan|home)\b)/i.test(url);

export async function checkServers(): Promise<void> {
  if (isKids || !settingsStore.get().serverAlerts || !navigator.onLine) return;
  const mobile = (navigator as { connection?: { type?: string } }).connection?.type === 'cellular';
  const list = (await getSources()).filter((s) => s.enabled && SERVERS.includes(s.type) && !(mobile && atHomeOnly(s.baseUrl ?? '')));
  const results = await Promise.all(list.map(async (s) => ({ s, st: await checkSource(s) })));
  // Tout tombe en même temps avec plusieurs serveurs : c'est le réseau du téléphone, pas les serveurs
  if (results.length > 1 && results.every((r) => !r.st.healthy)) return;
  for (const { s, st } of results) {
    const { state, tell } = nextState(watchStore.get()[s.id], st.healthy);
    if (tell === 'down') await notifyUser({ title: tr("{0} ne répond plus", [s.name]), body: st.error ?? tr("Serveur injoignable"), route: '/settings' });
    if (tell === 'back') await notifyUser({ title: s.name, body: tr("Le serveur répond de nouveau") });
    if (st.healthy && Date.now() - (state.diskAt ?? 0) > WEEK) {
      const d = fullDisk(await (await providerFor(s.id)).disks?.().catch(() => []) ?? []);
      if (d) {
        state.diskAt = Date.now();
        await notifyUser({ title: tr("Disque presque plein sur {0}", [s.name]), body: tr("{0} : {1} libres sur {2}", [d.path, fmtBytes(d.free), fmtBytes(d.total)]), route: `/settings/admin?id=${encodeURIComponent(s.id)}` });
      }
    }
    watchStore.set((w) => ({ ...w, [s.id]: state }));
  }
}

export function startServerWatch(): () => void {
  const t = window.setTimeout(() => void checkServers().catch(() => {}), 45_000);
  const id = window.setInterval(() => void checkServers().catch(() => {}), 10 * 60_000);
  return () => {
    window.clearTimeout(t);
    window.clearInterval(id);
  };
}
