/** Podcasts en texte : la transcription du flux quand il en donne une, sinon écrite sur l'appareil, d'un bout à l'autre */
import type { MediaItem } from '@umh/types';
import { getStream } from '../direct/engine';
import { httpText } from '../direct/http';
import { takeEar, toCues, type Voice } from '../player/listen';
import { parseSubtitles, type Cue } from '../player/subs';
import { Ear } from '../plugins';
import { tr } from '../i18n';
import { createStore } from './store';

export interface Transcript { cues: Cue[]; /** Entendu jusqu'ici (s) ; absent : complet */ upTo?: number; lang?: string; at: number }

const DB = 'umh_text';
function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return new Promise<IDBDatabase>((ok, ko) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('texts');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
  }).then((db) => new Promise<T>((ok, ko) => {
    const q = fn(db.transaction('texts', mode).objectStore('texts'));
    q.onsuccess = () => ok(q.result as T);
    q.onerror = () => ko(q.error);
  }).finally(() => db.close()));
}
export const savedText = (id: string): Promise<Transcript | undefined> => run<Transcript | undefined>('readonly', (s) => s.get(id)).catch(() => undefined);
const save = (id: string, t: Transcript) => run<void>('readwrite', (s) => s.put(t, id)).catch(() => {});
export const dropText = (id: string): Promise<void> => run<void>('readwrite', (s) => s.delete(id)).catch(() => undefined);

/** Fichier de transcription d'un flux (SRT, WebVTT ou JSON du « Podcast Namespace ») */
export function parseTranscript(text: string): Cue[] {
  if (!/^\s*[{[]/.test(text)) return parseSubtitles(text);
  const j = JSON.parse(text) as { segments?: { startTime: number; endTime?: number; body: string }[] };
  const out: Cue[] = [];
  for (const s of j.segments ?? []) {
    const last = out[out.length - 1];
    // Certains flux coupent mot par mot : regroupés en phrases courtes
    if (last && s.startTime - last.end < 0.8 && last.text.length + s.body.length < 90 && !/[.!?…]$/.test(last.text)) {
      last.text = `${last.text}${/^[\s,.!?;:]/.test(s.body) ? '' : ' '}${s.body}`.trim();
      last.end = s.endTime ?? s.startTime + 1;
    } else if (s.body.trim()) out.push({ start: s.startTime, end: s.endTime ?? s.startTime + 1, text: s.body.trim() });
  }
  return out;
}
export async function feedText(it: MediaItem): Promise<Transcript | null> {
  const url = it.extra?.transcript as string | undefined;
  if (!url) return null;
  const r = await httpText(url, { timeoutMs: 20000 });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const cues = parseTranscript(r.text);
  if (!cues.length) return null;
  const t = { cues, at: Date.now() };
  void save(it.id, t);
  return t;
}

export interface WritingJob { id: string; title: string; cues: Cue[]; upTo: number; total: number; error?: string }
/** L'écriture en cours : elle continue quand on ferme la fenêtre */
export const writingStore = createStore<WritingJob | null>('', null, false);
let stop: (() => void) | null = null;
export const stopWriting = (): void => stop?.();

export async function writeText(it: MediaItem, voice: Voice, from?: Transcript): Promise<void> {
  stop?.();
  const cues = [...(from?.cues ?? [])];
  const start = from?.upTo ?? 0;
  writingStore.set({ id: it.id, title: it.title, cues, upTo: start, total: it.duration ?? 0 });
  let sub: { remove: () => Promise<void> } | null = null;
  let live = false;
  let savedAt = Date.now();
  const end = (error?: string, whole = false) => {
    if (stop !== mine) return;
    stop = null;
    void sub?.remove();
    const j = writingStore.get();
    if (j && cues.length) void save(it.id, { cues, lang: voice.lang, at: Date.now(), ...(whole ? {} : { upTo: j.upTo }) });
    writingStore.set(error && j ? { ...j, error } : null);
  };
  const mine = () => {
    void Ear.hush().catch(() => {});
    end();
  };
  stop = mine;
  // Des sous-titres à l'écoute dans une vidéo prennent la place : on garde ce qui est écrit
  takeEar(() => end());
  try {
    const s = await getStream(it.id, { native: true });
    if (!s.url || s.extra?.parts) throw new Error(tr("Cet épisode ne peut pas être écrit"));
    sub = await Ear.addListener('words', (e) => {
      if (stop !== mine || !live) return;
      if (e.over) return end(e.error && e.error !== 'stopped' ? e.error : undefined, !e.error);
      const fresh = toCues(e.words ?? [], e.from ?? 0, voice.lang).filter((c) => c.start >= start - 0.5 && !cues.some((x) => Math.abs(x.start - c.start) < 0.6));
      if (!fresh.length) return;
      cues.push(...fresh);
      const upTo = fresh[fresh.length - 1].end;
      writingStore.set((j) => j && { ...j, cues: [...cues], upTo });
      if (Date.now() - savedAt > 20_000) {
        savedAt = Date.now();
        void save(it.id, { cues, upTo, lang: voice.lang, at: savedAt });
      }
    });
    await Ear.listen({ url: s.url, kind: s.kind, headers: (s.extra?.headers as Record<string, string> | undefined) ?? {}, track: 0, lang: voice.id, startMs: Math.round(start * 1000) });
    live = true;
    await Ear.ahead({ to: 1e7 });
  } catch (e) {
    end((e as Error).message);
  }
}
