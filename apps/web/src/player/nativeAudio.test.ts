// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import type { MusicEvent, MusicItem } from '../plugins';

const h = vi.hoisted(() => ({ log: [] as [string, unknown][], cb: (_: unknown) => {}, ok: true }));
vi.mock('../plugins', () => ({
  Music: new Proxy({}, { get: (_, m: string) => async (...a: unknown[]) => {
    if (m === 'addListener') return void (h.cb = a[1] as (e: unknown) => void);
    h.log.push([m, a[0]]);
    return m === 'advance' ? { ok: h.ok } : {};
  } }),
}));
import { NativeAudio, type AdvancedEvent, type Upcoming } from './nativeAudio';

const emit = (e: Partial<MusicEvent>) => h.cb(e);
const calls = (m: string) => h.log.filter((x) => x[0] === m).map((x) => x[1] as never);
const up = (id: string, index: number): Upcoming => ({ id, index, url: `http://s/${id}`, meta: { title: id, gain: 0.5 } });
let a: NativeAudio, seen: string[];
beforeEach(() => {
  h.log.length = 0;
  h.ok = true;
  a = new NativeAudio();
  seen = [];
  for (const t of ['loadedmetadata', 'playing', 'pause', 'ended', 'error', 'advanced', 'timeupdate']) a.addEventListener(t, () => seen.push(t));
  a.src = 'http://s/a';
});
const token = () => (calls('load').at(-1) as unknown as MusicItem).token;
const next = () => (calls('setNext').at(-1) as unknown as { items: MusicItem[] }).items;

it('ignore les événements en retard du titre précédent', () => {
  const old = token();
  a.src = 'http://s/z';
  emit({ type: 'ended', token: old });
  expect(seen).toEqual([]);
  emit({ type: 'ready', token: token(), position: 0, duration: 90 });
  expect(seen).toEqual(['loadedmetadata']);
  expect(a.duration).toBe(90);
});

it("suit l'enchaînement automatique et garde les jetons déjà donnés", () => {
  a.setUpcoming([up('b', 1), up('c', 2)]);
  const [b, c] = next();
  emit({ type: 'time', token: token(), position: 100, duration: 100 });
  let ev!: AdvancedEvent;
  a.addEventListener('advanced', (e) => (ev = e as AdvancedEvent));
  emit({ type: 'item', token: b.token, auto: true, left: 100, position: 0, duration: 50 });
  expect([ev.next.id, ev.auto, ev.leftAt, ev.leftDuration]).toEqual(['b', true, 100, 100]);
  expect([a.src, a.volume, a.duration]).toEqual(['http://s/b', 0.5, 50]);
  a.setUpcoming([up('c', 2), up('d', 3)]);
  expect(next()[0].token).toBe(c.token);
});

it("fige la position quand Android suspend le son (appel)", () => {
  vi.useFakeTimers({ toFake: ['performance'] });
  emit({ type: 'playing', token: token(), position: 10, duration: 90 });
  vi.advanceTimersByTime(1000);
  expect(a.currentTime).toBeCloseTo(11);
  emit({ type: 'time', token: token(), position: 11, duration: 90, playing: false });
  vi.advanceTimersByTime(5000);
  expect(a.currentTime).toBe(11);
  vi.useRealTimers();
});

it('passe au titre préparé, ou le recharge si Android ne l’a plus', async () => {
  a.setUpcoming([up('b', 1)]);
  a.src = 'http://s/b';
  expect(calls('load')).toHaveLength(1);
  expect(calls('advance')).toHaveLength(1);
  h.ok = false;
  a.setUpcoming([up('c', 2)]);
  a.src = 'http://s/c';
  void a.play();
  await new Promise((r) => setTimeout(r, 5));
  expect(calls('load')).toHaveLength(2);
  expect(h.log.at(-1)?.[0]).toBe('play');
});
