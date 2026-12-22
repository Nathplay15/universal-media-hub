/** Demandes des enfants : un film ou une série cherché sans résultat, que le parent valide (Jellyseerr) */
import { createStore } from './store';
import { currentProfile } from './profiles';

export interface KidAsk {
  id: string;
  profileId: string;
  name: string;
  query: string;
  at: number;
}

/** Partagé entre les profils (clé dans SHARED) : l'enfant écrit, le parent lit */
export const kidAsksStore = createStore<KidAsk[]>('umh_kid_asks', [], false);

export function askParent(query: string): boolean {
  const q = query.trim();
  if (!q) return false;
  const p = currentProfile();
  if (kidAsksStore.get().some((a) => a.profileId === p.id && a.query.toLowerCase() === q.toLowerCase())) return false;
  kidAsksStore.set((l) => [...l, { id: Math.random().toString(36).slice(2, 10), profileId: p.id, name: p.name, query: q, at: Date.now() }].slice(-30));
  return true;
}

export const dismissAsk = (id: string) => kidAsksStore.set((l) => l.filter((a) => a.id !== id));
