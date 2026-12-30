import { useEffect, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { splitRef } from '@umh/types';
import { tvGuide } from '../direct/engine';
import { dropRecording, record, recorderStore, recordingError, recordingOf, recordsHere, refreshRecordings } from '../lib/recorder';
import { forgetShow, showRulesStore } from '../lib/showRecorder';
import { forgetWord, wordsStore } from '../lib/keywords';
import { fmtBytes } from '../lib/downloads';
import { useStore } from '../lib/store';
import { Icon } from './icons';
import { Sheet, SheetItem } from './Sheet';
import { toast } from './toast';
import { tr, locale } from '../i18n';

const clock = (t: number) => new Date(t).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
const day = (t: number) => new Date(t).toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' });
const fail = (e: Error) => toast(e.message, 'err');

/** Vrai si cette chaîne peut être enregistrée sur l'appareil */
export function useRecordsHere(ref: string): boolean {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    let alive = true;
    void recordsHere(ref).then((v) => alive && setOk(v));
    return () => {
      alive = false;
    };
  }, [ref]);
  return ok;
}

/** Enregistrements programmés, en cours ou manqués (page Téléchargements) */
export function DeviceRecordings() {
  const list = useStore(recorderStore, (s) => s.list);
  const running = list.some((r) => r.state === 'running' || r.start < Date.now());
  useEffect(() => {
    void refreshRecordings().catch(() => {});
    if (!running) return;
    const t = window.setInterval(() => void refreshRecordings().catch(() => {}), 3000);
    return () => window.clearInterval(t);
  }, [running]);
  const rules = useStore(showRulesStore);
  const words = useStore(wordsStore);
  if (!list.length && !rules.length && !words.length) return null;
  return (
    <section className="section">
      <h2 className="section-title" style={{ padding: '0 var(--pad)' }}>{tr("Enregistrements TV")}</h2>
      {[...list].sort((a, b) => a.start - b.start).map((r) => (
        <div key={r.id} className="list-item">
          {r.state === 'failed' ? <span style={{ marginLeft: 'calc(var(--pad) - 4px)' }}><Icon name="alert" size={22} /></span> : <span className={r.state === 'running' ? 'rec-dot big' : 'rec-dot big idle'} style={{ flex: 'none', margin: '0 4px 0 var(--pad)' }} />}
          <div className="list-body">
            <div className="list-title">{r.title}</div>
            <div className="list-sub">{r.channel} · {day(r.from)} · {clock(r.start)} – {clock(r.stop)}</div>
            <div className="list-sub" style={r.state === 'failed' ? { color: 'var(--danger, #ff5a5f)' } : undefined}>
              {r.state === 'failed' ? recordingError(r.error) : r.state === 'running' ? tr("En cours · {0}", [fmtBytes(r.bytes)]) : tr("Programmé")}
            </div>
          </div>
          <button className="icon-btn" onClick={() => void dropRecording(r).catch(fail)} aria-label={r.state === 'running' ? tr("Arrêter l'enregistrement") : r.state === 'planned' ? tr("Annuler l'enregistrement") : tr("Supprimer")}>
            <Icon name={r.state === 'failed' ? 'trash' : r.state === 'running' ? 'check' : 'x'} size={19} />
          </button>
        </div>
      ))}
      {rules.map((r) => (
        <div key={`${r.channel.id}${r.title}`} className="list-item">
          <span style={{ marginLeft: 'calc(var(--pad) - 4px)' }}><Icon name="layers" size={22} /></span>
          <div className="list-body">
            <div className="list-title">{r.title}</div>
            <div className="list-sub">{r.channel.title} · {tr("Toute la série")}</div>
          </div>
          <button className="icon-btn" onClick={() => forgetShow(r)} aria-label={tr("Ne plus enregistrer la série")}><Icon name="x" size={19} /></button>
        </div>
      ))}
      {words.map((r) => (
        <div key={r.word} className="list-item">
          <span style={{ marginLeft: 'calc(var(--pad) - 4px)' }}><Icon name="search" size={22} /></span>
          <div className="list-body">
            <div className="list-title">{r.word}</div>
            <div className="list-sub">{tr("Mot-clé · toutes les chaînes")}</div>
          </div>
          <button className="icon-btn" onClick={() => forgetWord(r.word)} aria-label={tr("Ne plus enregistrer {0}", [r.word])}><Icon name="x" size={19} /></button>
        </div>
      ))}
    </section>
  );
}

/** Depuis une chaîne : jusqu'à la fin du programme, ou une durée */
export function RecordSheet({ ch, onClose, container }: { ch: MediaItem; onClose: () => void; container?: HTMLElement | null }) {
  const running = useStore(recorderStore, (s) => recordingOf(s.list, ch.id));
  const [now, setNow] = useState<{ title: string; stop: number; desc?: string } | null>(null);
  useEffect(() => {
    const t = Date.now();
    tvGuide(splitRef(ch.id).instanceId, [ch.id], t, t + 60_000)
      .then((g) => {
        const p = g[ch.id]?.find((x) => x.start <= t && x.stop > t);
        if (p) setNow(p);
      })
      .catch(() => {});
  }, [ch.id]);
  const go = (to: number, title: string, desc?: string, margins = false) => {
    onClose();
    const t = Date.now();
    void record(ch, { title, from: t, to: to + (margins ? 5 * 60_000 : 0), desc }).catch(fail);
  };
  return (
    <Sheet container={container} onClose={onClose} label={tr("Enregistrer")}>
      <div className="sheet-title">{tr("Enregistrer sur cet appareil")}</div>
      {running ? (
        <SheetItem icon={<Icon name="x" />} danger label={tr("Arrêter l'enregistrement")} right={fmtBytes(running.bytes)} onClick={() => { onClose(); void dropRecording(running).then(() => toast(tr("Enregistrement gardé dans Téléchargements"), 'ok')).catch(fail); }} />
      ) : (
        <>
          {now && <SheetItem icon={<span className="rec-dot big" />} label={tr("Jusqu'à la fin : {0}", [now.title])} right={clock(now.stop)} onClick={() => go(now.stop, now.title, now.desc, true)} />}
          {[30, 60, 120, 180].map((m) => (
            <SheetItem key={m} icon={<Icon name="timer" />} label={m < 60 ? tr("{0} minutes", [m]) : tr("{0} h", [m / 60])} right={clock(Date.now() + m * 60_000)} onClick={() => go(Date.now() + m * 60_000, now?.title ?? ch.title, now?.desc)} />
          ))}
        </>
      )}
      <p className="muted cast-note">{tr("Beaucoup d'abonnements n'acceptent qu'une connexion à la fois : si l'image se coupe, laisse l'enregistrement tourner seul. Compte 2 à 4 Go par heure en HD.")}</p>
    </Sheet>
  );
}
