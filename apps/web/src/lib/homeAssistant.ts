import type { MediaItem } from '@umh/types';
import { decryptText, encryptText } from '../direct/vault';
import { normalizeBaseUrl } from '../direct/caps';
import { httpText } from '../direct/http';
import { createStore } from './store';
import { tr } from '../i18n';

/**
 * Home Assistant : une scène (ou un script, une automatisation) au lancement, à la pause et à l'arrêt d'un film.
 * Réglage propre à l'appareil : la télé du salon n'allume pas la lampe de la chambre.
 */
export type HaMoment = 'play' | 'pause' | 'stop';
interface HaConfig { url: string; token: string; play: string; pause: string; stop: string }
export const haStore = createStore<HaConfig>('umh_ha', { url: '', token: '', play: '', pause: '', stop: '' });

export interface HaEntity { id: string; name: string }
const KINDS = ['scene', 'script', 'automation'];

async function call(url: string, token: string, path: string, body?: unknown): Promise<string> {
  const r = await httpText(`${normalizeBaseUrl(url)}/api/${path}`, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, body, timeoutMs: 8000 });
  if (r.status === 401 || r.status === 403) throw new Error(tr("Jeton refusé par Home Assistant"));
  if (!r.ok) throw new Error(`Home Assistant : HTTP ${r.status}`);
  return r.text;
}

/** Scènes, scripts et automatisations du serveur */
export async function haEntities(url: string, token: string): Promise<HaEntity[]> {
  const l = JSON.parse(await call(url, token, 'states')) as { entity_id: string; attributes?: { friendly_name?: string } }[];
  return l
    .filter((e) => KINDS.includes(e.entity_id.split('.')[0]))
    .map((e) => ({ id: e.entity_id, name: e.attributes?.friendly_name ?? e.entity_id }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function haConnect(url: string, token: string): Promise<HaEntity[]> {
  const list = await haEntities(url, token);
  const enc = await encryptText(token);
  haStore.set((c) => ({ ...c, url, token: enc }));
  return list;
}
export const haToken = (): Promise<string> => (haStore.get().token ? decryptText(haStore.get().token) : Promise.resolve(''));

export async function haRun(entity: string): Promise<void> {
  const kind = entity.split('.')[0];
  await call(haStore.get().url, await haToken(), `services/${kind}/${kind === 'automation' ? 'trigger' : 'turn_on'}`, { entity_id: entity });
}

let last: HaMoment = 'stop';
let timer = 0;
/** Une pause brève (saut, chargement) et le passage à l'épisode suivant ne déclenchent rien */
export function haMoment(m: HaMoment, run: (e: string) => Promise<void> = haRun): void {
  window.clearTimeout(timer);
  if (m === last) return;
  if (last === 'stop' && m === 'pause') return;
  timer = window.setTimeout(() => {
    last = m;
    const c = haStore.get();
    if (c.url && c.token && c[m]) void run(c[m]).catch(() => {});
  }, m === 'play' ? 0 : m === 'pause' ? 1500 : 4000);
}

/** Films, épisodes et vidéos ; ni bande-annonce, ni chaîne en direct, ni musique */
export const haWants = (it?: MediaItem): boolean => !!it && ['movie', 'episode', 'video'].includes(it.type) && !it.extra?.trailer && !it.extra?.podcast && !it.extra?.isAudio;
