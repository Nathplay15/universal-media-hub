import { useRef, type ReactNode } from 'react';
import type { MediaItem } from '@umh/types';
import { Card, type CardShape } from './Card';
import { Icon } from './icons';
import { tr } from '../i18n';

export function Section({ title, sub, more, children, arrows, moreCard }: { title: ReactNode; sub?: ReactNode; more?: { label?: string; onClick: () => void }; children: ReactNode; arrows?: (dir: number) => void; /** « Tout voir » est aussi la dernière carte de la rangée (télé) */ moreCard?: boolean }) {
  return (
    <section className={`section ${moreCard ? 'has-more' : ''}`}>
      <div className="section-head">
        <h2 className="section-title"><span>{title}</span></h2>
        {sub && <span className="section-sub">{sub}</span>}
        {arrows && (
          <div className="row-arrows">
            <button onClick={() => arrows(-1)} aria-label={tr("Précédent")}><Icon name="chevron-left" size={18} /></button>
            <button onClick={() => arrows(1)} aria-label={tr("Suivant")}><Icon name="chevron-right" size={18} /></button>
          </div>
        )}
        {more && (
          <button className="section-more" onClick={more.onClick}>
            {more.label ?? tr("Tout voir")} <Icon name="chevron-right" size={16} />
          </button>
        )}
      </div>
      {children}
    </section>
  );
}

export function Row({ title, items, shape, more, sub }: { title: ReactNode; items: MediaItem[]; shape?: CardShape; more?: { label?: string; onClick: () => void }; sub?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  if (!items.length) return null;
  const scroll = (d: number) => ref.current?.scrollBy({ left: d * ref.current.clientWidth * 0.85, behavior: 'smooth' });
  return (
    <Section title={title} more={more} sub={sub} arrows={scroll} moreCard={!!more}>
      <div className="row-scroll" ref={ref}>
        {items.map((it) => (
          <Card key={it.id} it={it} shape={shape} />
        ))}
        {more && <MoreCard label={more.label} onClick={more.onClick} />}
      </div>
    </Section>
  );
}

/** Fin de rangée sur la télé : « Tout voir » s'atteint avec la flèche droite */
export function MoreCard({ label, onClick }: { label?: string; onClick: () => void }) {
  return (
    <button className="row-more" onClick={onClick}>
      <Icon name="chevron-right" size={26} />
      {label ?? tr("Tout voir")}
    </button>
  );
}
