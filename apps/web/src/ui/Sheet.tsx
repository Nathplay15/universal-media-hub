import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useBackClose } from '../lib/backClose';

export function Sheet({ onClose, children, wide, label, container, over }: { onClose: () => void; children: ReactNode; wide?: boolean; label?: string; container?: HTMLElement | null; /** Par-dessus la liseuse et les lecteurs plein écran */ over?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const opener = useRef(document.activeElement as HTMLElement | null);
  const start = useRef<{ y: number; t: number } | null>(null);
  useBackClose(true, onClose);
  // Télécommande : à la fermeture, on revient sur le bouton qui a ouvert la fenêtre
  useEffect(() => {
    const from = opener.current;
    return () => {
      window.setTimeout(() => {
        const cur = document.activeElement;
        if (document.body.classList.contains('tv-nav') && from?.isConnected && (!cur || cur === document.body)) from.focus({ preventScroll: true });
      }, 0);
    };
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'GoBack' || e.key === 'BrowserBack') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    const first = ref.current?.querySelector<HTMLElement>('button, input, select, [tabindex]');
    first?.focus({ preventScroll: true });
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  return createPortal(
    <>
      <div className={`scrim ${over ? 'over' : ''}`} onClick={onClose} />
      <div
        ref={ref}
        className={`sheet ${wide ? 'wide' : ''} ${over ? 'over' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        onTouchStart={(e) => {
          if ((ref.current?.scrollTop ?? 0) <= 0) start.current = { y: e.touches[0].clientY, t: Date.now() };
        }}
        onTouchMove={(e) => {
          if (!start.current || !ref.current) return;
          const dy = e.touches[0].clientY - start.current.y;
          if (dy > 0) ref.current.style.transform = `translateY(${dy}px)`;
        }}
        onTouchEnd={(e) => {
          if (!start.current || !ref.current) return;
          const dy = e.changedTouches[0].clientY - start.current.y;
          const fast = dy > 40 && Date.now() - start.current.t < 250;
          ref.current.style.transform = '';
          start.current = null;
          if (dy > 120 || fast) onClose();
        }}
      >
        <div className="sheet-grip" />
        {children}
      </div>
    </>,
    container ?? document.body,
  );
}

export function SheetItem({ icon, label, right, onClick, active, danger }: { icon?: ReactNode; label: ReactNode; right?: ReactNode; onClick?: () => void; active?: boolean; danger?: boolean }) {
  return (
    <button className={`sheet-item ${active ? 'active' : ''} ${danger ? 'danger' : ''}`} onClick={onClick}>
      {icon}
      <span>{label}</span>
      {right !== undefined && <span className="r">{right}</span>}
    </button>
  );
}
