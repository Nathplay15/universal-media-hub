import { describe, expect, it } from 'vitest';
import type { MediaItem } from '@umh/types';
import { channelByNumber, channelKey, channelQuality, groupChannels, nextVersion } from './liveTv';

const ch = (id: string, title: string, extra: Partial<MediaItem> = {}): MediaItem => ({ id, provider: 's', type: 'channel', title, ...extra });

describe('live channels', () => {
  it('finds the quality and the name without it', () => {
    expect(channelQuality('FR: TF1 FHD')).toBe(3);
    expect(channelQuality('|FR| M6 ⁴ᴷ')).toBe(4);
    expect(channelQuality('Arte')).toBe(0);
    expect(channelKey('FR: TF1 FHD')).toBe(channelKey('FR - TF1 (SD)'));
    expect(channelKey('FR: TF1 HD')).not.toBe(channelKey('BE: TF1 HD'));
    expect(channelKey('Canal+ HD')).not.toBe(channelKey('Canal HD'));
    expect(channelKey('HD')).toBe('hd');
  });
  it('groups versions, best one first, and keeps the choice', () => {
    const l = [ch('a', 'TF1 SD', { channelNumber: '1' }), ch('b', 'TF1 4K'), ch('c', 'TF1 FHD'), ch('d', 'M6 HD')];
    const g = groupChannels(l);
    expect(g.map((x) => x.id)).toEqual(['c', 'd']);
    expect(g[0].extra?.versions).toEqual(['c', 'b', 'a']);
    expect(g[0].channelNumber).toBe('1');
    expect(groupChannels(l, {}, true)[0].id).toBe('b');
    expect(groupChannels(l, { 's|tf1': 'a' })[0].id).toBe('a');
  });
  it('moves on to a version not tried yet', () => {
    expect(nextVersion('a', ['a', 'b', 'c'])).toBe('b');
    expect(nextVersion('b', ['a', 'b', 'c'])).toBe('c');
    expect(nextVersion('c', ['a', 'b', 'c'])).toBeUndefined();
  });
  it('finds a channel by number', () => {
    expect(channelByNumber([ch('a', 'A', { channelNumber: '7' }), ch('b', 'B')], 7)?.id).toBe('a');
    expect(channelByNumber([ch('a', 'A', { channelNumber: '7' }), ch('b', 'B')], 2)).toBeUndefined();
    expect(channelByNumber([ch('a', 'A'), ch('b', 'B')], 2)?.id).toBe('b');
  });
});
