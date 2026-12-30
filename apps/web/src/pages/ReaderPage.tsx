import { onBackFirst } from '../lib/spatial';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import type { MediaItem } from '@umh/types';
import { Capacitor } from '@capacitor/core';
import { cachedItem, getChildren, getItem, getPages, reportPage } from '../direct/engine';
import type { ReaderInfo } from '../direct/types';
import { setSetting, useSettings, useStore } from '../lib/store';
import { back, navigate, routes } from '../lib/router';
import { canProxyImage, proxyImage } from '../lib/nativeImage';
import { spreads } from '../lib/pageLayout';
import { haptic } from '../lib/theme';
import { BookTools } from '../ui/BookTools';
import { castAvailable, castPage, castStore, pageDeviceStore, stopCast } from '../lib/cast';
import { showCastPicker } from '../ui/CastUi';
import { Cast, Renderer, Wake, castCancelled } from '../plugins';
import { cleanChapter } from '../reader/cleanChapter';
import { Chapter, Page, Thumb } from '../reader/Pages';
import { useReading } from '../reader/useReading';
import type { Panel } from '../reader/panels';
import { modeOf, readerPrefs, setSeriesPrefs, type ReadMode } from '../reader/prefs';
import { ModeIcon, PagesGrid, ReaderSettings } from '../reader/ReaderSheets';
import { useZoom } from '../reader/useZoom';
import { Icon } from '../ui/icons';
import { Img } from '../ui/Img';
import { toast } from '../ui/toast';
import { tr } from '../i18n';

const bookPositions = (): Record<string, number> => {
  try {
    return JSON.parse(localStorage.getItem('umh_book_pos') ?? '{}') as Record<string, number>;
  } catch {
    return {};
  }
};

const NONE: ReadonlySet<number> = new Set();

export default function ReaderPage({ refId }: { refId: string }) {
  const s = useSettings();
  const [item, setItem] = useState<MediaItem | null>(() => cachedItem(refId) ?? null);
  const [raw, setRaw] = useState<ReaderInfo | null>(null);
  const series = item?.albumId ?? item?.seriesId ?? refId;
  const prefs = useStore(readerPrefs, (all) => all[series]);
  // EPUB pris pour un roman alors que c'est un manga (ou l'inverse) : le choix fait pour la série l'emporte
  const info = useMemo(() => (raw?.other && prefs?.as && (prefs.as === 'text') !== !!raw.book ? raw.other : raw), [raw, prefs?.as]);
  const isBook = !!info?.book;
  const mode: ReadMode = isBook ? 'vertical' : modeOf(prefs, info, s.readerMode);
  const vertical = mode === 'vertical';
  const rtl = mode === 'rtl';
  const panelMode = s.readerPanels && !vertical;
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [atEnd, setAtEnd] = useState(false);
  // À la télécommande on lit tout de suite : OK affiche les commandes, Retour les cache
  const remote = () => document.body.classList.contains('tv-nav');
  const [ui, setUi] = useState(() => !remote());
  const [sheet, setSheet] = useState<'pages' | 'settings' | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const [siblings, setSiblings] = useState<MediaItem[]>([]);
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
  const onWide = useCallback((i: number) => setWide((w) => (w.has(i) ? w : new Set([...w, i]))), []);
  const isLarge = () => window.innerWidth >= 700 && window.innerWidth > window.innerHeight * 1.15;
  const [large, setLarge] = useState(isLarge);
  useEffect(() => {
    const on = () => setLarge(isLarge());
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  const double = large && !vertical && s.readerDouble && !panelMode;
  const shift = !!prefs?.shift;
  // Les planches larges ne changent rien hors double page
  const wideKey = double ? wide : NONE;
  const views = useMemo(() => spreads(isBook ? 0 : info?.count ?? 0, wideKey, double, shift), [info, isBook, wideKey, double, shift]);
  const viewOf = (p: number) => Math.max(0, views.findIndex((x) => x.includes(p)));
  const pageRef = useRef(0);
  pageRef.current = page;
  const endRef = useRef(false);
  endRef.current = atEnd;
  const current = viewOf(page);

  /* ------------------------------------------------------------------ Zoom */
  const zoom = useZoom(scroller, {
    ready: !!info && !isBook,
    vertical,
    target: () => scroller.current?.querySelector<HTMLElement>(`.rd-spread[data-v="${viewOf(pageRef.current)}"] .rd-fit`) ?? null,
    onWidth: (pct) => setSetting('readerWidth', pct),
  });
  const { reset: resetZoom, setWidth: zoomWidth } = zoom;
  useEffect(() => {
    if (info && vertical && !isBook) zoomWidth(s.readerWidth, window.innerWidth / 2, window.innerHeight / 2);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info, vertical, isBook, s.readerWidth]);

  /* --------------------------------------------------------------- Chargement */
  useEffect(() => {
    if (!item) void getItem(refId).then((i) => i && setItem(i));
    let gone = false;
    let close: (() => void) | undefined;
    getPages(refId)
      .then((i) => {
        if (gone) return i.close?.();
        close = i.close;
        if (!i.count) throw new Error(tr("Aucune page dans ce tome"));
        setRaw(i);
        // Livres : position mémorisée sur l'appareil (chapitre)
        setPage(Math.min(i.book ? bookPositions()[refId] || i.start : i.start, i.count - 1));
      })
      .catch((e: Error) => !gone && setError(e.message));
    return () => {
      gone = true;
      close?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refId]);
  const parent = item?.albumId;
  useEffect(() => {
    if (parent) void getChildren(parent).then((l) => setSiblings(l.filter((c) => !c.isFolder))).catch(() => {});
  }, [parent]);
  const at = siblings.findIndex((c) => c.id === refId);
  const before = at > 0 ? siblings[at - 1] : undefined;
  const after = at >= 0 ? siblings[at + 1] : undefined;

  // Presque fini : le tome suivant est déjà préparé, il s'ouvre sans attente
  const nearEnd = !!info && !info.book && page >= info.count - 4;
  useEffect(() => {
    if (!nearEnd || !after) return;
    void getPages(after.id)
      .then(async (n) => {
        if (n.book || n.close) return n.close?.();
        const u = n.resolveUrl ? await n.resolveUrl(n.start) : n.pageUrl(n.start);
        if (canProxyImage(u)) await proxyImage(u);
        else new Image().src = u;
      })
      .catch(() => {});
  }, [nearEnd, after?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Écran allumé tant qu'on lit
  useEffect(() => {
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } };
    let lock: { release: () => Promise<void> } | undefined;
    let off = false;
    const ask = () => {
      if (!document.hidden) void nav.wakeLock?.request('screen').then((l) => (off ? void l.release() : (lock = l))).catch(() => {});
    };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => {
      off = true;
      document.removeEventListener('visibilitychange', ask);
      void lock?.release().catch(() => {});
    };
  }, []);

  // Au départ, les commandes se montrent puis laissent la place à la planche
  useEffect(() => {
    if (!info || info.book) return;
    const t = window.setTimeout(() => setUi(false), 3500);
    const keep = () => window.clearTimeout(t);
    // Déjà en train de s'en servir : elles restent
    window.addEventListener('keydown', keep, true);
    document.querySelector('.rd-bottom')?.addEventListener('pointerdown', keep);
    return () => {
      keep();
      window.removeEventListener('keydown', keep, true);
    };
  }, [info]);

  /* ---------------------------------------------------------------- Pages */
  /** Page visée par un glissement en cours */
  const aim = useRef<number | null>(null);
  const goTo = (i: number, smooth = true) => {
    aim.current = i;
    const el = scroller.current?.querySelector<HTMLElement>(vertical ? `[data-i="${i}"]` : `.rd-spread[data-v="${viewOf(i)}"]`);
    el?.scrollIntoView({ behavior: smooth && s.readerAnim ? 'smooth' : 'auto', block: 'start', inline: 'start' });
  };

  // Position de départ (reprise) et changement de mode de lecture
  useEffect(() => {
    setAtEnd(false);
    if (info) requestAnimationFrame(() => goTo(pageRef.current, false));
    resetZoom(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info, mode]);
  // Planche large découverte, écran tourné : les pages se regroupent autrement, on reste sur la même
  useLayoutEffect(() => {
    const sc = scroller.current;
    if (!sc || vertical || !views.length) return;
    if (endRef.current) sc.querySelector('.rd-fin')?.scrollIntoView({ inline: 'start', block: 'start' });
    else goTo(aim.current ?? pageRef.current, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [views]);
  useEffect(() => {
    if (!panelMode) resetZoom(0);
  }, [current, panelMode, resetZoom]);

  // Page courante d'après le défilement
  const onScroll = () => {
    const sc = scroller.current;
    if (!sc || !info) return;
    let i: number;
    if (vertical) {
      const pages = sc.querySelectorAll<HTMLElement>('.rd-page, .rd-chapter');
      i = 0;
      for (const p of pages) if (p.offsetTop <= sc.scrollTop + sc.clientHeight / 3) i = +(p.dataset.i ?? 0);
      // Dernière planche plus courte que l'écran : elle compte quand on touche le fond
      if (!isBook && sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 140) i = info.count - 1;
    } else {
      const n = Math.round(Math.abs(sc.scrollLeft) / sc.clientWidth);
      setAtEnd(n >= views.length);
      if (aim.current !== null && Math.abs(Math.abs(sc.scrollLeft) - viewOf(aim.current) * sc.clientWidth) < 3) aim.current = null;
      const v = views[Math.min(n, views.length - 1)] ?? [0];
      i = v.includes(pageRef.current) ? pageRef.current : v[0];
    }
    if (i !== pageRef.current) setPage(Math.max(0, Math.min(info.count - 1, i)));
  };

  const minutes = useReading({ ready: !!info, book: isBook, page: isBook ? page : views[current]?.[views[current].length - 1] ?? page, count: info?.count ?? 0, scroller });

  // Progression envoyée au serveur (après un court arrêt sur la page)
  const lastShown = isBook ? page : views[current]?.[views[current].length - 1] ?? page;
  useEffect(() => {
    if (!info) return;
    const t = window.setTimeout(() => {
      void reportPage(refId, lastShown, info.count).catch(() => {});
      if (info.book) {
        try {
          localStorage.setItem('umh_book_pos', JSON.stringify({ ...bookPositions(), [refId]: page }));
        } catch {
          /* rien */
        }
      }
    }, 1200);
    return () => window.clearTimeout(t);
  }, [page, lastShown, info, refId]);

  // Dernière page atteinte : le tome compte comme lu sur AniList et MyAnimeList
  const readSent = useRef('');
  useEffect(() => {
    if (!info || info.book || !item || lastShown < info.count - 1 || info.count < 3 || readSent.current === refId) return;
    readSent.current = refId;
    void import('../lib/mangaSync').then((m) => m.mangaMarkRead(item, info.count)).catch((e: Error) => console.warn(e.message));
  }, [lastShown, info, item, refId]);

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

  const open = (it: MediaItem) => navigate(routes.read(it.id), true);
  const next = () => {
    if (after) return open(after);
    if (parent) toast(tr("Dernier tome de la série"), 'info');
    back();
  };

  /* ---------------------------------------------------------- Case par case */
  const [panels, setPanels] = useState<Record<number, Panel[]>>({});
  const [panel, setPanel] = useState(0);
  const onPanels = useCallback((i: number, p: Panel[]) => setPanels((m) => ({ ...m, [i]: p })), []);
  useEffect(() => setPanels({}), [rtl, info]);
  const here = panelMode ? panels[page] : undefined;
  useEffect(() => {
    if (!panelMode || atEnd || !here) return;
    const img = scroller.current?.querySelector<HTMLImageElement>(`.rd-page[data-i="${page}"] img`);
    if (!img) return;
    const b = here[Math.min(panel, here.length - 1)];
    // L'image occupe une partie de son cadre (object-fit) : la case est placée par rapport au dessin lui-même
    const r = zoom.unzoomed(img);
    const k = Math.min(r.width / img.naturalWidth, r.height / img.naturalHeight);
    const w = img.naturalWidth * k;
    const h = img.naturalHeight * k;
    const x = r.left + (r.width - w) / 2;
    const y = r.top + (r.height - h) / 2;
    if (here.length === 1) resetZoom();
    else zoom.frame({ left: x + b.x * w, top: y + b.y * h, width: b.w * w, height: b.h * h });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panelMode, page, panel, here, atEnd, large]);

  /** Avance (1) ou recule (-1) : case, bas de la page, puis page */
  const step = (d: number) => {
    const sc = scroller.current;
    if (!info || !sc) return;
    if (vertical) {
      aim.current = null;
      sc.scrollBy({ top: d * sc.clientHeight * 0.85, behavior: s.readerAnim ? 'smooth' : 'auto' });
      return;
    }
    if (panelMode && here && !atEnd && here[panel + d]) return setPanel(panel + d);
    const fit = sc.querySelector<HTMLElement>(`.rd-spread[data-v="${current}"] .rd-fit`);
    if (s.readerFit === 'width' && fit && !atEnd && !panelMode) {
      const room = d > 0 ? fit.scrollHeight - fit.clientHeight - fit.scrollTop : fit.scrollTop;
      if (room > 8) return fit.scrollBy({ top: d * fit.clientHeight * 0.8, behavior: s.readerAnim ? 'smooth' : 'auto' });
    }
    const target = atEnd ? (d > 0 ? views.length + 1 : views.length - 1) : current + d;
    if (target < 0) return void (before && toast(tr("Début du tome"), 'info', { label: tr("Tome précédent"), run: () => open(before) }));
    if (target > views.length) return next();
    if (target === views.length) {
      setPanel(0);
      resetZoom(0);
      sc.querySelector('.rd-fin')?.scrollIntoView({ behavior: s.readerAnim ? 'smooth' : 'auto', inline: 'start', block: 'start' });
      return;
    }
    const p = views[target][0];
    if (panelMode) {
      // La page suivante s'ouvre sur sa première case (la dernière si l'on recule)
      setPanel(d > 0 ? 0 : Math.max(0, (panels[p]?.length ?? 1) - 1));
      resetZoom(0);
    }
    goTo(p, !panelMode);
  };
  const stepRef = useRef(step);
  stepRef.current = step;

  /* ------------------------------------------------------- Appuis et touches */
  const lastTap = useRef<{ t: number; x: number; y: number; timer: number } | null>(null);
  const onTap = (e: MouseEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    if (isBook) {
      if (tapBook.current?.(e.clientX, e.clientY)) return;
      return setUi((u) => !u);
    }
    const x = e.clientX / window.innerWidth;
    const now = Date.now();
    const l = lastTap.current;
    const side = x <= 0.28 || x >= 0.72;
    // Côtés : la page tourne tout de suite (pas d'attente d'un éventuel second appui)
    if (side && !vertical && s.readerTaps !== 'off' && (!zoom.zoomed || panelMode)) {
      const right = x >= 0.72;
      haptic(5);
      return step(s.readerTaps === 'always' ? 1 : right !== rtl ? 1 : -1);
    }
    if (l && now - l.t < 280 && Math.hypot(l.x - e.clientX, l.y - e.clientY) < 40) {
      window.clearTimeout(l.timer);
      lastTap.current = null;
      if (!panelMode) zoom.toggleAt(e.clientX, e.clientY);
      return;
    }
    lastTap.current = { t: now, x: e.clientX, y: e.clientY, timer: window.setTimeout(() => setUi((u) => !u), 240) };
  };

  const uiRef = useRef(ui);
  uiRef.current = ui;
  useEffect(() => {
    if (!info) return;
    const key = (e: KeyboardEvent) => {
      if (document.querySelector('.sheet') || (e.target as HTMLElement).closest?.('input[type=text], textarea')) return;
      // Télécommande : commandes affichées, les flèches se promènent sur les boutons
      if (uiRef.current && remote() && !['PageUp', 'PageDown', 'Escape', 'GoBack', 'BrowserBack'].includes(e.key)) return;
      const side = rtl ? -1 : 1;
      const d = ({ ArrowRight: side, ArrowLeft: -side, PageDown: 1, PageUp: -1, ' ': 1, ArrowDown: 1, ArrowUp: -1 } as Record<string, number>)[e.key];
      if (d) {
        if (vertical && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return;
        stepRef.current(d);
      } else if (e.key === 'Enter') setUi((u) => !u);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    const volume = (e: Event) => stepRef.current((e as CustomEvent<number>).detail);
    window.addEventListener('keydown', key, true);
    window.addEventListener('umh-volume', volume);
    return () => {
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('umh-volume', volume);
    };
  }, [info, rtl, vertical]);
  // Commandes affichées à la télécommande : le focus va dessus
  useEffect(() => {
    if (ui && remote()) document.querySelector<HTMLElement>('.rd-modes button')?.focus({ preventScroll: true });
  }, [ui, info]);
  useEffect(
    () =>
      onBackFirst(() => {
        if (!uiRef.current || !remote() || document.querySelector('.sheet')) return false;
        setUi(false);
        return true;
      }),
    [],
  );
  // Page de fin, hors de l'écran tant qu'on lit : la télécommande ne doit pas y tomber (elle ferait sauter à la fin)
  const endTab = vertical ? 0 : -1;
  useEffect(() => {
    if (!s.readerVolume || !Capacitor.isNativePlatform()) return;
    void Wake.volumeKeys({ on: true }).catch(() => {});
    return () => void Wake.volumeKeys({ on: false }).catch(() => {});
  }, [s.readerVolume]);

  const setMode = (m: ReadMode) => {
    setSeriesPrefs(series, { mode: m });
    // Série dont le serveur ne dit rien : le choix vaut aussi pour les prochaines
    if (!info?.direction || s.readerMode === 'vertical') setSetting('readerMode', m);
  };

  if (error)
    return (
      <div className="reader center" style={{ flexDirection: 'column', gap: 14, padding: 30, textAlign: 'center' }}>
        <Icon name="book-open" size={40} />
        <div>{error}</div>
        <button className="btn btn-soft" autoFocus onClick={() => back()}>{tr("Retour")}</button>
      </div>
    );

  const shownPages = !isBook && (views[current]?.length ?? 1) > 1 ? views[current].map((p) => p + 1).join('-') : page + 1;
  const scrollCls = isBook ? `book t-${s.bookTheme} f-${s.bookFace}` : `bg-${s.readerBg} c-${s.readerFilter} fit-${panelMode ? 'page' : s.readerFit} ${s.readerGap ? 'gap' : ''}`;
  const pageOf = (i: number) => <Page key={i} info={info!} index={i} vertical={vertical} crop={s.readerCrop && !panelMode} panels={panelMode ? (rtl ? 'rtl' : 'ltr') : null} script={prefs?.script} onWide={onWide} onPanels={onPanels} />;
  const slider = drag ?? page;
  return (
    <div className={`reader ${ui ? '' : 'ui-hidden'}`}>
      {!info ? (
        <div className="center" style={{ height: '100%' }}><div className="spinner" /></div>
      ) : (
        <div
          ref={scroller}
          key={isBook ? 'book' : 'img'}
          style={(isBook ? { '--book-scale': s.bookFont / 100, '--book-line': s.bookLine } : undefined) as CSSProperties | undefined}
          className={`rd-scroll ${scrollCls} ${vertical ? 'v' : 'h'} ${rtl ? 'rtl' : ''} ${zoom.zoomed ? 'zoomed' : ''}`}
          onScroll={onScroll}
          onClick={onTap}
          onTouchStart={() => (aim.current = null)}
          onWheel={() => (aim.current = null)}
          onLoadCapture={(e) => {
            if (!vertical || isBook) return;
            const img = e.target as HTMLImageElement;
            // Place réservée aux pages pas encore chargées : la forme de celles qu'on connaît
            if (img.naturalWidth < img.naturalHeight) scroller.current?.style.setProperty('--rd-ratio', `${img.naturalWidth / img.naturalHeight}`);
            // Des pages au-dessus viennent de prendre leur taille : on reste sur celle qu'on lisait
            requestAnimationFrame(() => aim.current !== null && goTo(aim.current, false));
          }}
        >
          {isBook
            ? Array.from({ length: info.count }, (_, i) => <Chapter key={i} load={chapterHtml} index={i} />)
            : vertical
              ? Array.from({ length: info.count }, (_, i) => pageOf(i))
              : views.map((v, k) => (
                // Seules les pages voisines existent vraiment : un tome de 300 pages reste léger
                <div key={`v${v[0]}`} data-v={k} className={`rd-spread ${v.length > 1 ? 'two' : ''}`}><div className="rd-fit">{Math.abs(k - current) <= 2 && v.map(pageOf)}</div></div>
              ))}
          {!isBook && (
            <div className={vertical ? 'rd-end' : 'rd-spread rd-fin'}>
              <div className="rd-next">
                {after ? (
                  <>
                    <div className="k">{tr("À suivre")}</div>
                    {after.poster && <Img src={after.poster} fallback={<Icon name="book-open" size={40} />} />}
                    <div className="t">{after.title}</div>
                    <button className="btn btn-accent" tabIndex={endTab} onClick={() => next()}>{tr("Tome suivant")} <Icon name="chevron-right" size={18} /></button>
                  </>
                ) : (
                  <>
                    <Icon name="check-circle" size={44} />
                    <div className="t">{tr("Fin")}</div>
                    <button className="btn btn-soft" tabIndex={endTab} onClick={() => back()}>{tr("Fermer")}</button>
                  </>
                )}
              </div>
            </div>
          )}
          {isBook && (
            <div className="rd-end"><button className="btn btn-accent" onClick={(e) => { e.stopPropagation(); next(); }}>{tr("Tome suivant")} <Icon name="chevron-right" size={18} /></button></div>
          )}
        </div>
      )}
      {s.readerDim > 0 && <div className="rd-tint" style={{ opacity: s.readerDim / 100 }} />}

      <div className="rd-top">
        <button className="icon-btn glass" onClick={() => back()} aria-label={tr("Retour")}><Icon name="arrow-left" size={22} /></button>
        <div className="rd-title">
          <div className="t">{item?.title ?? tr("Lecture")}</div>
          {info && <div className="s">{isBook ? tr("Chapitre") : tr("Page")} {shownPages} / {info.count}{minutes ? ` · ${isBook ? tr("{0} min dans ce chapitre", [minutes]) : tr("encore {0} min", [minutes])}` : ''}{panelMode && here && here.length > 1 ? ` · ${tr("case {0} sur {1}", [Math.min(panel, here.length - 1) + 1, here.length])}` : ''}{tv ? ` · ${tv.name}` : ''}</div>}
        </div>
        {info && castAvailable() && <button className={`icon-btn glass ${tv ? 'on' : ''}`} onClick={openCast} aria-label={tr("Lire sur un autre appareil")}><Icon name="cast" size={22} /></button>}
      </div>

      {info && (
        <div className="rd-bottom">
          {drag !== null && !isBook && <div className="rd-peek"><Thumb key={drag} info={info} index={drag} /><b>{drag + 1}</b></div>}
          <div className="rd-slide" dir={rtl ? 'rtl' : 'ltr'}>
            <button className="icon-btn" disabled={!before} onClick={() => before && open(before)} aria-label={tr("Tome précédent")}><Icon name={rtl ? 'skip-fwd' : 'skip-back'} size={20} /></button>
            <input
              type="range"
              className="np-range"
              min={1}
              max={info.count}
              value={slider + 1}
              dir={rtl ? 'rtl' : 'ltr'}
              onChange={(e) => {
                const i = +e.target.value - 1;
                // Au doigt : aperçu, la page s'ouvre quand on lâche ; au clavier, tout de suite
                if (isBook || !document.querySelector('.rd-slide input:active')) {
                  setPage(i);
                  setPanel(0);
                  requestAnimationFrame(() => goTo(i, false));
                } else setDrag(i);
              }}
              onPointerUp={() => {
                if (drag === null) return;
                const i = drag;
                setDrag(null);
                setPage(i);
                setPanel(0);
                requestAnimationFrame(() => goTo(i, false));
              }}
              onPointerCancel={() => setDrag(null)}
              style={{ width: '100%', ['--pct' as string]: `${info.count > 1 ? (slider / (info.count - 1)) * 100 : 100}%` }}
              aria-label={tr("Page")}
            />
            <button className="icon-btn" disabled={!after} onClick={() => after && open(after)} aria-label={tr("Tome suivant")}><Icon name={rtl ? 'skip-back' : 'skip-fwd'} size={20} /></button>
          </div>
          {isBook ? (
            <>
            <BookTools refId={refId} item={item} info={info} page={page} scroller={scroller} chapterHtml={chapterHtml} goTo={goTo} tap={tapBook} raised={ui} />
            <div className="rd-modes">
              <button onClick={() => setSetting('bookFont', Math.max(70, s.bookFont - 10))} aria-label={tr("Texte plus petit")}>A−</button>
              <button className="on" style={{ pointerEvents: 'none' }}>{s.bookFont} %</button>
              <button onClick={() => setSetting('bookFont', Math.min(200, s.bookFont + 10))} aria-label={tr("Texte plus grand")}>A+</button>
              <button onClick={() => setSheet('settings')}><Icon name="sliders" size={16} /> {tr("Réglages")}</button>
            </div>
            </>
          ) : (
            <div className="rd-modes">
              <div className="rd-seg" role="group" aria-label={tr("Sens de lecture")}>
                {([['rtl', tr("Manga")], ['ltr', tr("BD")], ['vertical', tr("Défilement")]] as const).map(([m, l]) => (
                  <button key={m} className={mode === m ? 'on' : ''} aria-pressed={mode === m} onClick={() => setMode(m)}><ModeIcon mode={m} /> {l}</button>
                ))}
              </div>
              <button onClick={() => setSheet('pages')}><Icon name="grid" size={16} /> {tr("Pages")}</button>
              {!vertical && <button className={s.readerPanels ? 'on' : ''} aria-pressed={s.readerPanels} onClick={() => { setPanel(0); setSetting('readerPanels', !s.readerPanels); }}><Icon name="layers" size={16} /> {tr("Case par case")}</button>}
              <button onClick={() => setSheet('settings')}><Icon name="sliders" size={16} /> {tr("Réglages")}</button>
            </div>
          )}
        </div>
      )}
      {info && sheet === 'pages' && <PagesGrid info={info} page={page} rtl={rtl} onClose={() => setSheet(null)} onPick={(i) => { setSheet(null); setPage(i); setPanel(0); requestAnimationFrame(() => goTo(i, false)); }} />}
      {info && sheet === 'settings' && (
        <ReaderSettings
          book={isBook}
          vertical={vertical}
          large={large}
          shift={shift}
          onShift={(v) => setSeriesPrefs(series, { shift: v })}
          script={prefs?.script}
          onScript={(v) => setSeriesPrefs(series, { script: v })}
          other={!!raw?.other}
          onOther={() => {
            setSheet(null);
            setSeriesPrefs(series, { as: isBook ? 'images' : 'text' });
          }}
          onClose={() => setSheet(null)}
        />
      )}
    </div>
  );
}
