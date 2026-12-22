import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import type { MediaItem } from '@umh/types';
import { cachedItem, getChildren, getItem, getPages, reportPage } from '../direct/engine';
import type { ReaderInfo } from '../direct/types';
import { setSetting, useSettings, useStore } from '../lib/store';
import { back, navigate, routes } from '../lib/router';
import { authFor, canProxyImage, proxyImage, useImageSrc } from '../lib/nativeImage';
import { httpText } from '../direct/http';
import { cropImage, spreads } from '../lib/pageLayout';
import { BookTools } from '../ui/BookTools';
import { castAvailable, castPage, castStore, pageDeviceStore, stopCast } from '../lib/cast';
import { showCastPicker } from '../ui/CastUi';
import { Cast, Renderer, castCancelled } from '../plugins';
import { Icon } from '../ui/icons';
import { toast } from '../ui/toast';
import { tr } from '../i18n';

/** Page chargée seulement quand elle approche de l'écran */
function Page({ info, index, vertical, zoomed, crop, onZoom, onWide }: { info: ReaderInfo; index: number; vertical: boolean; zoomed: boolean; crop: boolean; onZoom: (i: number, x: number, y: number) => void; onWide: (i: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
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
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setNear(true), { rootMargin: vertical ? '2000px 0px' : '0px 250%' });
    io.observe(el);
    return () => io.disconnect();
  }, [vertical]);
  const shown = useImageSrc(near && !failed ? url : undefined);
  // Bords rognés : il faut une copie locale de l'image pour en lire les pixels
  const [copy, setCopy] = useState<string | undefined>();
  useEffect(() => {
    setCopy(undefined);
    if (!crop || !shown || !url) return;
    if (/^(blob|data):/.test(shown)) return setCopy(shown);
    let alive = true;
    void proxyImage(url).then((u) => alive && setCopy(u), () => alive && setCopy(shown));
    return () => {
      alive = false;
    };
  }, [crop, shown, url]);
  const src = crop ? copy : shown;
  return (
    <div ref={ref} className={`rd-page ${zoomed ? 'zoom' : ''}`} data-i={index} onDoubleClick={(e) => onZoom(index, e.clientX, e.clientY)}>
      {src && !failed ? <img key={crop ? 'c' : 'f'} src={src} alt={tr("Page {0}", [index + 1])} draggable={false} onError={onError} onLoad={(e) => {
        const img = e.currentTarget;
        if (img.naturalWidth > img.naturalHeight * 1.05) onWide(index);
        if (crop) cropImage(img);
      }} /> : <div className="rd-ph">{failed ? <>{tr("Page illisible")}<small style={{ display: 'block', opacity: 0.6, marginTop: 6 }}>{failed}</small></> : <div className="spinner" />}</div>}
    </div>
  );
}

/** Nettoie un chapitre EPUB : pas de scripts ni de styles externes, adresses rendues absolues */
function cleanChapter(html: string, base: string): string {
  const doc = new DOMParser().parseFromString(html, html.trimStart().startsWith('<?xml') ? 'application/xhtml+xml' : 'text/html');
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
function Chapter({ load, index }: { load: (i: number) => Promise<string>; index: number }) {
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

export default function ReaderPage({ refId }: { refId: string }) {
  const s = useSettings();
  const [info, setInfo] = useState<ReaderInfo | null>(null);
  const isBook = !!info?.book;
  const mode = isBook ? 'vertical' : s.readerMode;
  const vertical = mode === 'vertical';
  const [item, setItem] = useState<MediaItem | null>(() => cachedItem(refId) ?? null);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [ui, setUi] = useState(true);
  const [zoom, setZoom] = useState<number | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const tapBook = useRef<((x: number, y: number) => boolean) | null>(null);
  /** Chapitres nettoyés : les mêmes pour l'affichage, la voix et le surlignage */
  const chapterHtml = useMemo(() => {
    const got = new Map<number, Promise<string>>();
    return (i: number) => {
      const p = got.get(i) ?? info!.book!(i).then((c) => cleanChapter(c.html, c.base));
      got.set(i, p);
      p.catch(() => got.delete(i));
      return p;
    };
  }, [info]);
  // Double page : écran large (tablette couchée, TV), sens de lecture horizontal
  const [wide, setWide] = useState<ReadonlySet<number>>(new Set());
  const onWide = (i: number) => setWide((w) => (w.has(i) ? w : new Set([...w, i])));
  const isLarge = () => window.innerWidth >= 700 && window.innerWidth > window.innerHeight * 1.15;
  const [large, setLarge] = useState(isLarge);
  useEffect(() => {
    const on = () => setLarge(isLarge());
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  const double = large && !vertical && s.readerDouble;
  const views = useMemo(() => spreads(isBook ? 0 : info?.count ?? 0, wide, double), [info, isBook, wide, double]);
  const viewOf = (p: number) => Math.max(0, views.findIndex((x) => x.includes(p)));
  const pageRef = useRef(0);
  pageRef.current = page;

  useEffect(() => {
    if (!item) void getItem(refId).then((i) => i && setItem(i));
    getPages(refId)
      .then((i) => {
        if (!i.count) throw new Error(tr("Aucune page dans ce tome"));
        // Livres : position mémorisée sur l'appareil (chapitre)
        const saved = i.book ? Number(JSON.parse(localStorage.getItem('umh_book_pos') ?? '{}')[refId] ?? 0) : 0;
        setInfo(i);
        setPage(i.book ? Math.min(saved || i.start, i.count - 1) : i.start);
      })
      .catch((e: Error) => setError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refId]);

  const goTo = (i: number, smooth = true) => {
    const el = scroller.current?.querySelector<HTMLElement>(`[data-i="${i}"]`);
    (el?.closest('.rd-spread') ?? el)?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start', inline: 'start' });
  };

  // Position de départ (reprise) et changement de mode de lecture
  useEffect(() => {
    if (info) requestAnimationFrame(() => goTo(pageRef.current, false));
  }, [info, mode]);
  // Planche large découverte, écran tourné : les pages se regroupent autrement, on reste sur la même
  useEffect(() => {
    const sc = scroller.current;
    if (sc && !vertical && views.length && Math.round(Math.abs(sc.scrollLeft) / sc.clientWidth) !== viewOf(pageRef.current)) requestAnimationFrame(() => goTo(pageRef.current, false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [views]);

  // Page courante d'après le défilement
  const onScroll = () => {
    const sc = scroller.current;
    if (!sc || !info) return;
    let i: number;
    if (vertical) {
      const pages = sc.querySelectorAll<HTMLElement>('.rd-page, .rd-chapter');
      i = 0;
      for (const p of pages) if (p.offsetTop <= sc.scrollTop + sc.clientHeight / 3) i = +(p.dataset.i ?? 0);
    } else {
      const v = views[Math.round(Math.abs(sc.scrollLeft) / sc.clientWidth)] ?? [0];
      i = v.includes(pageRef.current) ? pageRef.current : v[0];
    }
    if (i !== pageRef.current) setPage(Math.max(0, Math.min(info.count - 1, i)));
  };

  // Progression envoyée au serveur (après un court arrêt sur la page)
  useEffect(() => {
    if (!info) return;
    const t = window.setTimeout(() => {
      void reportPage(refId, page, info.count).catch(() => {});
      if (info.book) {
        try {
          const m = JSON.parse(localStorage.getItem('umh_book_pos') ?? '{}') as Record<string, number>;
          localStorage.setItem('umh_book_pos', JSON.stringify({ ...m, [refId]: page }));
        } catch {
          /* rien */
        }
      }
    }, 1200);
    return () => window.clearTimeout(t);
  }, [page, info, refId]);

  // Page affichée aussi sur la télé : envoyée à chaque changement (l'écran du téléphone sert de télécommande)
  const tv = useStore(pageDeviceStore);
  useEffect(() => {
    if (!tv || !info || info.book) return;
    const t = window.setTimeout(() => {
      void castPage(item, info, pageRef.current, tv).catch((e: Error) => {
        if (!castCancelled(e)) toast(e.message, 'err', undefined, 7000);
      });
    }, 150);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tv?.id, page, info]);
  useEffect(() => () => {
    pageDeviceStore.set(null);
    if (castStore.get().photo) void stopCast();
  }, []);
  const openCast = () => {
    if (info?.book) {
      // Texte mis en page par le téléphone : seule la recopie d'écran peut le montrer
      toast(tr("Un livre en texte se montre en recopiant l'écran : choisis ta télé dans la liste."), 'info', undefined, 6000);
      void Renderer.mirror().catch((e: Error) => toast(e.message, 'err'));
      return;
    }
    showCastPicker({ item, only: 'devices', pick: async (d) => {
      if (d.kind === 'chromecast') await Cast.pick();
      pageDeviceStore.set(d);
    } });
  };

  const next = async () => {
    const parent = item?.albumId;
    if (!parent) return back();
    const list = await getChildren(parent).catch(() => []);
    const i = list.findIndex((c) => c.id === refId);
    const n = list[i + 1];
    if (n) navigate(routes.read(n.id), true);
    else {
      toast(tr("Dernier tome de la série"), 'info');
      back();
    }
  };

  const step = (d: number) => {
    if (!info) return;
    if (vertical) {
      scroller.current?.scrollBy({ top: d * scroller.current.clientHeight * 0.85, behavior: 'smooth' });
      return;
    }
    const target = viewOf(page) + d;
    if (target >= views.length) return void next();
    if (target >= 0) goTo(views[target][0]);
  };

  const onTap = (e: MouseEvent) => {
    if (zoom !== null) return;
    if (isBook && tapBook.current?.(e.clientX, e.clientY)) return;
    const x = e.clientX / window.innerWidth;
    if ((x > 0.3 && x < 0.7) || isBook) return setUi((u) => !u);
    const forward = x >= 0.7 ? 1 : -1;
    step(mode === 'rtl' ? -forward : forward);
  };

  const onZoom = (i: number, x: number, y: number) => {
    if (zoom === i) return setZoom(null);
    setZoom(i);
    requestAnimationFrame(() => {
      const el = scroller.current?.querySelector<HTMLElement>(`[data-i="${i}"]`);
      el?.scrollTo({ left: x - window.innerWidth / 4, top: y - window.innerHeight / 4 });
    });
  };

  if (error)
    return (
      <div className="reader center" style={{ flexDirection: 'column', gap: 14, padding: 30, textAlign: 'center' }}>
        <Icon name="book-open" size={40} />
        <div>{error}</div>
        <button className="btn btn-soft" onClick={() => back()}>{tr("Retour")}</button>
      </div>
    );

  return (
    <div className={`reader ${ui ? '' : 'ui-hidden'}`}>
      {!info ? (
        <div className="center" style={{ height: '100%' }}><div className="spinner" /></div>
      ) : (
        <div ref={scroller} style={isBook ? { ['--book-scale' as string]: s.bookFont / 100 } : undefined} className={`rd-scroll ${isBook ? 'book' : ''} ${vertical ? 'v' : 'h'} ${mode === 'rtl' ? 'rtl' : ''} ${zoom !== null ? 'zoomed' : ''}`} onScroll={onScroll} onClick={onTap}>
          {isBook
            ? Array.from({ length: info.count }, (_, i) => <Chapter key={i} load={chapterHtml} index={i} />)
            : views.map((v) => {
                const pages = v.map((i) => <Page key={i} info={info} index={i} vertical={vertical} zoomed={zoom === i} crop={s.readerCrop} onZoom={onZoom} onWide={onWide} />);
                return vertical ? pages : <div key={`v${v[0]}`} className={`rd-spread ${v.length > 1 ? 'two' : ''}`}>{pages}</div>;
              })}
          {vertical && (
            <div className="rd-end">
              <button className="btn btn-accent" onClick={(e) => { e.stopPropagation(); void next(); }}>{tr("Tome suivant")} <Icon name="chevron-right" size={18} /></button>
            </div>
          )}
        </div>
      )}

      <div className="rd-top">
        <button className="icon-btn glass" onClick={() => back()} aria-label={tr("Retour")}><Icon name="arrow-left" size={22} /></button>
        <div className="rd-title">
          <div className="t">{item?.title ?? tr("Lecture")}</div>
          {info && <div className="s">{isBook ? tr("Chapitre") : tr("Page")} {!isBook && (views[viewOf(page)]?.length ?? 1) > 1 ? views[viewOf(page)].map((p) => p + 1).join('-') : page + 1} / {info.count}{tv ? ` · ${tv.name}` : ''}</div>}
        </div>
        {info && castAvailable() && <button className={`icon-btn glass ${tv ? 'on' : ''}`} onClick={openCast} aria-label={tr("Lire sur un autre appareil")}><Icon name="cast" size={22} /></button>}
      </div>

      {info && (
        <div className="rd-bottom">
          <input
            type="range"
            className="np-range"
            min={1}
            max={info.count}
            value={page + 1}
            dir={mode === 'rtl' ? 'rtl' : 'ltr'}
            onChange={(e) => {
              const i = +e.target.value - 1;
              setPage(i);
              goTo(i, false);
            }}
            style={{ width: '100%', ['--pct' as string]: `${((page + 1) / info.count) * 100}%` }}
            aria-label={tr("Page")}
          />
          {isBook ? (
            <>
            <BookTools refId={refId} item={item} info={info} page={page} scroller={scroller} chapterHtml={chapterHtml} goTo={goTo} tap={tapBook} raised={ui} />
            <div className="rd-modes">
              <button onClick={() => setSetting('bookFont', Math.max(70, s.bookFont - 10))} aria-label={tr("Texte plus petit")}>A−</button>
              <button className="on" style={{ pointerEvents: 'none' }}>{s.bookFont} %</button>
              <button onClick={() => setSetting('bookFont', Math.min(200, s.bookFont + 10))} aria-label={tr("Texte plus grand")}>A+</button>
              {page >= info.count - 1 && <button className="on" onClick={() => void next()}>{tr("Tome suivant")}</button>}
            </div>
            </>
          ) : (
          <div className="rd-modes">
            {([['ltr', tr("Gauche → droite")], ['rtl', tr("Manga")], ['vertical', tr("Défilement")]] as const).map(([m, l]) => (
              <button key={m} className={mode === m ? 'on' : ''} onClick={() => setSetting('readerMode', m)}>{l}</button>
            ))}
            {large && !vertical && <button className={s.readerDouble ? 'on' : ''} aria-pressed={s.readerDouble} onClick={() => setSetting('readerDouble', !s.readerDouble)}>{tr("Double page")}</button>}
            <button className={s.readerCrop ? 'on' : ''} aria-pressed={s.readerCrop} onClick={() => setSetting('readerCrop', !s.readerCrop)}>{tr("Rogner les bords")}</button>
            {!vertical && views[viewOf(page)]?.includes(info.count - 1) && <button className="on" onClick={() => void next()}>{tr("Tome suivant")}</button>}
          </div>
          )}
        </div>
      )}
    </div>
  );
}
