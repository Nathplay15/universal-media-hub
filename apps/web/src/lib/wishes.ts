/** Envies de la famille : une liste commune à tous les profils, où chacun propose et vote */
import { splitRef, type MediaItem } from '@umh/types';
import { foldText, getSources, search } from '../direct/engine';
import { currentProfileId, listProfiles } from './profiles';
import { sameShow } from './rescue';
import { createStore, snapshot } from './store';
import { tr } from '../i18n';

export interface Wish {
  key: string;
  item: MediaItem;
  /** Profil qui l'a proposé */
  by: string;
  at: number;
  votes: string[];
}

/** Partagé entre les profils (clé dans SHARED) */
export const wishesStore = createStore<Wish[]>('umh_wishes', [], false);

export const canWish = (it: MediaItem): boolean => (it.type === 'movie' || it.type === 'show') && listProfiles().length > 1;
/** Le même titre proposé depuis deux serveurs n'est qu'une envie */
export const wishKey = (it: MediaItem): string => `${it.type}:${foldText(it.title)}:${it.year ?? ''}`;

export function toggleWish(list: Wish[], it: MediaItem, who: string, now = Date.now()): Wish[] {
  const key = wishKey(it);
  const cur = list.find((w) => w.key === key);
  if (!cur) return [...list, { key, item: it, by: who, at: now, votes: [who] }].slice(-200);
  // Retirée par celui qui l'a proposée ; proposée par un autre, elle reçoit une voix de plus (ou de moins)
  return cur.by === who ? list.filter((w) => w !== cur) : toggleVote(list, key, who);
}
export const toggleVote = (list: Wish[], key: string, who: string): Wish[] =>
  list.map((w) => (w.key === key ? { ...w, votes: w.votes.includes(who) ? w.votes.filter((v) => v !== who) : [...w.votes, who] } : w));

export const byVotes = (list: Wish[]): Wish[] => [...list].sort((a, b) => b.votes.length - a.votes.length || b.at - a.at);

export const wish = (it: MediaItem): void => wishesStore.set((l) => toggleWish(l, snapshot(it), currentProfileId));
export const vote = (key: string): void => wishesStore.set((l) => toggleVote(l, key, currentProfileId));
export const dropWish = (key: string): void => wishesStore.set((l) => l.filter((w) => w.key !== key));

export function nameOf(id: string): string {
  const p = listProfiles().find((x) => x.id === id);
  return p ? p.name || tr("Principal") : tr("Quelqu'un");
}

/** Le titre chez le profil en cours : chaque profil a ses propres serveurs */
export async function findWish(w: Wish): Promise<MediaItem | undefined> {
  const id = splitRef(w.item.id).instanceId;
  if ((await getSources()).some((s) => s.enabled && s.id === id)) return w.item;
  return (await search(w.item.title, 20)).find((x) => x.type === w.item.type && sameShow(x, w.item));
}
