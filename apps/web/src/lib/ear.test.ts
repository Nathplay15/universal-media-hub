// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { bits, common, HOP, IntroEar, introStore, locate, pack, unpack } from './intro';
import { findBreaks } from './ads';

/** Tirage reproductible */
const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
  return ((t ^ (t >>> 14)) >>> 8) & 0xffff;
};
const noise = (n: number, seed: number) => {
  const r = rng(seed * 7919);
  return Int32Array.from({ length: n }, () => (r() << 16) ^ r() || 1);
};
/** Même son après une autre compression : un bit sur dix change */
const worn = (a: Int32Array, seed: number) => {
  const r = rng(seed * 104729);
  return a.map((x) => {
    let y = x;
    for (let b = 0; b < 32; b++) if (r() % 100 < 10) y ^= 1 << b;
    return y || 1;
  });
};
const n = (s: number) => Math.round(s / HOP);
const join = (...l: Int32Array[]) => Int32Array.from(l.flatMap((a) => [...a]));

const tune = noise(n(40), 5);
const ep = (before: number, seed: number) => join(noise(n(before), seed), worn(tune, seed + 1), noise(n(200), seed + 2));

describe('générique reconnu à l’oreille', () => {
  beforeEach(() => introStore.set({}));
  it('compte les bits', () => expect([bits(0), bits(-1), bits(5)]).toEqual([0, 32, 2]));
  it('garde les empreintes telles quelles', () => expect([...unpack(pack(Int32Array.of(1, -2, 70000)))]).toEqual([1, -2, 70000]));
  it('trouve le passage commun à deux épisodes', () => {
    const c = common(ep(60, 10), ep(20, 20))!;
    expect(Math.abs(c.a * HOP - 60)).toBeLessThan(1);
    expect(Math.abs(c.b * HOP - 20)).toBeLessThan(1);
    expect(Math.abs(c.len * HOP - 40)).toBeLessThan(1.5);
  });
  it('ne trouve rien entre deux épisodes sans rapport', () => {
    expect(common(noise(n(300), 1), noise(n(300), 2))).toBeNull();
    expect(locate(tune, noise(24, 99))).toBe(-1);
  });
  it('apprend sur deux épisodes et prévient au troisième', () => {
    const play = (ref: string, a: Int32Array, on = (_: { start: number; end: number }) => {}) => {
      const ear = new IntroEar('serie', ref, on);
      for (let i = 0; i < a.length && ear.wants(i * HOP); i += 11) ear.feed(i * HOP, [...a.subarray(i, i + 11)]);
      ear.done();
    };
    play('e1', ep(60, 30));
    play('e1', ep(60, 30));
    expect(introStore.get().serie.tune).toBeUndefined();
    play('e2', ep(20, 40));
    expect(introStore.get().serie.tune).toBeTruthy();
    let got: { start: number; end: number } | null = null;
    play('e3', ep(95, 50), (s) => (got = s));
    expect(Math.abs(got!.start - 95)).toBeLessThan(1.5);
    expect(Math.abs(got!.end - 135)).toBeLessThan(1.5);
  });
});

describe('coupures pub', () => {
  const show = (s: number, seed: number) => {
    const r = rng(seed);
    // Un programme a aussi des silences, à des moments quelconques
    return Array.from({ length: s * 20 }, (_, i) => (i % 733 < 6 && r() % 3 ? 90 : 25 + (r() % 15)));
  };
  const spots = (l: number[]) => l.flatMap((s) => [...new Array<number>(4).fill(100), ...new Array<number>(s * 20 - 4).fill(18)]);
  it('trouve la coupure et laisse le programme', () => {
    const loud = Uint8Array.from([...show(900, 1), ...spots([10, 30, 20, 15, 30, 25, 20, 30]), 100, 100, 100, ...show(900, 2)]);
    const b = findBreaks(loud, 0.05);
    expect(b).toHaveLength(1);
    expect(Math.abs(b[0].start - 900)).toBeLessThan(2);
    expect(Math.abs(b[0].end - 1080)).toBeLessThan(2);
  });
  it('ne trouve rien dans un programme sans pub', () => expect(findBreaks(Uint8Array.from(show(3000, 7)), 0.05)).toEqual([]));
});
