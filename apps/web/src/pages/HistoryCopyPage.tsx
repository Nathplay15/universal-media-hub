import { useEffect, useRef, useState } from 'react';
import { applyWatched, collectWatched, syncableSources, type Collected, type SyncProgress, type WatchIndex } from '../lib/watchSync';
import { simklConnected, simklPush, simklWatchedIndex } from '../lib/simkl';
import { letterboxdSeen, openLetterboxd, type Letterboxd } from '../lib/letterboxd';
import { traktConnected, traktPullRatings, traktPush, traktSyncDone, traktWatchedIndex } from '../lib/trakt';
import { TopBar } from '../ui/Layout';
import { Icon } from '../ui/icons';
import { tr } from '../i18n';

const TRAKT = 'trakt';
const LETTERBOXD = 'letterboxd';
interface Service { name: string; on: () => boolean; index: () => Promise<WatchIndex>; push: (c: Collected, known: WatchIndex) => Promise<{ movies: number; episodes: number }> }
const SERVICES: Record<string, Service | undefined> = {
  [TRAKT]: { name: 'Trakt', on: traktConnected, index: traktWatchedIndex, push: traktPush },
  simkl: { name: 'Simkl', on: simklConnected, index: simklWatchedIndex, push: simklPush },
};

/** Copie les « vu » d'un endroit à l'autre : Trakt → serveurs, Plex → Jellyfin, serveur → Trakt… */
export default function HistoryCopyPage() {
  const [places, setPlaces] = useState<{ id: string; name: string }[] | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [boxd, setBoxd] = useState<Letterboxd | null>(null);
  const [prog, setProg] = useState<SyncProgress | null>(null);
  const [step, setStep] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const ctrl = useRef<AbortController | null>(null);
  useEffect(() => {
    void syncableSources().then((l) => {
      const all = [...Object.entries(SERVICES).filter(([, x]) => x!.on()).map(([id, x]) => ({ id, name: x!.name })), ...l];
      setPlaces(all);
      setFrom(all.length > 1 ? all[0].id : LETTERBOXD);
      setTo(all[1]?.id ?? all[0]?.id ?? '');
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
      let later = 0;
      const service = SERVICES[to];
      const film = (d: number, total: number) => setProg({ done: d, total });
      const read = async (): Promise<Collected> => {
        if (from === LETTERBOXD) {
          const r = await letterboxdSeen(boxd!, service ? null : to, film, c.signal);
          later = r.later;
          return r.seen;
        }
        if (SERVICES[from]) return { index: await SERVICES[from].index(), movies: [], episodes: [], failed: 0 };
        return collectWatched([from], setProg, c.signal);
      };
      const seen = await read();
      failed = seen.failed;
      if (!c.signal.aborted) {
        setProg(null);
        if (service) {
          setStep(tr("Envoi à {0}…", [service.name]));
          ({ movies, episodes } = await service.push(seen, await service.index()));
        } else {
          setStep(tr("Marquage des titres vus…"));
          const r = await applyWatched(seen.index, [to], setProg, c.signal);
          movies = r.movies;
          episodes = r.episodes;
          failed += r.failed;
        }
      }
      if (from === TRAKT || to === TRAKT) {
        await traktPullRatings().catch(() => {});
        if (!c.signal.aborted) traktSyncDone();
      }
      const done = tr("{0} film(s) et {1} épisode(s) marqués comme vus", [movies, episodes]);
      setMsg({ ok: !failed, text: [c.signal.aborted ? tr("Arrêté.") : '', done, later ? tr("{0} film(s) ajoutés à Ma liste", [later]) : '', failed ? tr("{0} titre(s) refusés par le serveur", [failed]) : ''].filter(Boolean).join(' · ') });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setStep('');
      setProg(null);
      ctrl.current = null;
    }
  };

  const pick = (id: string, label: string, v: string, set: (x: string) => void, extra: { id: string; name: string }[] = []) => (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} className="input" value={v} disabled={!!step} onChange={(e) => set(e.target.value)}>
        {[...(places ?? []), ...extra].map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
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
        ) : !places.length ? (
          <p className="form-msg">{tr("Ajoute d'abord un serveur (Jellyfin, Emby, Plex ou Kodi), ou connecte Trakt ou Simkl dans Réglages → Services.")}</p>
        ) : (
          <div className="form" style={{ padding: 0 }}>
            {pick('hc-from', tr("Depuis"), from, setFrom, [{ id: LETTERBOXD, name: tr("Letterboxd (fichier exporté)") }])}
            {from === LETTERBOXD && (
              <div>
                <label className="btn btn-soft" style={{ cursor: 'pointer', marginBottom: 8 }}>
                  <Icon name="upload" size={18} /> {boxd ? tr("{0} films vus, {1} à voir", [boxd.seen.length, boxd.later.length]) : tr("Choisir le fichier")}
                  <input type="file" accept=".zip,.csv,application/zip,text/csv" multiple hidden onChange={(e) => {
                    const f = [...(e.target.files ?? [])];
                    e.target.value = '';
                    if (f.length) void openLetterboxd(f).then((l) => { setBoxd(l); setMsg(null); }, (x: Error) => setMsg({ ok: false, text: x.message }));
                  }} />
                </label>
                <div className="hint">{tr("Sur letterboxd.com : Settings → Data → Export your data. Tes notes sont reprises, et les films « à voir » présents sur ton serveur vont dans Ma liste. Avec une clé TMDB (Réglages → Services), les titres français sont mieux reconnus.")}</div>
              </div>
            )}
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
              <button className="btn btn-primary" disabled={!from || !to || from === to || (from === LETTERBOXD && !boxd)} onClick={() => void run()}><Icon name="check" size={18} /> {tr("Copier")}</button>
            )}
            {msg && <p className={`form-msg ${msg.ok ? 'ok' : 'err'}`} role="status">{msg.text}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
