import { useState } from 'react';
import type { MediaItem } from '@umh/types';
import { useStore } from '../lib/store';
import { rate, ratingOf, ratingsStore } from '../lib/ratings';
import { haptic } from '../lib/theme';
import { Icon } from './icons';
import { Sheet } from './Sheet';
import { toast } from './toast';
import { tr } from '../i18n';

/** « Ma note » sur 10, à côté des autres actions de la fiche ; envoyée à Trakt si la synchronisation est active */
export function MyRating({ it }: { it: MediaItem }) {
  const [open, setOpen] = useState(false);
  const n = ratingOf(useStore(ratingsStore), it);
  const set = (v: number) => {
    haptic(12);
    setOpen(false);
    rate(it, v).catch((e: Error) => toast(tr("Enregistré localement ({0})", [e.message]), 'info'));
  };
  return (
    <div className={`action-col ${n ? 'on' : ''}`}>
      <button className="icon-btn" onClick={() => setOpen(true)} aria-label={n ? tr("Ma note : {0} sur 10", [n]) : tr("Noter")}>
        {n ? <b style={{ fontSize: '1.05rem' }}>{n}</b> : <Icon name="star" size={20} />}
      </button>
      {n ? tr("Ma note") : tr("Noter")}
      {open && (
        <Sheet onClose={() => setOpen(false)} label={tr("Ma note")}>
          <div className="sheet-title">{it.title}</div>
          <div className="rate-grid">
            {Array.from({ length: 10 }, (_, i) => i + 1).map((v) => (
              <button key={v} className={v === n ? 'on' : ''} aria-pressed={v === n} onClick={() => set(v)}>{v}</button>
            ))}
          </div>
          {n > 0 && <button className="btn btn-soft" style={{ margin: '4px 16px 16px' }} onClick={() => set(0)}><Icon name="trash" size={16} /> {tr("Retirer ma note")}</button>}
        </Sheet>
      )}
    </div>
  );
}
