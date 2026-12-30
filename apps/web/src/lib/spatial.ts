/**
 * Navigation spatiale au D-pad / clavier (Android TV, télécommandes, clavier).
 * Les flèches déplacent le focus vers l'élément le plus proche dans la direction voulue.
 */

const FOCUSABLE = 'button:not([disabled]):not([tabindex="-1"]), a[href], input:not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"])';

type CheckVis = HTMLElement & { checkVisibility?: (o?: { visibilityProperty?: boolean }) => boolean };

function visible(el: HTMLElement, r: DOMRect = el.getBoundingClientRect()): boolean {
  if (r.width === 0 || r.height === 0) return false;
  const cv = (el as CheckVis).checkVisibility;
  // checkVisibility évite un getComputedStyle par élément (coûteux sur les petites box TV)
  if (cv) return cv.call(el, { visibilityProperty: true }) && !el.closest('.hidden');
  const st = getComputedStyle(el);
  return st.visibility !== 'hidden' && st.display !== 'none' && !el.closest('.hidden');
}

/** Box TV ou appuis rapprochés : défilement immédiat (l'animation fait ramer les petites box) */
let lastMove = 0;
function scrollMode(): ScrollBehavior {
  const now = performance.now();
  const fast = now - lastMove < 350;
  lastMove = now;
  return fast || document.documentElement.classList.contains('tv') ? 'auto' : 'smooth';
}

/** Fenêtres et écrans plein écran : la télécommande reste dedans au lieu d'aller sur la page cachée derrière */
const OVERLAYS = '[aria-modal="true"], .sheet, .p-channels, .np, .karaoke, .reader, .profile-picker, .screen-lock, .setup, .game, .p-error, .p-rescue';

function scope(): HTMLElement {
  let best: HTMLElement | null = null;
  let bestZ = -Infinity;
  // La plus haute (z-index), à égalité la dernière ouverte
  for (const el of document.querySelectorAll<HTMLElement>(OVERLAYS)) {
    if (!visible(el)) continue;
    const z = Number(getComputedStyle(el).zIndex) || 0;
    if (z >= bestZ) {
      bestZ = z;
      best = el;
    }
  }
  return best ?? document.body;
}

/** Zone de l'écran : barre de navigation ou contenu. Haut/bas ne change pas de zone tant qu'il reste une cible dans la zone courante. */
const region = (el: Element) => (el.closest('.rail, .tabbar') ? 'nav' : 'main');

/** Éléments à privilégier quand le focus arrive sur une page (plutôt que la barre du haut) */
const PRIMARY = '.np .play, .btn-accent, .card, .lib-tile, .list-item, .track, .episode, .tv-row, .epg-prog, .person, .sheet-item';

function focusables(root: ParentNode): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((e) => visible(e));
}

function focusEl(el: HTMLElement, block: ScrollLogicalPosition = 'center'): void {
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block, inline: 'nearest', behavior: scrollMode() });
}

/** Réglages et formulaires : on commence en haut, pas sur le bouton « Enregistrer » tout en bas */
const FORM = '.settings-group, .field, .settings-card';
const below = (e: Element) => !e.closest('.topbar, .jump, .searchbar');
function firstOf(all: HTMLElement[]): HTMLElement | undefined {
  const body = all.filter(below);
  const form = body[0]?.closest('.page, .content')?.querySelector(FORM);
  return (form ? undefined : all.find((e) => e.matches(PRIMARY))) ?? body[0] ?? all[0];
}

/** Premier élément utile du contenu (bouton Lire, première affiche…) */
function focusContent(): boolean {
  const sc = scope();
  const main = sc !== document.body ? sc : document.getElementById('main');
  if (!main) return false;
  const all = focusables(main).filter((e) => e.getBoundingClientRect().bottom > 0);
  const el = firstOf(all);
  if (!el) return false;
  focusEl(el, 'nearest');
  return true;
}

/** Rangées qui défilent sur le côté : pour haut / bas, chacune compte comme un seul grand élément */
const LINES = '.hero-actions, .row-scroll, .chip-row, .crumbs, .who-works';
const lineOf = (el: Element): HTMLElement | null => el.closest<HTMLElement>(LINES);
/** Dernier élément choisi dans chaque rangée : on y revient au lieu de repartir du début */
const lineMemory = new WeakMap<HTMLElement, HTMLElement>();

const railItem = (): HTMLElement | null => {
  const l = Array.from(document.querySelectorAll<HTMLElement>('.rail-item')).filter((e) => visible(e));
  return l.find((e) => e.classList.contains('active')) ?? l[0] ?? null;
};

/** Menu de gauche (grand écran, sans fenêtre ouverte) */
export function focusMenu(): boolean {
  const el = scope() === document.body ? railItem() : null;
  el?.focus({ preventScroll: true });
  return !!el;
}

/** Retour du menu : exactement là où on était dans la page */
function backToContent(): boolean {
  const l = lastFocus;
  if (l && l.hash === location.hash && l.el.isConnected && visible(l.el)) {
    focusEl(l.el);
    return true;
  }
  return focusContent();
}

/** Élément sur lequel arriver en entrant dans une rangée */
function enterLine(line: HTMLElement): HTMLElement | null {
  const els = focusables(line);
  const mem = lineMemory.get(line);
  if (mem && els.includes(mem)) return mem;
  const active = line.matches('.row-scroll, .hero-actions') ? undefined : els.find((e) => e.matches('.active'));
  const left = line.getBoundingClientRect().left - 4;
  return active ?? els.find((e) => e.getBoundingClientRect().left >= left) ?? els[0] ?? null;
}

function show(el: HTMLElement): boolean {
  el.focus({ preventScroll: true });
  // Bannière : toujours visible en entier
  if (el.closest('.hero')) {
    document.getElementById('main')?.scrollTo({ top: 0, behavior: scrollMode() });
    return true;
  }
  el.scrollIntoView({ block: 'center', inline: lineOf(el) ? 'center' : 'nearest', behavior: scrollMode() });
  return true;
}

/** L'élément choisi a disparu (rangée rechargée) : on repart du plus proche, pas du haut de la page */
function nearestToLast(all: HTMLElement[]): HTMLElement | null {
  const l = lastFocus;
  if (!l || l.hash !== location.hash || !l.rect) return null;
  const x = l.rect.left + l.rect.width / 2;
  const y = l.rect.top + l.rect.height / 2;
  let best: HTMLElement | null = null;
  let d = Infinity;
  for (const e of all) {
    if (region(e) === 'nav') continue;
    const r = e.getBoundingClientRect();
    const k = Math.abs(r.left + r.width / 2 - x) + Math.abs(r.top + r.height / 2 - y) * 2;
    if (k < d && visible(e, r)) {
      d = k;
      best = e;
    }
  }
  return best;
}

function scroller(el: HTMLElement): HTMLElement | null {
  for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) {
    if (e.scrollHeight > e.clientHeight + 8 && /auto|scroll/.test(getComputedStyle(e).overflowY)) return e;
  }
  return null;
}

/** Élément depuis lequel on a fait défiler du texte (une flèche maintenue peut aussi le sortir un instant de l'écran : rien à voir) */
let scrolledFrom: HTMLElement | null = null;

/** L'élément choisi est sorti de l'écran du côté où l'on va (après avoir fait défiler du texte) */
function outOfView(el: HTMLElement, dir: 'up' | 'down' | 'left' | 'right'): boolean {
  const r = el.getBoundingClientRect();
  return dir === 'up' ? r.bottom <= 0 : dir === 'down' && r.top >= window.innerHeight;
}

/** Fait défiler d'un peu plus d'un demi-écran ; faux si on est déjà au bout */
function scrollText(el: HTMLElement, dir: 'up' | 'down' | 'left' | 'right'): boolean {
  const box = scroller(el);
  if (!box) return false;
  const left = dir === 'down' ? box.scrollHeight - box.clientHeight - box.scrollTop : box.scrollTop;
  if (left < 8) return false;
  scrolledFrom = el;
  box.scrollBy({ top: (dir === 'down' ? 1 : -1) * Math.round(box.clientHeight * 0.55), behavior: scrollMode() });
  return true;
}

export function moveFocus(dir: 'up' | 'down' | 'left' | 'right', repeat = false): boolean {
  const root = scope();
  const cur = document.activeElement as HTMLElement | null;
  // Rectangles d'abord (une seule mise en page), visibilité ensuite et seulement pour les candidats retenus
  const all = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((e) => !e.closest('.row-arrows'));
  if (!all.length) return false;
  if (!cur || cur === document.body || !root.contains(cur)) {
    const near = root === document.body ? nearestToLast(all) : null;
    if (near) return show(near);
    if (focusContent()) return true;
    const vis = all.filter((e) => visible(e));
    const first = vis.find((e) => e.getBoundingClientRect().top >= 0) ?? vis[0];
    if (!first) return false;
    focusEl(first, 'nearest');
    return true;
  }
  const vertical = dir === 'up' || dir === 'down';
  const inRail = !!cur.closest('.rail');
  if (inRail && dir === 'right') return backToContent();
  if (inRail && dir === 'left') return true;
  // Descendu dans du texte : on remonte d'abord jusqu'à l'élément choisi, sans sauter celui-ci
  if (vertical && !inRail && scrolledFrom === cur && outOfView(cur, dir) && scrollText(cur, dir)) return true;
  const line = lineOf(cur);
  const curRegion = region(cur);
  // Haut / bas : on part de la rangée entière, pas de la seule carte
  const own = cur.getBoundingClientRect();
  const c = vertical && line ? line.getBoundingClientRect() : own;
  const cx = own.left + own.width / 2;
  const cy = own.top + own.height / 2;
  const seen = new Set<HTMLElement>();
  const cands: { el: HTMLElement; line: HTMLElement | null; score: number }[] = [];
  for (const el of all) {
    if (el === cur) continue;
    const elLine = lineOf(el);
    const other = region(el) !== curRegion;
    // Le menu de gauche ne s'atteint que par la gauche (ou Retour), jamais en descendant trop bas
    if (other && el.closest('.rail')) continue;
    if (inRail && other) continue;
    let r: DOMRect;
    if (vertical) {
      if (elLine && elLine === line) continue;
      if (elLine) {
        if (seen.has(elLine)) continue;
        seen.add(elLine);
        r = elLine.getBoundingClientRect();
      } else r = el.getBoundingClientRect();
    } else {
      // Gauche / droite : on reste dans sa rangée
      if (line && elLine !== line) continue;
      r = el.getBoundingClientRect();
    }
    if (r.width === 0 || r.height === 0) continue;
    // La barre du haut reste à l'écran quand la page défile : jamais « en dessous »
    if (dir === 'down' && el.closest('.topbar') && !cur.closest('.topbar')) continue;
    // Bouton posé dans un champ (œil du mot de passe, effacer) : à droite du texte, et retour par la gauche
    if (!vertical && !line) {
      const inField = cur.tagName === 'INPUT' && dir === 'right' && r.left > own.left && r.right <= own.right + 2 && r.top >= own.top - 2 && r.bottom <= own.bottom + 2;
      const toField = el.tagName === 'INPUT' && dir === 'left' && own.left > r.left && own.right <= r.right + 2 && own.top >= r.top - 2 && own.bottom <= r.bottom + 2;
      if (inField || toField) {
        cands.push({ el, line: null, score: -1 });
        continue;
      }
    }
    // Alignement : une cible qui chevauche l'élément courant dans l'axe perpendiculaire passe devant
    const overlap = vertical ? Math.min(r.right, own.right) - Math.max(r.left, own.left) > 0 : Math.min(r.bottom, own.bottom) - Math.max(r.top, own.top) > 0;
    const x = elLine && vertical ? cx : r.left + r.width / 2;
    const y = r.top + r.height / 2;
    // Distances bord à bord : un petit bouton sous un grand élément (curseur, champ) reste atteignable
    // (les rangées débordent un peu sur leurs voisines pour laisser la place au contour)
    const slack = vertical && (elLine || line) ? 22 : 4;
    let primary: number;
    switch (dir) {
      case 'right':
        if (r.left < own.right - 4) continue;
        primary = Math.max(0, r.left - own.right);
        break;
      case 'left':
        if (r.right > own.left + 4) continue;
        primary = Math.max(0, own.left - r.right);
        break;
      case 'down':
        if (r.top < c.bottom - slack) continue;
        primary = Math.max(0, r.top - c.bottom);
        break;
      default:
        if (r.bottom > c.top + slack) continue;
        primary = Math.max(0, c.top - r.bottom);
    }
    const center = vertical ? Math.abs(x - cx) : Math.abs(y - cy);
    const gap = vertical ? Math.max(0, r.left - own.right, own.left - r.right) : Math.max(0, r.top - own.bottom, own.top - r.bottom);
    // Une cible très décalée en hauteur n'est ni « à gauche » ni « à droite »
    if (!vertical && !overlap && gap > 28) continue;
    const score = primary + (overlap ? center * 0.05 : gap * 2.2 + center * 0.3) + (other ? 100000 : 0);
    cands.push({ el, line: vertical ? elLine : null, score });
  }
  cands.sort((a, b) => a.score - b.score);
  for (const k of cands) {
    const el = k.line ? enterLine(k.line) : visible(k.el) ? k.el : null;
    if (el) return show(el);
  }
  // Plus rien à choisir mais encore du texte : la page défile
  if (vertical && scrollText(cur, dir)) return true;
  // Bout de la rangée : le menu, sauf si la touche est restée enfoncée (on s'arrête d'abord sur la première carte)
  if (dir === 'left' && curRegion === 'main' && root === document.body) return repeat || focusMenu();
  return false;
}

let backFirst: (() => boolean) | null = null;
/** Écran qui veut d'abord cacher ses commandes quand on appuie sur Retour (vrai = appui utilisé) */
export function onBackFirst(fn: () => boolean): () => void {
  backFirst = fn;
  return () => {
    if (backFirst === fn) backFirst = null;
  };
}

/** Télé : pages du menu. Retour y ramène d'abord au menu de gauche, puis à l'accueil, puis quitte. */
const TAB_PAGES = ['/', '/libraries', '/search', '/mylist', '/settings'];
let stayInMenu = false;
export function tvBack(): boolean {
  if (backFirst?.()) return true;
  if (!document.documentElement.classList.contains('tv')) return false;
  const path = (location.hash.slice(1) || '/').split('?')[0];
  if (!TAB_PAGES.includes(path) || scope() !== document.body || (history.state as { umhOverlay?: string } | null)?.umhOverlay) return false;
  if (!document.activeElement?.closest('.rail')) return focusMenu();
  if (path === '/') return false;
  document.body.classList.add('tv-nav');
  stayInMenu = true;
  location.hash = '#/';
  window.setTimeout(focusMenu, 90);
  return true;
}

/* Mémoire du focus par écran : au retour arrière, la télécommande retrouve l'élément quitté */
const memory = new Map<string, number>();

/** Dernier élément du contenu ayant eu le focus : son rang n'est calculé qu'au changement de page (pas à chaque flèche) */
let lastFocus: { el: HTMLElement; hash: string; rect?: DOMRect } | null = null;

function remember(): void {
  const cur = document.activeElement as HTMLElement | null;
  if (!cur || !cur.closest('#main')) return;
  lastFocus = { el: cur, hash: location.hash };
  const line = lineOf(cur);
  if (line) lineMemory.set(line, cur);
  // Position à l'écran une fois le défilement fait
  const l = lastFocus;
  requestAnimationFrame(() => {
    if (l.el.isConnected) l.rect = l.el.getBoundingClientRect();
  });
}

function saveLeaving(oldHash: string): void {
  const main = document.getElementById('main');
  if (!main || !lastFocus || lastFocus.hash !== oldHash || !main.contains(lastFocus.el)) return;
  const idx = focusables(main).indexOf(lastFocus.el);
  if (idx >= 0) memory.set(oldHash, idx);
}

function restore(e?: HashChangeEvent): void {
  if (e?.oldURL) {
    const i = e.oldURL.indexOf('#');
    saveLeaving(i >= 0 ? e.oldURL.slice(i) : '');
  }
  if (!document.body.classList.contains('tv-nav')) return;
  if (stayInMenu) return void (stayInMenu = false);
  const hash = location.hash;
  const want = memory.get(hash);
  const started = Date.now();
  const tick = () => {
    if (location.hash !== hash) return;
    const cur = document.activeElement;
    // L'utilisateur a déjà bougé, ou une fenêtre a pris le focus
    if (cur && cur !== document.body && !cur.closest('.rail, .tabbar') && Date.now() - started > 50) return;
    const main = document.getElementById('main');
    const all = main ? focusables(main) : [];
    if (want !== undefined && all.length > want) return focusEl(all[want]);
    const waited = Date.now() - started;
    // Page de réglages, ou page sans affiche ni bouton principal : son premier élément, sans faire attendre
    const ready = all.some((e) => e.matches(PRIMARY)) || (all.length > 0 && waited > 1200) || (all.some(below) && (waited > 900 || !!main?.querySelector(FORM)));
    if (want === undefined && ready) return void focusContent();
    if (waited < 2500) window.setTimeout(tick, 120);
    else if (all.length) focusContent();
  };
  window.setTimeout(tick, 60);
}

export function initSpatialNav(): void {
  window.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement | null;
    const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    if (document.querySelector('.player') && !document.querySelector('.player .sheet')) return; // le lecteur gère ses touches
    if (document.querySelector('.remote')) return; // télécommande Kodi : les flèches pilotent Kodi
    // Touche « Rechercher » / micro de la télécommande Android TV : page de recherche, micro lancé
    if (e.key === 'BrowserSearch') {
      e.preventDefault();
      window.location.hash = '#/search?voice=1';
      return;
    }
    const map: Record<string, 'up' | 'down' | 'left' | 'right'> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
    const dir = map[e.key];
    // OK ne doit jamais appuyer sur un bouton caché derrière une fenêtre
    if (e.key === 'Enter' && document.body.classList.contains('tv-nav')) {
      const top = scope();
      const cur = document.activeElement;
      if (top !== document.body && cur !== top && !top.contains(cur)) {
        e.preventDefault();
        focusContent();
        return;
      }
    }
    if (dir) {
      if (typing && t?.tagName !== 'SELECT' && (dir === 'left' || dir === 'right')) {
        // Dans un champ texte, gauche / droite déplacent le curseur ; arrivé au bout, on sort du champ
        const inp = t as HTMLInputElement;
        const len = typeof inp.value === 'string' ? inp.value.length : 0;
        const textual = t?.tagName === 'INPUT' && !['range', 'number'].includes(inp.type);
        let edge = false;
        try {
          edge = textual && inp.selectionStart === inp.selectionEnd && (dir === 'right' ? inp.selectionStart === len : inp.selectionStart === 0);
        } catch {
          edge = textual; // type email / url : pas de position du curseur disponible
        }
        if (!edge) return;
      }
      document.body.classList.add('tv-nav');
      // Une liste déroulante ne change jamais de valeur aux flèches (seulement avec OK)
      if (moveFocus(dir, e.repeat) || t?.tagName === 'SELECT') e.preventDefault();
      return;
    }
    if ((e.key === 'Escape' || e.key === 'GoBack' || e.key === 'BrowserBack' || (e.key === 'Backspace' && !typing)) && !document.querySelector('.sheet')) {
      if (tvBack()) {
        e.preventDefault();
        return;
      }
      if (window.location.hash && window.location.hash !== '#/' && window.location.hash !== '#') {
        e.preventDefault();
        window.history.back();
      }
    }
  });
  window.addEventListener('pointerdown', () => document.body.classList.remove('tv-nav'), { passive: true });
  (window as unknown as { umhBack: () => boolean }).umhBack = tvBack;
  window.addEventListener('focusin', remember);
  window.addEventListener('hashchange', restore);
}
