import { useEffect, useMemo, useState } from 'react';
import type { Library, MediaItem } from '@umh/types';
import { useApp } from '../App';
import { homeRows, homeErrors, listItems, decorate, type HomeRow } from '../direct/engine';
import { continueEntries, favoritesStore, historyStore, useSettings, useStore } from '../lib/store';
import { navigate, routes } from '../lib/router';
import { TopBar } from '../ui/Layout';
import { Hero } from '../ui/Hero';
import { Row, Section } from '../ui/Row';
import { SkeletonRow } from '../ui/Skeleton';
import { Notice } from '../ui/Empty';
import { Icon } from '../ui/icons';
import { Welcome } from './Welcome';
import { LibTile } from './Libraries';

interface LibRow {
  lib: Library;
  items: MediaItem[];
}

/** Cache mémoire : retour instantané sur l'accueil (après le lecteur, par ex.). */
let memo: { rows: HomeRow[]; libRows: LibRow[]; at: number } | null = null;

export default function Home() {
  const { libraries, libsLoading, sources, sourcesLoaded, errors, refresh } = useApp();
  const s = useSettings();
  const history = useStore(historyStore);
  const favs = useStore(favoritesStore);
  const [rows, setRows] = useState<HomeRow[]>(memo?.rows ?? []);
  const [libRows, setLibRows] = useState<LibRow[]>(memo?.libRows ?? []);
  const [loading, setLoading] = useState(!memo);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (libsLoading) return;
    let cancelled = false;
    if (!memo || Date.now() - memo.at > 60_000 || tick > 0) setLoading(!memo);
    const pRows = homeRows((partial) => {
      if (!cancelled) setRows(partial);
    }).then((r) => {
      if (!cancelled) setRows(r);
      return r;
    });
    // Ajouts récents pour les sources sans rangées dédiées
    const libsToShow = libraries.filter((l) => ['movie', 'show', 'album', 'video', 'collection'].includes(l.type) && !['jellyfin', 'emby', 'plex', 'kodi', 'subsonic', 'podcast', 'iptv', 'audiobookshelf'].includes(l.sourceType ?? ''));
    const pLibs = Promise.all(
      libsToShow.slice(0, 10).map((lib) =>
        listItems(lib.provider, lib.id, { limit: 20, sort: 'dateAdded', order: 'desc' })
          .then((r) => ({ lib, items: r.items.filter((i) => !i.isFolder || i.poster) }))
          .catch(() => ({ lib, items: [] as MediaItem[] })),
      ),
    ).then((r) => {
      const ok = r.filter((x) => x.items.length > 0);
      if (!cancelled) setLibRows(ok);
      return ok;
    });
    Promise.all([pRows, pLibs]).then(([r, l]) => {
      memo = { rows: r, libRows: l, at: Date.now() };
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [libraries, libsLoading, tick]);

  const localContinue = useMemo(() => {
    const serverIds = new Set(rows.filter((r) => /resume|ondeck|inprogress/.test(r.id)).flatMap((r) => r.items.map((i) => i.id)));
    return continueEntries(20)
      .filter((e) => !serverIds.has(e.ref))
      .map((e) => decorate({ ...e.item, progress: e.position / e.duration }));
  }, [history, rows]);

  const myList = useMemo(() => Object.values(favs).sort((a, b) => b.addedAt.localeCompare(a.addedAt)).map((f) => decorate(f.item)), [favs]);

  const heroItems = useMemo(() => {
    const seen = new Set<string>();
    const out: MediaItem[] = [];
    const push = (it: MediaItem) => {
      const key = it.seriesId ?? it.id;
      if (seen.has(key) || !(it.backdrop || it.thumb)) return;
      seen.add(key);
      out.push(it);
    };
    for (const r of rows) if (/latest|recent/.test(r.id)) r.items.filter((i) => i.type === 'movie' || i.type === 'show').slice(0, 3).forEach(push);
    for (const r of rows) if (/resume|ondeck|nextup/.test(r.id)) r.items.slice(0, 2).forEach(push);
    for (const r of libRows) r.items.slice(0, 2).forEach(push);
    return out.slice(0, 8);
  }, [rows, libRows]);

  if (sourcesLoaded && sources.length === 0) return <Welcome />;

  const hidden = new Set(s.hiddenRows);
  const resumeRows = rows.filter((r) => /resume|ondeck|inprogress/.test(r.id));
  const otherRows = rows.filter((r) => !/resume|ondeck|inprogress/.test(r.id));
  const continueAll = [...resumeRows.flatMap((r) => r.items), ...localContinue];
  const nothing = !loading && !libsLoading && !rows.length && !libRows.length && !continueAll.length;
  const browsable = libraries.filter((l) => l.type !== 'channel');

  return (
    <div>
      <TopBar
        brand
        overlay={heroItems.length > 0}
        right={
          <>
            <button className="icon-btn glass" onClick={() => navigate(routes.search())} aria-label="Rechercher"><Icon name="search" size={20} /></button>
            <button
              className="icon-btn glass"
              aria-label="Actualiser"
              onClick={() => {
                memo = null;
                refresh(true);
                setTick((t) => t + 1);
              }}
            >
              <Icon name="refresh" size={19} className={libsLoading || loading ? 'spin' : ''} />
            </button>
          </>
        }
      />
      {heroItems.length > 0 ? <Hero items={heroItems} /> : loading ? <div className="hero skeleton" style={{ borderRadius: 0 }} /> : null}

      {errors.length > 0 && (
        <Notice
          actions={
            <>
              <button className="btn btn-sm btn-soft" onClick={() => refresh(true)}><Icon name="refresh" size={16} /> Réessayer</button>
              <button className="btn btn-sm btn-soft" onClick={() => navigate(routes.settings('sources'))}>Gérer les sources</button>
            </>
          }
        >
          <b>{errors.length === 1 ? 'Une source ne répond pas' : `${errors.length} sources ne répondent pas`}</b>
          {errors.slice(0, 3).map((e) => <div key={e} style={{ fontSize: '.82rem', opacity: 0.85, marginTop: 4 }}>{e}</div>)}
        </Notice>
      )}

      {!hidden.has('continue') && <Row title="Reprendre la lecture" items={continueAll} shape="landscape" />}
      {otherRows.filter((r) => r.id.endsWith(':nextup')).map((r) => !hidden.has('nextup') && <Row key={r.id} title={r.title} items={r.items} shape={r.shape} />)}
      {!hidden.has('mylist') && myList.length > 0 && <Row title="Ma liste" items={myList} more={{ onClick: () => navigate('/mylist') }} />}

      {s.homeShowLibraries && browsable.length > 0 && (
        <Section title="Vos bibliothèques" more={{ label: 'Explorer', onClick: () => navigate('/libraries') }}>
          <div className="row-scroll">
            {browsable.slice(0, 14).map((l) => (
              <div key={`${l.provider}:${l.id}`} style={{ width: 168, flex: 'none' }}>
                <LibTile lib={l} />
              </div>
            ))}
          </div>
        </Section>
      )}

      {otherRows
        .filter((r) => !r.id.endsWith(':nextup') && !hidden.has(r.id))
        .map((r) => (
          <Row key={r.id} title={r.title} items={r.items} shape={r.shape} />
        ))}
      {libRows.map(({ lib, items }) => (
        <Row key={`${lib.provider}:${lib.id}`} title={`Ajouts récents · ${lib.name}`} items={items} more={{ onClick: () => navigate(routes.library(lib.provider, lib.id)) }} />
      ))}

      {(loading || libsLoading) && rows.length === 0 && (
        <>
          <SkeletonRow shape="landscape" count={4} />
          <SkeletonRow />
          <SkeletonRow />
        </>
      )}

      {nothing && errors.length === 0 && homeErrors.size > 0 && (
        <Notice kind="err" actions={<button className="btn btn-sm btn-soft" onClick={() => refresh(true)}>Réessayer</button>}>
          <b>L'accueil n'a pas pu être chargé</b>
          {[...homeErrors].slice(0, 3).map(([n, m]) => <div key={n} style={{ fontSize: '.82rem', opacity: 0.85, marginTop: 4 }}>{n} : {m}</div>)}
        </Notice>
      )}
      {nothing && errors.length === 0 && homeErrors.size === 0 && (
        <Notice kind="info" actions={<button className="btn btn-sm btn-accent" onClick={() => navigate('/libraries')}>Parcourir mes sources</button>}>
          Rien à reprendre pour l'instant. Lance un film ou un épisode et il apparaîtra ici ; en attendant, parcours tes bibliothèques dans l'onglet Explorer.
        </Notice>
      )}
      <div style={{ height: 20 }} />
    </div>
  );
}
