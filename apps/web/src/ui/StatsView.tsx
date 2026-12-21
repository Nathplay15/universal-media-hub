import { useMemo, useState } from 'react';
import { dailyStore, dayKey, historyStore, useStore, type StatKind } from '../lib/store';
import { fmtDuration } from '../lib/format';
import { navigate, routes } from '../lib/router';
import { locale, tr } from '../i18n';

const KINDS: { k: StatKind; label: () => string; color: string }[] = [
  { k: 'video', label: () => tr("Vidéo"), color: '#8b5cf6' },
  { k: 'music', label: () => tr("Musique"), color: '#ec4899' },
  { k: 'spoken', label: () => tr("Livres audio et podcasts"), color: '#14b8a6' },
];
type Period = 'week' | 'month' | 'quarter';

const hours = (s: number) => (s >= 3600 ? `${(s / 3600).toFixed(s >= 36000 ? 0 : 1).replace('.', ',')} h` : fmtDuration(s) || '0 min');

/** Statistiques locales : temps passé par jour (graphique), cumuls, séries et artistes préférés. */
export function StatsView() {
  const daily = useStore(dailyStore);
  const history = useStore(historyStore);
  const [period, setPeriod] = useState<Period>('week');

  // Barres : 7 jours, 30 jours ou 12 semaines
  const chart = useMemo(() => {
    const buckets: { label: string; title: string; v: Record<StatKind, number> }[] = [];
    const sumDays = (from: Date, n: number) => {
      const v: Record<StatKind, number> = { video: 0, music: 0, spoken: 0 };
      const d = new Date(from);
      for (let i = 0; i < n; i++) {
        const e = daily[dayKey(d)];
        if (e) for (const k of KINDS) v[k.k] += e[k.k] ?? 0;
        d.setDate(d.getDate() + 1);
      }
      return v;
    };
    const today = new Date();
    today.setHours(12, 0, 0, 0);
    if (period === 'quarter') {
      for (let w = 11; w >= 0; w--) {
        const start = new Date(today);
        start.setDate(start.getDate() - w * 7 - 6);
        buckets.push({ label: w % 3 === 0 ? start.toLocaleDateString(locale, { day: 'numeric', month: 'short' }) : '', title: tr("Semaine du {0}", [start.toLocaleDateString(locale, { day: 'numeric', month: 'long' })]), v: sumDays(start, 7) });
      }
    } else {
      const n = period === 'week' ? 7 : 30;
      for (let i = n - 1; i >= 0; i--) {
        const d = new Date(today);
        d.setDate(d.getDate() - i);
        buckets.push({ label: period === 'week' ? d.toLocaleDateString(locale, { weekday: 'narrow' }) : i % 5 === 0 ? String(d.getDate()) : '', title: d.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' }), v: sumDays(d, 1) });
      }
    }
    const total = (b: (typeof buckets)[number]) => b.v.video + b.v.music + b.v.spoken;
    const max = Math.max(60, ...buckets.map(total));
    const sum = buckets.reduce((a, b) => a + total(b), 0);
    // Période précédente de même durée, pour comparer
    const len = period === 'week' ? 7 : period === 'month' ? 30 : 84;
    const prevStart = new Date(today);
    prevStart.setDate(prevStart.getDate() - 2 * len + 1);
    const pv = sumDays(prevStart, len);
    const prev = pv.video + pv.music + pv.spoken;
    const byKind = KINDS.map((k) => ({ ...k, secs: buckets.reduce((a, b) => a + b.v[k.k], 0) }));
    return { buckets, max, sum, prev, byKind, total };
  }, [daily, period]);

  // Cumuls et classements depuis l'historique
  const s = useMemo(() => {
    const entries = Object.values(history);
    const secs = entries.reduce((a, e) => a + (e.watchedSeconds || 0), 0);
    const movies = entries.filter((e) => e.item.type === 'movie' && e.watched).length;
    const eps = entries.filter((e) => e.item.type === 'episode' && e.watched).length;
    const tracks = entries.filter((e) => e.item.type === 'track').reduce((a, e) => a + e.plays, 0);
    const days = new Set(Object.keys(daily).filter((d) => Object.values(daily[d]).some((v) => (v ?? 0) > 0)));
    for (const e of entries) days.add(dayKey(new Date(e.updatedAt)));
    let streak = 0;
    const d = new Date();
    while (days.has(dayKey(d))) {
      streak++;
      d.setDate(d.getDate() - 1);
    }
    const group = (pick: (e: (typeof entries)[number]) => string | undefined, val: (e: (typeof entries)[number]) => number) => {
      const m = new Map<string, { n: number; ref?: string; img?: string }>();
      for (const e of entries) {
        const k = pick(e);
        if (!k) continue;
        const cur = m.get(k) ?? { n: 0 };
        m.set(k, { n: cur.n + val(e), ref: cur.ref ?? e.item.seriesId ?? e.item.albumId, img: cur.img ?? e.item.poster ?? e.item.thumb });
      }
      return [...m.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 5);
    };
    const shows = group((e) => (e.item.type === 'episode' ? e.item.seriesTitle : undefined), (e) => e.watchedSeconds || 0);
    const artists = group((e) => (e.item.type === 'track' ? e.item.artist : undefined), (e) => e.plays);
    const gm = new Map<string, number>();
    for (const e of entries) for (const g of e.item.genres ?? []) gm.set(g, (gm.get(g) ?? 0) + (e.watchedSeconds || 1));
    const topGenre = [...gm.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    return { secs, movies, eps, tracks, streak, shows, artists, topGenre, nShows: new Set(entries.filter((e) => e.item.type === 'episode').map((e) => e.item.seriesTitle)).size };
  }, [history, daily]);

  const diff = chart.prev > 0 ? Math.round(((chart.sum - chart.prev) / chart.prev) * 100) : null;
  const periodLabel = { week: tr("7 jours"), month: tr("30 jours"), quarter: tr("12 semaines") };

  return (
    <div style={{ marginTop: 14 }}>
      <div className="stats-card">
        <div className="chip-row" role="tablist" style={{ marginBottom: 12, padding: 0 }}>
          {(['week', 'month', 'quarter'] as Period[]).map((p) => (
            <button key={p} role="tab" aria-selected={period === p} className={`chip ${period === p ? "active" : ""}`} onClick={() => setPeriod(p)}>{periodLabel[p]}</button>
          ))}
        </div>
        <div className="stats-total">
          <span className="v">{hours(chart.sum)}</span>
          {diff !== null && <span className={`stats-diff ${diff >= 0 ? 'up' : 'down'}`}>{diff >= 0 ? '+' : ''}{diff} %</span>}
        </div>
        <div className="muted" style={{ fontSize: '.8rem' }}>{tr("sur les {0}, comparé à la période d'avant", [periodLabel[period]])}</div>
        <div className={`stats-bars ${period}`} role="img" aria-label={tr("Temps passé par jour")}>
          {chart.buckets.map((b, i) => (
            <div key={i} className="col" title={`${b.title} · ${hours(chart.total(b))}`}>
              <div className="stack">
                {KINDS.map((k) => b.v[k.k] > 0 && <div key={k.k} style={{ height: `${(b.v[k.k] / chart.max) * 100}%`, background: k.color }} />)}
              </div>
              <div className="lbl">{b.label}</div>
            </div>
          ))}
        </div>
        <div className="stats-legend">
          {chart.byKind.map((k) => (
            <span key={k.k}><i style={{ background: k.color }} />{k.label()} · {hours(k.secs)}</span>
          ))}
        </div>
      </div>

      <div className="stats" style={{ marginTop: 14 }}>
        <div className="stat"><div className="v">{hours(s.secs)}</div><div className="k">{tr("Temps de visionnage")}</div></div>
        <div className="stat"><div className="v">{s.movies}</div><div className="k">{tr("Films terminés")}</div></div>
        <div className="stat"><div className="v">{s.eps}</div><div className="k">{tr("Épisodes vus ·")} {s.nShows} {tr("séries")}</div></div>
        <div className="stat"><div className="v">{s.tracks}</div><div className="k">{tr("Écoutes musicales")}</div></div>
        <div className="stat"><div className="v">{s.streak} j</div><div className="k">{tr("Série en cours")}</div></div>
        {s.topGenre && <div className="stat"><div className="v" style={{ fontSize: '1.15rem', paddingTop: 6 }}>{s.topGenre}</div><div className="k">{tr("Genre favori")}</div></div>}
      </div>

      {s.shows.length > 0 && <Top title={tr("Séries les plus regardées")} rows={s.shows.map(([k, v]) => ({ name: k, value: hours(v.n), n: v.n, ref: v.ref, img: v.img }))} />}
      {s.artists.length > 0 && <Top title={tr("Artistes les plus écoutés")} rows={s.artists.map(([k, v]) => ({ name: k, value: tr("{0} écoute(s)", [v.n]), n: v.n, img: v.img }))} />}
      <p className="muted" style={{ fontSize: '.74rem', textAlign: 'center', margin: '18px var(--pad) 0' }}>{tr("Ces statistiques restent sur ce téléphone.")}</p>
    </div>
  );
}

function Top({ title, rows }: { title: string; rows: { name: string; value: string; n: number; ref?: string; img?: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <div className="stats-top">
      <div className="h">{title}</div>
      {rows.map((r, i) => (
        <button key={r.name} className="row" onClick={() => r.ref && navigate(routes.item(r.ref))} disabled={!r.ref}>
          <span className="rk">{i + 1}</span>
          <span className="b">
            <span className="t">{r.name}</span>
            <span className="bar"><i style={{ width: `${(r.n / max) * 100}%` }} /></span>
          </span>
          <span className="vv">{r.value}</span>
        </button>
      ))}
    </div>
  );
}
