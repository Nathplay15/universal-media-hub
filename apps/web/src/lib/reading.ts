/** Temps de lecture : objectif du jour, série de jours, et temps restant du chapitre ou du tome */
import { createStore, dayKey } from './store';

export interface Reading {
  /** Minutes par jour ; 0 : pas d'objectif */
  goal: number;
  /** Secondes lues par jour */
  days: Record<string, number>;
  /** Signes lus par minute (livres), appris en lisant */
  cpm: number;
  /** Secondes par page (BD, mangas), apprises en lisant */
  spp: number;
}
export const GOALS = [0, 10, 15, 20, 30, 45, 60, 90];
export const readingStore = createStore<Reading>('umh_reading', { goal: 0, days: {}, cpm: 1200, spp: 20 });

export const minutesOn = (r: Reading, day = dayKey()): number => Math.floor((r.days[day] ?? 0) / 60);

/** Ajoute du temps ; vrai quand l'objectif du jour vient d'être atteint */
export function addReading(r: Reading, secs: number, day = dayKey()): { next: Reading; reached: boolean } {
  const was = r.days[day] ?? 0;
  const now = was + secs;
  const days = { ...r.days, [day]: now };
  const keys = Object.keys(days).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - 400))) delete days[k];
  return { next: { ...r, days }, reached: r.goal > 0 && was < r.goal * 60 && now >= r.goal * 60 };
}

/** Jours de suite avec l'objectif atteint ; aujourd'hui ne casse pas la série tant qu'il n'est pas fini */
export function streak(r: Reading, today = new Date()): number {
  if (!r.goal) return 0;
  const ok = (d: Date) => (r.days[dayKey(d)] ?? 0) >= r.goal * 60;
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12);
  let n = ok(d) ? 1 : 0;
  for (;;) {
    d.setDate(d.getDate() - 1);
    if (!ok(d)) return n;
    n++;
  }
}

/** Vitesse apprise doucement : une page sautée ou un livre laissé ouvert ne la changent presque pas */
export const learn = (old: number, seen: number, min: number, max: number): number => (seen >= min && seen <= max ? Math.round((old * 0.85 + seen * 0.15) * 10) / 10 : old);

/** Minutes restantes, au moins une tant que ce n'est pas fini */
export const minutesLeft = (r: Pick<Reading, 'cpm' | 'spp'>, left: { chars?: number; pages?: number }): number => {
  const m = left.chars !== undefined ? left.chars / r.cpm : ((left.pages ?? 0) * r.spp) / 60;
  return m <= 0 ? 0 : Math.max(1, Math.round(m));
};
