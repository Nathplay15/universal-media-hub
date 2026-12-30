/**
 * Jeux rétro choisis sur l'appareil, sans serveur. Le fichier reste où il est (app Android) ou est gardé par l'app (navigateur).
 * Les parties se rangent au même endroit que celles de RomM : voir emulator.ts.
 */
import type { MediaItem } from '@umh/types';
import { Capacitor } from '@capacitor/core';
import type { GameFile, GameInfo } from '../direct/types';
import { MediaPicker } from '../plugins';
import { consoleFor, consoleName, slugOfFile } from './consoles';
import { createStore } from './store';
import { tr } from '../i18n';

export interface PhoneGame { id: string; name: string; size: number; slug: string; added: number; /** Adresse Android ; sans elle, le fichier est gardé dans l'app */ uri?: string; /** Jaquette trouvée, et date de la dernière recherche */ art?: string; artAt?: number }
export const phoneGamesStore = createStore<PhoneGame[]>('umh_phone_games', []);
/** BIOS ajoutés à la main : donnés à toutes les consoles, chacune ne prend que le sien */
export const phoneBiosStore = createStore<PhoneGame[]>('umh_phone_bios', []);

/** Fichier choisi, pas encore rangé */
export interface Picked { name: string; size: number; uri?: string; file?: File }

/** Même fichier ajouté à nouveau : même identifiant, donc ses parties se retrouvent */
export function gameId(name: string, size: number): string {
  let h = 0x811c9dc5;
  for (const c of `${name}|${size}`) h = Math.imul(h ^ c.codePointAt(0)!, 0x01000193);
  return (h >>> 0).toString(36);
}

export const gameTitle = (name: string): string =>
  name.replace(/\.[a-z0-9]{1,4}$/i, '').replace(/[([][^)\]]*[)\]]/g, ' ').replace(/_/g, ' ').replace(/\s+/g, ' ').trim() || name;

export function gameItem(g: PhoneGame): MediaItem {
  const console = consoleName(g.slug);
  return { id: `device:game-${g.id}`, provider: 'device', type: 'game', title: gameTitle(g.name), poster: g.art, size: g.size > 0 ? g.size : undefined, dateAdded: new Date(g.added).toISOString(), libraryName: console, extra: { console, slug: g.slug, playable: !!consoleFor(g.slug) } };
}
export const phoneGame = (localId: string): PhoneGame | undefined => (localId.startsWith('game-') ? phoneGamesStore.get().find((g) => `game-${g.id}` === localId) : undefined);

const read = async (g: Pick<PhoneGame, 'id' | 'uri'>): Promise<Blob> => {
  if (!g.uri) {
    const b = await (await import('./emulator')).kept(`own/${g.id}`);
    if (b) return b;
  } else {
    const r = await fetch(Capacitor.convertFileSrc(g.uri)).catch(() => null);
    if (r?.ok) {
      const b = await r.blob();
      if (b.size) return b;
    }
  }
  throw new Error(tr("Ce fichier a été déplacé ou supprimé du téléphone"));
};
const open = (p: Picked): Promise<Blob> => (p.file ? Promise.resolve(p.file) : read({ id: '', uri: p.uri }));

/** Console d'un fichier choisi : par son extension, ou par ce que contient l'archive */
export async function guessConsole(p: Picked): Promise<string | undefined> {
  const direct = slugOfFile(p.name);
  if (direct || !/\.zip$/i.test(p.name) || p.size > 64e6) return direct;
  try {
    const { unzipSync } = await import('fflate');
    let found: string | undefined;
    unzipSync(new Uint8Array(await (await open(p)).arrayBuffer()), {
      filter: (f) => {
        found ??= slugOfFile(f.name);
        return false;
      },
    });
    return found;
  } catch {
    return undefined;
  }
}

async function entry(p: Picked, slug: string): Promise<PhoneGame> {
  const g: PhoneGame = { id: gameId(p.name, p.size), name: p.name, size: p.size, slug, added: Date.now(), uri: p.uri };
  if (p.file) await (await import('./emulator')).keep(`own/${g.id}`, p.file);
  return g;
}
export async function addGame(p: Picked, slug: string): Promise<MediaItem> {
  const g = await entry(p, slug);
  const old = phoneGamesStore.get().find((x) => x.id === g.id && x.slug === slug);
  phoneGamesStore.set((l) => [{ ...g, art: old?.art, artAt: old?.artAt }, ...l.filter((x) => x.id !== g.id)]);
  return gameItem(g);
}
export async function addBios(p: Picked): Promise<void> {
  const g = await entry(p, '');
  phoneBiosStore.set((l) => [g, ...l.filter((x) => x.name.toLowerCase() !== g.name.toLowerCase())]);
}

/** Retire de la liste ; les parties restent, au cas où le jeu revienne */
export function forgetGame(g: PhoneGame): void {
  phoneGamesStore.set((l) => l.filter((x) => x.id !== g.id));
  phoneBiosStore.set((l) => l.filter((x) => x.id !== g.id));
  if (g.uri) void MediaPicker.release({ uri: g.uri }).catch(() => {});
  else void import('./emulator').then((e) => e.drop(`own/${g.id}`)).catch(() => {});
}

export function phoneGameInfo(g: PhoneGame): GameInfo {
  const file = (x: PhoneGame): GameFile => ({ name: x.name, size: x.size, url: '', headers: {}, local: () => read(x) });
  const none = () => Promise.resolve(undefined);
  return { item: gameItem(g), slug: g.slug, rom: file(g), bios: phoneBiosStore.get().map(file), saves: [], states: [], saveName: gameTitle(g.name), putSave: none, putState: none, played: none };
}
