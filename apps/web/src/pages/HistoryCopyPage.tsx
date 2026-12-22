import { useEffect, useRef, useState } from 'react';
import { applyWatched, collectWatched, syncableSources, type SyncProgress } from '../lib/watchSync';
import { traktConnected, traktPullRatings, traktPush, traktSyncDone, traktWatchedIndex } from '../lib/trakt';
import { TopBar } from '../ui/Layout';
import { Icon } from '../ui/icons';
import { tr } from '../i18n';

const TRAKT = 'trakt';

/** Copie les « vu » d'un endroit à l'autre : Trakt → serveurs, Plex → Jellyfin, serveur → Trakt… */
export default function HistoryCopyPage() {
  const [places, setPlaces] = useState<{ id: string; name: string }[] | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [prog, setProg] = useState<SyncProgress | null>(null);
  const [step, setStep] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const ctrl = useRef<AbortController | null>(null);
  useEffect(() => {
    void syncableSources().then((l) => {
      const all = [...(traktConnected() ? [{ id: TRAKT, name: 'Trakt' }] : []), ...l];
      setPlaces(all);
      setFrom(all[0]?.id ?? '');
      setTo(all[1]?.id ?? '');
    });
    return () => ctrl.current?.abort();
  }, []);

  const run = async () => {
    const c = new AbortController();
    ctrl.current = c;
    setMsg(null);
    setProg(null);
    setStep(tr("Lecture de ce qui est vu…"));
    try {
      let movies = 0;
      let episodes = 0;
      let failed = 0;
      if (to === TRAKT) {
        const seen = await collectWatched([from], setProg, c.signal);
        failed = seen.failed;
        if (!c.signal.aborted) {
          setStep(tr("Envoi à Trakt…"));
          ({ movies, episodes } = await traktPush(seen, await traktWatchedIndex()));
        }
      } else {
        const got = from === TRAKT ? { index: await traktWatchedIndex(), failed: 0 } : await collectWatched([from], setProg, c.signal);
        if (!c.signal.aborted) {
          setProg(null);
          setStep(tr("Marquage des titres vus…"));
          const r = await applyWatched(got.index, [to], setProg, c.signal);
          movies = r.movies;
          episodes = r.episodes;
          failed = r.failed + got.failed;
        }
      }
      if (from === TRAKT || to === TRAKT) {
        await traktPullRatings().catch(() => {});
        if (!c.signal.aborted) traktSyncDone();
      }
      const done = tr("{0} film(s) et {1} épisode(s) marqués comme vus", [movies, episodes]);
      setMsg({ ok: !failed, text: [c.signal.aborted ? tr("Arrêté.") : '', done, failed ? tr("{0} titre(s) refusés par le serveur", [failed]) : ''].filter(Boolean).join(' · ') });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setStep('');
      setProg(null);
      ctrl.current = null;
    }
  };

  const pick = (id: string, label: string, v: string, set: (x: string) => void) => (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} className="input" value={v} disabled={!!step} onChange={(e) => set(e.target.value)}>
        {places?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
    </div>
  );

  return (
    <div className="page">
      <TopBar back title={tr("Copier l'historique")} />
      <div className="page-head">
        <h1 className="page-title">{tr("Copier l'historique")}</h1>
        <p className="page-sub">{tr("Marque comme vus, à l'arrivée, les films et épisodes déjà vus au départ. Rien n'est jamais remis en « non vu », et tu peux relancer sans risque de doublon.")}</p>
      </div>
      <div style={{ padding: '12px var(--pad) 40px' }}>
        {!places ? (
          <div className="center" style={{ padding: 40 }}><div className="spinner" /></div>
        ) : places.length < 2 ? (
          <p className="form-msg">{tr("Il faut deux endroits : deux serveurs (Jellyfin, Emby, Plex, Kodi), ou un serveur et Trakt (Réglages → Services).")}</p>
        ) : (
          <div className="form" style={{ padding: 0 }}>
            {pick('hc-from', tr("Depuis"), from, setFrom)}
            {pick('hc-to', tr("Vers"), to, setTo)}
            {step ? (
              <>
                <div className="hc-prog" role="status">
                  <div className="hc-line"><span>{step}</span>{prog?.total ? <span>{prog.done} / {prog.total}</span> : null}</div>
                  <div className="hc-bar"><i style={{ width: prog?.total ? `${(prog.done / prog.total) * 100}%` : '8%' }} /></div>
                  <div className="hc-title">{prog?.label ?? ' '}</div>
                </div>
                <button className="btn btn-soft" onClick={() => ctrl.current?.abort()}><Icon name="x" size={18} /> {tr("Arrêter")}</button>
              </>
            ) : (
              <button className="btn btn-primary" disabled={!from || !to || from === to} onClick={() => void run()}><Icon name="check" size={18} /> {tr("Copier")}</button>
            )}
            {msg && <p className={`form-msg ${msg.ok ? 'ok' : 'err'}`} role="status">{msg.text}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
