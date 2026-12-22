import type { MediaItem } from '@umh/types';

/** Vidéo ouverte dans le lecteur : lue par la télécommande, pour la reprendre sur un autre appareil */
let cur: { item: MediaItem; position: () => number; live: boolean } | null = null;
export const videoNow = {
  get: () => cur,
  set: (v: typeof cur) => {
    cur = v;
  },
};
