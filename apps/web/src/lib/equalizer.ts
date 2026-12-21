/**
 * Égaliseur 10 bandes pour la musique (Web Audio : filtres en cloche, plateaux aux extrémités).
 * Un élément <audio> branché sur Web Audio ne peut plus être débranché, et une source sans en-têtes CORS
 * y devient muette : le lecteur vérifie donc la source avant de brancher (voir eqSafe).
 */
import { settingsStore, setSetting } from './store';
import { tr } from '../i18n';

export const EQ_BANDS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export const EQ_MAX = 12;

export const EQ_PRESETS: { id: string; label: () => string; gains: number[] }[] = [
  { id: 'flat', label: () => tr("Neutre"), gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { id: 'bass', label: () => tr("Basses renforcées"), gains: [6, 5.5, 4.5, 3, 1, 0, 0, 0, 0, 0] },
  { id: 'treble', label: () => tr("Aigus renforcés"), gains: [0, 0, 0, 0, 0, 1, 2.5, 4, 5, 6] },
  { id: 'vocal', label: () => tr("Voix"), gains: [-2, -2, -1, 1, 3, 4, 3.5, 2, 0, -1] },
  { id: 'rock', label: () => tr("Rock"), gains: [5, 4, 3, 1, -1, -1, 1, 3, 4, 5] },
  { id: 'pop', label: () => tr("Pop"), gains: [-1, 0, 2, 3.5, 4, 3, 1, 0, -1, -1] },
  { id: 'electronic', label: () => tr("Électro"), gains: [5, 4.5, 2, 0, -2, 1, 0, 1.5, 4, 5] },
  { id: 'jazz', label: () => tr("Jazz"), gains: [3, 2, 1, 2, -1.5, -1.5, 0, 1.5, 3, 3.5] },
  { id: 'classical', label: () => tr("Classique"), gains: [4, 3, 2, 1, -1, -1, 0, 2, 3, 4] },
  { id: 'loudness', label: () => tr("Petit volume"), gains: [6, 4, 2, 0, -1, -1, 0, 2, 4, 5] },
];

let ctx: AudioContext | null = null;
let filters: BiquadFilterNode[] = [];
let pre: GainNode | null = null;
const routed = new WeakSet<HTMLMediaElement>();

export const isRouted = (a: HTMLMediaElement) => routed.has(a);

function apply(): void {
  if (!ctx || !pre) return;
  const s = settingsStore.get();
  const on = s.eqEnabled;
  const t = ctx.currentTime;
  filters.forEach((f, i) => f.gain.setTargetAtTime(on ? s.eqGains[i] ?? 0 : 0, t, 0.03));
  // Préampli, et marge automatique pour ne pas saturer quand des bandes sont fortement relevées
  const peak = on ? Math.max(0, ...s.eqGains) : 0;
  const db = on ? s.eqPreamp - peak * 0.5 : 0;
  pre.gain.setTargetAtTime(Math.pow(10, db / 20), t, 0.03);
}

/** Branche l'élément audio sur l'égaliseur (une seule fois par élément) */
export function routeThroughEq(a: HTMLMediaElement): boolean {
  if (routed.has(a)) return true;
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return false;
    if (!ctx) {
      ctx = new AC();
      pre = ctx.createGain();
      filters = EQ_BANDS.map((f, i) => {
        const b = ctx!.createBiquadFilter();
        b.type = i === 0 ? 'lowshelf' : i === EQ_BANDS.length - 1 ? 'highshelf' : 'peaking';
        b.frequency.value = f;
        b.Q.value = 1.4;
        return b;
      });
      let node: AudioNode = pre;
      for (const f of filters) {
        node.connect(f);
        node = f;
      }
      node.connect(ctx.destination);
      settingsStore.subscribe(apply);
    }
    ctx.createMediaElementSource(a).connect(pre!);
    routed.add(a);
    apply();
    return true;
  } catch {
    return false;
  }
}

/** À appeler au moment de lancer la lecture (Android suspend le contexte audio sans geste) */
export function resumeEq(): void {
  if (ctx && ctx.state !== 'running') void ctx.resume().catch(() => undefined);
}

const corsCache = new Map<string, Promise<boolean>>();

/** Le serveur autorise-t-il la lecture « cross-origin » de ce flux ? (résultat mis en cache par serveur) */
export function corsOk(url: string): Promise<boolean> {
  let origin: string;
  try {
    origin = new URL(url, location.href).origin;
  } catch {
    return Promise.resolve(false);
  }
  if (origin === location.origin || url.startsWith('blob:')) return Promise.resolve(true);
  let p = corsCache.get(origin);
  if (!p) {
    const ac = new AbortController();
    const timer = window.setTimeout(() => ac.abort(), 6000);
    p = fetch(url, { mode: 'cors', signal: ac.signal, cache: 'no-store' })
      .then((r) => {
        ac.abort(); // seuls les en-têtes nous intéressent
        return r.ok || r.status === 206;
      })
      .catch(() => false)
      .finally(() => window.clearTimeout(timer));
    corsCache.set(origin, p);
  }
  return p;
}

export function setEqGain(i: number, db: number): void {
  const g = [...settingsStore.get().eqGains];
  g[i] = Math.max(-EQ_MAX, Math.min(EQ_MAX, Math.round(db * 2) / 2));
  setSetting('eqGains', g);
  setSetting('eqPreset', 'custom');
}

export function setEqPreset(id: string): void {
  const p = EQ_PRESETS.find((x) => x.id === id);
  if (!p) return;
  setSetting('eqGains', [...p.gains]);
  setSetting('eqPreset', id);
}
