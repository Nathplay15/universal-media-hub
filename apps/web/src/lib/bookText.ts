/** Texte des livres : paragraphes, morceaux à lire à voix haute, positions du surlignage */

/** Paragraphes d'un chapitre, dans l'ordre : chaque élément qui contient directement du texte */
export function blockEls(root: Element | DocumentFragment): HTMLElement[] {
  const out: HTMLElement[] = [];
  const walk = (el: Element) => {
    if ([...el.childNodes].some((n) => n.nodeType === 3 && n.nodeValue!.trim())) out.push(el as HTMLElement);
    else for (const c of el.children) walk(c);
  };
  for (const c of root.children) walk(c);
  return out;
}

export const plain = (t: string): string => t.replace(/\s+/g, ' ').trim();

/** Un long paragraphe est coupé en fin de phrase : la voix du téléphone refuse les textes trop longs */
export function pieces(text: string, max = 900): string[] {
  const out: string[] = [];
  let rest = plain(text);
  while (rest.length > max) {
    const head = rest.slice(0, max);
    const cut = Math.max(...['. ', '! ', '? ', '… ', '。', '！', '？', '; '].map((s) => head.lastIndexOf(s)));
    const at = cut > max / 3 ? cut + 1 : head.lastIndexOf(' ') > max / 3 ? head.lastIndexOf(' ') : max;
    out.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (/[\p{L}\p{N}]/u.test(rest)) out.push(rest);
  return out;
}

const WORDS: Record<string, string> = {
  fr: 'le la les des une est dans que qui pas pour avec sur elle était mais nous vous',
  en: 'the and was that with his her for not but had you they were this from have',
  es: 'el los las una que con por para del pero como más había era su no se',
  pt: 'os as uma que com não para do da mas como mais era ele ela seu são',
  de: 'der die das und ist nicht mit ein eine den war sich auf dem aber sie ich',
  it: 'il lo gli una che con per non del della ma come più era sono nel si',
};

/** Langue d'un texte, d'après ses petits mots (les EPUB l'annoncent rarement jusqu'ici) */
export function guessLang(text: string): string | undefined {
  if (/[\u3040-\u30ff]/.test(text)) return 'ja';
  if ((text.match(/[\u4e00-\u9fff]/g)?.length ?? 0) > text.length / 4) return 'zh';
  const count = new Map<string, number>();
  for (const w of text.toLowerCase().slice(0, 8000).match(/\p{L}+/gu) ?? []) count.set(w, (count.get(w) ?? 0) + 1);
  let best: string | undefined;
  let top = 2;
  for (const [l, list] of Object.entries(WORDS)) {
    const n = list.split(' ').reduce((a, w) => a + (count.get(w) ?? 0), 0);
    if (n > top) [best, top] = [l, n];
  }
  return best;
}

/** Position dans un chapitre : paragraphe et caractère */
export interface Spot { b: number; o: number }

export function spotOf(blocks: HTMLElement[], node: Node, offset: number): Spot | null {
  const b = blocks.findIndex((x) => x.contains(node));
  if (b < 0) return null;
  const r = document.createRange();
  r.selectNodeContents(blocks[b]);
  r.setEnd(node, offset);
  return { b, o: r.toString().length };
}

export function rangeOf(blocks: HTMLElement[], from: Spot, to: Spot): Range | null {
  const place = (s: Spot): [Node, number] | null => {
    const el = blocks[s.b];
    if (!el) return null;
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let left = s.o;
    let last: Node | null = null;
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const len = n.nodeValue!.length;
      if (left <= len) return [n, left];
      left -= len;
      last = n;
    }
    return last ? [last, last.nodeValue!.length] : null;
  };
  const a = place(from);
  const z = place(to);
  if (!a || !z) return null;
  const r = document.createRange();
  r.setStart(...a);
  r.setEnd(...z);
  return r;
}
