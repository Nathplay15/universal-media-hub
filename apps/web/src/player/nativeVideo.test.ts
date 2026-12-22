import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NativePlayerEvent } from '../plugins';

const calls: { m: string; a?: unknown }[] = [];
let sysOk = true;
let emit: (e: NativePlayerEvent) => void = () => {};

vi.mock('../plugins', () => {
  const rec = (m: string) => (a?: unknown) => {
    calls.push({ m, a });
    return Promise.resolve();
  };
  return {
    NativePlayer: {
      addListener: (_: string, fn: (e: NativePlayerEvent) => void) => {
        emit = fn;
        return Promise.resolve({ remove: () => Promise.resolve() });
      },
      load: rec('load'),
      play: rec('play'),
      pause: rec('pause'),
      seek: rec('seek'),
      setRate: rec('setRate'),
      setVolume: rec('setVolume'),
      selectTrack: rec('selectTrack'),
      release: rec('release'),
      systemVolume: (a?: { value?: number }) => {
        calls.push({ m: 'systemVolume', a });
        return Promise.resolve({ supported: sysOk, value: a?.value ?? 0.3 });
      },
    },
  };
});
vi.mock('../lib/store', () => ({ settingsStore: { get: () => ({ nativePlayer: true, matchFrameRate: true, audioPassthrough: true }) } }));

const classes = new Set<string>();
(globalThis as unknown as { document: unknown }).document = {
  documentElement: { classList: { add: (c: string) => classes.add(c), remove: (c: string) => classes.delete(c) } },
};

const { NativeVideo, nativeCanPlay } = await import('./nativeVideo');

describe('NativeVideo (pont vers ExoPlayer)', () => {
  beforeEach(() => {
    calls.length = 0;
  });

  it('se comporte comme un élément vidéo', () => {
    const v = new NativeVideo();
    expect(classes.has('native-video')).toBe(true);
    const seen: string[] = [];
    for (const t of ['loadedmetadata', 'play', 'playing', 'pause', 'timeupdate', 'waiting', 'ended', 'error']) v.addEventListener(t, () => seen.push(t));

    v.load('http://srv/Videos/1/stream?static=true', 'direct', 42, { audioOrdinal: 1 });
    expect(calls.find((c) => c.m === 'load')).toEqual({ m: 'load', a: { url: 'http://srv/Videos/1/stream?static=true', kind: 'direct', startMs: 42000, headers: undefined, audioOrdinal: 1, textOrdinal: undefined, matchFrameRate: true, passthrough: true } });
    expect(v.currentTime).toBe(42);

    emit({ type: 'ready', duration: 1500, width: 1920, height: 1080 });
    expect(v.readyState).toBe(4);
    expect(v.duration).toBe(1500);
    expect(v.videoWidth).toBe(1920);

    emit({ type: 'play' });
    emit({ type: 'playing' });
    expect(v.paused).toBe(false);
    emit({ type: 'time', position: 60, duration: 1500, buffered: 90 });
    expect(v.currentTime).toBeGreaterThanOrEqual(60);
    expect(v.buffered.end(0)).toBe(90);

    v.currentTime = 120;
    expect(calls.at(-1)).toEqual({ m: 'seek', a: { ms: 120000, exact: false } });

    v.volume = 0.5;
    v.muted = true;
    expect(calls.at(-1)).toEqual({ m: 'setVolume', a: { volume: 0 } });

    emit({ type: 'pause' });
    expect(v.paused).toBe(true);
    emit({ type: 'error', code: 4003, name: 'ERROR_CODE_DECODING_FAILED', message: 'boom' });
    expect(v.error?.code).toBe(4);
    emit({ type: 'error', code: 2001, name: 'ERROR_CODE_IO_NETWORK_CONNECTION_FAILED', message: 'net' });
    expect(v.error?.code).toBe(2);

    expect(seen).toEqual(['loadedmetadata', 'play', 'playing', 'timeupdate', 'timeupdate', 'pause', 'error', 'error']);
    v.destroy();
    expect(classes.has('native-video')).toBe(false);
    expect(calls.at(-1)?.m).toBe('release');
  });

  it('refuse les adresses que la WebView seule sait lire', () => {
    expect(nativeCanPlay('blob:http://x/1')).toBe(false);
    expect(nativeCanPlay('https://srv/a.mkv')).toBe(true);
    expect(nativeCanPlay(undefined)).toBe(false);
  });

  it('signale un fichier sans index au lieu de repartir du début', async () => {
    const v = new NativeVideo();
    const hits: number[] = [];
    v.addEventListener('unseekable', () => hits.push(v.seekTarget));
    v.load('http://srv/Videos/2/stream?static=true', 'direct', 600);
    emit({ type: 'ready', duration: 5000, seekable: false });
    await Promise.resolve();
    expect(hits).toEqual([600]);
    calls.length = 0;
    v.currentTime = 1200;
    expect(hits).toEqual([600, 1200]);
    expect(calls.some((c) => c.m === 'seek')).toBe(false);
    v.destroy();
  });

  it('règle le volume de l\'appareil sans jamais rendre le lecteur muet', async () => {
    const v = new NativeVideo();
    await Promise.resolve();
    await Promise.resolve();
    expect(v.volume).toBe(0.3);
    v.volume = 0;
    expect(calls.at(-1)).toEqual({ m: 'systemVolume', a: { value: 0 } });
    v.load('http://srv/a.ts', 'direct', 0, { live: true });
    expect(calls.filter((c) => c.m === 'setVolume').at(-1)).toEqual({ m: 'setVolume', a: { volume: 1 } });
  });

  it('appareil à volume fixe : le volume est réglé dans le lecteur', async () => {
    sysOk = false;
    const v = new NativeVideo();
    await Promise.resolve();
    await Promise.resolve();
    v.volume = 0.4;
    expect(calls.at(-1)).toEqual({ m: 'setVolume', a: { volume: 0.4 } });
    sysOk = true;
  });
});
