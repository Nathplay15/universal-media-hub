import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>;
  g.window ??= globalThis;
  g.dispatchEvent ??= () => true;
  g.addEventListener ??= () => {};
});
import { findLines } from '../player/dialogue';
import { hasExt, isHlsUrl, knownHlsHost, noteHlsHost } from '../direct/util';
import { capFor, levelFor } from './speedTest';

describe('dialogue search', () => {
  const cues = [
    { start: 1, end: 3, text: "Je suis <i>désolé</i>,\nmais…" },
    { start: 3.2, end: 5, text: "l'été arrive bientôt." },
    { start: 60, end: 62, text: 'Bientôt !' },
  ];
  it('ignores accents, tags and punctuation', () => {
    expect(findLines(cues, 'suis desole mais').map((l) => l.start)).toEqual([1]);
    expect(findLines(cues, "L'ETE").map((l) => l.start)).toEqual([3.2]);
    expect(findLines(cues, 'bientot').map((l) => l.start)).toEqual([3.2, 60]);
  });
  it('finds a sentence split over two lines, once', () => {
    expect(findLines(cues, 'mais l’été')).toEqual([{ start: 1, text: "Je suis désolé, mais… l'été arrive bientôt." }]);
    expect(findLines(cues, 'arrive bientot bientot')).toEqual([]);
    expect(findLines(cues, 'x')).toEqual([]);
  });
});

describe('connection test', () => {
  it('leaves room above the picked quality', () => {
    expect(levelFor(120).label).toBe('4K Remux');
    expect(levelFor(13).label).toBe('1080p');
    expect(capFor(50)).toBe(0);
    expect(capFor(30)).toBe(20_000_000);
    expect(capFor(12)).toBe(8_000_000);
    expect(capFor(0.5)).toBe(1_000_000);
  });
});

describe('channel addresses', () => {
  const relay = 'https://relay.example.dev/?url=https%3A%2F%2Ftv.example%2Fplay%2F3860';
  it('tells lists, raw streams and unknown addresses apart', () => {
    expect(isHlsUrl('http://a.b/x.m3u8?t=1')).toBe(true);
    expect(isHlsUrl('https://r.dev/?url=http%3A%2F%2Fa%2Fx.m3u8&k=1')).toBe(true);
    expect(isHlsUrl(relay)).toBe(false);
    expect(hasExt(relay)).toBe(false);
    expect(hasExt('http://tv.example.com:8080/live/u/p/12.ts?x=1')).toBe(true);
    expect(hasExt('http://tv.example.com:8080/u/p/12')).toBe(false);
  });
  it('remembers a server that sends lists', () => {
    expect(knownHlsHost(relay)).toBe(false);
    noteHlsHost(relay);
    expect(knownHlsHost('https://relay.example.dev/?url=other')).toBe(true);
    expect(knownHlsHost('https://elsewhere.dev/1')).toBe(false);
  });
});
