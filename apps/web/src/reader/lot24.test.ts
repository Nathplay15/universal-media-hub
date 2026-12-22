// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { groupBlocks, wrap } from './bubbles';
import { readOf, sameManga } from '../lib/mangaSync';
import { addAnchor, blockAt, chapterAnchors, findSpoken, matching, merge, textAt, timeAt, type Block } from '../lib/readAlong';

const b = (text: string, x: number, y: number, w: number, h: number, lines = 1) => ({ text, x, y, w, h, lines });

describe('bulles', () => {
  it('rassemble les colonnes d’une bulle, de droite à gauche', () => {
    const g = groupBlocks([b('世界の', 100, 100, 20, 80), b('こんにちは', 124, 100, 20, 100), b('終わり', 400, 500, 20, 60), b('PAGE 12', 10, 900, 60, 12)], 'ja');
    expect(g.map((x) => x.text)).toEqual(['こんにちは世界の', '終わり']);
    expect(g[0]).toMatchObject({ x: 100, y: 100, w: 44, h: 100 });
  });
  it('recolle les mots coupés en anglais', () => expect(groupBlocks([b('I can not be-\nlieve it', 0, 0, 90, 40, 2)], 'latin')[0].text).toBe('I can not believe it'));
  it('coupe en lignes, ou refuse si un mot dépasse', () => {
    const m = (t: string) => t.length;
    expect(wrap('le petit chat dort', 9, m)).toEqual(['le petit', 'chat dort']);
    expect(wrap('anticonstitutionnellement', 9, m)).toBeNull();
  });
});

describe('mangas lus', () => {
  it('lit le numéro du tome ou du chapitre', () => {
    expect(readOf('Tome 3', 180)).toEqual({ volume: 3, chapter: undefined });
    expect(readOf('Tome 3 · Chapitre 21', 20)).toEqual({ volume: 3, chapter: 21 });
    expect(readOf('One Piece T03', 200)).toEqual({ volume: 3, chapter: undefined });
    expect(readOf('Berserk v12 (2005)', 220).volume).toBe(12);
    expect(readOf('Chapter 105.5', 20).chapter).toBe(105);
    expect(readOf('第12巻', 190).volume).toBe(12);
    expect(readOf('第7話', 20).chapter).toBe(7);
    expect(readOf('Naruto 045.cbz', 20)).toEqual({ chapter: 45 });
    expect(readOf('Naruto 45', 190)).toEqual({ volume: 45 });
    expect(readOf('Akira', 190)).toEqual({});
  });
  it('n’envoie rien si aucun titre ne correspond exactement', () => {
    const hit = { id: 1, idMal: 2, volumes: 27, title: { romaji: 'Shingeki no Kyojin', english: 'Attack on Titan', native: '進撃の巨人' }, synonyms: ['L’Attaque des Titans'] };
    expect(sameManga('L\'attaque des titans', [hit])?.id).toBe(1);
    expect(sameManga('進撃の巨人', [hit])?.id).toBe(1);
    expect(sameManga('Attack on Titan: No Regrets', [hit])).toBeNull();
  });
});

describe('lire et écouter', () => {
  const vocab = 'maison jardin fenêtre silence voyage lumière montagne rivière chemin matin soleil village porte musique cheval forêt nuage pierre lettre bateau'.split(' ');
  let n = 3;
  const sentence = (k: number) => Array.from({ length: k }, () => vocab[(n = (n * 1103515245 + 12345) & 0x7fffffff) % vocab.length] + ((n >> 8) % 5 ? '' : 's')).join(' ');
  const blocks: Block[] = [];
  let at = 0;
  for (let ch = 0; ch < 6; ch++) for (let i = 0; i < 40; i++) {
    const text = i ? sentence(30) : `Chapitre ${['I', 'II', 'III', 'IV', 'V', 'VI'][ch]}`;
    blocks.push({ ch, b: i, start: at, text });
    at += text.length + 1;
  }
  const chapters = [1, 2, 3, 4, 5, 6].map((c) => ({ start: (c - 1) * 1000 + 30, title: `Chapter ${c}` }));
  const a = chapterAnchors(blocks, chapters, 6100);
  it('se cale sur les chapitres, chiffres romains compris', () => {
    expect(blockAt(blocks, textAt(a, 2031))).toMatchObject({ ch: 2, b: 0 });
    expect(Math.round(timeAt(a, textAt(a, 2500)))).toBe(2500);
  });
  it('retrouve un passage mal entendu', () => {
    const target = blocks.find((x) => x.ch === 3 && x.b === 20)!;
    const heard = target.text.split(' ').slice(0, 18).map((w, i) => (i % 4 === 2 ? 'brouillard' : w));
    const p = findSpoken(blocks, heard, target.start + 3000, 12000)!;
    expect(Math.abs(p - target.start)).toBeLessThan(20);
  });
  it('ne devine pas quand rien ne correspond', () => expect(findSpoken(blocks, 'the quick brown fox jumps over a lazy dog tonight'.split(' '), 5000, 12000)).toBeNull());
  it('un nouveau repère efface ceux qui le contredisent', () => {
    expect(addAnchor([{ t: 10, p: 100 }, { t: 100, p: 5000 }], { t: 50, p: 6000 })).toEqual([{ t: 10, p: 100 }, { t: 50, p: 6000 }]);
    expect(merge([{ t: 0, p: 0 }, { t: 20, p: 900 }], [{ t: 10, p: 1000 }])).toEqual([{ t: 0, p: 0 }, { t: 10, p: 1000 }]);
  });
  it('propose les livres audio du même titre', () => {
    const i = (id: string, title: string, type = 'book') => ({ id, title, type, provider: 'a' }) as never;
    expect(matching('Dune - Tome 1', [i('1', 'Dune'), i('2', 'Fondation'), i('3', 'Dune', 'movie')]).map((x) => x.id)).toEqual(['1']);
  });
});
