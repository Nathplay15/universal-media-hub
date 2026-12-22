import { useEffect, type RefObject } from 'react';
import { blockEls } from '../lib/bookText';

export const articleOf = (box: HTMLElement | null, ch: number) => box?.querySelector<HTMLElement>(`.rd-chapter[data-i="${ch}"] article`) ?? null;

/** Premier paragraphe visible à l'écran */
export function firstVisible(box: HTMLElement | null, ch: number): number {
  const a = articleOf(box, ch);
  if (!a) return 0;
  const i = blockEls(a).findIndex((b) => b.getBoundingClientRect().bottom > 90);
  return Math.max(0, i);
}

/** Paragraphe lu (voix du téléphone ou livre audio) : mis en valeur, et suivi à l'écran */
export function useSaid(scroller: RefObject<HTMLDivElement | null>, spot: { ch: number; b: number } | null, goTo: (i: number, smooth?: boolean) => void): void {
  useEffect(() => {
    if (!spot) return;
    let el: HTMLElement | undefined;
    let n = 0;
    const mark = () => {
      const a = articleOf(scroller.current, spot.ch);
      el = a ? blockEls(a)[spot.b] : undefined;
      if (!el) return false;
      el.classList.add('rd-said');
      const r = el.getBoundingClientRect();
      if (r.top < 80 || r.bottom > window.innerHeight - 150) el.scrollIntoView({ block: r.height > window.innerHeight / 2 ? 'start' : 'center', behavior: 'smooth' });
      return true;
    };
    if (!mark()) goTo(spot.ch, false);
    const t = window.setInterval(() => (el || mark() || ++n > 40) && window.clearInterval(t), 200);
    return () => {
      window.clearInterval(t);
      el?.classList.remove('rd-said');
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spot?.ch, spot?.b, !spot]);
}
