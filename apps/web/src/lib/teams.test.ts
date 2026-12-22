import { describe, expect, it } from 'vitest';
import { readProbe } from './channelCheck';
import { dedupe, teamIn, type Match } from './teams';

describe('favorite teams', () => {
  it('matches whole names, not parts of words', () => {
    expect(teamIn({ title: 'Ligue 1 : Lens / Marseille' }, ['Marseille'])).toBe('Marseille');
    expect(teamIn({ title: 'Plus belle la vie, à Marseillette' }, ['Marseille'])).toBeUndefined();
    expect(teamIn({ title: 'Football', desc: "Saint-Étienne - Lyon. En direct du stade." }, ['Saint Etienne'])).toBe('Saint Etienne');
    expect(teamIn({ title: 'Documentaire', desc: 'La vie à Lyon.' }, ['Lyon'])).toBeUndefined();
    expect(teamIn({ title: 'PSG - OM (rediffusion)' }, ['PSG'])).toBeUndefined();
  });
  it('keeps one entry per match', () => {
    const m = (id: string, start: number) => ({ team: 'PSG', channel: { id }, program: { start, title: 'PSG' } }) as unknown as Match;
    expect(dedupe([m('b', 1e9), m('a', 1e9), m('c', 2e9)]).map((x) => x.channel.id)).toEqual(['b', 'c']);
  });
});

describe('channel check', () => {
  it('tells a dead channel from a refused one', () => {
    expect(readProbe({ status: 200, bytes: 90, head: '#EXTM3U\n' }, true)).toBe('ok');
    expect(readProbe({ status: 200, bytes: 90, head: '<!DOCTYPE html>' }, false)).toBe('dead');
    expect(readProbe({ status: 200, bytes: 0 }, false)).toBe('dead');
    expect(readProbe({ status: 404 }, true)).toBe('dead');
    expect(readProbe({ status: 403 }, true)).toBe('unsure');
    expect(readProbe({ status: 0 }, true)).toBe('dead');
  });
});
