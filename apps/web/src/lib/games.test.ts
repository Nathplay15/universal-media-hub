// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { CORES, NEEDS_BIOS, consoleFor } from './consoles';
import { pack, pickSave, unpack, untar } from './emulator';

describe('consoles', () => {
  it('reconnaît les anciens et les nouveaux noms de RomM', () => {
    expect(consoleFor('genesis')).toEqual(consoleFor('genesis-slash-megadrive'));
    expect(consoleFor('ps')).toEqual(consoleFor('psx'));
    expect(consoleFor('sfam')?.core).toBe('snes9x');
    expect(consoleFor('ps5')).toBeUndefined();
    expect(consoleFor(undefined)).toBeUndefined();
  });
  it('chaque console a un programme avec une vraie empreinte SHA-512', () => {
    const slugs = ['nes', 'snes', 'gb', 'gba', 'nds', 'virtualboy', 'n64', 'genesis', 'sms', 'gamegear', 'segacd', 'sega32', 'saturn', 'psx', 'atari2600', 'atari5200', 'atari7800', 'lynx', 'jaguar', 'neo-geo-pocket', 'wonderswan', 'tg16', 'pc-fx', '3do', 'colecovision', 'arcade', 'amiga', 'c64'];
    const used = new Set(slugs.map((s) => consoleFor(s)!.core));
    expect([...used].filter((c) => !CORES[c])).toEqual([]);
    expect(Object.keys(CORES).filter((c) => !used.has(c))).toEqual([]);
    for (const c of Object.values(CORES)) expect(atob(c.sha)).toHaveLength(64);
    expect(NEEDS_BIOS.has(consoleFor('segacd')!.system)).toBe(true);
  });
});

describe('sauvegardes', () => {
  const at = '2026-01-02T00:00:00Z';
  const t = +new Date(at);
  it('sans sauvegarde sur le serveur : celle d’ici', () => expect(pickSave({ local: 'a', playedAt: 0 })).toEqual({ use: 'local', shelter: false }));
  it('déjà synchronisée : rien à reprendre', () => expect(pickSave({ local: 'a', synced: { hash: 'a', at }, remote: at, playedAt: t })).toEqual({ use: 'local', shelter: false }));
  it('nouvelle ailleurs, inchangée ici : celle du serveur', () => expect(pickSave({ local: 'a', synced: { hash: 'a', at: 'avant' }, remote: at, playedAt: t + 1 })).toEqual({ use: 'remote', shelter: false }));
  it('jouée ici hors ligne : celle d’ici', () => expect(pickSave({ local: 'b', synced: { hash: 'a', at }, remote: at, playedAt: t })).toEqual({ use: 'local', shelter: false }));
  it('changée des deux côtés : la plus récente, sans perdre l’autre', () => {
    expect(pickSave({ local: 'b', synced: { hash: 'a', at: 'x' }, remote: at, playedAt: t - 1000 })).toEqual({ use: 'remote', shelter: true });
    expect(pickSave({ local: 'b', synced: { hash: 'a', at: 'x' }, remote: at, playedAt: t + 1000 })).toEqual({ use: 'local', shelter: false });
  });
});

it('lit une archive tar', () => {
  const b = new Uint8Array(2048);
  const put = (s: string, at: number) => b.set(new TextEncoder().encode(s), at);
  put('package/a.js', 0);
  put('00000000005\0', 124);
  put('0', 156);
  put('salut', 512);
  expect(new TextDecoder().decode(untar(b).get('package/a.js'))).toBe('salut');
});

it('range et relit les fichiers d’un jeu', async () => {
  const files = [{ path: '/data/saves/a.srm', data: new Uint8Array([1, 2, 3]) }, { path: '/data/saves/é/b.rtc', data: new Uint8Array([9]) }];
  // jsdom : Blob sans arrayBuffer
  const buf = await new Promise<ArrayBuffer>((ok) => { const r = new FileReader(); r.onload = () => ok(r.result as ArrayBuffer); r.readAsArrayBuffer(pack(files)); });
  const back = await unpack({ arrayBuffer: async () => buf } as Blob);
  expect(back.map((f) => [f.path, [...f.data]])).toEqual([['/data/saves/a.srm', [1, 2, 3]], ['/data/saves/é/b.rtc', [9]]]);
});
