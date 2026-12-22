import { useEffect, useMemo, useState } from 'react';
import type { MediaItem } from '@umh/types';
import { personWorks } from '../direct/engine';
import { tmdbEnabled, tmdbPerson, type TmdbPerson } from '../lib/tmdb';
import { groupVersions } from '../lib/dupes';
import { settingsStore } from '../lib/store';
import { useApp } from '../App';
import { navigate, routes } from '../lib/router';
import { TopBar } from '../ui/Layout';
import { Icon } from '../ui/icons';
import { Img } from '../ui/Img';
import { Card } from '../ui/Card';
import { Section } from '../ui/Row';
import { openSeerr } from '../ui/SeerrRow';
import { Empty } from '../ui/Empty';
import { SkeletonRow } from '../ui/Skeleton';
import { tr, locale } from '../i18n';

const initials = (n: string) => n.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

/** Fiche d'un acteur ou d'un réalisateur : ses titres dans les sources, et sa filmographie TMDB */
export default function PersonPage({ name, src, id, img }: { name: string; src?: string; id?: string; img?: string }) {
  const { sources } = useApp();
  const hasSeerr = sources.some((x) => x.type === 'jellyseerr' && x.enabled);
  const [lib, setLib] = useState<Awaited<ReturnType<typeof personWorks>> | null>(null);
  const [tmdb, setTmdb] = useState<TmdbPerson | null | undefined>(tmdbEnabled() ? undefined : null);
  const [more, setMore] = useState(false);

  useEffect(() => {
    let off = false;
    setLib(null);
    personWorks(name, src ? { provider: src, id } : undefined).then((r) => !off && setLib(settingsStore.get().groupDuplicates ? { ...r, items: groupVersions(r.items) } : r)).catch(() => !off && setLib({ items: [] }));
    if (tmdbEnabled()) tmdbPerson(name).then((r) => !off && setTmdb(r));
    return () => {
      off = true;
    };
  }, [name, src, id]);

  const movies = useMemo(() => lib?.items.filter((i) => i.type === 'movie') ?? [], [lib]);
  const shows = useMemo(() => lib?.items.filter((i) => i.type !== 'movie') ?? [], [lib]);
  // Filmographie TMDB : seulement ce qui n'est pas déjà dans la bibliothèque
  const elsewhere = useMemo(() => {
    if (!tmdb) return [];
    const have = new Set((lib?.items ?? []).map((i) => `${i.title.toLowerCase()}|${i.year ?? ''}`));
    const haveTmdb = new Set((lib?.items ?? []).map((i) => String(i.extra?.tmdbId ?? '')));
    return tmdb.credits.filter((c) => !haveTmdb.has(String(c.id)) && !have.has(`${c.title.toLowerCase()}|${c.year ?? ''}`));
  }, [tmdb, lib]);

  const bio = lib?.bio || tmdb?.bio;
  const photo = lib?.image || tmdb?.image || img;
  const born = lib?.born || tmdb?.born;
  const place = lib?.place || tmdb?.place;
  const age = born ? Math.floor((Date.now() - Date.parse(born)) / (365.25 * 86400000)) : undefined;

  const open = (it: MediaItem) => navigate(routes.item(it.id));
  const grid = (items: MediaItem[]) => <div className="grid">{items.map((it) => <Card key={it.id} it={it} shape="poster" onPress={() => open(it)} />)}</div>;

  return (
    <div className="page person-page">
      <TopBar back title={name} />
      <div className="person-hero">
        <div className="person-photo"><Img src={photo} alt="" fallback={<span>{initials(name)}</span>} /></div>
        <div>
          <h1 className="page-title" style={{ margin: 0 }}>{name}</h1>
          {(born || place) && (
            <p className="page-sub" style={{ margin: '6px 0 0' }}>
              {born ? tr("Né(e) le {0}", [new Date(born).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' })]) : ''}
              {age && age < 120 ? tr(" ({0} ans)", [age]) : ''}
              {place ? `${born ? ' · ' : ''}${place}` : ''}
            </p>
          )}
          {lib && lib.items.length > 0 && <p className="page-sub" style={{ margin: '4px 0 0' }}>{tr("{0} titre(s) dans ta bibliothèque", [lib.items.length])}</p>}
        </div>
      </div>
      {bio && (
        <div>
          <p className={`detail-overview ${more ? '' : 'clamp'}`} onClick={() => setMore(!more)}>{bio}</p>
          {bio.length > 260 && <button className="read-more" onClick={() => setMore(!more)}>{more ? tr("Réduire") : tr("Lire la suite")}</button>}
        </div>
      )}

      {!lib && <SkeletonRow />}
      {movies.length > 0 && <Section title={tr("Films")} sub={`${movies.length}`}>{grid(movies)}</Section>}
      {shows.length > 0 && <Section title={tr("Séries")} sub={`${shows.length}`}>{grid(shows)}</Section>}
      {lib && !lib.items.length && tmdb !== undefined && (
        <Empty icon="user" title={tr("Rien dans ta bibliothèque")} text={tmdb ? tr("Aucun film ni série avec {0} sur tes serveurs. Voici sa filmographie.", [name]) : tr("Aucun film ni série avec {0} sur tes serveurs.", [name])} />
      )}

      {elsewhere.length > 0 && (
        <Section title={tr("Filmographie")} sub="TMDB">
          <div className="row-scroll">
            {elsewhere.map((r) => (
              <button key={`${r.type}${r.id}`} className="card" disabled={!hasSeerr} onClick={() => hasSeerr && openSeerr({ mediaType: r.type, id: r.id })} aria-label={r.title}>
                <div className="card-media"><Img src={r.poster} alt="" fallback={<div className="card-fallback"><Icon name={r.type === 'tv' ? 'tv' : 'film'} size={30} /><span>{r.title}</span></div>} /></div>
                <div className="card-title">{r.title}</div>
                {r.year && <div className="card-sub">{r.year}</div>}
              </button>
            ))}
          </div>
          {hasSeerr && <p className="muted" style={{ fontSize: '.78rem', margin: '8px var(--pad) 0' }}>{tr("Touche un titre pour le demander.")}</p>}
        </Section>
      )}
      <div style={{ height: 40 }} />
    </div>
  );
}
