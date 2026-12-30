import type { Library, ListResult, MediaItem, StreamInfo } from '@umh/types';
import type { DirectSource } from '../vault';
import type { DirectProvider, HealthResult } from '../types';
import { httpText } from '../http';
import { normalizeBaseUrl } from '../caps';
import { tr } from '../../i18n';

/** qBittorrent et SABnzbd : suivre les téléchargements du serveur. Rien ne se lit ici. */

export const isFetcher = (t: string): t is 'qbittorrent' | 'sabnzbd' => t === 'qbittorrent' || t === 'sabnzbd';
export type GrabState = 'running' | 'paused' | 'waiting' | 'checking' | 'done' | 'failed';
export interface Grab { id: string; title: string; state: GrabState; /** 0 à 1 */ part: number; size: number; /** Octets par seconde */ speed: number; /** Secondes restantes */ left?: number; error?: string; /** Dans l'historique, plus dans la file (SABnzbd) */ past?: boolean }
export interface Grabs { list: Grab[]; speed: number; /** Toute la file est arrêtée */ paused: boolean }

export function qbState(s: string): GrabState {
  if (s === 'error' || s === 'missingFiles') return 'failed';
  if (s === 'pausedDL' || s === 'stoppedDL') return 'paused';
  if (/UP$/.test(s) && s !== 'checkingUP' || s === 'uploading') return 'done';
  if (/^(checking|allocating|moving)/.test(s)) return 'checking';
  return s === 'downloading' || s === 'forcedDL' ? 'running' : 'waiting';
}
/** « 1:02:03 » ou « 2:01:02:03 » (jours) */
export const secsOf = (t?: string): number | undefined => {
  const p = (t ?? '').split(':').map(Number);
  return p.length < 2 || p.length > 4 || !p.every(Number.isFinite) ? undefined : [86400, 3600, 60, 1].slice(-p.length).reduce((a, w, i) => a + w * p[i], 0) || undefined;
};

type Torrent = { hash: string; name: string; state: string; progress: number; size: number; dlspeed: number; eta: number; added_on: number };
type SabJob = { nzo_id: string; filename?: string; name?: string; percentage?: string; mb?: string; mbleft?: string; timeleft?: string; status: string; bytes?: number; fail_message?: string };

const sessions = new Map<string, Promise<string>>();

export class FetchClient {
  private base: string;
  constructor(public source: DirectSource) {
    this.base = normalizeBaseUrl(source.baseUrl ?? '');
  }

  /* ---------------------------------------------------------- qBittorrent */

  private login(): Promise<string> {
    const key = `${this.source.id}|${this.base}|${this.source.username}|${this.source.password}`;
    let p = sessions.get(key);
    if (!p) {
      p = httpText(`${this.base}/api/v2/auth/login`, {
        method: 'POST', rawBody: new URLSearchParams({ username: this.source.username ?? '', password: this.source.password ?? '' }).toString(),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Referer: this.base }, timeoutMs: 15000,
      }).then((r) => {
        if (r.status === 403) throw new Error(tr("Trop d'essais ratés : qBittorrent bloque cet appareil pour un moment"));
        if (r.status === 401 || /^fails/i.test(r.text)) throw new Error(tr("Identifiant ou mot de passe incorrect"));
        if (!r.ok) throw new Error(tr("Erreur HTTP {0}", [r.status]));
        const raw = Object.entries(r.headers).find(([k]) => k.toLowerCase() === 'set-cookie')?.[1] ?? '';
        return /(?:QBT_)?SID[\w]*=[^;,\s]+/.exec(raw)?.[0] ?? '';
      });
      sessions.set(key, p);
      p.catch(() => sessions.delete(key));
    }
    return p;
  }
  private async qb(path: string, form?: Record<string, string>, again = true): Promise<{ status: number; ok: boolean; text: string }> {
    const cookie = this.source.username || this.source.password ? await this.login() : '';
    const r = await httpText(`${this.base}/api/v2/${path}`, {
      method: form ? 'POST' : 'GET', rawBody: form && new URLSearchParams(form).toString(),
      headers: { Referer: this.base, ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}), ...(cookie ? { Cookie: cookie } : {}) }, timeoutMs: 15000,
    });
    if (r.status === 401 || r.status === 403) {
      // Session expirée : une seule reconnexion
      sessions.clear();
      if (again && cookie) return this.qb(path, form, false);
      throw new Error(tr("Identifiant ou mot de passe incorrect"));
    }
    return r;
  }

  /* -------------------------------------------------------------- SABnzbd */

  private async sab<T>(q: Record<string, string>): Promise<T> {
    const r = await httpText(`${this.base}/api?${new URLSearchParams({ ...q, output: 'json', apikey: this.source.token ?? '' })}`, { headers: { Accept: 'application/json' }, timeoutMs: 15000 });
    if (r.status === 403 || /api key/i.test(r.text.slice(0, 200))) throw new Error(tr("Clé API refusée"));
    if (!r.ok) throw new Error(tr("Erreur HTTP {0}", [r.status]));
    try {
      return JSON.parse(r.text) as T;
    } catch {
      throw new Error(tr("Réponse inattendue : vérifie l'adresse"));
    }
  }

  /* ------------------------------------------------------------- Commun */

  async version(): Promise<string> {
    if (!this.base) throw new Error(tr("Adresse du serveur manquante"));
    if (this.source.type === 'sabnzbd') {
      // La file demande la clé ; la version seule la donnerait à tout le monde
      return (await this.sab<{ queue: { version?: string } }>({ mode: 'queue', limit: '1' })).queue?.version ?? '';
    }
    const r = await this.qb('app/version');
    if (!r.ok || !/^v?\d/.test(r.text)) throw new Error(tr("Réponse inattendue : vérifie l'adresse"));
    return r.text.trim().replace(/^v/, '');
  }

  async list(): Promise<Grabs> {
    if (this.source.type === 'sabnzbd') {
      const [q, h] = await Promise.all([
        this.sab<{ queue: { paused?: boolean; kbpersec?: string; slots?: SabJob[] } }>({ mode: 'queue', limit: '100' }),
        this.sab<{ history: { slots?: SabJob[] } }>({ mode: 'history', limit: '20' }).catch(() => ({ history: { slots: [] as SabJob[] } })),
      ]);
      const speed = Number(q.queue.kbpersec ?? 0) * 1024 || 0;
      const jobs = (q.queue.slots ?? []).map((s): Grab => {
        const on = s.status === 'Downloading' && !q.queue.paused;
        return { id: s.nzo_id, title: s.filename ?? '', state: on ? 'running' : s.status === 'Paused' || q.queue.paused ? 'paused' : /check|fetch|grab|verif/i.test(s.status) ? 'checking' : 'waiting', part: Number(s.percentage ?? 0) / 100 || 0, size: Number(s.mb ?? 0) * 1048576 || 0, speed: on ? speed : 0, left: on ? secsOf(s.timeleft) : undefined };
      });
      const past = (h.history?.slots ?? []).map((s): Grab => ({ id: s.nzo_id, title: s.name ?? '', state: s.status === 'Failed' ? 'failed' : s.status === 'Completed' ? 'done' : 'checking', part: 1, size: s.bytes ?? 0, speed: 0, past: true, error: s.fail_message || undefined }));
      return { list: [...jobs, ...past], speed, paused: !!q.queue.paused };
    }
    const r = await this.qb('torrents/info?sort=added_on&reverse=true');
    if (!r.ok) throw new Error(tr("Erreur HTTP {0}", [r.status]));
    let all: Torrent[];
    try { all = JSON.parse(r.text) as Torrent[]; } catch { throw new Error(tr("Réponse inattendue : vérifie l'adresse")); }
    const list = all.map((t): Grab => ({ id: t.hash, title: t.name, state: qbState(t.state), part: t.progress ?? 0, size: t.size ?? 0, speed: qbState(t.state) === 'done' ? 0 : t.dlspeed ?? 0, left: t.eta > 0 && t.eta < 8640000 && qbState(t.state) === 'running' ? t.eta : undefined }));
    const open = list.filter((g) => g.state !== 'done' && g.state !== 'failed');
    return { list, speed: list.reduce((a, g) => a + g.speed, 0), paused: open.length > 0 && open.every((g) => g.state === 'paused') };
  }

  /** Pause ou reprise d'un téléchargement, ou de tous ceux qui ne sont pas finis */
  async pause(on: boolean, one?: Grab): Promise<void> {
    if (this.source.type === 'sabnzbd') {
      await this.sab(one ? { mode: 'queue', name: on ? 'pause' : 'resume', value: one.id } : { mode: on ? 'pause' : 'resume' });
      return;
    }
    // Jamais « all » : les torrents finis continuent d'être partagés comme la personne l'a réglé
    const hashes = one ? one.id : (await this.list()).list.filter((g) => g.state !== 'done' && g.state !== 'failed' && (g.state === 'paused') !== on).map((g) => g.id).join('|');
    if (!hashes) return;
    // Noms différents avant qBittorrent 5
    let r = await this.qb(on ? 'torrents/stop' : 'torrents/start', { hashes });
    if (r.status === 404) r = await this.qb(on ? 'torrents/pause' : 'torrents/resume', { hashes });
    if (!r.ok) throw new Error(tr("Erreur HTTP {0}", [r.status]));
  }

  /** Retire de la liste ; un téléchargement fini garde ses fichiers */
  async remove(g: Grab): Promise<void> {
    const over = g.state === 'done';
    if (this.source.type === 'sabnzbd') {
      await this.sab({ mode: g.past ? 'history' : 'queue', name: 'delete', value: g.id, del_files: over ? '0' : '1' });
      return;
    }
    const r = await this.qb('torrents/delete', { hashes: g.id, deleteFiles: String(!over) });
    if (!r.ok) throw new Error(tr("Erreur HTTP {0}", [r.status]));
  }
}

export class FetchDirect implements DirectProvider {
  constructor(public source: DirectSource) {}
  async health(): Promise<HealthResult> {
    if (this.source.type === 'sabnzbd' && !this.source.token) return { ok: false, error: tr("Renseigne la clé API") };
    try {
      return { ok: true, detail: `${this.source.type === 'sabnzbd' ? 'SABnzbd' : 'qBittorrent'} · v${await new FetchClient(this.source).version()}` };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }
  async listLibraries(): Promise<Library[]> { return []; }
  async listItems(): Promise<ListResult> { return { items: [], total: 0 }; }
  async getItem(): Promise<MediaItem | null> { return null; }
  async getChildren(): Promise<MediaItem[]> { return []; }
  async search(): Promise<MediaItem[]> { return []; }
  async getStreamInfo(): Promise<StreamInfo> { throw new Error(tr("Ce serveur ne sert pas de fichiers")); }
}
