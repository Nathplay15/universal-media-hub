import { useEffect, useMemo, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { getChildren, getItem } from '../direct/engine';
import { canMarathon, marathonDraft, marathonPath, marathonStore, mealSpot, planOf, takeBreak, toTitle, type Marathon, type MarathonTitle } from '../lib/marathon';
import { marathonReminder } from '../lib/reminders';
import { navigate, routes } from '../lib/router';
import { useStore, watchedStore } from '../lib/store';
import { fmtDuration } from '../lib/format';
import { locale, tr } from '../i18n';
import { Empty } from '../ui/Empty';
import { Icon } from '../ui/icons';
import { Img } from '../ui/Img';
import { TopBar } from '../ui/Layout';
import { toast } from '../ui/toast';

const clock = (t: number) => new Date(t).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });

/** Un marathon : préparer (heures, pauses), puis enchaîner. `next` : titre qui vient de finir */
export default function MarathonPage({ refId, next }: { refId?: string; next?: string }) {
  const run = useStore(marathonStore);
  useEffect(() => {
    if (!next) return;
    takeBreak(next);
    // Le titre fini ne doit pas relancer la pause quand on revient ici
    navigate('/marathon', true);
  }, [next]);
  if (next) return null;
  // Venu d'une saga ou d'une sélection : préparer un nouveau marathon, même si un autre attendait
  if (run && !refId && !marathonDraft.list.length) return <Running m={run} />;
  return <Prepare refId={refId} />;
}

function Prepare({ refId }: { refId?: string }) {
  const [all, setAll] = useState<MediaItem[] | null>(refId ? null : marathonDraft.list);
  const [title, setTitle] = useState(marathonDraft.title);
  const [fresh, setFresh] = useState(true);
  const [gap, setGap] = useState(10);
  const [meal, setMeal] = useState(45);
  const [at, setAt] = useState('');
  const [off, setOff] = useState<Set<string>>(new Set());
  const watched = useStore(watchedStore);
  useEffect(() => {
    if (!refId) return () => { marathonDraft.list = []; };
    let gone = false;
    void (async () => {
      const [it, kids] = await Promise.all([getItem(refId).catch(() => null), getChildren(refId)]);
      if (gone) return;
      const l = kids.filter(canMarathon);
      if (it?.type === 'collection') l.sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999));
      setAll(l);
      setTitle(it?.type === 'season' && it.seriesTitle ? `${it.seriesTitle} · ${it.title}` : it?.title ?? '');
    })().catch(() => !gone && setAll([]));
    return () => {
      gone = true;
    };
  }, [refId]);
  const seen = (x: MediaItem) => watched[x.id] ?? x.watched ?? false;
  const unseen = (all ?? []).filter((x) => !seen(x));
  const list = useMemo<MarathonTitle[]>(() => (fresh && unseen.length ? unseen : all ?? []).filter((x) => !off.has(x.id)).map(toTitle), [all, fresh, off, watched]); // eslint-disable-line react-hooks/exhaustive-deps
  const start = useMemo(() => {
    const now = new Date();
    const [h, m] = at.split(':').map(Number);
    if (!at || Number.isNaN(h)) return now.getTime();
    now.setHours(h, m || 0, 0, 0);
    // Une heure déjà passée : demain
    return now.getTime() < Date.now() - 60_000 ? now.getTime() + 86400_000 : now.getTime();
  }, [at]);
  const spot = meal ? mealSpot(list, start, gap) : -1;
  const plan = planOf(list, start, gap, spot, meal);
  const end = plan[plan.length - 1]?.end;
  const go = async () => {
    const m: Marathon = { title, list, gap, mealAfter: spot, meal, at: 0 };
    marathonDraft.list = [];
    if (start > Date.now() + 90_000) {
      marathonStore.set({ ...m, until: start });
      await marathonReminder(title || tr("Marathon"), start).catch(() => {});
      return navigate('/marathon', true);
    }
    marathonStore.set(m);
    navigate(marathonPath(list[0].ref), true);
  };
  return (
    <div className="page">
      <TopBar back title={tr("Marathon")} />
      <h1 className="page-title">{title ? tr("Marathon {0}", [title]) : tr("Marathon")}</h1>
      <p className="page-sub">{tr("Les titres s'enchaînent tout seuls, avec des pauses entre chacun.")}</p>
      {!all ? <div style={{ display: 'grid', placeItems: 'center', padding: 40 }}><div className="spinner" /></div> : all.length < 2 ? (
        <Empty icon="clock" title={tr("Il faut au moins deux titres")} text={tr("Ouvre une saga ou une saison, ou sélectionne plusieurs titres (appui long).")} />
      ) : (
        <>
          <div className="chip-row" style={{ marginTop: 16 }} role="group" aria-label={tr("Pause entre deux titres")}>
            {[0, 5, 10, 15, 20, 30].map((n) => <button key={n} className={`chip ${gap === n ? 'active' : ''}`} aria-pressed={gap === n} onClick={() => setGap(n)}>{n ? tr("Pause {0} min", [n]) : tr("Sans pause")}</button>)}
          </div>
          <div className="chip-row" style={{ marginTop: 10 }}>
            {[0, 45, 60, 90].map((n) => <button key={n} className={`chip ${meal === n ? 'active' : ''}`} aria-pressed={meal === n} onClick={() => setMeal(n)}>{n ? tr("Repas {0} min", [n]) : tr("Sans repas")}</button>)}
            {unseen.length > 0 && unseen.length < all.length && <button className={`chip ${fresh ? 'active' : ''}`} aria-pressed={fresh} onClick={() => setFresh(!fresh)}>{tr("Non vus")}</button>}
          </div>
          <div className="marathon-time">
            <label>{tr("Début")}<input type="time" value={at} onChange={(e) => setAt(e.target.value)} aria-label={tr("Début")} /></label>
            {end && <div><b>{tr("Fin à")} {clock(end)}</b><small>{fmtDuration((end - start) / 1000)}</small></div>}
          </div>
          <div style={{ padding: '4px var(--pad) 14px' }}>
            <button className="btn btn-accent" disabled={!list.length} onClick={() => void go()}><Icon name="play" size={18} /> {start > Date.now() + 90_000 ? tr("Programmer à {0}", [clock(start)]) : tr("Lancer")}</button>
          </div>
          <div className="list">
            {(fresh && unseen.length ? unseen : all).map((x) => {
              const i = list.findIndex((y) => y.ref === x.id);
              const s = plan[i];
              return (
                <button key={x.id} className={`list-item ${i < 0 ? 'off' : ''}`} aria-pressed={i >= 0} onClick={() => setOff((o) => { const n = new Set(o); if (!n.delete(x.id)) n.add(x.id); return n; })}>
                  <div className="list-thumb poster"><Img src={x.poster ?? x.thumb} /></div>
                  <div className="list-body">
                    <div className="list-title">{x.title}</div>
                    <div className="list-sub">{s ? `${clock(s.start)} – ${clock(s.end)}` : tr("Pas cette fois")}{s?.pause ? ` · ${i === spot ? tr("repas {0} min", [s.pause]) : tr("pause {0} min", [s.pause])}` : ''}</div>
                  </div>
                  <div className="list-right"><Icon name={i >= 0 ? 'check-circle-fill' : 'plus'} size={20} /></div>
                </button>
              );
            })}
          </div>
        </>
      )}
      <div style={{ height: 30 }} />
    </div>
  );
}

/** Marathon commencé : le compte à rebours de la pause, puis le titre suivant */
function Running({ m }: { m: Marathon }) {
  const [now, setNow] = useState(Date.now());
  const cur = m.list[m.at];
  const play = () => {
    marathonStore.set({ ...m, until: undefined });
    navigate(marathonPath(cur.ref), true);
  };
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  const left = m.until ? Math.ceil((m.until - now) / 1000) : null;
  // Fin de pause app ouverte : on enchaîne. Revenu bien plus tard, c'est à la personne de relancer
  const due = left !== null && left <= 0 && left > -20;
  useEffect(() => {
    if (due && !document.hidden) play();
  }, [due]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!cur) return <Empty icon="clock" title={tr("Marathon terminé")} text="" />;
  const rest = planOf(m.list.slice(m.at), Math.max(now, m.until ?? now), m.gap, m.mealAfter - m.at, m.meal);
  const mmss = left !== null && left > 0 ? `${left >= 3600 ? `${Math.floor(left / 3600)}:` : ''}${String(Math.floor((left % 3600) / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}` : '';
  return (
    <div className="page">
      <TopBar back title={tr("Marathon")} />
      <div className="marathon-now">
        <Img src={cur.poster} alt="" />
        <div className="k">{m.title || tr("Marathon")} · {m.at + 1} / {m.list.length}</div>
        <h1>{cur.title}</h1>
        {mmss && <><div className="big" role="timer">{mmss}</div><div className="muted">{tr("avant de commencer")}</div></>}
        <div className="row">
          <button className="btn btn-accent" autoFocus onClick={play}><Icon name="play" size={18} /> {tr("Lancer maintenant")}</button>
          {mmss && <button className="btn btn-soft" onClick={() => marathonStore.set({ ...m, until: m.until! + 300_000 })}>{tr("+ 5 min")}</button>}
          <button className="btn btn-soft" onClick={() => { marathonStore.set(null); toast(tr("Marathon arrêté"), 'ok'); navigate('/', true); }}>{tr("Arrêter")}</button>
        </div>
      </div>
      <div className="list">
        {m.list.slice(m.at + 1).map((x, i) => (
          <button key={x.ref} className="list-item" onClick={() => navigate(routes.item(x.ref))}>
            <div className="list-thumb poster"><Img src={x.poster} /></div>
            <div className="list-body"><div className="list-title">{x.title}</div><div className="list-sub">{clock(rest[i + 1].start)} – {clock(rest[i + 1].end)}</div></div>
          </button>
        ))}
      </div>
      <p className="page-sub" style={{ marginTop: 14 }}>{tr("Fin à")} {clock(rest[rest.length - 1].end)}</p>
    </div>
  );
}
