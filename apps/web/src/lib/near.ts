/** Autres appareils de la maison qui ont ouvert l'app : annoncés sur le Wi-Fi, puis reliés avec l'accord de celui qui reçoit */
import { Capacitor } from '@capacitor/core';
import { deviceName } from '../direct/caps';
import { httpText } from '../direct/http';
import { Pair } from '../plugins';
import { toast } from '../ui/toast';
import { tr } from '../i18n';
import { createStore, settingsStore } from './store';

export type NearKind = 'music' | 'files';
export interface Near { id: string; kind: NearKind; name: string; url: string }
export const nearStore = createStore<Near[]>('', [], false);
export const nearAvailable = (): boolean => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Pair');
/** « Pixel 7 », « SM-G991B », « AFTMM »… tel que la page le voit */
export const modelOf = (ua: string): string => /Android [\d.]+; (?:[a-z]{2}-[a-z]{2}; )?([^;)]+?)(?: Build\/[^;)]*)?(?:; wv)?\)/i.exec(ua)?.[1].trim() ?? '';
export const myName = (): string => {
  const m = modelOf(navigator.userAgent);
  return settingsStore.get().nearName.trim() || (m.length > 1 ? m : deviceName());
};

/** Secret de cet appareil, valable jusqu'à la fermeture de l'app */
const me = Array.from(crypto.getRandomValues(new Uint8Array(12)), (x) => x.toString(16).padStart(2, '0')).join('');

/** Cherche les appareils ; renvoie de quoi arrêter */
export function browseNear(): () => void {
  let sub: { remove: () => Promise<void> } | undefined;
  let off = false;
  nearStore.set([]);
  void Pair.addListener('near', (e) =>
    nearStore.set((l) => {
      const rest = l.filter((n) => n.id !== e.id && n.url !== e.url);
      return e.lost || !e.url ? rest : [...rest, { id: e.id, kind: e.kind as NearKind, name: e.name || '?', url: e.url }];
    }),
  ).then((h) => {
    if (off) return void h.remove();
    sub = h;
    void Pair.browse().catch(() => {});
  });
  return () => {
    off = true;
    void sub?.remove();
    void Pair.browseStop().catch(() => {});
  };
}

export type Question = { t: string } & Record<string, unknown>;
export async function askNear<T>(url: string, q: Question): Promise<T> {
  const r = await httpText(url.replace('/?', '/ask?'), { method: 'POST', rawBody: JSON.stringify({ ...q, me, name: myName() }), headers: { 'Content-Type': 'text/plain' }, timeoutMs: 16_000 });
  if (!r.ok) throw new Error(tr("L'autre appareil ne répond pas"));
  return JSON.parse(r.text) as T;
}

/** Demande la permission, et attend que la personne en face réponde */
export async function knock(url: string, q: Question, alive: () => boolean): Promise<boolean> {
  for (let i = 0; i < 60 && alive(); i++) {
    const r = await askNear<{ ok?: boolean; no?: boolean }>(url, q);
    if (r.ok) return true;
    if (r.no) throw new Error(tr("Demande refusée"));
    await new Promise((f) => window.setTimeout(f, 1500));
  }
  return false;
}

export interface Visitor { me: string; name: string; what?: string }
/** Porte d'entrée : qui a demandé, qui a été accepté */
export interface Door { address: string; code: string; waiting: Visitor[]; inside: Visitor[] }

const CHARS = 'abcdefghjkmnpqrstuvwxyz23456789';

export class Reception {
  readonly store = createStore<Door | null>('', null, false);
  private sub?: { remove: () => Promise<void> };
  /** Les demandes sont déjà sous les yeux de la personne : pas de bandeau en plus */
  watched = false;
  private refused = new Set<string>();

  /** `answer` ne reçoit que les questions des appareils acceptés ; `label` est la phrase montrée à la première demande */
  constructor(
    private readonly kind: NearKind,
    private readonly label: (q: Question, name: string) => string,
    private readonly answer: (q: Question, me: string) => Promise<unknown>,
  ) {}

  async open(): Promise<void> {
    if (this.store.get()) return;
    this.refused.clear();
    this.sub = await Pair.addListener('ask', (e) => {
      if (e.id !== this.kind) return;
      void this.reply(e.q)
        .catch(() => ({}))
        .then((body) => Pair.reply({ id: this.kind, rid: e.rid, body: JSON.stringify(body) }))
        .catch(() => {});
    });
    try {
      const token = Array.from(crypto.getRandomValues(new Uint8Array(8)), (x) => CHARS[x % CHARS.length]).join('');
      const r = await Pair.start({ id: this.kind, page: '', done: '', token, name: myName() });
      this.store.set({ address: `${r.ip}:${r.port}`, code: token, waiting: [], inside: [] });
    } catch (e) {
      await this.close();
      throw e;
    }
  }

  async close(): Promise<void> {
    void this.sub?.remove();
    this.sub = undefined;
    this.store.set(null);
    await Pair.stop({ id: this.kind }).catch(() => {});
  }

  accept(v: Visitor): void {
    this.store.set((d) => d && { ...d, waiting: d.waiting.filter((x) => x.me !== v.me), inside: [...d.inside.filter((x) => x.me !== v.me), v] });
  }

  refuse(v: Visitor): void {
    this.refused.add(v.me);
    this.store.set((d) => d && { ...d, waiting: d.waiting.filter((x) => x.me !== v.me), inside: d.inside.filter((x) => x.me !== v.me) });
  }

  async reply(raw: string): Promise<unknown> {
    const q = JSON.parse(raw) as Question & { me?: string; name?: string };
    const d = this.store.get();
    if (!d || typeof q.me !== 'string' || q.me.length < 16) return {};
    if (this.refused.has(q.me)) return { no: true };
    if (q.t === 'bye') {
      this.store.set({ ...d, inside: d.inside.filter((x) => x.me !== q.me), waiting: d.waiting.filter((x) => x.me !== q.me) });
      return {};
    }
    const knocking = q.t === 'join' || q.t === 'offer';
    if (d.inside.some((x) => x.me === q.me)) return knocking ? { ok: true } : this.answer(q, q.me);
    if (!knocking) return { no: true };
    if (!d.waiting.some((x) => x.me === q.me) && d.waiting.length < 5) {
      const name = String(q.name ?? '?').slice(0, 40);
      const v = { me: q.me, name, what: this.label(q, name) };
      this.store.set({ ...d, waiting: [...d.waiting, v] });
      if (!this.watched) toast(v.what, 'info', { label: tr("Accepter"), run: () => this.accept(v) }, 12_000);
    }
    return { wait: true };
  }
}
