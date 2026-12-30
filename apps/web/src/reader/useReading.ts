import { useEffect, useRef, useState, type RefObject } from 'react';
import { addReading, learn, minutesLeft, readingStore } from '../lib/reading';
import { toast } from '../ui/toast';
import { tr } from '../i18n';

const TICK = 5;
/** Sans défiler ni toucher l'écran pendant ce temps, le livre est juste resté ouvert */
const IDLE = 150_000;

/** Signes du chapitre `ch` au-dessus et au-dessous du bas de l'écran */
function charsOf(sc: HTMLElement, ch: number): { read: number; left: number } | null {
  const art = sc.querySelector<HTMLElement>(`.rd-chapter[data-i="${ch}"] article`);
  if (!art) return null;
  const total = (art.textContent ?? '').trim().length;
  const box = art.getBoundingClientRect();
  const bottom = sc.getBoundingClientRect().top + sc.clientHeight;
  const done = Math.max(0, Math.min(1, (bottom - box.top) / Math.max(1, box.height)));
  return { read: total * done, left: total * (1 - done) };
}

/** Compte le temps de lecture et rend les minutes restantes : du chapitre pour un livre, du tome pour une BD */
export function useReading(o: { ready: boolean; book: boolean; page: number; count: number; scroller: RefObject<HTMLElement | null> }): number | undefined {
  const [left, setLeft] = useState<number>();
  const cur = useRef(o);
  cur.current = o;
  useEffect(() => {
    if (!o.ready) return;
    let active = Date.now();
    const on = () => void (active = Date.now());
    const evs = ['pointerdown', 'keydown', 'scroll', 'umh-volume'];
    for (const e of evs) window.addEventListener(e, on, { capture: true, passive: true });
    // Mesure de vitesse : signes ou pages passés entre deux points, si la personne a lu sans sauter
    let mark: { at: number; ch: number; read: number; page: number } | null = null;
    const look = () => {
      const { book, page, count, scroller } = cur.current;
      const r = readingStore.get();
      const c = book && scroller.current ? charsOf(scroller.current, page) : null;
      setLeft(book ? (c ? minutesLeft(r, { chars: c.left }) : undefined) : minutesLeft(r, { pages: count - 1 - page }));
      return c;
    };
    look();
    const t = window.setInterval(() => {
      if (document.hidden || Date.now() - active > IDLE) return void (mark = null);
      const { next, reached } = addReading(readingStore.get(), TICK);
      if (reached) toast(tr("Objectif de lecture atteint : {0} minutes aujourd'hui", [next.goal]), 'ok', undefined, 5000);
      const { book, page } = cur.current;
      const c = look();
      const now = Date.now();
      if (!mark || (book && mark.ch !== page)) mark = { at: now, ch: page, read: c?.read ?? 0, page };
      else if (now - mark.at >= 60_000) {
        const min = (now - mark.at) / 60_000;
        if (book && c) next.cpm = learn(next.cpm, (c.read - mark.read) / min, 250, 4000);
        else if (!book && page > mark.page) next.spp = learn(next.spp, (min * 60) / (page - mark.page), 3, 120);
        if (!book && page === mark.page) return void readingStore.set(next);
        mark = { at: now, ch: page, read: c?.read ?? 0, page };
      }
      readingStore.set(next);
    }, TICK * 1000);
    return () => {
      window.clearInterval(t);
      for (const e of evs) window.removeEventListener(e, on, { capture: true });
    };
  }, [o.ready, o.book]);
  // Page tournée : le reste est recalculé tout de suite ; un chapitre met un instant à s'afficher
  useEffect(() => {
    if (o.ready && o.book) {
      const t = window.setTimeout(() => {
        const c = o.scroller.current && charsOf(o.scroller.current, o.page);
        if (c) setLeft(minutesLeft(readingStore.get(), { chars: c.left }));
      }, 700);
      return () => window.clearTimeout(t);
    }
    if (o.ready) setLeft(minutesLeft(readingStore.get(), { pages: o.count - 1 - o.page }));
  }, [o.ready, o.book, o.page, o.count, o.scroller]);
  return left;
}
