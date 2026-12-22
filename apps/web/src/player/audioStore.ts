import type { MediaItem } from '@umh/types';
import { createStore } from '../lib/store';

export interface AudioState {
  queue: MediaItem[];
  index: number;
  playing: boolean;
  position: number;
  duration: number;
  buffering: boolean;
  shuffle: boolean;
  repeat: 'off' | 'all' | 'one';
  expanded: boolean;
  error?: string;
  /** Radio : titre annoncé en ce moment */
  song?: string;
  /** Incrémenté à chaque demande de lecture (force le rechargement) */
  nonce: number;
  rate: number;
  /** Mode aléatoire : prochain titre déjà tiré (permet de le précharger) */
  shuffleNext?: number;
}

export const audioStore = createStore<AudioState>(
  'umh_audio',
  { queue: [], index: 0, playing: false, position: 0, duration: 0, buffering: false, shuffle: false, repeat: 'off', expanded: false, nonce: 0, rate: 1 },
);

// Au démarrage : on restaure la file mais sans relancer la lecture
audioStore.set((s) => ({ ...s, playing: false, buffering: false, expanded: false, error: undefined }));

/** Minuterie de sommeil : heure d'arrêt (ms), ou fin du chapitre en cours */
export const sleepStore = createStore<number | 'chapter' | null>('', null, false);

type Cmd = { type: 'toggle' } | { type: 'seek'; to: number } | { type: 'seekBy'; by: number } | { type: 'stop' };
const cmdSubs = new Set<(c: Cmd) => void>();
export function audioCmd(c: Cmd): void {
  cmdSubs.forEach((f) => f(c));
}
export function onAudioCmd(f: (c: Cmd) => void): () => void {
  cmdSubs.add(f);
  return () => cmdSubs.delete(f);
}

export function playQueue(items: MediaItem[], start = 0): void {
  if (!items.length) return;
  audioStore.set((s) => ({ ...s, queue: items, index: Math.max(0, Math.min(start, items.length - 1)), playing: true, position: 0, duration: 0, error: undefined, nonce: s.nonce + 1 }));
}

export function enqueue(items: MediaItem[], next = false): void {
  audioStore.set((s) => {
    if (!s.queue.length) return { ...s, queue: items, index: 0, playing: true, nonce: s.nonce + 1 };
    const q = [...s.queue];
    q.splice(next ? s.index + 1 : q.length, 0, ...items);
    return { ...s, queue: q };
  });
}

/** Index du titre suivant (null en fin de file), tiré à l'avance en mode aléatoire */
export function peekNext(): number | null {
  const s = audioStore.get();
  if (!s.queue.length) return null;
  if (s.shuffle && s.queue.length > 1) {
    if (s.shuffleNext !== undefined && s.shuffleNext !== s.index && s.shuffleNext < s.queue.length) return s.shuffleNext;
    let i: number;
    do i = Math.floor(Math.random() * s.queue.length);
    while (i === s.index);
    audioStore.set((x) => ({ ...x, shuffleNext: i }));
    return i;
  }
  const i = s.index + 1;
  if (i < s.queue.length) return i;
  return s.repeat === 'all' ? 0 : null;
}

/** Prochains titres dans l'ordre de lecture (un seul en mode aléatoire, tiré à l'avance ; aucun si on répète le même) */
export function nextIndexes(max: number): number[] {
  const s = audioStore.get();
  if (s.repeat === 'one') return [];
  const first = peekNext();
  if (first === null || s.shuffle) return first === null || first === s.index ? [] : [first];
  const out: number[] = [];
  for (let i = first; out.length < max && i !== s.index; i++) {
    if (i >= s.queue.length) {
      if (s.repeat !== 'all') break;
      i = 0;
      if (i === s.index) break;
    }
    out.push(i);
  }
  return out;
}

export function skip(delta: number): void {
  const pre = delta > 0 && audioStore.get().shuffle ? peekNext() : null;
  audioStore.set((s) => {
    if (!s.queue.length) return s;
    if (delta < 0 && s.position > 4) return { ...s, nonce: s.nonce + 1, position: 0 };
    let i = s.index + delta;
    if (s.shuffle && delta > 0 && s.queue.length > 1 && pre !== null) i = pre;
    if (i >= s.queue.length) {
      if (s.repeat === 'all') i = 0;
      else return { ...s, playing: false };
    }
    if (i < 0) i = 0;
    return { ...s, index: i, playing: true, position: 0, nonce: s.nonce + 1, shuffleNext: undefined };
  });
}

export function jumpTo(i: number): void {
  audioStore.set((s) => ({ ...s, index: i, playing: true, position: 0, nonce: s.nonce + 1 }));
}

export function removeFromQueue(i: number): void {
  audioStore.set((s) => {
    const q = s.queue.filter((_, j) => j !== i);
    return { ...s, queue: q, index: i < s.index ? s.index - 1 : Math.min(s.index, Math.max(0, q.length - 1)) };
  });
}

export function closeAudio(): void {
  audioCmd({ type: 'stop' });
  audioStore.set((s) => ({ ...s, queue: [], index: 0, playing: false, expanded: false, position: 0, duration: 0 }));
}
