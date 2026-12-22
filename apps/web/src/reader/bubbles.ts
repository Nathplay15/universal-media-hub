/** Bulles traduites : le texte est lu sur la page par l'appareil, traduit, puis redessiné à la place */
import { Capacitor } from '@capacitor/core';
import { Ocr, type OcrBlock } from '../plugins';
import { gtx } from '../lib/translate';
import { lang as uiLang } from '../i18n';

export type Script = 'ja' | 'zh' | 'ko' | 'latin';
export const bubblesReady = (): boolean => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Ocr');

export interface Bubble {
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
}

const CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;

/** Rassemble les colonnes ou les lignes d'une même bulle, dans leur ordre de lecture */
export function groupBlocks(blocks: OcrBlock[], script: Script): Bubble[] {
  const cjk = script !== 'latin';
  const good = blocks.filter((b) => (cjk ? CJK.test(b.text) : /\p{L}{2}/u.test(b.text)));
  /** Taille d'un caractère : ce qui sépare deux colonnes d'une même bulle est plus petit */
  const unit = (b: OcrBlock) => Math.max(6, Math.min(b.w, b.h) / Math.max(1, b.lines));
  const groups: OcrBlock[][] = [];
  for (const b of good) {
    const near = groups.filter((g) =>
      g.some((o) => {
        const u = Math.min(unit(o), unit(b));
        if (Math.max(unit(o), unit(b)) > u * 2.2) return false;
        const gx = Math.max(o.x - (b.x + b.w), b.x - (o.x + o.w));
        const gy = Math.max(o.y - (b.y + b.h), b.y - (o.y + o.h));
        return gx < u * 0.9 && gy < u * 0.9;
      }),
    );
    const merged = [b, ...near.flat()];
    for (const g of near) groups.splice(groups.indexOf(g), 1);
    groups.push(merged);
  }
  return groups.map((g) => {
    const x = Math.min(...g.map((b) => b.x));
    const y = Math.min(...g.map((b) => b.y));
    // Japonais en colonnes : de droite à gauche ; sinon de haut en bas
    const columns = script === 'ja' && g.every((b) => b.h > b.w * 1.1);
    g.sort((a, b) => (columns ? b.x + b.w - (a.x + a.w) : a.y - b.y || a.x - b.x));
    const text = g.map((b) => b.text.replace(/\s*\n\s*/g, script === 'latin' || script === 'ko' ? ' ' : '')).join(script === 'latin' || script === 'ko' ? ' ' : '');
    return { x, y, w: Math.max(...g.map((b) => b.x + b.w)) - x, h: Math.max(...g.map((b) => b.y + b.h)) - y, text: text.replace(/-\s+(?=\p{Ll})/gu, '').trim() };
  });
}

/** Coupe un texte en lignes qui tiennent dans `width` ; null si un mot dépasse */
export function wrap(text: string, width: number, measure: (t: string) => number): string[] | null {
  const words = CJK.test(text) ? [...text] : text.split(/[ \t\n]+/);
  const glue = CJK.test(text) ? '' : ' ';
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (measure(w) > width) return null;
    const t = cur ? cur + glue + w : w;
    if (measure(t) <= width) cur = t;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

function draw(c: CanvasRenderingContext2D, b: Bubble, text: string, W: number, H: number) {
  const pad = Math.max(3, W / 260);
  // Une colonne étroite est élargie : la bulle a presque toujours de la place sur les côtés
  const w = Math.min(W, Math.max(b.w, Math.min(b.h * 0.6, b.w * 1.9)) + pad * 2);
  const h = b.h + pad * 2;
  const x = Math.max(0, Math.min(W - w, b.x + b.w / 2 - w / 2));
  const y = Math.max(0, b.y - pad);
  // Couleur du fond, prise juste autour du texte
  const px = [[b.x - pad, b.y], [b.x + b.w + pad, b.y], [b.x - pad, b.y + b.h], [b.x + b.w + pad, b.y + b.h]].map(([a, d]) => [...c.getImageData(Math.max(0, Math.min(W - 1, a)), Math.max(0, Math.min(H - 1, d)), 1, 1).data]);
  const light = px.map((p) => (p[0] * 3 + p[1] * 6 + p[2]) / 10).sort((a, d) => a - d);
  const dark = light[1] < 70 && light[2] < 70;
  c.fillStyle = dark ? '#111' : '#fff';
  c.beginPath();
  const r = Math.min(w, h) * 0.18;
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.fill();
  c.fillStyle = dark ? '#fff' : '#111';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  let size = Math.min(W / 24, h * 0.6);
  let lines: string[] | null = null;
  for (; size > W / 110; size *= 0.92) {
    c.font = `600 ${size}px "Comic Neue", system-ui, sans-serif`;
    lines = wrap(text, w - pad * 2, (t) => c.measureText(t).width);
    if (lines && lines.length * size * 1.18 <= h) break;
  }
  lines ??= [text];
  lines.forEach((l, i) => c.fillText(l, x + w / 2, y + h / 2 + (i - (lines!.length - 1) / 2) * size * 1.18, w));
}

const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

async function read(image: string, script: Script, onWait: () => void): Promise<OcrBlock[]> {
  for (let n = 0; ; n++) {
    try {
      return (await Ocr.read({ image, script })).blocks;
    } catch (e) {
      // Premier usage : Google Play installe le modèle de cette écriture (quelques secondes)
      if ((e as Error).message !== 'model' || n > 20) throw e;
      if (!n) onWait();
      await wait(3000);
    }
  }
}

const done = new Map<string, Promise<string>>();

/** Adresse de la page traduite. `src` doit être une adresse locale (blob:, data:). */
export function translatedPage(key: string, src: string, script: Script, onWait: () => void): Promise<string> {
  const id = `${script}:${uiLang}:${key}`;
  const hit = done.get(id);
  if (hit) return hit;
  const p = (async () => {
    const img = new Image();
    img.src = src;
    // Image abîmée : la page le dit déjà elle-même
    if (!(await img.decode().then(() => true, () => false))) return src;
    const c = document.createElement('canvas');
    // Assez grand pour lire les petits caractères, sans épuiser une tablette modeste
    const k = Math.min(1, 2200 / Math.max(img.naturalWidth, img.naturalHeight));
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(img, 0, 0, c.width, c.height);
    const bubbles = groupBlocks(await read(c.toDataURL('image/jpeg', 0.92).split(',')[1], script, onWait), script);
    if (!bubbles.length) return src;
    const { out } = await gtx(bubbles.map((b) => b.text.replace(/\n/g, ' ')).join('\n'), uiLang);
    const lines = out.split('\n');
    bubbles.forEach((b, i) => lines[i]?.trim() && draw(g, b, lines[i].trim().replace(/ (?=[?!:;»…])/g, '\u00a0'), c.width, c.height));
    const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.9));
    c.width = 0;
    return blob ? URL.createObjectURL(blob) : src;
  })();
  done.set(id, p);
  p.catch(() => done.delete(id));
  if (done.size > 24) {
    const [k, old] = done.entries().next().value as [string, Promise<string>];
    done.delete(k);
    void old.then((u) => u !== src && window.setTimeout(() => URL.revokeObjectURL(u), 20_000)).catch(() => {});
  }
  return p;
}
