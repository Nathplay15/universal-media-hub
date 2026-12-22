import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>;
  g.window ??= globalThis;
  g.dispatchEvent ??= () => true;
  g.addEventListener ??= () => {};
});
import { findLines } from '../player/dialogue';
import { hasExt, isHlsUrl, knownHlsHost, noteHlsHost } from '../direct/util';
import { bareTitle, matchScore, parsePlaylistFile } from './playlistFile';
import { makeQuestions, pointsFor } from './quiz';
import { RATE, renderSound, SOUNDS } from './sounds';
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

describe('playlist files', () => {
  it('reads the usual exports', () => {
    expect(parsePlaylistFile('Été.csv', '"Track URI","Track Name","Artist Name(s)","Album Name"\n"x","Hey, ""You""","A;B","C"\r\n')).toEqual([{ name: 'Été', tracks: [{ title: 'Hey, "You"', artist: 'A;B', album: 'C' }] }]);
    expect(parsePlaylistFile('p.csv', 'Playlist name;Title;Artist\nUn;T1;A1\nDeux;T2;A2').map((l) => l.name)).toEqual(['Un', 'Deux']);
    expect(parsePlaylistFile('mix.m3u', '#EXTM3U\n#EXTINF:120,Air - La Femme\n/a/b.mp3\nC:\\m\\03 - Daft Punk - One.mp3')[0]).toEqual({ name: 'mix', tracks: [{ artist: 'Air', title: 'La Femme' }, { artist: 'Daft Punk', title: 'One' }] });
    expect(parsePlaylistFile('Playlist1.json', JSON.stringify({ playlists: [{ name: 'Route', items: [{ track: { trackName: 'T', artistName: 'A', albumName: 'B' } }] }] }))).toEqual([{ name: 'Route', tracks: [{ title: 'T', artist: 'A', album: 'B' }] }]);
    expect(parsePlaylistFile('x.xspf', '<?xml version="1.0"?><playlist><title>L</title><trackList><track><creator>A &amp; B</creator><title>T</title></track></trackList></playlist>')[0]).toEqual({ name: 'L', tracks: [{ title: 'T', artist: 'A & B', album: undefined }] });
    expect(parsePlaylistFile('l.txt', '1. Air - Sexy Boy\n\nJust a title')[0].tracks).toEqual([{ artist: 'Air', title: 'Sexy Boy' }, { artist: '', title: 'Just a title' }]);
  });
  it('matches the right recording only', () => {
    expect(bareTitle('Heroes - 2017 Remaster')).toBe('heroes');
    expect(bareTitle('Song (feat. X) [Live 1999]')).toBe('song');
    const w = { title: 'Héroes - Remastered', artist: 'David Bowie, X' };
    expect(matchScore(w, { type: 'track', title: 'Heroes', artist: 'David Bowie' })).toBeGreaterThan(0);
    expect(matchScore(w, { type: 'track', title: 'Heroes', artist: 'Peter Gabriel' })).toBe(0);
    expect(matchScore(w, { type: 'album', title: 'Heroes', artist: 'David Bowie' })).toBe(0);
  });
});

describe('music quiz', () => {
  const pool = Array.from({ length: 12 }, (_, i) => ({ id: `s:${i}`, provider: 's', type: 'track' as const, title: `T${i % 10}`, artist: `A${i % 5}`, duration: 200 }));
  it('always offers four different answers, one right', () => {
    for (const kind of ['title', 'artist'] as const) {
      const qs = makeQuestions(pool, kind, 8);
      expect(qs.length).toBe(8);
      for (const q of qs) {
        expect(new Set(q.choices).size).toBe(4);
        expect(q.choices[q.answer]).toBe(kind === 'title' ? q.track.title : q.track.artist);
        expect(q.at).toBeGreaterThanOrEqual(50);
      }
    }
    expect(makeQuestions(pool.slice(0, 3), 'title', 5)).toEqual([]);
  });
  it('rewards speed', () => {
    expect(pointsFor(true, 0, 20)).toBe(100);
    expect(pointsFor(true, 20, 20)).toBe(50);
    expect(pointsFor(false, 1, 20)).toBeLessThan(0);
  });
});

describe('ambient sounds', () => {
  it('makes a clean loop for each one', async () => {
    for (const s of SOUNDS) {
      const w = await renderSound(s.id, 1);
      const v = new DataView(w.buffer);
      expect(w.length).toBe(44 + RATE * 4);
      let peak = 0;
      let sum = 0;
      for (let i = 44; i < w.length; i += 2) {
        const x = v.getInt16(i, true);
        peak = Math.max(peak, Math.abs(x));
        sum += x * x;
      }
      expect(peak).toBeLessThanOrEqual(32767);
      expect(Math.sqrt(sum / (RATE * 2))).toBeGreaterThan(600);
    }
  });
});
