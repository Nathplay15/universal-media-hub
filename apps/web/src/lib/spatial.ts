/**
 * Navigation spatiale au D-pad / clavier (Android TV, télécommandes, clavier).
 * Les flèches déplacent le focus vers l'élément le plus proche dans la direction voulue.
 */

const FOCUSABLE = 'button:not([disabled]), a[href], input:not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"])';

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
const OVERLAYS = '.sheet, .p-channels, .np, .karaoke, .reader, .profile-picker, .screen-lock';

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

/** Premier élément utile du contenu (bouton Lire, première affiche…) */
function focusContent(): boolean {
  const sc = scope();
  const main = sc !== document.body ? sc : document.getElementById('main');
  if (!main) return false;
  const all = focusables(main).filter((e) => e.getBoundingClientRect().bottom > 0);
  const el = all.find((e) => e.matches(PRIMARY)) ?? all[0];
  if (!el) return false;
  focusEl(el, 'nearest');
  return true;
}

export function moveFocus(dir: 'up' | 'down' | 'left' | 'right'): boolean {
  const root = scope();
  const cur = document.activeElement as HTMLElement | null;
  // Rectangles d'abord (une seule mise en page), visibilité ensuite et seulement pour les candidats retenus
  const all = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE));
  if (!all.length) return false;
  if (!cur || cur === document.body || !root.contains(cur)) {
    if (focusContent()) return true;
    const vis = all.filter((e) => visible(e));
    const first = vis.find((e) => e.getBoundingClientRect().top >= 0) ?? vis[0];
    if (!first) return false;
    focusEl(first, 'nearest');
    return true;
  }
  const c = cur.getBoundingClientRect();
  const cx = c.left + c.width / 2;
  const cy = c.top + c.height / 2;
  const vertical = dir === 'up' || dir === 'down';
  const curRegion = region(cur);
  const cands: { el: HTMLElement; score: number }[] = [];
  for (const el of all) {
    if (el === cur) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    // Haut/bas reste dans sa zone (contenu ou barre latérale) ; gauche/droite peut en sortir
    const crossPenalty = region(el) !== curRegion ? (vertical ? 100000 : 300) : 0;
    // Alignement : une cible qui chevauche l'élément courant dans l'axe perpendiculaire passe devant
    const overlap = vertical ? Math.min(r.right, c.right) - Math.max(r.left, c.left) > 0 : Math.min(r.bottom, c.bottom) - Math.max(r.top, c.top) > 0;
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    // Distances bord à bord : un petit bouton sous un grand élément (curseur, champ) reste atteignable
    let primary: number;
    switch (dir) {
      case 'right':
        if (r.left < c.right - 4) continue;
        primary = Math.max(0, r.left - c.right);
        break;
      case 'left':
        if (r.right > c.left + 4) continue;
        primary = Math.max(0, c.left - r.right);
        break;
      case 'down':
        if (r.top < c.bottom - 4) continue;
        primary = Math.max(0, r.top - c.bottom);
        break;
      default:
        if (r.bottom > c.top + 4) continue;
        primary = Math.max(0, c.top - r.bottom);
    }
    const center = vertical ? Math.abs(x - cx) : Math.abs(y - cy);
    const gap = vertical ? Math.max(0, r.left - c.right, c.left - r.right) : Math.max(0, r.top - c.bottom, c.top - r.bottom);
    const score = primary + (overlap ? center * 0.05 : gap * 2.2 + center * 0.3) + crossPenalty;
    cands.push({ el, score });
  }
  cands.sort((a, b) => a.score - b.score);
  let best: HTMLElement | null = cands.find((c) => visible(c.el))?.el ?? null;
  // En entrant dans la barre latérale, on arrive sur l'onglet actif
  if (best && dir === 'left' && curRegion === 'main' && region(best) === 'nav') {
    const active = all.find((e) => e.matches('.rail-item.active') && visible(e));
    if (active) best = active;
  }
  if (best) {
    best.focus({ preventScroll: true });
    best.scrollIntoView({ block: 'center', inline: best.closest('.row-scroll, .rail-scroll') ? 'center' : 'nearest', behavior: scrollMode() });
    return true;
  }
  return false;
}

/* Mémoire du focus par écran : au retour arrière, la télécommande retrouve l'élément quitté */
const memory = new Map<string, number>();

/** Dernier élément du contenu ayant eu le focus : son rang n'est calculé qu'au changement de page (pas à chaque flèche) */
let lastFocus: { el: HTMLElement; hash: string } | null = null;

function remember(): void {
  const cur = document.activeElement as HTMLElement | null;
  if (cur && cur.closest('#main')) lastFocus = { el: cur, hash: location.hash };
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
    if (want === undefined && all.some((e) => e.matches(PRIMARY))) return void focusContent();
    if (Date.now() - started < 2500) window.setTimeout(tick, 120);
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
      if (moveFocus(dir) || t?.tagName === 'SELECT') e.preventDefault();
      return;
    }
    if ((e.key === 'Escape' || e.key === 'GoBack' || e.key === 'BrowserBack' || (e.key === 'Backspace' && !typing)) && !document.querySelector('.sheet')) {
      if (window.location.hash && window.location.hash !== '#/' && window.location.hash !== '#') {
        e.preventDefault();
        window.history.back();
      }
    }
  });
  window.addEventListener('pointerdown', () => document.body.classList.remove('tv-nav'), { passive: true });
  window.addEventListener('focusin', remember);
  window.addEventListener('hashchange', restore);
}
