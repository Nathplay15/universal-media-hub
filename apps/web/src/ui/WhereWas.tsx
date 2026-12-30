import { useEffect, useState } from 'react';
import type { MediaItem, StreamInfo } from '@umh/types';
import { before, lastScene, pointOf } from '../lib/whereWas';
import type { Cue } from '../player/subs';
import { TrickThumb } from '../player/TrickThumb';
import { playItem } from '../lib/actions';
import { epCode, fmtClock, relDate } from '../lib/format';
import { Sheet, SheetItem } from './Sheet';
import { Icon } from './icons';
import { toast } from './toast';
import { tr } from '../i18n';

/** Film commencé, ou série dont des épisodes sont déjà vus */
export function WhereWasButton({ it, seasons = [], episodes = [] }: { it: MediaItem; seasons?: MediaItem[]; episodes?: MediaItem[] }) {
  const [open, setOpen] = useState(false);
  const started = pointOf(it).at > 0;
  const some = it.type === 'episode' && ((it.episodeNumber ?? 1) > 1 || (it.seasonNumber ?? 1) > 1) && (episodes.some((e) => e.watched) || seasons.some((s) => s.watched));
  if (!started && !some) return null;
  return (
    <div style={{ padding: '2px var(--pad) 12px' }}>
      <button className="btn btn-soft btn-sm" onClick={() => setOpen(true)}><Icon name="history" size={16} /> {tr("Où j'en étais ?")}</button>
      {open && <WhereSheet it={it} seasons={seasons} episodes={episodes} onClose={() => setOpen(false)} />}
    </div>
  );
}

function WhereSheet({ it, seasons, episodes, onClose }: { it: MediaItem; seasons: MediaItem[]; episodes: MediaItem[]; onClose: () => void }) {
  const [p] = useState(() => pointOf(it));
  const [eps, setEps] = useState<MediaItem[] | null>(it.type === 'episode' ? null : []);
  const [lines, setLines] = useState<Cue[] | null>(p.at ? null : []);
  const [tp, setTp] = useState<StreamInfo['trickplay']>();
  const [reveal, setReveal] = useState(false);
  useEffect(() => {
    let off = false;
    if (it.type === 'episode') void before(it, seasons, episodes).then((l) => !off && setEps(l));
    if (p.at) void lastScene(p).then((s) => {
      if (off) return;
      setTp(s.trickplay);
      return s.lines.then((l) => !off && setLines(l));
    }).catch(() => !off && setLines([]));
    return () => {
      off = true;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const told = eps?.filter((e) => e.overview) ?? [];
  return (
    <Sheet onClose={onClose} label={tr("Où j'en étais ?")}>
      <div className="sheet-title">{tr("Où j'en étais ?")}</div>
      <div className="recap-list">
        {eps === null && <div className="center" style={{ padding: 16 }}><div className="spinner sm" /></div>}
        {told.map((e) => <section key={e.id}><h4>{epCode(e)} · {e.title}</h4><p>{e.overview}</p></section>)}
        {p.at > 0 && (
          <section>
            <h4>{it.type === 'episode' ? `${epCode(it)} · ` : ''}{tr("Arrêté à {0}", [fmtClock(p.at)])}{p.when ? ` · ${relDate(p.when)}` : ''}</h4>
            {tp && <div className="where-shots">{[60, 25, 2].filter((d) => p.at > d).map((d) => <TrickThumb key={d} tp={tp} t={p.at - d} />)}</div>}
            {lines === null && <p className="muted"><span className="spinner sm" style={{ display: 'inline-block', verticalAlign: 'middle' }} /> {tr("Lecture des dernières répliques…")}</p>}
            {lines?.map((l) => <p key={l.start} className="where-line">{l.text.replace(/<[^>]+>/g, '').replace(/\s*\n\s*/g, ' ')}</p>)}
            {lines?.length === 0 && !tp && <p className="muted">{tr("Ni sous-titres ni images pour ce titre : les dernières répliques ne peuvent pas être montrées.")}</p>}
          </section>
        )}
        {!p.at && eps !== null && !told.length && <p className="muted">{tr("Pas de résumé pour les épisodes déjà vus.")}</p>}
        {it.overview && (reveal
          ? <section><h4>{it.title}</h4><p>{it.overview}</p></section>
          : <button className="btn btn-soft btn-sm" style={{ margin: '4px 0 12px' }} onClick={() => setReveal(true)}><Icon name="eye" size={16} /> {it.type === 'episode' ? tr("Montrer le résumé de cet épisode (peut révéler la suite)") : tr("Montrer le résumé (peut révéler la suite)")}</button>)}
      </div>
      <SheetItem icon={<Icon name="play" />} label={p.at ? tr("Reprendre à {0}", [fmtClock(p.at)]) : tr("Lire {0}", [epCode(it) || it.title])} onClick={() => {
        onClose();
        void Promise.resolve(playItem(it, episodes.length ? episodes : undefined)).catch((e: Error) => toast(e.message, 'err'));
      }} />
    </Sheet>
  );
}
