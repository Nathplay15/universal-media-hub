// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MediaItem } from '@umh/types';

vi.mock('../plugins', async (real) => ({
  ...(await real<object>()),
  Pair: { start: async () => ({ url: 'http://1.2.3.4:8737/?k=abc' }), stop: async () => {}, reply: async (r: { body: string }) => void replies.push(JSON.parse(r.body)), addListener: async (n: string, f: (e: unknown) => void) => { on[n] = f; return { remove: async () => {} }; } },
}));
const track = (id: string): MediaItem => ({ id, provider: 'a', type: 'track', title: `T ${id}`, artist: 'X' });
vi.mock('../direct/engine', async (real) => ({ ...(await real<object>()), search: async () => ['1', '2', '3', '4', '5'].map(track) }));
const replies: { items?: { i: string }[]; list?: { t: string; v: number; me: boolean; own: boolean }[]; now?: { t: string } }[] = [];
const on: Record<string, (e: unknown) => void> = {};

import { audioStore } from '../player/audioStore';
import { byVotes, jukeStore, jukeSubmit, placed, startJuke, stopJuke } from './jukebox';
import { withSkip } from './skips';
import { parseTranscript } from './transcript';
import { dueWords, rate, wordsOf, type WordCard } from './words';
import { albumsOf } from '../direct/providers/phoneMusic';

describe('file de soirée', () => {
  const ask = async (q: string) => {
    on.ask({ id: 'queue', rid: 'r', q });
    await new Promise((r) => setTimeout(r, 5));
    return replies.pop()!;
  };
  beforeEach(async () => {
    await stopJuke();
    audioStore.set((s) => ({ ...s, queue: [track('a'), track('b')], index: 0, playing: true, shuffle: true }));
    await startJuke();
  });
  const alice = 'alice-123';
  const bob = 'bob-45678';
  it('ajoute après le titre en cours, dans l’ordre des votes', async () => {
    const { items } = await ask('titre');
    expect(audioStore.get().shuffle).toBe(false);
    expect(jukeSubmit({ i: items![0].i, c: alice, n: 'Alice' })).toBeNull();
    expect(jukeSubmit({ i: items![1].i, c: alice })).toBeNull();
    expect(audioStore.get().queue.map((x) => x.id)).toEqual(['a', '1', '2', 'b']);
    expect(jukeSubmit({ i: items![1].i, c: bob })).toBeNull();
    expect(audioStore.get().queue.map((x) => x.id)).toEqual(['a', '2', '1', 'b']);
    // Un second appui retire le vote
    jukeSubmit({ i: items![1].i, c: bob });
    expect(audioStore.get().queue.map((x) => x.id)).toEqual(['a', '1', '2', 'b']);
    const st = await ask(`~${alice}`);
    expect(st.now!.t).toBe('T a');
    expect(st.list!.map((x) => [x.t, x.v, x.own])).toEqual([['T 1', 1, true], ['T 2', 1, true]]);
  });
  it('trois titres par personne, et rien qui n’a pas été montré', async () => {
    const { items } = await ask('titre');
    expect([0, 1, 2, 3].map((n) => jukeSubmit({ i: items![n].i, c: alice }))).toEqual([null, null, null, 'many']);
    expect(jukeSubmit({ i: '99999', c: bob })).toBe('no');
    expect(jukeSubmit({ i: items![0].i, c: '' })).toBe('no');
  });
  it('la demande disparaît quand elle passe', async () => {
    const { items } = await ask('titre');
    jukeSubmit({ i: items![0].i, c: alice });
    audioStore.set((s) => ({ ...s, index: 1 }));
    expect(jukeStore.get()!.list).toEqual([]);
  });
  it('file finie : le titre ajouté démarre', async () => {
    const { items } = await ask('titre');
    audioStore.set((s) => ({ ...s, index: 1, playing: false, duration: 100, position: 99 }));
    jukeSubmit({ i: items![0].i, c: alice });
    expect(audioStore.get()).toMatchObject({ index: 2, playing: true });
  });
  it('tri', () => {
    const w = (id: string, at: number, n: number) => ({ item: track(id), name: '', by: '', at, votes: Array(n).fill('v') });
    expect(byVotes([w('x', 1, 1), w('y', 2, 3), w('z', 0, 1)]).map((v) => v.item.id)).toEqual(['y', 'z', 'x']);
    expect(placed([track('a'), track('y')], 0, [w('y', 0, 1)]).map((x) => x.id)).toEqual(['a', 'y']);
  });
});

describe('scènes à passer', () => {
  it('se rejoignent quand elles se chevauchent, pour les mêmes personnes', () => {
    const l = withSkip(withSkip([], { start: 50, end: 40 }), { start: 45, end: 60 });
    expect(l).toEqual([{ start: 40, end: 60 }]);
    expect(withSkip(l, { start: 45, end: 70, kids: true })).toHaveLength(2);
    expect(withSkip(l, { start: 10, end: 20 }).map((x) => x.start)).toEqual([10, 40]);
  });
});

describe('mots appris', () => {
  const c: WordCard = { word: 'rain', lang: 'en', meaning: 'pluie', line: '', from: '', at: 0, box: 0, due: 0 };
  it('reviennent de plus en plus tard, ou du début', () => {
    const a = rate(c, true, 0);
    expect(a).toMatchObject({ box: 1, due: 86400_000 });
    expect(rate(a, true, 0).due).toBe(3 * 86400_000);
    expect(rate(a, false, 0)).toMatchObject({ box: 0, due: 600_000 });
    expect(rate({ ...c, box: 5 }, true, 0).box).toBe(5);
    expect(dueWords([{ ...c, due: 5 }, { ...c, due: 1 }, { ...c, due: 99 }], 10).map((x) => x.due)).toEqual([1, 5]);
  });
  it('découpe une réplique', () => {
    expect(wordsOf("<i>- Don't go, it's raining!</i>")).toEqual(["Don't", 'go', "it's", 'raining']);
    expect(wordsOf('你好，世界', 'zh').join('')).toBe('你好世界');
  });
});

describe('texte des podcasts', () => {
  it('SRT, WebVTT et JSON', () => {
    expect(parseTranscript('1\n00:00:01,000 --> 00:00:02,000\nBonjour')).toHaveLength(1);
    expect(parseTranscript('WEBVTT\n\n00:01.000 --> 00:02.000\nBonjour')[0].text).toBe('Bonjour');
    const j = parseTranscript(JSON.stringify({ segments: [{ startTime: 0, endTime: 0.4, body: 'Bonjour' }, { startTime: 0.4, endTime: 1, body: 'à tous.' }, { startTime: 1.1, endTime: 2, body: 'Bienvenue' }] }));
    expect(j.map((x) => x.text)).toEqual(['Bonjour à tous.', 'Bienvenue']);
  });
});

describe("musique de l'appareil", () => {
  it('range par album', () => {
    const t = (id: string, artist: string, track: number, added = 1) => ({ id, title: id, artist, artistId: artist, album: 'Best', albumId: '9', duration: 10, track, year: 0, added });
    const [a] = albumsOf([t('b', 'X', 2, 5), t('a', 'X', 1)]);
    expect(a).toMatchObject({ artist: 'X', added: 5, year: undefined });
    expect(a.tracks.map((x) => x.id)).toEqual(['a', 'b']);
    expect(albumsOf([t('a', 'X', 1), t('b', 'Y', 2)])[0].artist).not.toBe('X');
  });
});
