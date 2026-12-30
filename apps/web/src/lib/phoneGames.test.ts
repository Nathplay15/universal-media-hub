import { zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { slugOfFile, CONSOLES, consoleFor } from './consoles';
import { cheatCode } from './emulator';
import { Pads } from './padServer';
import { padPageHtml } from './padPage';
import { gameId, gameTitle, guessConsole } from './phoneGames';

describe('games from the phone', () => {
  it('knows every console offered', () => {
    for (const [slug] of CONSOLES) expect(consoleFor(slug), slug).toBeDefined();
    expect(slugOfFile('Zelda (Europe).GBC')).toBe('gbc');
    expect(slugOfFile('disc.bin')).toBeUndefined();
  });
  it('looks inside archives', async () => {
    const zip = zipSync({ 'readme.txt': new Uint8Array(3), 'Mario.sfc': new Uint8Array(9) });
    expect(await guessConsole({ name: 'Mario.zip', size: zip.length, file: new File([zip as BlobPart], 'Mario.zip') })).toBe('snes');
    expect(await guessConsole({ name: 'broken.zip', size: 2, file: new File(['xx'], 'broken.zip') })).toBeUndefined();
  });
  it('gives the same file the same id, so its saves come back', () => {
    expect(gameId('a.gb', 10)).toBe(gameId('a.gb', 10));
    expect(gameId('a.gb', 10)).not.toBe(gameId('a.gb', 11));
    expect(gameTitle('Super_Mario (France) [!].nes')).toBe('Super Mario');
    expect(gameTitle('(proto).gb')).toBe('(proto).gb');
  });
  it('cleans cheat codes', () => {
    expect(cheatCode(' 01ff-16d0 \n\n 010a  17d0+ ')).toBe('01FF-16D0+010A 17D0');
  });
});

describe('phone as a gamepad', () => {
  const setup = () => {
    const log: string[] = [];
    return { log, pads: new Pads((p, b, d) => log.push(`${p}:${b}${d ? '+' : '-'}`)) };
  };
  const msg = (n: number, m: number, j = 1, p = 'a') => ({ p, n: `${n}`, m: `${m}`, j: `${j}` });
  it('sends only what changed, and drops late messages', () => {
    const { log, pads } = setup();
    pads.receive(msg(1, 1));
    pads.receive(msg(2, 1 | (1 << 8)));
    pads.receive(msg(1, 0));
    pads.receive(msg(3, 1 << 8));
    expect(log).toEqual(['1:0+', '1:8+', '1:0-']);
  });
  it('releases everything when the phone goes silent or changes player', () => {
    const { log, pads } = setup();
    pads.receive(msg(1, 1), 0);
    pads.tick(3000);
    expect(log).toEqual(['1:0+']);
    pads.tick(5000);
    pads.receive(msg(2, 1), 5000);
    pads.receive(msg(3, 1, 2), 5100);
    expect(log).toEqual(['1:0+', '1:0-', '1:0+', '1:0-', '2:0+']);
  });
  it('ignores nonsense', () => {
    const { log, pads } = setup();
    for (const f of [{}, msg(1, 1, 9), msg(1, -1), msg(1, 1 << 20), { ...msg(1, 1), n: 'x' }] as Record<string, string>[]) pads.receive(f);
    expect(log).toEqual([]);
    expect(padPageHtml('</script><b>')).not.toContain('<b>');
  });
});
