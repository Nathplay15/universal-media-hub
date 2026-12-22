// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { showName, toRecord, type ShowRule } from './showRecorder';
import { pickVoices, toCues } from '../player/listen';
import { isPlain, pictureKey, pictureStore, setPicture } from '../player/showPrefs';

const p = (title: string, start: number, extra = {}) => ({ id: `${start}`, channel: 'c', title, start, stop: start + 3600_000, ...extra });

describe('enregistrer toute une série', () => {
  const rule: ShowRule = { channel: { id: 'x:1', provider: 'x', type: 'channel', title: 'Une' }, title: 'Plus belle la vie', seen: [], had: [] };
  it('reconnaît le même programme malgré le numéro d’épisode', () => {
    for (const t of ['Plus belle la vie (S2 E14)', 'Plus belle la vie - S02E14', 'PLUS BELLE LA VIE épisode 12', 'Plus belle la vie Saison 3']) expect(showName(t)).toBe('plus belle la vie');
    expect(showName('Plus belle la vie, encore plus')).not.toBe('plus belle la vie');
    expect(showName('ニュース')).toBe('ニュース');
  });
  it('ne prend ni les rediffusions, ni ce qui est déjà vu, ni le passé', () => {
    const now = 10_000_000;
    const l = [p('Plus belle la vie', now + 9e6, { desc: 'B' }), p('Plus belle la vie', now + 1e6, { desc: 'A' }), p('Plus belle la vie', now + 5e6, { desc: 'A' }), p('Journal', now + 2e6), p('Plus belle la vie', now - 9e6), p('Plus belle la vie', now + 12e6, { desc: 'C' })];
    expect(toRecord({ ...rule, seen: [now + 9e6], had: ['C'] }, l, now).map((x) => x.start)).toEqual([now + 1e6]);
  });
});

describe('sous-titres créés à l’écoute', () => {
  const w = (t: string, at: number, step = 0.4) => t.split(' ').map((word, i) => ({ word, start: at + i * step, end: at + i * step + 0.3 }));
  it('coupe aux silences et date depuis le début de l’écoute', () => {
    const c = toCues([...w('bonjour tout le monde', 1), ...w('on y va', 5)], 100, 'fr');
    expect(c.map((x) => x.text)).toEqual(['Bonjour tout le monde', 'On y va']);
    expect(c[0].start).toBe(101);
    expect(c[1].start).toBe(105);
  });
  it('ne dépasse jamais deux lignes ni six secondes, sans chevauchement', () => {
    const c = toCues(w(Array(80).fill('longtemps').join(' '), 0, 0.31), 0, 'fr');
    for (const x of c) expect(x.text.split('\n').every((l) => l.length <= 46) && x.end - x.start < 7).toBe(true);
    for (let i = 1; i < c.length; i++) expect(c[i - 1].end).toBeLessThanOrEqual(c[i].start);
  });
  it('garde un petit modèle par langue', () => {
    const v = pickVoices([
      { lang: 'en-in', name: 'vosk-model-small-en-in-0.4', type: 'small', obsolete: 'false' },
      { lang: 'en-us', name: 'vosk-model-small-en-us-0.15', type: 'small', obsolete: 'false', size_text: '39.3MiB' },
      { lang: 'fr', name: 'vosk-model-small-fr-pguyot-0.3', type: 'small', obsolete: 'true' },
      { lang: 'fr', name: 'vosk-model-fr-0.22', type: 'big', obsolete: 'false' },
      { lang: 'cn', name: 'vosk-model-small-cn-0.22', type: 'small', obsolete: 'false' },
      { lang: 'de', name: '../x', type: 'small', obsolete: 'false' },
    ]);
    expect(v.map((x) => [x.lang, x.url.split('/').pop()])).toEqual([['en', 'vosk-model-small-en-us-0.15.zip'], ['zh', 'vosk-model-small-cn-0.22.zip']]);
  });
});

it('réglage de l’image : par série, oublié quand il revient à zéro', () => {
  const k = pictureKey({ id: 'a:1', type: 'episode', seriesId: 'a:s' });
  expect(k).toBe('a:s');
  setPicture(k, { brightness: 0.4 });
  expect(isPlain(pictureStore.get()[k])).toBe(false);
  setPicture(k, { brightness: 0 });
  expect(k in pictureStore.get()).toBe(false);
});
