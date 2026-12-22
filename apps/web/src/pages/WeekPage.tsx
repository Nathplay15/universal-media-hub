import { useEffect, useMemo, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { homeRows, upcomingEpisodes } from '../direct/engine';
import { catalog } from '../lib/catalog';
import { newThisWeek } from '../lib/digest';
import { groupVersions } from '../lib/dupes';
import { dailyStore, dayKey, historyStore, useStore } from '../lib/store';
import { epCode, fmtDuration } from '../lib/format';
import { TopBar } from '../ui/Layout';
import { Empty } from '../ui/Empty';
import { Row } from '../ui/Row';
import { SkeletonRow } from '../ui/Skeleton';
import { locale, tr } from '../i18n';

/** « Cette semaine » : ce qui est arrivé sur les serveurs, ce qui arrive, et ce que tu as regardé */
export default function WeekPage() {
  const [all, setAll] = useState<MediaItem[] | null>(null);
  const [eps, setEps] = useState<MediaItem[]>([]);
  const [soon, setSoon] = useState<(MediaItem & { premiere: string })[]>([]);
  const daily = useStore(dailyStore);
  const history = useStore(historyStore);
  useEffect(() => {
    let off = false;
    void catalog().then((l) => !off && setAll(l)).catch(() => !off && setAll([]));
    void homeRows().then((rows) => !off && setEps(rows.filter((r) => /:latest|recent/.test(r.id)).flatMap((r) => r.items))).catch(() => {});
    void upcomingEpisodes().then((l) => !off && setSoon(l.flatMap((x) => x.items))).catch(() => {});
    return () => {
      off = true;
    };
  }, []);
  const news = useMemo(() => groupVersions(newThisWeek(all ?? [])), [all]);
  const movies = news.filter((i) => i.type === 'movie');
  const shows = news.filter((i) => i.type === 'show');
  // Séries déjà connues qui ont reçu des épisodes : les serveurs les remontent dans leurs derniers ajouts
  const more = useMemo(() => {
    const known = new Set(shows.map((s) => s.id));
    const seen = new Set<string>();
    return eps.filter((e) => (e.type === 'show' || newThisWeek([e]).length > 0) && ['show', 'season', 'episode'].includes(e.type) && !known.has(e.seriesId ?? e.id) && !seen.has(e.seriesId ?? e.id) && !!seen.add(e.seriesId ?? e.id)).slice(0, 20);
  }, [eps, shows]);
  const next = useMemo(() => {
    const now = Date.now();
    return soon.filter((e) => { const t = Date.parse(e.premiere); return t > now - 86400_000 && t < now + 7 * 86400_000; }).sort((a, b) => a.premiere.localeCompare(b.premiere)).map((e) => ({ ...e, title: `${new Date(e.premiere).toLocaleDateString(locale, { weekday: 'long' })} · ${epCode(e)}` }));
  }, [soon]);
  const mine = useMemo(() => {
    let secs = 0;
    for (let i = 0; i < 7; i++) secs += daily[dayKey(new Date(Date.now() - i * 86400_000))]?.video ?? 0;
    const since = Date.now() - 7 * 86400_000;
    const done = Object.values(history).filter((e) => e.watched && Date.parse(e.updatedAt) > since);
    return { secs, movies: done.filter((e) => e.item.type === 'movie').length, eps: done.filter((e) => e.item.type === 'episode').length };
  }, [daily, history]);
  const empty = all && !movies.length && !shows.length && !more.length && !next.length;
  return (
    <div className="page">
      <TopBar back title={tr("Cette semaine")} />
      <h1 className="page-title">{tr("Cette semaine")}</h1>
      <p className="page-sub">{[all ? (news.length ? tr("{0} nouveautés", [news.length]) : '') : tr("Lecture des bibliothèques…"), mine.secs ? tr("tu as regardé {0}", [fmtDuration(mine.secs)]) : '', mine.movies + mine.eps ? tr("{0} films et épisodes finis", [mine.movies + mine.eps]) : ''].filter(Boolean).join(' · ')}</p>
      {!all && <><SkeletonRow /><SkeletonRow /></>}
      <Row title={tr("Nouveaux films")} items={movies.slice(0, 40)} shape="poster" />
      <Row title={tr("Nouvelles séries")} items={shows.slice(0, 40)} shape="poster" />
      <Row title={tr("Derniers épisodes ajoutés")} items={more} />
      <Row title={tr("Épisodes à venir")} items={next} shape="landscape" />
      {empty && <Empty icon="bell" title={tr("Rien de neuf cette semaine")} text={tr("Les films et séries ajoutés sur tes serveurs apparaîtront ici.")} />}
      <div style={{ height: 30 }} />
    </div>
  );
}
