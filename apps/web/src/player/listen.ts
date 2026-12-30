/** Sous-titres créés à l'écoute : le son est transcrit sur l'appareil, un peu en avance sur la lecture */
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { Ear, type HeardWord } from '../plugins';
import type { Cue } from './subs';
import { wrapLine } from './subTranslate';

export const earReady = (): boolean => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Ear');

/** Une seule écoute à la fois : celle qui commence arrête l'autre */
let lost: (() => void) | null = null;
export function takeEar(onLost: () => void): void {
  const had = lost;
  lost = onLost;
  had?.();
}

const HOME = 'https://alphacephei.com/vosk/models/';
const AHEAD = 90;

export interface Voice {
  /** Code gardé sur l'appareil (lettres seulement) */
  id: string;
  /** Code de langue habituel */
  lang: string;
  url: string;
  size: string;
}

/** Langue courante d'un modèle : la liste a ses propres codes */
const LANG: Record<string, string> = { cn: 'zh', ua: 'uk', kz: 'kk', vn: 'vi', cz: 'cs', gr: 'el', jp: 'ja', kr: 'ko' };
export const voiceLang = (code: string): string => LANG[code.split('-')[0]] ?? code.split('-')[0];

/** Petits modèles de la liste officielle, un par langue */
export function pickVoices(list: { lang?: string; name?: string; type?: string; obsolete?: string | boolean; size_text?: string }[]): Voice[] {
  const out = new Map<string, Voice>();
  for (const m of list) {
    if (m.type !== 'small' || String(m.obsolete) === 'true' || !m.lang || !m.name || !/^[\w.-]+$/.test(m.name)) continue;
    const lang = voiceLang(m.lang);
    // L'anglais américain passe devant celui d'Inde
    if (out.has(lang) && m.lang !== 'en-us') continue;
    out.set(lang, { id: lang.replace(/[^a-z]/g, ''), lang, url: `${HOME}${m.name}.zip`, size: m.size_text ?? '' });
  }
  return [...out.values()];
}

export async function voices(): Promise<Voice[]> {
  const r = await CapacitorHttp.request({ method: 'GET', url: `${HOME}model-list.json`, connectTimeout: 15000, readTimeout: 20000 });
  if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
  return pickVoices(typeof r.data === 'string' ? JSON.parse(r.data) : r.data);
}

/** Mots datés → sous-titres : coupés aux silences, deux lignes au plus, six secondes au plus */
export function toCues(words: HeardWord[], from: number, lang: string): Cue[] {
  const glue = /^(zh|ja)/.test(lang) ? '' : ' ';
  const max = glue ? 84 : 36;
  const out: Cue[] = [];
  let line: HeardWord[] = [];
  const flush = () => {
    if (!line.length) return;
    const text = line.map((w) => w.word).join(glue);
    const start = from + line[0].start;
    // Une phrase courte reste assez longtemps pour être lue
    const end = Math.max(from + line[line.length - 1].end + 0.3, start + 1);
    const prev = out[out.length - 1];
    if (prev && prev.end > start) prev.end = start;
    out.push({ start, end, text: wrapLine(text.charAt(0).toLocaleUpperCase(lang) + text.slice(1)) });
    line = [];
  };
  for (const w of words) {
    if (!w.word || w.word.startsWith('[')) continue;
    const last = line[line.length - 1];
    if (last && (w.start - last.end > 0.7 || w.end - line[0].start > 6 || line.reduce((n, x) => n + x.word.length + glue.length, 0) + w.word.length > max)) flush();
    line.push(w);
  }
  flush();
  return out;
}

/**
 * Remplit `cues` au fil de la lecture. Après un déplacement hors de ce qui est déjà transcrit, l'écoute repart de là.
 */
export function listenWhilePlaying(o: { url: string; kind: string; headers?: Record<string, string>; track: number; voice: Voice }, cues: Cue[], time: () => number, fail: (e: string) => void): () => void {
  takeEar(() => {});
  let off = false;
  /** Passages déjà écoutés */
  const done: [number, number][] = [];
  let cur: [number, number] | null = null;
  let over = false;
  let starting = false;
  let sub: { remove: () => Promise<void> } | null = null;
  const start = async (at: number) => {
    starting = true;
    over = false;
    if (cur && cur[1] > cur[0]) done.push(cur);
    cur = [at, at];
    try {
      await Ear.listen({ url: o.url, kind: o.kind, headers: o.headers ?? {}, track: o.track, lang: o.voice.id, startMs: Math.round(at * 1000) });
    } catch (e) {
      if (!off) fail((e as Error).message);
      over = true;
    }
    starting = false;
  };
  void Ear.addListener('words', (e) => {
    if (off || !cur || starting) return;
    if (e.over) {
      over = true;
      if (e.error && e.error !== 'stopped') fail(e.error);
      else cur[1] = Infinity;
      return;
    }
    const fresh = toCues(e.words ?? [], e.from ?? 0, o.voice.lang);
    if (!fresh.length) return;
    cur[1] = Math.max(cur[1], fresh[fresh.length - 1].end);
    for (const c of fresh) if (!cues.some((x) => Math.abs(x.start - c.start) < 0.6)) cues.push(c);
  }).then((h) => (off ? void h.remove() : (sub = h)));
  const step = () => {
    if (off || starting) return;
    const t = time();
    const inside = (r: [number, number]) => t >= r[0] - 3 && t < r[1] + AHEAD;
    if (!cur) return void start(Math.max(0, t - 1));
    if (inside(cur)) {
      if (!over) void Ear.ahead({ to: t + AHEAD }).catch(() => {});
    } else if (!done.some((r) => t >= r[0] && t < r[1] - 5)) void start(Math.max(0, t - 1));
  };
  step();
  const timer = window.setInterval(step, 2000);
  return () => {
    off = true;
    window.clearInterval(timer);
    void sub?.remove();
    void Ear.hush().catch(() => {});
  };
}
