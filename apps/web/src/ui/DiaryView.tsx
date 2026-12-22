import { useMemo, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { decorate } from '../direct/engine';
import { historyStore, useStore } from '../lib/store';
import { ratingsStore } from '../lib/ratings';
import { diary, notesStore } from '../lib/notes';
import { epCode } from '../lib/format';
import { navigate, routes } from '../lib/router';
import { Empty } from './Empty';
import { Icon } from './icons';
import { Img } from './Img';
import { NoteSheet } from './NoteEditor';
import { locale, tr } from '../i18n';

const PAGE = 60;

/** Journal : jour par jour, ce qui a été vu, la note donnée et l'avis écrit */
export function DiaryView() {
  const h = useStore(historyStore);
  const n = useStore(notesStore);
  const r = useStore(ratingsStore);
  const days = useMemo(() => diary(h, n, r), [h, n, r]);
  const [max, setMax] = useState(PAGE);
  const [edit, setEdit] = useState<MediaItem | null>(null);
  if (!days.length) return <Empty icon="book-open" title={tr("Journal vide")} text={tr("Chaque film ou épisode terminé s'inscrit ici tout seul. Tu peux y ajouter une note et ton avis.")} />;
  let month = '';
  return (
    <div className="diary">
      {days.slice(0, max).map((d) => {
        const date = new Date(`${d.day}T12:00:00`);
        const m = date.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
        const head = m !== month;
        month = m;
        return (
          <div key={d.day}>
            {head && <h3 className="diary-month">{m}</h3>}
            <div className="diary-day">
              <div className="diary-date"><b>{date.getDate()}</b><small>{date.toLocaleDateString(locale, { weekday: 'short' })}</small></div>
              <div className="diary-items">
                {d.entries.map((e) => (
                  <div key={e.item.id} className="diary-entry">
                    <button className="diary-main" onClick={() => navigate(routes.item(e.item.type === 'episode' && e.count > 1 && e.item.seriesId ? e.item.seriesId : e.item.id))}>
                      <span className="diary-art"><Img src={decorate(e.item).poster ?? e.item.thumb} fallback={<Icon name="film" size={18} />} /></span>
                      <span className="diary-text">
                        <b>{e.item.seriesTitle ?? e.item.title}</b>
                        <small>{[e.item.type === 'episode' ? (e.count > 1 ? tr("{0} épisodes", [e.count]) : `${epCode(e.item)} · ${e.item.title}`) : e.item.year, e.rating ? `★ ${e.rating}/10` : ''].filter(Boolean).join(' · ')}</small>
                        {e.note && <em>{e.note}</em>}
                      </span>
                    </button>
                    <button className="icon-btn" onClick={() => setEdit(e.item)} aria-label={tr("Mon avis")}><Icon name={e.note ? 'bookmark-fill' : 'plus'} size={18} /></button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      })}
      {days.length > max && <div className="center" style={{ padding: 16 }}><button className="btn btn-soft" onClick={() => setMax(max + PAGE)}>{tr("Voir plus")}</button></div>}
      {edit && <NoteSheet it={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}
