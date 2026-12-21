import { describe, expect, it } from 'vitest';
import type { MediaItem } from '@umh/types';
import { extOf, formatBytes, pageLocal, parseItunesDuration, parseLrc, parseM3u, parseName, parseXmltv, parseXmltvDate } from './util';
import { normalizeBaseUrl } from './caps';

describe('parseName', () => {
  it('reconnaît un épisode SxxExx', () => {
    const r = parseName('The.Office.US.S02E05.Halloween.1080p.WEB-DL.x264.mkv');
    expect(r.series).toBe('The Office US');
    expect(r.season).toBe(2);
    expect(r.episode).toBe(5);
    expect(r.title).toBe('The Office US S02E05');
  });

  it('reconnaît le format 1x05', () => {
    const r = parseName('Dark 1x03 Passé et présent.mp4');
    expect(r.season).toBe(1);
    expect(r.episode).toBe(3);
  });

  it('extrait titre et année d\'un film', () => {
    const r = parseName('Blade.Runner.2049.2017.MULTi.2160p.UHD.mkv');
    expect(r.year).toBe(2017);
    expect(r.title).toBe('Blade Runner 2049');
  });

  it('garde un nom simple intact', () => {
    expect(parseName('Vacances à la mer.mp4').title).toBe('Vacances à la mer');
  });
});

describe('parseM3u', () => {
  const m3u = `#EXTM3U x-tvg-url="http://epg.example/guide.xml.gz"
#EXTINF:-1 tvg-id="tf1.fr" tvg-logo="http://logo/tf1.png" group-title="Généralistes" tvg-chno="1",TF1 HD
#EXTVLCOPT:http-user-agent=VLC/3.0
http://iptv.example/live/1.ts
#EXTINF:-1,Chaîne, avec virgule
#EXTGRP:Divers
http://iptv.example/live/2.m3u8
`;
  it('lit les chaînes et leurs attributs', () => {
    const { entries, epgUrl } = parseM3u(m3u);
    expect(epgUrl).toBe('http://epg.example/guide.xml.gz');
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({ name: 'TF1 HD', tvgId: 'tf1.fr', group: 'Généralistes', chno: '1', userAgent: 'VLC/3.0', url: 'http://iptv.example/live/1.ts' });
    expect(entries[1]).toMatchObject({ name: 'Chaîne, avec virgule', group: 'Divers' });
  });
});

describe('XMLTV', () => {
  it('convertit les dates avec fuseau', () => {
    expect(parseXmltvDate('20240101203000 +0100')).toBe(Date.UTC(2024, 0, 1, 19, 30, 0));
    expect(Number.isNaN(parseXmltvDate('n/a'))).toBe(true);
  });

  it('regroupe les programmes par chaîne', () => {
    const xml = `<tv>
      <programme start="20240101200000 +0000" stop="20240101210000 +0000" channel="tf1.fr"><title lang="fr">Le JT &amp; la météo</title><desc>Infos</desc></programme>
      <programme start="20240101210000 +0000" stop="20240101230000 +0000" channel="tf1.fr"><title>Film</title></programme>
      <programme start="20230101210000 +0000" stop="20230101230000 +0000" channel="tf1.fr"><title>Trop vieux</title></programme>
    </tv>`;
    const map = parseXmltv(xml, Date.UTC(2024, 0, 1, 0), Date.UTC(2024, 0, 2, 0));
    const tf1 = map.get('tf1.fr')!;
    expect(tf1).toHaveLength(2);
    expect(tf1[0].title).toBe('Le JT & la météo');
    expect(tf1[0].desc).toBe('Infos');
    expect(tf1[1].start).toBe(Date.UTC(2024, 0, 1, 21));
  });
});

describe('petits utilitaires', () => {
  it('extOf ignore la query string', () => {
    expect(extOf('http://x/film.MKV?token=1')).toBe('mkv');
    expect(extOf('/dossier.v2/fichier')).toBe('');
  });
  it('formatBytes', () => {
    expect(formatBytes(0)).toBe('');
    expect(formatBytes(1536)).toMatch(/1[,.]5 (Ko|KB)/);
  });
  it('parseItunesDuration', () => {
    expect(parseItunesDuration('3600')).toBe(3600);
    expect(parseItunesDuration('1:02:03')).toBe(3723);
    expect(parseItunesDuration('12:30')).toBe(750);
    expect(parseItunesDuration(undefined)).toBeUndefined();
  });
  it('normalizeBaseUrl', () => {
    expect(normalizeBaseUrl('192.168.1.10:8096/')).toBe('http://192.168.1.10:8096');
    expect(normalizeBaseUrl('https://jf.example.com/web/index.html#!/home')).toBe('https://jf.example.com');
    expect(normalizeBaseUrl('')).toBe('');
  });
});

describe('pageLocal', () => {
  const mk = (title: string, extra: Partial<MediaItem> = {}): MediaItem => ({ id: `x:${title}`, providerId: 'x', title, type: 'movie', ...extra }) as MediaItem;
  const all = [mk('Épisode 10', { year: 2001 }), mk('Épisode 2', { year: 1999, watched: true }), mk('Alpha', { year: 2020, favorite: true, genres: ['Action'] })];

  it('trie naturellement par titre', () => {
    expect(pageLocal(all, {}).items.map((i) => i.title)).toEqual(['Alpha', 'Épisode 2', 'Épisode 10']);
  });
  it('trie par année décroissante', () => {
    expect(pageLocal(all, { sort: 'year', order: 'desc' }).items[0].title).toBe('Alpha');
  });
  it('filtre et pagine', () => {
    expect(pageLocal(all, { filter: 'unwatched' }).total).toBe(2);
    expect(pageLocal(all, { filter: 'favorites' }).items[0].title).toBe('Alpha');
    expect(pageLocal(all, { genre: 'Action' }).total).toBe(1);
    const p = pageLocal(all, { offset: 1, limit: 1 });
    expect(p.items).toHaveLength(1);
    expect(p.total).toBe(3);
  });
});

describe('parseLrc', () => {
  it('lit les paroles synchronisées, plusieurs horodatages par ligne', () => {
    const l = parseLrc('[ar:Artiste]\n[00:12.50]Bonjour\n[01:02.00][00:05.10]Refrain\n');
    expect(l).toEqual([{ text: 'Refrain', start: 5.1 }, { text: 'Bonjour', start: 12.5 }, { text: 'Refrain', start: 62 }]);
  });
  it('garde le texte simple sans horodatage', () => {
    expect(parseLrc('\nLigne 1\n\nLigne 2\n')).toEqual([{ text: 'Ligne 1' }, { text: '' }, { text: 'Ligne 2' }]);
  });
});
