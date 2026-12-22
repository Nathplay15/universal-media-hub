import { useMemo } from 'react';
import { momentsOf, momentsStore, removeMoment, shareMoment } from '../lib/moments';
import { useStore } from '../lib/store';
import { fmtClock } from '../lib/format';
import { navigate, routes } from '../lib/router';
import { Icon } from './icons';
import { toast } from './toast';
import { tr } from '../i18n';

/** Moments gardés dans ce film ou cet épisode : un appui relance la lecture à cet instant */
export function MomentsRow({ refId }: { refId: string }) {
  const all = useStore(momentsStore);
  const list = useMemo(() => momentsOf(refId, all), [all, refId]);
  if (!list.length) return null;
  return (
    <section className="moments">
      <div className="moments-h"><Icon name="bookmark-fill" size={16} /> {tr("Mes moments")}</div>
      <div className="chip-row">
        {list.map((m) => (
          <span key={m.id} className="moment-chip">
            <button className="chip" onClick={() => navigate(routes.play(m.ref, `&start=${m.t}`))} aria-label={tr("Reprendre à {0}", [fmtClock(m.t)])}>
              <Icon name="play" size={13} /> {fmtClock(m.t)}
            </button>
            <button className="moment-x" aria-label={tr("Partager")} onClick={() => void shareMoment(m).then((r) => r === 'copied' && toast(tr("Copié"), 'ok'))}><Icon name="share" size={14} /></button>
            <button className="moment-x" aria-label={tr("Supprimer")} onClick={() => removeMoment(m.id)}><Icon name="x" size={14} /></button>
          </span>
        ))}
      </div>
    </section>
  );
}
