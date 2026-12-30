/** Un téléphone comme manette, dans son navigateur : page servie sur le Wi-Fi par l'appareil qui fait tourner le jeu */
import { Capacitor } from '@capacitor/core';
import { Pair } from '../plugins';
import { padPageHtml } from './padPage';

/** Boutons de la page, dans l'ordre des bits envoyés → numéro du bouton dans le programme du jeu */
export const PAD_BUTTONS: [name: string, index: number][] = [
  ['b', 0], ['y', 1], ['select', 2], ['start', 3], ['up', 4], ['down', 5], ['left', 6], ['right', 7], ['a', 8], ['x', 9], ['l', 10], ['r', 11],
];
export const padAvailable = (): boolean => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Pair');

/** Téléphone muet avec un bouton enfoncé (écran éteint, Wi-Fi perdu) : le bouton est relâché */
const SILENCE = 4000;

type Press = (player: number, button: number, down: boolean) => void;

/** État de chaque téléphone : seuls les changements partent vers le jeu */
export class Pads {
  private phones = new Map<string, { seq: number; mask: number; player: number; at: number }>();
  constructor(private press: Press) {}

  private set(p: { mask: number; player: number }, mask: number): void {
    PAD_BUTTONS.forEach(([, index], bit) => {
      const was = (p.mask >> bit) & 1;
      const now = (mask >> bit) & 1;
      if (was !== now) this.press(p.player, index, !!now);
    });
    p.mask = mask;
  }
  receive(f: Record<string, string>, now = Date.now()): void {
    const id = String(f.p ?? '').slice(0, 20);
    const seq = Number(f.n);
    const player = Number(f.j);
    const mask = Number(f.m);
    if (!id || !Number.isInteger(seq) || !(player >= 0 && player <= 3) || !Number.isInteger(player) || !(mask >= 0 && mask < 1 << PAD_BUTTONS.length)) return;
    let p = this.phones.get(id);
    if (!p) {
      if (this.phones.size >= 8) return;
      this.phones.set(id, (p = { seq: -1, mask: 0, player, at: now }));
    }
    // Deux envois peuvent se doubler sur le Wi-Fi
    if (seq <= p.seq) return;
    p.seq = seq;
    p.at = now;
    if (p.player !== player) {
      this.set(p, 0);
      p.player = player;
    }
    this.set(p, mask);
  }
  tick(now = Date.now()): void {
    for (const p of this.phones.values()) if (p.mask && now - p.at > SILENCE) this.set(p, 0);
  }
  get count(): number {
    return this.phones.size;
  }
}

/** Ouvre la page manette ; rend son adresse et de quoi la fermer */
export async function openPads(title: string, press: Press): Promise<{ url: string; count: () => number; close: () => void }> {
  const pads = new Pads(press);
  const sub = await Pair.addListener('submit', ({ id, fields }) => {
    if (id === 'pad') pads.receive(fields);
  });
  const timer = window.setInterval(() => pads.tick(), 1000);
  const close = () => {
    window.clearInterval(timer);
    void sub.remove();
    void Pair.stop({ id: 'pad' }).catch(() => {});
  };
  try {
    const r = await Pair.start({ id: 'pad', page: padPageHtml(title), done: 'OK' });
    return { url: r.url, count: () => pads.count, close };
  } catch (e) {
    close();
    throw e;
  }
}
