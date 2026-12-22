import { memo, useEffect, useRef, useState } from 'react';
import type { ReaderInfo } from '../direct/types';
import { httpText } from '../direct/http';
import { authFor, canProxyImage, proxyImage, useImageSrc } from '../lib/nativeImage';
import { cropImage } from '../lib/pageLayout';
import { Icon } from '../ui/icons';
import { tr } from '../i18n';
import { panelsOf, type Panel } from './panels';
import { translatedPage, type Script } from './bubbles';
import { readableError } from '../direct/http';
import { toast } from '../ui/toast';

const tellInstall = () => toast(tr("Première fois : l'appareil installe la lecture de cette écriture…"), 'info', undefined, 6000);
let told = 0;
/** Une seule alerte, même si plusieurs pages échouent ensemble */
const tellFailed = (e: string) => {
  if (Date.now() - told < 30_000) return;
  told = Date.now();
  toast(tr("Bulles non traduites : {0}", [/model|play|service/i.test(e) ? tr("cet appareil n'a pas les services Google Play nécessaires") : readableError(e)]), 'err', undefined, 6000);
};

interface PageProps {
  info: ReaderInfo;
  index: number;
  vertical: boolean;
  crop: boolean;
  /** Lire les cases (sens manga ou non) ; sinon rien à analyser */
  panels: 'ltr' | 'rtl' | null;
  /** Bulles traduites depuis cette écriture */
  script?: Script;
  onWide: (i: number) => void;
  onPanels: (i: number, p: Panel[]) => void;
}

/** Page chargée seulement quand elle approche de l'écran */
export const Page = memo(function Page({ info, index, vertical, crop, panels, script, onWide, onPanels }: PageProps) {
  const ref = useRef<HTMLDivElement>(null);
  // En pages, seules les voisines existent : elles se chargent d'avance. En défilement, à l'approche de l'écran.
  const [near, setNear] = useState(!vertical);
  const [failed, setFailed] = useState<string | null>(null);
  // Adresses essayées l'une après l'autre : principale (ou calculée), puis secours
  const [url, setUrl] = useState<string | undefined>(info.resolveUrl ? undefined : info.pageUrl(index));
  const [usedAlt, setUsedAlt] = useState(false);
  useEffect(() => {
    if (!near || url || failed) return;
    info.resolveUrl!(index).then(setUrl, (e: Error) => setFailed(e.message));
  }, [near, url, failed, info, index]);
  const onError = () => {
    if (info.altUrl && !usedAlt) {
      setUsedAlt(true);
      setUrl(info.altUrl(index));
      return;
    }
    // Diagnostic : code HTTP ou format renvoyé par le serveur
    setFailed('…');
    void httpText(url!, { headers: authFor(url!), timeoutMs: 15000 })
      .then((r) => setFailed(r.ok ? tr("format {0}", [r.headers['content-type'] ?? r.headers['Content-Type'] ?? '?']) : `HTTP ${r.status}`))
      .catch((e: Error) => setFailed(e.message));
  };
  const retry = () => {
    setUsedAlt(false);
    setUrl(info.resolveUrl ? undefined : info.pageUrl(index) + (/[?]/.test(info.pageUrl(index)) ? '&' : '?') + `r=${Date.now()}`);
    setFailed(null);
  };
  useEffect(() => {
    const el = ref.current;
    if (!el || !vertical) return;
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setNear(true), { root: el.closest('.rd-scroll'), rootMargin: '2500px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [vertical]);
  const shown = useImageSrc(near && !failed ? url : undefined, false);
  // Bords rognés, cases : il faut une copie locale de l'image pour en lire les pixels
  const local = crop || !!panels || !!script;
  const [copy, setCopy] = useState<string | undefined>();
  useEffect(() => {
    setCopy(undefined);
    if (!local || !shown || !url) return;
    if (/^(blob|data):/.test(shown)) return setCopy(shown);
    let alive = true;
    void proxyImage(url).then((u) => alive && setCopy(u), () => alive && setCopy(shown));
    return () => {
      alive = false;
    };
  }, [local, shown, url]);
  // La page d'origine reste affichée tant que sa traduction n'est pas prête
  const [done, setDone] = useState<string | undefined>();
  useEffect(() => {
    setDone(undefined);
    if (!script || !copy || !url) return;
    let alive = true;
    void translatedPage(url, copy, script, tellInstall).then((u) => alive && setDone(u), (e: Error) => alive && tellFailed(e.message));
    return () => {
      alive = false;
    };
  }, [script, copy, url]);
  const src = local ? done ?? copy : shown;
  return (
    <div ref={ref} className="rd-page" data-i={index}>
      {src && !failed ? (
        <img key={`${crop}${panels}${done ? 't' : ''}`} src={src} alt={tr("Page {0}", [index + 1])} draggable={false} decoding="async" onError={onError} onLoad={(e) => {
          const img = e.currentTarget;
          img.classList.add('in');
          if (img.naturalWidth > img.naturalHeight * 1.05) onWide(index);
          if (panels) onPanels(index, panelsOf(img, panels === 'rtl'));
          else if (crop) cropImage(img);
        }} />
      ) : (
        <div className="rd-ph">{failed ? <div>{tr("Page illisible")}<small>{failed}</small><button className="btn btn-soft btn-sm" onClick={(e) => { e.stopPropagation(); retry(); }}><Icon name="refresh" size={15} /> {tr("Réessayer")}</button></div> : <div className="spinner" />}</div>
      )}
    </div>
  );
});

/** Vignette de la grille : petite image du serveur si elle existe, sinon la page */
export function Thumb({ info, index }: { info: ReaderInfo; index: number }) {
  const [url, setUrl] = useState<string | undefined>(info.thumbUrl?.(index) ?? (info.resolveUrl ? undefined : info.pageUrl(index)));
  const step = useRef(info.thumbUrl ? 0 : 1);
  useEffect(() => {
    if (url || !info.resolveUrl) return;
    let on = true;
    info.resolveUrl(index).then((u) => on && setUrl(u), () => {});
    return () => {
      on = false;
    };
  }, [url, info, index]);
  const src = useImageSrc(url, false);
  return src ? <img src={src} alt="" loading="lazy" decoding="async" onError={() => {
    const s = ++step.current;
    if (s === 1) setUrl(info.resolveUrl ? undefined : info.pageUrl(index));
    else if (s === 2 && info.altUrl) setUrl(info.altUrl(index));
  }} /> : <span className="rd-thumb-ph" />;
}

/** Nettoie un chapitre EPUB : pas de scripts ni de styles externes, adresses rendues absolues */
export function cleanChapter(html: string, base: string): string {
  let doc = new DOMParser().parseFromString(html, html.trimStart().startsWith('<?xml') ? 'application/xhtml+xml' : 'text/html');
  // XHTML mal formé (entités, balises oubliées) : lu comme une page web ordinaire
  if (doc.getElementsByTagName('parsererror').length) doc = new DOMParser().parseFromString(html, 'text/html');
  const body = doc.body ?? doc.querySelector('body') ?? doc.documentElement;
  body.querySelectorAll('script, style, link, iframe, object, embed, form, meta').forEach((n) => n.remove());
  // Images SVG (<image xlink:href>) → <img>
  body.querySelectorAll('image').forEach((n) => {
    const href = n.getAttribute('xlink:href') ?? n.getAttribute('href');
    const svg = n.closest('svg');
    if (!href || !svg) return;
    const img = doc.createElement('img');
    img.setAttribute('src', href);
    svg.replaceWith(img);
  });
  body.querySelectorAll('*').forEach((el) => {
    for (const a of [...el.attributes]) if (/^on/i.test(a.name) || a.name === 'style' || a.name === 'class' || a.name === 'id') el.removeAttribute(a.name);
    if (el.tagName.toLowerCase() === 'img') {
      const src = el.getAttribute('src');
      if (src) {
        try {
          el.setAttribute('data-src', new URL(src, base).href);
        } catch {
          /* adresse invalide */
        }
        el.removeAttribute('src');
      }
      el.setAttribute('loading', 'lazy');
    }
    if (el.tagName.toLowerCase() === 'a') el.removeAttribute('href');
  });
  return body.innerHTML;
}

/** Chapitre d'un livre, chargé quand il approche de l'écran */
export function Chapter({ load, index }: { load: (i: number) => Promise<string>; index: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [html, setHtml] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setNear(true), { rootMargin: '1500px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!near || html !== null) return;
    load(index).then(setHtml, (e: Error) => setErr(e.message));
  }, [near, html, load, index]);
  // Images : directes, ou via la couche native quand le serveur exige une authentification
  useEffect(() => {
    ref.current?.querySelectorAll<HTMLImageElement>('img[data-src]').forEach((img) => {
      const u = img.dataset.src!;
      img.removeAttribute('data-src');
      if (canProxyImage(u)) void proxyImage(u).then((b) => (img.src = b)).catch(() => (img.src = u));
      else img.src = u;
    });
  }, [html]);
  return (
    <div ref={ref} className="rd-chapter" data-i={index}>
      {html !== null ? <article dangerouslySetInnerHTML={{ __html: html }} /> : <div className="rd-ph" style={{ minHeight: '60vh' }}>{err ? <>{tr("Chapitre illisible")}<small style={{ display: 'block', opacity: 0.6, marginTop: 6 }}>{err}</small></> : <div className="spinner" />}</div>}
    </div>
  );
}
