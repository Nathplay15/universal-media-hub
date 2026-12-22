import { describe, expect, it } from 'vitest';
import { cropZoom } from './zoom';
import { nextBatch, wrapLine } from './subTranslate';

describe('black bar zoom', () => {
  it('enlarges a letterboxed film on a wide phone without cropping it', () => {
    expect(cropZoom({ w: 2400, h: 1080 }, { w: 1920, h: 1080 }, { vertical: 0.744, horizontal: 1 })).toBeCloseTo(1.25, 2);
  });
  it('changes nothing when bars are only outside the picture or missing', () => {
    expect(cropZoom({ w: 1920, h: 1080 }, { w: 1920, h: 1080 }, { vertical: 0.744, horizontal: 1 })).toBe(1);
    expect(cropZoom({ w: 2400, h: 1080 }, { w: 1920, h: 1080 }, { vertical: 1, horizontal: 1 })).toBe(1);
  });
  it('handles films boxed on the four sides', () => {
    expect(cropZoom({ w: 1920, h: 1080 }, { w: 1920, h: 1080 }, { vertical: 0.7, horizontal: 0.75 })).toBeCloseTo(1.333, 2);
  });
});

describe('subtitle translation', () => {
  const cues = Array.from({ length: 400 }, (_, i) => ({ start: i * 5, end: i * 5 + 4, text: 'x'.repeat(30) }));
  it('starts where you are and stays within ten minutes', () => {
    const b = nextBatch(cues, new Set(), 100);
    expect(cues[b[0]].start).toBe(95);
    expect(b.length).toBeLessThan(60);
    const all = new Set(cues.map((_, i) => i).filter((i) => cues[i].start <= 700));
    expect(nextBatch(cues, all, 100)).toEqual([]);
  });
  it('splits long sentences near the middle', () => {
    expect(wrapLine('Court')).toBe('Court');
    expect(wrapLine('Je ne savais pas que tu serais là ce soir, vraiment').split('\n')).toHaveLength(2);
  });
});
