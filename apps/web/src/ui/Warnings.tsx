import { useEffect, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { dogEnabled, warnings, type Warning } from '../lib/dogdie';
import { tr } from '../i18n';

/** Avertissements de contenu (Does the Dog Die). Repliés : certains révèlent l'histoire. */
export function Warnings({ it }: { it: MediaItem }) {
  const [list, setList] = useState<Warning[] | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let off = false;
    setList(null);
    setOpen(false);
    if (dogEnabled()) void warnings(it).then((l) => !off && setList(l)).catch(() => {});
    return () => {
      off = true;
    };
  }, [it.id, it.extra?.imdbId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!list) return null;
  return (
    <div className="warnings">
      <h3>{tr("Avertissements de contenu")}</h3>
      {!list.length ? (
        <p className="muted">{tr("Rien de signalé pour ce titre.")}</p>
      ) : open ? (
        <div className="warn-tags">{list.map((w) => <span key={w.name} className="tag">{w.name} <small>{Math.round((w.yes / (w.yes + w.no)) * 100)} %</small></span>)}</div>
      ) : (
        <button className="btn btn-soft btn-sm" onClick={() => setOpen(true)}>{tr("Voir {0} avertissements (peut révéler l'histoire)", [list.length])}</button>
      )}
      <div className="seerr-note">{tr("Votes de la communauté doesthedogdie.com")}</div>
    </div>
  );
}
