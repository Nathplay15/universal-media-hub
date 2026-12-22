import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

const MAX = 6;
interface Rect { left: number; top: number; width: number; height: number }

/**
 * Zoom de la liseuse au pincement. En pages : la planche est agrandie et suit le doigt. En défilement : c'est la
 * largeur des pages qui change (`--rd-w`), on continue de faire défiler normalement.
 */
export function useZoom(box: RefObject<HTMLDivElement | null>, opts: { ready: boolean; vertical: boolean; target: () => HTMLElement | null; onWidth: (pct: number) => void }) {
  const [zoomed, setZoomed] = useState(false);
  const z = useRef({ s: 1, x: 0, y: 0 });
  const el = useRef<HTMLElement | null>(null);
  const o = useRef(opts);
  o.current = opts;

  const paint = useCallback((ms = 0) => {
    const e = el.current;
    if (!e) return;
    const { s, x, y } = z.current;
    e.style.transition = ms ? `transform ${ms}ms cubic-bezier(.2,.8,.2,1)` : 'none';
    e.style.transformOrigin = '0 0';
    e.style.transform = s === 1 && !x && !y ? '' : `translate3d(${x}px, ${y}px, 0) scale(${s})`;
  }, []);
  const clamp = useCallback(() => {
    const b = box.current;
    if (!b) return;
    const v = z.current;
    v.x = Math.min(0, Math.max(b.clientWidth * (1 - v.s), v.x));
    v.y = Math.min(0, Math.max(b.clientHeight * (1 - v.s), v.y));
  }, [box]);
  const grab = useCallback(() => {
    const t = o.current.target();
    if (t === el.current) return;
    // Autre page : la précédente reprend sa taille
    if (el.current) el.current.style.transform = el.current.style.transition = '';
    el.current = t;
    z.current = { s: 1, x: 0, y: 0 };
  }, []);
  const reset = useCallback((ms = 220) => {
    z.current = { s: 1, x: 0, y: 0 };
    paint(ms);
    setZoomed(false);
  }, [paint]);

  const width = useRef(100);
  /** Défilement : nouvelle largeur, le point sous les doigts reste en place */
  const setWidth = useCallback((pct: number, cx: number, cy: number) => {
    const b = box.current;
    if (!b) return;
    const ry = (b.scrollTop + cy) / b.scrollHeight;
    const rx = (b.scrollLeft + cx) / b.scrollWidth;
    width.current = Math.max(35, Math.min(300, pct));
    b.style.setProperty('--rd-w', `${width.current}%`);
    b.scrollTop = ry * b.scrollHeight - cy;
    b.scrollLeft = rx * b.scrollWidth - cx;
  }, [box]);

  /** Double appui : agrandit à cet endroit, ou revient à la page entière */
  const toggleAt = useCallback((x: number, y: number) => {
    if (o.current.vertical) return setWidth(width.current > 105 ? 100 : 200, x, y);
    grab();
    if (z.current.s > 1) return reset();
    const s = 2.4;
    z.current = { s, x: x * (1 - s), y: y * (1 - s) };
    clamp();
    paint(240);
    setZoomed(true);
  }, [clamp, grab, paint, reset, setWidth]);

  /** Cadre une zone (case d'une planche), donnée en coordonnées d'écran sans zoom */
  const frame = useCallback((r: Rect, ms = 380) => {
    const b = box.current;
    if (!b) return;
    grab();
    const s = Math.max(1, Math.min(MAX, Math.min((b.clientWidth * 0.97) / r.width, (b.clientHeight * 0.97) / r.height)));
    z.current = { s, x: b.clientWidth / 2 - (r.left + r.width / 2) * s, y: b.clientHeight / 2 - (r.top + r.height / 2) * s };
    paint(ms);
    setZoomed(true);
  }, [box, grab, paint]);
  /** Rectangle d'un élément comme s'il n'y avait pas de zoom */
  const unzoomed = useCallback((e: Element): Rect => {
    const b = box.current!.getBoundingClientRect();
    const r = e.getBoundingClientRect();
    const { s, x, y } = el.current?.contains(e) ? z.current : { s: 1, x: 0, y: 0 };
    return { left: (r.left - b.left - x) / s, top: (r.top - b.top - y) / s, width: r.width / s, height: r.height / s };
  }, [box]);

  useEffect(() => {
    const b = box.current;
    if (!b || !opts.ready) return;
    let pinch: { d: number; cx: number; cy: number; s: number; x: number; y: number; w: number } | null = null;
    let pan: { x: number; y: number; vx: number; vy: number; t: number } | null = null;
    const two = (t: TouchList) => ({ d: Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) || 1, cx: (t[0].clientX + t[1].clientX) / 2, cy: (t[0].clientY + t[1].clientY) / 2 });
    const startPan = (t: Touch) => (pan = { x: t.clientX, y: t.clientY, vx: 0, vy: 0, t: performance.now() });
    const down = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        if (!o.current.vertical) grab();
        pinch = { ...two(e.touches), ...z.current, w: width.current };
        pan = null;
        if (e.cancelable) e.preventDefault();
      } else if (e.touches.length === 1 && z.current.s > 1) startPan(e.touches[0]);
    };
    const move = (e: TouchEvent) => {
      if (pinch && e.touches.length >= 2) {
        if (e.cancelable) e.preventDefault();
        const n = two(e.touches);
        if (o.current.vertical) return setWidth((pinch.w * n.d) / pinch.d, n.cx, n.cy);
        const s = Math.max(0.85, Math.min(MAX, (pinch.s * n.d) / pinch.d));
        z.current = { s, x: n.cx - ((pinch.cx - pinch.x) * s) / pinch.s, y: n.cy - ((pinch.cy - pinch.y) * s) / pinch.s };
        paint();
        if (s > 1.02) setZoomed(true);
      } else if (pan && z.current.s > 1) {
        if (e.cancelable) e.preventDefault();
        const t = e.touches[0];
        const now = performance.now();
        const dt = Math.max(1, now - pan.t);
        pan.vx = 0.7 * ((t.clientX - pan.x) / dt) + 0.3 * pan.vx;
        pan.vy = 0.7 * ((t.clientY - pan.y) / dt) + 0.3 * pan.vy;
        z.current.x += t.clientX - pan.x;
        z.current.y += t.clientY - pan.y;
        Object.assign(pan, { x: t.clientX, y: t.clientY, t: now });
        clamp();
        paint();
      }
    };
    const up = (e: TouchEvent) => {
      if (pinch && e.touches.length < 2) {
        pinch = null;
        if (o.current.vertical) return o.current.onWidth(Math.min(100, Math.round(width.current)));
        if (z.current.s < 1.08) return reset();
        clamp();
        paint(180);
        if (e.touches.length === 1) startPan(e.touches[0]);
      } else if (pan && !e.touches.length) {
        // Élan : la page continue un peu sur sa lancée
        if (performance.now() - pan.t < 60 && Math.hypot(pan.vx, pan.vy) > 0.25) {
          z.current.x += pan.vx * 190;
          z.current.y += pan.vy * 190;
          clamp();
          paint(420);
        }
        pan = null;
      }
    };
    b.addEventListener('touchstart', down, { passive: false });
    b.addEventListener('touchmove', move, { passive: false });
    b.addEventListener('touchend', up);
    b.addEventListener('touchcancel', up);
    return () => {
      b.removeEventListener('touchstart', down);
      b.removeEventListener('touchmove', move);
      b.removeEventListener('touchend', up);
      b.removeEventListener('touchcancel', up);
    };
  }, [opts.ready, box, clamp, grab, paint, reset, setWidth]);

  return { zoomed, reset, toggleAt, frame, unzoomed, setWidth };
}
