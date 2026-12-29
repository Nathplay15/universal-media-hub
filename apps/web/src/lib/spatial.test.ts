// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import { focusMenu, initSpatialNav, moveFocus } from './spatial';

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

it('fenêtre ouverte par-dessus : les flèches y entrent, et OK n’appuie jamais sur la page cachée', () => {
  initSpatialNav();
  let clicked = '';
  const box = document.createElement('div');
  box.className = 'setup';
  box.innerHTML = '<button id="s1"></button><button id="s2" class="btn-accent"></button>';
  document.body.append(box);
  put(box, 0, 0, 960, 540);
  put(document.getElementById('s1')!, 300, 400, 100, 40);
  put(document.getElementById('s2')!, 420, 400, 100, 40);
  document.getElementById('a1')!.focus();
  document.getElementById('a1')!.onclick = () => (clicked = 'a1');
  document.body.classList.add('tv-nav');
  const e = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
  document.activeElement!.dispatchEvent(e);
  expect(e.defaultPrevented).toBe(true);
  expect(clicked).toBe('');
  expect(at()).toBe('s2');
  moveFocus('left');
  expect(at()).toBe('s1');
  moveFocus('up');
  expect(at()).toBe('s1');
});

it('reaches the eye inside a password field, and comes back', () => {
  document.body.innerHTML = '<main id="main"><div class="page"><input id="pw"><button id="eye"></button><button id="ok"></button></div></main>';
  const el = (id: string) => document.getElementById(id)!;
  put(el('pw'), 100, 100, 400, 44);
  put(el('eye'), 455, 102, 40, 40);
  put(el('ok'), 100, 200, 200, 44);
  el('pw').focus();
  moveFocus('right');
  expect(at()).toBe('eye');
  moveFocus('left');
  expect(at()).toBe('pw');
  moveFocus('down');
  expect(at()).toBe('ok');
});

it('scrolls the text left under the last button', () => {
  document.body.innerHTML = '<main id="main" style="overflow-y:auto"><button id="last"></button><p>…</p></main>';
  const main = document.getElementById('main')!;
  Object.defineProperties(main, { scrollHeight: { value: 2000 }, clientHeight: { value: 500 } });
  main.scrollBy = ((o: ScrollToOptions) => (main.scrollTop += o.top!)) as typeof main.scrollBy;
  put(document.getElementById('last')!, 100, 100, 200, 44);
  document.getElementById('last')!.focus();
  expect(moveFocus('down')).toBe(true);
  expect(main.scrollTop).toBe(275);
  expect(at()).toBe('last');
  main.scrollTop = 1500;
  expect(moveFocus('down')).toBe(false);
});
