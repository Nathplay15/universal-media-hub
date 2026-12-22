/** Case d'une planche, en fraction de la page (0 à 1) */
export interface Panel { x: number; y: number; w: number; h: number }

/**
 * Trouve les cases d'une planche : la page est coupée le long des bandes vides (gouttières), d'abord entre les
 * rangées, puis entre les cases d'une rangée, et ainsi de suite. `px` = pixels RVBA d'une copie réduite.
 * Une planche sans gouttière nette donne une seule case : la page entière.
 */
export function findPanels(px: ArrayLike<number>, w: number, h: number, rtl: boolean): Panel[] {
  const whole = [{ x: 0, y: 0, w: 1, h: 1 }];
  if (w < 40 || h < 40) return whole;
  const lum = new Uint8Array(w * h);
  for (let i = 0; i < lum.length; i++) lum[i] = (px[i * 4] * 77 + px[i * 4 + 1] * 150 + px[i * 4 + 2] * 29) >> 8;
  // Fond des gouttières : blanc ou noir, selon le tour de la page
  let light = 0;
  let edge = 0;
  for (let x = 0; x < w; x += 2) for (const y of [1, h - 2]) { edge++; if (lum[y * w + x] > 128) light++; }
  for (let y = 0; y < h; y += 2) for (const x of [1, w - 2]) { edge++; if (lum[y * w + x] > 128) light++; }
  const white = light * 2 >= edge;
  const ink = (i: number) => (white ? lum[i] < 215 : lum[i] > 45);
  type Box = [number, number, number, number]; // x0, y0, x1, y1 (exclus)

  const count = (b: Box, rows: boolean) => {
    const [x0, y0, x1, y1] = b;
    const n = new Uint32Array(rows ? y1 - y0 : x1 - x0);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (ink(y * w + x)) n[rows ? y - y0 : x - x0]++;
    return n;
  };
  /** Morceaux séparés par une bande vide d'au moins `gap` */
  const cut = (b: Box, rows: boolean): Box[] => {
    const n = count(b, rows);
    const across = rows ? b[2] - b[0] : b[3] - b[1];
    const empty = (v: number) => v <= across * 0.012;
    const gap = Math.max(2, Math.round(w * 0.008));
    const out: Box[] = [];
    let from = -1;
    let blank = 0;
    for (let i = 0; i <= n.length; i++) {
      const e = i === n.length || empty(n[i]);
      if (!e) {
        if (from < 0) from = i;
        blank = 0;
      } else if (from >= 0) {
        blank++;
        if (blank >= gap || i === n.length) {
          const to = i - blank + 1;
          out.push(rows ? [b[0], b[1] + from, b[2], b[1] + to] : [b[0] + from, b[1], b[0] + to, b[3]]);
          from = -1;
          blank = 0;
        }
      }
    }
    return out;
  };
  const split = (b: Box, depth: number, rows: boolean, stuck: boolean): Box[] => {
    const parts = cut(b, rows);
    if (!parts.length) return [];
    if (parts.length === 1) return stuck || depth > 6 ? [trim(b)] : split(parts[0], depth + 1, !rows, true);
    if (!rows && rtl) parts.reverse();
    return parts.flatMap((p) => split(p, depth + 1, !rows, false));
  };
  const trim = (b: Box): Box => {
    const r = cut(b, true);
    const c = cut(b, false);
    return r.length && c.length ? [c[0][0], r[0][1], c[c.length - 1][2], r[r.length - 1][3]] : b;
  };
  const found = split([0, 0, w, h], 0, true, false)
    // Numéro de page, signature, bulle isolée : pas une case
    .filter(([x0, y0, x1, y1]) => (x1 - x0) * (y1 - y0) > w * h * 0.018 && x1 - x0 > w * 0.09 && y1 - y0 > h * 0.05);
  const area = found.reduce((a, [x0, y0, x1, y1]) => a + (x1 - x0) * (y1 - y0), 0);
  // Découpe douteuse (l'essentiel de la planche n'est pas couvert) : page entière
  if (found.length < 2 || found.length > 16 || area < w * h * 0.45) return whole;
  return found.map(([x0, y0, x1, y1]) => ({ x: x0 / w, y: y0 / h, w: (x1 - x0) / w, h: (y1 - y0) / h }));
}

/** Même chose sur une image affichée (copie locale lisible) */
export function panelsOf(img: HTMLImageElement, rtl: boolean): Panel[] {
  try {
    const w = Math.min(420, img.naturalWidth);
    const h = Math.round((w * img.naturalHeight) / img.naturalWidth);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    if (!g) throw new Error();
    g.drawImage(img, 0, 0, w, h);
    return findPanels(g.getImageData(0, 0, w, h).data, w, h, rtl);
  } catch {
    return [{ x: 0, y: 0, w: 1, h: 1 }];
  }
}
