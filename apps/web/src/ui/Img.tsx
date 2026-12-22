import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { noteImgFail, noteImgOk, plainImageUrl } from '../lib/imgDiag';
import { canProxyImage, pictureUrl, preferNative, proxyImage } from '../lib/nativeImage';

/**
 * Rangées qui défilent sur le côté : le navigateur n'y charge une image qu'une fois visible. Quand la rangée est
 * proche de l'écran, ses images hors champ sont donc demandées aussi, après celles qu'on voit.
 */
const rows = new WeakMap<Element, Set<HTMLImageElement>>();
let rowWatch: IntersectionObserver | null = null;
function loadWithRow(img: HTMLImageElement): (() => void) | undefined {
  const row = img.closest('.row-scroll');
  if (!row || !('IntersectionObserver' in window)) return undefined;
  rowWatch ??= new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      window.setTimeout(() => {
        rowWatch!.unobserve(e.target);
        for (const i of rows.get(e.target) ?? []) i.loading = 'eager';
        rows.delete(e.target);
      }, 250);
    }
  }, { rootMargin: '300px' });
  let set = rows.get(row);
  if (!set) rows.set(row, (set = new Set()));
  set.add(img);
  rowWatch.observe(row);
  return () => set.delete(img);
}

/** Première adresse essayée ; rien si l'image doit passer par la copie native */
const first = (src: string): string | undefined => {
  const u = pictureUrl(src);
  return u === src && preferNative(src) ? undefined : u;
};

/**
 * Image paresseuse avec fondu à l'apparition. En cas d'échec : copie téléchargée par la couche native
 * (serveur local en http), puis second essai sans redimensionnement serveur, puis repli.
 */
export function Img({ src, alt = '', className, fallback, eager }: { src?: string; alt?: string; className?: string; fallback?: ReactNode; eager?: boolean }) {
  const [state, setState] = useState<'loading' | 'ok' | 'err'>('loading');
  const [url, setUrl] = useState<string | undefined>(() => (src && first(src)));
  const tried = useRef({ native: false, plain: false, direct: false });
  const holder = useRef<HTMLSpanElement>(null);
  const imgEl = useRef<HTMLImageElement>(null);
  const lastSrc = useRef(src);

  const viaNative = (u: string) => {
    tried.current.native = true;
    proxyImage(u)
      .then((b) => setUrl(b))
      .catch(() => {
        const plain = plainImageUrl(u);
        if (plain && !tried.current.plain) {
          tried.current.plain = true;
          proxyImage(plain).then((b) => setUrl(b)).catch(() => setState('err'));
        } else setState('err');
      });
  };

  useEffect(() => {
    // Ne repartir de zéro que si l'adresse change : au premier affichage, une image en cache
    // peut déjà avoir fini de charger, et la remettre en « loading » la laisserait invisible.
    if (lastSrc.current !== src) {
      lastSrc.current = src;
      tried.current = { native: false, plain: false, direct: false };
      setState('loading');
    }
    if (!src || first(src)) {
      setUrl(src && first(src));
      return;
    }
    // Serveur déjà connu comme inaccessible en direct : téléchargement natif quand l'image approche de l'écran
    setUrl(undefined);
    const el = holder.current;
    if (eager || !el || !('IntersectionObserver' in window)) {
      viaNative(src);
      return;
    }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        io.disconnect();
        viaNative(src);
      }
    }, { rootMargin: '600px' });
    io.observe(el);
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  useEffect(() => {
    if (url && !eager && imgEl.current && !imgEl.current.complete) return loadWithRow(imgEl.current);
  }, [url, eager]);

  // Image déjà présente dans le cache : l'événement load a pu partir avant d'être écouté
  useLayoutEffect(() => {
    const el = imgEl.current;
    if (el && el.complete && el.naturalWidth > 0 && state !== 'ok') setState('ok');
  }, [url, state]);

  if (!src || state === 'err') return <>{fallback ?? null}</>;
  if (!url) return <span ref={holder} className={className} style={{ display: 'block', width: '100%', height: '100%' }} />;
  return (
    <img
      ref={imgEl}
      src={url}
      alt={alt}
      className={`${className ?? ''} ${state === 'ok' ? 'loaded' : ''}`}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      referrerPolicy="no-referrer"
      draggable={false}
      onLoad={() => {
        noteImgOk();
        setState('ok');
      }}
      onError={() => {
        noteImgFail(src);
        const kept = pictureUrl(src) !== src;
        if (!url.startsWith('blob:') && canProxyImage(src) && !tried.current.native) return viaNative(src!);
        if (kept && !url.startsWith('blob:') && !tried.current.direct) {
          // La réserve n'a pas pu la lire (format inhabituel) : directement auprès du serveur
          tried.current.direct = true;
          return setUrl(src);
        }
        const plain = !tried.current.plain && !tried.current.native ? plainImageUrl(src) : null;
        if (plain) {
          tried.current.plain = true;
          setUrl(plain);
        } else setState('err');
      }}
    />
  );
}
