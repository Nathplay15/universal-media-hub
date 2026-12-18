/**
 * Navigation spatiale au D-pad / clavier (Android TV, télécommandes, clavier).
 * Les flèches déplacent le focus vers l'élément le plus proche dans la direction voulue.
 */

const FOCUSABLE = 'button:not([disabled]), a[href], input:not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"])';

function visible(el: HTMLElement): boolean {
  const r = el.getBoundingClientRect();
  if (r.width === 0 || r.height === 0) return false;
  const st = getComputedStyle(el);
  return st.visibility !== 'hidden' && st.display !== 'none' && !el.closest('.hidden');
}

function scope(): HTMLElement {
  const sheets = document.querySelectorAll<HTMLElement>('.sheet, .p-channels');
  if (sheets.length) return sheets[sheets.length - 1];
  return document.body;
}

export function moveFocus(dir: 'up' | 'down' | 'left' | 'right'): boolean {
  const root = scope();
  const cur = document.activeElement as HTMLElement | null;
  const all = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(visible);
  if (!all.length) return false;
  if (!cur || cur === document.body || !root.contains(cur)) {
    const first = all.find((e) => e.getBoundingClientRect().top >= 0) ?? all[0];
    first.focus();
    first.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    return true;
  }
  const c = cur.getBoundingClientRect();
  const cx = c.left + c.width / 2;
  const cy = c.top + c.height / 2;
  let best: HTMLElement | null = null;
  let bestScore = Infinity;
  for (const el of all) {
    if (el === cur) continue;
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const dx = x - cx;
    const dy = y - cy;
    let primary: number;
    let secondary: number;
    switch (dir) {
      case 'right':
        if (r.left < c.right - 4) continue;
        primary = dx;
        secondary = Math.abs(dy);
        break;
      case 'left':
        if (r.right > c.left + 4) continue;
        primary = -dx;
        secondary = Math.abs(dy);
        break;
      case 'down':
        if (r.top < c.bottom - 4) continue;
        primary = dy;
        secondary = Math.abs(dx);
        break;
      default:
        if (r.bottom > c.top + 4) continue;
        primary = -dy;
        secondary = Math.abs(dx);
    }
    const score = primary + secondary * 2.2;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  if (best) {
    best.focus({ preventScroll: true });
    best.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
    return true;
  }
  return false;
}

export function initSpatialNav(): void {
  window.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement | null;
    const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    if (document.querySelector('.player') && !document.querySelector('.player .sheet')) return; // le lecteur gère ses touches
    const map: Record<string, 'up' | 'down' | 'left' | 'right'> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
    const dir = map[e.key];
    if (dir) {
      if (typing && (dir === 'left' || dir === 'right')) return;
      document.body.classList.add('tv-nav');
      if (moveFocus(dir)) e.preventDefault();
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
}
