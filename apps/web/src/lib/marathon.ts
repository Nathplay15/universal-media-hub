/** Marathon : des titres à la suite, avec des pauses et une heure de fin */
import type { MediaItem } from '@umh/types';
import { createStore } from './store';
import { routes } from './router';

export interface MarathonTitle { ref: string; title: string; poster?: string; duration: number }
export interface Marathon {
  title: string;
  list: MarathonTitle[];
  /** Pause entre deux titres (minutes) */
  gap: number;
  /** Pause repas (minutes) après ce titre-là ; -1 : aucune */
  mealAfter: number;
  meal: number;
  /** Titre en cours, et fin de la pause en cours */
  at: number;
  until?: number;
}
export const marathonStore = createStore<Marathon | null>('umh_marathon', null, false);
/** Titres choisis ailleurs (sélection multiple), en attendant la page */
export const marathonDraft: { list: MediaItem[]; title: string } = { list: [], title: '' };

export const canMarathon = (it: MediaItem): boolean => it.type === 'movie' || it.type === 'episode' || it.type === 'video';
export const toTitle = (it: MediaItem): MarathonTitle => ({ ref: it.id, title: it.type === 'episode' && it.seriesTitle ? `${it.seriesTitle} · ${it.title}` : it.title, poster: it.poster ?? it.thumb, duration: it.duration && it.duration > 60 ? it.duration : it.type === 'movie' ? 6600 : 2400 });

export interface Step { start: number; end: number; pause: number }
/** Heures de chaque titre ; `pause` : minutes de pause juste après */
export function planOf(list: Pick<MarathonTitle, 'duration'>[], start: number, gap: number, mealAfter: number, meal: number): Step[] {
  let t = start;
  return list.map((x, i) => {
    const end = t + x.duration * 1000;
    const pause = i === list.length - 1 ? 0 : i === mealAfter ? meal : gap;
    const s = { start: t, end, pause };
    t = end + pause * 60_000;
    return s;
  });
}

/** Entre quels titres manger : le premier qui finit après 19 h 15, ou après 12 h (selon le début) ; -1 si ça ne tombe sur rien */
export function mealSpot(list: Pick<MarathonTitle, 'duration'>[], start: number, gap: number): number {
  const steps = planOf(list, start, gap, -1, 0);
  const minutes = (t: number) => new Date(t).getHours() * 60 + new Date(t).getMinutes();
  return steps.findIndex((s, i) => i < steps.length - 1 && ((minutes(s.end) >= 690 && minutes(s.end) <= 840) || (minutes(s.end) >= 1110 && minutes(s.end) <= 1290)));
}

export const marathonPath = (ref: string): string => routes.play(ref, '&mode=marathon');
/** Le titre qui suit celui-ci dans le marathon en cours */
export function marathonAfter(ref: string): MarathonTitle | null {
  const m = marathonStore.get();
  const i = m ? m.list.findIndex((x) => x.ref === ref) : -1;
  return m && i >= 0 ? m.list[i + 1] ?? null : null;
}
/** Fin du titre `ref` : la pause commence. Faux si le marathon est fini */
export function takeBreak(ref: string, now = Date.now()): boolean {
  const m = marathonStore.get();
  const i = m ? m.list.findIndex((x) => x.ref === ref) : -1;
  if (!m || i < 0) return false;
  if (i + 1 >= m.list.length) {
    marathonStore.set(null);
    return false;
  }
  marathonStore.set({ ...m, at: i + 1, until: now + (i === m.mealAfter ? m.meal : m.gap) * 60_000 });
  return true;
}
