import { describe, expect, it } from 'vitest';
import { castMime, castPlan, phoneOnly, tvMime, tvReads } from './castPlan';

const S = (o: object) => ({ kind: 'direct', url: 'http://nas/a.mkv', ...o }) as Parameters<typeof castPlan>[1];
const how = (p: ReturnType<typeof castPlan>) => p.map((a) => a.relay ?? 'direct');

describe('façons d\'envoyer un flux', () => {
  it('Chromecast : directement, puis par le téléphone', () => {
    expect(how(castPlan('chromecast', S({ kind: 'hls', url: 'https://jf/master.m3u8' })))).toEqual(['direct', 'hls']);
    expect(how(castPlan('chromecast', S({ url: 'http://x/a.mp4', fallback: { kind: 'hls', url: 'http://x/b.m3u8' } })))).toEqual(['direct', 'file', 'direct', 'hls']);
  });
  it('chaîne en flux continu : découpée pour le Chromecast', () => {
    const p = castPlan('chromecast', S({ url: 'http://tv/live/1.ts', extra: { mpegts: true, container: 'mpegts' }, fallback: { kind: 'hls', url: 'http://tv/live/1.m3u8' } }));
    expect(how(p)).toEqual(['ts2hls', 'hls']);
    expect(p[1].url).toBe('http://tv/live/1.m3u8');
  });
  it('en-têtes exigés ou fichier du téléphone : toujours par le téléphone', () => {
    expect(how(castPlan('chromecast', S({ kind: 'hls', url: 'http://tv/1.m3u8', extra: { headers: { 'User-Agent': 'x' } } })))).toEqual(['hls']);
    expect(how(castPlan('chromecast', S({ url: 'https://localhost/_capacitor_file_/a.mp4' })))).toEqual(['file']);
    expect(phoneOnly('http://127.0.0.1:4000/f')).toBe(true);
    expect(phoneOnly('http://192.168.1.4/f')).toBe(false);
  });
  it('DLNA : pas de HLS ni de HTTPS direct', () => {
    expect(how(castPlan('dlna', S({ kind: 'hls', url: 'http://x/a.m3u8' })))).toEqual(['hls2ts']);
    expect(how(castPlan('dlna', S({})))).toEqual(['direct', 'file']);
    expect(how(castPlan('dlna', S({ url: 'https://nas/a.mkv' })))).toEqual(['file']);
  });
  it('reconnaît le conteneur', () => {
    expect(castMime(S({ url: 'http://jf/Videos/1/stream?static=true', extra: { container: 'mov,mp4,m4a' } }) as never)).toBe('video/mp4');
    expect(castMime(S({ url: 'http://jf/x', extra: { container: 'mkv' } }) as never)).toBe('video/x-matroska');
    expect(castMime(S({ url: 'http://s/x', extra: { container: 'flac' } }) as never, true)).toBe('audio/flac');
  });
  it('formats annoncés par la télé', () => {
    expect(tvReads([], 'video/x-matroska')).toBe(true);
    expect(tvReads(['video/mp4'], 'video/x-matroska')).toBe(false);
    expect(tvReads(['video/x-mkv'], 'video/x-matroska')).toBe(true);
    expect(tvMime(['video/x-mkv'], 'video/x-matroska')).toBe('video/x-mkv');
  });
});
