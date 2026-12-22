import { Capacitor } from '@capacitor/core';
import { createStore } from './store';

/** Mosaïque : chaînes affichées ensemble (références), et celle qui a le son */
export const multiStore = createStore<{ refs: string[]; sound: number }>('umh_multi', { refs: [], sound: 0 });
export const multiAvailable = (): boolean => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Multiview');

export function addToMulti(ref: string): void {
  multiStore.set((s) => (s.refs.includes(ref) ? s : { ...s, refs: [...s.refs.slice(-3), ref] }));
}

/** Place d'une case en pourcentage : même calcul que MultiviewPlugin.cell */
export function cellOf(i: number, n: number, wide: boolean): { left: number; top: number; width: number; height: number } {
  if (n <= 1) return { left: 0, top: 0, width: 100, height: 100 };
  if (n === 2) return wide ? { left: i * 50, top: 0, width: 50, height: 100 } : { left: 0, top: i * 50, width: 100, height: 50 };
  if (n === 3 && !wide) return { left: 0, top: (i * 100) / 3, width: 100, height: 100 / 3 };
  return { left: (i % 2) * 50, top: Math.floor(i / 2) * 50, width: 50, height: 50 };
}
