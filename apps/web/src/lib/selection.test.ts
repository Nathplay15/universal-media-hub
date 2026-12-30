import { expect, it } from 'vitest';
import type { MediaItem } from '@umh/types';
import { forEachItem, selecting, selectStore, togglePick } from './selection';

const it_ = (n: number): MediaItem => ({ id: `s:${n}`, provider: 's', type: 'movie', title: `${n}` });

it('picks and unpicks', () => {
  expect(selecting()).toBe(false);
  togglePick(it_(1));
  togglePick(it_(2));
  togglePick(it_(1));
  expect(selectStore.get()?.map((x) => x.id)).toEqual(['s:2']);
  togglePick(it_(2));
  expect(selecting()).toBe(true);
  selectStore.set(null);
});

it('goes through everything, a few at a time, and counts failures', async () => {
  let now = 0;
  let most = 0;
  const done: string[] = [];
  const failed = await forEachItem(Array.from({ length: 11 }, (_, i) => it_(i)), async (x) => {
    most = Math.max(most, ++now);
    await new Promise((r) => setTimeout(r, 2));
    now--;
    if (x.title === '3') throw new Error('no');
    done.push(x.id);
  });
  expect(failed).toBe(1);
  expect(done).toHaveLength(10);
  expect(most).toBe(4);
});
