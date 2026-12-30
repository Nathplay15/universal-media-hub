import { useEffect, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { readableError } from '../direct/http';
import { gtx } from '../lib/translate';
import { setSetting, useSettings, useStore } from '../lib/store';
import { cardKey, keepWord, wordsOf, wordsStore } from '../lib/words';
import { langCode, tr } from '../i18n';
import { Icon } from '../ui/icons';
import { Sheet, SheetItem } from '../ui/Sheet';
import type { Cue } from './subs';

const plain = (t: string) => t.replace(/<[^>]+>/g, '').replace(/\s*\n\s*/g, ' ').trim();

/** Comprendre ce qui vient d'être dit : la phrase traduite, chaque mot à toucher, et les mots à garder */
export function LearnSheet({ item, load, time, spoken, container, onClose, onReplay }: { item: MediaItem; load: () => Promise<Cue[]>; time: number; spoken?: string; container: HTMLElement | null; onClose: () => void; onReplay: (t: number) => void }) {
  const [lines, setLines] = useState<Cue[] | null>(null);
  const [i, setI] = useState(-1);
  const [err, setErr] = useState('');
  const [meaning, setMeaning] = useState<{ text: string; lang: string } | null>(null);
  const [word, setWord] = useState<{ w: string; text?: string } | null>(null);
  const tap = useSettings().tapSubs;
  const kept = useStore(wordsStore);
  useEffect(() => {
    let off = false;
    load().then((c) => {
      if (off) return;
      // Avec un doublage de lignes (karaoké, signes), une seule suffit
      const l = [...c].filter((x) => plain(x.text)).sort((a, b) => a.start - b.start);
      let at = -1;
      for (let n = 0; n < l.length && l[n].start <= time + 0.2; n++) at = n;
      setLines(l);
      setI(Math.max(0, at));
    }).catch((e: Error) => !off && setErr(readableError(e.message)));
    return () => {
      off = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const line = lines?.[i];
  const text = line ? plain(line.text) : '';
  useEffect(() => {
    setMeaning(null);
    setWord(null);
    setErr('');
    if (!text) return;
    let off = false;
    gtx(text, langCode).then((r) => !off && setMeaning({ text: r.out, lang: r.src || spoken || '' }), (e: Error) => !off && setErr(readableError(e.message)));
    return () => {
      off = true;
    };
  }, [text, spoken]);
  const pick = (w: string) => {
    setWord({ w });
    gtx(w, langCode).then((r) => setWord((x) => (x?.w === w ? { w, text: r.out } : x)), (e: Error) => setErr(readableError(e.message)));
  };
  const lang = (meaning?.lang || spoken || '').slice(0, 2);
  const have = !!word && kept.some((c) => cardKey(c) === cardKey({ word: word.w, lang }));
  return (
    <Sheet container={container} onClose={onClose} label={tr("Comprendre cette phrase")}>
      <div className="sheet-title">{tr("Comprendre cette phrase")}</div>
      {!lines && !err ? <div style={{ display: 'grid', placeItems: 'center', padding: 24 }}><div className="spinner" /></div> : !line ? <p className="page-sub">{err || tr("Pas de sous-titres lisibles pour cette vidéo.")}</p> : (
        <div className="learn">
          <div className="learn-line" lang={lang || undefined}>{wordsOf(text, lang).map((w, n) => <button key={`${n}${w}`} className={word?.w === w ? 'on' : ''} onClick={() => pick(w)}>{w}</button>)}</div>
          <p className="learn-tr">{meaning ? (lang === langCode.slice(0, 2) ? tr("Cette phrase est déjà dans ta langue.") : meaning.text) : err || '…'}</p>
          {word && (
            <div className="learn-word">
              <div><b>{word.w}</b><span>{word.text ?? '…'}</span></div>
              <button className="btn btn-sm btn-accent" disabled={!word.text || have} onClick={() => keepWord({ word: word.w, lang, meaning: word.text!, line: text, lineMeaning: meaning?.text, from: item.seriesTitle ?? item.title })}><Icon name={have ? 'check' : 'plus'} size={16} /> {have ? tr("Gardé") : tr("Garder ce mot")}</button>
            </div>
          )}
          <div className="learn-nav">
            <button className="btn btn-sm btn-soft" disabled={i <= 0} onClick={() => setI(i - 1)}><Icon name="chevron-left" size={16} /> {tr("Avant")}</button>
            <button className="btn btn-sm btn-soft" onClick={() => onReplay(line.start)}><Icon name="rotate-ccw" size={16} /> {tr("Réécouter")}</button>
            <button className="btn btn-sm btn-soft" disabled={i >= lines!.length - 1} onClick={() => setI(i + 1)}>{tr("Après")} <Icon name="chevron-right" size={16} /></button>
          </div>
        </div>
      )}
      <SheetItem icon={<Icon name={tap ? 'check' : 'cc'} />} active={tap} label={tr("Toucher les sous-titres pour les comprendre")} onClick={() => setSetting('tapSubs', !tap)} />
    </Sheet>
  );
}
