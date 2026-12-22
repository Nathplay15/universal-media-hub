import { Capacitor } from '@capacitor/core';
import { Tts } from '../plugins';

/** Voix du téléphone (synthèse d'Android), ou celle du navigateur pendant le développement */
export interface Said { id: string; text: string }
export type SpeechEvent = { type: 'start' | 'done' | 'error' | 'interrupted'; id?: string };

const native = () => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Tts');
export const speechAvailable = (): boolean => native() || (!Capacitor.isNativePlatform() && 'speechSynthesis' in window);

const subs = new Set<(e: SpeechEvent) => void>();
const emit = (e: SpeechEvent) => subs.forEach((f) => f(e));
let hooked = false;

export function onSpeech(fn: (e: SpeechEvent) => void): () => void {
  if (!hooked && native()) {
    hooked = true;
    void Tts.addListener('tts', emit);
  }
  subs.add(fn);
  return () => void subs.delete(fn);
}

export async function speak(items: Said[], o: { lang?: string; rate: number; flush: boolean; title: string; text: string }): Promise<void> {
  if (native()) return Tts.speak({ items, ...o });
  if (o.flush) speechSynthesis.cancel();
  for (const it of items) {
    const u = new SpeechSynthesisUtterance(it.text);
    if (o.lang) u.lang = o.lang;
    u.rate = o.rate;
    u.onstart = () => emit({ type: 'start', id: it.id });
    u.onend = () => emit({ type: 'done', id: it.id });
    u.onerror = () => emit({ type: 'error', id: it.id });
    speechSynthesis.speak(u);
  }
}

export function hush(): void {
  if (native()) void Tts.stop().catch(() => {});
  else if ('speechSynthesis' in window) speechSynthesis.cancel();
}
