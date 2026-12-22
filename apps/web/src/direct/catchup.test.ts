import { describe, expect, it } from 'vitest';
import { catchupUrl, parseCatchup, xtreamParts } from './catchup';
import { parseM3u } from './util';

const S = Date.UTC(2026, 0, 2, 20, 0) / 1000;
const E = S + 5400;
const NOW = S + 86400;

describe('catch-up TV', () => {
  it('reads playlist attributes', () => {
    const { entries } = parseM3u('#EXTM3U catchup="append" catchup-days="3" catchup-source="?utc={utc}"\n#EXTINF:-1 catchup="default" catchup-days="5" catchup-source="http://h/a?s=${start}&d={duration}",A\nhttp://h/a.m3u8\n#EXTINF:-1 tvg-rec="2",B\nhttp://h/b.m3u8\n#EXTINF:-1 tvg-rec="0",C\nhttp://h/c.m3u8\n#EXTINF:-1,D\nhttp://h/d.m3u8');
    expect(entries.map((e) => e.catchup)).toEqual([
      { type: 'default', source: 'http://h/a?s=${start}&d={duration}', days: 5 },
      { type: 'append', source: '?utc={utc}', days: 2 },
      undefined,
      { type: 'append', source: '?utc={utc}', days: 3 },
    ]);
    expect(parseCatchup(() => undefined)).toBeUndefined();
  });
  it('builds addresses', () => {
    expect(catchupUrl('http://h/a', { type: 'default', source: 'http://h/x?s=${start}&e={utcend}&m={duration:60}', days: 1 }, S, E, NOW)).toBe(`http://h/x?s=${S}&e=${E}&m=90`);
    expect(catchupUrl('http://h/a.m3u8?t=1', { type: 'shift', days: 1 }, S, E, NOW)).toBe(`http://h/a.m3u8?t=1&utc=${S}&lutc=${NOW}`);
    expect(catchupUrl('http://h/ch/index.m3u8?token=z', { type: 'flussonic', days: 1 }, S, E, NOW)).toBe(`http://h/ch/index-${S}-5400.m3u8?token=z`);
    expect(catchupUrl('http://h/ch/mpegts', { type: 'flussonic', days: 1 }, S, E, NOW)).toBe(`http://h/ch/timeshift_abs-${S}.ts`);
    expect(catchupUrl('http://h:80/live/u/p/12.m3u8', { type: 'xc', days: 1 }, S, E, NOW, 3600)).toBe('http://h:80/timeshift/u/p/90/2026-01-02:21-00/12.m3u8');
    expect(catchupUrl('http://h/x.m3u8', { type: 'xc', days: 1 }, S, E, NOW)).toBeNull();
    expect(xtreamParts('http://h/u/p/55')?.id).toBe('55');
  });
});
