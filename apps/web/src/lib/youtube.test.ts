// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { parseFeed, parseYtLink } from './youtube';

it('reconnaît les liens de vidéos et de chaînes', () => {
  const v = { video: 'dQw4w9WgXcQ' };
  for (const l of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=4', 'youtu.be/dQw4w9WgXcQ?si=x', 'https://m.youtube.com/shorts/dQw4w9WgXcQ', 'https://music.youtube.com/watch?v=dQw4w9WgXcQ']) expect(parseYtLink(l)).toEqual(v);
  const c = 'UCabcdefghijklmnopqrstuv';
  expect(parseYtLink(`https://www.youtube.com/channel/${c}/videos`)).toEqual({ channel: c });
  expect(parseYtLink('https://youtube.com/@Nom.Test/videos')).toEqual({ handle: '@Nom.Test' });
  for (const l of ['chats mignons', 'https://exemple.com/watch?v=dQw4w9WgXcQ', 'https://youtube.com.pirate.net/watch?v=dQw4w9WgXcQ', 'youtube.com/watch?v=court']) expect(parseYtLink(l)).toBeNull();
});

it('lit le flux public d’une chaîne', () => {
  const f = parseFeed(`<?xml version="1.0"?><feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns="http://www.w3.org/2005/Atom"><title>Ma chaîne</title><entry><yt:videoId>dQw4w9WgXcQ</yt:videoId><yt:channelId>UCx</yt:channelId><title>A &amp; B</title><published>2026-01-02T00:00:00+00:00</published></entry></feed>`);
  expect(f.title).toBe('Ma chaîne');
  expect(f.videos).toEqual([{ id: 'dQw4w9WgXcQ', title: 'A & B', channel: 'Ma chaîne', channelId: 'UCx', thumb: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg', date: '2026-01-02T00:00:00+00:00' }]);
});
