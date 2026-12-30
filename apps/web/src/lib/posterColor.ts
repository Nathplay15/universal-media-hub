import { useEffect, useState } from 'react';
import { canProxyImage, pictureUrl, proxyImage } from './nativeImage';
import { useSettings } from './store';

const memo = new Map<string, Promise<string | null>>();

/** Couleur la plus présente parmi les couleurs vives (le gris, le noir et le blanc ne comptent pas) */
export function dominant(px: Uint8ClampedArray | number[]): string | null {
  const bins = Array.from({ length: 24 }, () => ({ w: 0, r: 0, g: 0, b: 0 }));
  let total = 0;
  for (let i = 0; i + 3 < px.length; i += 4) {
    const [r, g, b] = [px[i], px[i + 1], px[i + 2]];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    total++;
    if (max < 45 || d < 28) continue;
    const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    const w = (d / max) * (max / 255);
    const bin = bins[Math.floor(h * 4) % 24];
    bin.w += w;
    bin.r += r * w;
    bin.g += g * w;
    bin.b += b * w;
  }
  const best = bins.reduce((a, b) => (b.w > a.w ? b : a));
  if (!total || best.w / total < 0.03) return null;
  return legible(best.r / best.w, best.g / best.w, best.b / best.w);
}

/** Même teinte, assez claire pour se lire sur le fond et assez foncée pour porter du texte blanc */
function legible(r: number, g: number, b: number): string {
  const max = Math.max(r, g, b) / 255;
  const min = Math.min(r, g, b) / 255;
  const d = max - min || 0.001;
  const [R, G, B] = [r / 255, g / 255, b / 255];
  const h = (max === R ? ((G - B) / d + 6) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4) * 60;
  const l = (max + min) / 2;
  const s = Math.min(0.85, Math.max(0.45, d / (1 - Math.abs(2 * l - 1) || 1)));
  // Jaune et vert paraissent plus clairs à luminosité égale
  const L = h > 40 && h < 190 ? 0.42 : 0.56;
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (L - s * Math.min(L, 1 - L) * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return `#${[f(0), f(8), f(4)].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}

/** Image qu'un canvas a le droit de relire (affiches gardées sur l'appareil, sinon passage par l'app) */
export async function canvasImage(url: string): Promise<HTMLImageElement | null> {
  const load = (src: string) =>
    new Promise<HTMLImageElement>((ok, ko) => {
      const im = new Image();
      im.crossOrigin = 'anonymous';
      im.onload = () => ok(im);
      im.onerror = () => ko(new Error('image'));
      im.src = src;
    });
  // Adresse différente de celle de l'<img> : le navigateur réutiliserait sinon la copie en cache, illisible pour un canvas
  // (la réserve de l'appareil, elle, est sur l'adresse de l'app : toujours lisible)
  const near = pictureUrl(url);
  const own = near !== url ? near : /^https?:/i.test(url) ? `${url}${url.includes('?') ? '&' : '?'}px=1` : url;
  return load(own).catch(() => (canProxyImage(url) ? proxyImage(url).then(load) : null)).catch(() => null);
}

async function read(url: string): Promise<string | null> {
  const im = await canvasImage(url);
  if (!im) return null;
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 48;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(im, 0, 0, 32, 48);
  try {
    return dominant(g.getImageData(0, 0, 32, 48).data);
  } catch {
    return null;
  }
}

/** Variables de couleur tirées de l'affiche, à poser sur la page (vide si le réglage est coupé) */
export function usePosterColors(url?: string): React.CSSProperties | undefined {
  const on = useSettings().posterColors;
  const [c, setC] = useState<string | null>(null);
  useEffect(() => {
    if (!on || !url) return setC(null);
    let off = false;
    let p = memo.get(url);
    if (!p) {
      p = read(url);
      memo.set(url, p);
      if (memo.size > 200) memo.delete(memo.keys().next().value!);
    }
    void p.then((x) => !off && setC(x));
    return () => {
      off = true;
    };
  }, [on, url]);
  if (!c) return undefined;
  const rgb = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)).join(' ');
  return {
    '--accent': c,
    '--accent-rgb': rgb,
    '--accent-2': `color-mix(in srgb, ${c} 70%, var(--text))`,
    '--accent-grad': `linear-gradient(135deg, ${c}, color-mix(in srgb, ${c} 70%, #000))`,
  } as React.CSSProperties;
}
