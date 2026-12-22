import { describe, expect, it } from 'vitest';
import type { MediaItem, StreamInfo } from '@umh/types';
import { externalResult, externalStart } from './external';

const item = { id: 'jf:1', title: 'Film', type: 'movie', duration: 6000 } as MediaItem;
const stream = (startPosition?: number): StreamInfo => ({ kind: 'direct', url: 'http://x/v.mkv', subtitles: [], audioTracks: [], qualities: [], startPosition, duration: 6000 });

describe('lecteur externe', () => {
  it('position de départ', () => {
    expect(externalStart(item, stream(1200), undefined, 'auto')).toBe(1200);
    expect(externalStart(item, stream(1200), 30, 'auto')).toBe(30);
    expect(externalStart(item, stream(1200), undefined, 'never')).toBe(0);
    expect(externalStart(item, stream(10), undefined, 'auto')).toBe(0);
    // Presque fini : on repart du début
    expect(externalStart(item, stream(5900), undefined, 'auto')).toBe(0);
  });
  it('résultat du lecteur', () => {
    expect(externalResult({ positionMs: 90_000, durationMs: 6_000_000, endBy: 'user' }, 0)).toEqual({ position: 90, duration: 6000 });
    expect(externalResult({ positionMs: -1, durationMs: -1, endBy: 'playback_completion' }, 6000)).toEqual({ position: 6000, duration: 6000 });
    expect(externalResult({ positionMs: -1, durationMs: -1, endBy: '' }, 6000)).toBeNull();
    expect(externalResult({ positionMs: 5000, durationMs: -1, endBy: '' }, 6000)).toEqual({ position: 5, duration: 6000 });
  });
});
