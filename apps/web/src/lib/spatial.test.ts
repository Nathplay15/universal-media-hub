// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import { focusMenu, moveFocus } from './spatial';

/** Écran posé à la main : jsdom ne calcule pas de mise en page */
const put = (el: Element, x: number, y: number, w: number, h: number) => {
  (el as HTMLElement).getBoundingClientRect = () => ({ left: x, top: y, width: w, height: h, right: x + w, bottom: y + h, x, y, toJSON: () => '' }) as DOMRect;
};
const at = () => document.activeElement?.id;

beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
  document.body.innerHTML = `<nav class="rail"><button class="rail-item" id="m1"></button><button class="rail-item active" id="m2"></button></nav>
    <main id="main"><div class="row-scroll" id="A">${[0, 1, 2, 3].map((i) => `<button class="card" id="a${i}"></button>`).join('')}</div>
    <div class="row-scroll" id="B"><button class="card" id="b0"></button></div>
    <div class="row-scroll" id="C"><button class="card" id="c0"></button><button class="card" id="c1"></button><button class="card" id="c2"></button><button class="card" id="c3"></button></div></main>`;
  const $ = (id: string) => document.getElementById(id)!;
  put($('m1'), 0, 50, 60, 50);
  put($('m2'), 0, 110, 60, 50);
  ['A', 'B', 'C'].forEach((r, k) => {
    put($(r), 80, 100 + k * 200, 800, 180);
    $(r).querySelectorAll('button').forEach((b, i) => put(b, 100 + i * 180, 110 + k * 200, 160, 160));
  });
});

it('descend rangée par rangée, même quand la suivante est courte, et retrouve la carte quittée', () => {
  window.addEventListener('focusin', () => {});
  document.getElementById('a3')!.focus();
  moveFocus('down');
  expect(at()).toBe('b0');
  moveFocus('down');
  expect(at()).toBe('c0');
  // Tout en bas : on ne tombe pas dans le menu
  moveFocus('down');
  expect(at()).toBe('c0');
});

it('gauche reste dans la rangée puis va sur l’onglet actif du menu ; touche tenue : arrêt sur la première carte', () => {
  document.getElementById('a1')!.focus();
  moveFocus('left', true);
  expect(at()).toBe('a0');
  moveFocus('left', true);
  expect(at()).toBe('a0');
  moveFocus('left');
  expect(at()).toBe('m2');
  moveFocus('up');
  expect(at()).toBe('m1');
  moveFocus('down');
  moveFocus('down');
  expect(at()).toBe('m2');
});

it('le menu se rejoint aussi directement', () => {
  document.getElementById('c2')!.focus();
  expect(focusMenu()).toBe(true);
  expect(at()).toBe('m2');
});
