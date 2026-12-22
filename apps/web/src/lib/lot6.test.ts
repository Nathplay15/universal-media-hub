import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Ces modules enregistrent leurs données dès le chargement : une fenêtre minimale suffit
vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>;
  g.window ??= globalThis;
  g.dispatchEvent ??= () => true;
  g.addEventListener ??= () => {};
});
import { haMoment, haStore, haWants } from './homeAssistant';
import { guestAsks, guestRows, guestSubmit } from './guest';
import { guestPageHtml } from './guestPage';

const film = (id: string, more = {}) => ({ id, provider: 'j', type: 'movie' as const, title: 'Film', poster: `http://nas/${id}.jpg?api_key=SECRET`, ...more });

describe('Home Assistant', () => {
  const ran: string[] = [];
  const run = async (e: string) => void ran.push(e);
  beforeEach(() => {
    vi.useFakeTimers();
    ran.length = 0;
    haStore.set({ url: 'http://ha', token: 'x', play: 'scene.film', pause: 'scene.pause', stop: 'scene.fin' });
  });
  afterEach(() => vi.useRealTimers());
  it('runs a scene per moment, not on seeks nor between episodes', () => {
    haMoment('pause', run); // chargement avant la première image
    haMoment('play', run);
    vi.advanceTimersByTime(10);
    haMoment('pause', run); // saut
    vi.advanceTimersByTime(500);
    haMoment('play', run);
    vi.advanceTimersByTime(5000);
    expect(ran).toEqual(['scene.film']);
    haMoment('stop', run); // épisode suivant
    vi.advanceTimersByTime(1000);
    haMoment('play', run);
    vi.advanceTimersByTime(9000);
    expect(ran).toEqual(['scene.film']);
    haMoment('pause', run);
    vi.advanceTimersByTime(2000);
    haMoment('stop', run);
    vi.advanceTimersByTime(5000);
    expect(ran).toEqual(['scene.film', 'scene.pause', 'scene.fin']);
  });
  it('only for films and episodes', () => {
    expect(haWants(film('1'))).toBe(true);
    expect(haWants(film('1', { extra: { trailer: true } }))).toBe(false);
    expect(haWants({ ...film('1'), type: 'channel' })).toBe(false);
  });
});

describe('guest mode', () => {
  it('never shows refs or addresses to a guest', () => {
    const { rows, images } = guestRows([film('jf-1:a'), film('jf-1:b'), { ...film('x:c'), type: 'folder' }]);
    expect(rows).toHaveLength(2);
    expect(JSON.stringify(rows)).not.toMatch(/SECRET|jf-1|http/);
    expect(images[rows[0].i]).toContain('SECRET');
  });
  it('accepts only titles it has shown, once each', () => {
    const { rows } = guestRows([film('jf-1:z')]);
    guestSubmit({ i: '9999', n: 'Eve' });
    guestSubmit({ i: rows[0].i, n: ' Léa ' });
    guestSubmit({ i: rows[0].i, n: 'Léa' });
    expect(guestAsks.get().map((a) => `${a.name}:${a.item.id}`)).toEqual(['Léa:jf-1:z']);
  });
  it('page works offline', () => expect(guestPageHtml()).not.toMatch(/<(script|link)[^>]+(src|href)=/));
});
