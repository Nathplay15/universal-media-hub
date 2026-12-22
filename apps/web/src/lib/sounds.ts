import { Capacitor } from '@capacitor/core';
import type { MediaItem } from '@umh/types';
import type { StreamInfo } from '@umh/types';
import type { DirectProvider } from '../direct/types';
import type { DirectSource } from '../direct/vault';
import { Music } from '../plugins';
import { tr } from '../i18n';

/**
 * Sons d'ambiance : fabriqués sur l'appareil (aucun fichier à télécharger), en boucle sans raccord audible.
 * Ils passent par le lecteur de musique : écran éteint, notification et minuterie comprises.
 */
export type SoundId = 'rain' | 'storm' | 'waves' | 'wind' | 'fire' | 'night' | 'fan' | 'white';
export const SOUNDS: { id: SoundId; name: string; color: string }[] = [
  { id: 'rain', name: tr("Pluie"), color: 'linear-gradient(135deg,#4b79a1,#283e51)' },
  { id: 'storm', name: tr("Orage au loin"), color: 'linear-gradient(135deg,#536976,#292e49)' },
  { id: 'waves', name: tr("Vagues"), color: 'linear-gradient(135deg,#2193b0,#6dd5ed)' },
  { id: 'wind', name: tr("Vent"), color: 'linear-gradient(135deg,#83a4d4,#5c7ea8)' },
  { id: 'fire', name: tr("Feu de cheminée"), color: 'linear-gradient(135deg,#f12711,#f5af19)' },
  { id: 'night', name: tr("Nuit d'été"), color: 'linear-gradient(135deg,#134e5e,#71b280)' },
  { id: 'fan', name: tr("Ventilateur"), color: 'linear-gradient(135deg,#606c88,#3f4c6b)' },
  { id: 'white', name: tr("Bruit blanc doux"), color: 'linear-gradient(135deg,#8e9eab,#b8c0c4)' },
];

export const soundItem = (id: SoundId): MediaItem => ({
  id: `sound:${id}`, provider: 'sound', type: 'track', title: SOUNDS.find((s) => s.id === id)?.name ?? id, artist: tr("Sons pour dormir"),
  // `trailer` : ni historique, ni statistiques, ni reprise
  extra: { ambient: true, trailer: true },
});

export const RATE = 32000;
const SECS = 32; // toutes les ondulations y font un nombre entier de tours : la boucle ne s'entend pas
const FADE = 2;

type Voice = (n: number) => number;
const rnd = () => Math.random() * 2 - 1;
/** Passe-bas du premier ordre */
const low = (hz: number) => {
  const k = 1 - Math.exp((-2 * Math.PI * hz) / RATE);
  let y = 0;
  return (x: number, m = 1) => (y += k * m * (x - y));
};
/** Ondulation lente entre 0 et 1 : `turns` tours par boucle */
const slow = (turns: number, phase = 0): Voice => (n) => 0.5 - 0.5 * Math.cos(2 * Math.PI * ((turns * n) / (RATE * SECS) + phase));

/** Bruits brefs tirés au hasard (gouttes, crépitements) */
const pops = (perSec: number, decayMs: number, loud: number) => {
  let e = 0;
  let s = 1;
  const d = Math.exp(-1 / ((decayMs / 1000) * RATE));
  return () => {
    if (Math.random() < perSec / RATE) {
      e = loud * (0.25 + Math.random() ** 3);
      s = Math.random() < 0.5 ? 1 : -1;
    }
    e *= d;
    return s * e * (0.4 + 0.6 * Math.random());
  };
};

function voice(id: SoundId, side: number): Voice {
  const a = low(500);
  const b = low(500);
  const c = low(4000);
  const p = side * 0.13;
  switch (id) {
    case 'rain':
    case 'storm': {
      const drops = pops(38, 5, 0.5);
      const hiss = low(6500);
      const rumble = low(70);
      const rumble2 = low(120);
      const g1 = slow(3, p);
      return (n) => {
        const w = rnd();
        const rain = (hiss(w) - a(w) * 0.6) * (0.2 + 0.05 * g1(n)) + c(drops()) * 0.35;
        if (id === 'rain') return rain;
        // Deux grondements par boucle : montée rapide, longue traîne
        const t = n / RATE;
        const roll = [6, 21].reduce((v, at) => v + (t > at ? Math.min(1, (t - at) / 0.5) * Math.exp(-(t - at) / 2.6) : 0), 0);
        return rain * 0.75 + rumble2(rumble(rnd())) * roll * 9 * (0.6 + 0.4 * Math.sin(t * 5 + side));
      };
    }
    case 'waves': {
      const w1 = slow(4, p * 0.3);
      const w2 = slow(3, 0.4 + p * 0.3);
      return (n) => {
        const w = rnd();
        const k = w1(n) ** 2.2;
        const j = w2(n) ** 2.6;
        return b(w) * (0.35 + 1.1 * k + 0.7 * j) + (c(w) - a(w)) * (0.03 + 0.22 * k * k + 0.12 * j);
      };
    }
    case 'wind': {
      const g1 = slow(3, p);
      const g2 = slow(5, 0.3 - p);
      return (n) => {
        const g = 0.25 + 0.55 * g1(n) + 0.3 * g2(n);
        const x = rnd();
        return (a(x, 0.5 + 1.1 * g) - b(x, 0.12) * 0.4) * g * 1.5;
      };
    }
    case 'fire': {
      const snap = pops(7, 4, 1);
      const tick = pops(26, 1.5, 0.45);
      const deep = low(160);
      const g1 = slow(9, p);
      return (n) => deep(rnd()) * (1.1 + 0.5 * g1(n)) + c(snap()) * 0.8 + tick() * 0.35;
    }
    case 'night': {
      const f = 4300 + side * 180;
      const soft = low(900);
      return (n) => {
        const t = n / RATE;
        // Grillon : trois notes brèves, un silence
        const q = (t * 1.25 + side * 0.4) % 1;
        const on = q < 0.36 ? Math.sin(Math.PI * ((q / 0.12) % 1)) ** 2 : 0;
        const far = Math.max(0, Math.sin(2 * Math.PI * 13 * t + side)) ** 2 * 0.012;
        return soft(rnd()) * 0.16 + Math.sin(2 * Math.PI * f * t) * on * 0.045 + Math.sin(2 * Math.PI * 3600 * t) * far;
      };
    }
    case 'fan': {
      const deep = low(300);
      return (n) => deep(rnd()) * 1.3 + Math.sin((2 * Math.PI * 96 * n) / RATE) * 0.018 + a(rnd()) * 0.25;
    }
    default: {
      const soft = low(2600);
      return () => soft(rnd()) * 0.42;
    }
  }
}

/** Boucle prête à jouer (WAV stéréo 16 bits) ; la fin est fondue dans le début */
export async function renderSound(id: SoundId, secs = SECS): Promise<Uint8Array> {
  const len = RATE * secs;
  const f = RATE * Math.min(FADE, secs / 4);
  const ch: Float32Array[] = [];
  for (const side of [0, 1]) {
    const v = voice(id, side);
    for (let i = 0; i < 4000; i++) v(0); // filtres stabilisés
    const x = new Float32Array(len + f);
    for (let i = 0; i < len + f; i++) {
      x[i] = v(i % len);
      // Par petits bouts : l'interface reste fluide pendant le calcul
      if (i % (RATE / 2) === 0) await new Promise((r) => setTimeout(r));
    }
    // Le début reçoit la suite de la fin : à la jonction, les deux bruits se croisent à puissance constante
    for (let i = 0; i < f; i++) {
      const k = i / f;
      x[i] = x[i] * Math.sqrt(k) + x[len + i] * Math.sqrt(1 - k);
    }
    ch.push(x);
  }
  let sum = 0;
  for (const x of ch) for (let i = 0; i < len; i += 7) sum += x[i] * x[i];
  // Même volume moyen pour tous
  const gain = 0.075 / Math.sqrt(sum / ((2 * len) / 7) || 1);
  const out = new DataView(new ArrayBuffer(44 + len * 4));
  const str = (o: number, s: string) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  out.setUint32(4, 36 + len * 4, true);
  str(8, 'WAVEfmt ');
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, 2, true);
  out.setUint32(24, RATE, true);
  out.setUint32(28, RATE * 4, true);
  out.setUint16(32, 4, true);
  out.setUint16(34, 16, true);
  str(36, 'data');
  out.setUint32(40, len * 4, true);
  for (let i = 0; i < len; i++) for (let c = 0; c < 2; c++) out.setInt16(44 + i * 4 + c * 2, Math.round(32000 * Math.tanh(ch[c][i] * gain)), true);
  return new Uint8Array(out.buffer);
}

const b64 = (u: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};
const urls = new Map<string, string>();

export class SoundsDirect implements DirectProvider {
  constructor(public source: DirectSource) {}
  async health() {
    return { ok: true };
  }
  async listLibraries() {
    return [];
  }
  async listItems() {
    return { items: SOUNDS.map((s) => soundItem(s.id)), total: SOUNDS.length };
  }
  async getItem(id: string) {
    return SOUNDS.some((s) => s.id === id) ? soundItem(id as SoundId) : null;
  }
  async getChildren() {
    return [];
  }
  async search() {
    return [];
  }
  async getStreamInfo(id: string, opts: { native?: boolean } = {}): Promise<StreamInfo> {
    const native = !!opts.native && Capacitor.isNativePlatform();
    const key = `${native}${id}`;
    let url = urls.get(key);
    if (!url) {
      const wav = await renderSound(id as SoundId);
      url = native ? (await Music.saveSound({ name: id, data: b64(wav) })).url : URL.createObjectURL(new Blob([wav as Uint8Array<ArrayBuffer>], { type: 'audio/wav' }));
      urls.set(key, url);
    }
    return { kind: 'direct', url, mimeType: 'audio/wav', subtitles: [], audioTracks: [], qualities: [], extra: { isAudio: true } };
  }
}
