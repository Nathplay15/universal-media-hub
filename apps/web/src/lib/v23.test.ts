import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>;
  g.window ??= globalThis;
  g.dispatchEvent ??= () => true;
  g.addEventListener ??= () => {};
});
import { findLines } from '../player/dialogue';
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
