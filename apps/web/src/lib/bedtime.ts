import type { MediaItem } from '@umh/types';
import { getChildren, nextUp } from '../direct/engine';
import { audioStore, playQueue, sleepStore } from '../player/audioStore';
import { isAudio } from './actions';
import { navigate, routes } from './router';
import { createStore, historyStore } from './store';
import { soundItem, type SoundId } from './sounds';

/** Histoire du soir : un seul titre, puis (au choix) un son d'ambiance quelques minutes, puis plus rien */
export interface Bedtime { ref: string; sound: SoundId | ''; minutes: number; at: number }
export const bedtimeStore = createStore<Bedtime | null>('', null, false);
export const bedtimePrefs = createStore<{ sound: SoundId | ''; minutes: number; stop: number }>('umh_bedtime', { sound: 'rain', minutes: 20, stop: 30 });

export function playSound(id: SoundId, minutes: number): void {
  playQueue([soundItem(id)]);
  sleepStore.set(minutes ? Date.now() + minutes * 60000 : null);
}

/** Écouté ou regardé récemment et pas fini : un livre, un podcast, ou la suite d'une série */
export function bedtimeIdeas(): MediaItem[] {
  const seen = new Set<string>();
  return Object.values(historyStore.get())
    .filter((e) => ['book', 'podcast', 'episode', 'movie'].includes(e.item.type))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .filter((e) => {
      const k = e.item.seriesId ?? e.item.id;
      if (seen.has(k) || (e.watched && e.item.type !== 'episode')) return false;
      seen.add(k);
      return true;
    })
    .slice(0, 18)
    .map((e) => e.item);
}

/** L'épisode à raconter : celui commencé, sinon le suivant ; pour une série ou une saison, le premier non vu */
export async function storyOf(it: MediaItem): Promise<MediaItem> {
  if (it.type === 'episode' && historyStore.get()[it.id]?.watched) return (await nextUp(it).catch(() => null)) ?? it;
  if (it.type !== 'show' && it.type !== 'season') return it;
  let list = await getChildren(it.id);
  if (list[0]?.type === 'season') {
    const seasons = list.filter((s) => s.seasonNumber !== 0);
    list = await getChildren((seasons.find((s) => !s.watched) ?? seasons[0] ?? list[0]).id);
  }
  return list.find((e) => !e.watched && !historyStore.get()[e.id]?.watched) ?? list[0] ?? it;
}

export async function startStory(it: MediaItem): Promise<void> {
  const p = bedtimePrefs.get();
  const story = await storyOf(it);
  bedtimeStore.set({ ref: story.id, sound: p.sound, minutes: p.minutes, at: Date.now() });
  if (isAudio(story) || story.type === 'book') {
    playQueue([story]);
    // Un livre dure des heures : c'est la minuterie qui referme l'histoire
    sleepStore.set(p.stop ? Date.now() + p.stop * 60000 : null);
    audioStore.set((s) => ({ ...s, expanded: true }));
  } else {
    audioStore.set((s) => ({ ...s, playing: false }));
    navigate(routes.play(story.id));
  }
}

/** L'histoire est finie : son d'ambiance s'il y en a un, et écran noir. Vrai si une histoire était en cours. */
export function endStory(ref: string): boolean {
  const b = bedtimeStore.get();
  if (!b || b.ref !== ref) return false;
  bedtimeStore.set(null);
  if (Date.now() - b.at > 6 * 3600_000) return false;
  if (b.sound) playSound(b.sound, b.minutes);
  navigate('/night', true);
  return true;
}
