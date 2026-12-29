/**
 * Chapitre EPUB venu d'un fichier quelconque : reconstruit dans une page neuve, avec seulement les balises et
 * attributs connus. Tout le reste (scripts, dessins SVG interactifs, formulaires, balises inconnues…) disparaît ou
 * ne laisse que son texte : le livre ne peut rien exécuter dans l'app.
 */
const KEEP = new Set(
  'p div span br hr h1 h2 h3 h4 h5 h6 b strong i em u s small sub sup mark del ins q cite blockquote pre code kbd samp var abbr dfn time address section article aside header footer main nav figure figcaption ul ol li dl dt dd table caption colgroup col thead tbody tfoot tr th td ruby rb rt rp rtc bdi bdo wbr a img'.split(' '),
);
/** Retirées avec leur contenu */
const DROP = new Set('script style link meta title head iframe frame frameset object embed applet form input button select textarea noscript noembed noframes xmp plaintext template audio video source track canvas base'.split(' '));
const ATTRS = new Set(['colspan', 'rowspan', 'dir', 'lang', 'start', 'reversed', 'value', 'datetime']);
const SAFE_URL = /^(https?:|blob:|capacitor:|data:image\/(png|jpe?g|gif|webp|avif|bmp|svg\+xml)[;,])/i;

function image(doc: Document, src: string | null, alt: string | null, base: string): HTMLElement | null {
  if (!src) return null;
  let href: string;
  try {
    href = new URL(src, base).href;
  } catch {
    return null;
  }
  if (!SAFE_URL.test(href)) return null;
  const img = doc.createElement('img');
  img.setAttribute('data-src', href);
  img.setAttribute('loading', 'lazy');
  if (alt) img.setAttribute('alt', alt);
  return img;
}

export function cleanChapter(html: string, base: string): string {
  let src = new DOMParser().parseFromString(html, html.trimStart().startsWith('<?xml') ? 'application/xhtml+xml' : 'text/html');
  // XHTML mal formé (entités, balises oubliées) : lu comme une page web ordinaire
  if (src.getElementsByTagName('parsererror').length) src = new DOMParser().parseFromString(html, 'text/html');
  const from = src.body ?? src.querySelector('body') ?? src.documentElement;
  const doc = document.implementation.createHTMLDocument('');
  const copy = (node: Node, to: Node): void => {
    for (const n of Array.from(node.childNodes)) {
      if (n.nodeType === Node.TEXT_NODE || n.nodeType === Node.CDATA_SECTION_NODE) {
        to.appendChild(doc.createTextNode(n.nodeValue ?? ''));
        continue;
      }
      if (n.nodeType !== Node.ELEMENT_NODE) continue;
      const el = n as Element;
      const tag = (el.localName || el.tagName).toLowerCase();
      if (DROP.has(tag)) continue;
      if (tag === 'img') {
        const img = image(doc, el.getAttribute('src'), el.getAttribute('alt'), base);
        if (img) to.appendChild(img);
        continue;
      }
      // Couvertures et planches : <svg><image xlink:href> devient une image ordinaire, le dessin est laissé de côté
      if (tag === 'svg') {
        for (const im of Array.from(el.getElementsByTagName('*')).filter((x) => (x.localName || x.tagName).toLowerCase() === 'image')) {
          const img = image(doc, im.getAttribute('xlink:href') ?? im.getAttribute('href'), null, base);
          if (img) to.appendChild(img);
        }
        continue;
      }
      if (!KEEP.has(tag)) {
        copy(el, to);
        continue;
      }
      const out = doc.createElement(tag);
      for (const a of Array.from(el.attributes)) if (ATTRS.has(a.name.toLowerCase())) out.setAttribute(a.name.toLowerCase(), a.value);
      copy(el, out);
      to.appendChild(out);
    }
  };
  copy(from, doc.body);
  return doc.body.innerHTML;
}
