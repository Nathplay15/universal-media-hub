/**
 * BD en double page : la couverture seule, puis les pages deux par deux comme dans un album ouvert.
 * `shift` : associées dès la première page (tome sans couverture, pages décalées).
 * Une planche déjà large (double page dessinée) reste seule.
 */
export function spreads(count: number, wide: ReadonlySet<number>, double: boolean, shift = false): number[][] {
  const out: number[][] = [];
  for (let i = 0; i < count; ) {
    if (double && (i > 0 || shift) && i + 1 < count && !wide.has(i) && !wide.has(i + 1)) {
      out.push([i, i + 1]);
      i += 2;
    } else out.push([i++]);
  }
  return out;
}

export interface Trim { top: number; right: number; bottom: number; left: number }

/**
 * Bords unis d'une page (blancs ou noirs), en % de chaque côté ; null si rien d'utile à rogner.
 * `px` = pixels RVBA d'une copie réduite de la page.
 */
export function trimBox(px: ArrayLike<number>, w: number, h: number): Trim | null {
  if (w < 20 || h < 20) return null;
  const at = (x: number, y: number) => (y * w + x) * 4;
  const corners = [at(1, 1), at(w - 2, 1), at(1, h - 2), at(w - 2, h - 2)];
  const bg = [0, 1, 2].map((c) => corners.reduce((a, i) => a + px[i + c], 0) / 4);
  const far = (i: number, tol: number) => Math.abs(px[i] - bg[0]) > tol || Math.abs(px[i + 1] - bg[1]) > tol || Math.abs(px[i + 2] - bg[2]) > tol;
  // Coins de couleurs différentes : dessin jusqu'au bord
  if (corners.some((i) => far(i, 20))) return null;
  const plain = (n: number, pos: (k: number) => number) => {
    let odd = 0;
    for (let k = 0; k < n; k++) if (far(pos(k), 28)) odd++;
    return odd <= n * 0.008;
  };
  const run = (len: number, n: number, pos: (line: number, k: number) => number) => {
    let i = 0;
    while (i < len * 0.25 && plain(n, (k) => pos(i, k))) i++;
    // Une petite marge reste, pour ne pas coller le dessin au bord
    return Math.max(0, (i / len) * 100 - 0.8);
  };
  const t = {
    top: run(h, w, (y, x) => at(x, y)),
    bottom: run(h, w, (y, x) => at(x, h - 1 - y)),
    left: run(w, h, (x, y) => at(x, y)),
    right: run(w, h, (x, y) => at(w - 1 - x, y)),
  };
  // Page vide ou d'une seule couleur : rien à rogner
  if (Math.min(t.top, t.bottom, t.left, t.right) > 24) return null;
  return t.top + t.bottom + t.left + t.right >= 3 ? t : null;
}

/** Rogne une image affichée (copie locale : une image d'un autre site est illisible par le navigateur) */
export function cropImage(img: HTMLImageElement): void {
  try {
    const w = Math.min(220, img.naturalWidth);
    const h = Math.round((w * img.naturalHeight) / img.naturalWidth);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    if (!g) return;
    g.drawImage(img, 0, 0, w, h);
    const t = trimBox(g.getImageData(0, 0, w, h).data, w, h);
    if (t) img.style.setProperty('object-view-box', `inset(${t.top.toFixed(2)}% ${t.right.toFixed(2)}% ${t.bottom.toFixed(2)}% ${t.left.toFixed(2)}%)`);
  } catch {
    /* image non lisible : affichée entière */
  }
}
