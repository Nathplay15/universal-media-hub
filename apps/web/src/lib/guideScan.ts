import type { MediaItem } from '@umh/types';
import type { GuideProgram } from '../direct/types';
import { channelList, listLibraries, tvGuide } from '../direct/engine';
import { favoritesStore, settingsStore } from './store';
import { visibleChannels } from './liveTv';

/** Texte prêt à comparer mot par mot : sans accents, entouré d'espaces */
export const plainWords = (s: string): string => ` ${s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;

/** Passe en revue le guide de toutes les chaînes (les favorites d'abord) et garde ce que `pick` retient */
export async function scanGuide<T>(from: number, to: number, pick: (channel: MediaItem, program: GuideProgram) => T | undefined, only: (provider: string) => boolean | Promise<boolean> = () => true): Promise<T[]> {
  const favs = favoritesStore.get();
  const srcs = [...new Set((await listLibraries()).filter((l) => l.type === 'channel').map((l) => l.provider))];
  const all = await Promise.all(
    srcs.map(async (src) => {
      if (!(await only(src))) return [];
      const chans = visibleChannels(await channelList(`${src}:0`).catch(() => [] as MediaItem[]), settingsStore.get().groupChannels);
      const list = [...chans.filter((c) => favs[c.id]), ...chans.filter((c) => !favs[c.id])].slice(0, 800);
      const guide = await tvGuide(src, list.map((c) => c.id), from, to).catch(() => ({}) as Record<string, GuideProgram[]>);
      return list.flatMap((channel) => (guide[channel.id] ?? []).flatMap((program) => {
        const x = pick(channel, program);
        return x === undefined ? [] : [x];
      }));
    }),
  );
  return all.flat();
}
