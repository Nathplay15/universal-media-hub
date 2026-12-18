import { describe, expect, it } from 'vitest';
import { parseAss, parseSubtitles, parseTime } from './subs';

describe('parseTime', () => {
  it('lit les formats SRT, VTT et ASS', () => {
    expect(parseTime('00:01:02,500')).toBeCloseTo(62.5);
    expect(parseTime('01:02.250')).toBeCloseTo(62.25);
    expect(parseTime('1:00:00.00')).toBe(3600);
    expect(Number.isNaN(parseTime('nope'))).toBe(true);
  });
});

describe('SRT / VTT', () => {
  it('parse un SRT avec BOM et retours Windows', () => {
    const srt = '\uFEFF1\r\n00:00:01,000 --> 00:00:03,500\r\nBonjour <i>toi</i>\r\n\r\n2\r\n00:00:04,000 --> 00:00:05,000\r\nLigne 1\r\nLigne 2\r\n';
    const cues = parseSubtitles(srt, 'srt');
    expect(cues).toHaveLength(2);
    expect(cues[0]).toMatchObject({ start: 1, end: 3.5 });
    expect(cues[0].text).toContain('Bonjour');
    expect(cues[1].text).toBe('Ligne 1\nLigne 2');
  });

  it('parse un WebVTT avec réglages de position', () => {
    const vtt = 'WEBVTT\n\nNOTE commentaire\n\n00:00:01.000 --> 00:00:02.000 line:90%\nSalut\n';
    const cues = parseSubtitles(vtt, 'vtt');
    expect(cues).toHaveLength(1);
    expect(cues[0]).toMatchObject({ start: 1, end: 2, text: 'Salut' });
  });
});

describe('ASS', () => {
  it('respecte la ligne Format et nettoie les balises', () => {
    const ass = `[Script Info]
Title: test

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:01.23,0:00:04.56,Default,,0,0,0,,{\\an8}Bonjour, le monde\\NDeuxième ligne
Comment: 0,0:00:05.00,0:00:06.00,Default,,0,0,0,,ignoré
`;
    const cues = parseAss(ass);
    expect(cues).toHaveLength(1);
    expect(cues[0].start).toBeCloseTo(1.23);
    expect(cues[0].end).toBeCloseTo(4.56);
    expect(cues[0].text).toBe('Bonjour, le monde\nDeuxième ligne');
    expect(parseSubtitles(ass)).toHaveLength(1);
  });
});
