import { useEffect, useMemo, useRef, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { readableError } from '../direct/http';
import { fmtClock } from '../lib/format';
import { saveText } from '../lib/saveText';
import { useStore } from '../lib/store';
import { dropText, feedText, savedText, stopWriting, writeText, writingStore, type Transcript } from '../lib/transcript';
import { langCode, tr } from '../i18n';
import { Icon } from '../ui/icons';
import { Sheet } from '../ui/Sheet';
import { findLines } from './dialogue';
import { earReady } from './listen';
import { ListenSheet } from './ListenSheet';

/** Le texte d'un podcast : suivre, chercher un mot, y sauter */
export function TranscriptSheet({ item, time, onSeek, onClose }: { item: MediaItem; time: number; onSeek: (t: number) => void; onClose: () => void }) {
  const [t, setT] = useState<Transcript | null | undefined>(undefined);
  const [q, setQ] = useState('');
  const [ask, setAsk] = useState(false);
  const [err, setErr] = useState('');
  const job = useStore(writingStore);
  const mine = job?.id === item.id ? job : null;
  const box = useRef<HTMLDivElement>(null);
  const over = !mine;
  useEffect(() => {
    let off = false;
    void savedText(item.id).then((x) => x ?? feedText(item)).then((x) => !off && setT(x ?? null), (e: Error) => { if (!off) { setErr(readableError(e.message)); setT(null); } });
    return () => {
      off = true;
    };
  }, [item, over]);
  const cues = mine?.cues ?? t?.cues ?? [];
  const found = useMemo(() => (q.trim().length > 1 ? findLines(cues, q, 200) : null), [cues, q]);
  const at = cues.reduce((n, c, i) => (c.start <= time + 0.3 ? i : n), -1);
  const ready = cues.length > 0;
  useEffect(() => {
    // Une seule fois : ensuite, on lit où on veut
    box.current?.querySelector('.on')?.scrollIntoView({ block: 'center' });
  }, [ready]);
  if (ask) return <ListenSheet spoken={langCode} onClose={() => setAsk(false)} onPick={(v) => { setAsk(false); void writeText(item, v, t ?? undefined); }} />;
  const rows = found ?? cues.map((c) => ({ start: c.start, text: c.text.replace(/<[^>]+>/g, '').replace(/\n/g, ' ') }));
  const pct = mine?.total ? Math.min(99, Math.floor((mine.upTo / mine.total) * 100)) : null;
  const all = () => saveText(`${item.title.replace(/[\\/:*?"<>|]/g, ' ').slice(0, 80)}.txt`, cues.map((c) => `[${fmtClock(c.start)}] ${c.text.replace(/\n/g, ' ')}`).join('\n'), 'text/plain', tr("Texte enregistré dans Téléchargements › MediaHub"));
  return (
    <Sheet onClose={onClose} label={tr("Texte de l'épisode")} wide>
      <div className="sheet-title">{tr("Texte de l'épisode")}</div>
      {(mine?.error || err) && <div className="form-msg err" style={{ margin: '6px 18px 12px' }}>{mine?.error ?? err}</div>}
      {mine && !mine.error && <div style={{ padding: '6px 18px 12px' }}><div className="found-row muted"><div className="spinner sm" /><span style={{ flex: 1 }}>{tr("Écriture en cours")}{pct !== null ? ` · ${pct} %` : ''}</span><button className="btn btn-sm btn-soft" onClick={stopWriting}>{tr("Arrêter")}</button></div></div>}
      {t === undefined && !mine ? <div style={{ display: 'grid', placeItems: 'center', padding: 24 }}><div className="spinner" /></div> : (
        <>
          {(!mine || mine.error) && (!ready || t?.upTo !== undefined) && (
            <div style={{ padding: '4px 20px 14px' }}>
              {!ready && <p className="page-sub" style={{ padding: 0, margin: '0 0 12px' }}>{tr("L'appareil écoute l'épisode en avance et l'écrit. Tu peux continuer à écouter pendant ce temps.")}</p>}
              {earReady() ? <button className="btn btn-accent" onClick={() => setAsk(true)}><Icon name="mic" size={18} /> {ready ? tr("Continuer l'écriture") : tr("Écrire cet épisode")}</button> : <p className="form-msg err">{tr("Disponible dans l'application Android.")}</p>}
            </div>
          )}
          {ready && (
            <>
              <div className="form" style={{ paddingTop: 0 }}><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Chercher un mot dans l'épisode")} aria-label={tr("Chercher un mot dans l'épisode")} /></div>
              <div ref={box} className="said-list">
                {found && !found.length && <p className="page-sub">{tr("Personne ne dit ça dans cet épisode.")}</p>}
                {rows.map((r, i) => <button key={`${r.start}${i}`} className={!found && i === at ? 'on' : ''} onClick={() => onSeek(Math.max(0, r.start - 0.3))}><small>{fmtClock(r.start)}</small><span>{r.text}</span></button>)}
              </div>
              {!mine && <div style={{ padding: '12px 20px 20px', display: 'flex', gap: 10 }}><button className="btn btn-sm btn-soft" onClick={() => void all()}><Icon name="download" size={16} /> {tr("Enregistrer le texte")}</button><button className="btn btn-sm btn-soft" onClick={() => void dropText(item.id).then(() => setT(null))}><Icon name="trash" size={16} /> {tr("Effacer")}</button></div>}
            </>
          )}
        </>
      )}
    </Sheet>
  );
}
