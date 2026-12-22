/**
 * Reconnaît le générique d'une série à l'oreille, sans que le serveur l'ait repéré : le passage commun au début
 * de deux épisodes est appris, puis retrouvé dans les suivants. Tout reste sur l'appareil.
 */
import { createStore } from './store';

/** Durée d'une empreinte (voir SoundPrint.java) */
export const HOP = 1024 / 11025;
/** Le générique est cherché dans les dix premières minutes */
const SPAN = 600;
const MIN = 15;
const MAX = 160;
/** Séries gardées en mémoire */
const KEEP = 40;
/** Débuts d'épisodes gardés en attendant le deuxième (35 Ko chacun) */
const WAITING = 8;

interface Known {
  /** Épisode écouté */
  ref: string;
  /** Début de cet épisode, tant que le générique n'est pas connu */
  heard?: string;
  /** Empreinte du générique */
  tune?: string;
  at: number;
}

export const introStore = createStore<Record<string, Known>>('umh_intros', {});

export const pack = (a: Int32Array): string => {
  const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  let s = '';
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return btoa(s);
};

export const unpack = (s: string): Int32Array => {
  const t = atob(s);
  const b = new Uint8Array(t.length);
  for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i);
  return new Int32Array(b.buffer);
};

export function bits(x: number): number {
  x -= (x >>> 1) & 0x55555555;
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

/** Fenêtre de comparaison : 3 s */
const WIN = Math.round(3 / HOP);
/** En dessous, un passage commun n'est pas un générique */
const MINRUN = Math.round(MIN / HOP);
/** Part de bits différents en dessous de laquelle deux passages sont le même son (0,5 = sans rapport) */
const SAME = 0.33;

/** Le plus long passage commun (en empreintes). 0 = pas de mesure. */
export function common(a: Int32Array, b: Int32Array): { a: number; b: number; len: number } | null {
  // Chaque décalage possible, par blocs de 3 s et une empreinte sur quatre : le plus long passage ressemblant
  const tries: [number, number][] = [];
  for (let d = MINRUN - b.length; d <= a.length - MINRUN; d++) {
    let run = 0;
    let top = 0;
    for (let j = Math.max(0, -d); j + 32 <= Math.min(b.length, a.length - d); j += 32) {
      let x = 0;
      for (let k = j; k < j + 32; k += 4) x += a[k + d] && b[k] ? bits(a[k + d] ^ b[k]) : 16;
      run = x < 256 * 0.36 ? run + 1 : 0;
      if (run > top) top = run;
    }
    if (top >= 3) tries.push([d, top]);
  }
  tries.sort((x, y) => y[1] - x[1]).splice(8);
  let best: { a: number; b: number; len: number } | null = null;
  for (const [d] of tries) {
    const from = Math.max(0, -d);
    const to = Math.min(b.length, a.length - d);
    let sum = 0;
    let start = -1;
    const cost = (j: number) => (a[j + d] && b[j] ? bits(a[j + d] ^ b[j]) : 16);
    for (let j = from; j <= to; j++) {
      if (j < to) sum += cost(j);
      if (j - WIN >= from) sum -= cost(j - WIN);
      const ok = j < to && j - from >= WIN - 1 && sum / (WIN * 32) < SAME;
      if (ok && start < 0) start = j - WIN + 1;
      if (!ok && start >= 0) {
        // La fenêtre déborde un peu de chaque côté du passage : elle reste bonne à moitié dehors
        const len = j - start;
        if (!best || len > best.len) best = { a: start + d, b: start, len };
        start = -1;
      }
    }
  }
  if (!best) return null;
  // Bords resserrés : on retire ce qui ne se ressemble plus
  const off = best.a - best.b;
  const near = (j: number, dir: 1 | -1) => {
    let s = 0;
    for (let k = 0; k < 6; k++) {
      const x = j + k * dir;
      s += a[x + off] && b[x] ? bits(a[x + off] ^ b[x]) : 16;
    }
    return s / (6 * 32) < SAME;
  };
  let s = best.b;
  let e = best.b + best.len - 1;
  while (e - s > 12 && !near(s, 1)) s++;
  while (e - s > 12 && !near(e, -1)) e--;
  return { a: s + off, b: s, len: e - s + 1 };
}

/** Le générique connu est-il en train de passer ? Renvoie le rang dans `tune` du dernier son entendu, ou -1 */
export function locate(tune: Int32Array, last: Int32Array): number {
  const n = last.length;
  if (n < 12 || tune.length < n) return -1;
  let best = -1;
  let score = 32 * n * 0.3;
  for (let i = 0; i + n <= tune.length; i++) {
    let s = 0;
    for (let k = 0; k < n && s < score; k++) s += last[k] && tune[i + k] ? bits(last[k] ^ tune[i + k]) : 16;
    if (s < score) {
      score = s;
      best = i + n - 1;
    }
  }
  return best;
}

/** À l'écoute d'un épisode pendant sa lecture */
export class IntroEar {
  private heard = new Int32Array(Math.ceil(SPAN / HOP));
  private tune: Int32Array | null;
  private found = false;

  constructor(
    private show: string,
    private ref: string,
    private on: (seg: { start: number; end: number }) => void,
  ) {
    const k = introStore.get()[show];
    this.tune = k?.tune ? unpack(k.tune) : null;
  }

  /** Encore utile à cet instant de la vidéo ? */
  wants(at: number): boolean {
    return at < SPAN && !(this.found && this.tune);
  }

  feed(at: number, prints: number[]): void {
    const i0 = Math.round(at / HOP);
    prints.forEach((p, k) => {
      if (i0 + k >= 0 && i0 + k < this.heard.length) this.heard[i0 + k] = p;
    });
    if (!this.tune || this.found) return;
    const end = Math.min(this.heard.length, i0 + prints.length);
    const last = this.heard.subarray(Math.max(0, end - 24), end);
    const k = locate(this.tune, last);
    if (k < 0) return;
    this.found = true;
    const now = end * HOP;
    this.on({ start: Math.max(0, now - (k + 1) * HOP), end: now + (this.tune.length - k - 1) * HOP });
  }

  /** Fin de l'écoute : garde le début de cet épisode, ou apprend le générique si on en connaît un autre */
  done(): void {
    let n = this.heard.length;
    while (n > 0 && !this.heard[n - 1]) n--;
    if (this.tune || n < 60 / HOP) return;
    const mine = this.heard.slice(0, n);
    const k = introStore.get()[this.show];
    let next: Known = { ref: this.ref, heard: pack(mine), at: Date.now() };
    if (k?.heard) {
      if (k.ref === this.ref) {
        if (unpack(k.heard).length >= n) return;
      } else {
        const c = common(unpack(k.heard), mine);
        if (c && c.len * HOP >= MIN && c.len * HOP <= MAX) next = { ref: this.ref, tune: pack(mine.slice(c.b, c.b + c.len)), at: Date.now() };
      }
    }
    introStore.set((all) => trim({ ...all, [this.show]: next }));
  }
}

function trim(all: Record<string, Known>): Record<string, Known> {
  let waiting = 0;
  return Object.fromEntries(
    Object.entries(all)
      .sort((a, b) => b[1].at - a[1].at)
      .slice(0, KEEP)
      .filter(([, k]) => !k.heard || ++waiting <= WAITING),
  );
}
